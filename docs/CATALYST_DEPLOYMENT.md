# Moving from Local Testing to Zoho Catalyst (Development Environment)

> **Important:** Do **not** deploy to production until explicitly requested. This guide targets your designated Zoho Catalyst hackathon **development** environment.

## 1. Local Environment Audit (What Is Available Now)

- Node.js `v26.15.0` and npm `11.21.3` installed.
- `zcatalyst-cli` (`catalyst`) was **not** installed locally, so local development runs via `npm run dev` with the local-dev adapters (`LocalFileDataStore` + `LocalDiskObjectStorage`).

## 2. Install and Authenticate Catalyst CLI

```powershell
npm install -g zcatalyst-cli
catalyst login
```

Inspect your account's data center and available services in the Zoho Catalyst Console before wiring cloud adapters:
- **Hosting:** Catalyst Slate (if available in account) or Catalyst Web Client Hosting (`dist/` configured in `catalyst.json`)
- **Authentication:** Zoho Catalyst Authentication
- **Backend Functions:** Advanced I/O (`functions/campusfix_api`, Node.js 20)
- **Database:** Catalyst Data Store (create the 13 tables listed in `docs/DATA_SCHEMA.md`)
- **Object Storage:** Catalyst Stratus (if available in account; bucket name e.g. `campusfix-evidence`)
- **Scheduled Jobs:** Catalyst Job Scheduling targeting `functions/escalation_job` (e.g., every 15 minutes)

## 3. Wire the Cloud Adapters

Inside `functions/campusfix_api`:
1. Install `zcatalyst-sdk-node` (`npm --prefix functions/campusfix_api install zcatalyst-sdk-node`).
2. Replace `assertCatalystAdapterConfigured()` in `src/adapters/catalystPlaceholder.ts` with real implementations of `DataStoreAdapter` and `ObjectStorageAdapter` using the verified Catalyst SDK methods for your account/data center.
3. Configure environment variables in the Catalyst Function console (never in Git or `VITE_*`):
   - `CAMPUSFIX_ENV=catalyst-dev`
   - `SESSION_SECRET=<long-random-hex>`
   - `CORS_ORIGIN=<catalyst-dev-client-url>`
   - `CATALYST_STRATUS_BUCKET=campusfix-evidence`
   - Optional: `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`

## 4. Test Locally with `catalyst serve`

```powershell
npm run build
catalyst serve
```

## 5. Deploy to Catalyst Development Environment Only

```powershell
catalyst deploy --only functions,client
```
Confirm the target environment in the Catalyst console is **Development** before running `catalyst deploy`.
