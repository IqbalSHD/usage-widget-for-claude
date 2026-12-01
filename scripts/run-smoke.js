'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

// Each entry runs in Electron with a throwaway settings directory.
const entries = {
  smoke: path.join(__dirname, '..', 'tests', 'smoke.js'),
  'live-smoke': path.join(__dirname, '..', 'tests', 'live-smoke.js'),
  screenshot: path.join(__dirname, 'screenshot.js')
};
const testName = process.argv[2];
if (!Object.hasOwn(entries, testName)) {
  console.error(`Use: node scripts/run-smoke.js ${Object.keys(entries).join('|')}`);
  process.exit(1);
}
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-widget-test-'));
const child = spawn(require('electron'), [entries[testName]], {
  stdio: 'inherit',
  env: { ...process.env, WIDGET_SMOKE_DATA_DIR: directory }
});
child.on('error', error => {
  console.error('Could not launch Electron:', error.message);
  process.exitCode = 1;
});
child.on('close', code => {
  try {
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  } catch (error) {
    console.error('Could not remove the test data directory:', error.message);
    process.exitCode = 1;
  }
  if (code !== 0) process.exitCode = 1;
});
