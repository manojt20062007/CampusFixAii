import { LocalFileDataStore } from './adapters/localStore';
import { LocalDiskObjectStorage } from './adapters/localStorage';
import {
  createNeonPool,
  PostgresBlobStorage,
  PostgresDataStore,
} from './adapters/postgresStore';
import { DataStoreAdapter, ObjectStorageAdapter } from './adapters/interfaces';
import { createApp } from './app';
import { config } from './config';
import { runEscalationCheck } from './escalation';
import { seedDatabase } from './seed';

async function start() {
  let store: DataStoreAdapter;
  let storage: ObjectStorageAdapter;

  if (config.databaseUrl) {
    console.log('[startup] Connecting to Neon Postgres…');
    const pool = createNeonPool(config.databaseUrl);
    const pgStore = new PostgresDataStore(pool);
    await pgStore.init();
    store = pgStore;
    storage = new PostgresBlobStorage(pool);
  } else {
    store = new LocalFileDataStore();
    storage = new LocalDiskObjectStorage();
  }

  // Auto-seed synthetic demo data on first boot when empty
  const seedResult = await seedDatabase(store, storage, false);
  if (store.flush) await store.flush();
  console.log(`[startup] ${seedResult.message}`);

  const app = createApp(store, storage);

  // Optional periodic escalation scheduler (works on Render free/standard too)
  const intervalMinutes = Number(process.env.ESCALATION_INTERVAL_MINUTES || 15);
  if (intervalMinutes > 0) {
    setInterval(() => {
      try {
        const res = runEscalationCheck(store);
        if (
          res.review_escalations > 0 ||
          res.tech_overdue_alerts > 0 ||
          res.final_authority_alerts > 0
        ) {
          console.log('[escalation-tick]', res);
        }
      } catch (err) {
        console.error('[escalation-tick error]', err);
      }
    }, intervalMinutes * 60_000);
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[campusfix_api] Listening on http://0.0.0.0:${config.port} (mode=${config.env}, db=${store.mode}, storage=${storage.mode})`
    );
  });
}

start().catch((err) => {
  console.error('[startup failed]', err);
  process.exit(1);
});
