import { DataStoreAdapter, ObjectStorageAdapter } from './interfaces';

/**
 * Production / Catalyst-dev integration guide stub.
 *
 * When deploying to Zoho Catalyst (after verifying available services and
 * installing `zcatalyst-sdk-node`), implement `DataStoreAdapter` using
 * `catalystApp.datastore().table(tableName)` and `ObjectStorageAdapter`
 * using `catalystApp.stratus().bucket(process.env.CATALYST_STRATUS_BUCKET)`.
 *
 * We intentionally do NOT invent SDK methods or mock production behavior.
 * See `docs/CATALYST_DEPLOYMENT.md` for exact migration steps.
 */
export function assertCatalystAdapterConfigured(): never {
  throw new Error(
    'Catalyst cloud adapters are not yet wired to a live Catalyst project in this local environment. ' +
      'Set CAMPUSFIX_ENV=local-dev for local testing, or complete the Catalyst SDK wiring in ' +
      'src/adapters/catalystPlaceholder.ts after running `catalyst init`.'
  );
}

export type CatalystAdapterPlaceholder = {
  datastore: DataStoreAdapter;
  storage: ObjectStorageAdapter;
};
