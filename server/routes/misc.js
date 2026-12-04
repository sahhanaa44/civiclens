const express = require('express');
const { Notification, Complaint, Department, Upload } = require('../models');
const { ApiError, wrap, isId } = require('../utils/helpers');
const { requireAuth } = require('../middleware/auth');
const { canAccess } = require('./complaints');

const router = express.Router();

router.get('/public/stats', wrap(async (req, res) => {
  const [total, resolved, open] = await Promise.all([Complaint.countDocuments({ status: { $ne: 'Withdrawn' } }), Complaint.countDocuments({ status: 'Resolved' }), Complaint.countDocuments({ status: { $nin: ['Resolved', 'Rejected', 'Withdrawn'] } })]);
  res.json({ total, resolved, open });
}));

router.get('/departments', wrap(async (req, res) => {   // public: needed by the officer registration form
  res.json({ items: (await Department.find({ active: true }).sort('name').lean()).map((d) => ({ id: d._id, name: d.name, code: d.code, categories: d.categories, slaDays: d.slaDays })) });
}));

router.get('/notifications', requireAuth, wrap(async (req, res) => {
  const items = await Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(60).lean();
  res.json({ items, unread: await Notification.countDocuments({ user: req.user._id, read: false }) });
}));
router.post('/notifications/read-all', requireAuth, wrap(async (req, res) => { await Notification.updateMany({ user: req.user._id, read: false }, { read: true }); res.json({ ok: true }); }));
router.post('/notifications/:id/read', requireAuth, wrap(async (req, res) => {
  if (!isId(req.params.id)) throw new ApiError(404, 'Not found.');
  await Notification.updateOne({ _id: req.params.id, user: req.user._id }, { read: true });
  res.json({ ok: true });
}));

// Uploaded images are served only to users who may see the owning complaint.
router.get('/files/:name', requireAuth, wrap(async (req, res) => {
  const name = req.params.name;
  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name)) throw new ApiError(404, 'File not found.');
  const c = await Complaint.findOne({ $or: [{ 'images.filename': name }, { 'resolution.evidence.filename': name }] }).populate('department', 'name');
  if (!c || !canAccess(req.user, c)) throw new ApiError(404, 'File not found.');
  const u = await Upload.findOne({ filename: name }).lean();
  if (!u) throw new ApiError(404, 'File not found.');
  res.set({ 'Cache-Control': 'private, max-age=3600', 'Content-Type': u.mimetype, 'X-Content-Type-Options': 'nosniff' });
  res.send(Buffer.from(u.data.buffer || u.data));
}));
module.exports = router;
