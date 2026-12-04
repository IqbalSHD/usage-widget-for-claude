'use strict';

// Captures the README screenshots from fake data. Run with: npm run screenshots
// Writes docs/widget.png (normal), docs/widget-details.png (details open)
// and docs/widget-stale.png (red + stale).

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const directory = process.env.WIDGET_SMOKE_DATA_DIR;
if (!directory) throw new Error('Run this script using: npm run screenshots');
app.setPath('userData', directory);

const minutes = value => value * 60 * 1000;
const samples = [
  {
    session: { percent: 42, resetAt: Date.now() + minutes(134) + 30000 },
    weekly: { percent: 78, resetAt: Date.now() + minutes(3 * 1440 + 8 * 60) + 30000 }
  },
  {
    session: { percent: 93, resetAt: Date.now() + minutes(47) + 30000 },
    weekly: { percent: 81, resetAt: Date.now() + minutes(3 * 1440 + 7 * 60) + 30000 }
  }
];
let calls = 0;
const usage = require('../src/usage');
usage.fetchUsage = async ({ onLogin }) => {
  // A made-up login file, so real details never reach the pictures.
  onLogin('example');
  calls++;
  if (calls === 1) return samples[0];
  if (calls === 2) return samples[1];
  throw new usage.UsageError('Could not reach Anthropic. Check your connection.', usage.CODES.NETWORK);
};
// Look like the installed app, without reading the real Windows startup setting.
Object.defineProperty(app, 'isPackaged', { configurable: true, get: () => true });
app.getLoginItemSettings = () => ({ openAtLogin: false, executableWillLaunchAtLogin: false });
require('../src/main');

const output = path.join(__dirname, '..', 'docs');
const read = (win, id) => win.webContents.executeJavaScript(`document.getElementById('${id}').textContent`);

async function waitFor(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for the widget.');
}

async function capture(win, file) {
  // Wait one extra frame so the countdown text has been painted.
  await new Promise(resolve => setTimeout(resolve, 300));
  const image = await win.webContents.capturePage();
  fs.writeFileSync(path.join(output, file), image.toPNG());
  console.log(`Saved docs/${file}`);
}

app.whenReady().then(async () => {
  fs.mkdirSync(output, { recursive: true });
  let win;
  await waitFor(() => {
    win = BrowserWindow.getAllWindows()[0];
    return win && !win.webContents.isLoading() && win.isVisible();
  });
  await waitFor(async () => await read(win, 'weekly-value') === '78%');
  await capture(win, 'widget.png');

  const press = id => win.webContents.executeJavaScript(`document.getElementById('${id}').click()`);
  await press('expand');
  await waitFor(() => win.getBounds().height > 300);
  await capture(win, 'widget-details.png');
  await press('expand');
  await waitFor(() => win.getBounds().height < 300);

  const click = () => press('refresh');
  await click();
  await waitFor(async () => await read(win, 'session-value') === '93%');
  await click();
  await waitFor(async () => (await read(win, 'status')).startsWith('Stale:'));
  await capture(win, 'widget-stale.png');
}).catch(error => {
  console.error(error);
  app.exit(1);
}).then(() => app.quit());
