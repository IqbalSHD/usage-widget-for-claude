'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { app, BrowserWindow, screen } = require('electron');

const directory = process.env.WIDGET_SMOKE_DATA_DIR;
if (!directory) throw new Error('Run this test using scripts/run-smoke.js.');
app.setPath('userData', directory);
let calls = 0;
let signInCalls = 0;
const usage = require('../src/usage');
usage.fetchUsage = async () => {
  calls++;
  if (calls === 3) throw new usage.UsageError('Claude Code is signed out on Windows.', usage.CODES.SIGNED_OUT);
  if (calls > 1) throw new Error('Could not reach Anthropic. Check your connection.');
  return {
    session: { percent: 41.6, resetAt: null },
    weekly: { percent: 66, resetAt: Date.now() + 86400000 }
  };
};
// Never read the real login or start a real sign-in during the smoke test.
usage.credentialPaths = () => [];
require('../src/signin').startSignIn = () => {
  signInCalls++;
  return 'started';
};
require('../src/main');

async function waitFor(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for the widget.');
}

app.whenReady().then(async () => {
  let win;
  await waitFor(() => {
    win = BrowserWindow.getAllWindows()[0];
    return win && !win.webContents.isLoading() && win.isVisible();
  });
  assert.equal(win.isAlwaysOnTop(), true);
  assert.equal(win.isResizable(), false);
  const displays = screen.getAllDisplays();
  for (const display of displays) {
    const x = display.workArea.x + 16;
    const y = display.workArea.y + 16;
    win.setPosition(x, y);
    const [actualX, actualY] = win.getPosition();
    assert.ok(Math.abs(actualX - x) <= 2 && Math.abs(actualY - y) <= 2);
    assert.equal(screen.getDisplayMatching(win.getBounds()).id, display.id);
  }
  await waitFor(async () =>
    await win.webContents.executeJavaScript("document.getElementById('session-value').textContent") === '42%');
  assert.equal(await win.webContents.executeJavaScript("document.getElementById('session-reset').textContent"), 'Reset unavailable');
  assert.equal(await win.webContents.executeJavaScript("document.getElementById('weekly-value').textContent"), '66%');
  if (process.env.WIDGET_SMOKE_SCREENSHOT) {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(process.env.WIDGET_SMOKE_SCREENSHOT, image.toPNG());
  }
  await win.webContents.executeJavaScript("document.getElementById('refresh').click()");
  await waitFor(async () =>
    await win.webContents.executeJavaScript("document.getElementById('status').textContent.includes('Stale: Could not reach Anthropic')"));
  assert.equal(await win.webContents.executeJavaScript("document.getElementById('session-value').textContent"), '42%');
  if (process.env.WIDGET_SMOKE_ERROR_SCREENSHOT) {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(process.env.WIDGET_SMOKE_ERROR_SCREENSHOT, image.toPNG());
  }
  const signInHidden = () => win.webContents.executeJavaScript("document.getElementById('sign-in').hidden");
  assert.equal(await signInHidden(), true, 'Sign in must stay hidden for a network error');
  await win.webContents.executeJavaScript("document.getElementById('refresh').click()");
  await waitFor(async () => !(await signInHidden()));
  await win.webContents.executeJavaScript("document.getElementById('sign-in').click()");
  await waitFor(async () =>
    await win.webContents.executeJavaScript("document.getElementById('status').textContent.includes('Finish signing in')"));
  assert.equal(signInCalls, 1);
  if (process.env.WIDGET_SMOKE_SIGNIN_SCREENSHOT) {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(process.env.WIDGET_SMOKE_SIGNIN_SCREENSHOT, image.toPNG());
  }
  await win.webContents.executeJavaScript("document.getElementById('hide').click()");
  await waitFor(() => !win.isVisible());
  console.log(`Electron smoke test passed: window placement on ${displays.length} detected display(s), usage display, stale values, sign in, and hide.`);
}).catch(error => {
  console.error(error);
  app.exit(1);
}).then(() => {
  app.quit();
});
