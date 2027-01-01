import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { getRequestListener } from "@hono/node-server";
import { encodePlannedHandoverConfirmation, verifyMachine } from "@waitron/contract";
import { loadKeyRing, nodeSigningPublicKey } from "@waitron/credentials";
import { CORE_MIGRATIONS, withNodeTransaction, writeNodeMembership } from "@waitron/db";
import { seedNode } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  bindingFingerprint,
  handoverActivations,
  signEnvelope,
  verifyEnvelope,
  type HandoverBinding,
} from "@waitron/handover";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  generateNodeKeyPair,
  signDocumentBody,
  type MembershipDocumentBody,
} from "@waitron/membership";
import {
  appendHandoverEventTx,
  beginHandoverOperationTx,
  NODE_MIGRATIONS,
  type HandoverOperationState,
  writeMirrorLink,
} from "@waitron/node-db";
import { CLOUD_CONNECTION_FILE, CLOUD_EMERGENCY_SPARE_FILE, HANDOVER_DIR } from "@waitron/store";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { createCloudConnection, type CloudConnection } from "./cloud-client.js";
import { cloudMove } from "./cloud-handover-box.js";
import { keepCloudHandoverKeys, type CloudHandoverKeys } from "./cloud-handover-keys.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";

const venue = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const origin = "https://cloud.example.test";

