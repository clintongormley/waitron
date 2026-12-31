import { recoveryVerificationTarget } from "./testing/recovery-verification-target.js";
import { mkdir } from "node:fs/promises";
import { createPublicKey, generateKeyPairSync, randomUUID, verify } from "node:crypto";
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createCloudConnection } from "./cloud-client.js";
import { createCloudReplacement } from "./cloud-replacement.js";
import * as cloudRecovery from "./cloud-recovery.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { publishFreshKey } from "./testing/tunnel-program.js";

vi.mock("./cloud-recovery.js", { spy: true });

const origin = "https://cloud.example";
const nodeId = randomUUID(),
  pointId = randomUUID();
const registration = {
  venueId: randomUUID(),
  installationId: randomUUID(),
  organisationId: randomUUID(),
  legalBusinessId: randomUUID(),
};
const dirs: string[] = [];
const clouds: { close: () => Promise<void> }[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(clouds.splice(0).map((cloud) => cloud?.close()));
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function fixture(
  phase: "staged" | "restored" | "reported" = "reported",
  cloud?: { stateDir: string; origin: string },
  environment: "preproduction" | "production" = "preproduction",
) {
  const cloudOrigin = cloud?.origin ?? origin;
  const stateDir = cloud?.stateDir ?? (await mkdtemp(join(tmpdir(), "waitron-replacement-")));
  if (!cloud) dirs.push(stateDir);
  const key = generateKeyPairSync("ed25519");
  const privateKey = key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url");
  const publicKey = key.publicKey.export({ format: "der", type: "spki" }).toString("base64url");
  const requestId = randomUUID();
  const oldInstallationId = randomUUID();
  const target = recoveryVerificationTarget();
  const cloudEnvironment = environment === "production" ? "production" : "test";
  let replyEnvironment = cloudEnvironment;
  let replyPoint: string | null = pointId;
  await mkdir(join(stateDir, "cloud"), { recursive: true });
  await writeFile(
    join(stateDir, "cloud/recovery.json"),
    JSON.stringify({
      ...(environment === "preproduction"
        ? { version: 1 }
        : {
            version: 2,
            protocol: "backup-data-restore/v1",
            target,
            snapshotVerification: {
              protocol: "backup-data-restore/v1",
              target,
              policyDigest: target.policyDigest,
              requestDigest: "a".repeat(64),
              archiveSha256: "b".repeat(64),
              archiveBytes: 1,
              pointId,
            },
          }),
      origin: cloudOrigin,
      environment,
      requestId,
      publicKey,
      privateKey,
      code: "12345678",
      pointId,
      phase,
    }),
    { mode: 0o600 },
  );
  const requests: { action: string; body: Record<string, string>; payload: unknown[] }[] = [];
  let mode: "awaiting_owner" | "complete" | "lost" | "wrong" | "refused" = "awaiting_owner";
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    const action = new URL(url).pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    const payload = JSON.parse(Buffer.from(body.payload, "base64url").toString()) as unknown[];
    requests.push({ action, body, payload });
    if (mode === "lost") throw Error("lost reply");
    if (mode === "refused")
      return Response.json({ error: "replacement_unavailable" }, { status: 409 });
    if (action === "info")
      return Response.json({
        point: {
          id: pointId,
          venueId: registration.venueId,
          kind: "snapshot",
          objectKey: `snapshots/${pointId}`,
          digest: "a".repeat(64),
          size: 1,
          capturedAt: new Date().toISOString(),
          modules: {},
          verification: "verified",
          deleting: false,
          deletedAt: null,
        },
      });
    if (action === "restored") return Response.json({ status: "restored" });
    return Response.json({
      requestId,
      pointId: replyPoint,
      venueId: registration.venueId,
      oldInstallationId,
      nodeId: mode === "wrong" ? randomUUID() : nodeId,
      environment: replyEnvironment,
      publicKey: payload[6],
      peerPublicKey: payload[7],
      state: mode === "complete" ? "complete" : "awaiting_owner",
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      organisationName: "Test Org",
      legalBusinessName: "Test Business",
      registration: mode === "complete" ? registration : null,
    });
  });
  const options = {
    stateDir,
    origin: cloudOrigin,
    nodeId,
    environment,
    tunnelDir: undefined,
    fetch: fetchImpl as typeof fetch,
  };
  const connection = createCloudConnection({
    stateDir,
    origin: cloudOrigin,
    readVenueId: async () => registration.venueId,
    readVenueName: async () => "",
    recordVenueId: async () => {},
    forgetVenueId: async () => {},
    environment: cloudEnvironment,
  });
  return {
    stateDir,
    origin: cloudOrigin,
    options,
    requests,
    connection,
    setMode: (value: typeof mode) => {
      mode = value;
    },
    setReplyPoint: (value: string | null) => {
      replyPoint = value;
    },
    setReplyEnvironment: (value: typeof cloudEnvironment) => {
      replyEnvironment = value;
    },
    privateKey,
    publicKey,
    requestId,
  };
}

