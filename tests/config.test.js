'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');

test('APP_ID in main.js matches build.appId, which Windows notifications rely on', () => {
  // main.js needs Electron, so read it as text instead of requiring it.
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const match = main.match(/const APP_ID = '([^']+)';/);
  assert.ok(match, 'APP_ID constant not found in src/main.js');
  assert.equal(match[1], pkg.build.appId);
});
