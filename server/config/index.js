require('dotenv').config();
const env = process.env;
module.exports = {
  env: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: parseInt(env.PORT || '3000', 10),
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/civiclens',
  sessionSecret: env.SESSION_SECRET || (env.NODE_ENV === 'production' ? '' : 'dev-only-insecure-secret-change-me'),
  sessionStore: (env.SESSION_STORE || 'mongo').toLowerCase(),   // 'mongo' (default, persistent) or 'memory'
  baseUrl: env.BASE_URL || `http://localhost:${env.PORT || 3000}`,
  intelligence: {
    url: (env.INTELLIGENCE_URL || 'http://127.0.0.1:8001').replace(/\/$/, ''),
    key: env.INTELLIGENCE_API_KEY || '',
    timeoutMs: parseInt(env.INTELLIGENCE_TIMEOUT_MS || '15000', 10),
  },
  uploads: {
    dir: require('path').resolve(env.UPLOAD_DIR || require('path').join(__dirname, '..', '..', 'uploads')),
    maxBytes: parseInt(env.MAX_UPLOAD_MB || '5', 10) * 1024 * 1024,
    maxFiles: 4,
  },
  scheduler: { enabled: env.ENABLE_SCHEDULER !== 'false', intervalMinutes: parseInt(env.SCHEDULER_MINUTES || '15', 10) },
  trustProxy: env.TRUST_PROXY !== undefined ? (isNaN(+env.TRUST_PROXY) ? env.TRUST_PROXY === 'true' : +env.TRUST_PROXY) : (env.NODE_ENV === 'production' ? 2 : false),
  admin: { email: (env.ADMIN_EMAIL || 'admin@civiclens.in').toLowerCase(), password: env.ADMIN_PASSWORD || '', name: env.ADMIN_NAME || 'Chief Administrator' },
  autoSeed: env.AUTO_SEED !== 'false',
  seedLogins: env.SEED_LOGINS !== 'false',
  spawnIntelligence: env.INTELLIGENCE_SPAWN === 'true',
  seedPassword: env.SEED_DEFAULT_PASSWORD || 'CivicLens@2026',
};
