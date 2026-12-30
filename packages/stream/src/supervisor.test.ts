import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateNodeKeyPair, signBytes } from "@waitron/membership";
import { AppError } from "@waitron/shared";
import type { BucketOperation } from "./errors.js";
import { claimGeneration, generationPrefix, markerKey } from "./generations.js";
import { generationName } from "./names.js";
import type { ObjectStore } from "./object-store.js";
import {
  pointerKey,
  readPointer,
  SentPointers,
  writePointer,
  type SignedPointer,
} from "./pointer.js";
import { CommitLog } from "./freshness.js";
import { PROBE_PREFIX } from "./probe.js";
import { createS3ObjectStore, type BucketConfig } from "./s3-store.js";
import { FakeChild, FakeLitestream } from "./testing/fake-litestream.js";
import { ManualClock } from "./testing/manual-clock.js";
import { silentBucket } from "./testing/silent-bucket.js";
import { SwitchableStore } from "./testing/switchable-store.js";
import {
  OPEN_RETRY_MS,
  PRUNE_EVERY_MS,
  READ_DEADLINE_MS,
  RESTART_BACKOFF_MS,
  StreamSupervisor,
  exitCategory,
  type SupervisorDeps,
} from "./supervisor.js";

const writer = generateNodeKeyPair();
const STREAM_KEY = Buffer.alloc(32, 7).toString("base64");
const VENUE = "venue-1";
const NODE = "node-a";
const START = "2026-09-23T12:00:00Z";
const LIMIT = 1_000;
const BUCKET: BucketConfig = {
  region: "eu-south-2",
  bucket: "venue-copies",
  prefix: "",
  accessKeyId: "AKIAEXAMPLE",
  secretAccessKey: "secret-example",
};

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

const fullCopyOf = (generation: string) =>
  `${generationPrefix(generation)}0000/0000000000000001-0000000000000001.ltx`;
const markerOf = (generation: string) => markerKey(generation);
const hex16 = (n: number) => n.toString(16).padStart(16, "0");

interface HarnessOptions {
  recovery?: SupervisorDeps["recovery"];
  persistPointers?: (entries: string[]) => Promise<void>;
  toSpare?: boolean;
  term?: number;
  streamId?: string;
  bucket?: BucketConfig;
  cloud?: boolean;
  version?: string;
  sync?: (args: readonly string[], env: Readonly<Record<string, string>>) => FakeChild;
  versionExitCode?: number | null;
  versionHangs?: boolean;
  /** What successive fold-backs report, or throw; `true` once the list runs out. */
  foldResults?: (boolean | Error)[];
  /** What every `replicate` child prints. */
  replicateOutput?: string;
  /** The PID every `replicate` child reports. */
  pid?: number;
  readCommandLine?: SupervisorDeps["readCommandLine"];
  /** A `replicate` start that throws at once, as `spawn` does for arguments it cannot use. */
  replicateThrows?: boolean;
  litestreamBin?: string;
  stopWaitMs?: number;
  /** How far the bucket's clock runs ahead of this box's; negative when behind. */
  bucketAheadMs?: number;
  /** False gives `successor()` a record of the pointers sent of its own, not the first one's. */
  shareSentPointers?: boolean;
  /** What the supervisor reaches the bucket through, given the harness's own store. */
  wrapStore?: (store: ObjectStore) => ObjectStore;
}

async function harness(options: HarnessOptions = {}) {
  const events: string[] = [];
  const clock = new ManualClock(START);
  const store = new SwitchableStore(
    () => new Date(clock.trueNow().getTime() + (options.bucketAheadMs ?? 0)),
    events,
  );
  /** Every prefix a listing was answered for, in order. */
  const listed: string[] = [];
  const list = store.list.bind(store);
  store.list = async (prefix, call) => {
    const answer = await list(prefix, call);
    listed.push(prefix);
    return answer;
  };
  /** Writes the bucket check attempted, answered or not. */
  let probeWrites = 0;
  const put = store.put.bind(store);
  store.put = async (key, body, cond, call) => {
    if (key.startsWith(PROBE_PREFIX)) probeWrites += 1;
    return put(key, body, cond, call);
  };
  let listener: (() => void) | undefined;
  const litestream = new FakeLitestream(events);
  if (options.version !== undefined) litestream.version = options.version;
  if (options.versionExitCode !== undefined) litestream.versionExitCode = options.versionExitCode;
  litestream.versionHangs = options.versionHangs ?? false;
  litestream.replicateOutput = options.replicateOutput ?? "";
  litestream.pid = options.pid;
  const foldResults = [...(options.foldResults ?? [])];
  const directory = await mkdtemp(join(tmpdir(), "waitron-stream-"));
  const venueDbPath = join(directory, "venue.db");
  let wal = 0;
  let walFails = false;
  let walHeld: Promise<void> | undefined;
  let walWaiting = false;
  const logs: { level: string; event: string; fields?: Record<string, unknown> }[] = [];
  const sentPointers = new SentPointers(options.persistPointers);
  const onLiveCopy = vi
    .fn<NonNullable<SupervisorDeps["onLiveCopy"]>>()
    .mockResolvedValue(undefined);
  const onConfirmedUpload = vi.fn();
  const deps: SupervisorDeps = {
    onLiveCopy,
    onConfirmedUpload,
    recovery: options.recovery,
    toSpare: options.toSpare,
    litestreamBin: options.litestreamBin ?? "litestream",
    venueDbPath,
    configDir: join(directory, "stream"),
    bucket: options.bucket ?? BUCKET,
    cloud: options.cloud ?? false,
    streamKey: STREAM_KEY,
    streamId: options.streamId ?? VENUE,
    nodeId: NODE,
    term: options.term ?? 2,
    sign: async (message) =>
      options.cloud ? signBytes(message, writer.privateKey) : `signed:${message.length}`,
    foldBack: async () => {
      events.push("fold");
      const result = foldResults.shift() ?? true;
      if (result instanceof Error) throw result;
      // A fold-back a reader held leaves the side file as large as it was.
      if (result) wal = 0;
      return { reclaimed: result };
    },
    walBytes: async () => {
      if (walHeld !== undefined) {
        walWaiting = true;
        await walHeld;
      }
      if (walFails) throw new Error("the side file could not be measured");
      return wal;
    },
    walLimitBytes: LIMIT,
    now: clock.now,
    monotonic: clock.monotonic,
    log: (level, event, fields) => logs.push({ level, event, fields }),
    prepareShutdownSync: options.sync !== undefined,
    spawn: (bin, args, env) => {
      if (args[0] === "sync" && options.sync !== undefined) return options.sync(args, env);
      if (options.replicateThrows === true && args[0] === "replicate") {
        throw new Error("spawn refused its arguments");
      }
      return litestream.spawn(bin, args, env);
    },
    store: options.wrapStore?.(store) ?? store,
    sleep: clock.sleep,
    onCommit: (next) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    },
    sentPointers,
    ...(options.stopWaitMs === undefined ? {} : { stopWaitMs: options.stopWaitMs }),
    ...(options.readCommandLine === undefined ? {} : { readCommandLine: options.readCommandLine }),
  };
  const supervisor = new StreamSupervisor(deps);
  const successors: StreamSupervisor[] = [];
  cleanups.push(async () => {
    for (const next of successors) await next.stop();
    await supervisor.stop();
    await rm(directory, { recursive: true, force: true });
  });
  return {
    onLiveCopy,
    onConfirmedUpload,
    supervisor,
    /** The next supervisor on the same box and bucket, as a reload builds it. */
    sentPointers,
    successor: (changes: Partial<SupervisorDeps> = {}) => {
      const next = new StreamSupervisor({
        ...deps,
        ...(options.shareSentPointers === false ? { sentPointers: new SentPointers() } : {}),
        ...changes,
      });
      successors.push(next);
      return next;
    },
    store,
    litestream,
    clock,
    events,
    logs,
    directory,
    venueDbPath,
    setWal: (bytes: number) => {
      wal = bytes;
    },
    /** Holds every side-file measurement until the answer is released. */
    holdWal: () => {
      let release!: () => void;
      walHeld = new Promise((resolve) => (release = resolve));
      return {
        waiting: () => walWaiting,
        release: () => {
          walHeld = undefined;
          release();
        },
      };
    },
    failWal: (fails = true) => {
      walFails = fails;
    },
    /** The venue database committing now. */
    commit: () => listener?.(),
    listening: () => listener !== undefined,
    listed,
    probeWrites: () => probeWrites,
  };
}

async function streaming(options: HarnessOptions = {}) {
  const h = await harness(options);
  await h.supervisor.start();
  await h.clock.until(() => h.litestream.running() !== undefined);
  const generation = h.supervisor.status().generation!;
  h.store.upload(fullCopyOf(generation));
  await h.clock.until(() => h.supervisor.status().state === "streaming");
  return { ...h, generation };
}

describe("checking the spare's upload before shutdown", () => {
  it.each([
    [0, { txid: 9, replica_txid: 10 }, true],
    [0, { txid: 9, replica_txid: 8 }, false],
    [0, { db_path: "/another/venue.db", txid: 9, replica_txid: 9 }, false],
    [0, { txid: 0, replica_txid: 0 }, false],
    [0, { txid: 9 }, false],
    [0, "invalid response", false],
    [1, "request timed out", false],
  ])(
    "checks the committed and uploaded positions (exit %s, %j)",
    async (code, output, expected) => {
      const h = await streaming({
        sync(args, env) {
          h.clock.advance(1000);
          const result =
            typeof output === "string"
              ? output
              : JSON.stringify({
                  db_path: args.at(-1),
                  duration_ms: 12,
                  ...output,
                });
          const command = new FakeChild(args, env, result, []);
          command.exit(code);
          return command;
        },
      });
      h.clock.advance(5000);
      const before = h.clock.now().toISOString();
      await expect(h.supervisor.checkShutdownUpload(new AbortController().signal)).resolves.toBe(
        expected,
      );
      expect(h.onConfirmedUpload.mock.calls).toEqual(expected ? [[before]] : []);
    },
  );

  it("restarts the paired replica with a new socket even if its existing config is read only", async () => {
    const h = await streaming({ sync: (args, env) => new FakeChild(args, env, "", []) });
    const first = h.litestream.running()!;
    const config = first.args[2]!;
    const configBefore = await readFile(config, "utf8");
    mkdirSync(join(h.directory, "stream", first.env.LITESTREAM_SYNC_SOCKET!));
    chmodSync(config, 0o400);
    try {
      first.exit(1);
      await h.clock.until(
        () => h.litestream.replicas().length === 2 || h.supervisor.status().state === "off",
      );
      expect(h.supervisor.status()).toMatchObject({ state: "streaming", generation: h.generation });
      const next = h.litestream.running()!;
      expect(next.env.LITESTREAM_SYNC_SOCKET).toMatch(/^sync-[a-f0-9]+\.sock$/);
      expect(next.env.LITESTREAM_SYNC_SOCKET).not.toBe(first.env.LITESTREAM_SYNC_SOCKET);
      expect(await readFile(config, "utf8")).toBe(configBefore);
      expect(h.logs.some(({ event }) => event === "stream.sync_socket_cleanup_failed")).toBe(true);
    } finally {
      chmodSync(config, 0o600);
    }
  });

  it("stops the sync command when the administrator cancels", async () => {
    let command: FakeChild | undefined;
    const h = await streaming({
      sync(args, env) {
        command = new FakeChild(args, env, "", []);
        return command;
      },
    });
    const controller = new AbortController();
    const checked = h.supervisor.checkShutdownUpload(controller.signal);
    expect(command).toBeDefined();
    controller.abort();
    await expect(checked).resolves.toBe(false);
    await expect(command!.exited).resolves.toBeNull();
    expect(h.supervisor.status().state).toBe("streaming");
  });
});

/**
 * Sends each call `pick` chooses, until `answering` is set, through the real S3 store to a bucket
 * that takes the connection and never answers; the store gives such a call up after `idleMs`.
 */
async function silentFor(pick: (operation: BucketOperation, key: string) => boolean) {
  const silent = await silentBucket();
  cleanups.push(() => silent.close());
  const unanswered = createS3ObjectStore(silent.config, { idleMs: 100 });
  const state = { answering: false, sent: 0 };
  const via = (inner: ObjectStore, operation: BucketOperation, key: string) => {
    if (state.answering || !pick(operation, key)) return inner;
    state.sent += 1;
    return unanswered;
  };
  const wrap = (inner: ObjectStore): ObjectStore => ({
    get: (key) => via(inner, "get", key).get(key),
    put: (key, body, condition) => via(inner, "put", key).put(key, body, condition),
    list: (prefix) => via(inner, "list", prefix).list(prefix),
    delete: (key) => via(inner, "delete", key).delete(key),
    deleteMany: (keys) => via(inner, "delete", keys[0] ?? "").deleteMany(keys),
  });
  return { wrap, state, connections: () => silent.connections() };
}

const REQUEST_FAILED = { errorCode: "backup.stream_request_failed" };

const pointerFrom = (nodeId: string, term: number, generation: string): SignedPointer => ({
  body: { streamId: VENUE, term, nodeId, generation, writtenAt: new Date(START).toISOString() },
  signature: "another box",
});

