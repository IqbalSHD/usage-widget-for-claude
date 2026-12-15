'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { REFRESH_MS, rateLimitDelay } = require('../src/refresh');

test('backs off repeated rate limits up to an hour and honors longer server delays', () => {
  let backoff = 0;
  for (const minutes of [5, 10, 20, 40, 60, 60]) {
    const retry = rateLimitDelay(backoff, 0);
    assert.equal(retry.backoff, minutes * 60000);
    assert.equal(retry.delay, retry.backoff);
    backoff = retry.backoff;
  }
  assert.deepEqual(rateLimitDelay(0, 2 * 60 * 60 * 1000),
    { backoff: REFRESH_MS, delay: 2 * 60 * 60 * 1000 });
  assert.equal(rateLimitDelay(REFRESH_MS, 1000).delay, 2 * REFRESH_MS);
});
