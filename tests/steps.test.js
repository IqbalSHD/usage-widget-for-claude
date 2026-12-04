'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { CODES, UsageError } = require('../src/usage');
const { idleSteps, successSteps, failureSteps, failureNote, loginFolder } = require('../src/steps');

// Marks in order: find, key, send, reply, widget.
const marks = steps => [steps.find, steps.key, steps.send, steps.reply, steps.widget].join(' ');
const error = (code, step) => Object.assign(new UsageError('x', code), { step });

test('shows nothing as done before the first check, and everything after success', () => {
  assert.equal(marks(idleSteps()), 'none none none none none');
  assert.equal(marks(successSteps()), 'ok ok ok ok ok');
});

test('marks the step that failed, and nothing after it', () => {
  for (const [failure, expected] of [
    [error(CODES.NO_LOGIN, 'find'), 'fail none none none none'],
    [error(CODES.CREDENTIALS, 'find'), 'fail none none none none'],
    [error(CODES.CREDENTIALS, 'key'), 'ok fail none none none'],
    [error(CODES.NO_LOGIN, 'key'), 'ok fail none none none'],
    [error(CODES.SIGNED_OUT, 'key'), 'ok fail none none none'],
    [error(CODES.NETWORK), 'ok ok fail none none'],
    [error(CODES.AUTH), 'ok ok ok fail none'],
    [error(CODES.HTTP), 'ok ok ok fail none'],
    [error(CODES.RATE_LIMITED), 'ok ok ok wait none'],
    [error(CODES.BAD_RESPONSE), 'ok ok ok ok fail'],
    [new TypeError('bug'), 'none none none none fail']
  ]) {
    assert.equal(marks(failureSteps(failure)), expected, `${failure.code} ${failure.step}`);
  }
});

test('has a mark for every error code', () => {
  for (const code of Object.values(CODES)) {
    assert.notEqual(marks(failureSteps(error(code))), 'none none none none fail', code);
  }
});

test('never shows the real login path, which holds the Windows user name', () => {
  const home = path.join('C:\\Users\\someone', '.claude', '.credentials.json');
  const custom = path.join('D:\\someone\\claude', '.credentials.json');
  assert.equal(loginFolder(home, {}), '%USERPROFILE%\\.claude');
  assert.equal(loginFolder(custom, { CLAUDE_CONFIG_DIR: 'D:\\someone\\claude' }), 'custom folder (CLAUDE_CONFIG_DIR)');
  assert.equal(loginFolder(home, { CLAUDE_CONFIG_DIR: 'D:\\someone\\claude' }), '%USERPROFILE%\\.claude');
});

test('explains each failure in one short line', () => {
  const notes = new Set();
  for (const code of Object.values(CODES)) {
    for (const step of ['find', 'key']) {
      const note = failureNote(error(code, step));
      assert.notEqual(note, 'The widget hit an error.', code);
      assert.ok(note.length <= 50, `too long to fit one line: ${note}`);
      notes.add(note);
    }
  }
  assert.equal(notes.size, 10);
  assert.equal(failureNote(new TypeError('bug')), 'The widget hit an error.');
});