describe("opening a generation", () => {
  it("claims the marker, starts Litestream, and moves the pointer only once the first full copy is in the bucket", async () => {
    const recovery = {
      signerPublicKey: "box-public-key",
      keyNumber: 2,
      masterKeyId: "0123456789abcdef",
    };
    const h = await harness({ recovery });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const generation = h.supervisor.status().generation!;
    expect(generation).toBe(generationName(2, NODE, new Date(START)));
    expect(h.supervisor.status().state).toBe("opening");

    // Litestream has uploaded something, but not a file that starts at the first transaction.
    h.store.upload(`${generationPrefix(generation)}0000/0000000000000002-0000000000000002.ltx`);
    await h.clock.next();
    await h.clock.asleep();
    expect(await readPointer(h.store, VENUE)).toBeNull();
    expect(h.supervisor.status().state).toBe("opening");

    h.store.upload(fullCopyOf(generation));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    const pointer = await readPointer(h.store, VENUE);
    expect(pointer?.pointer.body).toEqual({
      streamId: VENUE,
      term: 2,
      nodeId: NODE,
      generation,
      writtenAt: expect.any(String),
      recovery,
    });
    const order = h.events.filter(
      (event) =>
        event === `put ${markerOf(generation)}` ||
        event === "spawn replicate" ||
        event === `upload ${fullCopyOf(generation)}` ||
        (event.startsWith("put ") && event.endsWith("current.json")),
    );
    expect(order).toEqual([
      `put ${markerOf(generation)}`,
      "spawn replicate",
      `upload ${fullCopyOf(generation)}`,
      expect.stringMatching(/^put .*current\.json$/),
    ]);
  });

  it("refuses to open the owner's bucket when its pointer predates numbered keys", async () => {
    const h = await harness({
      recovery: {
        signerPublicKey: "box-public-key",
        keyNumber: 2,
        masterKeyId: "0123456789abcdef",
      },
    });
    const old = pointerFrom(NODE, 2, "gen-2-node-a-20260923T110000Z");
    await writePointer(h.store, VENUE, old, null);
    await h.supervisor.start();
    await h.clock.until(
      () => h.supervisor.status().state === "refused" || h.litestream.running() !== undefined,
    );
    expect(h.supervisor.status()).toMatchObject({ state: "refused", reason: "folder_in_use" });
    expect((await readPointer(h.store, VENUE))?.pointer).toEqual(old);
  });

  it("serves renewable storage access only to the running writer", async () => {
    let calls = 0;
    const h = await streaming({
      bucket: {
        ...BUCKET,
        credentials: async () => {
          if (++calls === 3) throw new Error("offline");
          return {
            accessKeyId: "temporary",
            secretAccessKey: "temporary-secret",
            sessionToken: String(calls),
            expiration: new Date(START),
          };
        },
      },
    });
    const { env } = h.litestream.running()!;
    const url = env.AWS_CONTAINER_CREDENTIALS_FULL_URI!;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    expect(env).not.toHaveProperty("WAITRON_STREAM_ACCESS_KEY_ID");
    expect(await readFile(join(h.directory, "stream", "litestream.yml"), "utf8")).not.toContain(
      "access-key",
    );
    expect((await fetch(url)).status).toBe(403);
    const read = () =>
      fetch(url, { headers: { Authorization: env.AWS_CONTAINER_AUTHORIZATION_TOKEN! } });
    for (const Token of ["1", "2"]) {
      expect(await (await read()).json()).toMatchObject({
        AccessKeyId: "temporary",
        SecretAccessKey: "temporary-secret",
        Token,
        Expiration: new Date(START).toISOString(),
      });
    }
    expect((await read()).status).toBe(503);
    const child = h.litestream.running()!;
    const signal = vi.spyOn(child, "kill").mockImplementation(() => {});
    const stopping = h.supervisor.stop();
    try {
      await vi.waitFor(() => expect(signal).toHaveBeenCalled());
      expect(await (await read()).json()).toMatchObject({ Token: "4" });
    } finally {
      child.exit(0);
      await stopping;
    }
    await expect(read()).rejects.toThrow();
  });

  it("gives Litestream the bucket key through its environment and nowhere else", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const child = h.litestream.running()!;
    expect(child.env).toEqual({
      WAITRON_STREAM_ACCESS_KEY_ID: "AKIAEXAMPLE",
      WAITRON_STREAM_SECRET_ACCESS_KEY: "secret-example",
      WAITRON_STREAM_ENCRYPTION_KEY: STREAM_KEY,
    });
    expect(child.args).toEqual([
      "replicate",
      "-config",
      join(h.directory, "stream", "litestream.yml"),
    ]);
    const config = await readFile(join(h.directory, "stream", "litestream.yml"), "utf8");
    expect(config).not.toContain("secret-example");
    expect(config).not.toContain(STREAM_KEY);
    expect(config).toContain("sse-customer-key: '${WAITRON_STREAM_ENCRYPTION_KEY}'");
    expect(config).toContain(`${h.supervisor.status().generation}?region=eu-south-2`);
  });

  // Every check on what goes into Litestream's configuration and environment is made once, before
  // anything is written to the bucket: a refusal there is the settings' fault, and retrying it
  // would open a new, empty generation on every attempt.
  it.each([
    ["secretAccessKey", { ...BUCKET, secretAccessKey: "secret'example" }],
    ["bucket", { ...BUCKET, bucket: "venue/copies" }],
    ["prefix", { ...BUCKET, prefix: "a//b" }],
  ])(
    "refuses settings it cannot hand Litestream safely (%s), once, before touching the bucket",
    async (field, bucket) => {
      const h = await harness({ bucket });
      await h.supervisor.start();
      await vi.waitFor(() => expect(h.supervisor.status().state).toBe("refused"));
      expect(h.supervisor.status().reason).toBe("config_unsafe");
      expect(h.logs).toContainEqual({
        level: "error",
        event: "stream.config_unsafe",
        fields: { errorCode: "backup.stream_config_unsafe", field },
      });
      await expect(h.clock.asleep(300)).rejects.toThrow("nothing is asleep yet");
      expect(h.events).toEqual([]);
      expect(JSON.stringify(h.logs)).not.toContain("secret'example");
    },
  );

  it("refuses a venue id no key can be formed from, before touching the bucket", async () => {
    const h = await harness({ streamId: "venue/1" });
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().state).toBe("refused"));
    expect(h.logs).toContainEqual({
      level: "error",
      event: "stream.config_unsafe",
      fields: { errorCode: "backup.stream_name_invalid", field: "streamId" },
    });
    expect(h.events).toEqual([]);
  });

  // Settings come from outside the type system (the vault), so a missing field is a refusal too,
  // not a supervisor that fails without saying why.
  it("refuses settings with a field missing, naming no field it cannot know", async () => {
    const h = await harness({ bucket: { ...BUCKET, prefix: undefined as unknown as string } });
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().state).toBe("refused"));
    expect(h.supervisor.status().reason).toBe("config_unsafe");
    expect(h.logs).toContainEqual({
      level: "error",
      event: "stream.config_unsafe",
      fields: { errorCode: "unknown", field: undefined },
    });
    expect(h.events).toEqual([]);
  });

  it("starts a new generation from a clean local state", async () => {
    const h = await harness();
    const meta = join(h.directory, ".venue.db-litestream", "ltx", "0");
    mkdirSync(meta, { recursive: true });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(existsSync(join(h.directory, ".venue.db-litestream"))).toBe(false);
  });

  // Review Focus 3: power was cut while Litestream ran. The next start finds Litestream's own
  // folder still describing the old generation, and last run's configuration still naming it. It
  // must open a new generation from a clean local state, under a configuration written afresh.
  it("starts cleanly after a power cut: a stale Litestream folder and configuration are replaced", async () => {
    const h = await harness();
    const stale = join(h.directory, ".venue.db-litestream", "ltx", "0");
    mkdirSync(stale, { recursive: true });
    writeFileSync(
      join(stale, "0000000000000007-0000000000000007.ltx"),
      "from before the power cut",
    );
    mkdirSync(join(h.directory, "stream"), { recursive: true });
    writeFileSync(
      join(h.directory, "stream", "litestream.yml"),
      'dbs:\n  - path: "/stale"\n    replica:\n      url: "s3://venue-copies/gen-1-node-a-20260922T000000Z"\n',
    );
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const generation = h.supervisor.status().generation!;
    expect(existsSync(join(h.directory, ".venue.db-litestream"))).toBe(false);
    const config = await readFile(join(h.directory, "stream", "litestream.yml"), "utf8");
    expect(config).toContain(generation);
    expect(config).not.toContain("gen-1-node-a-20260922T000000Z");
    h.store.upload(fullCopyOf(generation));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
  });

  it("never writes into a generation whose marker already exists; it takes the next second's name", async () => {
    const h = await harness();
    await claimGeneration(h.store, VENUE, generationName(2, NODE, new Date(START)));
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.supervisor.status().generation).toBe(
      generationName(2, NODE, new Date(Date.parse(START) + 1_000)),
    );
  });

  it("stops and refuses when another box moved the pointer after it was read", async () => {
    const h = await harness();
    await writePointer(
      h.store,
      VENUE,
      pointerFrom("node-b", 2, "gen-2-node-b-20260923T110000Z"),
      null,
    );
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const read = await readPointer(h.store, VENUE);
    await writePointer(
      h.store,
      VENUE,
      pointerFrom("node-b", 2, "gen-2-node-b-20260923T115959Z"),
      read!.etag,
    );
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "refused");
    expect(h.supervisor.status().reason).toBe("pointer_changed");
    expect(h.litestream.replicas().every((child) => child.killed)).toBe(true);
    expect((await readPointer(h.store, VENUE))?.pointer.body.nodeId).toBe("node-b");
  });

  it.each([412, 404])("recreates a deleted pointer after a %s replace refusal", async (status) => {
    const h = await harness();
    await writePointer(
      h.store,
      VENUE,
      pointerFrom("node-b", 2, "gen-2-node-b-20260923T110000Z"),
      null,
    );
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    await h.store.delete(pointerKey());
    if (status === 404)
      h.store.failNext({
        operation: "put",
        key: pointerKey(),
        error: new AppError("backup.stream_request_failed", {
          operation: "put",
          key: pointerKey(),
          status: 404,
          name: "NoSuchKey",
        }),
      });
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state !== "opening", 8);
    expect(h.supervisor.status().state).toBe("streaming");
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(
      h.supervisor.status().generation,
    );
    expect(h.litestream.replicas()).toHaveLength(1);
  });

  it.each([412, 404])(
    "retries a %s refusal when the original pointer is unchanged",
    async (status) => {
      const h = await harness();
      await writePointer(
        h.store,
        VENUE,
        pointerFrom("node-b", 2, "gen-2-node-b-20260923T110000Z"),
        null,
      );
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      h.store.failNext({
        operation: "put",
        key: pointerKey(),
        error:
          status === 412
            ? new AppError("backup.stream_precondition_failed", { key: pointerKey() })
            : new AppError("backup.stream_request_failed", {
                operation: "put",
                key: pointerKey(),
                status: 404,
                name: "NoSuchKey",
              }),
      });
      h.store.upload(fullCopyOf(h.supervisor.status().generation!));
      await h.clock.until(() => h.supervisor.status().state !== "opening");
      expect(h.supervisor.status().state).toBe("streaming");
      expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(
        h.supervisor.status().generation,
      );
      expect(h.clock.slept).toContain(OPEN_RETRY_MS);
    },
  );

  it.each([
    { status: 412, replacing: false },
    { status: 404, replacing: false },
    { status: 412, replacing: true },
    { status: 404, replacing: true },
  ])(
    "reports persistent absence after $status, replacing=$replacing",
    async ({ status, replacing }) => {
      const h = await harness();
      if (replacing)
        await writePointer(
          h.store,
          VENUE,
          pointerFrom("node-b", 2, "gen-2-node-b-20260923T110000Z"),
          null,
        );
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      const error =
        status === 412
          ? new AppError("backup.stream_precondition_failed", { key: pointerKey() })
          : new AppError("backup.stream_request_failed", {
              operation: "put",
              key: pointerKey(),
              status: 404,
              name: "NoSuchKey",
            });
      if (replacing) {
        await h.store.delete(pointerKey());
        h.store.failNext({ operation: "put", key: pointerKey(), error });
      }
      h.store.failNext({ operation: "put", key: pointerKey(), error });
      h.store.upload(fullCopyOf(h.supervisor.status().generation!));
      await h.clock.until(() => h.supervisor.status().state !== "opening", 8);
      expect(h.supervisor.status()).toMatchObject({ state: "refused", reason: "pointer_missing" });
      expect(h.store.has(pointerKey())).toBe(false);
      expect(h.litestream.replicas().every((child) => child.killed)).toBe(true);
    },
  );

  it("lets a competing create win after confirming the old pointer is gone", async () => {
    const h = await harness();
    await writePointer(
      h.store,
      VENUE,
      pointerFrom("node-b", 2, "gen-2-node-b-20260923T110000Z"),
      null,
    );
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    await h.store.delete(pointerKey());
    const competitor = pointerFrom("node-b", 2, "gen-2-node-b-20260923T115959Z");
    const put = h.store.put.bind(h.store);
    h.store.put = async (key, body, condition, call) => {
      if (key === pointerKey() && condition && "ifNoneMatch" in condition) {
        await put(
          key,
          new TextEncoder().encode(JSON.stringify(competitor)),
          { ifNoneMatch: "*" },
          call,
        );
      }
      return put(key, body, condition, call);
    };
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "refused");
    expect(h.supervisor.status().reason).toBe("pointer_changed");
    expect((await readPointer(h.store, VENUE))?.pointer).toEqual(competitor);
  });

  it("waits for a successful reread before retrying a refused create", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    let writes = 0;
    const put = h.store.put.bind(h.store);
    h.store.put = async (key, body, condition, call) => {
      if (key === pointerKey()) {
        writes += 1;
        throw new AppError("backup.stream_precondition_failed", { key });
      }
      return put(key, body, condition, call);
    };
    const get = h.store.get.bind(h.store);
    let readable = false;
    let reads = 0;
    h.store.get = async (key, call) => {
      if (key === pointerKey()) {
        reads += 1;
        if (reads > 1 && !readable) throw new Error("read connection lost");
      }
      return get(key, call);
    };
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => reads >= 3);
    expect(writes).toBe(1);
    readable = true;
    await h.clock.until(() => h.supervisor.status().state !== "opening");
    expect(h.supervisor.status()).toMatchObject({ state: "refused", reason: "pointer_missing" });
    expect(writes).toBe(1);
  });

  it("treats its own pointer write as done when only the answer was lost", async () => {
    const h = await harness();
    h.store.failNext({
      operation: "put",
      key: pointerKey(),
      error: new Error("connection reset after the write"),
      landed: true,
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const generation = h.supervisor.status().generation!;
    h.store.upload(fullCopyOf(generation));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(generation);
    expect(h.logs.some((line) => line.event === "stream.pointer_write_failed")).toBe(true);
  });

  it("refuses to replace a pointer at a higher term, and starts nothing", async () => {
    const h = await harness({ term: 2 });
    await writePointer(
      h.store,
      VENUE,
      pointerFrom("node-b", 3, "gen-3-node-b-20260923T110000Z"),
      null,
    );
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().state).toBe("refused"));
    expect(h.supervisor.status().reason).toBe("pointer_newer_term");
    expect(h.litestream.replicas()).toHaveLength(0);
    expect(h.events.some((event) => event.endsWith("opened.json"))).toBe(false);
  });

  it("refuses a folder holding another stream, without opening a generation", async () => {
    const h = await harness({ streamId: "another-stream" });
    await writePointer(
      h.store,
      VENUE,
      pointerFrom("node-b", 1, "gen-1-node-b-20260923T110000Z"),
      null,
    );
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().state).toBe("refused"));
    expect(h.supervisor.status().reason).toBe("folder_in_use");
    expect(h.litestream.replicas()).toHaveLength(0);
    expect(h.events.some((event) => event.endsWith("opened.json"))).toBe(false);
  });

  it("names a bucket that fails the safe-write check once, and waits instead of opening", async () => {
    const h = await harness();
    h.store.honoursConditions = false;
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().bucketProblem).not.toBeNull());
    const since = h.supervisor.status().bucketProblem!.since;
    expect(h.litestream.replicas()).toHaveLength(0);
    // Still failing on the next attempt: the same problem, not a new one.
    await h.clock.next();
    await h.clock.asleep();
    expect(h.supervisor.status().bucketProblem?.since).toBe(since);
    expect(h.logs.filter((line) => line.event === "stream.bucket_unusable")).toHaveLength(1);
    h.store.honoursConditions = true;
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.supervisor.status().bucketProblem).toBeNull();
  });

  it.each([false, true])(
    "keeps continuous refusal time only when requested (%s)",
    async (preserve) => {
      const h = await harness({ toSpare: preserve });
      h.store.honoursConditions = false;
      await h.supervisor.start();
      await vi.waitFor(() =>
        expect(h.supervisor.status().bucketProblem?.reason).toBe("create_only_ignored"),
      );
      const first = h.supervisor.status().bucketProblem!.since;
      h.store.denied = true;
      await h.clock.until(() => h.supervisor.status().bucketProblem?.reason === "access_denied");
      const second = h.supervisor.status().bucketProblem!.since;
      if (preserve) expect(second).toBe(first);
      else expect(second).not.toBe(first);
      h.store.denied = false;
      h.store.honoursConditions = true;
      await h.clock.until(() => h.litestream.running() !== undefined);
      expect(h.supervisor.status().bucketProblem).toBeNull();
    },
  );

  // Boot calls `start()`. A start that waited for the bucket would hold boot, and so every sale,
  // for as long as the bucket did not answer.
  it("returns from start while the bucket never answers, and stop still ends it", async () => {
    const h = await harness();
    h.store.hang = true;
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().state).toBe("opening"));
    await h.supervisor.stop();
    expect(h.supervisor.status().state).toBe("off");
  });

  // `stop()` leaves behind a run blocked on a bucket call that ignores its cancel. If that call
  // answers later, the run must not go on to start a Litestream nothing would ever stop.
  it("starts nothing when a claim answers after stop gave up waiting for it", async () => {
    const h = await harness();
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    let claiming = false;
    const put = h.store.put.bind(h.store);
    h.store.put = async (key, body, cond) => {
      if (key.endsWith("opened.json")) {
        claiming = true;
        await answered;
      }
      return put(key, body, cond);
    };
    await h.supervisor.start();
    await vi.waitFor(() => expect(claiming).toBe(true));
    await h.supervisor.stop();
    release();
    const marker = markerOf(generationName(2, NODE, new Date(START)));
    await vi.waitFor(() => expect(h.events).toContain(`put ${marker}`));
    await expect(
      vi.waitFor(() => expect(h.litestream.replicas()).not.toHaveLength(0), { timeout: 300 }),
    ).rejects.toThrow();
    expect(h.supervisor.status().state).toBe("off");
  });

  it("does not move the pointer when the full copy is seen only after stop", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const generation = h.supervisor.status().generation!;
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    let listing = false;
    const list = h.store.list.bind(h.store);
    h.store.list = async (prefix) => {
      listing = true;
      await answered;
      return list(prefix);
    };
    h.store.upload(fullCopyOf(generation));
    await h.clock.until(() => listing); // the opening poll
    await h.supervisor.stop();
    release();
    await expect(
      vi.waitFor(
        () => expect(h.events.some((event) => event.endsWith("current.json"))).toBe(true),
        {
          timeout: 300,
        },
      ),
    ).rejects.toThrow();
    expect(h.supervisor.status()).toMatchObject({ state: "off", reason: "stopped" });
  });

  // A reader holding the side file keeps a fold-back from reclaiming it. Until the file is back under
  // the limit, restarting Litestream would only grow it again: one paused episode, one claim.
  it("stays paused while opening until a fold-back reclaims the side file", async () => {
    const h = await harness({ foldResults: Array<boolean>(12).fill(false) });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    for (let tick = 0; tick < 10; tick += 1) await h.clock.next();
    await h.clock.asleep();
    expect(h.supervisor.status().state).toBe("paused");
    expect(h.events.filter((event) => event.endsWith("opened.json"))).toHaveLength(1);
    expect(h.litestream.replicas()).toHaveLength(1);
    expect(h.events.filter((event) => event === "fold").length).toBeGreaterThanOrEqual(10);
    expect(h.logs.filter((line) => line.event === "stream.paused")).toHaveLength(1);
    expect(h.logs.filter((line) => line.event === "stream.fold_back_busy")).toHaveLength(1);
    // The reader lets go: the next fold-back reclaims the file and a new generation opens.
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.events.filter((event) => event.endsWith("opened.json"))).toHaveLength(2);
  });

  it("does nothing more when stopped during start-up, and leaves the status stopped", async () => {
    let release!: (line: string | null) => void;
    const answered = new Promise<string | null>((resolve) => (release = resolve));
    let asked = false;
    const h = await harness({
      readCommandLine: async () => {
        asked = true;
        return answered;
      },
    });
    const configDir = join(h.directory, "stream");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "litestream.pid"), "424242\n");
    await h.supervisor.start();
    await vi.waitFor(() => expect(asked).toBe(true));
    await h.supervisor.stop();
    release(null);
    await expect(
      vi.waitFor(() => expect(h.litestream.children).not.toHaveLength(0), { timeout: 300 }),
    ).rejects.toThrow();
    expect(h.supervisor.status()).toMatchObject({ state: "off", reason: "stopped" });
  });

  it("stops the version check when stopped while `litestream version` hangs", async () => {
    const h = await harness({ versionHangs: true });
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.litestream.children).toHaveLength(1));
    await h.supervisor.stop();
    expect(h.litestream.children[0]!.killed).toBe(true);
    expect(h.supervisor.status()).toMatchObject({ state: "off", reason: "stopped" });
    expect(h.logs.some((line) => line.event === "stream.litestream_unavailable")).toBe(false);
  });

  it("waits, on stop, for a `litestream version` that is slow to exit once killed", async () => {
    const h = await harness({ versionHangs: true, stopWaitMs: 10 });
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.litestream.children).toHaveLength(1));
    const probe = h.litestream.children[0]!;
    probe.kill = () => {
      probe.killed = true;
    };
    let stopped = false;
    const stopping = h.supervisor.stop().then(() => {
      stopped = true;
    });
    await vi.waitFor(() => expect(probe.killed).toBe(true));
    // Thirty times stop()'s wait for a run blocked on the bucket.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(stopped).toBe(false);
    probe.exit(null);
    await stopping;
  });

  it("refuses to run a Litestream that is not the pinned version, and touches no bucket", async () => {
    const h = await harness({ version: "0.0.0" });
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().reason).toBe("litestream_unavailable"));
    expect(h.supervisor.status().state).toBe("off");
    expect(h.litestream.replicas()).toHaveLength(0);
    expect(h.events.filter((event) => event.startsWith("put "))).toEqual([]);
    expect(h.logs.find((line) => line.event === "stream.litestream_unavailable")?.fields).toEqual({
      exitCode: 0,
      reason: "version_mismatch",
    });
  });

  // A binary missing from PATH never starts: the real child handle settles with no exit code.
  it("refuses a Litestream that cannot be run at all", async () => {
    const h = await harness({ versionExitCode: null });
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.supervisor.status().reason).toBe("litestream_unavailable"));
    expect(h.logs.find((line) => line.event === "stream.litestream_unavailable")?.fields).toEqual({
      exitCode: null,
      reason: "not_runnable",
    });
    expect(h.litestream.replicas()).toHaveLength(0);
  });

  it("asks again when Litestream does not answer `version`, and opens once it does", async () => {
    const h = await harness({ versionHangs: true });
    await h.supervisor.start();
    await vi.waitFor(() => expect(h.litestream.children).toHaveLength(1));
    const first = h.litestream.children[0]!;
    first.kill = () => {
      first.killed = true;
    };
    try {
      await h.clock.next(); // the version timeout
      await vi.waitFor(() => expect(first.killed).toBe(true));
      expect(h.supervisor.status()).toMatchObject({ state: "opening", reason: null });
      await expect(h.clock.asleep(100)).rejects.toThrow("nothing is asleep yet");
      expect(h.litestream.children).toHaveLength(1);
    } finally {
      h.litestream.versionHangs = false;
      first.exit(null);
    }
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.clock.slept.slice(0, 2)).toEqual([10_000, OPEN_RETRY_MS]);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
  });

  it("switches off when the answer after a time-out is the wrong version", async () => {
    const h = await harness({ version: "0.0.0", versionHangs: true });
    await h.supervisor.start();
    await h.clock.next(); // the version timeout
    h.litestream.versionHangs = false;
    await h.clock.until(() => h.supervisor.status().state === "off");
    expect(h.supervisor.status().reason).toBe("litestream_unavailable");
    expect(h.logs.map(({ level, fields }) => [level, fields?.reason])).toEqual([
      ["warn", "timeout"],
      ["error", "version_mismatch"],
    ]);
  });

  it("starts nothing more when stopped while waiting to ask for the version again", async () => {
    const h = await harness({ versionHangs: true, stopWaitMs: 60_000 });
    await h.supervisor.start();
    await h.clock.next(); // the version timeout
    await h.clock.asleep();
    expect(h.supervisor.status().state).toBe("opening");
    await h.supervisor.stop();
    expect(h.supervisor.status()).toMatchObject({ state: "off", reason: "stopped" });
    expect(h.litestream.children).toHaveLength(1);
  });

  it("falls behind while `version` is never answered, even with no change made", async () => {
    const h = await harness({ versionHangs: true });
    await h.supervisor.start();
    await h.clock.until(() => h.supervisor.status().lagMs >= 15 * 60_000);
    expect(h.supervisor.status()).toMatchObject({ state: "opening", reason: null });
    expect(h.logs).toEqual([
      {
        level: "warn",
        event: "stream.litestream_unavailable",
        fields: { exitCode: "timeout", reason: "timeout" },
      },
    ]);
  });

  it.each<[string, (operation: BucketOperation, key: string) => boolean]>([
    ["the bucket check", (operation, key) => operation === "put" && key.startsWith(PROBE_PREFIX)],
    ["the pointer read", (operation, key) => operation === "get" && key === pointerKey()],
    ["the claim", (operation, key) => operation === "put" && key.endsWith("/opened.json")],
  ])(
    "gives %s up when the bucket takes the connection and never answers, and opens once it answers",
    async (_step, pick) => {
      const silent = await silentFor(pick);
      const h = await harness({ wrapStore: silent.wrap });
      await h.supervisor.start();
      await vi.waitFor(
        () =>
          expect(h.logs).toContainEqual({
            level: "warn",
            event: "stream.open_failed",
            fields: REQUEST_FAILED,
          }),
        { timeout: 3_000 },
      );
      expect(silent.connections()).toBe(3);
      expect(h.supervisor.status().state).toBe("opening");
      expect(h.litestream.running()).toBeUndefined();

      silent.state.answering = true;
      await h.clock.until(() => h.litestream.running() !== undefined);
      expect(h.clock.slept).toContain(OPEN_RETRY_MS);
      h.store.upload(fullCopyOf(h.supervisor.status().generation!));
      await h.clock.until(() => h.supervisor.status().state === "streaming");
    },
    10_000,
  );

  it("gives the pointer write up when the bucket takes the connection and never answers, and writes it again", async () => {
    const silent = await silentFor((operation, key) => operation === "put" && key === pointerKey());
    const h = await harness({ wrapStore: silent.wrap });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const generation = h.supervisor.status().generation!;
    h.store.upload(fullCopyOf(generation));
    await h.clock.until(() => silent.state.sent > 0);
    await vi.waitFor(
      () =>
        expect(h.logs).toContainEqual({
          level: "warn",
          event: "stream.pointer_write_failed",
          fields: REQUEST_FAILED,
        }),
      { timeout: 3_000 },
    );
    expect(h.supervisor.status()).toMatchObject({ state: "opening", generation });

    silent.state.answering = true;
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.supervisor.status().generation).toBe(generation);
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(generation);
  }, 10_000);

  it("retries opening after a bucket error, under a new generation", async () => {
    const h = await harness();
    h.store.failNext({
      operation: "put",
      key: markerOf(generationName(2, NODE, new Date(START))),
      error: new Error("connection reset after the write"),
      landed: true,
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.logs.some((line) => line.event === "stream.open_failed")).toBe(true);
    expect(h.supervisor.status().generation).not.toBe(generationName(2, NODE, new Date(START)));
  });

  it("pauses while still opening if the side file reaches the limit first, then opens a new generation", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const first = h.supervisor.status().generation!;
    h.store.down = true;
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    expect(h.litestream.running()).toBeUndefined();
    h.store.down = false;
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.supervisor.status().generation).not.toBe(first);
    expect(await readPointer(h.store, VENUE)).toBeNull();
  });

  it("logs a listing that fails while waiting for the full copy, and keeps waiting", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.down = true;
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.list_failed"));
    expect(h.logs.find((line) => line.event === "stream.list_failed")?.fields).toEqual({
      errorCode: "backup.stream_request_failed",
    });
    h.store.down = false;
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
  });

  it("pauses at the limit while waiting on a bucket that never answers whether the full copy landed", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.hang = true;
    h.setWal(LIMIT);
    await h.clock.until(() => h.events.includes("fold"));
    expect(h.litestream.replicas()[0]!.killed).toBe(true);
    expect(h.events.indexOf("kill replicate")).toBeLessThan(h.events.indexOf("fold"));
    expect(h.supervisor.status()).toMatchObject({ state: "paused", reason: "side_file_limit" });
  });

  it.each([
    ["keeps failing", () => Promise.reject(new Error("offline"))],
    ["never answers", () => new Promise<never>(() => {})],
  ])(
    "pauses at the limit while the pointer write %s, then resumes the same generation",
    async (_, pointerWrite) => {
      const h = await harness();
      const put = h.store.put.bind(h.store);
      let pointerWrites = 0;
      h.store.put = async (key, body, cond) => {
        if (!key.endsWith("current.json")) return put(key, body, cond);
        pointerWrites += 1;
        return pointerWrite();
      };
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      const generation = h.supervisor.status().generation!;
      h.store.upload(fullCopyOf(generation));
      await h.clock.until(() => pointerWrites > 0);
      h.setWal(LIMIT);
      await h.clock.until(() => h.events.includes("fold"));
      expect(h.events.indexOf("kill replicate")).toBeLessThan(h.events.indexOf("fold"));
      await h.clock.until(() => h.litestream.running() !== undefined);
      expect(h.supervisor.status()).toMatchObject({ state: "opening", generation });
      expect(h.litestream.running()!.args).toEqual(h.litestream.replicas()[0]!.args);
      expect(h.events.filter((event) => event.endsWith("opened.json"))).toHaveLength(1);
    },
  );

  it("stops writing the pointer once the side file cannot be measured while it is being written", async () => {
    const h = await harness();
    const put = h.store.put.bind(h.store);
    let pointerWrites = 0;
    h.store.put = async (key, body, cond) => {
      if (!key.endsWith("current.json")) return put(key, body, cond);
      pointerWrites += 1;
      throw new Error("offline");
    };
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => pointerWrites > 0);
    h.failWal();
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.open_failed"));
    const writes = pointerWrites;
    for (let wake = 0; wake < 10; wake += 1) await h.clock.next();
    expect(pointerWrites).toBe(writes);
  });

  it("waits for a pointer write it already sent before opening again, so that write never reads as another box's", async () => {
    const h = await harness();
    const put = h.store.put.bind(h.store);
    const get = h.store.get.bind(h.store);
    let release: (() => void) | undefined;
    // This fake ignores the call's signal on purpose.
    h.store.put = async (key, body, cond) => {
      if (key === pointerKey() && release === undefined) {
        await new Promise<void>((resolve) => (release = resolve));
      }
      return put(key, body, cond);
    };
    // The held write lands just after the pointer is next read: the order that makes it a change.
    h.store.get = async (key) => {
      const answer = await get(key);
      if (key === pointerKey()) release?.();
      return answer;
    };
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => release !== undefined);
    h.failWal();
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.open_failed"));
    h.failWal(false);
    // Asleep in its retry wait only if it gave the attempt up without waiting for the write.
    const retrying = await h.clock.asleep(300).then(
      () => true,
      () => false,
    );
    if (!retrying) release!();
    await h.clock.until(() => h.litestream.replicas().length === 2);
    const second = h.supervisor.status().generation!;
    h.store.upload(fullCopyOf(second));
    await h.clock.until(() => ["streaming", "refused"].includes(h.supervisor.status().state));
    expect(h.supervisor.status()).toMatchObject({
      state: "streaming",
      reason: null,
      generation: second,
    });
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(second);
  });

  it("still stops promptly while waiting for a pointer write already sent, and sends nothing new after", async () => {
    const h = await harness({ stopWaitMs: 10 });
    const put = h.store.put.bind(h.store);
    let release: (() => void) | undefined;
    h.store.put = async (key, body, cond) => {
      if (key === pointerKey() && release === undefined) {
        await new Promise<void>((resolve) => (release = resolve));
      }
      return put(key, body, cond);
    };
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => release !== undefined);
    h.failWal();
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.open_failed"));
    const before = h.events.length;
    await h.supervisor.stop();
    expect(h.supervisor.status()).toMatchObject({ state: "off", reason: "stopped" });
    release!();
    await vi.waitFor(() => expect(h.events.length).toBeGreaterThan(before));
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.events.slice(before)).toEqual([`put ${pointerKey()}`]);
  });

  /**
   * The first supervisor's pointer write is held in flight, the supervisor is stopped with it still
   * unanswered, and the write lands just after the successor has read the pointer: the order that
   * makes the successor's own conditional write be refused.
   */
  async function reloadWithLateWrite(options: HarnessOptions = {}) {
    const h = await harness(options);
    const put = h.store.put.bind(h.store);
    const get = h.store.get.bind(h.store);
    let release: (() => void) | undefined;
    let armed = false;
    h.store.put = async (key, body, cond) => {
      if (key === pointerKey() && release === undefined) {
        await new Promise<void>((resolve) => (release = resolve));
      }
      return put(key, body, cond);
    };
    h.store.get = async (key) => {
      const answer = await get(key);
      if (key === pointerKey() && armed) release?.();
      return answer;
    };
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => release !== undefined);
    await h.supervisor.stop();
    armed = true;
    const next = h.successor();
    await next.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    await vi.waitFor(() => expect(h.store.has(pointerKey())).toBe(true));
    return { ...h, next };
  }

  it("persists pointer history before sending its first pointer put", async () => {
    let release!: () => void;
    let saved: string[] | undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const h = await harness({
      persistPointers: async (entries) => {
        saved = entries;
        await gate;
      },
    });
    try {
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      h.store.upload(fullCopyOf(h.supervisor.status().generation!));
      await h.clock.until(() => saved !== undefined || h.supervisor.status().state === "streaming");
      expect(saved).toHaveLength(1);
      expect(h.events).not.toContain(`put ${pointerKey()}`);
    } finally {
      release();
    }
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.events).toContain(`put ${pointerKey()}`);
  });

  it("logs a failed history save and still sends the pointer", async () => {
    const h = await harness({
      persistPointers: async () => {
        throw new Error("disk full");
      },
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.logs.map((entry) => entry.event)).toContain("stream.pointer_history_save_failed");
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(
      h.supervisor.status().generation,
    );
  });

  it("takes a pointer its predecessor sent before a reload, landing late, as this box's own, and streams on", async () => {
    const h = await reloadWithLateWrite();
    const first = (await readPointer(h.store, VENUE))!.pointer.body.generation;
    const second = h.next.status().generation!;
    expect(first).not.toBe(second);
    h.store.upload(fullCopyOf(second));
    await h.clock.until(() => ["streaming", "refused"].includes(h.next.status().state));
    expect(h.next.status()).toMatchObject({ state: "streaming", reason: null, generation: second });
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(second);
  });

  it("takes a predecessor's late pointer as another box's when each keeps its own record of what was sent", async () => {
    const h = await reloadWithLateWrite({ shareSentPointers: false });
    h.store.upload(fullCopyOf(h.next.status().generation!));
    await h.clock.until(() => ["streaming", "refused"].includes(h.next.status().state));
    expect(h.next.status()).toMatchObject({ state: "refused", reason: "pointer_changed" });
  });

  it("retries in place, on the same generation, when the read after a refusal fails", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    const generation = h.supervisor.status().generation!;
    // A predecessor's pointer, landing after this supervisor read the pointer as absent.
    const late = pointerFrom(NODE, 2, "gen-2-node-a-20260923T110000Z");
    h.sentPointers.add(late);
    await writePointer(h.store, VENUE, late, null);
    const get = h.store.get.bind(h.store);
    let reads = 0;
    h.store.get = async (key) => {
      if (key === pointerKey() && ++reads === 1) {
        throw new AppError("backup.stream_request_failed", {
          operation: "get",
          key,
          status: null,
          name: "ECONNRESET",
        });
      }
      return get(key);
    };
    h.store.upload(fullCopyOf(generation));
    await h.clock.until(
      () =>
        ["streaming", "refused"].includes(h.supervisor.status().state) ||
        h.litestream.replicas().length > 1,
    );
    expect(h.litestream.replicas()).toHaveLength(1);
    expect(h.supervisor.status()).toMatchObject({ state: "streaming", generation });
    expect(h.logs.map((line) => line.event)).toContain("stream.pointer_write_failed");
    expect(h.logs.map((line) => line.event)).not.toContain("stream.open_failed");
  });

  // A bucket whose reads lag its conditional-write check keeps refusing the write while showing a
  // pointer this box sent.
  it("waits between retries once a retry against its own pointer is refused again", async () => {
    const h = await harness();
    const own = pointerFrom(NODE, 2, "gen-2-node-a-20260923T110000Z");
    h.sentPointers.add(own);
    await writePointer(h.store, VENUE, own, null);
    const put = h.store.put.bind(h.store);
    const get = h.store.get.bind(h.store);
    let writes = 0;
    h.store.put = async (key, body, cond) => {
      if (key !== pointerKey()) return put(key, body, cond);
      writes += 1;
      throw new AppError("backup.stream_precondition_failed", { key });
    };
    h.store.get = async (key) => {
      // Through the event loop, so a retry that never waits still lets this test run.
      await new Promise((resolve) => setImmediate(resolve));
      return get(key);
    };
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => writes >= 2);
    for (let turn = 0; turn < 20; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(writes).toBe(2);
    const slept = h.clock.slept.length;
    await h.clock.until(() => writes === 3);
    expect(h.clock.slept.slice(slept)).toContain(OPEN_RETRY_MS);
    expect(h.supervisor.status().state).toBe("opening");
    expect(h.litestream.replicas()).toHaveLength(1);
  });

  // Two reloads, each leaving a pointer write unanswered; the OLDER one lands after the third
  // supervisor reads the pointer. A record that kept fewer than three pointers would have
  // forgotten it.
  it("takes the oldest of two predecessors' late pointers as its own, after two reloads", async () => {
    const h = await harness();
    await writePointer(
      h.store,
      VENUE,
      pointerFrom("node-b", 2, "gen-2-node-b-20260923T110000Z"),
      null,
    );
    const put = h.store.put.bind(h.store);
    const get = h.store.get.bind(h.store);
    const held: (() => void)[] = [];
    let holding = true;
    h.store.put = async (key, body, cond) => {
      if (key === pointerKey() && holding) {
        await new Promise<void>((resolve) => held.push(resolve));
      }
      return put(key, body, cond);
    };
    let armed = false;
    h.store.get = async (key) => {
      const answer = await get(key);
      if (key === pointerKey() && armed) for (const release of held) release();
      return answer;
    };
    const opened = async (supervisor: StreamSupervisor, writesHeld: number) => {
      await supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      const generation = supervisor.status().generation!;
      h.store.upload(fullCopyOf(generation));
      await h.clock.until(() => held.length === writesHeld);
      await supervisor.stop();
      return generation;
    };
    const first = await opened(h.supervisor, 1);
    await opened(h.successor(), 2);
    holding = false;
    armed = true;
    const third = h.successor();
    await third.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    await vi.waitFor(async () =>
      expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(first),
    );
    const generation = third.status().generation!;
    h.store.upload(fullCopyOf(generation));
    await h.clock.until(() => ["streaming", "refused"].includes(third.status().state));
    expect(third.status()).toMatchObject({ state: "streaming", generation });
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(generation);
  });

  // The pointers a rebuilt twin or a later term would write: the same node id is not this box.
  it.each([
    { who: "another node at the same term", nodeId: "node-b", term: 2 },
    {
      who: "this node's id at the same term, from bytes this box never sent",
      nodeId: NODE,
      term: 2,
    },
    { who: "this node's id at a higher term", nodeId: NODE, term: 3 },
  ])(
    "still refuses, after a reload, a pointer from $who written over the late one",
    async ({ nodeId, term }) => {
      const h = await reloadWithLateWrite();
      const late = await readPointer(h.store, VENUE);
      const foreign = pointerFrom(nodeId, term, `gen-${term}-${nodeId}-20260923T115959Z`);
      await writePointer(h.store, VENUE, foreign, late!.etag);
      h.store.upload(fullCopyOf(h.next.status().generation!));
      await h.clock.until(() => ["streaming", "refused"].includes(h.next.status().state));
      expect(h.next.status()).toMatchObject({ state: "refused", reason: "pointer_changed" });
      expect((await readPointer(h.store, VENUE))?.pointer).toEqual(foreign);
    },
  );

  it("does nothing more when started twice, and nothing at all when stopped before it started", async () => {
    const h = await harness();
    await h.supervisor.stop();
    expect(h.supervisor.status().state).toBe("off");
    expect(h.events).toEqual([]);
    await h.supervisor.start();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.events.filter((event) => event === "spawn version")).toHaveLength(1);
    expect(h.litestream.replicas()).toHaveLength(1);
  });
});