async function setup({
  staleChart = false,
  sourceSignedChart = false,
  operationScenario = "controlled",
  operationState = "activated",
  wrongDestination = false,
  activation = "controlled",
  wrongActivationSource = false,
  wrongActivationDestination = false,
  accepted = true,
  wrongAcceptance = false,
  replaceKeys = (keys) => ({ ...keys }),
  environment = "preproduction",
  chartPost = Promise.resolve(),
  emergency = false,
  independentlyPaired = false,
  remoteAccess = true,
  adopt,
  onEligibility = () => {},
}: {
  staleChart?: boolean;
  sourceSignedChart?: boolean;
  operationScenario?: HandoverBinding["scenario"];
  operationState?: HandoverOperationState;
  wrongDestination?: boolean;
  activation?: HandoverBinding["scenario"] | null;
  wrongActivationSource?: boolean;
  wrongActivationDestination?: boolean;
  accepted?: boolean;
  wrongAcceptance?: boolean;
  replaceKeys?: (keys: CloudHandoverKeys) => Record<string, string> | null;
  environment?: "preproduction" | "production";
  chartPost?: Promise<void>;
  onEligibility?: () => void;
  emergency?: boolean;
  independentlyPaired?: boolean;
  remoteAccess?: boolean;
  adopt?: CloudConnection["adoptPlannedHandover"];
} = {}) {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-box-move-"));
  onTestFinished(async () => {
    vi.restoreAllMocks();
    await rm(stateDir, { recursive: true });
  });
  const { db, node } = venue;
  const sourceNodeId = await seedNode(db);
  const nodeId = await seedNode(db);
  const operationId = randomUUID();
  const venueId = randomUUID();
  const sourceInstallationId = randomUUID();
  const operationDir = join(stateDir, HANDOVER_DIR, operationId);
  const tunnelDir = join(stateDir, "tunnel");
  await mkdir(operationDir, { recursive: true });
  await mkdir(tunnelDir);
  const successorTunnelPublicKey = randomBytes(32).toString("base64");
  await writeFile(join(tunnelDir, "public-key"), successorTunnelPublicKey);
  const cloudKeys = await keepCloudHandoverKeys(operationDir, {
    sourceInstallationId,
    successorTunnelPublicKey,
    ...(!remoteAccess && { remoteAccess }),
  });
  const binding = {
    operationId,
    scenario: operationScenario,
    venue: { country: "GB", taxId: "123456789", environment: "preproduction" },
    sourceNodeId,
    destinationNodeId: nodeId,
    membership: { term: 1, digest: "a".repeat(64) },
  } satisfies HandoverBinding;
  await establishNodeIdentity({ ownerDb: db, node, ring }, nodeId);
  const privateKey = await readNodeIdentityKey(node, ring, nodeId);
  const signer = { nodeId, privateKey };
  const acceptance = signEnvelope(
    "acceptance",
    {
      binding: wrongAcceptance ? { ...binding, operationId: randomUUID() } : binding,
      indicatorDigest: "b".repeat(64),
      acceptedAtMs: Date.now(),
      cloudKeys: replaceKeys(cloudKeys),
    },
    signer,
  );
  await withNodeTransaction(node, async (tx) => {
    await beginHandoverOperationTx(tx, {
      nodeId,
      operationId,
      role: "destination",
      scenario: operationScenario,
      sourceNodeId,
      destinationNodeId: wrongDestination ? sourceNodeId : nodeId,
      binding: { ...binding },
      fingerprint: bindingFingerprint(binding),
      state: operationState,
      waitingReason: null,
    });
    if (accepted)
      await appendHandoverEventTx(tx, {
        nodeId,
        operationId,
        kind: "copy_accepted",
        detail: {},
        envelope: JSON.stringify(acceptance),
      });
  });
  if (activation) {
    const [person] = await seedPersons(db, { displayName: "Test manager" });
    await db.insert(handoverActivations).values({
      operationId,
      scenario: activation,
      sourceNodeId: wrongActivationSource ? await seedNode(db) : sourceNodeId,
      destinationNodeId: wrongActivationDestination ? sourceNodeId : nodeId,
      evidence: signEnvelope("relinquishment", { binding }, signer),
      personId: person!.id,
      activatedAt: new Date().toISOString(),
    });
  }
  async function holdChart(contactUrl = "https://source.example.test", term = 2) {
    const body: MembershipDocumentBody = {
      term,
      nodes: [
        {
          nodeId: sourceNodeId,
          standing: staleChart ? "serving-primary" : emergency ? "sell-only" : "serving-secondary",
          contactUrl,
        },
        {
          nodeId,
          standing: staleChart ? "serving-secondary" : "serving-primary",
          contactUrl: "https://successor.example.test",
        },
      ],
    };
    await writeNodeMembership(db, {
      body,
      signerNodeId: sourceSignedChart ? sourceNodeId : nodeId,
      signature: signDocumentBody(
        body,
        sourceSignedChart ? generateNodeKeyPair().privateKey : privateKey,
      ),
      endorsements: [],
    });
  }
  await holdChart();
  const cloudOptions: Parameters<typeof createCloudConnection>[0] = {
    stateDir,
    tunnelDir,
    environment: environment === "production" ? "production" : "test",
    origin,
    readVenueId: async () => venueId,
    readVenueName: async () => "Test venue",
    recordVenueId: async () => {},
    forgetVenueId: async () => {},
  };
  const cloud = createCloudConnection(cloudOptions);
  if (emergency) {
    const { cloudPrivateKey } = JSON.parse(
      await readFile(join(operationDir, "cloud-keys.json"), "utf8"),
    );
    const writeState = (file: string, value: object) =>
      writeFile(join(stateDir, file), JSON.stringify(value), { mode: 0o600 });
    await mkdir(join(stateDir, "cloud"));
    await writeState(CLOUD_EMERGENCY_SPARE_FILE, {
      origin,
      venueId,
      sourceInstallationId,
      sourceNodeId,
      nodeId,
      ...cloudKeys,
      ...(!remoteAccess && { remoteAccess }),
      cloudPrivateKey,
    });
    if (independentlyPaired)
      await writeState(CLOUD_CONNECTION_FILE, {
        version: 4,
        origin,
        privateKey: cloudPrivateKey,
        publicKey: cloudKeys.successorCloudPublicKey,
      });
  }
  const requests: { url: string; installationId: string; body: unknown }[] = [];
  const nonce = randomBytes(32).toString("base64url");
  const reply = vi.fn(() => new Response(null, { status: 503 }));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const proof = verifyMachine(
      JSON.parse(String(init?.body)),
      cloudKeys.successorCloudPublicKey,
      origin,
      String(url).endsWith("/renew")
        ? "renew"
        : emergency
          ? "emergency-handover"
          : "planned-handover",
      Date.now(),
    );
    requests.push({
      url: String(url),
      installationId: proof.installationId,
      body: JSON.parse(proof.body),
    });
    return reply();
  });
  const log = vi.fn();
  const makePass = () =>
    cloudMove(
      { db, node, nodeId, ring },
      {
        config: { stateDir, tunnelControlDir: tunnelDir },
        chartPost: { settled: chartPost },
        log,
        cloudConnection: {
          ...cloud,
          adoptPlannedHandover: adopt ?? cloud.adoptPlannedHandover,
          plannedHandoverVenue() {
            onEligibility();
            return cloud.plannedHandoverVenue();
          },
        },
        cloudPrimary: () => true,
      },
    );
  const pass = makePass();
  async function openSource(pinned: boolean, protocol: "https" | "http", confirms = false) {
    const mint = () =>
      mintSelfSignedServerCert({
        hostnames: ["localhost"],
        ipAddresses: ["127.0.0.1"],
        now: new Date(),
      });
    const tls = mint();
    const queries: unknown[] = [];
    const app = new Hono();
    app.post("/api/node/peer-status", async (c) => {
      queries.push(
        verifyEnvelope(await c.req.json(), "query", () => nodeSigningPublicKey(privateKey)),
      );
      if (!confirms) return c.body(null, 403);
      const payload = encodePlannedHandoverConfirmation({
        origin,
        venueId,
        sourceInstallationId,
        operationId,
        successorNodeId: nodeId,
        challengeNonce: nonce,
        ...cloudKeys,
      });
      return c.json({
        payload: payload.toString("base64url"),
        signature: randomBytes(64).toString("base64url"),
      });
    });
    const handle = getRequestListener(app.fetch);
    const server =
      protocol === "https"
        ? createHttpsServer({ key: tls.serverKeyPem, cert: tls.serverCertPem }, handle)
        : createHttpServer(handle);
    const listener = await retainHttpListener("127.0.0.1", server);
    onTestFinished(() => listener.close());
    const contactUrl = `${protocol}://127.0.0.1:${listener.port}`;
    await writeMirrorLink(node, nodeId, {
      originNodeId: sourceNodeId,
      originUrl: contactUrl,
      boxHostname: "source.local",
      boxCaPem: pinned ? tls.caCertPem : mint().caCertPem,
    });
    await holdChart(contactUrl);
    reply.mockReturnValueOnce(Response.json({ nonce }));
    return queries;
  }
  return {
    run: async () => pass?.(new AbortController().signal),
    requests,
    log,
    reply,
    successorTunnelPublicKey,
    readNomination: () => readFile(join(stateDir, CLOUD_EMERGENCY_SPARE_FILE), "utf8"),
    stateDir,
    cloudOptions,
    cloudPublicKey: cloudKeys.successorCloudPublicKey,
    sourceInstallationId,
    operationId,
    venueId,
    restart: async () => makePass()?.(new AbortController().signal),
    replaceChart: () => holdChart(undefined, 3),
    rotateKey: () => writeFile(join(tunnelDir, "public-key"), randomBytes(32).toString("base64")),
    openSource,
    expectedQuery: {
      valid: true,
      signerNodeId: nodeId,
      body: { purpose: "cloud-handover", operationId, nonce, ...cloudKeys },
    },
    expectedChallenge: {
      url: "https://cloud.example.test/api/installations/planned-handover/challenge",
      installationId: sourceInstallationId,
      body: ["planned-handover-challenge", cloudKeys.successorCloudPublicKey],
    },
    readAttempt: async () =>
      JSON.parse(await readFile(join(operationDir, "cloud-keys.json"), "utf8")),
  };
}

