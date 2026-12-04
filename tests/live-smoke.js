'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const directory = process.env.WIDGET_SMOKE_DATA_DIR;
if (!directory) throw new Error('Run this test using scripts/run-smoke.js.');
app.setPath('userData', directory);
const usage = require('../src/usage');
const actualFetch = usage.fetchUsage;
let observed;
let failure;
usage.fetchUsage = async options => {
  try {
    observed = await actualFetch(options);
    return observed;
  } catch (error) {
    failure = error;
    throw error;
  }
};
require('../src/main');
// This test runs from source, so the real startup setting is never touched.

async function waitFor(check) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (failure) throw failure;
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for live usage.');
}

app.whenReady().then(async () => {
  let win;
  await waitFor(() => {
    win = BrowserWindow.getAllWindows()[0];
    return observed && win && !win.webContents.isLoading() && win.isVisible();
  });
  for (const name of ['session', 'weekly']) {
    const expected = observed[name] ? `${Math.round(observed[name].percent)}%` : '--';
    await waitFor(async () =>
      await win.webContents.executeJavaScript(`document.getElementById('${name}-value').textContent`) === expected);
  }
  await waitFor(async () => await win.webContents.executeJavaScript(
    "document.querySelectorAll('.leg.ok').length + document.querySelectorAll('#node-widget.ok').length") === 5);
  const saved = fs.readFileSync(path.join(directory, 'settings.json'), 'utf8');
  assert.equal(saved.includes(usage.readToken()), false);
  assert.equal(win.isAlwaysOnTop(), true);
  console.log('Live smoke test passed: authenticated usage is displayed and the token is not cached.');
}).catch(error => {
  console.error(error.message);
  app.exit(1);
}).then(() => app.quit());
