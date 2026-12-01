'use strict';

const THRESHOLDS = [75, 90];

function evaluateAlerts(previous, usage, now = Date.now()) {
  const next = { ...previous };
  const notifications = [];
  for (const name of ['session', 'weekly']) {
    const period = usage[name];
    if (!period || !Number.isFinite(period.resetAt) || period.resetAt <= now) continue;
    const old = previous[name];
    if (!old || old.resetAt !== period.resetAt) {
      next[name] = { resetAt: period.resetAt, percent: period.percent, sent: [] };
      continue;
    }
    const sent = [...old.sent];
    // Compare rounded values so an alert matches the number the widget shows.
    const before = Math.round(old.percent);
    const after = Math.round(period.percent);
    const crossed = THRESHOLDS.filter(threshold =>
      before < threshold && after >= threshold && !sent.includes(threshold));
    sent.push(...crossed);
    next[name] = { resetAt: period.resetAt, percent: period.percent, sent };
    if (crossed.length) notifications.push({ name, percent: period.percent, crossed });
  }
  return { next, notifications };
}

module.exports = { evaluateAlerts };
