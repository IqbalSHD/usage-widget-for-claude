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
  if (!period) {
    value.textContent = '--';
    value.className = 'value';
    bar.style.width = '0%';
    bar.className = 'bar';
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
}

function render() {
  if (!current) return;
  const now = Date.now();
  renderPeriod('session', current.usage?.session, now);
  renderPeriod('weekly', current.usage?.weekly, now);
  byId('updated').textContent = updatedText(current.updatedAt, now);
  const error = current.error && current.updatedAt ? `Stale: ${current.error}` : current.error;
  const status = [current.loading ? 'Refreshing...' : error, current.warning].filter(Boolean).join(' ');
  byId('status').textContent = status;
  // The footer shows at most two lines; the full message is in the tooltip.
  byId('status').title = status;
  byId('refresh').disabled = current.loading;
  byId('sign-in').hidden = !current.signIn;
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
byId('sign-in').addEventListener('click', () => window.widget.signIn());
setInterval(render, 1000);
