'use strict';

let current = null;
const byId = id => document.getElementById(id);

function countdown(resetAt, now) {
  if (resetAt === null) return 'Reset unavailable';
  const remaining = resetAt - now;
  if (remaining <= 0) return 'Reset passed; awaiting update';
  const minutes = Math.ceil(remaining / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const mins = minutes % 60;
  return days ? `Resets in ${days}d ${hours}h` : `Resets in ${hours}h ${String(mins).padStart(2, '0')}m`;
}

// How long each period lasts: five_hour and seven_day in Anthropic's reply.
const PERIODS = {
  session: { length: 5 * 3600000, words: '5 hours' },
  weekly: { length: 7 * 86400000, words: '7 days' }
};

// How much of the period has passed, from 0 to 1, counted back from the reset.
// null when that is not known: no reset time, the reset has passed, or the
// reset is further away than the period is long (the length above is then wrong).
function timePassed(resetAt, length, now) {
  if (resetAt === null) return null;
  const remaining = resetAt - now;
  if (remaining <= 0 || remaining > length) return null;
  return 1 - remaining / length;
}

function updatedText(updatedAt, now) {
  if (!updatedAt) return 'Not updated yet';
  const minutes = Math.max(0, Math.floor((now - updatedAt) / 60000));
  if (minutes === 0) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Updated ${hours}h ago`;
  return `Updated ${Math.floor(hours / 24)}d ago`;
}

function renderPeriod(name, period, now) {
  const value = byId(`${name}-value`);
  const bar = byId(`${name}-bar`);
  const pace = byId(`${name}-pace`);
  if (!period) {
    value.textContent = '--';
    value.className = 'value';
    bar.style.width = '0%';
    bar.className = 'bar';
    pace.hidden = true;
    describe(byId(`${name}-track`), 'Usage unavailable');
    byId(`${name}-reset`).textContent = 'Usage unavailable';
    return;
  }
  // Round once and use the same number for text and colour, so "90%" is
  // never shown in amber. alerts.js rounds the same way.
  const shown = Math.round(period.percent);
  const color = shown >= 90 ? 'red' : shown >= 75 ? 'amber' : 'green';
  value.textContent = `${shown}%`;
  value.className = `value ${color}`;
  bar.className = `bar ${color}`;
  bar.style.width = `${Math.min(period.percent, 100)}%`;
  byId(`${name}-reset`).textContent = countdown(period.resetAt, now);
  // A bar past the line is using the limit faster than an even pace.
  const { length, words } = PERIODS[name];
  const passed = timePassed(period.resetAt, length, now);
  pace.hidden = passed === null;
  if (passed !== null) pace.style.left = `${passed * 100}%`;
  describe(byId(`${name}-track`), passed === null ? `${shown}% used`
    : `${shown}% used after ${Math.round(passed * 100)}% of the ${words}. The line marks the time passed.`);
}

const SYMBOLS = { ok: '✓', fail: '✕', wait: '!', none: '○' };
const RESULTS = { ok: 'worked', fail: 'failed', wait: 'waiting', none: 'not done' };
// Step names are written once, in the list in index.html.
const stepName = name => byId(`item-${name}`).querySelector('.name').textContent;
const LEGS = ['find', 'key', 'send', 'reply'].map((name, index) => [name, index + 1, stepName(name)]);

function changedText(time, now) {
  const date = new Date(time);
  const clock = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date(now).toDateString()) return clock;
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${clock}`;
}

function describe(element, text) {
  element.title = text;
  element.setAttribute('aria-label', text);
}

const ITEMS = ['find', 'key', 'send', 'reply', 'widget'];
// What each step says when nothing is wrong, as written in index.html.
const NOTES = Object.fromEntries(ITEMS.map(name => [name, byId(`note-${name}`).textContent]));

const failedStep = steps => ITEMS.find(name => steps[name] === 'fail' || steps[name] === 'wait');

// The same steps in words. The failed one says what is wrong instead.
function renderList(steps, note, hasOldNumbers) {
  const failed = failedStep(steps);
  for (const name of ITEMS) {
    const mark = steps[name];
    let text = NOTES[name];
    if (name === failed) text = note;
    else if (failed && mark === 'none') {
      text = name === 'widget' && hasOldNumbers ? 'Not done. Old numbers are shown.' : 'Not done';
    }
    byId(`item-${name}`).className = mark;
    byId(`item-${name}`).querySelector('.tick').textContent = SYMBOLS[mark];
    byId(`note-${name}`).textContent = text;
  }
}

// Each mark is a symbol as well as a colour.
function renderSteps(steps, login, now) {
  for (const [name, number, action] of LEGS) {
    const mark = steps[name];
    const leg = byId(`step-${name}`);
    leg.className = `leg ${mark}`;
    byId(`step-${name}-mark`).textContent = `${number} ${SYMBOLS[mark]}`;
    describe(leg, `Step ${number}: ${action} (${RESULTS[mark]})`);
  }
  byId('node-widget').className = `node ${steps.widget}`;
  byId('widget-mark').textContent = steps.widget === 'fail' ? SYMBOLS.fail : '●';
  describe(byId('node-widget'), `Step 5: ${stepName('widget')} (${RESULTS[steps.widget]})`);

  let folder = steps.find === 'fail' ? 'no login file found' : 'not checked yet';
  if (login) {
    const changed = login.changedAt ? ` · changed ${changedText(login.changedAt, now)}` : '';
    folder = `${login.folder}${changed}`;
  }
  byId('folder').textContent = `Folder: ${folder}`;
  byId('folder').title = byId('folder').textContent;
  byId('node-file').disabled = !login;
  describe(byId('node-file'), login ? 'Open the login file' : 'No login file to open');
}

function renderExpanded(expanded) {
  byId('details').hidden = !expanded;
  byId('expand').textContent = expanded ? '▴' : '▾';
  byId('expand').setAttribute('aria-expanded', String(expanded));
  describe(byId('expand'), expanded ? 'Hide details' : 'Show details');
}

function renderStartup(startup) {
  byId('startup').checked = startup.enabled;
  byId('startup').disabled = !startup.available;
  byId('startup-row').className = startup.available ? '' : 'disabled';
  byId('startup-hint').hidden = startup.available;
}

// With the details open, the failed step already says why.
function errorText(state) {
  if (state.expanded && failedStep(state.steps)) return state.updatedAt ? 'Stale: old numbers' : '';
  return state.error && state.updatedAt ? `Stale: ${state.error}` : state.error;
}

function render() {
  if (!current) return;
  const now = Date.now();
  renderPeriod('session', current.usage?.session, now);
  renderPeriod('weekly', current.usage?.weekly, now);
  renderSteps(current.steps, current.login, now);
  renderList(current.steps, current.note, Boolean(current.updatedAt));
  renderExpanded(current.expanded);
  renderStartup(current.startup);
  byId('updated').textContent = updatedText(current.updatedAt, now);
  const status = [current.loading ? 'Refreshing...' : errorText(current), current.warning].filter(Boolean).join(' ');
  byId('status').textContent = status;
  // The footer shows at most two lines; the full message is in the tooltip.
  byId('status').title = status;
  byId('refresh').disabled = current.loading;
}

window.widget.onState(state => {
  current = state;
  render();
});
window.widget.getState().then(state => {
  if (state && !current) {
    current = state;
    render();
  }
});
byId('refresh').addEventListener('click', () => window.widget.refresh());
byId('hide').addEventListener('click', () => window.widget.hide());
byId('expand').addEventListener('click', () => window.widget.toggleDetails());
byId('node-file').addEventListener('click', () => window.widget.openLoginFile());
byId('startup').addEventListener('change', () => window.widget.toggleStartup());
setInterval(render, 1000);