it("matches a live replacement to its saved venue, box and digest across restart", async () => {
  const f = await fixture("reported", undefined, "production");
  const file = join(f.stateDir, "cloud/recovery.json");
  const saved = JSON.parse(await readFile(file, "utf8"));
  delete saved.snapshotVerification;
  saved.pointId = "a".repeat(64);
  const recoverableAt = new Date().toISOString();
  saved.live = { venueId: registration.venueId, sourceNodeId: nodeId, recoverableAt };
  const client = () => createCloudReplacement({ ...f.options, connection: f.connection });
  const persist = () => writeFile(file, JSON.stringify(saved));
  await persist();
  await expect(client().prepare()).rejects.toMatchObject({ code: "cloud.unavailable" });
  f.setReplyPoint(null);
  saved.live.venueId = randomUUID();
  await persist();
  await expect(client().prepare()).rejects.toMatchObject({ code: "cloud.unavailable" });
  saved.live.venueId = registration.venueId;
  saved.live.sourceNodeId = randomUUID();
  await persist();
  await expect(client().prepare()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  saved.live.sourceNodeId = nodeId;
  await persist();
  expect(await client().prepare()).toMatchObject({ pointId: null, state: "awaiting_owner" });
  saved.pointId = "b".repeat(64);
  await persist();
  await expect(client().check()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  saved.pointId = "a".repeat(64);
  await persist();
  f.setMode("complete");
  expect((await client().check()).state).toBe("complete");
  expect((await client().status())?.registration).toEqual(registration);
});

it("persists new keys before sending dual signatures and reuses them after a lost reply", async () => {
  const f = await fixture();
  const tunnelDir = join(f.stateDir, "tunnel");
  await mkdir(tunnelDir);
  const restarted = () =>
    createCloudReplacement({ ...f.options, tunnelDir, connection: f.connection });
  f.setMode("lost");
  const press = expect(restarted().prepare()).rejects.toMatchObject({ code: "cloud.unavailable" });
  const tunnelKey = await publishFreshKey(tunnelDir);
  await press;
  const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/replacement.json"), "utf8"));
  expect((await stat(join(f.stateDir, "cloud/replacement.json"))).mode & 0o777).toBe(0o600);
  expect(saved.privateKey).toBeTruthy();
  expect(saved.peerPublicKey).toBe(tunnelKey);
  expect(saved.publicKey).not.toBe(f.publicKey);
  f.setMode("awaiting_owner");
  const view = await restarted().prepare();
  expect(view.state).toBe("awaiting_owner");
  expect(JSON.stringify(view)).not.toContain(saved.privateKey);
  expect(view.requestId).toBe(f.requestId);
  const sent = f.requests.at(-1)!;
  expect(sent.payload).toEqual([
    "waitron-cloud-replacement-v2",
    origin,
    f.requestId,
    "prepare",
    nodeId,
    "test",
    saved.publicKey,
    saved.peerPublicKey,
    expect.any(Number),
  ]);
  const bytes = Buffer.from(sent.body.payload, "base64url");
  for (const [key, signature] of [
    [f.publicKey, sent.body.signature],
    [saved.publicKey, sent.body.keySignature],
  ])
    expect(
      verify(
        null,
        bytes,
        createPublicKey({ key: Buffer.from(key!, "base64url"), format: "der", type: "spki" }),
        Buffer.from(signature!, "base64url"),
      ),
    ).toBe(true);
});

it("refuses a replacement for another Cloud venue without changing the held venue or connection", async () => {
  const f = await fixture();
  const heldId = randomUUID();
  let stored: string = heldId;
  const connection = createCloudConnection({
    ...f.options,
    environment: "test",
    readVenueId: async () => stored,
    readVenueName: async () => "",
    recordVenueId: async (id) => {
      stored = id;
    },
    forgetVenueId: async () => {},
  });
  const client = createCloudReplacement({ ...f.options, connection });
  await client.prepare();
  f.setMode("complete");
  await expect(client.check()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  expect(stored).toBe(heldId);
  await expect(stat(join(f.stateDir, "cloud/connection.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("refuses a saved replacement file made group-readable after creation", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const path = join(f.stateDir, "cloud/replacement.json");
  await chmod(path, 0o640);
  expect((await stat(path)).mode & 0o777).toBe(0o640);
  await expect(client.status()).rejects.toMatchObject({
    code: "cloud.replacement_state_invalid",
  });
});

it("reports a Cloud refusal separately from a transport outage", async () => {
  const f = await fixture();
  f.setMode("refused");
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).prepare(),
  ).rejects.toMatchObject({ code: "cloud.replacement_refused" });
});

it("reports a completed local restore to Cloud before replacement prepare", async () => {
  const f = await fixture("restored");
  const view = await createCloudReplacement({ ...f.options, connection: f.connection }).prepare();
  expect(view.state).toBe("awaiting_owner");
  expect(f.requests.map((request) => request.action)).toEqual(["info", "restored", "prepare"]);
  const state = JSON.parse(await readFile(join(f.stateDir, "cloud/recovery.json"), "utf8"));
  expect(state.phase).toBe("reported");
});

it("refuses to prepare a replacement if Cloud cannot acknowledge the restore", async () => {
  const f = await fixture("restored");
  const report = vi
    .spyOn(cloudRecovery, "reportSavedCloudRestore")
    .mockClear()
    .mockRejectedValue(new Error("Cloud offline"));
  try {
    await expect(
      createCloudReplacement({ ...f.options, connection: f.connection }).prepare(),
    ).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(report).toHaveBeenCalledOnce();
  } finally {
    report.mockRestore();
  }
});

it("refuses an unrestored recovery and imports an exact completion idempotently", async () => {
  const f = await fixture("staged");
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await expect(client.prepare()).rejects.toMatchObject({ code: "cloud.replacement_not_restored" });
  expect(f.requests).toHaveLength(0);
  const recovery = JSON.parse(await readFile(join(f.stateDir, "cloud/recovery.json"), "utf8"));
  recovery.phase = "reported";
  await mkdir(join(f.stateDir, "cloud"), { recursive: true });
  await writeFile(join(f.stateDir, "cloud/recovery.json"), JSON.stringify(recovery), {
    mode: 0o600,
  });
  await client.prepare();
  f.setMode("wrong");
  await expect(client.check()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect((await f.connection.status()).state).toBe("not_connected");
  f.setMode("complete");
  expect((await client.check()).registration).toEqual(registration);
  expect((await f.connection.status()).registration).toEqual(registration);
  expect(
    (await createCloudReplacement({ ...f.options, connection: f.connection }).check()).registration,
  ).toEqual(registration);
});

it("does not propose replacement over an unrelated saved Cloud connection", async () => {
  const f = await fixture();
  const key = generateKeyPairSync("ed25519");
  await mkdir(join(f.stateDir, "cloud"), { recursive: true });
  await writeFile(
    join(f.stateDir, "cloud/connection.json"),
    JSON.stringify({
      version: 2,
      venueId: registration.venueId,
      origin,
      environment: "test",
      requestId: randomUUID(),
      code: "12345678",
      privateKey: key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
      publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
    }),
    { mode: 0o600 },
  );
  const before = f.requests.length;
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).prepare(),
  ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  expect(f.requests).toHaveLength(before);
});

it("restarts an interrupted registration import without changing the proposed keys", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const before = await readFile(join(f.stateDir, "cloud/replacement.json"), "utf8");
  f.setMode("complete");
  const originalImport = f.connection.importReplacement.bind(f.connection);
  f.connection.importReplacement = vi.fn(async () => {
    throw Error("disk write interrupted");
  });
  await expect(client.check()).rejects.toThrow("disk write interrupted");
  expect((await f.connection.status()).state).toBe("not_connected");
  const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/replacement.json"), "utf8"));
  expect(saved.privateKey).toBe(JSON.parse(before).privateKey);
  expect(saved.view.registration).toEqual(registration);
  f.connection.importReplacement = originalImport;
  await createCloudReplacement({ ...f.options, connection: f.connection }).resume();
  expect((await f.connection.status()).registration).toEqual(registration);
});

it("includes the restored list in Live prepare and reissue signatures only", async () => {
  const f = await fixture("reported", undefined, "production");
  const list = {
    body: {
      term: 2,
      nodes: [{ nodeId, contactUrl: "https://box", standing: "serving-primary" as const }],
    },
    signerNodeId: nodeId,
    signature: "signature",
    endorsements: [],
  };
  const client = createCloudReplacement({
    ...f.options,
    connection: f.connection,
    readMembership: async () => list,
  });
  await client.prepare();
  await client.check();
  await client.reissue();
  const encoded = Buffer.from(JSON.stringify(list)).toString("base64url");
  expect(f.requests.map(({ action, payload }) => [action, ...payload.slice(9)])).toEqual([
    ["prepare", encoded],
    ["status"],
    ["reissue", encoded],
  ]);
  list.body.nodes[0]!.contactUrl += "x".repeat(32768);
  await client.reissue();
  expect(f.requests.at(-1)?.payload).toHaveLength(9);
});

it("reuses production keys after restart and refuses a test completion", async () => {
  const f = await fixture("reported", undefined, "production");
  const options = { ...f.options, connection: f.connection };
  const proposal = await createCloudReplacement(options).prepare();
  expect(f.requests.at(-1)?.payload[5]).toBe("production");
  const restarted = createCloudReplacement(options);
  f.setMode("complete");
  f.setReplyEnvironment("test");
  await expect(restarted.check()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect((await f.connection.status()).state).toBe("not_connected");
  f.setReplyEnvironment("production");
  expect(await restarted.check()).toMatchObject({
    environment: "production",
    publicKey: proposal.publicKey,
    peerPublicKey: proposal.peerPublicKey,
    registration,
  });
  expect((await f.connection.status()).registration).toEqual(registration);
});

it("does not import a completed reply after local authority is lost during the wait", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  f.setMode("complete");
  await expect(
    client.check(async () => {
      throw Error("manager lost permission");
    }),
  ).rejects.toThrow("manager lost permission");
  expect((await f.connection.status()).state).toBe("not_connected");
  expect((await client.status())?.state).toBe("awaiting_owner");
  expect((await client.check()).registration).toEqual(registration);
});

it("retrieves owner confirmation after a lost status reply with the saved proposal", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const before = JSON.parse(await readFile(join(f.stateDir, "cloud/replacement.json"), "utf8"));
  f.setMode("lost");
  await expect(client.check()).rejects.toMatchObject({ code: "cloud.unavailable" });
  f.setMode("complete");
  expect(
    (await createCloudReplacement({ ...f.options, connection: f.connection }).check()).registration,
  ).toEqual(registration);
  const after = JSON.parse(await readFile(join(f.stateDir, "cloud/replacement.json"), "utf8"));
  expect(after.privateKey).toBe(before.privateKey);
  expect(after.peerPublicKey).toBe(before.peerPublicKey);
});

it("offers only the original public approval code and Cloud link after restart", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const approval = await createCloudReplacement({
    ...f.options,
    connection: f.connection,
  }).approval();
  expect(approval).toEqual({
    requestId: f.requestId,
    code: "12345678",
    openCloudUrl: `${origin}/recover#request=${f.requestId}`,
  });
  expect(JSON.stringify(approval)).not.toContain(f.privateKey);
});

it("imports a durable completion on boot after the recovery request file is removed", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  f.setMode("complete");
  const originalImport = f.connection.importReplacement.bind(f.connection);
  f.connection.importReplacement = vi.fn(async () => {
    throw Error("disk write interrupted");
  });
  await expect(client.check()).rejects.toThrow("disk write interrupted");
  await rm(join(f.stateDir, "cloud/recovery.json"));
  f.connection.importReplacement = originalImport;
  await createCloudReplacement({ ...f.options, connection: f.connection }).resume();
  expect((await f.connection.status()).registration).toEqual(registration);
});

