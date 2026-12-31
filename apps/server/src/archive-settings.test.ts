import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getCredential, tryGetCredential, putCredential, loadKeyRing } from "@waitron/credentials";
import { readSettings, saveSettings, settings, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { isAppError } from "@waitron/shared";
import {
  ARCHIVE_PURPOSE,
  archiveNamespace,
  markArchiveRestored,
  parseArchiveSettings,
  readArchiveSettings,
  readArchiveSettingsWithMeta,
  readHeldArchiveSettings,
  resolveArchiveChoice,
  resolveArchiveChoices,
  writeArchiveSettings,
  type ArchiveSettings,
} from "./archive-settings.js";
import { recordMetaOf } from "./backup-settings-evidence.js";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import type { StreamSettings } from "./stream-host.js";

const VENUE = "c0000000-0000-4000-8000-000000000002";
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

const originalStreamSecret = "stream-secret-original";
const stream: StreamSettings = {
  streamId: VENUE,
  bucket: {
    endpoint: "https://s3.example.test",
    region: "eu-north-1",
    bucket: "owner-bucket",
    prefix: "waitron",
    accessKeyId: "AKIASTREAM",
    secretAccessKey: originalStreamSecret,
  },
};

const custom = {
  kind: "custom-s3",
  endpoint: "https://other.example.test",
  region: "eu-west-1",
  bucket: "archive-bucket",
  prefix: "box",
  accessKeyId: "AKIACUSTOM",
  secretAccessKey: "custom-secret",
};

function settingsWith(destinations: ArchiveSettings["destinations"]): ArchiveSettings {
  return {
    revision: "6f1c2a43-8a49-4d0f-9b51-4d4f4c7c2a10",
    cloud: false,
    enabled: true,
    destinations,
    schedule: { kind: "interval", ms: 86_400_000 },
    retention: { count: 7, days: 30 },
    destinationTimeoutMs: 900_000,
  };
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy = { ...value };
  delete copy[key];
  return copy;
}

const isSettingsInvalid = (e: unknown) =>
  isAppError(e) && e.code === "backup.archive_settings_invalid";

function refusal(run: () => unknown): { code: string; params: unknown } {
  try {
    run();
  } catch (error) {
    const e = error as { code: string; params: unknown };
    return { code: e.code, params: e.params };
  }
  throw new Error("expected a refusal");
}

describe("archiveNamespace", () => {
  it("uses the owner-selected folder itself for archives", () => {
    expect(archiveNamespace("/nightly/")).toBe("nightly/");
    expect(archiveNamespace("")).toBe("");
  });

  it("normalizes the selected prefix", () => {
    expect(archiveNamespace("waitron")).toBe("waitron/");
    expect(archiveNamespace("/a/b/")).toBe("a/b/");
  });

  it("uses the bucket root when no prefix is selected", () => {
    expect(archiveNamespace("")).toBe("");
    expect(archiveNamespace("/")).toBe("");
  });

  it.each(["a//b", "a/./b", "../b", "a/..", "a\u0000b", "a\u007fb", "a\u0085b"])(
    "refuses the prefix %j",
    (prefix) => {
      expect(refusal(() => archiveNamespace(prefix))).toEqual({
        code: "backup.request_invalid",
        params: { field: "prefix" },
      });
    },
  );

  it.each([
    ["a right-to-left override", "a‮b"],
    ["a byte-order mark", "﻿a"],
    ["a zero-width space", "a​b"],
    ["a line separator", "a b"],
    ["a paragraph separator", "a b"],
    ["a lone high surrogate", "a\ud800b"],
    ["a lone low surrogate", "a\udc00"],
  ])("refuses a prefix holding %s", (_name, prefix) => {
    expect(refusal(() => archiveNamespace(prefix))).toEqual({
      code: "backup.request_invalid",
      params: { field: "prefix" },
    });
  });

  it("accepts a prefix holding a whole character outside the basic plane", () => {
    expect(archiveNamespace("a\u{1f600}b")).toBe("a\u{1f600}b/");
  });
});

describe("resolveArchiveChoice", () => {
  it("refuses archives at the stream's chosen bucket and prefix", () => {
    expect(
      refusal(() =>
        resolveArchiveChoice(
          { kind: "stream-bucket" },
          {
            stream,
            held: null,
          },
        ),
      ),
    ).toEqual({ code: "backup.archive_namespace_overlap", params: {} });
  });

  const ctx = { stream, held: null };

  it("resolves a local folder to an absolute path under the primary id", () => {
    expect(resolveArchiveChoice({ kind: "local-fs", dir: "/var/other/../backups" }, ctx)).toEqual({
      kind: "local-fs",
      id: "primary",
      dir: "/var/backups",
    });
  });

  it.each(["", "   "])(
    "refuses a local folder of %j, which would be the working directory",
    (dir) => {
      expect(refusal(() => resolveArchiveChoice({ kind: "local-fs", dir }, ctx))).toEqual({
        code: "backup.request_invalid",
        params: { field: "dir" },
      });
    },
  );

  it.each(["backups", "./backups", "../backups"])(
    "refuses the relative local folder %j, asking for the full path",
    (dir) => {
      expect(refusal(() => resolveArchiveChoice({ kind: "local-fs", dir }, ctx))).toEqual({
        code: "backup.request_invalid",
        params: { field: "dir", reason: "relative" },
      });
    },
  );

  it("refuses the stream bucket when no stream is configured", () => {
    expect(
      refusal(() => resolveArchiveChoice({ kind: "stream-bucket" }, { ...ctx, stream: null })).code,
    ).toBe("backup.stream_not_configured");
  });

  it.each(["", "venues", "archives", `venues/${VENUE}`])(
    "refuses the shared bucket and prefix %j",
    (prefix) => {
      const at = { ...stream, bucket: { ...stream.bucket, prefix } };
      expect(
        refusal(() => resolveArchiveChoice({ kind: "stream-bucket" }, { ...ctx, stream: at })),
      ).toEqual({ code: "backup.archive_namespace_overlap", params: {} });
    },
  );

  it("refuses archives nested under the stream's selected folder", () => {
    const body = {
      ...custom,
      endpoint: stream.bucket.endpoint,
      region: stream.bucket.region,
      bucket: stream.bucket.bucket,
      prefix: "waitron/nightly",
    };
    expect(refusal(() => resolveArchiveChoice(body, ctx))).toEqual({
      code: "backup.archive_namespace_overlap",
      params: {},
    });
  });

  it("refuses an archive prefix inside the stream's venue folder", () => {
    const body = {
      ...custom,
      endpoint: stream.bucket.endpoint,
      region: stream.bucket.region,
      bucket: stream.bucket.bucket,
      prefix: `waitron/venues/${VENUE}/old`,
    };
    expect(refusal(() => resolveArchiveChoice(body, ctx))).toEqual({
      code: "backup.archive_namespace_overlap",
      params: {},
    });
  });

  it("refuses an archive folder that contains the stream's venue folder", () => {
    const nested = { ...stream, bucket: { ...stream.bucket, prefix: `data/archives/${VENUE}` } };
    const body = {
      ...custom,
      endpoint: stream.bucket.endpoint,
      region: stream.bucket.region,
      bucket: stream.bucket.bucket,
      prefix: "data",
    };
    expect(refusal(() => resolveArchiveChoice(body, { ...ctx, stream: nested })).code).toBe(
      "backup.archive_namespace_overlap",
    );
  });

  const inStreamVenue = {
    ...custom,
    region: stream.bucket.region,
    bucket: stream.bucket.bucket,
    prefix: `waitron/venues/${VENUE}/old`,
  };

  it.each([
    "https://s3.example.test/",
    "HTTPS://S3.EXAMPLE.TEST",
    "https://S3.example.test",
    "https://s3.example.test:443",
  ])("refuses the stream's endpoint spelled %j", (endpoint) => {
    expect(refusal(() => resolveArchiveChoice({ ...inStreamVenue, endpoint }, ctx)).code).toBe(
      "backup.archive_namespace_overlap",
    );
  });

  describe("on AWS's own endpoint", () => {
    const aws = { ...stream, bucket: without(stream.bucket, "endpoint") };

    it.each(["https://s3.eu-north-1.amazonaws.com", "https://s3.amazonaws.com/"])(
      "refuses %j as the same place as no endpoint",
      (endpoint) => {
        const body = { ...inStreamVenue, endpoint };
        expect(refusal(() => resolveArchiveChoice(body, { ...ctx, stream: aws })).code).toBe(
          "backup.archive_namespace_overlap",
        );
      },
    );

    it("refuses no endpoint as the same place as the regional AWS endpoint", () => {
      const regional = {
        ...stream,
        bucket: { ...stream.bucket, endpoint: "https://s3.eu-north-1.amazonaws.com" },
      };
      const body = without(inStreamVenue, "endpoint");
      expect(refusal(() => resolveArchiveChoice(body, { ...ctx, stream: regional })).code).toBe(
        "backup.archive_namespace_overlap",
      );
    });

    it("allows another endpoint in the same-named bucket", () => {
      expect(resolveArchiveChoice(inStreamVenue, { ...ctx, stream: aws }).kind).toBe("s3");
    });
  });

  it.each([
    ["the stream's venues folder itself", "waitron/venues"],
    ["another venue's stream folder", "waitron/venues/d0000000-0000-4000-8000-000000000009"],
    ["a folder inside the stream prefix", "waitron/generation/x"],
  ])("refuses an archive prefix inside %s", (_name, prefix) => {
    const body = { ...inStreamVenue, endpoint: stream.bucket.endpoint, prefix };
    expect(refusal(() => resolveArchiveChoice(body, ctx)).code).toBe(
      "backup.archive_namespace_overlap",
    );
  });

  it("allows the same prefix in a different bucket", () => {
    const body = { ...custom, prefix: `waitron/venues/${VENUE}/old` };
    expect(resolveArchiveChoice(body, ctx).kind).toBe("s3");
  });

  it("resolves a custom bucket", () => {
    const bucket = without(custom, "kind");
    expect(resolveArchiveChoice(custom, ctx)).toEqual({
      kind: "s3",
      id: "bucket",
      bucket,
    });
  });

  it.each([undefined, ""])("refuses a first custom save with secret %j", (secretAccessKey) => {
    expect(refusal(() => resolveArchiveChoice({ ...custom, secretAccessKey }, ctx))).toEqual({
      code: "backup.request_invalid",
      params: { field: "secretAccessKey" },
    });
  });

  describe("with a custom bucket already held", () => {
    const first = resolveArchiveChoice(custom, ctx);
    const held = settingsWith([first]);

    it("keeps the held secret when the bucket is unchanged", () => {
      const saved = resolveArchiveChoice({ ...custom, secretAccessKey: "" }, { ...ctx, held });
      if (saved.kind !== "s3") throw new Error("expected a bucket");
      expect(saved.bucket.secretAccessKey).toBe("custom-secret");
    });

    it.each([
      ["endpoint", "https://moved.example.test"],
      ["region", "eu-south-1"],
      ["bucket", "moved-bucket"],
      ["prefix", "elsewhere"],
      ["accessKeyId", "AKIAMOVED"],
    ])("refuses an empty secret once the %s has moved", (field, value) => {
      const body = { ...custom, secretAccessKey: "", [field]: value };
      expect(refusal(() => resolveArchiveChoice(body, { ...ctx, held }))).toEqual({
        code: "backup.request_invalid",
        params: { field: "secretAccessKey" },
      });
    });

    it("refuses an empty secret once the endpoint is removed", () => {
      const body = without({ ...custom, secretAccessKey: "" }, "endpoint");
      expect(refusal(() => resolveArchiveChoice(body, { ...ctx, held })).params).toEqual({
        field: "secretAccessKey",
      });
    });
  });

  it.each([
    [null, "destinations"],
    [[], "destinations"],
    ["local-fs", "destinations"],
    [{ kind: "google-drive" }, "destinations"],
    [{ kind: "local-fs", dir: 5 }, "dir"],
    [{ kind: "local-fs", dir: ["/a"] }, "dir"],
    [{ kind: "local-fs", dir: "/a", extra: 1 }, "destinations"],
    [{ kind: "stream-bucket", prefix: "x" }, "destinations"],
    [{ ...custom, region: 1 }, "region"],
    [{ ...custom, bucket: null }, "bucket"],
    [{ ...custom, accessKeyId: ["AKIA"] }, "accessKeyId"],
    [{ ...custom, secretAccessKey: 12 }, "secretAccessKey"],
    [{ ...custom, unexpected: "x" }, "destinations"],
  ])("refuses %j naming %s", (body, field) => {
    expect(refusal(() => resolveArchiveChoice(body, ctx))).toEqual({
      code: "backup.request_invalid",
      params: { field },
    });
  });
});

describe("resolveArchiveChoices", () => {
  const ctx = { stream, held: null };
  const folder = { kind: "local-fs", dir: "/var/backups" };
  const streamBucket = { kind: "stream-bucket" };
  const customBucket = custom;
  const resolvedFolder = { kind: "local-fs", id: "primary", dir: "/var/backups" };
  const resolvedCustom = { kind: "s3", id: "bucket", bucket: without(custom, "kind") };

  it("resolves a folder and a separate bucket together", () => {
    expect(resolveArchiveChoices([folder, customBucket], ctx)).toEqual([
      resolvedFolder,
      resolvedCustom,
    ]);
  });

  it("puts the folder first when the bucket is listed first", () => {
    expect(resolveArchiveChoices([customBucket, folder], ctx)).toEqual([
      resolvedFolder,
      resolvedCustom,
    ]);
  });

  it("resolves a list of one", () => {
    expect(resolveArchiveChoices([custom], ctx)).toEqual([resolveArchiveChoice(custom, ctx)]);
  });

  it.each<[string, unknown]>([
    ["not an array", folder],
    ["null", null],
    ["empty", []],
    ["three entries", [folder, streamBucket, { kind: "local-fs", dir: "/var/other" }]],
    ["two folders", [folder, { kind: "local-fs", dir: "/var/other" }]],
    ["the stream bucket and a custom bucket", [streamBucket, custom]],
    ["two custom buckets", [custom, { ...custom, bucket: "second-bucket" }]],
    ["an entry that is not an object", [folder, "stream-bucket"]],
    ["an entry that is an array", [[folder]]],
  ])("refuses %s naming destinations", (_label, choices) => {
    expect(refusal(() => resolveArchiveChoices(choices, ctx))).toEqual({
      code: "backup.request_invalid",
      params: { field: "destinations" },
    });
  });

  it.each<[string, unknown[], Parameters<typeof resolveArchiveChoices>[1]]>([
    [
      "the stream bucket and a custom bucket with no bucket copy",
      [streamBucket, custom],
      { ...ctx, stream: null },
    ],
    [
      "two custom buckets with no secret",
      [
        { ...custom, secretAccessKey: "" },
        { ...custom, bucket: "second-bucket", secretAccessKey: "" },
      ],
      ctx,
    ],
    ["two folders, the first with no folder", [{ kind: "local-fs", dir: "" }, folder], ctx],
  ])("refuses %s as the list, before either entry is resolved", (_label, choices, at) => {
    expect(refusal(() => resolveArchiveChoices(choices, at))).toEqual({
      code: "backup.request_invalid",
      params: { field: "destinations" },
    });
  });

  it("keeps an entry's own field when that entry is refused", () => {
    expect(
      refusal(() => resolveArchiveChoices([{ kind: "local-fs", dir: "" }, streamBucket], ctx)),
    ).toEqual({ code: "backup.request_invalid", params: { field: "dir" } });
  });
});

describe("parseArchiveSettings", () => {
  const local = { kind: "local-fs" as const, id: "primary", dir: "/var/backups" };
  const bucket = resolveArchiveChoice(custom, { stream: null, held: null });
  const valid = settingsWith([local, bucket]);

  function parseFixture(value: unknown): ArchiveSettings {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return parseArchiveSettings(value, null);
    const raw = value as Record<string, unknown>;
    let keys: { accessKeyId: string; secretAccessKey: string } | null = null;
    const destinations = Array.isArray(raw.destinations)
      ? raw.destinations.map((destination: unknown) => {
          if (destination === null || typeof destination !== "object") return destination;
          const d = destination as Record<string, unknown>;
          if (d.kind !== "s3" || d.bucket === null || typeof d.bucket !== "object")
            return destination;
          const { accessKeyId, secretAccessKey, ...bucket } = d.bucket as Record<string, unknown>;
          keys = { accessKeyId: accessKeyId as string, secretAccessKey: secretAccessKey as string };
          return { ...d, bucket };
        })
      : raw.destinations;
    return parseArchiveSettings({ ...raw, destinations }, keys);
  }

  it("defaults a previously saved archive record to cloud false", () => {
    expect(parseFixture(without(valid, "cloud")).cloud).toBe(false);
  });

  it("allows no folder or bucket when Cloud is on", () => {
    expect(parseFixture({ ...valid, destinations: [], cloud: true })).toMatchObject({
      destinations: [],
      cloud: true,
    });
  });

  it("reads back what it was given", () => {
    expect(parseFixture(valid)).toEqual(valid);
  });

  it("reads a wall-clock schedule", () => {
    const s = {
      ...valid,
      schedule: { kind: "wall-clock", days: [1, 3], at: { hour: 2, minute: 30 } },
    };
    expect(parseFixture(s)).toEqual(s);
  });

  const tampered: [string, (s: Record<string, unknown>) => unknown][] = [
    ["an extra key", (s) => ({ ...s, extra: 1 })],
    ["a missing key", (s) => without(s, "enabled")],
    ["enabled as a string", (s) => ({ ...s, enabled: "true" })],
    ["a restore time that is not a time", (s) => ({ ...s, restoredAt: "yesterday" })],
    ["a non-UUID revision", (s) => ({ ...s, revision: "1" })],
    ["no destinations", (s) => ({ ...s, destinations: [] })],
    ["destinations as an object", (s) => ({ ...s, destinations: {} })],
    ["a null destination", (s) => ({ ...s, destinations: [null] })],
    ["duplicate ids", (s) => ({ ...s, destinations: [local, { ...local, dir: "/other" }] })],
    ["two buckets", (s) => ({ ...s, destinations: [bucket, { ...bucket, id: "second" }] })],
    [
      "two ids sharing one folder",
      (s) => ({ ...s, destinations: [local, { ...local, id: "second" }] }),
    ],
    ["a relative dir", (s) => ({ ...s, destinations: [{ ...local, dir: "rel" }] })],
    [
      "a bucket with an extra key",
      (s) => ({
        ...s,
        destinations: [{ ...bucket, bucket: { ...(bucket as { bucket: object }).bucket, x: "y" } }],
      }),
    ],
    [
      "a bucket with a number region",
      (s) => ({
        ...s,
        destinations: [
          { ...bucket, bucket: { ...(bucket as { bucket: object }).bucket, region: 1 } },
        ],
      }),
    ],
    ["a retired venue id", (s) => ({ ...s, destinations: [{ ...bucket, venueId: "a/b" }] })],
    ["schedule null", (s) => ({ ...s, schedule: null })],
    ["schedule an array", (s) => ({ ...s, schedule: [] })],
    ["an interval of zero", (s) => ({ ...s, schedule: { kind: "interval", ms: 0 } })],
    ["an interval as a string", (s) => ({ ...s, schedule: { kind: "interval", ms: "1000" } })],
    [
      "a weekday of 7",
      (s) => ({
        ...s,
        schedule: { kind: "wall-clock", days: [7], at: "auto" },
      }),
    ],
    [
      "an hour of 24",
      (s) => ({
        ...s,
        schedule: { kind: "wall-clock", days: "daily", at: { hour: 24, minute: 0 } },
      }),
    ],
    ["a folder with no name", (s) => ({ ...s, destinations: [{ ...local, id: "" }] })],
    ["a bucket with no name", (s) => ({ ...s, destinations: [{ ...bucket, id: "" }] })],
    ["Cloud neither on nor off", (s) => ({ ...s, cloud: "yes" })],
    [
      "a Cloud copy less than daily",
      (s) => ({ ...s, cloud: true, schedule: { kind: "interval", ms: 86_400_001 } }),
    ],
    ["a retention count of zero", (s) => ({ ...s, retention: { count: 0, days: 30 } })],
    ["a fractional retention", (s) => ({ ...s, retention: { count: 1.5, days: 30 } })],
    ["a timeout under 30 s", (s) => ({ ...s, destinationTimeoutMs: 29_999 })],
    ["a timeout over 24 h", (s) => ({ ...s, destinationTimeoutMs: 86_400_001 })],
  ];

  it.each(tampered)("refuses %s with the domain code", (_name, tamper) => {
    const { code, params } = refusal(() =>
      parseFixture(tamper(valid as unknown as Record<string, unknown>)),
    );
    expect(code).toBe("backup.archive_settings_invalid");
    expect(JSON.stringify(params)).not.toContain("custom-secret");
  });

  const storedBucket = (bucket as { bucket: object }).bucket;
  it.each([
    ["an endpoint that is not a URL", { endpoint: "not a url" }],
    ["an ftp endpoint", { endpoint: "ftp://s3.example.test" }],
    ["an upper-case bucket name", { bucket: "UP_PER" }],
    ["a prefix with outer spaces", { prefix: " sp " }],
  ])("refuses a stored bucket with %s as the request path would", (_name, change) => {
    const s = { ...valid, destinations: [{ ...bucket, bucket: { ...storedBucket, ...change } }] };
    expect(refusal(() => parseFixture(s))).toEqual({
      code: "backup.archive_settings_invalid",
      params: { reason: "bucket" },
    });
  });

  it.each(["/a/../b", "/var/backups/", "/a//b", "/a/./b"])(
    "refuses a stored folder %j that is not already resolved",
    (dir) => {
      const s = { ...valid, destinations: [{ ...local, dir }] };
      expect(refusal(() => parseFixture(s))).toEqual({
        code: "backup.archive_settings_invalid",
        params: { reason: "destination" },
      });
    },
  );

  it("refuses one folder stored twice with and without a trailing slash", () => {
    const s = { ...valid, destinations: [local, { ...local, id: "second", dir: "/var/backups/" }] };
    expect(refusal(() => parseFixture(s)).code).toBe("backup.archive_settings_invalid");
  });

  it("refuses text that is not JSON", () => {
    expect(refusal(() => parseArchiveSettings("{not json", null)).code).toBe(
      "backup.archive_settings_invalid",
    );
  });
});

describe("stored archive settings", () => {
  const suite = useVenueDb({
    migrations: migrationOptionsFor(manifestSets(), null),
    timeoutMs: 60_000,
  });
  const bucket = resolveArchiveChoice(custom, { stream: null, held: null });
  const input = without(settingsWith([bucket]), "revision");

  it("a local folder archive seals nothing and reads back its settings", async () => {
    const local = without(
      settingsWith([{ kind: "local-fs", id: "primary", dir: "/var/backups" }]),
      "revision",
    );
    const written = await withTransaction(suite.db, (tx) =>
      writeArchiveSettings(tx, ring, local, null),
    );
    expect(
      await withTransaction(suite.db, (tx) =>
        tryGetCredential(tx, ring, { purpose: ARCHIVE_PURPOSE }),
      ),
    ).toBeNull();
    expect(await readArchiveSettings(suite.db, ring)).toEqual(written);
    expect((await readSettings(suite.db, BACKUP_SETTINGS)).doc.archive).toMatchObject({
      ...local,
      revision: written.revision,
    });
  });

  it("a bucket archive seals only its keys and keeps the bucket copy's part", async () => {
    const streamPart = {
      endpoint: null,
      region: "eu-north-1",
      bucket: "stream-bucket",
      prefix: "",
    };
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, BACKUP_SETTINGS, {
        doc: { archive: null, stream: streamPart },
        expectedRevision: 0,
        personId: null,
      }),
    );
    const written = await withTransaction(suite.db, (tx) =>
      writeArchiveSettings(tx, ring, input, null),
    );
    expect(
      await withTransaction(suite.db, (tx) =>
        getCredential(tx, ring, { purpose: ARCHIVE_PURPOSE }),
      ),
    ).toEqual({
      accessKeyId: "AKIACUSTOM",
      secretAccessKey: "custom-secret",
    });
    const { doc } = await readSettings(suite.db, BACKUP_SETTINGS);
    expect(doc.stream).toEqual(streamPart);
    expect(doc.archive?.destinations).toEqual([
      {
        kind: "s3",
        id: "bucket",
        bucket: {
          endpoint: "https://other.example.test",
          region: "eu-west-1",
          bucket: "archive-bucket",
          prefix: "box",
        },
      },
    ]);
    expect(JSON.stringify(doc)).not.toContain("AKIACUSTOM");
    expect(JSON.stringify(doc)).not.toContain("custom-secret");
    expect(await readArchiveSettings(suite.db, ring)).toEqual(written);
  });

  it.each(["bucket without keys", "keys without a bucket"])(
    "refuses %s as unreadable archive settings",
    async (shape) => {
      await withTransaction(suite.db, async (tx) => {
        await saveSettings(tx, BACKUP_SETTINGS, {
          doc: {
            archive: {
              ...settingsWith([]),
              destinations:
                shape === "bucket without keys"
                  ? [
                      {
                        kind: "s3",
                        id: "bucket",
                        bucket: {
                          endpoint: "https://other.example.test",
                          region: "eu-west-1",
                          bucket: "archive-bucket",
                          prefix: "box",
                        },
                      },
                    ]
                  : [{ kind: "local-fs", id: "primary", dir: "/var/backups" }],
              writtenAt: "2026-11-15T00:00:00.000Z",
            },
            stream: null,
          },
          expectedRevision: 0,
          personId: null,
        });
        if (shape === "keys without a bucket")
          await putCredential(tx, ring, {
            purpose: ARCHIVE_PURPOSE,
            value: { accessKeyId: "AKIACUSTOM", secretAccessKey: "custom-secret" },
            personId: null,
          });
      });
      await expect(readArchiveSettings(suite.db, ring)).rejects.toMatchObject({
        code: "backup.archive_settings_invalid",
        params: { reason: "keys" },
      });
      expect(await readHeldArchiveSettings(suite.db, ring)).toEqual({
        unreadable: "backup.archive_settings_invalid",
      });
    },
  );

  it("reads nothing before anything is stored", async () => {
    expect(await readArchiveSettings(suite.db, ring)).toBeNull();
  });

  it("refuses keys saved without archive settings", async () => {
    await withTransaction(suite.db, (tx) =>
      putCredential(tx, ring, {
        purpose: ARCHIVE_PURPOSE,
        personId: null,
        value: { accessKeyId: "AKIACUSTOM", secretAccessKey: "custom-secret" },
      }),
    );
    await expect(readArchiveSettings(suite.db, ring)).rejects.toMatchObject({
      code: "backup.archive_settings_invalid",
      params: { reason: "keys" },
    });
    expect(await readHeldArchiveSettings(suite.db, ring)).toEqual({
      unreadable: "backup.archive_settings_invalid",
    });
  });

  it("mints a new revision on every write and reads back the latest", async () => {
    const first = await withTransaction(suite.db, (tx) =>
      writeArchiveSettings(tx, ring, input, null),
    );
    const second = await withTransaction(suite.db, (tx) =>
      writeArchiveSettings(tx, ring, input, null),
    );
    expect(second.revision).not.toBe(first.revision);
    expect(second).toEqual({ ...input, revision: second.revision });
    expect(await readArchiveSettings(suite.db, ring)).toEqual(second);
  });

  const mark = () => withTransaction(suite.db, (tx) => markArchiveRestored(tx));
  const stored = () => suite.db.select().from(settings).where(eq(settings.module, "backup"));
  const document = async () => (await readSettings(suite.db, BACKUP_SETTINGS)).doc;

  it("marks the stored record restored, replacing an older mark and changing nothing else", async () => {
    const older = "2026-01-02T03:04:05.678Z";
    await withTransaction(suite.db, (tx) =>
      writeArchiveSettings(tx, ring, { ...input, restoredAt: older }, null),
    );
    const before = await document();
    const from = new Date().toISOString();
    await mark();
    const { restoredAt } = (await readArchiveSettings(suite.db, ring))!;
    expect(restoredAt! >= from && restoredAt! <= new Date().toISOString()).toBe(true);
    expect(await document()).toEqual({ ...before, archive: { ...before.archive, restoredAt } });
  });

  it("marks nothing where none are stored or the document cannot be read, and throws any other failure", async () => {
    await mark();
    expect(await stored()).toEqual([]);
    await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, ring, input, null));
    await suite.db.update(settings).set({ version: 99 }).where(eq(settings.module, "backup"));
    const before = await stored();
    await mark();
    expect(await stored()).toEqual(before);
    await expect(markArchiveRestored(null as never)).rejects.toThrow(TypeError);
  });

  it("refuses to store settings that do not validate", async () => {
    await expect(
      withTransaction(suite.db, (tx) =>
        writeArchiveSettings(tx, ring, { ...input, destinations: [] }, null),
      ),
    ).rejects.toSatisfy(isSettingsInvalid);
    expect(await readArchiveSettings(suite.db, ring)).toBeNull();
  });

  it("refuses a tampered stored record with the domain code", async () => {
    await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, ring, input, null));
    await withTransaction(suite.db, async (tx) => {
      const { doc } = await readSettings(tx, BACKUP_SETTINGS);
      await tx
        .update(settings)
        .set({ doc: { ...doc, archive: { ...doc.archive, enabled: 1 } } })
        .where(eq(settings.module, "backup"));
    });
    await expect(readArchiveSettings(suite.db, ring)).rejects.toSatisfy(isSettingsInvalid);
  });

  const digest = async () =>
    createHash("sha256")
      .update(JSON.stringify((await readSettings(suite.db, BACKUP_SETTINGS)).doc.archive))
      .digest("hex");

  it("answers the record with its metadata, and no metadata when nothing is stored", async () => {
    expect(await readArchiveSettingsWithMeta(suite.db, ring)).toEqual({
      meta: null,
      settings: null,
    });
    const written = await withTransaction(suite.db, (tx) =>
      writeArchiveSettings(tx, ring, input, null),
    );
    const read = await readArchiveSettingsWithMeta(suite.db, ring);
    expect(read.settings).toEqual(written);
    expect(read.meta).toEqual({
      keyVersion: 1,
      writtenAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      digest: await digest(),
    });
  });

  it("throws today's code for a key number the box does not hold, carrying the failed row's digest", async () => {
    await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, ring, input, null));
    const otherNumber = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "2",
    });
    const today = await readArchiveSettings(suite.db, otherNumber).catch((e: unknown) => e);
    const error = await readArchiveSettingsWithMeta(suite.db, otherNumber).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "credentials.key_version_unknown" });
    expect(error).toMatchObject({ code: (today as { code: string }).code });
    expect(recordMetaOf(error)).toEqual({
      keyVersion: 1,
      writtenAt: expect.any(String),
      digest: await digest(),
    });
    expect(recordMetaOf(today)).toBeNull();
  });

  it("carries the failed row's digest when the record does not parse", async () => {
    await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, ring, input, null));
    await withTransaction(suite.db, async (tx) => {
      const { doc } = await readSettings(tx, BACKUP_SETTINGS);
      await tx
        .update(settings)
        .set({ doc: { ...doc, archive: { ...doc.archive, retention: { count: 0, days: 30 } } } })
        .where(eq(settings.module, "backup"));
    });
    const error = await readArchiveSettingsWithMeta(suite.db, ring).catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: "backup.archive_settings_invalid",
      params: { reason: "retention" },
    });
    expect(recordMetaOf(error)?.digest).toBe(await digest());
  });
});