it.each([
  ["a chart still naming the former primary", { staleChart: true }],
  ["a chart the promoted box did not sign", { sourceSignedChart: true }],
  ["an operation still waiting for activation", { operationState: "filing_assumed" }],
  ["an operation naming another destination", { wrongDestination: true }],
  ["a committed emergency activation", { activation: "emergency" }],
  ["an emergency operation", { operationScenario: "emergency" }],
  ["an operation without a committed promotion", { activation: null }],
  ["an activation naming another source", { wrongActivationSource: true }],
  ["an activation naming another destination", { wrongActivationDestination: true }],
  ["an operation without a saved acceptance", { accepted: false }],
  ["a saved acceptance for a different operation", { wrongAcceptance: true }],
  ["a saved acceptance without Cloud keys", { replaceKeys: () => null }],
  [
    "a saved acceptance with an unreadable signing key",
    {
      replaceKeys: (keys: CloudHandoverKeys) => ({
        ...keys,
        successorCloudPublicKey: "unreadable",
      }),
    },
  ],
  [
    "a saved acceptance with a non-signing key",
    {
      replaceKeys: (keys: CloudHandoverKeys) => ({
        ...keys,
        successorCloudPublicKey: generateKeyPairSync("x25519")
          .publicKey.export({ format: "der", type: "spki" })
          .toString("base64url"),
      }),
    },
  ],
] as const)("leaves Cloud untouched for %s", async (_reason, options) => {
  const box = await setup(options);
  await box.run();
  expect(box.requests).toEqual([]);
  expect((await box.readAttempt()).attempted).toBeUndefined();
});