describe("while streaming", () => {
  it("restarts Litestream when it exits, backing off, and starts the backoff again after a healthy run", async () => {
    const h = await streaming();
    h.litestream.running()!.exit(1);
    await h.clock.until(() => h.litestream.replicas().length === 2);
    expect(h.clock.slept.at(-1)).toBe(1_000);
    h.litestream.running()!.exit(1);
    await h.clock.until(() => h.litestream.replicas().length === 3);
    expect(h.clock.slept.at(-1)).toBe(2_000);
    h.clock.advance(61_000);
    h.litestream.running()!.exit(1);
    await h.clock.until(() => h.litestream.replicas().length === 4);
    expect(h.clock.slept.at(-1)).toBe(1_000);
    expect(h.logs.filter((line) => line.event === "stream.litestream_exited")).toHaveLength(3);
  });

  // Review Focus 4: the bucket's key is revoked (or the bucket deleted) while the venue trades, and
  // Litestream exits at once every time it is started. It is restarted at a widening interval that
  // settles at one minute — never in a tight loop — and nothing else waits on it.
  it("restarts a Litestream that keeps exiting at once no faster than the backoff, settling at a minute", async () => {
    const h = await streaming();
    h.store.denied = true;
    for (let restart = 0; restart < 9; restart += 1) {
      const before = h.litestream.replicas().length;
      h.litestream.running()!.exit(1);
      await h.clock.until(() => h.litestream.replicas().length === before + 1);
    }
    const waits = h.logs
      .filter((line) => line.event === "stream.litestream_exited")
      .map((line) => line.fields?.restartInMs);
    expect(waits).toEqual([...RESTART_BACKOFF_MS, 60_000, 60_000]);
    expect(h.events).not.toContain("fold");
    expect(h.supervisor.status().state).toBe("streaming");
  });

  it("stops a Litestream that is waiting out its backoff", async () => {
    const h = await streaming();
    const child = h.litestream.running()!;
    child.exit(1);
    await vi.waitFor(() =>
      expect(h.logs.some((line) => line.event === "stream.litestream_exited")).toBe(true),
    );
    await h.supervisor.stop();
    expect(h.litestream.replicas()).toHaveLength(1);
    expect(h.supervisor.status().state).toBe("off");
  });

  it("pauses at the side-file limit: stops Litestream, then folds the file back, then waits for the bucket", async () => {
    const h = await streaming();
    h.store.down = true;
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    expect(h.supervisor.status().reason).toBe("side_file_limit");
    expect(h.litestream.running()).toBeUndefined();
    expect(h.events.indexOf("kill replicate")).toBeLessThan(h.events.indexOf("fold"));

    // Still unreachable: it stays paused and starts nothing.
    await h.clock.next();
    await h.clock.asleep();
    expect(h.supervisor.status().state).toBe("paused");
    expect(h.litestream.running()).toBeUndefined();

    h.store.down = false;
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.supervisor.status().generation).toBe(h.generation);
    expect(h.litestream.running()).toBeDefined();
    expect(h.logs.some((line) => line.event === "stream.resumed")).toBe(true);
  });

  it("asks the bucket again when a question during the pause goes unanswered, logs it, and resumes once one is answered", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let questions = 0;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        questions += 1;
        if (questions === 1) await new Promise<never>(() => {});
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => questions === 1);
    expect(h.supervisor.status().state).toBe("paused");

    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(questions).toBe(2);
    expect(h.clock.slept).toContain(READ_DEADLINE_MS);
    expect(h.logs.filter((line) => line.event === "stream.pause_check_failed")).toEqual([
      { level: "warn", event: "stream.pause_check_failed", fields: { errorCode: "timeout" } },
    ]);
    expect(h.supervisor.status().generation).toBe(h.generation);
    expect(h.litestream.running()).toBeDefined();
  });

  it("logs nothing about a question during the pause that is still waiting when stopped", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let asked = false;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        asked = true;
        await new Promise<never>(() => {});
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => asked);
    await h.clock.asleep();
    await h.supervisor.stop();
    expect(h.logs.some((line) => line.event === "stream.pause_check_failed")).toBe(false);
  });

  it("stays paused when a question during the pause throws before it is sent, and resumes once one is answered", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let questions = 0;
    h.store.list = (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        questions += 1;
        if (questions === 1) throw new Error("thrown before any request");
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => questions === 1);
    expect(h.supervisor.status().state).toBe("paused");

    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(questions).toBe(2);
    expect(h.supervisor.status().generation).toBe(h.generation);
    expect(h.litestream.running()).toBeDefined();
    expect(h.logs.filter((line) => line.event === "stream.pause_check_failed")).toEqual([
      { level: "warn", event: "stream.pause_check_failed", fields: { errorCode: "unknown" } },
    ]);
  });

  it("logs a question during the pause the bucket refuses once per pause, with its code", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let refused = 0;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused" && h.store.denied) {
        refused += 1;
      }
      return list(prefix);
    };
    const failures = () => h.logs.filter((line) => line.event === "stream.pause_check_failed");
    const refusal = {
      level: "warn",
      event: "stream.pause_check_failed",
      fields: { errorCode: "backup.stream_request_failed", status: 403, errorName: "AccessDenied" },
    };

    h.store.denied = true;
    h.setWal(LIMIT);
    await h.clock.until(() => refused === 3);
    expect(h.supervisor.status().state).toBe("paused");
    expect(failures()).toEqual([refusal]);

    h.store.denied = false;
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(failures()).toEqual([refusal]);

    // A later pause is a new one, and says so again.
    h.store.denied = true;
    h.setWal(LIMIT);
    await h.clock.until(() => refused === 4);
    expect(h.supervisor.status().state).toBe("paused");
    expect(failures()).toEqual([refusal, refusal]);
  });

  it("logs nothing more for a question during the pause that is refused after its deadline", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let refuseLate!: () => void;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused" && !refuseLate) {
        await new Promise<never>((_, reject) => {
          refuseLate = () => reject(new Error("refused late"));
        });
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.pause_check_failed"));
    refuseLate();
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.logs.filter((line) => line.event === "stream.pause_check_failed")).toEqual([
      { level: "warn", event: "stream.pause_check_failed", fields: { errorCode: "timeout" } },
    ]);
  });

  it("logs nothing for a question during the pause that is refused after the run was stopped", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let refuseLate: (() => void) | undefined;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        await new Promise<never>((_, reject) => {
          refuseLate = () => reject(new Error("refused after the stop"));
        });
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => refuseLate !== undefined);
    await h.clock.asleep();
    await h.supervisor.stop();
    refuseLate!();
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.logs.some((line) => line.event === "stream.pause_check_failed")).toBe(false);
  });

  it("logs nothing for a question during the pause that is refused while the run is stopping", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let refuseLate: (() => void) | undefined;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        await new Promise<never>((_, reject) => {
          refuseLate = () => reject(new Error("refused during the stop"));
        });
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => refuseLate !== undefined);
    await h.clock.asleep();
    const stopping = h.supervisor.stop();
    refuseLate!();
    await stopping;
    expect(h.logs.filter((line) => line.event === "stream.pause_check_failed")).toEqual([]);
  });

  // A restore reads the pointer's generation, so a pause must leave that generation whole and still
  // the one being written: Litestream restarted after an outside fold-back uploads a full copy into
  // the same generation, from its own local state. The restore itself needs the real binary; this
  // pins the supervisor's side of it.
  it("keeps the paused generation restorable: the same pointer, marker, configuration and local state", async () => {
    const h = await streaming();
    const meta = join(h.directory, ".venue.db-litestream");
    mkdirSync(meta, { recursive: true });
    const configPath = join(h.directory, "stream", "litestream.yml");
    const before = h.litestream.running()!;
    h.store.down = true;
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    h.store.down = false;
    await h.clock.until(() => h.supervisor.status().state === "streaming");

    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(h.generation);
    expect(h.events.filter((event) => event.endsWith("opened.json"))).toEqual([
      `put ${markerOf(h.generation)}`,
    ]);
    expect(await readFile(configPath, "utf8")).toContain(`${h.generation}?`);
    const after = h.litestream.running()!;
    expect(after).not.toBe(before);
    expect(after.args).toEqual(before.args);
    expect(after.args).toEqual(["replicate", "-config", configPath]);
    expect(existsSync(meta)).toBe(true);
  });

  it("folds the side file back again on the next tick when a reader held it the first time", async () => {
    const h = await streaming({ foldResults: [false, true] });
    h.store.down = true;
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    await h.clock.next();
    await h.clock.asleep();
    expect(h.events.filter((event) => event === "fold")).toHaveLength(2);
    expect(h.logs.some((line) => line.event === "stream.fold_back_busy")).toBe(true);
  });

  it("logs a fold-back that fails and tries it again on the next tick", async () => {
    const h = await streaming({ foldResults: [new Error("disk I/O error"), true] });
    h.store.down = true;
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    await h.clock.next();
    await h.clock.asleep();
    expect(h.events.filter((event) => event === "fold")).toHaveLength(2);
    expect(h.logs).toContainEqual({
      level: "error",
      event: "stream.fold_back_failed",
      fields: { errorCode: "unknown" },
    });
  });

  // The limit is checked on the tick; with no measurement it cannot be kept, so the supervisor
  // stops rather than stream on unwatched.
  it("stops Litestream and reads off when the side file cannot be measured", async () => {
    const h = await streaming();
    h.failWal();
    await h.clock.until(() => h.supervisor.status().state === "off");
    expect(h.supervisor.status().reason).toBe("supervisor_failed");
    expect(h.litestream.running()).toBeUndefined();
    expect(h.logs).toContainEqual({
      level: "error",
      event: "stream.supervisor_failed",
      fields: { errorCode: "unknown" },
    });
  });

  it("stays paused, with Litestream stopped, while fold-backs keep failing to reclaim the side file", async () => {
    const h = await streaming({ foldResults: Array<boolean>(12).fill(false) });
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    for (let tick = 0; tick < 10; tick += 1) await h.clock.next();
    await h.clock.asleep();
    expect(h.supervisor.status().state).toBe("paused");
    expect(h.litestream.replicas()).toHaveLength(1);
    expect(h.litestream.running()).toBeUndefined();
    expect(h.logs.filter((line) => line.event === "stream.paused")).toHaveLength(1);
    expect(h.logs.filter((line) => line.event === "stream.fold_back_busy")).toHaveLength(1);
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.supervisor.status().generation).toBe(h.generation);
    expect(h.litestream.replicas()).toHaveLength(2);
  });

  it("stays paused while every fold-back throws, and says so once", async () => {
    const failure = new Error("disk I/O error");
    const h = await streaming({ foldResults: Array<Error>(12).fill(failure) });
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
    for (let tick = 0; tick < 10; tick += 1) await h.clock.next();
    await h.clock.asleep();
    expect(h.supervisor.status().state).toBe("paused");
    expect(h.litestream.replicas()).toHaveLength(1);
    expect(h.logs.filter((line) => line.event === "stream.fold_back_failed")).toHaveLength(1);
  });

  it("does not pause, fold or change the status when the side file is measured only after stop", async () => {
    const h = await streaming();
    const held = h.holdWal();
    h.setWal(LIMIT);
    await h.clock.next(); // the streaming tick
    await vi.waitFor(() => expect(held.waiting()).toBe(true));
    await h.supervisor.stop();
    held.release();
    await expect(
      vi.waitFor(() => expect(h.events).toContain("fold"), { timeout: 300 }),
    ).rejects.toThrow();
    expect(h.logs.some((line) => line.event === "stream.paused")).toBe(false);
    expect(h.supervisor.status()).toMatchObject({ state: "off", reason: "stopped" });
  });

  // An unhandled rejection ends the server process, and a keeper loop that died would leave
  // Litestream running with nothing restarting it.
  it("keeps supervising when the PID record cannot be written, and stops cleanly", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const h = await harness({ pid: 424_242 });
      // A directory where the record belongs: the write fails, and so does removing it.
      mkdirSync(join(h.directory, "stream", "litestream.pid"), { recursive: true });
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      await vi.waitFor(() =>
        expect(h.logs.some((line) => line.event === "stream.pid_record_failed")).toBe(true),
      );
      h.litestream.running()!.exit(1);
      await h.clock.until(() => h.litestream.replicas().length === 2);
      await h.supervisor.stop();
      expect(h.supervisor.status().state).toBe("off");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("stops and reads off when Litestream cannot be started at all, rather than failing unseen", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const h = await harness({ replicateThrows: true });
      await h.supervisor.start();
      await vi.waitFor(() => expect(h.supervisor.status().reason).toBe("supervisor_failed"));
      expect(h.supervisor.status().reason).toBe("supervisor_failed");
      expect(h.logs).toContainEqual({
        level: "error",
        event: "stream.supervisor_failed",
        fields: { errorCode: "unknown" },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("waits, on stop, for a Litestream a pause is still stopping", async () => {
    const h = await streaming({ stopWaitMs: 10 });
    const child = h.litestream.running()!;
    child.kill = () => {
      child.killed = true;
    };
    h.setWal(LIMIT);
    await h.clock.next(); // the streaming tick
    await vi.waitFor(() => expect(child.killed).toBe(true));
    let stopped = false;
    const stopping = h.supervisor.stop().then(() => {
      stopped = true;
    });
    // Thirty times stop()'s wait for a run blocked on the bucket.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(stopped).toBe(false);
    child.exit(null);
    await stopping;
  });

  it("stop kills Litestream and reads off", async () => {
    const h = await streaming();
    const child = h.litestream.running()!;
    await h.supervisor.stop();
    expect(child.killed).toBe(true);
    expect(h.supervisor.status().state).toBe("off");
    expect(h.logs.some((line) => line.event === "stream.supervisor_failed")).toBe(false);
  });
});

const DAY = 24 * 60 * 60_000;

// #590: Litestream tidies only the generation it writes, so the
// supervisor prunes the others, from its streaming tick, at most once a day.
describe("generation housekeeping", () => {
  /** A generation of this venue whose one object was last written at `at`, on the bucket's clock. */
  const oldGeneration = (h: { store: SwitchableStore }, name: string, at: number) =>
    h.store.upload(fullCopyOf(name), new Date(at));

  it("prunes an old generation from the streaming tick, at most once a day, and never the live one", async () => {
    const h = await streaming();
    const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
    oldGeneration(h, old, Date.parse(START) - 8 * DAY);
    // Eight days on, the live generation's own objects are as old as the window too.
    h.clock.advance(8 * DAY);
    await h.clock.next(); // the streaming tick
    await vi.waitFor(() => expect(h.store.has(fullCopyOf(old))).toBe(false));
    expect(h.store.has(fullCopyOf(h.generation))).toBe(true);
    expect(h.store.has(markerOf(h.generation))).toBe(true);
    expect(h.logs).toContainEqual({
      level: "info",
      event: "stream.generations_pruned",
      fields: { count: 1 },
    });

    // Once a day: a second old generation waits for the next day's tick.
    const older = generationName(1, "node-older", new Date(Date.parse(START) - 10 * DAY));
    oldGeneration(h, older, Date.parse(START) - 10 * DAY);
    await h.clock.next();
    await h.clock.asleep();
    expect(h.store.has(fullCopyOf(older))).toBe(true);
    h.clock.advance(PRUNE_EVERY_MS);
    await h.clock.next();
    await vi.waitFor(() => expect(h.store.has(fullCopyOf(older))).toBe(false));
    expect(h.store.has(fullCopyOf(h.generation))).toBe(true);
  });

  it.each([
    ["400 days fast", 400 * DAY],
    ["400 days slow", -400 * DAY],
  ])(
    "ages old generations by the bucket's clock, so a box clock %s deletes only what the bucket dates over a week old",
    async (_label, stepMs) => {
      const h = await streaming();
      // The bucket's time at the first prune, which the tick after the day's advance runs.
      const sweepAt = h.clock.trueNow().getTime() + PRUNE_EVERY_MS;
      const halfHour = 30 * 60_000;
      const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
      oldGeneration(h, old, sweepAt - 7 * DAY - halfHour);
      const recent = generationName(1, "node-recent", new Date(Date.parse(START) - 7 * DAY));
      oldGeneration(h, recent, sweepAt - 7 * DAY + halfHour);
      h.clock.step(stepMs);
      h.clock.advance(PRUNE_EVERY_MS);
      await h.clock.next(); // the streaming tick
      expect(h.clock.trueNow().getTime()).toBe(sweepAt);
      await vi.waitFor(() => expect(h.store.has(fullCopyOf(old))).toBe(false));
      expect(h.store.has(fullCopyOf(recent))).toBe(true);
      expect(h.store.has(fullCopyOf(h.generation))).toBe(true);
    },
  );

  it("does not raise a retention warning when stop cancels a clock-marker read", async () => {
    const h = await harness();
    const list = h.store.list.bind(h.store);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let markerReads = 0;
    let held = false;
    h.store.list = async (prefix, call) => {
      if (!prefix.endsWith("opened.json")) return list(prefix, call);
      if (++markerReads === 1) return [];
      held = true;
      await gate;
      throw new Error("cancelled listing");
    };
    try {
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      h.store.upload(fullCopyOf(h.supervisor.status().generation!));
      await h.clock.until(() => h.supervisor.status().state === "streaming");
      await h.clock.next();
      await vi.waitFor(() => expect(held).toBe(true));
      await h.supervisor.stop();
      release();
      await new Promise((resolve) => setImmediate(resolve));
      expect(h.supervisor.status()).not.toHaveProperty("pruneBlockedSince");
      expect(h.logs.map((entry) => entry.event)).not.toContain("stream.prune_failed");
    } finally {
      release();
    }
  });

  it.each(["absent", "fails"])("warns while the clock marker %s", async (failure) => {
    const h = await harness();
    const list = h.store.list.bind(h.store);
    let markerReads = 0;
    let missing = true;
    h.store.list = async (prefix) => {
      if (!prefix.endsWith("opened.json")) return list(prefix);
      markerReads += 1;
      if (missing && failure === "fails") throw new Error("connection reset");
      return missing ? [] : list(prefix);
    };
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
    oldGeneration(h, old, Date.parse(START) - 8 * DAY);
    h.clock.advance(8 * DAY);
    await h.clock.next(); // the streaming tick
    // Read once at opening and once more by the prune, which then deletes nothing.
    await vi.waitFor(() => expect(markerReads).toBe(2));
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.store.has(fullCopyOf(old))).toBe(true);
    expect(h.supervisor.status().state).toBe("streaming");
    const since = h.clock.now().toISOString();
    expect(h.supervisor.status().pruneBlockedSince).toBe(since);
    if (failure === "fails")
      expect(h.logs.map((entry) => entry.event)).toContain("stream.prune_failed");
    h.clock.advance(PRUNE_EVERY_MS);
    await h.clock.next();
    await vi.waitFor(() => expect(markerReads).toBe(3));
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.supervisor.status().pruneBlockedSince).toBe(since);
    expect(h.store.has(fullCopyOf(old))).toBe(true);

    missing = false;
    h.clock.advance(PRUNE_EVERY_MS);
    await h.clock.next();
    await vi.waitFor(() => expect(h.store.has(fullCopyOf(old))).toBe(false));
    expect(h.supervisor.status()).not.toHaveProperty("pruneBlockedSince");
    expect(h.store.has(fullCopyOf(h.supervisor.status().generation!))).toBe(true);
  });

  it("does not reuse an earlier generation's clock when the next generation's marker is absent", async () => {
    const h = await harness();
    const first = generationName(2, NODE, new Date(START));
    const list = h.store.list.bind(h.store);
    let laterMarkerReads = 0;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("opened.json") && prefix !== markerOf(first)) {
        laterMarkerReads += 1;
        return [];
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.replicas().length === 2);
    const generation = h.supervisor.status().generation!;
    expect(generation).not.toBe(first);
    expect(h.listed.filter((prefix) => prefix === markerOf(first))).toHaveLength(1);
    h.store.upload(fullCopyOf(generation));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
    oldGeneration(h, old, Date.parse(START) - 8 * DAY);
    await h.clock.next();
    await vi.waitFor(() => expect(laterMarkerReads).toBe(2));
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.supervisor.status().pruneBlockedSince).toBe(h.clock.now().toISOString());
    expect(h.store.has(fullCopyOf(old))).toBe(true);
  });

  it("reads the bucket's clock again at the daily prune when the marker could not be read at opening", async () => {
    const h = await harness();
    // Wrong before the generation opens, so the box's time standing in for the bucket's is wrong too.
    h.clock.step(400 * DAY);
    h.store.failNext({
      operation: "list",
      key: markerOf(generationName(2, NODE, new Date(Date.parse(START) + 400 * DAY))),
      error: new Error("connection reset"),
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
    oldGeneration(h, old, Date.parse(START) - 8 * DAY);
    const recent = generationName(1, "node-recent", new Date(Date.parse(START) - 2 * DAY));
    oldGeneration(h, recent, Date.parse(START) - DAY);
    h.clock.advance(PRUNE_EVERY_MS);
    await h.clock.next(); // the streaming tick
    await vi.waitFor(() => expect(h.store.has(fullCopyOf(old))).toBe(false));
    expect(h.store.has(fullCopyOf(recent))).toBe(true);
  });

  it("logs a prune the bucket refuses, and streams on", async () => {
    const h = await streaming();
    h.store.denied = true;
    await h.clock.next(); // the streaming tick
    await vi.waitFor(() =>
      expect(h.logs).toContainEqual({
        level: "warn",
        event: "stream.prune_failed",
        fields: {
          errorCode: "backup.stream_request_failed",
          status: 403,
          errorName: "AccessDenied",
        },
      }),
    );
    expect(h.supervisor.status().state).toBe("streaming");
  });

  it.each<[string, (operation: BucketOperation, key: string) => boolean]>([
    ["listing", (operation, key) => operation === "list" && key === ""],
    ["delete", (operation, key) => operation === "delete" && !key.startsWith(PROBE_PREFIX)],
  ])(
    "gives a prune's %s up when the bucket takes the connection and never answers, and prunes the next day",
    async (_call, pick) => {
      const silent = await silentFor(pick);
      const h = await streaming({ wrapStore: silent.wrap });
      const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
      oldGeneration(h, old, Date.parse(START) - 8 * DAY);
      h.clock.advance(8 * DAY);
      await h.clock.next(); // the streaming tick
      await vi.waitFor(
        () =>
          expect(h.logs).toContainEqual({
            level: "warn",
            event: "stream.prune_failed",
            fields: REQUEST_FAILED,
          }),
        { timeout: 3_000 },
      );
      expect(silent.connections()).toBe(3);
      expect(h.store.has(fullCopyOf(old))).toBe(true);

      silent.state.answering = true;
      h.clock.advance(PRUNE_EVERY_MS);
      await h.clock.next();
      await vi.waitFor(() => expect(h.store.has(fullCopyOf(old))).toBe(false));
      expect(h.supervisor.status().state).toBe("streaming");
    },
    10_000,
  );

  // A bucket that never answers must not hold the tick: the side-file limit is checked there.
  it("does not wait for the prune: a bucket that never answers still lets the tick pause at the limit", async () => {
    const h = await streaming();
    h.store.hang = true;
    h.clock.advance(8 * DAY);
    await h.clock.next(); // this tick starts a prune that never returns
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
  });
});

