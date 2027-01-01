import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import {
  CLOUD_CONNECTION_FILE,
  CLOUD_EMERGENCY_SPARE_FILE,
  SPARE_FOLLOW_DIR,
  VENUE_FILE,
} from "@waitron/store";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  deletePairLinkTx,
  loadKeyRing,
  makeMasterKey,
  sealNodeSigningKeyTx,
  writePairLinkTx,
} from "@waitron/credentials";
import {
  CORE_MIGRATIONS,
  nodes,
  readCloudVenueId,
  readNodeMembership,
  withNodeTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { signEnvelope, verifyEnvelope } from "@waitron/handover";
import { endorseKey, generateNodeKeyPair, signDocumentBody } from "@waitron/membership";
import { NODE_MIGRATIONS, pinPrimaryKeyTx } from "@waitron/node-db";
import {
  generationName,
  signPointer,
  type FollowArgs,
  type FollowProgress,
  type Follower,
} from "@waitron/stream";
import { createMemoryObjectStore } from "@waitron/stream/testing/memory-store.js";
import { emergencyReply } from "../test/cloud-emergency-fixture.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { caCertPath } from "./box-secrets.js";
import { createTurns } from "./backup-turns.js";
import { bootCloud, createCloudBootConnection } from "./cloud-boot-connection.js";
import { createCloudConnection } from "./cloud-client.js";
import { emergencySpareFromReply, emergencySpareReader } from "./cloud-emergency-spare.js";
import { diskKeyId } from "./disk-root.js";
import { mountPeerStatusApi, type PeerStatusBody } from "./peer-status-api.js";
import { startSpareFollow } from "./spare-follow.js";
import { mintMasterKey } from "./testing/master-key.js";
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const main = { nodeId: randomUUID(), ...generateNodeKeyPair() },
  spare = { nodeId: randomUUID(), ...generateNodeKeyPair() };
const generation = generationName(1, main.nodeId, new Date("2026-11-14T12:00:00Z"));
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });
let dir: string;
let running: ReturnType<typeof startSpareFollow> | undefined;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "waitron-spare-follow-"));
});
afterEach(async () => {
  await running?.stop();
  running = undefined;
  await rm(dir, { recursive: true, force: true });
});
const progress: FollowProgress = {
  generation,
  state: "following",
  appliedTXID: "0000000000000002",
  uploadedTXID: "0000000000000002",
  lagMs: 0,
  lastAppliedAt: "2026-11-14T12:01:00.000Z",
};
async function setup(role: "serves" | "streams") {
  const own = role === "serves" ? spare : main,
    peer = role === "serves" ? main : spare;
  await withNodeTransaction(suite.node, async (tx) => {
    await sealNodeSigningKeyTx(tx, ring, own.nodeId, own.privateKey);
    await writePairLinkTx(tx, ring, own.nodeId, {
      role,
      state: role === "serves" ? "copied" : "streaming",
      peerNodeId: peer.nodeId,
      peerPublicKey: peer.publicKey,
      storeUrl: "https://spare:7443",
      venueId: "venue-1",
      accessKeyId: "access",
      secretAccessKey: "secret",
    });
    await pinPrimaryKeyTx(tx, spare.nodeId, {
      primaryNodeId: main.nodeId,
      publicKey: main.publicKey,
    });
  });
  const body = {
    term: 1,
    nodes: [
      { nodeId: main.nodeId, contactUrl: "https://main", standing: "serving-primary" as const },
      { nodeId: spare.nodeId, contactUrl: "https://spare", standing: "serving-secondary" as const },
    ],
  };
  await writeNodeMembership(suite.db, {
    body,
    signerNodeId: main.nodeId,
    signature: signDocumentBody(body, main.privateKey),
    endorsements: [],
  });
  return {
    db: suite.db,
    node: suite.node,
    ring,
    nodeId: own.nodeId,
    stateDir: dir,
    litestreamBin: "litestream",
    now: () => new Date("2026-11-14T12:02:00Z"),
    readRecoveryKey: async () => "recovery-key-long-enough",
    log: vi.fn(),
    intervalMs: 5,
  };
}
it("keeps the mirror's nominated keys across restarts and withholds them after independent pairing begins", async () => {
  const deps = await setup("serves");
  const origin = "https://cloud.example.test";
  const venueId = randomUUID();
  const binding = {
    origin,
    venueId,
    sourceInstallationId: randomUUID(),
    sourceNodeId: main.nodeId,
    nodeId: spare.nodeId,
  };
  const tunnelControlDir = join(dir, "tunnel");
  const tunnelKey = randomBytes(32).toString("base64");
  await mkdir(tunnelControlDir);
  await writeFile(join(tunnelControlDir, "public-key"), tunnelKey);
  let isMirror = true;
  let leaveMirrorDuringRead = false;
  let copyUnavailable = false;
  const readVenueId = async () => {
    if (leaveMirrorDuringRead) isMirror = false;
    return venueId;
  };
  const read = () =>
    emergencySpareReader(
      deps,
      { stateDir: dir, tunnelControlDir },
      createCloudConnection({
        stateDir: dir,
        origin,
        environment: "test",
        readVenueId,
        readVenueName: async () => "Test venue",
        recordVenueId: async () => {},
        forgetVenueId: async () => {},
      }),
      () => isMirror,
      { readCloudVenueId: async () => (copyUnavailable ? undefined : readVenueId()) },
    )!(binding, main.nodeId);
  const first = await read();
  expect(first).toEqual({
    ...binding,
    successorCloudPublicKey: expect.any(String),
    successorTunnelPublicKey: tunnelKey,
  });
  expect(await read()).toEqual(first);
  const nominationFile = join(dir, CLOUD_EMERGENCY_SPARE_FILE);
  const staged = JSON.parse(await readFile(nominationFile, "utf8"));
  await writeFile(
    nominationFile,
    JSON.stringify({ ...staged, refused: true, operationId: randomUUID() }),
  );
  expect(await read()).toEqual(first);
  expect(JSON.parse(await readFile(nominationFile, "utf8"))).toEqual(staged);

  const connectionFile = join(dir, CLOUD_CONNECTION_FILE);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  await mkdir(dirname(connectionFile), { recursive: true });
  await writeFile(
    connectionFile,
    JSON.stringify({
      version: 4,
      origin,
      privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
      publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
    }),
    { mode: 0o600 },
  );
  expect(await read()).toBeUndefined();

  await rm(connectionFile);
  leaveMirrorDuringRead = true;
  expect(await read()).toBeUndefined();

  isMirror = true;
  copyUnavailable = true;
  await withNodeTransaction(deps.node, (tx) => deletePairLinkTx(tx, spare.nodeId));
  await expect(read()).resolves.toBeUndefined();
});

