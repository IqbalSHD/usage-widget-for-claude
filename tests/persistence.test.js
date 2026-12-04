'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../src/store');
const { restorePosition } = require('../src/position');

test('saves and restores non-secret state, and reports corrupt settings', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-widget-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'settings.json');
  const data = store.defaults();
  data.position = { x: -1200, y: 30 };
  data.cache = { updatedAt: 123, usage: { session: { percent: 35, resetAt: null }, weekly: null } };
  store.save(file, data);
  assert.deepEqual(store.load(file), data);
  fs.writeFileSync(file, '{broken');
  assert.throws(() => store.load(file), /valid JSON/);
  fs.writeFileSync(file, JSON.stringify({ ...data, cache: { updatedAt: 1, usage: {} } }));
  assert.throws(() => store.load(file), /invalid data/);
});

test('restores negative monitor coordinates and recovers from missing displays', () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const displays = [
    { workArea: primary },
    { workArea: { x: -1920, y: 0, width: 1920, height: 1040 } }
  ];
  const size = { width: 360, height: 202 };
  assert.deepEqual(restorePosition({ x: -1400, y: 20 }, displays, primary, size), { x: -1400, y: 20 });
  assert.deepEqual(restorePosition({ x: -1400, y: 20 }, displays.slice(0, 1), primary, size), { x: 1544, y: 16 });
  assert.deepEqual(restorePosition({ x: -350, y: 20 }, displays.slice(0, 1), primary, size), { x: 1544, y: 16 });
});

test('backs up corrupt settings and starts with defaults instead of failing', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-widget-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'settings.json');

  assert.deepEqual(store.loadOrRecover(file), { data: store.defaults(), recovered: false });

  fs.writeFileSync(file, '{broken');
  assert.deepEqual(store.loadOrRecover(file), { data: store.defaults(), recovered: true });
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{broken');

  // A second corruption replaces the older backup.
  fs.writeFileSync(file, JSON.stringify({ version: 99 }));
  assert.equal(store.loadOrRecover(file).recovered, true);
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{"version":99}');

  const valid = { ...store.defaults(), position: { x: 5, y: 6 } };
  store.save(file, valid);
  assert.deepEqual(store.loadOrRecover(file), { data: valid, recovered: false });
});

test('remembers whether the details are open, and accepts settings without it', () => {
  assert.equal(store.defaults().expanded, false);
  const older = store.defaults();
  delete older.expanded;
  assert.equal(store.validate(older), true);
  assert.equal(store.validate({ ...store.defaults(), expanded: true }), true);
  assert.equal(store.validate({ ...store.defaults(), expanded: 'yes' }), false);
});