// #590: the recovery page's report gives the log's tail to anyone on the box's network
// (`apps/server/src/start-failure-report.ts`), and Litestream's output can name the bucket, the
// endpoint and the access key id. Only the exit code and a fixed word are logged.
describe("what the supervisor logs about Litestream", () => {
  it("logs an exit by its code and a fixed category, never the output", async () => {
    const h = await streaming({
      replicateOutput:
        'level=ERROR msg="access denied" bucket=venue-copies key=AKIAEXAMPLE secret=secret-example\n',
    });
    h.litestream.running()!.exit(1);
    await h.clock.until(() => h.litestream.replicas().length === 2);
    const exited = h.logs.find((line) => line.event === "stream.litestream_exited")!;
    expect(exited.fields).toEqual({ exitCode: 1, category: "bucket_refused", restartInMs: 1_000 });
    const logged = JSON.stringify(h.logs);
    for (const text of ["AKIAEXAMPLE", "secret-example", "venue-copies", "access denied"]) {
      expect(logged).not.toContain(text);
    }
  });

  it.each([
    [1, "write /data/venue.db-wal: no space left on device", "disk_full"],
    [1, "operation error S3: PutObject, api error InvalidAccessKeyId", "bucket_refused"],
    [1, "dial tcp: lookup s3.example.net: no such host", "bucket_unreachable"],
    [null, "", "signal"],
    [2, "something else entirely", "other"],
  ] as const)("names exit %s with output %j as %s", (code, output, category) => {
    expect(exitCategory(code, output)).toBe(category);
  });
});

