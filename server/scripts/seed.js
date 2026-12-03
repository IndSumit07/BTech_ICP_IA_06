import mongoose from 'mongoose';
import { composeApp } from '../src/app/compose.js';
import { loadConfig, loadEnv } from '../src/app/security.js';

async function runSeed() {
  loadEnv();
  const config = loadConfig();

  await mongoose.connect(config.mongoUri);
  try {
    const { features } = await composeApp({ config, mongooseInstance: mongoose });
    const summary = {};
    for (const { name, feature } of features) {
      if (typeof feature?.seed === 'function') {
        summary[name] = await feature.seed();
      }
    }
    console.log('Seed completed:', JSON.stringify(summary, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