async function mirrorReader(isMirror: () => boolean = () => true) {
  const deps = await setup("serves");
  const origin = "https://cloud.example.test";
  const venueId = randomUUID();
  const tunnelControlDir = join(dir, "tunnel");
  await mkdir(tunnelControlDir);
  await writeFile(join(tunnelControlDir, "public-key"), randomBytes(32).toString("base64"));
  const reader = emergencySpareReader(
    deps,
    { stateDir: dir, tunnelControlDir },
    createCloudConnection({
      stateDir: dir,
      origin,
      environment: "test",
      readVenueId: async () => venueId,
      readVenueName: async () => "Test venue",
      recordVenueId: async () => {},
      forgetVenueId: async () => {},
    }),
    isMirror,
    { readCloudVenueId: async () => venueId },
  )!;
  const binding = {
    origin,
    venueId,
    sourceInstallationId: randomUUID(),
    sourceNodeId: main.nodeId,
    nodeId: spare.nodeId,
  };
  return { reader, binding, nominationFile: join(dir, CLOUD_EMERGENCY_SPARE_FILE) };
}

it("names no keys for another box's spare, another signer or another Cloud, nor once it stops being the mirror", async () => {
  let isMirror = true;
  const { reader, binding, nominationFile } = await mirrorReader(() => isMirror);
  const other = randomUUID();
  expect(await reader({ ...binding, nodeId: other }, main.nodeId)).toBeUndefined();
  expect(await reader(binding, other)).toBeUndefined();
  expect(
    await reader({ ...binding, origin: "https://other-cloud.example.test" }, main.nodeId),
  ).toBeUndefined();
  isMirror = false;
  expect(await reader(binding, main.nodeId)).toBeUndefined();
  await expect(readFile(nominationFile)).rejects.toMatchObject({ code: "ENOENT" });
  isMirror = true;
  expect(await reader(binding, main.nodeId)).toMatchObject(binding);
});

it.skipIf(process.getuid?.() === 0)(
  "fails the answer rather than replacing staged keys it may not read",
  async () => {
    const { reader, binding, nominationFile } = await mirrorReader();
    await reader(binding, main.nodeId);
    const staged = await readFile(nominationFile, "utf8");
    await chmod(nominationFile, 0o000);
    await expect(reader(binding, main.nodeId)).rejects.toMatchObject({ code: "EACCES" });
    await chmod(nominationFile, 0o600);
    expect(await readFile(nominationFile, "utf8")).toBe(staged);
  },
);