it.each([
  ["https", true, true, "preproduction"],
  ["https", true, true, "production"],
  ["https", false, false, "preproduction"],
  ["http", true, false, "preproduction"],
] as const)(
  "asks the former box over %s with the expected authority (%s, %s, %s)",
  async (protocol, pinned, reachesPeer, environment) => {
    const box = await setup({ environment });
    const queries = await box.openSource(pinned, protocol);
    await box.run();
    expect(box.requests).toEqual([box.expectedChallenge]);
    expect((await box.readAttempt()).attempted).toBe(true);
    if (reachesPeer) expect(queries).toMatchObject([box.expectedQuery]);
    else expect(queries).toEqual([]);
  },
);

const emergencyMove = {
  emergency: true,
  operationScenario: "emergency",
  activation: "emergency",
} as const;

it.each([
  ["planned", "production", "on"],
  ["planned", "production", "never on"],
  ["planned", "production", "turned off"],
  ["planned", "preproduction", "on"],
  ["planned", "preproduction", "never on"],
  ["emergency", "production", "on"],
  ["emergency", "production", "never on"],
  ["emergency", "production", "turned off"],
  ["emergency", "preproduction", "on"],
] as const)(
  "stays connected after a move and a restart (%s, %s, access from outside %s)",
  async (move, environment, access) => {
    const remoteAccess = access === "on";
    const hasAddress = access !== "never on";
    const planned = move === "planned";
    const box = await setup({ ...(!planned && emergencyMove), environment, remoteAccess });
    if (planned) await box.openSource(true, "https", true);
    const installationId = randomUUID();
    const { venueId, cloudOptions } = box;
    const placement = {
      version: 1,
      installationId,
      venueId,
      address: "10.77.1.2",
      port: 443,
      endpoint: "gw.example.test:51820",
      peerPublicKey: box.successorTunnelPublicKey,
      gatewayPublicKey: randomBytes(32).toString("base64"),
    };
    // Cloud leaves the address out of its answer when the former box never had one.
    box.reply.mockReturnValueOnce(
      Response.json({ installationId, venueId, ...(hasAddress && { placement }) }),
    );
    const expires = Date.now() + 3_600_000;
    const lease = [
      "waitron-cloud-access-v1",
      origin,
      randomBytes(32).toString("base64url"),
      randomUUID(),
      installationId,
      venueId,
      cloudOptions.environment,
      box.cloudPublicKey,
      expires - 3_600_000,
      expires,
      "control",
    ];
    box.reply.mockReturnValueOnce(
      Response.json({
        installationId,
        venueId,
        organisationId: randomUUID(),
        legalBusinessId: randomUUID(),
        environment: cloudOptions.environment,
        revision: 0,
        revokedAt: null,
        lastContactAt: null,
        leaseExpiresAt: new Date(expires).toISOString(),
        services: ["continuous_backup", "remote_access", "retained_snapshots"].map((service) => {
          const placed = service === "remote_access" && hasAddress;
          return {
            service,
            state: placed ? "provisioning" : "unconfigured",
            configuration: placed ? placement : {},
            health: "unknown",
            failure: null,
            observedAt: null,
          };
        }),
        lease: {
          payload: Buffer.from(JSON.stringify(lease)).toString("base64url"),
          signature: randomBytes(64).toString("base64url"),
        },
      }),
    );

    await box.run();

    expect(box.log.mock.calls).toEqual([]);
    const restarted = createCloudConnection(cloudOptions);
    expect(await restarted.status()).toMatchObject({
      state: "complete",
      environment: cloudOptions.environment,
      registration: { installationId, venueId },
      installation: { state: "active" },
      remoteAccessEnabled: remoteAccess,
    });
    await restarted.syncTunnel();
    expect(existsSync(join(box.stateDir, "tunnel", "peer.json"))).toBe(remoteAccess);
    await box.restart();
    expect(box.requests.map(({ url }) => url.split("/installations/")[1])).toEqual([
      ...(planned ? ["planned-handover/challenge", "planned-handover"] : ["emergency-handover"]),
      "renew",
    ]);
  },
);

