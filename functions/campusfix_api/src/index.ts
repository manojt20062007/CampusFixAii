import { assertCatalystAdapterConfigured } from './adapters/catalystPlaceholder';
import { LocalFileDataStore } from './adapters/localStore';
import { LocalDiskObjectStorage } from './adapters/localStorage';
import { createApp } from './app';
import { config } from './config';

/**
 * Zoho Catalyst Advanced I/O Function entry point.
 *
 * Catalyst invokes the exported Express app directly via HTTP.
 * In `local-dev`, local file adapters are used. Outside `local-dev`,
 * wire `zcatalyst-sdk-node` in `src/adapters/catalystPlaceholder.ts` before deploying.
 */
function buildHandler() {
  if (config.env !== 'local-dev') {
    assertCatalystAdapterConfigured();
  }
  const store = new LocalFileDataStore();
  const storage = new LocalDiskObjectStorage();
  return createApp(store, storage);
}

const app = buildHandler();
export = app;
