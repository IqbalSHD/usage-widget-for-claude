'use strict';

const path = require('node:path');
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, screen } = require('electron');
const { fetchUsage, CODES } = require('./usage');
const { evaluateAlerts } = require('./alerts');
const { restorePosition } = require('./position');
const storage = require('./store');

// Must equal build.appId in package.json, or Windows notifications break in the installed app.
const APP_ID = 'io.github.iqbalshd.usage-widget-for-claude';
const APP_NAME = 'Usage Widget for Claude';
const REFRESH_MS = 5 * 60 * 1000;
const SIZE = { width: 360, height: 184 };
const ICON = path.join(__dirname, '..', 'assets', 'tray.ico');

let widget;
let tray;
let store;
let storeFile;
let timer;
let moveTimer;
let inFlight = false;
let retryNotBefore = 0;
let quitting = false;
// Shown for the whole session so a refresh doesn't immediately clear it.
let settingsNotice = '';
const notifications = new Set();
const state = {
  usage: null,
  updatedAt: null,
  loading: false,
  error: 'Waiting for first update.',
  warning: ''
};

function publish() {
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
    const usage = await fetchUsage();
    const updatedAt = Date.now();
    const alerts = evaluateAlerts(store.alerts, usage, updatedAt);
    state.usage = usage;
    state.updatedAt = updatedAt;
    state.error = '';
    state.warning = settingsNotice;
    retryNotBefore = 0;
    if (persist({ ...store, cache: { usage, updatedAt }, alerts: alerts.next })) {
      showNotifications(alerts.notifications);
    }
  } catch (error) {
    state.error = error.message || 'Usage refresh failed.';
    if (error.code === CODES.RATE_LIMITED) {
      delay = Math.max(REFRESH_MS, error.retryAfterMs || 0);
      retryNotBefore = Date.now() + delay;
    }
  } finally {
    inFlight = false;
    state.loading = false;
    publish();
    if (!quitting) schedule(delay);
  }
}

function showWidget() {
  if (!widget || widget.isDestroyed()) return;
  const position = restorePosition(widget.getPosition().reduce((result, value, index) => {
    result[index === 0 ? 'x' : 'y'] = value;
    return result;
  }, {}), screen.getAllDisplays(), screen.getPrimaryDisplay().workArea, SIZE);
  widget.setPosition(position.x, position.y);
  widget.show();
  widget.focus();
}

function updateTrayMenu() {
  const startup = app.isPackaged && app.getLoginItemSettings().openAtLogin;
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
      checked: startup,
      enabled: app.isPackaged,
      click: item => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
        if (app.getLoginItemSettings().openAtLogin !== item.checked) {
          state.warning = 'Could not change the Windows startup setting.';
          publish();
        }
        updateTrayMenu();
      }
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
  widget.once('ready-to-show', () => {
    widget.show();
    updateTrayMenu();
  });
  widget.on('move', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!widget || widget.isDestroyed()) return;
      const [x, y] = widget.getPosition();
      persist({ ...store, position: { x, y } });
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
      const [x, y] = widget.getPosition();
      persist({ ...store, position: { x, y } });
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