it("still runs a planned Cloud move with damaged emergency state", async () => {
  const box = await setup();
  await mkdir(join(box.stateDir, "cloud"));
  await writeFile(join(box.stateDir, CLOUD_EMERGENCY_SPARE_FILE), "{", { mode: 0o600 });
  await box.run();
  expect(box.requests).toEqual([box.expectedChallenge]);
  expect(box.log).toHaveBeenCalledWith("warn", "cloud.emergency_handover_failed", {
    errorCode: "cloud.state_invalid",
  });
});

it("waits for the membership chart post before checking whether it can send a move", async () => {
  const events: string[] = [];
  let release = () => {};
  const chartPost = new Promise<void>((resolve) => {
    release = () => {
      events.push("chart post settled");
      resolve();
    };
  });
  const box = await setup({
    chartPost,
    onEligibility: () => events.push("read eligibility"),
  });
  const pass = box.run();
  release();
  await pass;
  expect(events[0]).toBe("chart post settled");
  expect(box.requests).toEqual([box.expectedChallenge]);
});

it("reuses the committed emergency move's exact chart when Cloud intake is uncertain", async () => {
  const box = await setup(emergencyMove);
  await box.run();
  expect(box.requests).toHaveLength(1);
  expect(box.requests[0]).toMatchObject({
    url: `${origin}/api/installations/emergency-handover`,
    installationId: box.sourceInstallationId,
    body: [
      "waitron-cloud-emergency-handover-v1",
      origin,
      box.venueId,
      box.sourceInstallationId,
      box.operationId,
      expect.any(String),
    ],
  });
  await box.replaceChart();
  await box.restart();
  expect(box.requests).toEqual([box.requests[0], box.requests[0]]);
});

