import { Pool } from 'pg';
import { DatabaseSchema, TableName } from '../types';
import { DataStoreAdapter, ObjectStorageAdapter } from './interfaces';

const EMPTY_DB: DatabaseSchema = {
  tenants: [],
  tenant_settings: [],
  users: [],
  departments: [],
  locations: [],
  workflow_levels: [],
  incidents: [],
  assignments: [],
  incident_events: [],
  attachments: [],
  ai_assessments: [],
  notifications: [],
  audit_logs: [],
};

const ALL_TABLES = Object.keys(EMPTY_DB) as TableName[];

export function createNeonPool(databaseUrl: string): Pool {
  // Strip channel_binding param if present for maximum compatibility with node-postgres
  const normalizedUrl = databaseUrl.replace(/([?&])channel_binding=[^&]*&?/g, '$1').replace(/[?&]$/, '');
  return new Pool({
    connectionString: normalizedUrl,
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ssl:
      normalizedUrl.includes('localhost') || normalizedUrl.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: true },
  });
}

/**
 * Ensures the CampusFix schema tables exist in Neon Postgres.
 * Safe to run on every boot (idempotent).
 */
export async function ensurePostgresSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cf_records (
      table_name TEXT NOT NULL,
      id TEXT NOT NULL,
      tenant_id TEXT,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (table_name, id)
    );
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_cf_records_table_tenant
    ON cf_records (table_name, tenant_id);
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cf_blobs (
      object_key TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data BYTEA NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function extractTenantId(row: unknown): string | null {
  if (row && typeof row === 'object' && 'tenant_id' in row) {
    const val = (row as { tenant_id?: unknown }).tenant_id;
    return typeof val === 'string' ? val : null;
  }
  return null;
}

/**
 * Neon Postgres-backed DataStoreAdapter.
 * Keeps a warm in-memory snapshot for fast synchronous reads and writes every
 * mutation durably to Neon Postgres via a serialized promise queue.
 */
export class PostgresDataStore implements DataStoreAdapter {
  public readonly mode = 'neon-postgres' as const;
  private cache: DatabaseSchema = structuredClone(EMPTY_DB);
  private writeQueue: Promise<void> = Promise.resolve();
  private hasData = false;

  constructor(private readonly pool: Pool) {}

  public async init(): Promise<void> {
    await ensurePostgresSchema(this.pool);
    const res = await this.pool.query<{ table_name: string; data: unknown }>(
      'SELECT table_name, data FROM cf_records ORDER BY updated_at ASC'
    );
    const fresh = structuredClone(EMPTY_DB);
    for (const row of res.rows) {
      const table = row.table_name as TableName;
      if (ALL_TABLES.includes(table)) {
        (fresh[table] as unknown[]).push(row.data);
      }
    }
    this.cache = fresh;
    this.hasData = res.rows.length > 0;
  }

  public exists(): boolean {
    return this.hasData && this.cache.tenants.length > 0;
  }

  private enqueue(task: () => Promise<void>): void {
    this.writeQueue = this.writeQueue
      .then(task)
      .catch((err) => {
        console.error('[postgres-datastore write error]', err);
      });
  }

  public async flush(): Promise<void> {
    await this.writeQueue;
  }

  public readAll(): DatabaseSchema {
    return structuredClone(this.cache);
  }

  public getTable<K extends TableName>(table: K): DatabaseSchema[K] {
    return structuredClone(this.cache[table]);
  }

  public insert<K extends TableName>(
    table: K,
    row: DatabaseSchema[K][number]
  ): DatabaseSchema[K][number] {
    const cloned = structuredClone(row);
    (this.cache[table] as Array<DatabaseSchema[K][number]>).push(cloned);
    this.hasData = true;
    const id = (cloned as unknown as { id: string }).id;
    const tenantId = extractTenantId(cloned);

    this.enqueue(async () => {
      await this.pool.query(
        `INSERT INTO cf_records (table_name, id, tenant_id, data, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, NOW())
         ON CONFLICT (table_name, id)
         DO UPDATE SET tenant_id = EXCLUDED.tenant_id, data = EXCLUDED.data, updated_at = NOW()`,
        [table, id, tenantId, JSON.stringify(cloned)]
      );
    });
    return structuredClone(cloned);
  }

  public updateById<K extends TableName>(
    table: K,
    id: string,
    patch: Partial<DatabaseSchema[K][number]>
  ): DatabaseSchema[K][number] | null {
    const list = this.cache[table] as unknown as Array<{ id: string } & Record<string, unknown>>;
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    const updated = { ...list[idx], ...structuredClone(patch) };
    list[idx] = updated;
    const tenantId = extractTenantId(updated);

    this.enqueue(async () => {
      await this.pool.query(
        `UPDATE cf_records
         SET tenant_id = $3, data = $4::jsonb, updated_at = NOW()
         WHERE table_name = $1 AND id = $2`,
        [table, id, tenantId, JSON.stringify(updated)]
      );
    });
    return structuredClone(updated) as unknown as DatabaseSchema[K][number];
  }

  public deleteById<K extends TableName>(table: K, id: string): boolean {
    const list = this.cache[table] as unknown as Array<{ id: string }>;
    const next = list.filter((item) => item.id !== id);
    if (next.length === list.length) return false;
    (this.cache[table] as unknown) = next;

    this.enqueue(async () => {
      await this.pool.query('DELETE FROM cf_records WHERE table_name = $1 AND id = $2', [
        table,
        id,
      ]);
    });
    return true;
  }

  public replaceTable<K extends TableName>(table: K, rows: DatabaseSchema[K]): void {
    const cloned = structuredClone(rows);
    this.cache[table] = cloned;

    this.enqueue(async () => {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM cf_records WHERE table_name = $1', [table]);
        const list = cloned as unknown as Array<{ id: string }>;
        if (list.length > 0) {
          const values: unknown[] = [];
          const placeholders = list
            .map((row, i) => {
              const b = i * 4;
              values.push(table, row.id, extractTenantId(row), JSON.stringify(row));
              return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}::jsonb, NOW())`;
            })
            .join(', ');
          await client.query(
            `INSERT INTO cf_records (table_name, id, tenant_id, data, updated_at) VALUES ${placeholders}`,
            values
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    });
  }

  public reset(initialData: DatabaseSchema): void {
    const cloned = structuredClone(initialData);
    this.cache = cloned;
    this.hasData = cloned.tenants.length > 0;

    this.enqueue(async () => {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM cf_records');
        const flat: Array<{ table: TableName; row: { id: string } }> = [];
        for (const table of ALL_TABLES) {
          for (const row of cloned[table] as unknown as Array<{ id: string }>) {
            flat.push({ table, row });
          }
        }
        if (flat.length > 0) {
          const values: unknown[] = [];
          const placeholders = flat
            .map(({ table, row }, i) => {
              const b = i * 4;
              values.push(table, row.id, extractTenantId(row), JSON.stringify(row));
              return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}::jsonb, NOW())`;
            })
            .join(', ');
          await client.query(
            `INSERT INTO cf_records (table_name, id, tenant_id, data, updated_at) VALUES ${placeholders}`,
            values
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    });
  }
}

/**
 * Neon Postgres BYTEA object storage adapter.
 * Keeps uploaded camera photos durable across Render restarts and ephemeral disks.
 */
export class PostgresBlobStorage implements ObjectStorageAdapter {
  public readonly mode = 'neon-postgres' as const;

  constructor(private readonly pool: Pool) {}

  public async putObject(objectKey: string, data: Buffer, mimeType: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO cf_blobs (object_key, mime_type, data, size_bytes, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (object_key)
       DO UPDATE SET mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, size_bytes = EXCLUDED.size_bytes`,
      [objectKey, mimeType, data, data.length]
    );
  }

  public async getObject(objectKey: string): Promise<{ data: Buffer; exists: boolean }> {
    const res = await this.pool.query<{ data: Buffer }>(
      'SELECT data FROM cf_blobs WHERE object_key = $1',
      [objectKey]
    );
    if (res.rows.length === 0) return { data: Buffer.alloc(0), exists: false };
    return { data: res.rows[0].data, exists: true };
  }

  public async deleteObject(objectKey: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM cf_blobs WHERE object_key = $1', [objectKey]);
    return (res.rowCount || 0) > 0;
  }

  public async clearAll(): Promise<void> {
    await this.pool.query('DELETE FROM cf_blobs');
  }
}
