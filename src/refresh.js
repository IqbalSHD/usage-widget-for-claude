'use strict';

const REFRESH_MS = 5 * 60 * 1000;
const MAX_BACKOFF_MS = 60 * 60 * 1000;

function rateLimitDelay(previousBackoff, retryAfterMs) {
  const backoff = Math.min(previousBackoff ? previousBackoff * 2 : REFRESH_MS, MAX_BACKOFF_MS);
  return { backoff, delay: Math.max(backoff, retryAfterMs || 0) };
}

module.exports = { REFRESH_MS, rateLimitDelay };
