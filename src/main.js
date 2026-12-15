'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, screen, shell } = require('electron');
const { fetchUsage, CODES } = require('./usage');
const { REFRESH_MS, rateLimitDelay } = require('./refresh');
const { idleSteps, successSteps, failureSteps, failureNote, loginFolder } = require('./steps');
const { evaluateAlerts } = require('./alerts');
const { restorePosition } = require('./position');
const storage = require('./store');

// Must equal build.appId in package.json, or Windows notifications break in the installed app.
const APP_ID = 'io.github.iqbalshd.usage-widget-for-claude';
const APP_NAME = 'Usage Widget for Claude';
// Closed: usage only. Open: also the steps, below.
const SIZE = { width: 360, height: 184 };
const OPEN_SIZE = { width: 360, height: 454 };
const ICON = path.join(__dirname, '..', 'assets', 'tray.ico');

let widget;
let tray;
let store;
let storeFile;
let timer;
let moveTimer;
let inFlight = false;
let retryNotBefore = 0;
let rateLimitBackoff = 0;
let quitting = false;
// Full path of the login file. Kept here, never sent to the page.
let loginFile = null;
let askingToOpen = false;
// Set when opening the details had to move the window up to stay on screen.
let shift = null;
// Shown for the whole session so a refresh doesn't immediately clear it.
let settingsNotice = '';
const notifications = new Set();
const state = {
  usage: null,
  updatedAt: null,
  loading: false,
  error: 'Waiting for first update.',
  warning: '',
  // Marks of the workflow display; they describe the last real attempt.
  steps: idleSteps(),
  // Explains the failed step, if one failed.
  note: '',
  // Where the login was read from: { folder, changedAt }. Never the token.
  login: null,
  expanded: false,
  // The "Start with Windows" setting, read from Windows each time.
  startup: { available: false, enabled: false }
};

// Windows keeps this setting, so it is not saved by the widget. It can also be
// switched off in Task Manager, which `openAtLogin` alone would not show.
function startupEnabled() {
  if (!app.isPackaged) return false;
  const settings = app.getLoginItemSettings();
  return settings.openAtLogin && settings.executableWillLaunchAtLogin !== false;
}

function publish() {
  state.startup = { available: app.isPackaged, enabled: startupEnabled() };
  if (widget && !widget.isDestroyed()) widget.webContents.send('usage-state', state);
  if (tray && !tray.isDestroyed()) {
    tray.setToolTip(state.error ? `Claude usage: ${state.error}`.slice(0, 120) : APP_NAME);
  }
}

function persist(next) {
  try {
    storage.save(storeFile, next);
    store = next;
    return true;
  } catch (error) {
    state.warning = error.message;
    publish();
    return false;
  }
}

function schedule(delay) {
  clearTimeout(timer);
  timer = setTimeout(refresh, Math.min(Math.max(0, delay), 2147483647));
}

function showNotifications(items) {
  if (!items.length) return;
  if (!Notification.isSupported()) {
    state.warning = 'Windows notifications are not supported.';
    publish();
    return;
  }
  for (const item of items) {
    const label = item.name === 'session' ? 'Session' : 'Weekly';
    const notification = new Notification({
      title: 'Claude usage warning',
      body: `${label} usage crossed ${item.crossed.map(value => `${value}%`).join(' and ')} (now ${Math.round(item.percent)}%).`,
      icon: ICON
    });
    notifications.add(notification);
    notification.on('failed', () => {
      notifications.delete(notification);
      state.warning = 'Windows could not show a usage notification.';
      publish();
    });
    notification.on('close', () => notifications.delete(notification));
    notification.on('click', () => {
      notifications.delete(notification);
      showWidget();
    });
    notification.show();
  }
}

function setLogin(file) {
  loginFile = file || null;
  state.login = null;
  if (!loginFile) return;
  let changedAt = null;
  try {
    changedAt = fs.statSync(loginFile).mtimeMs;
  } catch {
    // The folder is still worth showing without a time.
  }
  state.login = { folder: loginFolder(loginFile), changedAt };
}

