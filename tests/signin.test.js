'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { findClaude, buildCommand, startSignIn, credentialsStamp } = require('../src/signin');

const NATIVE = 'C:\\Users\\me\\.local\\bin\\claude.exe';
const existsOnly = (...files) => file => files.includes(file);

test('prefers the native install, even when PATH has not picked it up yet', () => {
  const env = { USERPROFILE: 'C:\\Users\\me', Path: 'C:\\npm' };
  assert.equal(findClaude(env, existsOnly(NATIVE, 'C:\\npm\\claude.cmd')), NATIVE);
});

test('searches PATH folders in order, .exe before .cmd, with any case of PATH', () => {
  const env = { PATH: 'C:\\first;"C:\\with space";C:\\later' };
  assert.equal(findClaude(env, existsOnly('C:\\with space\\claude.cmd', 'C:\\later\\claude.exe')),
    'C:\\with space\\claude.cmd');
  assert.equal(findClaude({ pAtH: 'C:\\a' }, existsOnly('C:\\a\\claude.cmd', 'C:\\a\\claude.exe')),
    'C:\\a\\claude.exe');
});

test('ignores relative PATH entries and returns null when Claude Code is missing', () => {
  assert.equal(findClaude({ PATH: '.;bin;' }, () => true), null);
  assert.equal(findClaude({ PATH: 'C:\\Windows' }, () => false), null);
  assert.equal(findClaude({}, () => true), null);
});

test('only looks for claude.exe and claude.cmd, never the desktop app helpers', () => {
  const seen = [];
  findClaude({ USERPROFILE: 'C:\\Users\\me', PATH: 'C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps' },
    file => { seen.push(file); return false; });
  assert.ok(seen.length > 0);
  assert.ok(seen.every(file => /\\claude\.(exe|cmd)$/.test(file)), seen.join(', '));
});

test('quotes the path for cmd.exe and runs auth login in a new window', () => {
  assert.deepEqual(buildCommand('C:\\Program Files\\Claude Code\\claude.exe'), [
    '/d', '/s', '/c', '"start "Claude Code sign-in" "C:\\Program Files\\Claude Code\\claude.exe" auth login"'
  ]);
  assert.ok(buildCommand('C:\\Users\\Jo Ann\\AppData\\Roaming\\npm\\claude.cmd'));
  // Quotes protect these for an .exe; only a .cmd goes through a second cmd.exe.
  assert.ok(buildCommand('C:\\Program Files (x86)\\A & B\\claude.exe'));
});

test('refuses paths that cmd.exe could still interpret, or that are not Claude Code', () => {
  for (const bad of ['C:\\100%\\claude.exe', 'C:\\x!y\\claude.exe', 'C:\\a"b\\claude.exe',
    'C:\\a & b\\claude.cmd', 'C:\\a|b\\claude.cmd', 'C:\\a^b\\claude.cmd', 'C:\\x (y)\\claude.cmd',
    'C:\\a@b\\claude.cmd',
    'C:\\a\nb\\claude.exe', 'claude.exe', 'C:\\bin\\notclaude.exe', 'C:\\bin\\claude.bat', null]) {
    assert.equal(buildCommand(bad), null, String(bad));
  }
});

test('startSignIn launches cmd.exe detached, or reports why it could not', () => {
  const calls = [];
  const run = (file, args, options) => {
    calls.push({ file, args, options });
    const child = new EventEmitter();
    child.unref = () => {};
    return child;
  };
  const env = { USERPROFILE: 'C:\\Users\\me', SystemRoot: 'C:\\Windows' };
  assert.equal(startSignIn({ env, exists: existsOnly(NATIVE), run }), 'started');
  assert.equal(calls[0].file, 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(calls[0].args.at(-1), `"start "Claude Code sign-in" "${NATIVE}" auth login"`);
  assert.equal(calls[0].options.detached, true);
  assert.equal(calls[0].options.windowsVerbatimArguments, true);
  assert.equal(calls[0].options.cwd, 'C:\\Users\\me');

  assert.equal(startSignIn({ env, exists: () => false, run }), 'not-installed');
  assert.equal(startSignIn({ env: { PATH: 'C:\\100%' }, exists: () => true, run }), 'failed');
  assert.equal(startSignIn({ env, exists: existsOnly(NATIVE), run: () => { throw new Error('no'); } }), 'failed');
  assert.equal(calls.length, 1);
});

test('credentialsStamp changes when a credential file appears or is rewritten', () => {
  const times = { 'a.json': 100 };
  const stat = file => {
    if (!(file in times)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return { mtimeMs: times[file] };
  };
  const before = credentialsStamp(['a.json', 'b.json'], stat);
  assert.equal(credentialsStamp(['a.json', 'b.json'], stat), before);
  times['b.json'] = 200;
  assert.notEqual(credentialsStamp(['a.json', 'b.json'], stat), before);
});
