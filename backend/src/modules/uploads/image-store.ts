import { promises as fs } from 'fs';
import { join } from 'path';

/**
 * Where uploaded images live. Local disk by default; Supabase Storage for hosting where
 * the disk is wiped on every restart (UPLOAD_STORAGE=supabase). Names are already
 * validated `<uuid>.<ext>` by the caller.
 */
export interface ImageStore {
  /** Fails if the name already exists. */
  put(name: string, data: Buffer, contentType: string): Promise<void>;
  /** null when there is no such file. */
  get(name: string): Promise<Buffer | null>;
  /** No error when the file is already gone. */
  remove(name: string): Promise<void>;
}

export class LocalImageStore implements ImageStore {
  constructor(readonly dir: string) {}

  async put(name: string, data: Buffer): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(join(this.dir, name), data, { flag: 'wx' });
  }

  async get(name: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(join(this.dir, name));
    } catch {
      return null;
    }
  }

  async remove(name: string): Promise<void> {
    try {
      await fs.unlink(join(this.dir, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

export interface SupabaseStoreOptions {
  /** Project URL, e.g. https://abcd.supabase.co */
  url: string;
  /** Secret (server-only) key. Never sent to the browser. */
  secretKey: string;
  /** A private bucket: images are read through the API, not from Supabase directly. */
  bucket: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

/** Supabase Storage over its REST API, so no extra package is needed. */
export class SupabaseImageStore implements ImageStore {
  private readonly base: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: SupabaseStoreOptions) {
    this.base = `${options.url.replace(/\/+$/, '')}/storage/v1/object/${encodeURIComponent(options.bucket)}`;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const key = this.options.secretKey;
    const headers: Record<string, string> = { apikey: key, ...extra };
    // Older service_role keys are JWTs and also go in Authorization; new sb_secret_ keys do not.
    if (key.split('.').length === 3) headers.Authorization = `Bearer ${key}`;
    return headers;
  }

  private call(name: string, init: RequestInit): Promise<Response> {
    return this.fetchFn(`${this.base}/${encodeURIComponent(name)}`, {
      ...init,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }

  async put(name: string, data: Buffer, contentType: string): Promise<void> {
    const res = await this.call(name, {
      method: 'POST',
      headers: this.headers({
        'Content-Type': contentType,
        'x-upsert': 'false',
      }),
      body: new Uint8Array(data),
    });
    if (!res.ok)
      throw new Error(`Storage upload failed with status ${res.status}`);
  }

  async get(name: string): Promise<Buffer | null> {
    const res = await this.call(name, {
      method: 'GET',
      headers: this.headers(),
    });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    // Supabase reports a missing object as 400 or 404.
    if (res.status === 400 || res.status === 404) return null;
    throw new Error(`Storage download failed with status ${res.status}`);
  }

  async remove(name: string): Promise<void> {
    const res = await this.call(name, {
      method: 'DELETE',
      headers: this.headers(),
    });
    if (!res.ok && res.status !== 400 && res.status !== 404) {
      throw new Error(`Storage delete failed with status ${res.status}`);
    }
  }
}
