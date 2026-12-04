'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const { name: APP_PACKAGE, version: APP_VERSION } = require('../package.json');

const USAGE_URL ='https://api.anthropic.com/api/oauth/usage';
const MAX_RESPONSE_BYTES = 1024 * 1024;

// Callers branch on these codes, never on the message text.
const CODES = Object.freeze({
  NO_LOGIN: 'NO_LOGIN',
  SIGNED_OUT: 'SIGNED_OUT',
  CREDENTIALS: 'CREDENTIALS',
  AUTH: 'AUTH',
  RATE_LIMITED: 'RATE_LIMITED',
  NETWORK: 'NETWORK',
  HTTP: 'HTTP',
  BAD_RESPONSE: 'BAD_RESPONSE'
});

class UsageError extends Error {
  constructor(message, code, retryAfterMs = 0) {
    super(message);
    this.name = 'UsageError';
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

function credentialPaths(env = process.env) {
  const dirs = [];
  // CLAUDE_CONFIG_DIR is a single directory; a comma is a valid path character.
  const configured = typeof env.CLAUDE_CONFIG_DIR === 'string' ? env.CLAUDE_CONFIG_DIR.trim() : '';
  if (configured) dirs.push(configured);
  if (env.USERPROFILE) dirs.push(path.join(env.USERPROFILE, '.claude'));
  return [...new Set(dirs.map(dir => path.join(dir, '.credentials.json')))];
}

// step says how far reading got: 'find' (the file) or 'key' (the token in it).
function loginError(message, code, step, file = null) {
  return Object.assign(new UsageError(message, code), { step, file });
}

// Returns the token and the file it came from. Errors carry step and file.
function readLogin(paths = credentialPaths()) {
  // A file that exists but holds no token, reported if no other file has one.
  // An account entry with an empty token means Claude Code was signed out
  // (or the file was rewritten without tokens), not that it was never set up.
  let keyless = null;
  for (const file of paths) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw loginError('Cannot read Claude Code credentials.', CODES.CREDENTIALS, 'find', file);
    }
    let credentials;
    try {
      credentials = JSON.parse(text);
    } catch {
      throw loginError('Claude Code credentials are not valid JSON.', CODES.CREDENTIALS, 'key', file);
    }
    const oauth = credentials?.claudeAiOauth;
    const token = oauth?.accessToken;
    if (typeof token === 'string' && token.trim()) return { token, file };
    const signedOut = Boolean(oauth) && typeof oauth === 'object';
    if (!keyless || (signedOut && !keyless.signedOut)) keyless = { file, signedOut };
  }
  if (keyless?.signedOut) {
    throw loginError('Claude Code is signed out. Open it and sign in.', CODES.SIGNED_OUT, 'key', keyless.file);
  }
  if (keyless) {
    throw loginError('No Claude login in the file. Sign in with Claude Code.', CODES.NO_LOGIN, 'key', keyless.file);
  }
  throw loginError('No Claude login file. Install Claude Code and sign in.', CODES.NO_LOGIN, 'find');
}

function readToken(paths) {
  return readLogin(paths).token;
}

function parsePeriod(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value) ||
      typeof value.utilization !== 'number' ||
      !Number.isFinite(value.utilization) || value.utilization < 0) {
    throw new UsageError('Anthropic returned an unexpected usage response.', CODES.BAD_RESPONSE);
  }
  let resetAt = null;
  if (value.resets_at !== null && value.resets_at !== undefined) {
    if (typeof value.resets_at !== 'string' || !Number.isFinite(Date.parse(value.resets_at))) {
      throw new UsageError('Anthropic returned an invalid reset time.', CODES.BAD_RESPONSE);
    }
    resetAt = Date.parse(value.resets_at);
  }
  return { percent: value.utilization, resetAt };
}

function parseUsage(body) {
  let response;
  try {
    response = JSON.parse(body);
  } catch {
    throw new UsageError('Anthropic returned an invalid usage response.', CODES.BAD_RESPONSE);
  }
  if (!response || typeof response !== 'object' || Array.isArray(response) ||
      (!Object.hasOwn(response, 'five_hour') && !Object.hasOwn(response, 'seven_day'))) {
    throw new UsageError('Anthropic returned an unexpected usage response.', CODES.BAD_RESPONSE);
  }
  return {
    session: parsePeriod(response.five_hour),
    weekly: parsePeriod(response.seven_day)
  };
}

function retryAfterMs(value, now = Date.now()) {
  if (typeof value !== 'string') return 0;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

// The token stays in this file. options.onLogin is told which file it came from.
function fetchUsage(options = {}) {
  let { token } = options;
  if (!token) {
    const login = readLogin();
    options.onLogin?.(login.file);
    token = login.token;
  }
  const request = options.request || https.request;
  return new Promise((resolve, reject) => {
    const req = request(USAGE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'anthropic-beta': 'oauth-2025-04-20',
        'User-Agent': `${APP_PACKAGE}/${APP_VERSION}`
      },
      timeout: 15000
    }, response => {
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > MAX_RESPONSE_BYTES) {
          req.destroy(new Error('Response too large'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('error', () => reject(new UsageError('Could not read the usage response.', CODES.NETWORK)));
      response.on('end', () => {
        if (response.statusCode === 401 || response.statusCode === 403) {
          // Claude Code renews its token only while it runs, so an idle PC
          // commonly lands here. Opening Claude Code renews the login.
          reject(new UsageError('Claude login expired. Open Claude Code to renew it.', CODES.AUTH));
        } else if (response.statusCode === 429) {
          reject(new UsageError('Anthropic rate limited requests. Waiting before retrying.',
            CODES.RATE_LIMITED, retryAfterMs(response.headers['retry-after'])));
        } else if (response.statusCode !== 200) {
          reject(new UsageError(`Usage request failed (HTTP ${response.statusCode || 'unknown'}).`, CODES.HTTP));
        } else {
          try {
            resolve(parseUsage(Buffer.concat(chunks).toString('utf8')));
          } catch (error) {
            reject(error);
          }
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', () => reject(new UsageError('Could not reach Anthropic. Check your connection.', CODES.NETWORK)));
    req.end();
  });
}

module.exports = { CODES, UsageError, credentialPaths, readLogin, readToken, parseUsage, retryAfterMs, fetchUsage };
