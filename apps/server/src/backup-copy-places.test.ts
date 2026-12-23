import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { copyPlaces, readBackupDocument } from "./backup-copy-places.js";
import type { StoredArchive, StoredStream } from "./backup-settings-document.js";
import { storeArchivePart } from "./testing/backup-settings.js";

const STREAM: StoredStream = {
  endpoint: "https://s3.example.com",
  region: "eu-west-1",
  bucket: "live-bucket",
  prefix: "/shop//",
};
const OWN = {
  kind: "s3",
  id: "bucket",
  bucket: { region: "eu-south-2", bucket: "daily-bucket", prefix: "archives/" },
};
const folder = (dir: string, id = "primary") => ({ kind: "local-fs", id, dir });
const ARCHIVE: StoredArchive = {
  revision: "11111111-1111-4111-8111-111111111111",
  writtenAt: "2026-12-23T10:00:00.000Z",
  enabled: true,
  cloud: false,
  destinations: [OWN],
  schedule: { kind: "wall-clock", days: "daily", at: "auto" },
  retention: { count: 7, days: 30 },
  destinationTimeoutMs: 15 * 60 * 1000,
};
const archive = (over: Partial<StoredArchive>) => ({ ...ARCHIVE, ...over });
const scheduled = (over: Partial<StoredArchive>) =>
  copyPlaces({ stream: null, archive: archive(over) });

describe("the places a recovery pack names", () => {
  it("are the continuous copy and each kind of scheduled place, folders without outer slashes", () => {
    const { copies, digest } = copyPlaces({
      stream: STREAM,
      archive: archive({ cloud: true, destinations: [folder("/var/backups"), OWN] }),
    });
    expect(copies).toStrictEqual({
      continuous: {
        address: "https://s3.example.com",
        bucket: "live-bucket",
        region: "eu-west-1",
        folder: "shop",
      },
      scheduled: { bucket: "daily-bucket", region: "eu-south-2", folder: "archives" },
      cloud: true,
      boxFolder: true,
    });
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("have no address or folder line where none is saved", () => {
    const { copies } = copyPlaces({
      stream: { ...STREAM, endpoint: null, prefix: "" },
      archive: null,
    });
    expect(copies).toStrictEqual({ continuous: { bucket: "live-bucket", region: "eu-west-1" } });
  });

  it.each([
    ["nothing is saved", null],
    ["scheduled backups are off", archive({ enabled: false, cloud: true })],
  ])("are none, with no digest, when %s", (_name, saved) => {
    expect(copyPlaces({ stream: null, archive: saved })).toStrictEqual({ copies: {} });
  });

  it.each([
    ["the settings document", null],
    ["the continuous copy's", { stream: { bucket: "b" } as StoredStream, archive: null }],
    ["the scheduled backups'", { stream: STREAM, archive: {} as StoredArchive }],
    ["a scheduled place's", { stream: null, archive: archive({ destinations: [{}] }) }],
  ])("are unreadable, with no digest, when %s settings cannot be read", (_name, doc) => {
    expect(copyPlaces(doc)).toStrictEqual({ copies: "unreadable" });
  });
});

describe("the digest of the places", () => {
  const base = scheduled({ destinations: [folder("/a"), OWN] }).digest;

  it("does not change with the revision, dates, schedule, retention or order of places", () => {
    expect(
      scheduled({
        revision: "22222222-2222-4222-8222-222222222222",
        writtenAt: "2026-12-24T10:00:00.000Z",
        schedule: { kind: "interval", ms: 3_600_000 },
        retention: { count: 1, days: 1 },
        destinationTimeoutMs: 20 * 60 * 1000,
        destinations: [{ ...OWN, bucket: { ...OWN.bucket, prefix: "/archives" } }, folder("/a")],
      }).digest,
    ).toBe(base);
  });

  it("does not change with the order of two folders of the box", () => {
    const two = (...dirs: string[]) =>
      scheduled({ destinations: dirs.map((dir) => folder(dir, `at-${dir}`)) }).digest;
    expect(two("/a", "/b")).toBe(two("/b", "/a"));
    expect(two("/a", "/b")).not.toBe(two("/a"));
  });

  it("differs for every place, each detail of it and its kind", () => {
    const own = (bucket: object) =>
      scheduled({ destinations: [folder("/a"), { ...OWN, bucket: { ...OWN.bucket, ...bucket } }] });
    const place = { endpoint: null, prefix: "x" };
    const all = [
      { digest: base },
      own({ endpoint: "https://s3.example.com" }),
      own({ region: "eu-west-1" }),
      own({ bucket: "other" }),
      own({ prefix: "" }),
      scheduled({ destinations: [folder("/b"), OWN] }),
      scheduled({ destinations: [OWN] }),
      scheduled({ destinations: [folder("/a"), OWN], cloud: true }),
      // The same text split elsewhere between two details, then as another kind.
      copyPlaces({ stream: { ...place, region: "ab", bucket: "cde" }, archive: null }),
      copyPlaces({ stream: { ...place, region: "abc", bucket: "de" }, archive: null }),
      own({ region: "ab", bucket: "cde", prefix: "x" }),
      scheduled({
        destinations: [{ ...OWN, bucket: { region: "ab", bucket: "cde", prefix: "x" } }],
      }),
    ].map(({ digest }) => digest);
    expect(all).not.toContain(undefined);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("reading the backup settings for a pack", () => {
  const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
  const read = () => withTransaction(suite.db, (tx) => readBackupDocument(tx));

  it("answers the saved document, and null when it is not one this version can read", async () => {
    await withTransaction(suite.db, (tx) => storeArchivePart(tx, ARCHIVE));
    expect(await read()).toEqual({ archive: ARCHIVE, stream: null });
    suite.db.run(sql`update settings set version = 99 where module = 'backup'`);
    expect(await read()).toBeNull();
  });

  it("still fails when the read itself fails", async () => {
    const failing = {
      select: () => {
        throw new Error("disk I/O error");
      },
    };
    await expect(readBackupDocument(failing as never)).rejects.toThrow("disk I/O error");
  });
});
