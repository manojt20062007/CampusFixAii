import { LocalFileDataStore } from '../adapters/localStore';
import { LocalDiskObjectStorage } from '../adapters/localStorage';
import { seedDatabase } from '../seed';

async function main() {
  const store = new LocalFileDataStore();
  const storage = new LocalDiskObjectStorage();
  const res = await seedDatabase(store, storage, true);
  console.log(`[reset-data] ${res.message}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