// The file holds the login key, so ask before showing it on screen.
async function openLoginFile() {
  const file = loginFile;
  if (!file || askingToOpen) return;
  askingToOpen = true;
  try {
    const { response } = await dialog.showMessageBox(widget, {
      type: 'warning',
      title: APP_NAME,
      message: 'Open your login file?',
      detail: 'It contains your Claude login key. Do not share it or show it to others. Changing the file can sign you out.',
      buttons: ['Open file', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    });
    if (response !== 0) return;
    // Opens in whichever program Windows uses for .json files.
    if (await shell.openPath(file)) {
      state.warning = 'Windows could not open the login file.';
      publish();
    }
  } finally {
    askingToOpen = false;
  }
}

async function refresh() {
  if (inFlight) return;
  if (Date.now() < retryNotBefore) {
    state.error = 'Anthropic rate limited requests. Waiting before retrying.';
    publish();
    schedule(retryNotBefore - Date.now());
    return;
  }
  inFlight = true;
  clearTimeout(timer);
  state.loading = true;
  publish();
  let delay = REFRESH_MS;
  try {
    const usage = await fetchUsage({ onLogin: setLogin });
    const updatedAt = Date.now();
    const alerts = evaluateAlerts(store.alerts, usage, updatedAt);
    state.steps = successSteps();
    state.note = '';
    state.usage = usage;
    state.updatedAt = updatedAt;
    state.error = '';
    state.warning = settingsNotice;
    retryNotBefore = 0;
    rateLimitBackoff = 0;
    if (persist({ ...store, cache: { usage, updatedAt }, alerts: alerts.next })) {
      showNotifications(alerts.notifications);
    }
  } catch (error) {
    state.error = error.message || 'Usage refresh failed.';
    state.steps = failureSteps(error);
    state.note = failureNote(error);
    // Errors from reading the login say which file was found, if any.
    if (error.step) setLogin(error.file);
    if (error.code === CODES.RATE_LIMITED) {
      const retry = rateLimitDelay(rateLimitBackoff, error.retryAfterMs);
      rateLimitBackoff = retry.backoff;
      delay = retry.delay;
      retryNotBefore = Date.now() + delay;
    }
  } finally {
    inFlight = false;
    state.loading = false;
    publish();
    if (!quitting) schedule(delay);
  }
}

const currentSize = () => state.expanded ? OPEN_SIZE : SIZE;

function currentPosition() {
  const [x, y] = widget.getPosition();
  return { x, y };
}

// Where the closed widget belongs. This is what gets saved, so that opening the
// details near the bottom of a screen does not slowly move the widget up.
function homePosition() {
  const position = currentPosition();
  const untouched = shift && Math.abs(position.x - shift.to.x) <= 2 && Math.abs(position.y - shift.to.y) <= 2;
  return untouched ? shift.from : position;
}

function applySize(expanded) {
  const home = homePosition();
  state.expanded = expanded;
  const size = currentSize();
  let { y } = home;
  if (expanded) {
    const area = screen.getDisplayMatching({ ...home, ...SIZE }).workArea;
    const lowest = area.y + area.height - size.height;
    if (y > lowest) y = Math.max(area.y, lowest);
  }
  widget.setBounds({ x: home.x, y, ...size });
  shift = y === home.y ? null : { from: home, to: currentPosition() };
}

function toggleDetails() {
  applySize(!state.expanded);
  persist({ ...store, expanded: state.expanded, position: homePosition() });
  publish();
}

function showWidget() {
  if (!widget || widget.isDestroyed()) return;
  const position = restorePosition(currentPosition(), screen.getAllDisplays(),
    screen.getPrimaryDisplay().workArea, currentSize());
  widget.setPosition(position.x, position.y);
  widget.show();
  widget.focus();
}

// Used by both the tray menu and the checkbox in the details.
function setStartup(enabled) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: enabled });
  if (startupEnabled() !== enabled) state.warning = 'Could not change the Windows startup setting.';
  updateTrayMenu();
  publish();
}

function updateTrayMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: widget.isVisible() ? 'Hide widget' : 'Show widget', click: () => {
      if (widget.isVisible()) widget.hide();
      else showWidget();
      updateTrayMenu();
    } },
    { label: 'Refresh now', click: refresh },
    { type: 'separator' },
    {
      label: app.isPackaged ? 'Start with Windows' : 'Start with Windows (installed app only)',
      type: 'checkbox',
      checked: startupEnabled(),
      enabled: app.isPackaged,
      click: item => setStartup(item.checked)
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
}

function createWindow() {
  const position = restorePosition(store.position, screen.getAllDisplays(), screen.getPrimaryDisplay().workArea, SIZE);
  widget = new BrowserWindow({
    ...SIZE,
    ...position,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#171a20',
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  widget.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  widget.webContents.on('will-navigate', event => event.preventDefault());
  widget.webContents.on('did-finish-load', publish);
  if (store.expanded) applySize(true);
  widget.once('ready-to-show', () => {
    widget.show();
    updateTrayMenu();
  });
  widget.on('move', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!widget || widget.isDestroyed()) return;
      persist({ ...store, position: homePosition() });
    }, 500);
  });
  widget.on('close', event => {
    if (!quitting) {
      event.preventDefault();
      widget.hide();
      updateTrayMenu();
    }
  });
  widget.loadFile(path.join(__dirname, 'index.html')).catch(() => {
    dialog.showErrorBox(APP_NAME,'Could not load the widget interface.');
    app.quit();
  });
}

function isWidgetSender(event) {
  return widget && event.sender === widget.webContents && event.senderFrame === widget.webContents.mainFrame;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWidget);
  app.on('before-quit', () => {
    quitting = true;
    clearTimeout(timer);
    clearTimeout(moveTimer);
    if (widget && !widget.isDestroyed() && store) {
      persist({ ...store, position: homePosition() });
    }
  });
  app.on('window-all-closed', () => {});

  app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID);
    storeFile = path.join(app.getPath('userData'), 'settings.json');
    try {
      const loaded = storage.loadOrRecover(storeFile);
      store = loaded.data;
      if (loaded.recovered) {
        settingsNotice = 'Saved settings were damaged and have been reset (old copy: settings.json.bak).';
        state.warning = settingsNotice;
      }
    } catch (error) {
      dialog.showErrorBox(APP_NAME,`${error.message}\nSettings: ${storeFile}`);
      app.quit();
      return;
    }
    if (store.cache) {
      state.usage = store.cache.usage;
      state.updatedAt = store.cache.updatedAt;
      state.error = 'Saved data; waiting for refresh.';
    }
    ipcMain.handle('get-state', event => isWidgetSender(event) ? state : null);
    ipcMain.on('refresh', event => { if (isWidgetSender(event)) refresh(); });
    ipcMain.on('hide-widget', event => {
      if (isWidgetSender(event)) {
        widget.hide();
        updateTrayMenu();
      }
    });
    ipcMain.on('toggle-details', event => { if (isWidgetSender(event)) toggleDetails(); });
    ipcMain.on('open-login-file', event => { if (isWidgetSender(event)) openLoginFile(); });
    ipcMain.on('toggle-startup', event => { if (isWidgetSender(event)) setStartup(!startupEnabled()); });
    createWindow();
    tray = new Tray(ICON);
    tray.setToolTip(APP_NAME);
    tray.on('click', () => {
      if (widget.isVisible()) widget.hide();
      else showWidget();
      updateTrayMenu();
    });
    updateTrayMenu();
    refresh();
  }).catch(() => {
    dialog.showErrorBox(APP_NAME,'Could not start the widget.');
    app.quit();
  });
}
