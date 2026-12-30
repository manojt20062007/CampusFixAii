import { Pool, PoolClient } from 'pg';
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

const TABLE_DDL: Record<TableName, string> = {
  tenants: `CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    slug TEXT,
    name TEXT,
    status TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  tenant_settings: `CREATE TABLE IF NOT EXISTS tenant_settings (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  users: `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    email TEXT,
    role TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  departments: `CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  locations: `CREATE TABLE IF NOT EXISTS locations (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  workflow_levels: `CREATE TABLE IF NOT EXISTS workflow_levels (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  incidents: `CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    reference_code TEXT,
    status TEXT,
    priority TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  assignments: `CREATE TABLE IF NOT EXISTS assignments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    incident_id TEXT,
    technician_id TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  incident_events: `CREATE TABLE IF NOT EXISTS incident_events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    incident_id TEXT,
    event_type TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  attachments: `CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    incident_id TEXT,
    kind TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  ai_assessments: `CREATE TABLE IF NOT EXISTS ai_assessments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    incident_id TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  notifications: `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    user_id TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  audit_logs: `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    action TEXT,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
};

function getColumnsAndValues(table: TableName, row: Record<string, unknown>): {
  cols: string[];
  vals: unknown[];
  conflictUpdates: string[];
} {
  const id = String(row.id);
  const dataJson = JSON.stringify(row);
  const s = (k: string) => (typeof row[k] === 'string' ? (row[k] as string) : null);

  switch (table) {
    case 'tenants':
      return {
        cols: ['id', 'slug', 'name', 'status', 'data'],
        vals: [id, s('slug'), s('name'), s('status'), dataJson],
        conflictUpdates: ['slug = EXCLUDED.slug', 'name = EXCLUDED.name', 'status = EXCLUDED.status', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'users':
      return {
        cols: ['id', 'tenant_id', 'email', 'role', 'data'],
        vals: [id, s('tenant_id'), s('email'), s('role'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'email = EXCLUDED.email', 'role = EXCLUDED.role', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'incidents':
      return {
        cols: ['id', 'tenant_id', 'reference_code', 'status', 'priority', 'data'],
        vals: [id, s('tenant_id'), s('reference_code'), s('status'), s('priority'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'reference_code = EXCLUDED.reference_code', 'status = EXCLUDED.status', 'priority = EXCLUDED.priority', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'assignments':
      return {
        cols: ['id', 'tenant_id', 'incident_id', 'technician_id', 'data'],
        vals: [id, s('tenant_id'), s('incident_id'), s('technician_id'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'incident_id = EXCLUDED.incident_id', 'technician_id = EXCLUDED.technician_id', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'incident_events':
      return {
        cols: ['id', 'tenant_id', 'incident_id', 'event_type', 'data'],
        vals: [id, s('tenant_id'), s('incident_id'), s('event_type'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'incident_id = EXCLUDED.incident_id', 'event_type = EXCLUDED.event_type', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'attachments':
      return {
        cols: ['id', 'tenant_id', 'incident_id', 'kind', 'data'],
        vals: [id, s('tenant_id'), s('incident_id'), s('kind'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'incident_id = EXCLUDED.incident_id', 'kind = EXCLUDED.kind', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'ai_assessments':
      return {
        cols: ['id', 'tenant_id', 'incident_id', 'data'],
        vals: [id, s('tenant_id'), s('incident_id'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'incident_id = EXCLUDED.incident_id', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'notifications':
      return {
        cols: ['id', 'tenant_id', 'user_id', 'data'],
        vals: [id, s('tenant_id'), s('user_id'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'user_id = EXCLUDED.user_id', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    case 'audit_logs':
      return {
        cols: ['id', 'tenant_id', 'action', 'data'],
        vals: [id, s('tenant_id'), s('action'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'action = EXCLUDED.action', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
    default:
      return {
        cols: ['id', 'tenant_id', 'data'],
        vals: [id, s('tenant_id'), dataJson],
        conflictUpdates: ['tenant_id = EXCLUDED.tenant_id', 'data = EXCLUDED.data', 'updated_at = NOW()'],
      };
  }
}

async function upsertRow(
  queryable: Pool | PoolClient,
  table: TableName,
  row: Record<string, unknown>
): Promise<void> {
  const { cols, vals, conflictUpdates } = getColumnsAndValues(table, row);
  const placeholders = cols.map((c, i) => (c === 'data' ? `$${i + 1}::jsonb` : `$${i + 1}`)).join(', ');
  await queryable.query(
    `INSERT INTO ${table} (${cols.join(', ')}, updated_at)
     VALUES (${placeholders}, NOW())
     ON CONFLICT (id) DO UPDATE SET ${conflictUpdates.join(', ')}`,
    vals
  );
}

export function createNeonPool(databaseUrl: string): Pool {
  const normalizedUrl = databaseUrl
    .replace(/([?&])channel_binding=[^&]*&?/g, '$1')
    .replace(/[?&]$/, '');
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

export async function ensurePostgresSchema(pool: Pool): Promise<void> {
  for (const table of ALL_TABLES) {
    await pool.query(TABLE_DDL[table]);
  }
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

/**
 * Neon Postgres-backed DataStoreAdapter using 13 dedicated tables:
 * tenants, tenant_settings, users, departments, locations, workflow_levels,
 * incidents, assignments, incident_events, attachments, ai_assessments,
 * notifications, and audit_logs.
 */
export class PostgresDataStore implements DataStoreAdapter {
  public readonly mode = 'neon-postgres' as const;
  private cache: DatabaseSchema = structuredClone(EMPTY_DB);
  private writeQueue: Promise<void> = Promise.resolve();
  private hasData = false;

  constructor(private readonly pool: Pool) {}

  public async init(): Promise<void> {
    await ensurePostgresSchema(this.pool);
    const fresh = structuredClone(EMPTY_DB);
    let totalRows = 0;
    for (const table of ALL_TABLES) {
      const res = await this.pool.query<{ data: unknown }>(
        `SELECT data FROM ${table} ORDER BY updated_at ASC`
      );
      fresh[table] = res.rows.map((r) => r.data) as never;
      totalRows += res.rows.length;
    }
    this.cache = fresh;
    this.hasData = totalRows > 0;
  }

  public exists(): boolean {
    return this.hasData && this.cache.tenants.length > 0;
  }

  private enqueue(task: () => Promise<void>): void {
    this.writeQueue = this.writeQueue.then(task).catch((err) => {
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
    this.enqueue(async () => {
      await upsertRow(this.pool, table, cloned as unknown as Record<string, unknown>);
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
    this.enqueue(async () => {
      await upsertRow(this.pool, table, updated);
    });
    return structuredClone(updated) as unknown as DatabaseSchema[K][number];
  }

  public deleteById<K extends TableName>(table: K, id: string): boolean {
    const list = this.cache[table] as unknown as Array<{ id: string }>;
    const next = list.filter((item) => item.id !== id);
    if (next.length === list.length) return false;
    (this.cache[table] as unknown) = next;
    this.enqueue(async () => {
      await this.pool.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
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
        await client.query(`DELETE FROM ${table}`);
        for (const row of cloned as unknown as Array<Record<string, unknown>>) {
          await upsertRow(client, table, row);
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
        for (const table of ALL_TABLES) {
          await client.query(`DELETE FROM ${table}`);
          for (const row of cloned[table] as unknown as Array<Record<string, unknown>>) {
            await upsertRow(client, table, row);
          }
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
