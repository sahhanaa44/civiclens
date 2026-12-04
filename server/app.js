const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const mongoose = require('mongoose');
const config = require('./config');
const { loadUser, csrfGuard } = require('./middleware/auth');

function createApp() {
  if (config.isProd && !config.sessionSecret) throw new Error('SESSION_SECRET must be set in production.');
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin'
  },

  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      fontSrc: ["'self'", 'data:'],

      imgSrc: [
        "'self'",
        'data:',
        'blob:',
        'https://*.tile.openstreetmap.org',
        'https://tile.openstreetmap.org',
        'https://api.maptiler.com'
      ],

      connectSrc: [
        "'self'",
        'https://api.maptiler.com'
      ],

      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: config.isProd ? [] : null
    }
  },

  crossOriginEmbedderPolicy: false,
}));
  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  const opts = { name: 'civiclens.sid', secret: config.sessionSecret, resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 7 * 24 * 3600 * 1000 } };
  if (!config.isTest && config.sessionStore !== 'memory') {
    const MongoStore = require('connect-mongo');
    opts.store = MongoStore.create({ client: mongoose.connection.getClient(), collectionName: 'sessions', ttl: 7 * 24 * 3600 });
  }
  app.use(session(opts));
    app.use('/api', csrfGuard, loadUser);
  app.get('/api/health', (req, res) => res.json({ status: 'ok', db: mongoose.connection.readyState === 1 }));
  app.use('/api/auth/me', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/complaints', require('./routes/complaints'));
  app.use('/api/admin', require('./routes/admin'));
  app.use('/api', require('./routes/misc'));
  app.use('/api', require('./routes/insights'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  const client = path.join(__dirname, '..', 'client');
    app.use(express.static(client, { maxAge: config.isProd ? '1h' : 0 }));
  app.get('*', (req, res) => res.sendFile(path.join(client, 'index.html')));

  app.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed request body.' });
    if (err.name === 'ValidationError') return res.status(400).json({ error: Object.values(err.errors).map((e) => e.message)[0] });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side. Please try again.' : err.message, ...(err.extra || {}) });
  });
  return app;
}
module.exports = { createApp };