// #590: a server that died without stopping its Litestream (a development machine's
// Esc, a killed parent) leaves one running. The next start stops it — only when the recorded PID's
// command line is this box's own `replicate -config <its configuration>`.
describe("a Litestream left running by a server that died", () => {
  /**
   * A process whose command line reads `<binDir>/<name> replicate -config <config>`: `<name>` is a
   * link to node, which runs the file `replicate` in `binDir`. Resolves once it has started.
   */
  async function processNamed(
    binDir: string,
    name: string,
    config: string,
    { ignoresTerm = false } = {},
  ) {
    const bin = join(binDir, name);
    if (!existsSync(bin)) symlinkSync(process.execPath, bin);
    writeFileSync(
      join(binDir, "replicate"),
      `${ignoresTerm ? 'process.on("SIGTERM", () => {});' : ""}console.log("ready");setInterval(() => {}, 1000);`,
    );
    const child = spawn(bin, ["replicate", "-config", config], {
      cwd: binDir,
      stdio: ["ignore", "pipe", "ignore"],
    });
    cleanups.push(async () => {
      child.kill("SIGKILL");
    });
    await once(child.stdout, "data");
    return child;
  }

  async function binDirectory(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), "waitron-stream-bin-"));
    cleanups.push(() => rm(directory, { recursive: true, force: true }));
    return directory;
  }

  it.each([
    ["another configuration file", "litestream", (config: string) => `${config}.other`],
    ["another executable", "not-litestream", (config: string) => config],
  ])("leaves alone a recorded PID whose command line names %s", async (_, name, configOf) => {
    const binDir = await binDirectory();
    const h = await harness({ litestreamBin: join(binDir, "litestream") });
    const configDir = join(h.directory, "stream");
    mkdirSync(configDir, { recursive: true });
    const stranger = await processNamed(binDir, name, configOf(join(configDir, "litestream.yml")));
    writeFileSync(join(configDir, "litestream.pid"), `${stranger.pid}\n`);
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(stranger.signalCode).toBeNull();
    expect(stranger.exitCode).toBeNull();
    expect(h.logs.some((line) => line.event === "stream.leftover_stopped")).toBe(false);
  });

  it("records its child's PID beside the configuration, and removes the record when stopped", async () => {
    const h = await streaming({ pid: 424_242 });
    expect(await readFile(join(h.directory, "stream", "litestream.pid"), "utf8")).toBe("424242\n");
    await h.supervisor.stop();
    expect(existsSync(join(h.directory, "stream", "litestream.pid"))).toBe(false);
  });

  it.each(["absolute", "relative"])(
    "stops its own leftover configured with an %s path",
    async (kind) => {
      const binDir = await binDirectory();
      const absolute = join(binDir, "litestream");
      const h = await harness({
        litestreamBin: kind === "absolute" ? absolute : relative(process.cwd(), absolute),
      });
      const configDir = join(h.directory, "stream");
      mkdirSync(configDir, { recursive: true });
      const leftover = await processNamed(binDir, "litestream", join(configDir, "litestream.yml"));
      const gone = once(leftover, "exit");
      writeFileSync(join(configDir, "litestream.pid"), `${leftover.pid}\n`);
      await h.supervisor.start();
      expect((await gone)[1]).toBe("SIGTERM");
      await h.clock.until(() => h.litestream.running() !== undefined);
      expect(h.logs.some((line) => line.event === "stream.leftover_stopped")).toBe(true);
    },
  );

  it("kills a leftover that ignores the polite signal, after the grace", async () => {
    const binDir = await binDirectory();
    const h = await harness({ litestreamBin: join(binDir, "litestream") });
    const configDir = join(h.directory, "stream");
    mkdirSync(configDir, { recursive: true });
    const leftover = await processNamed(binDir, "litestream", join(configDir, "litestream.yml"), {
      ignoresTerm: true,
    });
    const gone = once(leftover, "exit");
    let signal: string | null | undefined;
    leftover.on("exit", (_code, received) => (signal = received));
    writeFileSync(join(configDir, "litestream.pid"), `${leftover.pid}\n`);
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    await gone;
    expect(signal).toBe("SIGKILL");
  });

  it("does not SIGKILL a PID whose command line changed during the grace", async () => {
    const stubborn = spawn("/bin/sh", ["-c", "trap '' TERM; echo ready; sleep 30; :"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    try {
      await new Promise((resolve) => stubborn.stdout.once("data", resolve));
      let asked = 0;
      const h = await harness({
        readCommandLine: async () => {
          asked += 1;
          return asked === 1
            ? `litestream replicate -config ${join(h.directory, "stream", "litestream.yml")}`
            : "some other program";
        },
      });
      const configDir = join(h.directory, "stream");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(join(configDir, "litestream.pid"), `${stubborn.pid}\n`);
      await h.supervisor.start();
      // The version check starts once the sweep, grace included, is over.
      await h.clock.until(() => h.litestream.children.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(stubborn.signalCode).toBeNull();
      expect(stubborn.exitCode).toBeNull();
    } finally {
      stubborn.kill("SIGKILL");
    }
  });

  it("leaves alone a process whose command line is not this box's Litestream", async () => {
    const h = await harness();
    const configDir = join(h.directory, "stream");
    mkdirSync(configDir, { recursive: true });
    const stranger = spawn("/bin/sh", ["-c", "sleep 30; :"], { stdio: "ignore" });
    try {
      writeFileSync(join(configDir, "litestream.pid"), `${stranger.pid}\n`);
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      expect(stranger.exitCode).toBeNull();
      expect(() => process.kill(stranger.pid!, 0)).not.toThrow();
    } finally {
      stranger.kill("SIGKILL");
    }
  });

  // PID 1 is init, and a record that is not a number names no process: neither is ever signalled,
  // nor its command line read.
  it.each(["not a pid\n", "1\n", "0\n"])(
    "ignores a PID record of %j, and removes it",
    async (record) => {
      const asked: number[] = [];
      const h = await harness({
        readCommandLine: async (pid) => {
          asked.push(pid);
          return null;
        },
      });
      const configDir = join(h.directory, "stream");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(join(configDir, "litestream.pid"), record);
      await h.supervisor.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      expect(asked).toEqual([]);
      expect(existsSync(join(configDir, "litestream.pid"))).toBe(false);
    },
  );

  it("starts normally when the leftover exits between the check and the signal", async () => {
    const exited = spawn("/bin/sh", ["-c", "exit 0"], { stdio: "ignore" });
    await new Promise((resolve) => exited.on("exit", resolve));
    const h = await harness({
      readCommandLine: async () =>
        `litestream replicate -config ${join(h.directory, "stream", "litestream.yml")}`,
    });
    const configDir = join(h.directory, "stream");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "litestream.pid"), `${exited.pid}\n`);
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.logs.some((line) => line.event === "stream.leftover_stopped")).toBe(false);
  });
});

