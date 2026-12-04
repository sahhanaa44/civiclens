const { Notification, User } = require('../models');
async function notify(userIds, { type, title, message, complaint }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(String))];
  if (!ids.length) return;
  await Notification.insertMany(ids.map((user) => ({ user, type, title, message, complaint: complaint && complaint._id, complaintId: complaint && complaint.complaintId })));
}
// Real administrators are notified about everything; sample (sandbox) administrators only about sample records.
async function notifyAdmins(payload, sampleRecord = false) {
  const admins = await User.find({ role: 'admin', status: 'active', ...(sampleRecord ? {} : { seeded: { $ne: true } }) }).select('_id');
  return notify(admins.map((a) => a._id), payload);
}
module.exports = { notify, notifyAdmins };
