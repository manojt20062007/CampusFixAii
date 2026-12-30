import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { DatabaseSchema, TableName } from '../types';
import { DataStoreAdapter } from './interfaces';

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

/**
 * Local JSON-backed Data Store adapter used ONLY in local-dev testing
 * when Zoho Catalyst Data Store cannot be reached locally.
 * Persists atomically under `.local-data/datastore.json` (gitignored).
 */
export class LocalFileDataStore implements DataStoreAdapter {
  public readonly mode = 'local-dev' as const;
  private readonly filePath: string;
  private cache: DatabaseSchema | null = null;

  constructor(baseDir: string = config.localDataDir) {
    this.filePath = path.join(baseDir, 'datastore.json');
  }

  public exists(): boolean {
    return fs.existsSync(this.filePath);
  }

  private ensureDir(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
  }

  private load(): DatabaseSchema {
    if (this.cache) return this.cache;
    this.ensureDir();
    if (!fs.existsSync(this.filePath)) {
      this.cache = structuredClone(EMPTY_DB);
      this.persist();
      return this.cache;
    }
    const raw = fs.readFileSync(this.filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    this.cache = { ...structuredClone(EMPTY_DB), ...parsed };
    return this.cache;
  }

  private persist(): void {
    if (!this.cache) return;
    this.ensureDir();
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.cache, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  public readAll(): DatabaseSchema {
    return structuredClone(this.load());
  }

  public getTable<K extends TableName>(table: K): DatabaseSchema[K] {
    const db = this.load();
    return structuredClone(db[table]);
  }

  public insert<K extends TableName>(
    table: K,
    row: DatabaseSchema[K][number]
  ): DatabaseSchema[K][number] {
    const db = this.load();
    (db[table] as Array<DatabaseSchema[K][number]>).push(structuredClone(row));
    this.persist();
    return structuredClone(row);
  }

  public updateById<K extends TableName>(
    table: K,
    id: string,
    patch: Partial<DatabaseSchema[K][number]>
  ): DatabaseSchema[K][number] | null {
    const db = this.load();
    const list = db[table] as unknown as Array<{ id: string } & Record<string, unknown>>;
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...structuredClone(patch) };
    this.persist();
    return structuredClone(list[idx]) as unknown as DatabaseSchema[K][number];
  }

  public deleteById<K extends TableName>(table: K, id: string): boolean {
    const db = this.load();
    const list = db[table] as Array<{ id: string }>;
    const next = list.filter((item) => item.id !== id);
    if (next.length === list.length) return false;
    (db[table] as unknown) = next;
    this.persist();
    return true;
  }

  public replaceTable<K extends TableName>(table: K, rows: DatabaseSchema[K]): void {
    const db = this.load();
    db[table] = structuredClone(rows);
    this.persist();
  }

  public reset(initialData: DatabaseSchema): void {
    this.cache = structuredClone(initialData);
    this.persist();
  }
}