async function connectedReplacement() {
  const cloud = await installationFixture();
  clouds.push(cloud);
  await rm(join(cloud.stateDir, "cloud/connection.json"));
  const f = await fixture("reported", { stateDir: cloud.stateDir, origin: cloud.options.origin });
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  f.setMode("complete");
  await client.check();
  cloud.requests.length = 0;
  const restart = () => {
    const connection = createCloudConnection({
      stateDir: f.stateDir,
      origin: f.origin,
      readVenueId: async () => registration.venueId,
      readVenueName: async () => "",
      recordVenueId: async () => {},
      forgetVenueId: async () => {},
      environment: "test",
    });
    return { connection, replacement: createCloudReplacement({ ...f.options, connection }) };
  };
  const saved = async (name: "cloud/connection.json" | "cloud/replacement.json") =>
    JSON.parse(await readFile(join(f.stateDir, name), "utf8"));
  return { f, cloud, client, restart, saved, sent: () => cloud.requests.map((v) => v[2]) };
}

for (const heard of [false, true])
  it(`sends a stop again, never a renewal, after the connection file is deleted (Cloud ${heard ? "heard" : "had not heard"} the stop)`, async () => {
    const { f, cloud, client, restart, sent } = await connectedReplacement();
    if (!heard) cloud.offline();
    const stopping = f.connection.revoke(() => client.recordStop());
    if (heard) await stopping;
    else await expect(stopping).rejects.toMatchObject({ code: "cloud.unavailable" });
    await rm(join(f.stateDir, "cloud/connection.json"));
    const { connection, replacement } = restart();
    await replacement.resume();
    cloud.online();
    cloud.requests.length = 0;
    await connection.refresh();
    expect(sent()).toEqual(["revoke"]);
    expect((await connection.status()).installation?.state).toBe("revoked");
    expect((await connection.status()).registration).toEqual(registration);
  });

