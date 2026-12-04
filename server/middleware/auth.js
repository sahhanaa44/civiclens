const { ApiError, wrap } = require('../utils/helpers');
const { User } = require('../models');

const loadUser = wrap(async (req, res, next) => {
  if (req.session && req.session.userId) {
    const u = await User.findById(req.session.userId).populate('department');
    if (u && u.status === 'active') req.user = u;
    else if (req.session) req.session.userId = null;
  }
  next();
});
const requireAuth = (req, res, next) => (req.user ? next() : next(new ApiError(401, 'Please sign in to continue.')));
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(new ApiError(401, 'Please sign in to continue.'));
  if (!roles.includes(req.user.role)) return next(new ApiError(403, 'You do not have permission to perform this action.'));
  next();
};
// Basic CSRF defence on top of SameSite cookies: mutating API calls must carry a custom header that browsers will not add cross-site.
const csrfGuard = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'CivicLens') return next(new ApiError(403, 'Missing request header.'));
  next();
};
module.exports = { loadUser, requireAuth, requireRole, csrfGuard };
