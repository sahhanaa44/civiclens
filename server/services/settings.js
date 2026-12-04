const { Setting } = require('../models');
const { SETTINGS_DEFAULTS } = require('../config/defaults');
const deepMerge = (a, b) => {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b === undefined ? a : b;
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = a && typeof a[k] === 'object' && !Array.isArray(a[k]) ? deepMerge(a[k], b[k]) : b[k];
  return out;
};
async function getAll() {
  const rows = await Setting.find().lean();
  const out = JSON.parse(JSON.stringify(SETTINGS_DEFAULTS));
  for (const r of rows) if (out[r.key] !== undefined) out[r.key] = deepMerge(out[r.key], r.value);
  return out;
}
async function set(key, value, userId) {
  await Setting.findOneAndUpdate({ key }, { value, updatedBy: userId }, { upsert: true, new: true });
}
module.exports = { getAll, set, deepMerge };
