const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { User, Department } = require('../models');
const { ApiError, wrap, str, isId } = require('../utils/helpers');
const activity = require('../services/activity');
const { notifyAdmins } = require('../services/notify');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isTest ? 10000 : 25, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please try again in a few minutes.' } });
const demoLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isTest ? 10000 : 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please try again shortly.' } });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, status: u.status, department: u.department ? { id: u.department._id || u.department, name: u.department.name } : null, phone: u.phone, demo: !!u.demoRole });

function startSession(req, user) {
  return new Promise((resolve, reject) => req.session.regenerate((err) => {
    if (err) return reject(err);
    req.session.userId = String(user._id);
    req.session.save((e) => (e ? reject(e) : resolve()));
  }));
}

router.post('/register', limiter, wrap(async (req, res) => {
  const name = str(req.body.name, 80), email = str(req.body.email, 120).toLowerCase(), password = String(req.body.password || '');
  const role = req.body.role === 'officer' ? 'officer' : 'citizen';
  if (name.length < 2) throw new ApiError(400, 'Please enter your full name.');
  if (!EMAIL.test(email)) throw new ApiError(400, 'Please enter a valid email address.');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password) || password.length > 128) throw new ApiError(400, 'Password must be 8-128 characters and include a letter and a number.');
  let department;
  if (role === 'officer') {
    if (!isId(req.body.department)) throw new ApiError(400, 'Please select your department.');
    department = await Department.findById(req.body.department);
    if (!department) throw new ApiError(400, 'Unknown department.');
  }
  if (await User.exists({ email })) throw new ApiError(409, 'An account with this email already exists.');
  const user = await User.create({ name, email, role, passwordHash: await bcrypt.hash(password, 12), status: role === 'officer' ? 'pending' : 'active', department: department && department._id, phone: str(req.body.phone, 20) });
  if (role === 'officer') {
    await notifyAdmins({ type: 'account', title: 'Officer account awaiting approval', message: `${name} (${department.name}) has requested an officer account.` });
    return res.status(201).json({ pending: true, message: 'Your request has been sent. An administrator will approve your officer account shortly.' });
  }
  await startSession(req, user);
  res.status(201).json({ user: publicUser(user) });
}));

// `portal` (citizen | officer | admin) is the sign-in tab the person used; it must match the account's role.
router.post('/login', limiter, wrap(async (req, res) => {
  const email = str(req.body.email, 120).toLowerCase(), password = String(req.body.password || ''), portal = req.body.portal;
  const user = await User.findOne({ email }).select('+passwordHash').populate('department');
  const ok = user && user.passwordHash && await bcrypt.compare(password, user.passwordHash);
  if (!ok || (user.seeded && !config.seedLogins)) throw new ApiError(401, 'Incorrect email or password.');
  if (['citizen', 'officer', 'admin'].includes(portal) && user.role !== portal) {
    const label = { citizen: 'a citizen', officer: 'an officer', admin: 'an administrator' }[user.role];
    throw new ApiError(403, `This account belongs to ${label}. Please choose the matching tab above.`);
  }
  if (user.status === 'pending') throw new ApiError(403, 'Your account is awaiting administrator approval.');
  if (user.status !== 'active') throw new ApiError(403, 'This account is not active. Please contact the administrator.');
  user.lastLoginAt = new Date(); await user.save();
  await startSession(req, user);
  req.user = user; await activity.log(req, 'login', 'user', user._id, '');
  res.json({ user: publicUser(user) });
}));

// One-click guided tour: signs in as one of the pre-loaded accounts (no password). Data stays inside the sample workspace.
router.post('/demo', demoLimiter, wrap(async (req, res) => {
  const role = ['admin', 'officer', 'citizen'].includes(req.body.role) ? req.body.role : 'admin';
  const user = await User.findOne({ demoRole: role, status: 'active' }).populate('department');
  if (!user) throw new ApiError(503, 'The guided tour is still being prepared. Please try again in a minute.');
  await startSession(req, user);
  res.json({ user: publicUser(user) });
}));

router.post('/logout', (req, res, next) => req.session.destroy((e) => (e ? next(e) : (res.clearCookie('civiclens.sid'), res.json({ ok: true })))));
router.get('/me', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }));
module.exports = router;
