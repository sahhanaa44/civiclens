const mongoose = require('mongoose');
const config = require('./config');
const { createApp } = require('./app');
const analysis = require('./services/analysis');
const { bootstrap } = require('./services/bootstrap');

async function main() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 }).catch((e) => {
    console.error(`\nCould not connect to MongoDB at ${config.mongoUri.replace(/\/\/.*@/, '//***@')}\n  ${e.message}\nCheck MONGODB_URI in your .env file.\n`);
    process.exit(1);
  });
  if (config.spawnIntelligence) require('./services/intelligence-runner').start();
  await bootstrap().catch((e) => console.error('Bootstrap error', e));
  const app = createApp();
  app.listen(config.port, () => console.log(`CivicLens running at ${config.baseUrl}  (intelligence service: ${config.intelligence.url})`));
  if (config.scheduler.enabled) {
    const tick = () => analysis.recomputeScores().then((r) => r.unavailable && console.warn('Scheduler: intelligence service unavailable, scores not refreshed')).catch((e) => console.error('Scheduler error', e.message));
    setTimeout(tick, 5000);
    setInterval(tick, config.scheduler.intervalMinutes * 60000);
  }
}
main();
