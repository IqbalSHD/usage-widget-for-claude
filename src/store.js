'use strict';

const fs = require('node:fs');
const path = require('node:path');

function defaults() {
  return { version: 1, position: null, cache: null, alerts: {}, expanded: false };
}

function validPeriod(period) {
  return period === null || (
    typeof period === 'object' && !Array.isArray(period) &&
    typeof period.percent === 'number' && Number.isFinite(period.percent) && period.percent >= 0 &&
    (period.resetAt === null || (typeof period.resetAt === 'number' && Number.isFinite(period.resetAt)))
  );
}

function validate(data) {
  if (!data || typeof data !== 'object' || data.version !== 1) return false;
  // Absent in settings saved by older versions.
  if (data.expanded !== undefined && typeof data.expanded !== 'boolean') return false;
  if (data.position !== null && (!data.position ||
      !Number.isInteger(data.position.x) || !Number.isInteger(data.position.y))) return false;
  if (data.cache !== null && (!data.cache ||
      !Number.isFinite(data.cache.updatedAt) || !data.cache.usage ||
      !validPeriod(data.cache.usage.session) || !validPeriod(data.cache.usage.weekly))) return false;
  if (!data.alerts || typeof data.alerts !== 'object' || Array.isArray(data.alerts)) return false;
  for (const key of Object.keys(data.alerts)) {
    const alert = data.alerts[key];
    if (!['session', 'weekly'].includes(key) || !alert ||
        !Number.isFinite(alert.resetAt) || !Number.isFinite(alert.percent) ||
        !Array.isArray(alert.sent) || alert.sent.some(value => value !== 75 && value !== 90)) return false;
  }
  return true;
}

function settingsError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function load(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return defaults();
    throw settingsError('Could not read widget settings.', 'UNREADABLE');
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw settingsError('Widget settings are not valid JSON.', 'CORRUPT');
  }
  if (!validate(data)) throw settingsError('Widget settings contain invalid data.', 'CORRUPT');
  return data;
}

// Loads settings. A file that exists but is corrupt is renamed to
// `<file>.bak` and defaults are returned, so the app still starts.
// A file that cannot be read at all (e.g. permissions) still throws.
function loadOrRecover(file) {
  try {
    return { data: load(file), recovered: false };
  } catch (error) {
    if (error.code !== 'CORRUPT') throw error;
    try {
      fs.renameSync(file, `${file}.bak`);
    } catch {
      throw new Error(`${error.message} It could not be backed up, so it was left unchanged.`);
    }
    return { data: defaults(), recovered: true };
  }
}

function save(file, data) {
  if (!validate(data)) throw new Error('Cannot save invalid widget settings.');
  const temp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, file);
  } catch {
    throw new Error('Could not save widget settings.');
  }
}

module.exports = { defaults, validate, load, loadOrRecover, save };
