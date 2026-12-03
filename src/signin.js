'use strict';

// Starts Claude Code's own sign-in (`claude auth login`) in a console window.
// The widget never sees a password and never reads, writes or stores a token
// here: Claude Code writes .credentials.json itself, and usage.js reads it.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SETUP_URL = 'https://code.claude.com/docs/en/setup';

// Characters cmd.exe could still interpret inside a quoted path, plus control
// characters. Windows paths can't contain `"`, but be explicit.
const UNSAFE_PATH = /["%!\u0000-\u001f]/;
// `start` runs a .cmd file through a second cmd.exe, which strips the quotes
// again when the path contains one of these, so they are refused for .cmd only.
// A refused path gets the manual steps instead.
const UNSAFE_CMD_PATH = /[&|<>^()@]/;

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function pathValue(env) {
  // process.env ignores case on Windows; a plain object (as in tests) doesn't.
  const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH');
  return key && typeof env[key] === 'string' ? env[key] : '';
}

// Finds the standalone Claude Code. The copy bundled inside the Claude desktop
// app is deliberately not searched: it takes its login from the desktop app,
// so running it would not write a token for the widget to read.
function findClaude(env = process.env, exists = isFile) {
  const candidates = [];
  // The native installer's location. Checked directly because a widget that
  // started before the install still has the old PATH.
  if (env.USERPROFILE) candidates.push(path.win32.join(env.USERPROFILE, '.local', 'bin', 'claude.exe'));
  for (const entry of pathValue(env).split(';')) {
    const dir = entry.trim().replace(/^"(.*)"$/, '$1');
    // Relative PATH entries would resolve against the current folder.
    if (!dir || !path.win32.isAbsolute(dir)) continue;
    candidates.push(path.win32.join(dir, 'claude.exe'), path.win32.join(dir, 'claude.cmd'));
  }
  return candidates.find(file => exists(file)) || null;
}

// Returns the cmd.exe arguments that open `<exe> auth login` in a new console
// window, or null if the path is not one the widget is willing to pass to cmd.
// `start` is needed because a console program started from a GUI app has no
// usable console otherwise, and because Node won't spawn a .cmd file directly.
function buildCommand(exe) {
  if (typeof exe !== 'string' || !path.win32.isAbsolute(exe) || UNSAFE_PATH.test(exe)) return null;
  const name = path.win32.basename(exe).toLowerCase();
  if (name !== 'claude.exe' && !(name === 'claude.cmd' && !UNSAFE_CMD_PATH.test(exe))) return null;
  return ['/d', '/s', '/c', `"start "Claude Code sign-in" "${exe}" auth login"`];
}

// Returns 'started', 'not-installed' or 'failed'.
function startSignIn({ env = process.env, exists = isFile, run = spawn } = {}) {
  const exe = findClaude(env, exists);
  if (!exe) return 'not-installed';
  const args = buildCommand(exe);
  if (!args) return 'failed';
  const cmd = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
  try {
    const child = run(cmd, args, {
      cwd: env.USERPROFILE || undefined,
      detached: true,
      stdio: 'ignore',
      // Hides only the cmd.exe wrapper; `start` opens a visible window.
      windowsHide: true,
      // The quoting above is written for cmd.exe; don't let Node re-quote it.
      windowsVerbatimArguments: true
    });
    child.on('error', () => {});
    child.unref();
    return 'started';
  } catch {
    return 'failed';
  }
}

// A cheap fingerprint of the credential files (modified times only, never the
// contents), used to notice when Claude Code has written a new login.
function credentialsStamp(paths, stat = fs.statSync) {
  return paths.map(file => {
    try {
      return stat(file).mtimeMs;
    } catch {
      return null;
    }
  }).join('|');
}

module.exports = { SETUP_URL, findClaude, buildCommand, startSignIn, credentialsStamp };
