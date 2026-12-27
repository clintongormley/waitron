import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { litestreamConfig, litestreamMetaDir, replicaUrl } from "./litestream.js";
import type { ObjectStore } from "./object-store.js";
import { verifyPointer, type SignedPointer } from "./pointer.js";
import { probeBucket } from "./probe.js";
import type { SupervisorDeps } from "./supervisor.js";

export const CONFIG_FILE = "litestream.yml";

export function writerConfig(
  { bucket, venueDbPath, prepareShutdownSync }: SupervisorDeps,
  generation: string,
): string {
  return litestreamConfig({
    dbPath: venueDbPath,
    replicaUrl: replicaUrl(bucket, generation),
    enableSyncSocket: prepareShutdownSync,
    renewable: bucket.credentials !== undefined,
  });
}

export async function cloudOpening(
  deps: SupervisorDeps,
  pointer: SignedPointer,
): Promise<"resume" | "fresh" | "refuse"> {
  const { body } = pointer;
  const { nodeId, recovery, term, configDir, venueDbPath } = deps;
  if (
    !recovery ||
    body.nodeId !== nodeId ||
    body.recovery?.signerPublicKey !== recovery.signerPublicKey ||
    !verifyPointer(pointer, recovery.signerPublicKey)
  )
    return "refuse";
  if (
    deps.freshCloud ||
    body.term !== term ||
    body.recovery.keyNumber !== recovery.keyNumber ||
    body.recovery.masterKeyId !== recovery.masterKeyId
  )
    return "fresh";
  try {
    if (
      (await readFile(join(configDir, CONFIG_FILE), "utf8")) !== writerConfig(deps, body.generation)
    )
      return "fresh";
    const files = await readdir(join(litestreamMetaDir(venueDbPath), "ltx", "0"));
    return files.some((file) => /^[0-9a-f]{16}-[0-9a-f]{16}\.ltx$/.test(file)) ? "resume" : "fresh";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "fresh";
    throw error;
  }
}

// On resume the original marker is old. Measure the fresh probe before it is deleted.
export async function openingProbe(store: ObjectStore, steady: () => number, signal: AbortSignal) {
  const started = steady();
  let offset = 0;
  const probe = await probeBucket(
    store,
    undefined,
    {
      onWritten: () => {
        const middle = (started + steady()) / 2;
        return (modified) => {
          offset = modified.getTime() - middle;
        };
      },
    },
    { signal },
  );
  return { probe, offset };
}
