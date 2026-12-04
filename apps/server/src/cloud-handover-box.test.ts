import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:https";
import { getRequestListener } from "@hono/node-server";
import { verifyMachine } from "@waitron/contract";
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
import { signDocumentBody, type MembershipDocumentBody } from "@waitron/membership";
import {
  appendHandoverEventTx,
  beginHandoverOperationTx,
  NODE_MIGRATIONS,
  writeMirrorLink,
} from "@waitron/node-db";
import { HANDOVER_DIR } from "@waitron/store";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { createCloudConnection } from "./cloud-client.js";
import { cloudMove } from "./cloud-handover-box.js";
import { keepCloudHandoverKeys } from "./cloud-handover-keys.js";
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
  operationScenario = "controlled",
  activation = "controlled",
  accepted = true,
}: {
  staleChart?: boolean;
  operationScenario?: HandoverBinding["scenario"];
  activation?: HandoverBinding["scenario"] | null;
  accepted?: boolean;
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
      binding,
      indicatorDigest: "b".repeat(64),
      acceptedAtMs: Date.now(),
      cloudKeys: { ...cloudKeys },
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
      destinationNodeId: nodeId,
      binding: { ...binding },
      fingerprint: bindingFingerprint(binding),
      state: "activated",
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
      sourceNodeId,
      destinationNodeId: nodeId,
      evidence: signEnvelope("relinquishment", { binding }, signer),
      personId: person!.id,
      activatedAt: new Date().toISOString(),
    });
  }
  async function holdChart(contactUrl = "https://source.example.test") {
    const body: MembershipDocumentBody = {
      term: 2,
      nodes: [
        {
          nodeId: sourceNodeId,
          standing: staleChart ? "serving-primary" : "serving-secondary",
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
      signerNodeId: nodeId,
      signature: signDocumentBody(body, privateKey),
      endorsements: [],
    });
  }
  await holdChart();
  const cloud = createCloudConnection({
    stateDir,
    environment: "test",
    origin,
    readVenueId: async () => venueId,
    readVenueName: async () => "Test venue",
    recordVenueId: async () => {},
    forgetVenueId: async () => {},
  });
  const requests: { url: string; installationId: string; body: unknown }[] = [];
  const nonce = randomBytes(32).toString("base64url");
  const reply = vi.fn(() => new Response(null, { status: 503 }));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const proof = verifyMachine(
      JSON.parse(String(init?.body)),
      cloudKeys.successorCloudPublicKey,
      origin,
      "planned-handover",
      Date.now(),
    );
    requests.push({
      url: String(url),
      installationId: proof.installationId,
      body: JSON.parse(proof.body),
    });
    return reply();
  });
  const pass = cloudMove(
    { db, node, nodeId, ring },
    {
      config: { stateDir, tunnelControlDir: tunnelDir, environment: "preproduction" },
      chartPost: { settled: Promise.resolve() },
      log: () => {},
      cloudConnection: cloud,
      cloudPrimary: () => true,
    },
  )!;
  async function openSource(pinned: boolean) {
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
      return c.body(null, 403);
    });
    const server = createServer(
      { key: tls.serverKeyPem, cert: tls.serverCertPem },
      getRequestListener(app.fetch),
    );
    const listener = await retainHttpListener("127.0.0.1", server);
    onTestFinished(() => listener.close());
    const contactUrl = `https://127.0.0.1:${listener.port}`;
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
    run: () => pass(new AbortController().signal),
    requests,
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
  ["a committed emergency activation", { activation: "emergency" }],
  ["an emergency operation", { operationScenario: "emergency" }],
  ["an operation without a committed promotion", { activation: null }],
  ["an operation without a saved acceptance", { accepted: false }],
] as const)("leaves Cloud untouched for %s", async (_reason, options) => {
  const box = await setup(options);
  await box.run();
  expect(box.requests).toEqual([]);
  expect((await box.readAttempt()).attempted).toBeUndefined();
});

it.each([true, false])("asks only the old box under the pinned authority (%s)", async (pinned) => {
  const box = await setup();
  const queries = await box.openSource(pinned);
  await box.run();
  expect(box.requests).toEqual([box.expectedChallenge]);
  expect((await box.readAttempt()).attempted).toBe(true);
  if (pinned) expect(queries).toMatchObject([box.expectedQuery]);
  else expect(queries).toEqual([]);
});