for (const waiting of [undefined, "renew"] as const)
  it(`sends the stop when the process died after recording it but before saving the stop request${waiting ? `, replacing a waiting ${waiting}` : ""}`, async () => {
    const { f, cloud, client, restart, saved, sent } = await connectedReplacement();
    if (waiting) {
      cloud.offline();
      await expect(f.connection.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
      cloud.online();
    }
    await expect(
      f.connection.revoke(async () => {
        await client.recordStop();
        throw Error("process died");
      }),
    ).rejects.toThrow("process died");
    expect((await saved("cloud/replacement.json")).stopped).toBe(true);
    expect((await saved("cloud/connection.json")).lifecycle?.pending?.action).toBe(waiting);
    const { connection, replacement } = restart();
    await replacement.resume();
    cloud.requests.length = 0;
    await connection.refresh();
    expect(sent()).toEqual(["revoke"]);
    expect((await connection.status()).installation?.state).toBe("revoked");
  });

it("keeps a stop request already waiting, with its operation id, when the replacement is re-imported", async () => {
  const { f, cloud, client, restart, saved } = await connectedReplacement();
  cloud.offline();
  await expect(f.connection.revoke(() => client.recordStop())).rejects.toMatchObject({
    code: "cloud.unavailable",
  });
  expect((await saved("cloud/replacement.json")).stopped).toBe(true);
  const waiting = (await saved("cloud/connection.json")).lifecycle.pending;
  expect(waiting.action).toBe("revoke");
  const { connection, replacement } = restart();
  await replacement.resume();
  expect((await saved("cloud/connection.json")).lifecycle.pending).toEqual(waiting);
  cloud.online();
  cloud.requests.length = 0;
  await connection.refresh();
  expect(cloud.requests.map((v) => [v[2], v[4]])).toEqual([["revoke", waiting.operationId]]);
  expect((await connection.status()).installation?.state).toBe("revoked");
});

it("leaves a connection Cloud has already revoked unchanged when the replacement is re-imported", async () => {
  const { f, cloud, client, restart, saved } = await connectedReplacement();
  await f.connection.revoke(() => client.recordStop());
  expect((await saved("cloud/replacement.json")).stopped).toBe(true);
  const path = join(f.stateDir, "cloud/connection.json");
  const before = await readFile(path, "utf8");
  const { connection, replacement } = restart();
  await replacement.resume();
  expect(await readFile(path, "utf8")).toBe(before);
  cloud.requests.length = 0;
  await connection.refresh();
  expect(cloud.requests).toEqual([]);
  expect((await connection.status()).installation?.state).toBe("revoked");
});

it("carries the stop when Check reconnection re-imports after the connection file is deleted", async () => {
  const { f, cloud, client, restart, sent } = await connectedReplacement();
  cloud.offline();
  await expect(f.connection.revoke(() => client.recordStop())).rejects.toMatchObject({
    code: "cloud.unavailable",
  });
  await rm(join(f.stateDir, "cloud/connection.json"));
  const { connection, replacement } = restart();
  expect((await replacement.check()).registration).toEqual(registration);
  cloud.online();
  cloud.requests.length = 0;
  await connection.refresh();
  expect(sent()).toEqual(["revoke"]);
  expect((await connection.status()).installation?.state).toBe("revoked");
});

it("resumes a replacement that was never stopped after the connection file is deleted", async () => {
  const { f, restart, sent } = await connectedReplacement();
  await rm(join(f.stateDir, "cloud/connection.json"));
  const { connection, replacement } = restart();
  await replacement.resume();
  expect((await connection.status()).registration).toEqual(registration);
  await connection.refresh();
  expect(sent()).toEqual(["renew", "configuration"]);
  expect((await connection.status()).installation?.state).toBe("active");
});

it("refuses Stop access with cloud.busy while a Check reconnection is in flight, and a retry afterwards stops", async () => {
  const { f, client, saved, sent } = await connectedReplacement();
  let release = () => {};
  let entered = () => {};
  const paused = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const checking = client.check(async () => {
    entered();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  await paused;
  try {
    await expect(f.connection.revoke(() => client.recordStop())).rejects.toMatchObject({
      code: "cloud.busy",
    });
    expect((await saved("cloud/connection.json")).lifecycle?.pending).toBeUndefined();
    expect((await saved("cloud/replacement.json")).stopped).toBeUndefined();
    expect(sent()).toEqual([]);
  } finally {
    release();
    await checking.catch(() => {});
  }
  expect((await checking).state).toBe("complete");
  await f.connection.revoke(() => client.recordStop());
  expect(sent()).toEqual(["revoke"]);
  expect((await saved("cloud/replacement.json")).stopped).toBe(true);
  expect((await f.connection.status()).installation?.state).toBe("revoked");
});

it("records a stop only for the Cloud connection this replacement imported", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  const path = join(f.stateDir, "cloud/replacement.json");
  await client.recordStop();
  await expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });
  await client.prepare();
  await client.recordStop();
  expect(JSON.parse(await readFile(path, "utf8")).stopped).toBeUndefined();
  f.setMode("complete");
  await client.check();
  const key = generateKeyPairSync("ed25519");
  await mkdir(join(f.stateDir, "cloud"), { recursive: true });
  await writeFile(
    join(f.stateDir, "cloud/connection.json"),
    JSON.stringify({
      version: 2,
      venueId: registration.venueId,
      origin,
      environment: "test",
      requestId: randomUUID(),
      code: "12345678",
      privateKey: key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
      publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
    }),
    { mode: 0o600 },
  );
  await client.recordStop();
  expect(JSON.parse(await readFile(path, "utf8")).stopped).toBeUndefined();
});

