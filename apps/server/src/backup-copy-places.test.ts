import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { normalisePrefix } from "@waitron/shared";
import { readBucketConfig } from "@waitron/stream";
import { copyPlaces, readBackupDocument } from "./backup-copy-places.js";
import type { PackCopies } from "@waitron/recovery-pack";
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

  it.each(["shop", "/shop//", "/ shop /", "// shop", "/shop /", "/ /", "/a / b/"])(
    "name the saved folder %j so that typing it opens the same one",
    (prefix) => {
      const { copies } = copyPlaces({ stream: { ...STREAM, prefix }, archive: null });
      const printed = (copies as PackCopies).continuous!.folder;
      const typed = readBucketConfig(
        { region: "r", bucket: "b", prefix: printed, accessKeyId: "k", secretAccessKey: "s" },
        (field) => {
          throw new Error(`the restore form refuses the ${field}`);
        },
      );
      expect(normalisePrefix(typed.prefix)).toBe(normalisePrefix(prefix));
    },
  );

  it("keep a folder's outer slashes only where they hold outer spaces", () => {
    const printed = (prefix: string) =>
      (copyPlaces({ stream: { ...STREAM, prefix }, archive: null }).copies as PackCopies)
        .continuous!.folder;
    expect(["/shop//", "// shop", "/shop /", "/ /", "/a / b/"].map(printed)).toEqual([
      "shop",
      "/ shop/",
      "/shop /",
      "/ /",
      "a / b",
    ]);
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

  it("does not change with which folders of the box are used, or how many, as none is printed", () => {
    const at = (...dirs: string[]) =>
      scheduled({ destinations: dirs.map((dir) => folder(dir, `at-${dir}`)) }).digest;
    expect(at("/a")).toMatch(/^[0-9a-f]{64}$/);
    expect(at("/b")).toBe(at("/a"));
    expect(at("/a", "/b")).toBe(at("/a"));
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
