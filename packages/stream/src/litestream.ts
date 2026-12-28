import { VENUE_FILE, LITESTREAM_META_SUFFIX } from "@waitron/store";
import { basename, dirname, join } from "node:path";
import { AppError, readVariable } from "@waitron/shared";
import { bucketKey, normalisePrefix } from "./names.js";
import type { BucketConfig } from "./s3-store.js";
import "./errors.js";

/**
 * The one Litestream version this package runs. `scripts/litestream-pin.test.ts` holds it equal to
 * the box image's, the setup script's and the bench's. Moving it also means regenerating the image's
 * Litestream notice file (`deploy/third-party/README.md`).
 */
export const LITESTREAM_VERSION = "0.5.18";
export const LITESTREAM_SHUTDOWN_TIMEOUT_MS = 4500;

/** Found on PATH, where the box image puts it. */
export const DEFAULT_LITESTREAM_BIN = "litestream";

/**
 * `WAITRON_LITESTREAM_BIN`, or {@link DEFAULT_LITESTREAM_BIN} when it is unset or empty. Never
 * throws.
 */
export function resolveLitestreamBin(env: Readonly<Record<string, string | undefined>>): string {
  const value = readVariable(env, "WAITRON_LITESTREAM_BIN");
  return value === undefined || value === "" ? DEFAULT_LITESTREAM_BIN : value;
}

/** Secrets reach Litestream through its environment, never through the file. */
export const ENV_ACCESS_KEY_ID = "WAITRON_STREAM_ACCESS_KEY_ID";
export const ENV_SECRET_ACCESS_KEY = "WAITRON_STREAM_SECRET_ACCESS_KEY";
export const ENV_ENCRYPTION_KEY = "WAITRON_STREAM_ENCRYPTION_KEY";
export const SYNC_SOCKET_ENV = "LITESTREAM_SYNC_SOCKET";

const BUCKET_NAME = /^[a-z0-9.-]+$/;
const LONE_SURROGATE = /\p{Cs}/u;

/** Printable ASCII without the quote: what a single-quoted YAML scalar holds whole on one line. */
const SINGLE_QUOTABLE = /^[\x20-\x26\x28-\x7e]*$/;

/**
 * The environment that hands Litestream the bucket key. Each value is substituted into the
 * configuration's text inside single quotes before the YAML is parsed, so a value that could end or
 * fold that scalar is refused here, before anything is started.
 */
export function litestreamEnv(
  keys: Pick<BucketConfig, "accessKeyId" | "secretAccessKey" | "credentials">,
  streamKey: string,
): Record<string, string> {
  for (const field of ["accessKeyId", "secretAccessKey"] as const) {
    if (!SINGLE_QUOTABLE.test(keys[field])) {
      throw new AppError("backup.stream_config_unsafe", { field });
    }
  }
  if (!/^[A-Za-z0-9+/]{43}=$/.test(streamKey) || Buffer.from(streamKey, "base64").length !== 32) {
    throw new AppError("backup.stream_config_unsafe", { field: "streamKey" });
  }
  if (keys.credentials) return { [ENV_ENCRYPTION_KEY]: streamKey };
  return {
    [ENV_ACCESS_KEY_ID]: keys.accessKeyId,
    [ENV_SECRET_ACCESS_KEY]: keys.secretAccessKey,
    [ENV_ENCRYPTION_KEY]: streamKey,
  };
}

/**
 * Litestream's configuration for one database streaming into one generation.
 *
 * - Litestream expands variables over the whole file's text before parsing it
 *   (`cmd/litestream/main.go:608-609` at the pinned tag), so the key is named, never written, and a
 *   `$` in any other value is refused. The references are single-quoted because the key's own
 *   characters are parsed as YAML after substitution; {@link litestreamEnv} refuses what a quote
 *   cannot hold. A `$` inside a value the environment supplies is not expanded again
 *   (`bench/sqlite-failover/src/litestream.ts`, on `ENV_ACCESS_KEY_ID`).
 * - One full copy a week; `retention` takes no unit above hours. Retention exceeds the interval so
 *   the previous full copy is still there when a new one lands: Litestream applies it right after
 *   each new full copy, and when it starts, and keeps at least one (`db.go:3096-3108`, `store.go:587`
 *   and `:618-620` at the pinned tag). 335h rather than 336h leaves an hour's margin for the copy
 *   from two weeks before to be past retention when a new one lands.
 * - `l0-retention` is Litestream's default, explicit for the file-time estimate without a sync socket. A
 *   level-0 file must stay listed at least that long for the estimate.
 * - `shutdown-timeout` replaces Litestream's 30 seconds (`cmd/litestream/main.go:361` at the pinned
 *   tag), so a stop against a bucket that never answers ends in Litestream's own exit before the
 *   forced stop in `litestream-process.ts`. A value it cannot parse is only logged and the 30
 *   seconds kept (`main.go:682-689`).
 * - The path and the address are double-quoted YAML scalars (JSON's escaping is valid there), so a
 *   `:` or `#` in either cannot change the structure.
 */