it("saves and renews only the live Cloud pair", async () => {
  const deps = await setup("streams");
  const f = await installationFixture(undefined, {
    remoteAccess: () => ({ state: "ready", configuration: {} }),
  });
  onTestFinished(f.close);
  await f.client.refresh();
  const held = (await readNodeMembership(deps.db))!;
  await writeNodeMembership(deps.db, {
    ...held,
    endorsements: [endorseKey(spare.nodeId, spare.publicKey, main.nodeId, main.privateKey)],
  });
  const cloud = createCloudBootConnection(
    {
      stateDir: f.stateDir,
      managementOrigin: f.options.origin,
      tunnelControlDir: dir,
      environment: "preproduction",
    },
    f.options.origin,
    f.options,
    undefined,
    undefined,
    deps,
    deps,
    () => true,
  )!;
  const binding = {
    ...(await cloud.emergencySpareSource())!,
    sourceNodeId: main.nodeId,
    nodeId: spare.nodeId,
  };
  const nomination = {
    sourceNodeId: main.nodeId,
    nodeId: spare.nodeId,
    localPublicKey: spare.publicKey,
    cloudPublicKey: generateKeyPairSync("ed25519")
      .publicKey.export({ format: "der", type: "spki" })
      .toString("base64url"),
    tunnelPublicKey: randomBytes(32).toString("base64"),
  };
  const saved = async () =>
    JSON.parse(await readFile(join(f.stateDir, CLOUD_CONNECTION_FILE), "utf8"));
  await cloud.rememberEmergencySpare(binding, { ...nomination, localPublicKey: main.publicKey });
  expect((await saved()).emergencySpare).toBeUndefined();
  const ca = caCertPath(dir);
  await mkdir(dirname(ca), { recursive: true });
  await writeFile(ca, "fixture authority");
  let replyVenue: string = randomUUID();
  running = startSpareFollow({
    ...deps,
    mirror: false,
    cloud,
    readStream: () => ({ state: "streaming", generation }),
    ask: async (_peer, requested) => {
      expect(requested).toEqual(binding);
      return {
        follow: progress,
        emergencySpare: {
          ...binding,
          venueId: replyVenue,
          successorCloudPublicKey: nomination.cloudPublicKey,
          successorTunnelPublicKey: nomination.tunnelPublicKey,
        },
      };
    },
  });
  await vi.waitFor(async () =>
    expect(await running!.status()).toMatchObject({ state: "following" }),
  );
  expect((await saved()).emergencySpare).toBeUndefined();
  replyVenue = binding.venueId;
  await vi.waitFor(async () => expect((await saved()).emergencySpare).toEqual(nomination));
  await running.stop();
  const now = Date.now(),
    clock = vi.spyOn(Date, "now").mockReturnValue(now + 55 * 60000);
  onTestFinished(() => clock.mockRestore());
  await cloud.refresh();
  const lastRenewal = () => f.requests.filter((v) => v[2] === "renew").at(-1)?.[7];
  expect(lastRenewal()).toEqual(JSON.stringify({ emergencySpare: nomination }));
  await withNodeTransaction(deps.node, (tx) => deletePairLinkTx(tx, main.nodeId));
  clock.mockReturnValue(now + 110 * 60000);
  await cloud.refresh();
  expect(lastRenewal()).toBe("{}");
});

/** The list the spare signs when it takes over. */
function spareTookOver() {
  const body = {
    term: 2,
    nodes: [
      { nodeId: main.nodeId, contactUrl: "https://main", standing: "sell-only" as const },
      { nodeId: spare.nodeId, contactUrl: "https://spare", standing: "serving-primary" as const },
    ],
  };
  return {
    body,
    signerNodeId: spare.nodeId,
    signature: signDocumentBody(body, spare.privateKey),
    endorsements: [endorseKey(spare.nodeId, spare.publicKey, main.nodeId, main.privateKey)],
  };
}

/** A main box whose saved Cloud connection names its paired spare. */
async function mainNamingItsSpare(options: Parameters<typeof installationFixture>[1]) {
  const deps = await setup("streams");
  const held = (await readNodeMembership(deps.db))!;
  await writeNodeMembership(deps.db, {
    ...held,
    endorsements: [endorseKey(spare.nodeId, spare.publicKey, main.nodeId, main.privateKey)],
  });
  await deps.db.insert(nodes).values({ id: main.nodeId, name: "Main", publicKey: main.publicKey });
  const f = await installationFixture(undefined, {
    remoteAccess: () => ({ state: "ready", configuration: {} }),
    ...options,
  });
  onTestFinished(f.close);
  await f.client.refresh();
  const file = join(f.stateDir, CLOUD_CONNECTION_FILE);
  const emergencySpare = {
    sourceNodeId: main.nodeId,
    nodeId: spare.nodeId,
    localPublicKey: spare.publicKey,
    cloudPublicKey: generateKeyPairSync("ed25519")
      .publicKey.export({ format: "der", type: "spki" })
      .toString("base64url"),
    tunnelPublicKey: randomBytes(32).toString("base64"),
  };
  await writeFile(
    file,
    JSON.stringify({
      ...JSON.parse(await readFile(file, "utf8")),
      remoteAccessEnabled: true,
      emergencySpare,
    }),
  );
  return { deps, f, file, named: JSON.stringify({ emergencySpare }) };
}

describe.each(["test", "production"] as const)("safe mode's Cloud check (%s)", (environment) => {
  async function safeMode(declineEmergencySpare = false) {
    const box = await mainNamingItsSpare({
      environment,
      declineEmergencySpare,
      startupRenewal: true,
    });
    const { deps, f, file } = box;
    const stepDown = vi.fn(async () => ({ restarting: true as const, replayed: false }));
    const { takeover } = bootCloud(
      true,
      {
        stateDir: f.stateDir,
        managementOrigin: f.options.origin,
        tunnelControlDir: dir,
        environment: environment === "production" ? "production" : "preproduction",
      },
      f.options.origin,
      f.options,
      undefined,
      undefined,
      deps,
      { ...deps, stepDown, selling: () => true },
      () => true,
      {
        stopReplaced: async () => {},
        reconnectStream: async () => {},
        turns: createTurns(),
        reload: async () => {},
      },
    );
    return {
      ...box,
      stepDown,
      async check() {
        const before = await readFile(file, "utf8");
        const sent = f.requests.length;
        await takeover!.pass({ signal: new AbortController().signal } as never);
        expect(await readFile(file, "utf8")).toBe(before);
        return f.requests.slice(sent).map((request) => [request[2], request[7]]);
      },
    };
  }

  it("names the saved spare", async () => {
    const { check, named } = await safeMode();
    expect(await check()).toEqual([["renew", named]]);
  });

  it("names no spare that is no longer paired", async () => {
    const { check, deps } = await safeMode();
    await withNodeTransaction(deps.node, (tx) => deletePairLinkTx(tx, main.nodeId));
    expect(await check()).toEqual([["renew", "{}"]]);
  });

  it("asks again without the spare when Cloud refuses the name, and stops on the list it gets", async () => {
    const { check, named, f, stepDown } = await safeMode(true);
    f.revoke(Buffer.from(JSON.stringify(spareTookOver())).toString("base64url"));
    expect(await check()).toEqual([
      ["renew", named],
      ["renew", "{}"],
    ]);
    expect(stepDown).toHaveBeenCalledExactlyOnceWith({
      kind: "superseded",
      successorNodeId: spare.nodeId,
      membershipTerm: 2,
    });
  });
});

