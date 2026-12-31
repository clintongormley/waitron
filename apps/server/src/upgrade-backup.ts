import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import type { Database } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import { readArchiveSettings } from "./archive-settings.js";
import { readStreamSettings, type StreamHost } from "./stream-host.js";

type Check = (signal: AbortSignal) => Promise<boolean>;
type ReadTargets = () => Promise<{ live: Check | undefined; scheduled: Check | undefined }>;

export async function readUpgradeTargets(
  db: Database,
  ring: KeyRing,
  stream: StreamHost,
  revision: string | null,
  upload: Check,
): ReturnType<ReadTargets> {
  const direct = await readStreamSettings(db, ring);
  const archive = await readArchiveSettings(db, ring);
  if ((archive?.revision ?? null) !== revision) throw new Error("Backup settings changed");
  const cloud = archive?.enabled && archive.cloud;
  const remote = cloud || (archive?.enabled && archive.destinations.some((d) => d.kind === "s3"));
  return {
    live: direct
      ? (signal) => stream.checkDirectShutdownUpload(direct, signal)
      : cloud
        ? (signal) => stream.checkCloudUpload(signal)
        : undefined,
    scheduled: remote ? upload : undefined,
  };
}

async function prepare(read: ReadTargets, signal: AbortSignal) {
  const { live, scheduled } = await read();
  if (!live && !scheduled) return "unconfigured";
  do {
    signal.throwIfAborted();
    if (live && (await live(signal).catch(() => false))) return "current";
    if (scheduled) return (await scheduled(signal)) ? "current" : "failed";
    await delay(1000, undefined, { signal });
  } while (!signal.aborted);
  return "failed";
}

export function listenForUpgradeBackup(path: string, read: ReadTargets) {
  return listenForInstaller(path, (signal) => prepare(read, signal).catch(() => "failed"));
}

/** Sends each caller on the socket at `path` one answer; a rejected one closes it with none. */
export async function listenForInstaller(
  path: string,
  answer: (signal: AbortSignal, client: Socket) => Promise<string>,
) {
  const stopping = new AbortController();
  const server = createServer((client) => {
    const gone = new AbortController();
    const signal = AbortSignal.any([
      gone.signal,
      stopping.signal,
      AbortSignal.timeout(20 * 60_000),
    ]);
    client.on("error", () => client.destroy());
    client.once("close", () => gone.abort());
    signal.addEventListener("abort", () => client.destroy(), { once: true });
    void answer(signal, client).then(
      (result) => client.end(result),
      () => client.destroy(),
    );
  });
  if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) unlinkSync(path);
  server.listen(path);
  await once(server, "listening");
  try {
    chmodSync(path, 0o600);
  } catch (error) {
    server.close();
    throw error;
  }
  return async () => {
    stopping.abort();
    server.close();
    await once(server, "close");
  };
}