const MINUTE = 60_000;

describe("freshness", () => {
  const l0 = (generation: string, n: number) =>
    `${generationPrefix(generation)}0000/${hex16(n)}-${hex16(n)}.ltx`;
  const l1 = (generation: string, n: number) =>
    `${generationPrefix(generation)}0001/${hex16(1)}-${hex16(n)}.ltx`;
  const listingsOf = (h: { listed: string[] }, level: string) =>
    h.listed.filter((prefix) => prefix.endsWith(`/${level}/`)).length;

  // The failing case this exists for: a Litestream that is up and says nothing wrong while nothing
  // reaches the bucket must read as behind, because freshness is read from the bucket.
  it("reads a running Litestream that uploads nothing as behind", async () => {
    const h = await streaming();
    h.commit();
    for (let tick = 0; tick < 16; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBeGreaterThanOrEqual(16));
    expect(h.litestream.running()).toBeDefined();
    expect(h.supervisor.status().lagMs).toBeGreaterThanOrEqual(15 * MINUTE);
  });

  it("reads zero once the bucket holds a file newer than the last commit", async () => {
    const h = await streaming();
    h.commit();
    h.clock.advance(1_000);
    h.store.upload(l0(h.generation, 2));
    const uploadedAt = h.clock.trueNow().toISOString();
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
    expect(h.supervisor.status().lastConfirmedUploadAt).toBe(uploadedAt);
    expect(h.onConfirmedUpload).not.toHaveBeenCalled();
  });

  it("is zero at open once the first full copy is in, whatever was committed before it", async () => {
    const h = await harness();
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.commit();
    h.clock.advance(2_000);
    expect(h.supervisor.status().lagMs).toBe(2_000);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.supervisor.status().lagMs).toBe(0);
  });

  // A generation abandoned before the pointer named it is not the copy a restore reads, so what it
  // holds says nothing about the next one.
  it("does not count a commit as uploaded because a generation it abandoned held it", async () => {
    const h = await harness();
    const put = h.store.put.bind(h.store);
    h.store.put = async (key, body, cond) => {
      if (key.endsWith("current.json")) throw new Error("offline");
      return put(key, body, cond);
    };
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.commit();
    h.clock.advance(1_000);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.pointer_write_failed"));
    expect(h.supervisor.status().lagMs).toBe(0);
    h.failWal();
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.open_failed"));
    h.failWal(false);
    await h.clock.until(() => h.litestream.replicas().length === 2);
    expect(h.supervisor.status().lagMs).toBeGreaterThan(0);
  });

  // Level 0 keeps a file at least five minutes after it is created; a change older than that may
  // be confirmed only from level 1.
  it("reads level 1 only once a change has waited longer than level 0 is sure to keep a file", async () => {
    const h = await streaming();
    h.commit();
    h.clock.advance(30_000);
    h.store.upload(l1(h.generation, 2)); // compacted, and level 0 already tidied
    for (let tick = 0; tick < 5; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(5));
    expect(listingsOf(h, "0001")).toBe(0);
    expect(h.supervisor.status().lagMs).toBe(5 * MINUTE);
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
    expect(listingsOf(h, "0001")).toBe(1);
  });

  it("counts an upload stamped by a bucket whose clock runs behind as holding the commit before it", async () => {
    const h = await streaming({ bucketAheadMs: -10 * MINUTE });
    h.commit();
    h.clock.advance(1_000);
    h.store.upload(l0(h.generation, 2));
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
  });

  it("does not count changes as uploaded because the bucket's clock is ahead", async () => {
    const h = await streaming({ bucketAheadMs: 10 * MINUTE });
    h.commit();
    for (let tick = 0; tick < 16; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBeGreaterThanOrEqual(16));
    expect(h.supervisor.status().lagMs).toBeGreaterThanOrEqual(15 * MINUTE);
  });

  it("logs a marker it cannot read, keeps its last measure of the bucket's clock, and streams", async () => {
    const h = await harness();
    h.store.failNext({
      operation: "list",
      key: markerOf(generationName(2, NODE, new Date(START))),
      error: new Error("connection reset"),
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.logs).toContainEqual({
      level: "warn",
      event: "stream.freshness_unreadable",
      fields: { errorCode: "unknown" },
    });
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
  });

  it("takes the bucket's clock as this box's when the listing does not show the marker", async () => {
    const h = await harness();
    const list = h.store.list.bind(h.store);
    h.store.list = async (prefix) => (prefix.endsWith("opened.json") ? [] : list(prefix));
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    h.commit();
    for (let tick = 0; tick < 16; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBeGreaterThanOrEqual(16));
    expect(h.supervisor.status().lagMs).toBeGreaterThanOrEqual(15 * MINUTE);
    expect(h.logs.some((line) => line.event === "stream.freshness_unreadable")).toBe(false);
  });

  it("names a bucket that stops honouring the safe write, on its daily check", async () => {
    const h = await streaming();
    h.store.honoursConditions = false;
    h.clock.advance(24 * 60 * MINUTE);
    await h.clock.next();
    await vi.waitFor(() =>
      expect(h.supervisor.status().bucketProblem).toMatchObject({ reason: "create_only_ignored" }),
    );
  });

  // Review Focus 4, the half that needs this task's bucket reads: a key revoked (or a bucket
  // deleted) while streaming is named once — `bucketProblem`, which the backups alert source turns
  // into one `backup.stream_bucket_unusable` — however many reads it fails, and checked for it no
  // more than every ten minutes.
  it("names a key revoked while streaming once, however many reads it fails", async () => {
    const h = await streaming();
    h.store.denied = true;
    const writesBefore = h.probeWrites();
    h.commit();
    for (let tick = 0; tick < 30; tick += 1) await h.clock.next();
    await vi.waitFor(() =>
      expect(h.supervisor.status().bucketProblem).toMatchObject({ reason: "access_denied" }),
    );
    expect(h.logs.filter((line) => line.event === "stream.bucket_unusable")).toHaveLength(1);
    // Refused at its first write: one write per check, at minutes 1, 11 and 21.
    expect(h.probeWrites() - writesBefore).toBe(3);
  });

  it("clears a named bucket problem once the bucket works again, without waiting a day", async () => {
    const h = await streaming();
    h.store.denied = true;
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().bucketProblem).not.toBeNull());
    h.store.denied = false;
    for (let tick = 0; tick < 11; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().bucketProblem).toBeNull());
  });

  it("reads a bucket that does not answer as behind, not as unusable", async () => {
    const h = await streaming();
    h.store.down = true;
    h.commit();
    for (let tick = 0; tick < 16; tick += 1) await h.clock.next();
    await vi.waitFor(() =>
      expect(h.logs).toContainEqual({
        level: "warn",
        event: "stream.bucket_unreachable",
        fields: { errorCode: "backup.stream_request_failed" },
      }),
    );
    expect(h.logs).toContainEqual({
      level: "warn",
      event: "stream.freshness_unreadable",
      fields: { errorCode: "backup.stream_request_failed" },
    });
    expect(h.supervisor.status().bucketProblem).toBeNull();
    expect(h.supervisor.status().lagMs).toBeGreaterThanOrEqual(15 * MINUTE);
  });

  // The recovery page's report has the log's tail: an outage is logged when a read first fails and every
  // ten minutes while it lasts, not on every tick.
  it("logs a bucket it cannot read when a read first fails and every ten minutes after, not every minute", async () => {
    const h = await streaming();
    const unreadable = () =>
      h.logs.filter((line) => line.event === "stream.freshness_unreadable").length;
    h.store.down = true;
    for (let tick = 0; tick < 16; tick += 1) await h.clock.next();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unreadable()).toBe(2);
    h.store.down = false;
    await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(1));
    h.store.down = true;
    for (let tick = 0; tick < 10; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(unreadable()).toBe(3));
  });

  // Review Focus 1 across a correction: time sync steps this box's clock back after the
  // generation opened, and the bucket holds nothing after the commit.
  it("reads as behind when this box's clock is stepped back after the generation opened", async () => {
    const h = await streaming();
    h.clock.advance(MINUTE);
    h.store.upload(l0(h.generation, 2));
    h.clock.advance(MINUTE);
    h.clock.step(-5 * MINUTE);
    h.commit();
    for (let tick = 0; tick < 16; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBeGreaterThanOrEqual(16));
    expect(h.supervisor.status().lagMs).toBeGreaterThanOrEqual(15 * MINUTE);
  });

  // A box that booted with a stale clock and then synced: its clock jumps forward while the bucket
  // keeps up with every commit.
  it("reads as current when this box's clock is stepped forward after the generation opened", async () => {
    const h = await streaming();
    h.clock.step(5 * MINUTE);
    for (let tick = 0; tick < 16; tick += 1) {
      h.commit();
      h.clock.advance(1_000);
      h.store.upload(l0(h.generation, tick + 2));
      await h.clock.next();
      await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(tick + 1));
      expect(h.supervisor.status().lagMs).toBe(0);
    }
  });

  const recovery = {
    signerPublicKey: writer.publicKey,
    keyNumber: 2,
    masterKeyId: "0123456789abcdef",
  };

  function positions() {
    const state = {
      local: 1,
      uploaded: 1,
      hold: false,
      commands: [] as FakeChild[],
      sync(args: readonly string[], env: Readonly<Record<string, string>>) {
        const reply = { db_path: args.at(-1), txid: state.local, replica_txid: state.uploaded };
        const command = new FakeChild(args, env, JSON.stringify(reply), []);
        state.commands.push(command);
        if (!state.hold) command.exit(0);
        return command;
      },
    };
    return state;
  }

  it("keeps an offline sale waiting after restart when only older transactions are repacked", async () => {
    const position = positions();
    const h = await streaming({ cloud: true, recovery, sync: position.sync });
    await h.supervisor.stop();
    const meta = join(h.directory, ".venue.db-litestream", "ltx", "0");
    mkdirSync(meta, { recursive: true });
    writeFileSync(join(meta, "0000000000000001-0000000000000001.ltx"), "state");
    h.clock.advance(2 * MINUTE);
    position.local = 2;
    const next = h.successor();
    await next.start();
    await h.clock.until(() => next.status().state === "streaming");
    expect(next.status().generation).toBe(h.generation);
    h.clock.advance(2000);
    h.store.upload(l1(h.generation, 1));
    for (let tick = 0; tick < 16; tick++) await h.clock.next();
    await h.clock.asleep();
    expect.soft(next.status().lastConfirmedUploadAt).toBeNull();
    expect(next.status().lagMs).toBeGreaterThanOrEqual(15 * MINUTE);
    await h.store.delete(fullCopyOf(h.generation));
    h.store.upload(l1(h.generation, 2));
    position.uploaded = 2;
    for (let tick = 0; tick < 5; tick++) await h.clock.next();
    await vi.waitFor(() => expect(next.status().lagMs).toBe(0));
    expect(next.status().lastConfirmedUploadAt).toBe(h.clock.now().toISOString());
  });

  it("does not clear the second sale when the first upload arrives after both sales", async () => {
    const position = positions();
    const h = await streaming({ sync: position.sync });
    await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).not.toBeNull());
    const first = h.supervisor.status().lastConfirmedUploadAt;
    h.clock.advance(1000);
    h.commit();
    h.clock.advance(2000);
    h.commit();
    position.local = 3;
    position.uploaded = 2;
    h.clock.advance(4000);
    h.store.upload(l0(h.generation, 2));
    for (let tick = 0; tick < 16; tick++) await h.clock.next();
    await h.clock.asleep();
    expect(h.onLiveCopy.mock.calls).toEqual([[first]]);
    expect.soft(h.supervisor.status().lastConfirmedUploadAt).toBe(first);
    expect(h.supervisor.status().lagMs).toBeGreaterThan(15 * MINUTE);
    position.uploaded = 3;
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
  });

  it.each([100, 5000])(
    "keeps a healthy spare below its alert threshold with a %i ms reply",
    async (replyMs) => {
      const position = positions();
      const h = await streaming({ sync: position.sync, toSpare: true });
      await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).not.toBeNull());
      h.clock.advance(1);
      h.commit();
      position.local = position.uploaded = 2;
      position.hold = true;
      await h.clock.next();
      await vi.waitFor(() => expect(position.commands).toHaveLength(2));
      h.clock.advance(replyMs);
      expect(h.supervisor.status().lagMs).toBeLessThanOrEqual(MINUTE);
      position.commands[1]!.exit(0);
      await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
    },
  );

  it("stays below the spare warning before each slow reply during steady sales", async () => {
    const position = positions();
    const h = await streaming({ sync: position.sync, toSpare: true });
    await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).not.toBeNull());
    position.hold = true;
    h.clock.advance(1);
    h.commit();
    for (let i = 1; i <= 5; i++) {
      position.local++;
      position.uploaded = position.local - 1;
      await h.clock.next();
      await vi.waitFor(() => expect(position.commands).toHaveLength(i + 1));
      h.clock.advance(1);
      h.commit();
      h.clock.advance(4999);
      expect(h.supervisor.status().lagMs).toBeLessThanOrEqual(MINUTE);
      position.commands[i]!.exit(0);
      await new Promise((resolve) => setImmediate(resolve));
    }
  });

  it("still lists a quiet spare every ten minutes without another position check", async () => {
    const position = positions();
    const h = await streaming({ sync: position.sync, toSpare: true });
    await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).not.toBeNull());
    const opened = h.clock.monotonic();
    await h.clock.until(() => listingsOf(h, "0000") === 2);
    expect(h.clock.monotonic() - opened).toBe(10 * MINUTE);
    expect(position.commands).toHaveLength(1);
  });

  it.each([true, false])(
    "tracks sales every 300 ms during 500 ms checks with uploads flowing %s",
    async (flowing) => {
      const position = positions();
      const h = await streaming({ sync: position.sync, cloud: true });
      await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).not.toBeNull());
      const opened = h.supervisor.status().lastConfirmedUploadAt;
      position.hold = true;
      const sale = () => {
        h.commit();
        position.local++;
      };
      let previous = opened;
      let nextSale = h.clock.monotonic() + 300;
      let deadline = h.clock.monotonic();
      for (let tick = 1; tick <= 20; tick++) {
        await h.clock.asleep();
        deadline += MINUTE;
        while (nextSale <= deadline) {
          h.clock.advance(nextSale - h.clock.monotonic());
          nextSale += 300;
          sale();
        }
        if (flowing) position.uploaded = position.local - 1;
        await h.clock.next();
        if (tick % 5 !== 0) continue;
        const at = h.clock.now().toISOString();
        await vi.waitFor(() => expect(position.commands).toHaveLength(1 + tick / 5));
        h.clock.advance(300);
        sale();
        nextSale += 300;
        h.clock.advance(200);
        position.commands.at(-1)!.exit(0);
        await new Promise((resolve) => setImmediate(resolve));
        expect(h.supervisor.status().lastConfirmedUploadAt).toBe(flowing ? previous : opened);
        previous = at;
      }
      const lag = h.supervisor.status().lagMs;
      expect(lag).toBeGreaterThan(0);
      if (flowing) expect(lag).toBeLessThan(6 * MINUTE);
      else expect(lag).toBeGreaterThan(15 * MINUTE);
      position.hold = false;
      position.uploaded = position.local;
      for (let tick = 0; tick < 5; tick++) await h.clock.next();
      await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
    },
  );

  it("counts a restart with storage down even before another sale", async () => {
    const h = await harness({ sync: positions().sync });
    h.store.down = true;
    await h.supervisor.start();
    await h.clock.until(() => h.clock.monotonic() > 16 * MINUTE);
    expect(h.supervisor.status().lagMs).toBeGreaterThan(15 * MINUTE);
  });

  it("confirms the opening copy immediately and leaves a sale during the check waiting", async () => {
    const position = positions();
    position.hold = true;
    const h = await harness({ sync: position.sync, bucketAheadMs: -30 * MINUTE });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.commit();
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.supervisor.status().lastConfirmedUploadAt).toBeNull();
    await vi.waitFor(() => expect(position.commands).toHaveLength(1));
    const at = h.clock.now().toISOString();
    h.clock.advance(20000);
    h.commit();
    h.clock.step(-MINUTE);
    h.clock.advance(2000);
    position.commands[0]!.exit(0);
    await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).toBe(at));
    expect(h.supervisor.status().lagMs).toBe(2000);
    await h.clock.next();
    await vi.waitFor(() => expect(position.commands).toHaveLength(2));
    await h.supervisor.stop();
    expect(h.supervisor.status().lastConfirmedUploadAt).toBe(at);
    expect(h.supervisor.status().lagMs).toBeGreaterThan(2000);
  });

  it.each([true, false])(
    "measures stalled sales after Cloud resume with a later commit %s",
    async (later) => {
      const h = await streaming({ cloud: true, recovery, bucketAheadMs: 30 * MINUTE });
      await h.supervisor.stop();
      const before = await readPointer(h.store, VENUE);
      const meta = join(h.directory, ".venue.db-litestream", "ltx", "0");
      mkdirSync(meta, { recursive: true });
      writeFileSync(join(meta, "0000000000000001-0000000000000001.ltx"), "state");
      h.clock.advance(5 * MINUTE);
      const next = h.successor();
      await next.start();
      await h.clock.until(() => h.litestream.running() !== undefined);
      expect(next.status()).toMatchObject({ state: "streaming", generation: h.generation });
      expect(existsSync(meta)).toBe(true);
      expect(await readPointer(h.store, VENUE)).toEqual(before);
      if (later) h.commit();
      for (let i = 0; i < 16; i++) await h.clock.next();
      await h.clock.asleep();
      expect(next.status().lagMs).toBeGreaterThanOrEqual(15 * MINUTE);
    },
  );

  it.each([
    "explicit restart",
    "missing state",
    "empty state",
    "new key",
    "changed destination",
    "new term",
  ])("keeps the previous Cloud pointer during a fresh upload on %s", async (reason) => {
    const h = await streaming({ cloud: true, recovery });
    await h.supervisor.stop();
    const meta = join(h.directory, ".venue.db-litestream", "ltx", "0");
    if (reason !== "missing state") {
      mkdirSync(meta, { recursive: true });
      if (reason !== "empty state")
        writeFileSync(join(meta, "0000000000000001-0000000000000001.ltx"), "state");
    }
    h.clock.advance(MINUTE);
    const next = h.successor({
      term: reason === "new term" ? 3 : 2,
      freshCloud: reason === "explicit restart",
      recovery: reason === "new key" ? { ...recovery, keyNumber: 3 } : recovery,
      bucket: reason === "changed destination" ? { ...BUCKET, bucket: "new-bucket" } : BUCKET,
    });
    await next.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(next.status().generation).not.toBe(h.generation);
    expect((await readPointer(h.store, VENUE))?.pointer.body.generation).toBe(h.generation);
  });

  it.each(["wrong signer", "bad signature", "other box"])(
    "refuses a Cloud pointer with %s",
    async (problem) => {
      const h = await streaming({ cloud: true, recovery });
      await h.supervisor.stop();
      if (problem === "bad signature") {
        const current = (await readPointer(h.store, VENUE))!;
        await writePointer(
          h.store,
          VENUE,
          { ...current.pointer, signature: "invalid" },
          current.etag,
        );
      }
      const next = h.successor({
        nodeId: problem === "other box" ? "node-b" : NODE,
        recovery:
          problem === "wrong signer"
            ? { ...recovery, signerPublicKey: generateNodeKeyPair().publicKey }
            : recovery,
      });
      await next.start();
      await h.clock.until(
        () => next.status().state === "refused" || h.litestream.running() !== undefined,
      );
      expect(next.status()).toMatchObject({ state: "refused", reason: "pointer_changed" });
    },
  );

  it("checks pending Cloud writes every five minutes and retries a failed read the next minute", async () => {
    const h = await streaming({ cloud: true, bucketAheadMs: 30 * MINUTE });
    h.commit();
    for (let tick = 0; tick < 6; tick++) await h.clock.next();
    await h.clock.asleep();
    expect(listingsOf(h, "0000")).toBe(2);
    h.store.down = true;
    for (let tick = 0; tick < 5; tick++) await h.clock.next();
    await vi.waitFor(() =>
      expect(h.logs.some((line) => line.event === "stream.freshness_unreadable")).toBe(true),
    );
    h.store.down = false;
    await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(3));
    for (let tick = 0; tick < 4; tick++) await h.clock.next();
    expect(h.supervisor.status().lagMs).toBeGreaterThan(15 * MINUTE);
  });

  it("reads the bucket every ten minutes while no change waits", async () => {
    const h = await streaming();
    for (let tick = 0; tick < 21; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(3));
    await h.clock.next();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(listingsOf(h, "0000")).toBe(3);
  });

  it("reads the bucket on the next tick once a change waits, and on every tick until it lands", async () => {
    const h = await streaming();
    await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(1));
    h.commit();
    for (let tick = 0; tick < 3; tick += 1) {
      await h.clock.next();
      await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(tick + 2));
    }
  });

  it("notices a bucket that stopped answering during a quiet spell, tries it every tick, and goes quiet once it answers", async () => {
    const h = await streaming();
    const unreadable = () =>
      h.logs.filter((line) => line.event === "stream.freshness_unreadable").length;
    await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(1));
    const list = h.store.list.bind(h.store);
    let attempts = 0;
    h.store.list = async (prefix, call) => {
      if (prefix.endsWith("/0000/")) attempts += 1;
      return list(prefix, call);
    };
    h.store.down = true;
    for (let tick = 0; tick < 10; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(unreadable()).toBe(1));
    expect(attempts).toBe(1);
    await new Promise((resolve) => setImmediate(resolve));
    for (let tick = 0; tick < 3; tick += 1) {
      await h.clock.next();
      await vi.waitFor(() => expect(attempts).toBe(tick + 2));
      await new Promise((resolve) => setImmediate(resolve));
    }
    h.store.down = false;
    await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(2));
    await new Promise((resolve) => setImmediate(resolve));
    await h.clock.next();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(listingsOf(h, "0000")).toBe(2);
  });

  it("replaces a quiet read left unanswered at the deadline, with no change waiting", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let attempts = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    h.store.list = async (prefix, call) => {
      if (prefix.endsWith("/0000/")) {
        attempts += 1;
        if (attempts === 1) await held;
      }
      return list(prefix, call);
    };
    try {
      for (let tick = 0; tick < 5; tick += 1) await h.clock.next();
      await h.clock.asleep();
      expect(attempts).toBe(1);
      await h.clock.next();
      await vi.waitFor(() => expect(attempts).toBe(2));
      expect(h.logs).toContainEqual({
        level: "warn",
        event: "stream.freshness_unreadable",
        fields: { errorCode: "timeout" },
      });
    } finally {
      release();
    }
  });

  it("reads on the next tick for a change that arrived while a quiet read was answering", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let answered = false;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    h.store.list = async (prefix, call) => {
      const answer = await list(prefix, call);
      if (prefix.endsWith("/0000/") && !answered) {
        answered = true;
        await held;
      }
      return answer;
    };
    await h.clock.next();
    await vi.waitFor(() => expect(answered).toBe(true));
    h.clock.advance(1_000);
    h.commit();
    h.clock.advance(1_000);
    h.store.upload(l0(h.generation, 2));
    release();
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.supervisor.status().lagMs).toBeGreaterThan(0);
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
  });

  it("a quiet read still moves the last confirmed upload", async () => {
    const h = await streaming();
    await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(1));
    h.clock.advance(1_000);
    h.store.upload(l0(h.generation, 2));
    const uploaded = h.clock.trueNow().toISOString();
    await new Promise((resolve) => setImmediate(resolve));
    for (let tick = 0; tick < 10; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).toBe(uploaded));
  });

  it("reads the bucket every tick while a problem is named", async () => {
    const h = await streaming();
    h.store.honoursConditions = false;
    h.clock.advance(24 * 60 * MINUTE);
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().bucketProblem).not.toBeNull());
    const listings = listingsOf(h, "0000");
    for (let tick = 0; tick < 3; tick += 1) {
      await h.clock.next();
      await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(listings + tick + 1));
    }
  });

  it("forgets the commits the bucket holds", async () => {
    const pending = vi.spyOn(CommitLog.prototype, "pending");
    try {
      const h = await streaming();
      h.commit();
      h.clock.advance(1_000);
      h.store.upload(l0(h.generation, 2));
      await h.clock.next();
      await vi.waitFor(() => expect(listingsOf(h, "0000")).toBe(1));
      h.supervisor.status();
      expect(pending.mock.results.at(-1)?.value).toEqual([]);
    } finally {
      pending.mockRestore();
    }
  });

  it("changes nothing when a read answers after stop, and checks no bucket", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    let held = false;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/")) {
        held = true;
        await answered;
      }
      return list(prefix);
    };
    await h.clock.next();
    await vi.waitFor(() => expect(held).toBe(true));
    await h.supervisor.stop();
    const writes = h.probeWrites();
    h.store.denied = true;
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.probeWrites()).toBe(writes);
    expect(h.logs.some((line) => line.event === "stream.freshness_unreadable")).toBe(false);
  });

  it("does not name a bucket problem from a check that answers after stop", async () => {
    const h = await streaming();
    const put = h.store.put.bind(h.store);
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    let probing = false;
    h.store.put = async (key, body, cond) => {
      if (key.startsWith(PROBE_PREFIX)) {
        probing = true;
        await answered;
      }
      return put(key, body, cond);
    };
    h.store.down = true;
    await h.clock.next();
    await vi.waitFor(() => expect(probing).toBe(true));
    await h.supervisor.stop();
    h.store.down = false;
    h.store.denied = true;
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.supervisor.status().bucketProblem).toBeNull();
    expect(h.logs.some((line) => line.event === "stream.bucket_unusable")).toBe(false);
  });

  // A read given up on at the deadline answers with what the bucket held when it was asked, after
  // a newer read has already seen more.
  it("does not let a read given up on overwrite a newer read's answer", async () => {
    const h = await streaming();
    h.clock.advance(5_000);
    h.store.upload(l0(h.generation, 2));
    const u2 = h.clock.trueNow().toISOString();
    await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).toBe(u2));
    h.clock.advance(1_000);
    h.commit();
    const list = h.store.list.bind(h.store);
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    let hold = true;
    h.store.list = async (prefix) => {
      if (!prefix.endsWith("/0000/") || !hold) return list(prefix);
      hold = false;
      const snapshot = await list(prefix);
      await answered;
      return snapshot;
    };
    await h.clock.next();
    await vi.waitFor(() => expect(hold).toBe(false));
    h.store.upload(l0(h.generation, 3));
    const u3 = h.clock.trueNow().toISOString();
    for (let tick = 0; tick < 5; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(h.supervisor.status().lastConfirmedUploadAt).toBe(u3));
    expect(u3).not.toBe(u2);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.supervisor.status().lastConfirmedUploadAt).toBe(u3);
  });

  it.each([
    { late: "a refusal", fail: "denied", event: "stream.bucket_unusable" },
    { late: "no answer", fail: "down", event: "stream.bucket_unreachable" },
  ] as const)(
    "does not let a bucket check from a read given up on, answering $late, overwrite a newer check's answer",
    async ({ fail, event }) => {
      const h = await streaming();
      const list = h.store.list.bind(h.store);
      h.store.list = async (prefix) => {
        if (prefix.endsWith("/0000/")) throw new Error("the listing was refused");
        return list(prefix);
      };
      const put = h.store.put.bind(h.store);
      let release!: () => void;
      const answered = new Promise<void>((resolve) => (release = resolve));
      let settle!: () => void;
      const settled = new Promise<void>((resolve) => (settle = resolve));
      let held = false;
      h.store.put = async (key, body, cond) => {
        if (!key.startsWith(PROBE_PREFIX) || held) return put(key, body, cond);
        held = true;
        try {
          await answered;
          return await put(key, body, cond);
        } finally {
          settle();
        }
      };
      await h.clock.next();
      await vi.waitFor(() => expect(held).toBe(true));
      const writes = h.probeWrites();
      // Replaced at five minutes; the replacing reads may check the bucket again from ten.
      for (let tick = 0; tick < 12; tick += 1) await h.clock.next();
      await vi.waitFor(() => expect(h.probeWrites()).toBeGreaterThan(writes));
      expect(h.supervisor.status().bucketProblem).toBeNull();
      h.store[fail] = true;
      release();
      await settled;
      // The rest of the late check runs on promises alone, so it has finished by the next turn.
      await new Promise((resolve) => setImmediate(resolve));
      expect(h.supervisor.status().bucketProblem).toBeNull();
      expect(h.logs.some((line) => line.event === event)).toBe(false);
    },
  );

  // The read that replaces a daily check's read starts no check of its own: its listing succeeds,
  // no problem is named, and the day is counted from the check given up on.
  it("names a bucket problem from a check whose read was given up on, when no newer check has started", async () => {
    const h = await streaming();
    const put = h.store.put.bind(h.store);
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => (settle = resolve));
    let held = false;
    h.store.put = async (key, body, cond) => {
      if (!key.startsWith(PROBE_PREFIX) || held) return put(key, body, cond);
      held = true;
      try {
        await answered;
        return await put(key, body, cond);
      } finally {
        settle();
      }
    };
    h.clock.advance(24 * 60 * MINUTE);
    await h.clock.next();
    await vi.waitFor(() => expect(held).toBe(true));
    const writes = h.probeWrites();
    const listings = listingsOf(h, "0000");
    for (let tick = 0; tick < 7; tick += 1) await h.clock.next();
    await vi.waitFor(() => expect(listingsOf(h, "0000")).toBeGreaterThan(listings));
    expect(h.logs).toContainEqual({
      level: "warn",
      event: "stream.freshness_unreadable",
      fields: { errorCode: "timeout" },
    });
    expect(h.probeWrites()).toBe(writes);
    h.store.denied = true;
    release();
    await settled;
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.supervisor.status().bucketProblem).toMatchObject({ reason: "access_denied" });
  });

  it("starts a new read once one has waited five minutes without an answer", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    const held: (() => void)[] = [];
    let holding = true;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && holding) {
        await new Promise<void>((resolve) => held.push(resolve));
      }
      return list(prefix);
    };
    h.commit();
    h.clock.advance(1_000);
    h.store.upload(l0(h.generation, 2));
    for (let tick = 0; tick < 5; tick += 1) await h.clock.next();
    await h.clock.asleep();
    expect(held).toHaveLength(1);
    expect(h.supervisor.status().lagMs).toBeGreaterThan(0);
    await h.clock.next();
    await vi.waitFor(() => expect(held).toHaveLength(2));
    expect(h.logs).toContainEqual({
      level: "warn",
      event: "stream.freshness_unreadable",
      fields: { errorCode: "timeout" },
    });
    // The read given up on answers late: the one that replaced it is still the one in flight.
    held[0]!();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.clock.next();
    await h.clock.asleep();
    expect(held).toHaveLength(2);
    holding = false;
    held[1]!();
    await vi.waitFor(() => expect(h.supervisor.status().lagMs).toBe(0));
  });

  // A bucket that never answers must not hold the tick: the side-file limit is checked there.
  it("does not wait for the freshness read: a bucket that never answers still lets the tick pause at the limit", async () => {
    const h = await streaming();
    h.store.hang = true;
    await h.clock.next(); // this tick starts a freshness read that never returns
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "paused");
  });

  it("reads the bucket once at a time: a tick while a read is still waiting starts no second one", async () => {
    const h = await streaming();
    h.commit();
    const list = h.store.list.bind(h.store);
    let reads = 0;
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/")) {
        reads += 1;
        await answered;
      }
      return list(prefix);
    };
    for (let tick = 0; tick < 3; tick += 1) await h.clock.next();
    await h.clock.asleep();
    expect(reads).toBe(1);
    release();
    await new Promise((resolve) => setImmediate(resolve));
    await h.clock.next();
    await vi.waitFor(() => expect(reads).toBe(2));
  });

  it("stops hearing commits once stopped", async () => {
    const h = await streaming();
    expect(h.listening()).toBe(true);
    await h.supervisor.stop();
    expect(h.listening()).toBe(false);
  });
});

