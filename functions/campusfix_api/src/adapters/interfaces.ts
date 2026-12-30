import { DatabaseSchema, TableName } from '../types';

export interface DataStoreAdapter {
  mode: 'local-dev' | 'catalyst' | 'neon-postgres';
  readAll(): DatabaseSchema;
  getTable<K extends TableName>(table: K): DatabaseSchema[K];
  insert<K extends TableName>(table: K, row: DatabaseSchema[K][number]): DatabaseSchema[K][number];
  updateById<K extends TableName>(
    table: K,
    id: string,
    patch: Partial<DatabaseSchema[K][number]>
  ): DatabaseSchema[K][number] | null;
  deleteById<K extends TableName>(table: K, id: string): boolean;
  replaceTable<K extends TableName>(table: K, rows: DatabaseSchema[K]): void;
  reset(initialData: DatabaseSchema): void;
  exists(): boolean;
  flush?(): Promise<void>;
}

export interface ObjectStorageAdapter {
  mode: 'local-dev' | 'catalyst-stratus' | 'neon-postgres';
  putObject(objectKey: string, data: Buffer, mimeType: string): Promise<void>;
  getObject(objectKey: string): Promise<{ data: Buffer; exists: boolean }>;
  deleteObject(objectKey: string): Promise<boolean>;
  clearAll(): Promise<void>;
}
