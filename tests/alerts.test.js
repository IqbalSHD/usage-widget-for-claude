'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateAlerts } = require('../src/alerts');

const reset = 100000;
const usage = percent => ({ session: { percent, resetAt: reset }, weekly: null });

test('establishes baseline, reports crossings once and survives a restart', () => {
  let result = evaluateAlerts({}, usage(70), 0);
  assert.deepEqual(result.notifications, []);
  result = evaluateAlerts(result.next, usage(78), 0);
  assert.deepEqual(result.notifications[0].crossed, [75]);
  const saved = JSON.parse(JSON.stringify(result.next));
  result = evaluateAlerts(saved, usage(92), 0);
  assert.deepEqual(result.notifications[0].crossed, [90]);
  result = evaluateAlerts(result.next, usage(95), 0);
  assert.deepEqual(result.notifications, []);
});

test('handles jumps, new periods, and unknown or expired reset times', () => {
  const baseline = evaluateAlerts({}, usage(20), 0);
  const jump = evaluateAlerts(baseline.next, usage(95), 0);
  assert.deepEqual(jump.notifications[0].crossed, [75, 90]);
  assert.deepEqual(evaluateAlerts(jump.next, { session: { percent: 95, resetAt: reset + 1 } }, 0).notifications, []);
  assert.deepEqual(evaluateAlerts(baseline.next, { session: { percent: 95, resetAt: null } }, 0).notifications, []);
  assert.deepEqual(evaluateAlerts(baseline.next, usage(95), reset).notifications, []);
});

test('uses the rounded percentage, matching what the widget shows', () => {
  const baseline = evaluateAlerts({}, usage(70), 0);
  // 74.6 is shown as 75%, so the 75% alert fires.
  assert.deepEqual(evaluateAlerts(baseline.next, usage(74.6), 0).notifications[0].crossed, [75]);
  // 89.4 is shown as 89%, so the 90% alert must not fire yet.
  const amber = evaluateAlerts(baseline.next, usage(80), 0);
  assert.deepEqual(evaluateAlerts(amber.next, usage(89.4), 0).notifications, []);
});