// Addendum 1: a supervisor that has stopped for good is a problem, never "nothing waiting".
describe("freshness once the supervisor has stopped by itself", () => {
  it.each([
    [
      "supervisor_failed",
      async () => {
        const h = await streaming();
        h.failWal();
        await h.clock.until(() => h.supervisor.status().state === "off");
        return h;
      },
    ],
    [
      "litestream_unavailable",
      async () => {
        const h = await harness({ version: "0.0.0" });
        await h.supervisor.start();
        await vi.waitFor(() => expect(h.supervisor.status().reason).toBe("litestream_unavailable"));
        return h;
      },
    ],
  ])("keeps reading a growing lag after commits when off with %s", async (reason, reach) => {
    const h = await reach();
    expect(h.supervisor.status().reason).toBe(reason);
    h.commit();
    h.clock.advance(5 * MINUTE);
    expect(h.supervisor.status().lagMs).toBe(5 * MINUTE);
    h.clock.advance(10 * MINUTE);
    expect(h.supervisor.status().lagMs).toBe(15 * MINUTE);
  });
});

describe("constructed without test seams", () => {
  it("reads off until started", () => {
    const supervisor = new StreamSupervisor({
      litestreamBin: "litestream",
      venueDbPath: "/nowhere/venue.db",
      configDir: "/nowhere/stream",
      bucket: BUCKET,
      streamKey: STREAM_KEY,
      streamId: VENUE,
      nodeId: NODE,
      term: 0,
      sign: async () => "",
      foldBack: async () => ({ reclaimed: true }),
      walBytes: async () => 0,
      walLimitBytes: LIMIT,
      now: () => new Date(START),
      log: () => {},
      onCommit: () => () => {},
      sentPointers: new SentPointers(),
    });
    expect(supervisor.status()).toEqual({
      state: "off",
      generation: null,
      reason: null,
      stateSince: new Date(START).toISOString(),
      bucketProblem: null,
      lagMs: 0,
      lastConfirmedUploadAt: null,
    });
  });
});

