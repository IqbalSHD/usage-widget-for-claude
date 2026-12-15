'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, screen, shell } = require('electron');

const directory = process.env.WIDGET_SMOKE_DATA_DIR;
if (!directory) throw new Error('Run this test using scripts/run-smoke.js.');
app.setPath('userData', directory);

// Never read the real login or call Anthropic: both are replaced by `scenario`.
const usage = require('../src/usage');
const { CODES, UsageError } = usage;
const file = path.join('C:\\Users\\someone', '.claude', '.credentials.json');
const fail = (message, code, extra) => Object.assign(new UsageError(message, code), extra);
let scenario = 'ok';
let requests = 0;
const failures = {
  network: ['Could not reach Anthropic. Check your connection.', CODES.NETWORK],
  refused: ['Claude login expired. Open Claude Code to renew it.', CODES.AUTH],
  badreply: ['Anthropic returned an unexpected usage response.', CODES.BAD_RESPONSE],
  ratelimit: ['Anthropic rate limited requests. Waiting before retrying.', CODES.RATE_LIMITED]
};
usage.fetchUsage = async ({ onLogin }) => {
  requests++;
  if (scenario === 'nofile') {
    throw fail('No Claude login file. Install Claude Code and sign in.', CODES.NO_LOGIN, { step: 'find', file: null });
  }
  if (scenario === 'signedout') {
    throw fail('Claude Code is signed out. Open it and sign in.', CODES.SIGNED_OUT, { step: 'key', file });
  }
  onLogin(file);
  if (failures[scenario]) throw fail(...failures[scenario]);
  return {
    session: { percent: 41.6, resetAt: null },
    weekly: { percent: 66, resetAt: Date.now() + 86400000 }
  };
};

// Never show a real dialog or open a real file.
let answer = 1;
let questions = 0;
const opened = [];
dialog.showMessageBox = async () => {
  questions++;
  return { response: answer };
};
shell.openPath = async target => {
  opened.push(target);
  return '';
};

// Never touch the real Windows startup setting: pretend to be installed and
// keep the setting here.
let packaged = true;
let openAtLogin = false;
Object.defineProperty(app, 'isPackaged', { configurable: true, get: () => packaged });
app.getLoginItemSettings = () => ({ openAtLogin, executableWillLaunchAtLogin: openAtLogin });
app.setLoginItemSettings = settings => { openAtLogin = settings.openAtLogin; };
require('../src/main');

// Marks in order: find, key, send, reply, widget. Then the failed step, the line
// under it, and the message when closed. Rate limit is last because the widget
// then refuses to try again for several minutes.
const cases = [
  ['nofile', 'fail none none none none', 'find', 'Not found', 'No Claude login file'],
  ['signedout', 'ok fail none none none', 'key', 'signed out', 'signed out'],
  ['network', 'ok ok fail none none', 'send', 'No connection', 'Could not reach Anthropic'],
  ['refused', 'ok ok ok fail none', 'reply', 'Key refused', 'login expired'],
  ['badreply', 'ok ok ok ok fail', 'widget', 'Not understood', 'unexpected usage response'],
  ['ratelimit', 'ok ok ok wait none', 'reply', 'Too many requests', 'rate limited']
];
const names = ['find', 'key', 'send', 'reply', 'widget'];
const CLOSED = 184;
const OPEN = 454;

