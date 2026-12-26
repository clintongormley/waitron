import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { generateNodeKeyPair } from "@waitron/membership";
import { generationName, signPointer, type BucketConfig } from "@waitron/stream";
import { createMemoryObjectStore } from "@waitron/stream/testing/memory-store.js";
import { backupArchiveKey } from "./backup-keys.js";
import { locationWrittenAt } from "./testing/stream-location.js";
import { findStorageBackups } from "./restore-storage.js";

const bucket: BucketConfig = {
  region: "eu-west-1",
  bucket: "venue-copy",
  prefix: "venue",
  accessKeyId: "AKIA",
  secretAccessKey: "secret-0123456789",
};
const signal = new AbortController().signal;
const nodeId = randomUUID();
const takenAt = "2026-09-24T11:00:00.000Z";
const key = backupArchiveKey(new Date(takenAt), { nodeId });
const archive = { key, size: 301, mtimeMs: 0 };

async function liveCopy() {
  const signer = generateNodeKeyPair();
  const writtenAt = "2026-09-23T09:00:05.000Z";
  const oldId = randomUUID();
  const live = await locationWrittenAt(
    signPointer(
      {
        streamId: randomUUID(),
        term: 0,
        nodeId: oldId,
        generation: generationName(0, oldId, new Date(writtenAt)),
        writtenAt,
        recovery: {
          signerPublicKey: signer.publicKey,
          keyNumber: 2,
          masterKeyId: "1caa45f2d2fe567b",
        },
      },
      signer.privateKey,
    ),
    new Date(writtenAt),
  );
  return { live, oldId, writtenAt };
}

it("finds both kinds before the master key, even with a live copy in the entered folder", async () => {
  const { live, oldId, writtenAt } = await liveCopy();
  const result = await findStorageBackups(bucket, signal, {
    openStore: ({ prefix }) =>
      prefix === "venue"
        ? { ...live, listFolders: async () => ["scheduled"] }
        : { ...createMemoryObjectStore(), listFolders: async () => ["deeper"] },
    listFiles: async ({ prefix }) =>
      prefix === "venue" ? [] : [archive, { ...archive, key: "waitron-junk" }],
  });
  expect(result).toEqual({
    incomplete: false,
    backups: [
      { kind: "file", prefix: "venue/scheduled", key, size: 301, nodeId, takenAt },
      { kind: "live", prefix: "venue", nodeId: oldId, takenAt: writtenAt },
    ],
  });
});

it("keeps direct backups but marks the list incomplete above 24 children", async () => {
  const openStore = () => ({
    ...createMemoryObjectStore(),
    listFolders: async () => Array.from({ length: 25 }, (_, i) => String(i)),
  });
  await expect(
    findStorageBackups(bucket, signal, { openStore, listFiles: async () => [archive] }),
  ).resolves.toEqual({
    incomplete: true,
    backups: [{ kind: "file", prefix: "venue", key, size: 301, nodeId, takenAt }],
  });
  await expect(
    findStorageBackups(bucket, signal, { openStore, listFiles: async () => [] }),
  ).rejects.toMatchObject({ code: "restore.stream_folder_required" });
});

it("puts a live copy with no known upload date ahead of dated files", async () => {
  const { live, oldId } = await liveCopy();
  const result = await findStorageBackups(bucket, signal, {
    openStore: () => ({ ...live, list: async () => [], listFolders: async () => [] }),
    listFiles: async () => [archive],
  });
  expect(result.backups[0]).toEqual({
    kind: "live",
    prefix: "venue",
    nodeId: oldId,
    takenAt: null,
  });
});

it("skips unsafe child names without hiding a scheduled backup in another folder", async () => {
  const result = await findStorageBackups(bucket, signal, {
    openStore: () => ({
      ...createMemoryObjectStore(),
      listFolders: async () => ["..", generationName(0, nodeId, new Date(takenAt)), "scheduled"],
    }),
    listFiles: async ({ prefix }) => (prefix === "venue" ? [] : [archive]),
  });
  expect(result.backups.map((row) => row.prefix)).toEqual(["venue/scheduled"]);
});

it.each(["live", "child"])("keeps a scheduled file when the %s cannot be read", async (fault) => {
  const store = createMemoryObjectStore();
  const result = await findStorageBackups(bucket, signal, {
    openStore: () => ({
      ...store,
      get: fault === "live" ? async () => ({ body: new Uint8Array(), etag: "broken" }) : store.get,
      listFolders: async () => ["child"],
    }),
    listFiles: async ({ prefix }) => {
      if (prefix === "venue") return [archive];
      if (fault === "child") throw new Error("access denied");
      return [];
    },
  });
  expect(result).toEqual({
    incomplete: true,
    backups: [{ kind: "file", prefix: "venue", key, size: 301, nodeId, takenAt }],
  });
});

it("refuses an unreadable root even if there is a live copy", async () => {
  const { live } = await liveCopy();
  await expect(
    findStorageBackups(bucket, signal, {
      openStore: () => ({ ...live, listFolders: async () => [] }),
      listFiles: async () => {
        throw new Error("access denied");
      },
    }),
  ).rejects.toThrow("access denied");
});