export function litestreamConfig(input: {
  dbPath: string;
  replicaUrl: string;
  enableSyncSocket?: boolean;
  renewable?: boolean;
}): string {
  const { dbPath, replicaUrl } = input;
  for (const [field, value] of Object.entries({ dbPath, replicaUrl })) {
    if (value.includes("$")) throw new AppError("backup.stream_config_unsafe", { field });
  }
  return [
    ...(input.renewable
      ? []
      : [
          `access-key-id: '\${${ENV_ACCESS_KEY_ID}}'`,
          `secret-access-key: '\${${ENV_SECRET_ACCESS_KEY}}'`,
        ]),
    "snapshot:",
    "  interval: 168h",
    "  retention: 335h",
    "l0-retention: 5m",
    "l0-retention-check-interval: 5m",
    `shutdown-timeout: ${LITESTREAM_SHUTDOWN_TIMEOUT_MS}ms`,
    "",
    ...(input.enableSyncSocket
      ? ["socket:", "  enabled: true", `  path: '\${${SYNC_SOCKET_ENV}}'`, ""]
      : []),
    "dbs:",
    `  - path: ${JSON.stringify(input.dbPath)}`,
    "    replica:",
    `      url: ${JSON.stringify(input.replicaUrl)}`,
    `      sse-customer-key: '\${${ENV_ENCRYPTION_KEY}}'`,
    "",
  ].join("\n");
}

/**
 * Litestream's `s3://` address for one generation, and the only place it is built: the same key
 * {@link bucketKey} gives the object store, so the supervisor, its listings and the restore all name
 * one folder. With an endpoint Litestream defaults to path-style addressing
 * (`s3/replica_client.go:179-187` at the pinned tag), which non-Amazon stores need.
 *
 * Litestream reads the path through Go's `url.Parse` and then `path.Clean`
 * (`replica_url.go:106` at the pinned tag). Each segment is percent-encoded so `#` and `?` stay in
 * the path, and a prefix holding an empty, `.` or `..` segment is refused, because cleaning would
 * move Litestream to a folder the object store does not write to. Half a surrogate pair is refused
 * too: `encodeURIComponent` throws on it. The bucket is the host, which is not encoded, so only
 * S3's bucket-name characters are let through there.
 */
export function replicaUrl(bucket: BucketConfig, generation: string): string {
  if (!BUCKET_NAME.test(bucket.bucket)) {
    throw new AppError("backup.stream_config_unsafe", { field: "bucket" });
  }
  const prefixSegments = normalisePrefix(bucket.prefix).split("/").slice(0, -1);
  if (
    prefixSegments.some(
      (segment) =>
        segment === "" || segment === "." || segment === ".." || LONE_SURROGATE.test(segment),
    )
  ) {
    throw new AppError("backup.stream_config_unsafe", { field: "prefix" });
  }
  const path = bucketKey(bucket, generation).split("/").map(encodeURIComponent).join("/");
  const query = new URLSearchParams({ region: bucket.region });
  if (bucket.endpoint !== undefined) query.set("endpoint", bucket.endpoint);
  return `s3://${bucket.bucket}/${path}?${query.toString()}`;
}

/** Builds, and discards, the Litestream configuration and environment these settings would get. */
export function checkLitestreamSettings(bucket: BucketConfig): void {
  litestreamConfig({
    dbPath: VENUE_FILE,
    replicaUrl: replicaUrl(bucket, "gen-0-node-20260101T000000Z"),
  });
  litestreamEnv(bucket, Buffer.alloc(32).toString("base64"));
}

/** Litestream's own state for `dbPath`: `.<file>-litestream` beside it (`db.go:342` at the pinned tag). */
export function litestreamMetaDir(dbPath: string): string {
  return join(dirname(dbPath), `.${basename(dbPath)}${LITESTREAM_META_SUFFIX}`);
}
