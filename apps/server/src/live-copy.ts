import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { STREAM_DIR } from "@waitron/store";
import { writeFileDurable } from "./fs-atomic.js";
import type { StoredStream } from "./backup-settings-document.js";

export function liveCopy(
  stateDir: string,
  nodeId: string,
  id: string,
  storage?: Omit<StoredStream, "endpoint"> & { endpoint?: string | null },
) {
  const file = join(stateDir, STREAM_DIR, storage ? "live-copy.json" : "cloud-upload.json");
  const place = storage
    ? [
        nodeId,
        id,
        "storage",
        storage.endpoint ?? null,
        storage.region,
        storage.bucket,
        storage.prefix,
      ]
    : [nodeId, id, "cloud"];
  return {
    async save(at: string) {
      const saved = await this.read();
      if (saved && Date.parse(saved) <= Date.now() && Date.parse(saved) >= Date.parse(at)) return;
      await writeFileDurable(file, JSON.stringify({ place, at }), 0o600);
    },
    async read() {
      try {
        const saved = JSON.parse(await readFile(file, "utf8")) as { place: unknown; at: string };
        if (
          JSON.stringify(saved.place) === JSON.stringify(place) &&
          new Date(saved.at).toISOString() === saved.at
        )
          return saved.at;
      } catch {
        // A missing or unreadable display time must never prevent copying.
      }
      return undefined;
    },
  };
}