it("a start-up check that cannot judge the saved spare names none", async () => {
  const { f, file } = await mainNamingItsSpare({ environment: "production", startupRenewal: true });
  const before = await readFile(file, "utf8");
  await createCloudConnection(f.options).startupReplacement(new AbortController().signal);
  expect([f.requests.at(-1)![2], f.requests.at(-1)![7]]).toEqual(["renew", "{}"]);
  expect(await readFile(file, "utf8")).toBe(before);
});

it("logs Cloud's refusal of the named spare, then holds the chart Cloud sends when it hands the venue on", async () => {
  const { deps, f } = await mainNamingItsSpare({ declineEmergencySpare: true });
  const cloud = createCloudBootConnection(
    {
      stateDir: f.stateDir,
      managementOrigin: f.options.origin,
      tunnelControlDir: dir,
      environment: "preproduction",
    },
    f.options.origin,
    f.options,
    undefined,
    undefined,
    deps,
    deps,
    () => true,
  )!;
  const now = Date.now(),
    clock = vi.spyOn(Date, "now").mockReturnValue(now + 55 * 60000);
  onTestFinished(() => clock.mockRestore());
  await cloud.refresh();
  expect(deps.log).toHaveBeenCalledWith("info", "cloud.emergency_spare_refused", {});
  const fencing = spareTookOver();
  f.revoke(Buffer.from(JSON.stringify(fencing)).toString("base64url"));
  clock.mockReturnValue(now + 110 * 60000);
  await cloud.refresh();
  expect(deps.log).not.toHaveBeenCalledWith(
    "warn",
    "cloud.emergency_chart_refused",
    expect.anything(),
  );
  expect(await readNodeMembership(deps.db)).toEqual(fencing);
});

it.skipIf(process.getuid?.() === 0)(
  "logs a Cloud emergency read whose hints the box may not save",
  async () => {
    const deps = await setup("streams");
    const f = await installationFixture(undefined, {
      emergency: async (_v, saved, _q, res) => {
        const { installationId, venueId } = (
          saved.view as { registration: { installationId: string; venueId: string } }
        ).registration;
        res.end(JSON.stringify(emergencyReply(installationId, venueId, new Date().toISOString())));
      },
    });
    onTestFinished(f.close);
    await f.client.refresh();
    const cloud = createCloudBootConnection(
      {
        stateDir: f.stateDir,
        managementOrigin: f.options.origin,
        tunnelControlDir: dir,
        environment: "preproduction",
      },
      f.options.origin,
      f.options,
      undefined,
      undefined,
      deps,
      deps,
      () => true,
    )!;
    const folder = join(f.stateDir, "cloud");
    await chmod(folder, 0o500);
    onTestFinished(() => chmod(folder, 0o700));
    await expect(cloud.emergency("https://staff.test")).resolves.toMatchObject({
      emergency: { open: true },
    });
    expect(deps.log).toHaveBeenCalledWith("warn", "cloud.emergency_state_failed", {
      errorCode: "unknown",
      errno: "EACCES",
    });
  },
);

