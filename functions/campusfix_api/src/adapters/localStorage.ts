import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { ObjectStorageAdapter } from './interfaces';

/**
 * Local disk Object Storage adapter emulating Zoho Catalyst Stratus.
 * Bytes are kept strictly outside the public web root under `.local-data/stratus/`.
 * Access is only ever exposed through authenticated & tenant-checked API routes.
 */
export class LocalDiskObjectStorage implements ObjectStorageAdapter {
  public readonly mode = 'local-dev' as const;
  private readonly rootDir: string;

  constructor(baseDir: string = config.localDataDir) {
    this.rootDir = path.join(baseDir, 'stratus');
  }

  private resolveSafePath(objectKey: string): string {
    const normalized = objectKey.replace(/\\/g, '/').replace(/^\/+/, '');
    const full = path.resolve(this.rootDir, normalized);
    const rootResolved = path.resolve(this.rootDir);
    if (!full.startsWith(rootResolved + path.sep)) {
      throw new Error('Invalid object key path traversal rejected.');
    }
    return full;
  }

  public async putObject(objectKey: string, data: Buffer, _mimeType: string): Promise<void> {
    const target = this.resolveSafePath(objectKey);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }

  public async getObject(objectKey: string): Promise<{ data: Buffer; exists: boolean }> {
    const target = this.resolveSafePath(objectKey);
    if (!fs.existsSync(target)) {
      return { data: Buffer.alloc(0), exists: false };
    }
    return { data: fs.readFileSync(target), exists: true };
  }

  public async deleteObject(objectKey: string): Promise<boolean> {
    const target = this.resolveSafePath(objectKey);
    if (!fs.existsSync(target)) return false;
    fs.unlinkSync(target);
    return true;
  }

  public async clearAll(): Promise<void> {
    if (fs.existsSync(this.rootDir)) {
      fs.rmSync(this.rootDir, { recursive: true, force: true });
    }
    fs.mkdirSync(this.rootDir, { recursive: true });
  }
}