it("saves a recorded stop and refuses a saved stop that is not true", async () => {
  const { f, client } = await connectedReplacement();
  const path = join(f.stateDir, "cloud/replacement.json");
  await client.recordStop();
  const saved = JSON.parse(await readFile(path, "utf8"));
  expect(saved.stopped).toBe(true);
  await writeFile(path, JSON.stringify({ ...saved, stopped: false }), { mode: 0o600 });
  await expect(client.status()).rejects.toMatchObject({
    code: "cloud.replacement_state_invalid",
  });
});

it("does not let a corrupt replacement file block Stop access, while start-up and Check reconnection refuse the unreadable file too", async () => {
  const { f, client, sent } = await connectedReplacement();
  const path = join(f.stateDir, "cloud/replacement.json");
  await chmod(path, 0o640);
  await f.connection.revoke(() => client.recordStop());
  expect(sent()).toEqual(["revoke"]);
  expect((await f.connection.status()).installation?.state).toBe("revoked");
  await expect(client.resume()).rejects.toMatchObject({ code: "cloud.replacement_state_invalid" });
  await expect(client.check()).rejects.toMatchObject({ code: "cloud.replacement_state_invalid" });
});

async function reconnecting() {
  const { f, cloud } = await connectedReplacement();
  let venue: string | null = registration.venueId;
  const options = {
    stateDir: f.stateDir,
    origin: f.origin,
    readVenueId: async () => venue,
    readVenueName: async () => "Bar Pepe",
    recordVenueId: async (id: string) => {
      venue = id;
    },
    forgetVenueId: async () => {
      venue = null;
    },
    environment: "test" as const,
  };
  const boot = () => {
    const connection = createCloudConnection(options);
    return { connection, replacement: createCloudReplacement({ ...f.options, connection }) };
  };
  const first = boot();
  const old = (await first.connection.revoke(async () => {})).requestId;
  cloud.forgetPairings();
  return { f, boot, first, old, venue: () => venue, forget: options.forgetVenueId };
}