it("resumes a Cloud sign-in published on this box only while it is primary", async () => {
  const deps = await setup("streams");
  const key = generateKeyPairSync("ed25519");
  const origin = "https://127.0.0.1:9";
  const token = () => randomBytes(32).toString("base64url");
  await mkdir(join(dir, "cloud"), { mode: 0o700 });
  await writeFile(
    join(dir, CLOUD_CONNECTION_FILE),
    JSON.stringify({
      version: 4,
      origin,
      privateKey: key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
      publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
      attempt: {
        kind: "setup",
        tab: randomUUID(),
        session: randomBytes(32).toString("hex"),
        requestId: randomUUID(),
        state: token(),
        verifier: token(),
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        phase: "account_bound",
        publishedNodeId: deps.nodeId,
      },
    }),
    { mode: 0o600 },
  );
  let primary = false;
  const cloud = createCloudBootConnection(
    { stateDir: dir, managementOrigin: origin, environment: "preproduction" },
    origin,
    {
      readVenueId: async () => null,
      readVenueName: async () => "Test venue",
      recordVenueId: async () => {},
      forgetVenueId: async () => {},
    },
    {
      callback: "https://box.waitron.test/cloud/pairing/callback",
      readProfile: async () => {
        throw new Error("not asked");
      },
    },
    undefined,
    deps,
    deps,
    () => primary,
  )!;
  await expect(cloud.refresh()).resolves.toMatchObject({ state: "not_connected" });
  primary = true;
  await expect(cloud.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
});

const pairings = [
  ["preproduction", "ready"],
  ["production", "ready"],
  ["production", "unconfigured"],
] as const;
it.each(pairings)("nominates a joined spare once paired (%s, %s)", async (environment, state) => {
  const deps = await setup("serves");
  await seedVenue(suite.db, { name: "Dining room", invoiceLocales: ["es-ES"] });
  const f = await installationFixture(undefined, {
    environment: environment === "production" ? "production" : "test",
    remoteAccess: () => ({ state, configuration: {} }),
  });
  onTestFinished(f.close);
  await f.client.refresh();
  await f.client.setRemoteAccess(state === "ready", async () => {});
  const origin = f.options.origin;
  const primary = await setup("streams");
  const held = (await readNodeMembership(primary.db))!;
  await writeNodeMembership(primary.db, {
    ...held,
    endorsements: [endorseKey(spare.nodeId, spare.publicKey, main.nodeId, main.privateKey)],
  });
  const cloud = createCloudBootConnection(
    {
      stateDir: f.stateDir,
      managementOrigin: origin,
      tunnelControlDir: join(dir, "primary-tunnel"),
      environment,
    },
    origin,
    f.options,
    undefined,
    undefined,
    primary,
    primary,
    () => true,
  )!;
  const binding = {
    ...(await cloud.emergencySpareSource())!,
    sourceNodeId: main.nodeId,
    nodeId: spare.nodeId,
  };
  const tunnelKey = randomBytes(32).toString("base64");
  await writeFile(join(dir, "public-key"), tunnelKey);
  const store = createMemoryObjectStore();
  const pointer = signPointer(
    {
      streamId: "venue-1",
      term: 1,
      nodeId: main.nodeId,
      generation,
      writtenAt: "2026-11-14T12:00:00.000Z",
    },
    main.privateKey,
  );
  await store.put("current.json", new TextEncoder().encode(JSON.stringify(pointer)));
  const follower = (running = startSpareFollow({
    ...deps,
    mirror: true,
    intervalMs: 1000,
    store: { loopbackUrl: "http://127.0.0.1:9000", stop: async () => {} },
    openStore: () => store,
    follow: async ({ outPath }) => {
      suite.db.run(sql`vacuum into ${outPath}`);
      return { exit: () => null, read: async () => progress, stop: async () => {} };
    },
  }));
  await vi.waitFor(() => expect(follower.progress()).toEqual(progress));
  const mirrorCloud = createCloudConnection({
    ...f.options,
    origin,
    stateDir: dir,
    readVenueId: () => readCloudVenueId(suite.db),
  });
  const app = new Hono();
  mountPeerStatusApi(
    app,
    {
      ...deps,
      readFollow: follower.progress,
      readEmergencySpare: emergencySpareReader(
        deps,
        { stateDir: dir, tunnelControlDir: dir },
        mirrorCloud,
        () => true,
        follower,
      ),
    },
    deps.log,
  );
  const ask = async () => {
    const nonce = randomUUID();
    const query = { ...binding, purpose: "cloud-emergency-spare", nonce, atMs: Date.now() };
    const response = await app.request("/api/node/peer-status", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signEnvelope("query", query, main)),
    });
    expect(response.status).toBe(200);
    const signed = verifyEnvelope<PeerStatusBody>(await response.json(), "status", (id) =>
      id === spare.nodeId ? spare.publicKey : undefined,
    );
    expect(signed).toMatchObject({ valid: true, body: { nonce } });
    if (!signed.valid) throw new Error("Unsigned spare status");
    return signed.body;
  };
  expect(await readCloudVenueId(suite.db)).toBeNull();
  expect((await ask()).emergencySpare).toBeNull();
  const writer = new DatabaseSync(join(dir, SPARE_FOLLOW_DIR, VENUE_FILE));
  try {
    const writeVenueId = (id: string) =>
      writer
        .prepare(
          "update settings set doc = json_set(doc, '$.cloudVenueId', ?) where module = 'venue'",
        )
        .run(id);
    writeVenueId(binding.venueId);
    expect(await readCloudVenueId(suite.db)).toBeNull();
    const { emergencySpare } = await ask();
    expect(emergencySpare).toEqual({
      ...binding,
      successorCloudPublicKey: expect.any(String),
      successorTunnelPublicKey: tunnelKey,
    });
    const nomination = emergencySpareFromReply(binding, emergencySpare, spare.publicKey);
    await cloud.rememberEmergencySpare(binding, nomination);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 55 * 60000);
    onTestFinished(() => clock.mockRestore());
    await cloud.refresh();
    expect(f.requests.filter((v) => v[2] === "renew").at(-1)?.[7]).toEqual(
      JSON.stringify({
        emergencySpare: {
          sourceNodeId: main.nodeId,
          nodeId: spare.nodeId,
          localPublicKey: spare.publicKey,
          cloudPublicKey: emergencySpare?.successorCloudPublicKey,
          tunnelPublicKey: tunnelKey,
        },
      }),
    );
    writeVenueId(randomUUID());
    expect((await ask()).emergencySpare).toBeNull();
    writer.exec("begin exclusive");
    const locked = await ask();
    expect(locked).not.toHaveProperty("emergencySpare");
    expect(locked.follow).toMatchObject(progress);
    expect(deps.log).toHaveBeenCalledWith("warn", "cloud.emergency_spare_read_failed", {
      errorCode: "cloud.emergency_spare_copy_unavailable",
    });
  } finally {
    writer.close();
  }
});

