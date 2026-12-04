const { ActivityLog } = require('../models');
async function log(req, action, entity, entityId, details) {
  try {
    await ActivityLog.create({ actor: req.user && req.user._id, actorName: req.user && req.user.name, actorRole: req.user && req.user.role, action, entity, entityId: String(entityId || ''), details: String(details || '').slice(0, 400), ip: req.ip });
  } catch (e) { /* audit failure must never break the request */ }
}
module.exports = { log };