it("Connect again sets a completed replacement aside, so a later start cannot bring the old Cloud venue back", async () => {
  const { f, boot, first, old, venue } = await reconnecting();
  const again = await first.replacement.exclusive((retire) =>
    first.connection.start(false, retire),
  );
  expect(again.state).toBe("awaiting_cloud");
  expect(venue()).toBeNull();
  const { connection, replacement } = boot();
  await replacement.resume();
  expect(venue()).toBeNull();
  expect(await replacement.status()).toBeNull();
  expect((await connection.status()).requestId).toBe(again.requestId);
  expect(again.requestId).not.toBe(old);
  await expect(stat(join(f.stateDir, "cloud/replacement.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await setAside(f.stateDir)).toHaveLength(1);
});

it("a start after Connect again forgot the Cloud venue, but before it saved the new pairing, pairs afresh", async () => {
  const { boot, first, old, venue, forget } = await reconnecting();
  await first.replacement.exclusive((retire) => retire());
  await forget();
  const { connection, replacement } = boot();
  await replacement.resume();
  expect(venue()).toBeNull();
  expect((await connection.status()).state).toBe("not_connected");
  const retried = await connection.start();
  expect(retried.state).toBe("awaiting_cloud");
  expect(retried.requestId).not.toBe(old);
});

it("Connect again leaves an unfinished or unreadable replacement request where it is", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  const path = join(f.stateDir, "cloud/replacement.json");
  await client.exclusive((retire) => retire());
  await expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });
  await client.prepare();
  const waiting = await readFile(path, "utf8");
  await client.exclusive((retire) => retire());
  expect(await readFile(path, "utf8")).toBe(waiting);
  await chmod(path, 0o640);
  await client.exclusive((retire) => retire());
  expect(await readFile(path, "utf8")).toBe(waiting);
  expect(await setAside(f.stateDir)).toEqual([]);
});

async function setAside(stateDir: string) {
  return (await readdir(join(stateDir, "cloud"))).filter((name) =>
    name.startsWith("replacement.json.set-aside-"),
  );
}

it("sets an unreadable request aside and asks Cloud again with fresh keys saved before sending", async () => {
  const f = await fixture();
  const path = join(f.stateDir, "cloud/replacement.json");
  const recoveryPath = join(f.stateDir, "cloud/recovery.json");
  await createCloudReplacement({ ...f.options, connection: f.connection }).prepare();
  const old = JSON.parse(await readFile(path, "utf8"));
  await chmod(path, 0o640);
  const oldBytes = await readFile(path);
  const recoveryBefore = await readFile(recoveryPath, "utf8");
  let onDisk: Record<string, string> | undefined;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    onDisk = JSON.parse(await readFile(path, "utf8"));
    return f.options.fetch(url, init);
  }) as typeof fetch;
  const view = await createCloudReplacement({
    ...f.options,
    fetch: fetchImpl,
    connection: f.connection,
  }).reissue();
  expect(view.state).toBe("awaiting_owner");
  const [aside, ...more] = await setAside(f.stateDir);
  expect(more).toEqual([]);
  expect(await readFile(join(f.stateDir, "cloud", aside!))).toEqual(oldBytes);
  expect(await readFile(recoveryPath, "utf8")).toBe(recoveryBefore);
  const saved = JSON.parse(await readFile(path, "utf8"));
  expect(saved.publicKey).not.toBe(old.publicKey);
  expect(saved.peerPublicKey).not.toBe(old.peerPublicKey);
  expect(onDisk?.publicKey).toBe(saved.publicKey);
  expect(onDisk?.peerPublicKey).toBe(saved.peerPublicKey);
  const sent = f.requests.at(-1)!;
  expect(sent.action).toBe("reissue");
  expect(sent.payload).toEqual([
    "waitron-cloud-replacement-v2",
    origin,
    f.requestId,
    "reissue",
    nodeId,
    "test",
    saved.publicKey,
    saved.peerPublicKey,
    expect.any(Number),
  ]);
  const bytes = Buffer.from(sent.body.payload, "base64url");
  for (const [key, signature] of [
    [f.publicKey, sent.body.signature],
    [saved.publicKey, sent.body.keySignature],
  ])
    expect(
      verify(
        null,
        bytes,
        createPublicKey({ key: Buffer.from(key!, "base64url"), format: "der", type: "spki" }),
        Buffer.from(signature!, "base64url"),
      ),
    ).toBe(true);
});

it("resends the same fresh keys after a lost reissue reply without setting anything else aside", async () => {
  const f = await fixture();
  const path = join(f.stateDir, "cloud/replacement.json");
  await writeFile(path, "corrupt", { mode: 0o600 });
  f.setMode("lost");
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).reissue(),
  ).rejects.toMatchObject({ code: "cloud.unavailable" });
  f.setMode("awaiting_owner");
  await createCloudReplacement({ ...f.options, connection: f.connection }).reissue();
  const [first, second] = f.requests.filter((request) => request.action === "reissue");
  expect(second!.payload[6]).toBe(first!.payload[6]);
  expect(second!.payload[7]).toBe(first!.payload[7]);
  expect(await setAside(f.stateDir)).toHaveLength(1);
});

it("does not move a readable request when asked again", async () => {
  const f = await fixture();
  const path = join(f.stateDir, "cloud/replacement.json");
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const before = JSON.parse(await readFile(path, "utf8"));
  await client.reissue();
  expect(await setAside(f.stateDir)).toEqual([]);
  expect(f.requests.at(-1)!.payload[6]).toBe(before.publicKey);
  expect(JSON.parse(await readFile(path, "utf8")).privateKey).toBe(before.privateKey);
});