describe("spare following", () => {
  it("follows only a pinned signed generation into scratch and stops before replacing it", async () => {
    const deps = await setup("serves");
    const copiedKey = makeMasterKey();
    await mintMasterKey(suite.db, { bytes: copiedKey });
    const store = createMemoryObjectStore();
    const events: string[] = [];
    let observation: FollowProgress["state"] = "following";
    let exited: { exitCode: number | null; category: string } | null = null;
    const follow = vi.fn(async (args: FollowArgs) => {
      events.push(`start ${args.generation}`);
      suite.db.run(sql`vacuum into ${args.outPath}`);
      exited = null;
      return {
        exit: () => exited,
        read: async () => ({
          ...progress,
          generation: args.generation,
          state: observation,
          lagMs: observation === "unknown" ? null : 0,
        }),
        stop: async () => {
          events.push(`stop ${args.generation}`);
        },
      } satisfies Follower;
    });
    const pointer = async (gen: string, privateKey = main.privateKey) =>
      store.put(
        "current.json",
        new TextEncoder().encode(
          JSON.stringify(
            signPointer(
              {
                streamId: "venue-1",
                term: 1,
                nodeId: main.nodeId,
                generation: gen,
                writtenAt: "2026-11-14T12:00:00.000Z",
              },
              privateKey,
            ),
          ),
        ),
      );
    await pointer(generation, spare.privateKey);
    running = startSpareFollow({
      ...deps,
      mirror: true,
      store: { loopbackUrl: "http://127.0.0.1:9000", stop: async () => {} },
      openStore: () => store,
      follow,
    });
    await vi.waitFor(() => expect(deps.log).toHaveBeenCalled());
    expect(follow).not.toHaveBeenCalled();
    expect(running.progress()).toBeNull();
    await pointer(generation);
    await vi.waitFor(() => expect(running!.progress()).toEqual(progress));
    expect(follow.mock.calls[0]![0].outPath).toBe(join(dir, SPARE_FOLLOW_DIR, VENUE_FILE));
    await mintMasterKey(suite.db);
    await expect(running.readDiskKeyId()).resolves.toBe(diskKeyId(copiedKey));
    const writer = new DatabaseSync(join(dir, SPARE_FOLLOW_DIR, VENUE_FILE));
    try {
      writer.exec("begin exclusive");
      await expect(running.readDiskKeyId()).resolves.toBeUndefined();
    } finally {
      writer.close();
    }
    await expect(running.readDiskKeyId()).resolves.toBe(diskKeyId(copiedKey));
    observation = "unknown";
    await vi.waitFor(() => expect(running!.progress()?.state).toBe("unknown"));
    await expect(running.readDiskKeyId()).resolves.toBeUndefined();
    expect(events).toEqual([`start ${generation}`]);
    observation = "following";
    await vi.waitFor(() => expect(running!.progress()?.state).toBe("following"));
    const next = generationName(1, main.nodeId, new Date("2026-11-14T12:00:10Z"));
    await pointer(next);
    await vi.waitFor(() => expect(running!.progress()?.generation).toBe(next));
    expect(events.slice(0, 3)).toEqual([
      `start ${generation}`,
      `stop ${generation}`,
      `start ${next}`,
    ]);
    exited = { exitCode: 1, category: "bucket_refused" };
    await vi.waitFor(() =>
      expect(deps.log).toHaveBeenCalledWith("warn", "spare.follow_exited", {
        exitCode: 1,
        category: "bucket_refused",
      }),
    );
    await vi.waitFor(() => expect(follow).toHaveBeenCalledTimes(3));
    let entered = false;
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const originalGet = store.get.bind(store);
    const reading = vi.spyOn(store, "get").mockImplementation(async (...args) => {
      if (args[0] === "current.json") {
        entered = true;
        await held;
      }
      return originalGet(...args);
    });
    let clock: { mockRestore(): void } | undefined;
    try {
      await pointer(next, spare.privateKey);
      await vi.waitFor(() => expect(entered).toBe(true));
      clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 10000);
      await vi.waitFor(() => expect(running!.progress()).toBeNull());
      expect(events.at(-1)).not.toBe(`stop ${next}`);
    } finally {
      release();
      clock?.mockRestore();
      reading.mockRestore();
    }
    await vi.waitFor(() => expect(events.at(-1)).toBe(`stop ${next}`));
    expect(running.progress()).toBeNull();
  });
  it("keeps cached reads off the network and invalidates generation/chart changes or malformed progress", async () => {
    const deps = await setup("streams");
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    onTestFinished(() => clock.mockRestore());
    let stream = { state: "streaming" as const, generation, lagMs: 3200 };
    let answer: unknown = { ...progress, lagMs: 1000 };
    const ask = vi.fn(async () => ({ follow: answer }));
    running = startSpareFollow({ ...deps, mirror: false, readStream: () => stream, ask });
    await vi.waitFor(async () =>
      expect(await running!.status()).toMatchObject({ state: "following", lagMs: 3200 }),
    );
    expect(await running.facts()).toMatchObject({ lagMs: 3200, phase: "upload" });
    stream = { ...stream, lagMs: 0 };
    expect(await running.facts()).toMatchObject({ lagMs: 1000, phase: "apply" });
    const calls = ask.mock.calls.length;
    await running.status();
    await running.status();
    expect(ask).toHaveBeenCalledTimes(calls);
    stream = {
      ...stream,
      generation: generationName(1, main.nodeId, new Date("2026-11-14T12:00:10Z")),
    };
    expect(await running.status()).toMatchObject({ state: "unknown", lagMs: null });
    await vi.waitFor(() => expect(ask.mock.calls.length).toBeGreaterThan(calls));
    expect(await running.status()).toMatchObject({ state: "unknown", lagMs: null });
    stream = { ...stream, generation };
    answer = { ...progress, lagMs: -1 };
    const beforeMalformed = ask.mock.calls.length;
    await vi.waitFor(() => expect(ask.mock.calls.length).toBeGreaterThan(beforeMalformed));
    expect(await running.status()).toMatchObject({ state: "unknown" });
    answer = progress;
    await vi.waitFor(async () =>
      expect(await running!.status()).toMatchObject({ state: "following" }),
    );
    const held = (await readNodeMembership(suite.db))!;
    const body = { ...held.body, term: 2 };
    await writeNodeMembership(suite.db, {
      ...held,
      body,
      signature: signDocumentBody(body, main.privateKey),
    });
    expect(await running.status()).toMatchObject({ state: "unknown" });
    await withNodeTransaction(suite.node, (tx) => deletePairLinkTx(tx, main.nodeId));
    expect(await running.status()).toBeNull();
  });
  it("keeps the spare's last word on its upgrade, whatever its copy is doing", async () => {
    const deps = await setup("streams");
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    onTestFinished(() => clock.mockRestore());
    const upgrade = { version: "1.2.3", finished: true, result: null };
    let answer: { upgrade?: unknown; follow?: unknown } | null = { upgrade };
    const ask = vi.fn(async () => answer);
    const next = async () => {
      const calls = ask.mock.calls.length;
      await vi.waitFor(() => expect(ask.mock.calls.length).toBeGreaterThan(calls + 1));
    };
    let stream = { state: "streaming" as const, generation };
    running = startSpareFollow({ ...deps, mirror: false, readStream: () => stream, ask });
    await next();
    expect(await running.upgrade()).toEqual(upgrade);
    expect(await running.status()).toMatchObject({ state: "unknown" });

    answer = { upgrade: { ...upgrade, finished: "yes" }, follow: progress };
    await next();
    expect(await running.upgrade()).toBeNull();
    expect(await running.status()).toMatchObject({ state: "following" });

    answer = { upgrade };
    await next();
    ask.mockRejectedValue(new Error("no answer"));
    await next();
    expect(await running.upgrade()).toBeNull();
    ask.mockImplementation(async () => answer);
    await next();
    const calls = ask.mock.calls.length;
    let release!: (value: null) => void;
    ask.mockReturnValue(new Promise<null>((resolve) => (release = resolve)));
    await vi.waitFor(() => expect(ask.mock.calls.length).toBeGreaterThan(calls));
    try {
      now = 10;
      expect(await running.upgrade()).toEqual(upgrade);
      stream = { ...stream, generation: generation.replace("120000Z", "120001Z") };
      expect(await running.upgrade()).toBeNull();
      stream = { ...stream, generation };
      now = 11;
      expect(await running.upgrade()).toBeNull();
    } finally {
      release(null);
    }
  });
  it("asks the spare now, and gives no earlier word when it does not answer", async () => {
    const deps = await setup("streams");
    const upgrade = { version: "1.2.3", finished: true, result: null };
    let answer: { upgrade: typeof upgrade; follow?: typeof progress } | null = {
      upgrade,
      follow: progress,
    };
    const ask = vi.fn(async () => answer);
    running = startSpareFollow({
      ...deps,
      intervalMs: 60_000,
      mirror: false,
      readStream: () => ({ state: "streaming" as const, generation }),
      ask,
    });
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    expect(await running.askUpgrade()).toEqual({ upgrade, following: true });
    expect(ask).toHaveBeenCalledTimes(2);
    answer = { upgrade, follow: { ...progress, state: "rebuilding" } };
    expect(await running.askUpgrade()).toEqual({ upgrade, following: false });
    answer = null;
    expect(await running.askUpgrade()).toEqual({ upgrade: null, following: false });
    answer = { upgrade, follow: progress };
    expect(await running.askUpgrade()).toEqual({ upgrade, following: true });
    ask.mockRejectedValue(new Error("no answer"));
    expect(await running.askUpgrade()).toBeNull();
    await running.stop();
    expect(await running.askUpgrade()).toBeNull();
  });
  it("expires cached freshness while one signed ask remains pending", async () => {
    const deps = await setup("streams");
    let wall = new Date("2026-11-14T12:02:00.000Z");
    let now = 0,
      release!: (value: null) => void;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const pending = new Promise<null>((resolve) => {
      release = resolve;
    });
    const ask = vi
      .fn()
      .mockResolvedValueOnce({ follow: { ...progress, clockAt: "2026-11-14T12:00:20.000Z" } })
      .mockReturnValue(pending);
    try {
      running = startSpareFollow({
        ...deps,
        now: () => wall,
        mirror: false,
        readStream: () => ({ state: "streaming", generation, lagMs: 0 }),
        ask,
      });
      await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
      now = 10;
      wall = new Date("2026-11-14T12:03:00.000Z");
      expect((await running.facts())?.clock).toEqual({
        boxAt: "2026-11-14T12:02:00.000Z",
        peerAt: "2026-11-14T12:00:20.000Z",
      });
      expect(await running.status()).toMatchObject({ state: "following" });
      now = 11;
      expect((await running.facts())?.clock).toBeNull();
      expect(await running.status()).toMatchObject({ state: "unknown", lagMs: null });
      expect(ask).toHaveBeenCalledTimes(2);
    } finally {
      release(null);
      await running?.stop();
      clock.mockRestore();
    }
  });
  describe("stopForSwitch", () => {
    async function following(
      next: () => Partial<FollowProgress>,
      exitOnStop: { exitCode: number | null; category: string } = { exitCode: 0, category: "ok" },
      readMs = 0,
    ) {
      const deps = await setup("serves");
      const store = createMemoryObjectStore();
      await store.put(
        "current.json",
        new TextEncoder().encode(
          JSON.stringify(
            signPointer(
              {
                streamId: "venue-1",
                term: 1,
                nodeId: main.nodeId,
                generation,
                writtenAt: "2026-11-14T12:00:00.000Z",
              },
              main.privateKey,
            ),
          ),
        ),
      );
      let observedPass = false;
      const events: string[] = [];
      const follow = vi.fn(async (args: FollowArgs) => {
        let exited: { exitCode: number | null; category: string } | null = null;
        return {
          exit: () => {
            // Remember the pass after its progress expires.
            observedPass = true;
            return exited;
          },
          read: async () => {
            await new Promise((resolve) => setTimeout(resolve, readMs));
            return { ...progress, generation: args.generation, ...next() };
          },
          stop: async () => {
            events.push("stop");
            exited = exitOnStop;
          },
        } satisfies Follower;
      });
      running = startSpareFollow({
        ...deps,
        mirror: true,
        store: { loopbackUrl: "http://127.0.0.1:9000", stop: async () => {} },
        openStore: () => store,
        follow,
      });
      await vi.waitFor(() => expect(observedPass, "spare follower reported a pass").toBe(true));
      return { events, follow, out: join(dir, SPARE_FOLLOW_DIR, VENUE_FILE) };
    }

    it("waits for the store to be applied, then stops and reads the position from the output", async () => {
      let applied = "0000000000000001";
      const { events, out } = await following(() => ({
        appliedTXID: applied,
        uploadedTXID: "0000000000000002",
      }));
      const answer = running!.stopForSwitch({ catchUpMs: 5000 });
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(events).toEqual([]);
      await writeFile(`${out}-txid`, "0000000000000003\n");
      applied = "0000000000000002";
      await expect(answer).resolves.toEqual({
        kind: "stopped",
        generation,
        appliedTXID: "0000000000000003",
        path: out,
      });
      expect(events).toEqual(["stop"]);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(events).toEqual(["stop"]);
      expect(running!.progress()).toBeNull();
    });

    it("answers catching-up and keeps following while rebuilding", async () => {
      const { events, follow } = await following(() => ({
        state: "rebuilding",
        appliedTXID: null,
        uploadedTXID: null,
        lagMs: null,
      }));
      await expect(running!.stopForSwitch({ catchUpMs: 20 })).resolves.toEqual({
        kind: "catching-up",
        progress: expect.objectContaining({ state: "rebuilding" }),
      });
      expect(events).toEqual([]);
      await vi.waitFor(() => expect(running!.progress()?.state).toBe("rebuilding"));
      expect(follow).toHaveBeenCalledTimes(1);
    });

    it("answers catching-up when applied stays behind uploaded past the wait", async () => {
      const { events } = await following(() => ({
        appliedTXID: "0000000000000001",
        uploadedTXID: "0000000000000002",
      }));
      await expect(running!.stopForSwitch({ catchUpMs: 20 })).resolves.toEqual({
        kind: "catching-up",
        progress: expect.objectContaining({
          state: "following",
          appliedTXID: "0000000000000001",
          uploadedTXID: "0000000000000002",
        }),
      });
      expect(events).toEqual([]);
      await vi.waitFor(() => expect(running!.progress()?.state).toBe("following"));
    });

    it("with no wait, answers catching-up rather than waiting for a follower about to catch up", async () => {
      let applied = "0000000000000001";
      const { events, out } = await following(() => ({
        appliedTXID: applied,
        uploadedTXID: "0000000000000002",
      }));
      await writeFile(`${out}-txid`, "0000000000000002\n");
      const caughtUp = setTimeout(() => (applied = "0000000000000002"), 50);
      try {
        await expect(running!.stopForSwitch({ catchUpMs: 0 })).resolves.toMatchObject({
          kind: "catching-up",
        });
        expect(events).toEqual([]);
      } finally {
        clearTimeout(caughtUp);
      }
    });

    it("keeps the output when a pass waits behind the stop", async () => {
      const { out } = await following(() => ({}), { exitCode: 0, category: "ok" }, 30);
      await writeFile(out, "followed bytes");
      await writeFile(`${out}-txid`, "0000000000000002\n");
      await expect(running!.stopForSwitch({ catchUpMs: 1000 })).resolves.toMatchObject({
        kind: "stopped",
      });
      await running!.stop();
      expect(await readFile(out, "utf8")).toBe("followed bytes");
    });

    it("refuses a follower that exits with a non-zero code", async () => {
      const { events, out } = await following(() => ({}), {
        exitCode: 1,
        category: "bucket_refused",
      });
      await writeFile(`${out}-txid`, "0000000000000002\n");
      await expect(running!.stopForSwitch({ catchUpMs: 1000 })).rejects.toMatchObject({
        code: "handover.copy_damaged",
      });
      expect(events).toEqual(["stop"]);
    });
  });
});
