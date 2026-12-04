'use strict';

// Turns the result of a refresh into the marks of the workflow display.

const path = require('node:path');
const { CODES } = require('./usage');

// The widget's work, in order: look for the login file, get the key from it,
// send the key to Anthropic, get the usage back, show it.
// A mark is 'ok', 'fail', 'wait' or 'none' (not done).
const ORDER = ['find', 'key', 'send', 'reply', 'widget'];

const allSteps = mark => Object.fromEntries(ORDER.map(name => [name, mark]));
const idleSteps = () => allSteps('none');
const successSteps = () => allSteps('ok');

// Everything before `step` worked, nothing after it was done.
function stoppedAt(step, mark = 'fail') {
  const at = ORDER.indexOf(step);
  return Object.fromEntries(ORDER.map((name, index) =>
    [name, index < at ? 'ok' : index === at ? mark : 'none']));
}

function failureSteps(error) {
  switch (error?.code) {
    case CODES.NO_LOGIN:
    case CODES.SIGNED_OUT:
    case CODES.CREDENTIALS:
      return stoppedAt(error.step === 'key' ? 'key' : 'find');
    case CODES.NETWORK:
      return stoppedAt('send');
    case CODES.AUTH:
    case CODES.HTTP:
      return stoppedAt('reply');
    case CODES.RATE_LIMITED:
      return stoppedAt('reply', 'wait');
    case CODES.BAD_RESPONSE:
      return stoppedAt('widget');
    default:
      // Not one of the expected failures, so the fault is the widget's own.
      return { ...idleSteps(), widget: 'fail' };
  }
}

// The short line shown under the step that failed: the problem and what to do.
function failureNote(error) {
  switch (error?.code) {
    case CODES.NO_LOGIN:
      return error.step === 'key'
        ? 'No Claude login in it. Sign in with Claude Code.'
        : 'Not found. Install Claude Code and sign in.';
    case CODES.CREDENTIALS:
      return error.step === 'key'
        ? 'File is damaged. Sign in again in Claude Code.'
        : 'Found, but cannot be opened.';
    case CODES.SIGNED_OUT:
      return 'Key is blank: signed out. Sign in again.';
    case CODES.NETWORK:
      return 'No connection. Check your internet.';
    case CODES.AUTH:
      return 'Key refused. Open Claude Code, then Refresh.';
    case CODES.RATE_LIMITED:
      return 'Too many requests. Retrying later.';
    case CODES.HTTP:
      return 'Anthropic sent an error. Try again later.';
    case CODES.BAD_RESPONSE:
      return 'Not understood. The widget may need an update.';
    default:
      return 'The widget hit an error.';
  }
}

// The login folder as shown on screen. Never the real path, which would put the
// Windows user name into screenshots.
function loginFolder(file, env = process.env) {
  const configured = typeof env.CLAUDE_CONFIG_DIR === 'string' ? env.CLAUDE_CONFIG_DIR.trim() : '';
  if (configured && file === path.join(configured, '.credentials.json')) {
    return 'custom folder (CLAUDE_CONFIG_DIR)';
  }
  return '%USERPROFILE%\\.claude';
}

module.exports = { idleSteps, successSteps, failureSteps, failureNote, loginFolder };