it("leaves an unreadable request in place while the box holds another Cloud connection", async () => {
  const f = await fixture();
  const path = join(f.stateDir, "cloud/replacement.json");
  await writeFile(path, "corrupt", { mode: 0o600 });
  const key = generateKeyPairSync("ed25519");
  await writeFile(
    join(f.stateDir, "cloud/connection.json"),
    JSON.stringify({
      version: 2,
      origin,
      venueId: registration.venueId,
      environment: "test",
      requestId: randomUUID(),
      code: "12345678",
      privateKey: key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
      publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
    }),
    { mode: 0o600 },
  );
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).reissue(),
  ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  expect(await readFile(path, "utf8")).toBe("corrupt");
  expect(await setAside(f.stateDir)).toEqual([]);
  expect(f.requests.filter((request) => request.action === "reissue")).toEqual([]);
});

it("Check reconnection resends a reissue whose reply was lost, then checks status once Cloud answers", async () => {
  const f = await fixture();
  await writeFile(join(f.stateDir, "cloud/replacement.json"), "corrupt", { mode: 0o600 });
  f.setMode("lost");
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).reissue(),
  ).rejects.toMatchObject({ code: "cloud.unavailable" });
  f.setMode("awaiting_owner");
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.check();
  await client.check();
  expect(f.requests.map((request) => request.action)).toEqual(["reissue", "reissue", "status"]);
  expect(new Set(f.requests.map((request) => request.payload[6])).size).toBe(1);
});

it("keeps the unreadable request in place when the fresh save fails, so pressing again still reissues", async () => {
  const f = await fixture();
  const path = join(f.stateDir, "cloud/replacement.json");
  await writeFile(path, "corrupt", { mode: 0o600 });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T10:00:00.000Z"));
  // A folder where the save stages its working copy makes that save fail.
  await mkdir(`${path}.tmp`);
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).reissue(),
  ).rejects.toThrow();
  const earlier = await setAside(f.stateDir);
  await rm(`${path}.tmp`, { recursive: true });
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  expect(await readFile(path, "utf8")).toBe("corrupt");
  await expect(client.status()).rejects.toMatchObject({
    code: "cloud.replacement_state_invalid",
  });
  await expect(client.prepare()).rejects.toMatchObject({
    code: "cloud.replacement_state_invalid",
  });
  expect(f.requests).toEqual([]);
  vi.setSystemTime(new Date("2026-11-13T10:00:01.000Z"));
  await client.reissue();
  expect(f.requests.map((request) => request.action)).toEqual(["reissue"]);
  const saved = JSON.parse(await readFile(path, "utf8"));
  expect(saved.reissued).toBe(true);
  expect(f.requests[0]!.payload[6]).toBe(saved.publicKey);
  const after = await setAside(f.stateDir);
  expect(after).toEqual(expect.arrayContaining(earlier));
  expect(after.length).toBeGreaterThan(0);
  for (const name of after)
    expect(await readFile(join(f.stateDir, "cloud", name), "utf8")).toBe("corrupt");
});

it("never overwrites an earlier set-aside request that holds the name the next one would take", async () => {
  const f = await fixture();
  const path = join(f.stateDir, "cloud/replacement.json");
  await writeFile(path, "corrupt", { mode: 0o600 });
  const now = new Date("2026-11-13T10:00:00.000Z");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const earlier = join(
    f.stateDir,
    `cloud/replacement.json.set-aside-${now.toISOString().replace(/[:.]/g, "-")}`,
  );
  await writeFile(earlier, "earlier", { mode: 0o600 });
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).reissue(),
  ).rejects.toMatchObject({ code: "cloud.busy" });
  expect(await readFile(earlier, "utf8")).toBe("earlier");
  expect(await readFile(path, "utf8")).toBe("corrupt");
  expect(await setAside(f.stateDir)).toHaveLength(1);
  expect(f.requests).toEqual([]);
});

it("sets nothing aside and asks Cloud nothing when the person may not make the change", async () => {
  const f = await fixture();
  const path = join(f.stateDir, "cloud/replacement.json");
  await writeFile(path, "corrupt", { mode: 0o600 });
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).reissue(async () => {
      throw new Error("refused");
    }),
  ).rejects.toThrow("refused");
  expect(await setAside(f.stateDir)).toEqual([]);
  expect(f.requests).toEqual([]);
  expect(await readFile(path, "utf8")).toBe("corrupt");
});

it("reads a version-one replacement file as absent and starts with new keys", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const path = join(f.stateDir, "cloud/replacement.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  expect(saved.version).toBe(2);
  await writeFile(path, JSON.stringify({ ...saved, version: 1 }));
  expect(await client.status()).toBeNull();
  expect(await client.hasProposal()).toBe(false);
  await client.prepare();
  expect(JSON.parse(await readFile(path, "utf8")).publicKey).not.toBe(saved.publicKey);
});

it("refuses a list-valued replacement state on reply and reload", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const path = join(f.stateDir, "cloud/replacement.json");
  const before = await readFile(path, "utf8");
  const original = f.options.fetch;
  const fetching = (async (url, init) => {
    const response = await original(url, init);
    return Response.json({ ...(await response.json()), state: ["complete"], registration: null });
  }) as typeof fetch;
  await expect(
    createCloudReplacement({ ...f.options, fetch: fetching, connection: f.connection }).check(),
  ).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(await readFile(path, "utf8")).toBe(before);
  const saved = JSON.parse(before);
  saved.view.state = ["complete"];
  await writeFile(path, JSON.stringify(saved));
  await expect(
    createCloudReplacement({ ...f.options, connection: f.connection }).status(),
  ).rejects.toMatchObject({ code: "cloud.replacement_state_invalid" });
});