describe("a refusal the bucket answered is logged with its HTTP status", () => {
  const refused = (operation: BucketOperation, key: string, status: number | null) =>
    new AppError("backup.stream_request_failed", { operation, key, status, name: "Refused" });
  const firstGeneration = generationName(2, NODE, new Date(START));

  it.each([403, 500])("a question during the pause answered %i", async (status) => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let questions = 0;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        questions += 1;
        if (questions === 1) throw refused("list", prefix, status);
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "streaming" && questions > 1);
    expect(h.logs.filter((line) => line.event === "stream.pause_check_failed")).toEqual([
      {
        level: "warn",
        event: "stream.pause_check_failed",
        fields: { errorCode: "backup.stream_request_failed", status, errorName: "other" },
      },
    ]);
  });

  it("a question during the pause that got no answer says nothing more than its code", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let questions = 0;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        questions += 1;
        if (questions === 1) throw refused("list", prefix, null);
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "streaming" && questions > 1);
    expect(h.logs.filter((line) => line.event === "stream.pause_check_failed")).toEqual([
      {
        level: "warn",
        event: "stream.pause_check_failed",
        fields: { errorCode: "backup.stream_request_failed" },
      },
    ]);
  });

  it("a status that is not a number is left off the line", async () => {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let questions = 0;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        questions += 1;
        if (questions === 1) throw refused("list", prefix, "403" as never);
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "streaming" && questions > 1);
    expect(h.logs.filter((line) => line.event === "stream.pause_check_failed")).toEqual([
      {
        level: "warn",
        event: "stream.pause_check_failed",
        fields: { errorCode: "backup.stream_request_failed" },
      },
    ]);
  });

  it("a refusal carrying status 200, as a file refused inside a batch delete does, is logged with it", async () => {
    const h = await streaming();
    const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
    h.store.upload(fullCopyOf(old), new Date(Date.parse(START) - 8 * DAY));
    h.store.failNext({
      operation: "delete",
      key: fullCopyOf(old),
      error: refused("delete", fullCopyOf(old), 200),
    });
    h.clock.advance(8 * DAY);
    await h.clock.next(); // the streaming tick
    await vi.waitFor(() =>
      expect(h.logs).toContainEqual({
        level: "warn",
        event: "stream.prune_failed",
        fields: { errorCode: "backup.stream_request_failed", status: 200, errorName: "other" },
      }),
    );
    expect(h.store.has(fullCopyOf(old))).toBe(true);
  });

  it("an opening the bucket refuses", async () => {
    const h = await harness();
    h.store.failNext({
      operation: "put",
      key: markerOf(firstGeneration),
      error: refused("put", markerOf(firstGeneration), 500),
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.logs).toContainEqual({
      level: "warn",
      event: "stream.open_failed",
      fields: { errorCode: "backup.stream_request_failed", status: 500, errorName: "other" },
    });
  });

  it("a listing refused while waiting for the full copy", async () => {
    const h = await harness();
    const prefix = generationPrefix(firstGeneration);
    h.store.failNext({ operation: "list", key: prefix, error: refused("list", prefix, 503) });
    await h.supervisor.start();
    await h.clock.until(() => h.logs.some((line) => line.event === "stream.list_failed"));
    expect(h.logs.find((line) => line.event === "stream.list_failed")?.fields).toEqual({
      errorCode: "backup.stream_request_failed",
      status: 503,
      errorName: "other",
    });
  });

  it("a pointer write the bucket refuses", async () => {
    const h = await harness();
    h.store.failNext({
      operation: "put",
      key: pointerKey(),
      error: refused("put", pointerKey(), 403),
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    h.store.upload(fullCopyOf(h.supervisor.status().generation!));
    await h.clock.until(() => h.supervisor.status().state === "streaming");
    expect(h.logs).toContainEqual({
      level: "warn",
      event: "stream.pointer_write_failed",
      fields: { errorCode: "backup.stream_request_failed", status: 403, errorName: "other" },
    });
  });

  it("a marker listing the bucket refuses", async () => {
    const h = await harness();
    h.store.failNext({
      operation: "list",
      key: markerOf(firstGeneration),
      error: refused("list", markerOf(firstGeneration), 500),
    });
    await h.supervisor.start();
    await h.clock.until(() => h.litestream.running() !== undefined);
    expect(h.logs).toContainEqual({
      level: "warn",
      event: "stream.freshness_unreadable",
      fields: { errorCode: "backup.stream_request_failed", status: 500, errorName: "other" },
    });
  });

  it("a freshness read the bucket refuses", async () => {
    const h = await streaming();
    h.store.denied = true;
    h.commit();
    await h.clock.next();
    await vi.waitFor(() =>
      expect(h.logs).toContainEqual({
        level: "warn",
        event: "stream.freshness_unreadable",
        fields: {
          errorCode: "backup.stream_request_failed",
          status: 403,
          errorName: "AccessDenied",
        },
      }),
    );
  });
});

describe("a refusal the bucket answered names its error, from a fixed list only", () => {
  const refusedAs = (
    operation: BucketOperation,
    key: string,
    status: number | null,
    name: string,
  ) => new AppError("backup.stream_request_failed", { operation, key, status, name });

  async function pauseCheckRefused(status: number | null, name: string) {
    const h = await streaming();
    const list = h.store.list.bind(h.store);
    let questions = 0;
    h.store.list = async (prefix) => {
      if (prefix.endsWith("/0000/") && h.supervisor.status().state === "paused") {
        questions += 1;
        if (questions === 1) throw refusedAs("list", prefix, status, name);
      }
      return list(prefix);
    };
    h.setWal(LIMIT);
    await h.clock.until(() => h.supervisor.status().state === "streaming" && questions > 1);
    return h.logs.filter((line) => line.event === "stream.pause_check_failed");
  }

  it.each(["AccessDenied", "ConditionalRequestConflict", "MissingETag"])(
    "a name on the list goes on the line: %s",
    async (name) => {
      expect(await pauseCheckRefused(403, name)).toEqual([
        {
          level: "warn",
          event: "stream.pause_check_failed",
          fields: { errorCode: "backup.stream_request_failed", status: 403, errorName: name },
        },
      ]);
    },
  );

  it.each([
    "SomeNewError",
    "<img src=x onerror=alert(1)>",
    "AKIAIOSFODNN7EXAMPLE wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    "constructor",
    "accessdenied",
  ])("a name not on the list shows only the placeholder: %s", async (name) => {
    expect(await pauseCheckRefused(403, name)).toEqual([
      {
        level: "warn",
        event: "stream.pause_check_failed",
        fields: { errorCode: "backup.stream_request_failed", status: 403, errorName: "other" },
      },
    ]);
  });

  it("a refusal that got no answer carries no name, even one on the list", async () => {
    expect(await pauseCheckRefused(null, "AccessDenied")).toEqual([
      {
        level: "warn",
        event: "stream.pause_check_failed",
        fields: { errorCode: "backup.stream_request_failed" },
      },
    ]);
  });

  it.each(["AccessDenied", "IncompleteDeleteResult"])(
    "a file refused inside a batch delete the bucket answered 200 names that file's error: %s",
    async (name) => {
      const h = await streaming();
      const old = generationName(1, "node-old", new Date(Date.parse(START) - 9 * DAY));
      h.store.upload(fullCopyOf(old), new Date(Date.parse(START) - 8 * DAY));
      h.store.failNext({
        operation: "delete",
        key: fullCopyOf(old),
        error: refusedAs("delete", fullCopyOf(old), 200, name),
      });
      h.clock.advance(8 * DAY);
      await h.clock.next(); // the streaming tick
      await vi.waitFor(() =>
        expect(h.logs).toContainEqual({
          level: "warn",
          event: "stream.prune_failed",
          fields: { errorCode: "backup.stream_request_failed", status: 200, errorName: name },
        }),
      );
    },
  );
});