async function waitFor(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for the widget.');
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const near = (actual, expected, what) =>
  assert.ok(Math.abs(actual - expected) <= 2, `${what}: ${actual}, expected ${expected}`);

app.whenReady().then(async () => {
  let win;
  await waitFor(() => {
    win = BrowserWindow.getAllWindows()[0];
    return win && !win.webContents.isLoading() && win.isVisible();
  });
  const run = code => win.webContents.executeJavaScript(code);
  const text = id => run(`document.getElementById('${id}').textContent`);
  const marks = () => run(`['step-find', 'step-key', 'step-send', 'step-reply', 'node-widget']
    .map(id => document.getElementById(id).classList[1]).join(' ')`);
  const listMarks = () => run(`${JSON.stringify(names)}
    .map(name => document.getElementById('item-' + name).className).join(' ')`);
  const click = id => run(`document.getElementById('${id}').click()`);
  const isOpen = () => run("!document.getElementById('details').hidden");
  const settings = () => JSON.parse(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8'));
  const setOpen = async open => {
    if (await isOpen() === open) return;
    await click('expand');
    await waitFor(async () => await isOpen() === open &&
      Math.abs(await run('window.innerHeight') - (open ? OPEN : CLOSED)) <= 2);
  };
  // Nothing may be cut off by the fixed window size.
  const assertFits = async name => assert.ok(await run(`(() => {
    const status = document.getElementById('status');
    const bottom = document.querySelector('footer').getBoundingClientRect().bottom;
    const oneLine = [...document.querySelectorAll('.explain span')]
      .every(span => span.getBoundingClientRect().height <= 18);
    return bottom <= window.innerHeight - 1 && status.scrollHeight <= status.clientHeight + 1 && oneLine;
  })()`), `text is cut off or wraps: ${name}`);
  const save = async name => {
    if (!process.env.WIDGET_SMOKE_STATES_DIR) return;
    await pause(200);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(process.env.WIDGET_SMOKE_STATES_DIR, `${name}.png`), image.toPNG());
  };

  assert.equal(win.isAlwaysOnTop(), true);
  assert.equal(win.isResizable(), false);

  // Closed at first: usage only.
  await waitFor(async () => await text('session-value') === '42%');
  assert.equal(await text('session-reset'), 'Reset unavailable');
  assert.equal(await text('weekly-value'), '66%');
  // The line for time passed: none without a reset time; 6 of 7 days with the reset a day away.
  const pace = name => run(`(() => {
    const line = document.getElementById('${name}-pace');
    return { shown: getComputedStyle(line).display !== 'none', left: parseFloat(line.style.left),
      title: document.getElementById('${name}-track').title };
  })()`);
  const sessionPace = await pace('session');
  assert.equal(sessionPace.shown, false);
  assert.equal(sessionPace.title, '42% used');
  const weeklyPace = await pace('weekly');
  assert.equal(weeklyPace.shown, true);
  assert.ok(Math.abs(weeklyPace.left - 600 / 7) < 0.5, `weekly line at ${weeklyPace.left}%`);
  assert.equal(weeklyPace.title, '66% used after 86% of the 7 days. The line marks the time passed.');
  assert.equal(await isOpen(), false);
  near(win.getBounds().height, CLOSED, 'closed height');
  await assertFits('closed');
  await save('success-closed');

  // Opening and closing on every screen keeps the size and the place.
  const displays = screen.getAllDisplays();
  for (const display of displays) {
    const x = display.workArea.x + 16;
    const y = display.workArea.y + 16;
    win.setPosition(x, y);
    for (let round = 0; round < 2; round++) {
      for (const [open, height] of [[true, OPEN], [false, CLOSED]]) {
        await setOpen(open);
        const bounds = win.getBounds();
        near(bounds.width, 360, 'width');
        near(bounds.height, height, 'height');
        near(bounds.x, x, 'x');
        near(bounds.y, y, 'y');
        assert.equal(screen.getDisplayMatching(bounds).id, display.id);
      }
    }
  }

  // Near the bottom of a screen it moves up to fit, then goes back.
  const area = screen.getPrimaryDisplay().workArea;
  const low = area.y + area.height - CLOSED - 4;
  win.setPosition(area.x + 16, low);
  await pause(700);
  await setOpen(true);
  near(win.getBounds().y, area.y + area.height - OPEN, 'moved up');
  await pause(700);
  near(settings().position.y, low, 'saved position while open');
  assert.equal(settings().expanded, true);
  await setOpen(false);
  near(win.getBounds().y, low, 'moved back');
  assert.equal(settings().expanded, false);
  win.setPosition(area.x + 16, area.y + 16);

  await setOpen(true);
  assert.equal(await marks(), 'ok ok ok ok ok');
  assert.equal(await listMarks(), 'ok ok ok ok ok');
  assert.match(await text('note-find'), /\.credentials\.json/);
  assert.equal(await run("document.getElementById('step-reply').title"), 'Step 4: Get your usage back (worked)');
  assert.equal(await run("document.getElementById('node-widget').title"), 'Step 5: Show it in this widget (worked)');
  assert.match(await text('folder'), /^Folder: %USERPROFILE%\\\.claude · changed|^Folder: %USERPROFILE%\\\.claude$/);
  assert.doesNotMatch(await run('document.documentElement.innerHTML'), /someone/);
  await assertFits('success');
  await save('success');

  // The login file opens only after a yes.
  await click('node-file');
  await waitFor(() => questions === 1);
  await pause(200);
  assert.deepEqual(opened, []);
  answer = 0;
  await click('node-file');
  await waitFor(() => opened.length === 1);
  assert.deepEqual(opened, [file]);

  // Start with Windows: off at first, and the box turns it on and off.
  const box = () => run(`(() => {
    const input = document.getElementById('startup');
    return [input.checked, input.disabled, document.getElementById('startup-hint').hidden].join(' ');
  })()`);
  assert.equal(await box(), 'false false true');
  await click('startup');
  await waitFor(async () => openAtLogin && await box() === 'true false true');
  await click('startup');
  await waitFor(async () => !openAtLogin && await box() === 'false false true');
  // Run from source, it is greyed out.
  packaged = false;
  await setOpen(false);
  await setOpen(true);
  assert.equal(await box(), 'false true false');
  await assertFits('from source');
  await save('from-source');
  packaged = true;
  await setOpen(false);
  await setOpen(true);

  for (const [name, expected, failed, note, message] of cases) {
    scenario = name;
    await click('refresh');
    await waitFor(async () => (await text(`note-${failed}`)).includes(note));
    assert.equal(await marks(), expected, name);
    assert.equal(await listMarks(), expected, name);
    const after = names.slice(names.indexOf(failed) + 1);
    for (const later of after) assert.match(await text(`note-${later}`), /^Not done/, name);
    // The last good numbers stay, labelled as old.
    assert.equal(await text('session-value'), '42%');
    assert.equal(await text('status'), 'Stale: old numbers');
    assert.equal(await run("document.getElementById('node-file').disabled"), name === 'nofile', name);
    await assertFits(name);
    await save(name);

    await setOpen(false);
    assert.match(await text('status'), /^Stale: /);
    assert.ok((await text('status')).includes(message), name);
    await assertFits(`${name} closed`);
    await save(`${name}-closed`);
    await setOpen(true);
  }

  // Manual refreshes cannot bypass the wait, and repeated 429s back off.
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    let before = requests;
    await click('refresh');
    await pause(300);
    assert.equal(requests, before);
    assert.equal(await marks(), 'ok ok ok wait none');

    now += 5 * 60000;
    await click('refresh');
    await waitFor(() => requests === before + 1);
    before = requests;
    now += 5 * 60000;
    await click('refresh');
    await pause(300);
    assert.equal(requests, before);

    now += 5 * 60000;
    scenario = 'ok';
    await click('refresh');
    await waitFor(async () => requests === before + 1 && await marks() === 'ok ok ok ok ok');

    scenario = 'ratelimit';
    before = requests;
    await click('refresh');
    await waitFor(async () => requests === before + 1 && await marks() === 'ok ok ok wait none');
    scenario = 'ok';
    now += 5 * 60000;
    before = requests;
    await click('refresh');
    await waitFor(async () => requests === before + 1 && await marks() === 'ok ok ok ok ok');
  } finally {
    Date.now = realNow;
  }

  await click('hide');
  await waitFor(() => !win.isVisible());
  console.log(`Electron smoke test passed: pace line, closed and open on ${displays.length} detected display(s), login file asks first, Start with Windows, ${cases.length} failure cases, stale values, and hide.`);
}).catch(error => {
  console.error(error);
  app.exit(1);
}).then(() => {
  app.quit();
});
