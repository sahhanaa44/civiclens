/* CLI: npm run seed  (loads/reloads the sample workspace).  npm run seed -- --remove  (deletes sample data only) */
const mongoose = require('mongoose');
const config = require('../server/config');
const { seed, removeSample } = require('../server/services/sampleData');
(async () => {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 }).catch((e) => { console.error('Cannot connect to MongoDB:', e.message); process.exit(1); });
  if (process.argv.includes('--remove')) console.log('Removed', await removeSample());
  else console.log('Loaded', await seed({ quiet: false }));
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
