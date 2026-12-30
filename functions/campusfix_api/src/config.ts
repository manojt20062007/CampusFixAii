import path from 'path';

export interface AppConfig {
  env: 'local-dev' | 'catalyst-dev' | 'production';
  port: number;
  sessionSecret: string;
  databaseUrl: string;
  localDataDir: string;
  corsOrigin: string;
  maxImageBytes: number;
  aiProvider: string;
  aiApiKey: string;
  aiModel: string;
  geminiApiKey: string;
  geminiModel: string;
  exposeDemoAccounts: boolean;
}

const rawEnv = process.env.CAMPUSFIX_ENV || process.env.NODE_ENV || 'local-dev';
const env: AppConfig['env'] =
  rawEnv === 'production'
    ? 'production'
    : rawEnv === 'catalyst-dev'
    ? 'catalyst-dev'
    : 'local-dev';

const defaultLocalDir = path.resolve(__dirname, '../../../.local-data');

export const config: AppConfig = {
  env,
  port: Number(process.env.PORT || 3001),
  sessionSecret:
    process.env.SESSION_SECRET ||
    (env === 'local-dev'
      ? 'campusfix-local-dev-ephemeral-secret-do-not-use-in-prod-94f2a7'
      : (() => {
          throw new Error('SESSION_SECRET environment variable is required outside local-dev');
        })()),
  databaseUrl: process.env.DATABASE_URL || '',
  localDataDir: process.env.LOCAL_DATA_DIR
    ? path.resolve(process.env.LOCAL_DATA_DIR)
    : defaultLocalDir,
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  maxImageBytes: Number(process.env.MAX_IMAGE_BYTES || 5 * 1024 * 1024),
  aiProvider: process.env.AI_PROVIDER || 'hybrid',
  aiApiKey: process.env.AI_API_KEY || '',
  aiModel: process.env.AI_MODEL || '',
  geminiApiKey: process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || process.env.AI_MODEL || 'gemini-2.0-flash',
  exposeDemoAccounts:
    process.env.EXPOSE_DEMO_ACCOUNTS === 'true' || env === 'local-dev',
};
