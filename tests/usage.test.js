'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { CODES, parseUsage, retryAfterMs, fetchUsage, credentialPaths, readLogin, readToken } = require('../src/usage');

test('tells a missing login apart from a signed-out one', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-usage-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, value) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify(value));
    return file;
  };
  const missing = path.join(dir, 'missing.json');
  const blank = write('blank.json', { claudeAiOauth: { accessToken: '', refreshToken: '', expiresAt: 0 } });
  const other = write('other.json', { mcpOAuth: {} });
  const good = write('good.json', { claudeAiOauth: { accessToken: 'test-token' } });

  assert.throws(() => readToken([missing]), error => error.code === CODES.NO_LOGIN);
  assert.throws(() => readToken([other]), error => error.code === CODES.NO_LOGIN);
  assert.throws(() => readToken([blank]), error => error.code === CODES.SIGNED_OUT);
  assert.throws(() => readToken([missing, blank]), error => error.code === CODES.SIGNED_OUT);
  assert.equal(readToken([blank, good]), 'test-token');
});

test('reports the file used, and whether finding it or reading the key failed', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-usage-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, text) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };
  const missing = path.join(dir, 'missing.json');
  const damaged = write('damaged.json', 'not json');
  const other = write('other.json', '{"mcpOAuth":{}}');
  const blank = write('blank.json', '{"claudeAiOauth":{"accessToken":""}}');
  const good = write('good.json', '{"claudeAiOauth":{"accessToken":"test-token"}}');
  const failure = (paths, step, file, code) => assert.throws(() => readLogin(paths),
    error => error.step === step && error.file === file && error.code === code);

  assert.deepEqual(readLogin([missing, good]), { token: 'test-token', file: good });
  failure([missing], 'find', null, CODES.NO_LOGIN);
  // A folder where the file should be: it exists but cannot be read.
  failure([dir], 'find', dir, CODES.CREDENTIALS);
  failure([damaged], 'key', damaged, CODES.CREDENTIALS);
  failure([other], 'key', other, CODES.NO_LOGIN);
  failure([other, blank], 'key', blank, CODES.SIGNED_OUT);
});

test('preserves actual values and represents missing reset times as unknown', () => {
  const usage = parseUsage(JSON.stringify({
    five_hour: { utilization: 0, resets_at: null },
    seven_day: { utilization: 112.5, resets_at: '2026-11-28T00:00:00Z' }
  }));
  assert.deepEqual(usage.session, { percent: 0, resetAt: null });
  assert.deepEqual(usage.weekly, { percent: 112.5, resetAt: Date.parse('2026-11-28T00:00:00Z') });
  assert.deepEqual(parseUsage('{"five_hour":null}'), { session: null, weekly: null });
});

test('rejects malformed or unexpected usage without inventing zeroes', () => {
  for (const body of ['{}', 'null', 'not json', '{"five_hour":{}}',
    '{"five_hour":{"utilization":-1}}', '{"five_hour":{"utilization":5,"resets_at":"bad"}}']) {
    assert.throws(() => parseUsage(body), /invalid|unexpected/i);
  }
});

function fakeRequest(status, body, headers = {}) {
  return (_url, _options, callback) => {
    const request = new EventEmitter();
    request.end = () => {
      const response = Readable.from([Buffer.from(body)]);
      response.statusCode = status;
      response.headers = headers;
      callback(response);
    };
    request.destroy = error => request.emit('error', error);
    return request;
  };
}

test('returns validated usage and surfaces authentication, rate limit, and redirect errors', async () => {
  const body = '{"five_hour":{"utilization":45,"resets_at":null},"seven_day":null}';
  const usage = await fetchUsage({ token: 'test-token', request: fakeRequest(200, body) });
  assert.equal(usage.session.percent, 45);
  await assert.rejects(fetchUsage({ token: 'test-token', request: fakeRequest(401, '') }), /login expired/i);
  await assert.rejects(fetchUsage({ token: 'test-token', request: fakeRequest(302, '') }), /HTTP 302/);
  await assert.rejects(
    fetchUsage({ token: 'test-token', request: fakeRequest(429, '', { 'retry-after': '600' }) }),
    error => error.retryAfterMs === 600000
  );
});

test('interprets both HTTP retry-after formats', () => {
  assert.equal(retryAfterMs('60', 0), 60000);
  assert.equal(retryAfterMs('Thu, 01 Jan 1970 00:01:00 GMT', 0), 60000);
  assert.equal(retryAfterMs('bad', 0), 0);
});

test('tags each failure with a code so callers do not match on message text', async () => {
  const codeOf = async status => {
    try {
      await fetchUsage({ token: 'test-token', request: fakeRequest(status, '') });
    } catch (error) {
      return error.code;
    }
    return null;
  };
  assert.equal(await codeOf(401), CODES.AUTH);
  assert.equal(await codeOf(403), CODES.AUTH);
  assert.equal(await codeOf(429), CODES.RATE_LIMITED);
  assert.equal(await codeOf(500), CODES.HTTP);
  assert.throws(() => parseUsage('{}'), error => error.code === CODES.BAD_RESPONSE);
  const failing = () => {
    const request = new EventEmitter();
    request.end = () => request.emit('error', new Error('offline'));
    return request;
  };
  await assert.rejects(fetchUsage({ token: 'test-token', request: failing }),
    error => error.code === CODES.NETWORK);
});

test('tells the user how to fix an expired login', async () => {
  await assert.rejects(fetchUsage({ token: 'test-token', request: fakeRequest(401, '') }),
    /Open Claude Code/);
});

test('tells the caller which login file was used, but not the token', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-usage-test-'));
  const previous = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, '.credentials.json');
  fs.writeFileSync(file, '{"claudeAiOauth":{"accessToken":"test-token"}}');
  process.env.CLAUDE_CONFIG_DIR = dir;
  const seen = [];
  await fetchUsage({
    onLogin: (...args) => seen.push(args),
    request: fakeRequest(200, '{"five_hour":null}')
  });
  assert.deepEqual(seen, [[file]]);
});

test('treats CLAUDE_CONFIG_DIR as one path, even with a comma in it', () => {
  const paths = credentialPaths({ CLAUDE_CONFIG_DIR: 'D:\Claude, work', USERPROFILE: 'C:\Users\me' });
  assert.deepEqual(paths, [
    path.join('D:\Claude, work', '.credentials.json'),
    path.join('C:\Users\me', '.claude', '.credentials.json')
  ]);
  assert.deepEqual(credentialPaths({ CLAUDE_CONFIG_DIR: '  ', USERPROFILE: 'C:\Users\me' }),
    [path.join('C:\Users\me', '.claude', '.credentials.json')]);
});
