import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, open, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { stageFileDurable, syncFolderHolding } from "./fs-atomic.js";
import {
  checkedKey,
  objectTooLarge,
  SMALL_OBJECT_MAX_BYTES,
  type StorageBackend,
  type StorageCall,
  type StoredObject,
} from "./storage-backend.js";

/**
 * A destination folder. Copies stream under the caller's signal, which is checked again just before
 * each rename, so a write cancelled before then never replaces the object already stored.
 */
export class LocalFsBackend implements StorageBackend {
  constructor(
    readonly id: string,
    private readonly dir: string,
  ) {}

  get localDir(): string {
    return this.dir;
  }

  #path(key: string): string {
    return join(this.dir, checkedKey(key));
  }

  async put(key: string, bytes: Uint8Array, { signal }: StorageCall): Promise<void> {
    const target = this.#path(key);
    signal.throwIfAborted();
    await mkdir(this.dir, { recursive: true });
    const staged = await stageFileDurable(target, bytes, 0o600);
    try {
      signal.throwIfAborted();
      await rename(staged, target);
      await syncFolderHolding(target);
    } catch (err) {
      await rm(staged, { force: true });
      throw err;
    }
  }

  async putFile(key: string, path: string, { signal }: StorageCall): Promise<void> {
    await copyAtomic(path, this.#path(key), signal);
  }

  async getFile(key: string, outPath: string, { signal }: StorageCall): Promise<void> {
    await copyAtomic(this.#path(key), outPath, signal);
  }

  async get(key: string, { signal }: StorageCall): Promise<Buffer> {
    const path = this.#path(key);
    signal.throwIfAborted();
    const handle = await open(path, "r");
    try {
      const { size } = await handle.stat();
      if (size > SMALL_OBJECT_MAX_BYTES) throw objectTooLarge();
      // The file can grow after its size was read, so nothing past one byte over the bound is read.
      let buffer = Buffer.alloc(size + 1);
      let filled = 0;
      for (;;) {
        signal.throwIfAborted();
        if (filled === buffer.length) {
          if (filled > SMALL_OBJECT_MAX_BYTES) throw objectTooLarge();
          const larger = Buffer.alloc(SMALL_OBJECT_MAX_BYTES + 1);
          buffer.copy(larger);
          buffer = larger;
        }
        const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled);
        if (bytesRead === 0) return buffer.subarray(0, filled);
        filled += bytesRead;
      }
    } finally {
      await handle.close();
    }
  }

  async list(prefix: string, { signal }: StorageCall): Promise<StoredObject[]> {
    signal.throwIfAborted();
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
    signal.throwIfAborted();
    const out: StoredObject[] = [];
    for (const name of names) {
      // Exclude the in-progress temp (`<target>.tmp`): it starts with `waitron-` too,
      // so a leftover from a crash between write and rename would otherwise read as a finished backup.
      if (!name.startsWith(prefix) || name.endsWith(".tmp")) continue;
      let info;
      try {
        info = await stat(join(this.dir, name));
      } catch (err) {
        // A concurrent prune/delete can remove this entry between `readdir` and `stat` — skip a
        // vanished file rather than failing the whole listing over it.
        if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw err;
      }
      signal.throwIfAborted();
      if (info.isFile()) out.push({ key: name, size: info.size, mtimeMs: info.mtimeMs });
    }
    // Archive keys start with the run's timestamp, so prefer the higher key when mtimes tie.
    return out.sort(
      (a, b) => b.mtimeMs - a.mtimeMs || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0),
    );
  }

  async delete(key: string, call: StorageCall): Promise<void> {
    await this.deleteMany([key], call);
  }

  async deleteMany(keys: string[], { signal }: StorageCall): Promise<void> {
    const paths = keys.map((key) => this.#path(key));
    for (const path of paths) {
      signal.throwIfAborted();
      await rm(path, { force: true });
    }
    signal.throwIfAborted();
  }

  close(): void {}
}

async function copyAtomic(source: string, target: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await mkdir(dirname(target), { recursive: true });
  // The private directory holds the copy until it is whole and protected.
  const scratch = await mkdtemp(join(dirname(target), ".backup-copy-"));
  try {
    const copied = join(scratch, "payload");
    await pipeline(createReadStream(source), createWriteStream(copied, { mode: 0o600 }), {
      signal,
    });
    await chmod(copied, 0o600);
    const handle = await open(copied, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    signal.throwIfAborted();
    await rename(copied, target);
    await syncFolderHolding(target);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