it.each([
  { bytes: 16384, accepted: true },
  { bytes: 16385, accepted: false },
])("bounds valid replacement JSON at $bytes bytes", async ({ bytes, accepted }) => {
  const f = await fixture();
  const original = f.options.fetch;
  const fetching = (async (url, init) => {
    const response = await original(url, init);
    const text = await response.text();
    return new Response(text + " ".repeat(bytes - Buffer.byteLength(text)));
  }) as typeof fetch;
  const result = createCloudReplacement({
    ...f.options,
    fetch: fetching,
    connection: f.connection,
  }).prepare();
  if (accepted) expect((await result).state).toBe("awaiting_owner");
  else await expect(result).rejects.toMatchObject({ code: "cloud.unavailable" });
});

/** Cloud's reply with fields replaced, or dropped where the patch says `undefined`. */
const patchedReply = (f: Awaited<ReturnType<typeof fixture>>, patch: Record<string, unknown>) =>
  (async (url, init) =>
    Response.json({
      ...(await (await f.options.fetch(url, init)).json()),
      ...patch,
    })) as typeof fetch;

it.each([
  { shared: "sent", patch: {} },
  { shared: "missing", patch: { organisationName: undefined } },
])("imports a replacement and keeps no shared name when it is $shared", async ({ patch }) => {
  const f = await fixture();
  const client = createCloudReplacement({
    ...f.options,
    fetch: patchedReply(f, patch),
    connection: f.connection,
  });
  const imported = vi.spyOn(f.connection, "importReplacement");
  const prepared = await client.prepare();
  expect(prepared).toMatchObject({ state: "awaiting_owner", legalBusinessName: "Test Business" });
  expect(prepared).not.toHaveProperty("organisationName");
  f.setMode("complete");
  expect(await client.check()).not.toHaveProperty("organisationName");
  expect(imported.mock.lastCall![0]).not.toHaveProperty("organisationName");
  expect(await f.connection.status()).toMatchObject({
    state: "complete",
    legalBusinessName: "Test Business",
    registration,
  });
  for (const file of ["replacement.json", "connection.json"])
    expect(await readFile(join(f.stateDir, "cloud", file), "utf8")).not.toContain(
      "organisationName",
    );
});

it("completes a replacement whose saved answer and later answer hold different shared names", async () => {
  const f = await fixture();
  await createCloudReplacement({ ...f.options, connection: f.connection }).prepare();
  const path = join(f.stateDir, "cloud/replacement.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  saved.view.organisationName = "Old Org";
  await writeFile(path, JSON.stringify(saved));
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  const held = await client.status();
  expect(held).toMatchObject({ state: "awaiting_owner", legalBusinessName: "Test Business" });
  expect(held).not.toHaveProperty("organisationName");
  f.setMode("complete");
  expect((await client.check()).registration).toEqual(registration);
  expect((await f.connection.status()).registration).toEqual(registration);
});

it.each([
  ["another unknown field", { groupName: "Test Org" }],
  ["no legal name", { legalBusinessName: undefined }],
  ["a blank legal name", { legalBusinessName: " " }],
])("refuses a replacement answer with %s", async (_case, patch) => {
  const f = await fixture();
  await expect(
    createCloudReplacement({
      ...f.options,
      fetch: patchedReply(f, patch),
      connection: f.connection,
    }).prepare(),
  ).rejects.toMatchObject({ code: "cloud.unavailable" });
});

it.each([
  ["a venue before the owner agreed", "status", (good: object) => ({ ...good, registration })],
  [
    "another venue",
    "complete",
    (good: object) => ({ ...good, registration: { ...registration, venueId: randomUUID() } }),
  ],
  ["another business", "status", (good: object) => ({ ...good, legalBusinessName: "Other SL" })],
  ["a server fault", "status", (good: object) => Response.json(good, { status: 500 })],
] as const)(
  "keeps the waiting replacement when Cloud answers with %s",
  async (_what, mode, bad) => {
    const f = await fixture();
    await createCloudReplacement({ ...f.options, connection: f.connection }).prepare();
    const path = join(f.stateDir, "cloud/replacement.json");
    const before = await readFile(path, "utf8");
    if (mode === "complete") f.setMode("complete");
    const fetching = (async (url, init) => {
      const answer = bad((await (await f.options.fetch(url, init)).json()) as object);
      return answer instanceof Response ? answer : Response.json(answer);
    }) as typeof fetch;
    await expect(
      createCloudReplacement({ ...f.options, fetch: fetching, connection: f.connection }).check(),
    ).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await readFile(path, "utf8")).toBe(before);
    expect(await f.connection.status()).toMatchObject({ state: "not_connected" });
  },
);

it("refuses a saved replacement whose two keys are not a pair", async () => {
  const f = await fixture();
  const client = createCloudReplacement({ ...f.options, connection: f.connection });
  await client.prepare();
  const path = join(f.stateDir, "cloud/replacement.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...saved, view: undefined, publicKey: f.publicKey }));
  await expect(client.status()).rejects.toMatchObject({ code: "cloud.replacement_state_invalid" });
});