it.each(["matching", "wrong key", "adoption refused"])(
  "keeps the staged keys until an emergency reply is adopted (%s)",
  async (scenario) => {
    const adopt = vi.fn<CloudConnection["adoptPlannedHandover"]>(
      async (_successor, authorized) => scenario !== "adoption refused" && authorized(),
    );
    const box = await setup({ ...emergencyMove, adopt });
    const { venueId, successorTunnelPublicKey: tunnelPublicKey } = box,
      installationId = randomUUID();
    box.reply.mockReturnValueOnce(
      Response.json({
        installationId,
        venueId,
        placement: {
          installationId,
          venueId,
          address: "10.77.1.2",
          port: 443,
          endpoint: "gw.example.test:51820",
          peerPublicKey:
            scenario === "wrong key" ? randomBytes(32).toString("base64") : tunnelPublicKey,
          gatewayPublicKey: randomBytes(32).toString("base64"),
        },
      }),
    );
    await box.run();
    if (scenario === "matching") {
      const [successor] = adopt.mock.lastCall ?? [];
      expect(successor).toMatchObject({ installationId, venueId, tunnelPublicKey });
      await expect(box.readNomination()).rejects.toMatchObject({ code: "ENOENT" });
    } else {
      expect(adopt).toHaveBeenCalledTimes(scenario === "wrong key" ? 0 : 1);
      expect(JSON.parse(await box.readNomination()).refused).toBe(
        scenario === "wrong key" ? true : undefined,
      );
    }
  },
);

it.each(["uncommitted", "rotated", "independently paired", "unactivated"] as const)(
  "keeps Cloud untouched with an %s emergency move",
  async (scenario) => {
    const box = await setup({
      ...emergencyMove,
      activation: scenario === "uncommitted" ? null : "emergency",
      independentlyPaired: scenario === "independently paired",
      ...(scenario === "unactivated" ? { operationState: "filing_assumed" as const } : {}),
    });
    if (scenario === "rotated") await box.rotateKey();
    await box.run();
    expect(box.requests).toEqual([]);
  },
);

it("waits for Cloud's retry time after it throttles an emergency move", async () => {
  const box = await setup(emergencyMove);
  box.reply.mockReturnValueOnce(
    new Response(null, { status: 429, headers: { "retry-after": "60" } }),
  );
  const before = Date.now();
  await box.run();
  const { retryAt, refused } = JSON.parse(await box.readNomination());
  expect(retryAt).toBeGreaterThanOrEqual(before + 60000);
  expect(retryAt).toBeLessThanOrEqual(Date.now() + 60000);
  expect(refused).toBeUndefined();
  expect(box.log).not.toHaveBeenCalled();
  await box.restart();
  expect(box.requests).toHaveLength(1);
  vi.spyOn(Date, "now").mockReturnValue(retryAt + 1);
  await box.restart();
  expect(box.requests).toHaveLength(2);
});

it("reports an unconfirmed emergency move when the connection drops, and sends it again", async () => {
  const box = await setup(emergencyMove);
  box.reply.mockImplementationOnce(() => {
    throw new TypeError("fetch failed");
  });
  await box.run();
  expect(box.log).toHaveBeenCalledWith("warn", "cloud.emergency_handover_failed", {
    operationId: box.operationId,
    reason: "submit_or_renewal_unconfirmed",
  });
  const staged = JSON.parse(await box.readNomination());
  expect(staged).toMatchObject({ operationId: box.operationId, chart: expect.any(String) });
  expect(staged.refused).toBeUndefined();
  await box.restart();
  expect(box.requests).toEqual([box.requests[0], box.requests[0]]);
});

it("sends no emergency move while other users may read its staged keys", async () => {
  const box = await setup(emergencyMove);
  await chmod(join(box.stateDir, CLOUD_EMERGENCY_SPARE_FILE), 0o644);
  await box.run();
  expect(box.requests).toEqual([]);
  expect(box.log).toHaveBeenCalledWith("warn", "cloud.emergency_handover_failed", {
    errorCode: "cloud.state_invalid",
  });
});
