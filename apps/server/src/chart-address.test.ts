import { beforeEach, describe, expect, it } from "vitest";
import {
  loadKeyRing,
  sealNodeSigningKeyTx,
  setPairLinkStateTx,
  writePairLinkTx,
} from "@waitron/credentials";
import {
  CORE_MIGRATIONS,
  readNodeMembership,
  withNodeTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { endorseKey, generateNodeKeyPair, signDocumentBody } from "@waitron/membership";
import {
  beginHandoverOperationTx,
  NODE_MIGRATIONS,
  recordHandoverRestrictionTx,
} from "@waitron/node-db";
import { proposePrimaryChartAddress } from "./chart-address.js";

const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const main = { nodeId: "12345678-1000-4000-8000-000000000001", ...generateNodeKeyPair() };
const spare = { nodeId: "spare", ...generateNodeKeyPair() };
const former = { nodeId: "former", ...generateNodeKeyPair() };
const retained = endorseKey(spare.nodeId, spare.publicKey, main.nodeId, main.privateKey);
const discarded = endorseKey(spare.nodeId, spare.publicKey, former.nodeId, former.privateKey);
const oldAddress = "https://box-1234.waitron.local:8443";
const spareAddress = "https://spare.waitron.local:8443";
const newOrigin = "https://waitron.local:9443";
const body = {
  term: 4,
  nodes: [
    { nodeId: main.nodeId, contactUrl: oldAddress, standing: "serving-primary" as const },
    { nodeId: spare.nodeId, contactUrl: spareAddress, standing: "serving-secondary" as const },
  ],
  revoked: [former.nodeId],
};
const held = {
  body,
  signerNodeId: main.nodeId,
  signature: signDocumentBody(body, main.privateKey),
  endorsements: [discarded, retained],
};
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });

beforeEach(async () => {
  await withNodeTransaction(suite.node, async (tx) => {
    await sealNodeSigningKeyTx(tx, ring, main.nodeId, main.privateKey);
    await writePairLinkTx(tx, ring, main.nodeId, {
      role: "streams",
      state: "streaming",
      peerNodeId: spare.nodeId,
      peerPublicKey: spare.publicKey,
      storeUrl: "https://spare.waitron.local:7443",
      venueId: "venue-1",
      accessKeyId: "access",
      secretAccessKey: "secret",
    });
  });
  await writeNodeMembership(suite.db, held);
});

function propose(advertisedOrigin = newOrigin) {
  return proposePrimaryChartAddress({
    db: suite.db,
    node: suite.node,
    ring,
    nodeId: main.nodeId,
    advertisedOrigin,
  });
}

describe("refreshing the primary's address", () => {
  it("changes one row, preserving revocations and only endorsements this main can carry", async () => {
    const next = (await propose())?.document;
    expect(next).toMatchObject({
      signerNodeId: main.nodeId,
      body: {
        term: 5,
        revoked: [former.nodeId],
        nodes: [
          { ...body.nodes[0], contactUrl: "https://box-1234.waitron.local:9443" },
          body.nodes[1],
        ],
      },
      endorsements: [retained],
    });
    expect(await readNodeMembership(suite.db)).toEqual(held);
    expect((await propose())?.document).toEqual(next);
  });

  it.each([oldAddress, spareAddress])(
    "keeps the chart at an unchanged or occupied address %s",
    async (origin) => {
      await expect(propose(origin)).resolves.toBeUndefined();
      expect(await readNodeMembership(suite.db)).toEqual(held);
    },
  );

  it("reuses a custom address that only an evicted box still has", async () => {
    const address = "https://register.example:9443";
    const removed = { nodeId: "removed", standing: "evicted" as const, contactUrl: address };
    const withRemoved = { ...body, nodes: [...body.nodes, removed] };
    await writeNodeMembership(suite.db, {
      ...held,
      body: withRemoved,
      signature: signDocumentBody(withRemoved, main.privateKey),
    });
    expect((await propose(address))?.document.body.nodes).toEqual([
      { ...body.nodes[0], contactUrl: address },
      body.nodes[1],
      removed,
    ]);
  });

  it("cannot sign over a chart that the main does not trust", async () => {
    const untrusted = { ...held, signature: signDocumentBody(body, spare.privateKey) };
    await writeNodeMembership(suite.db, untrusted);
    await expect(propose()).rejects.toMatchObject({ code: "membership.held_untrusted" });
    expect(await readNodeMembership(suite.db)).toEqual(untrusted);
  });

  it("leaves the chart alone while the spare's store is still joining", async () => {
    await withNodeTransaction(suite.node, (tx) => setPairLinkStateTx(tx, main.nodeId, "pending"));
    await expect(propose()).resolves.toBeUndefined();
    expect(await readNodeMembership(suite.db)).toEqual(held);
  });

  it("leaves the chart alone once the main is restricted", async () => {
    await withNodeTransaction(suite.node, (tx) =>
      recordHandoverRestrictionTx(tx, {
        nodeId: main.nodeId,
        operationId: null,
        kind: "superseded",
        successorNodeId: spare.nodeId,
        membershipTerm: 5,
      }),
    );
    await expect(propose()).resolves.toBeUndefined();
    expect(await readNodeMembership(suite.db)).toEqual(held);
  });

  it("leaves the chart alone when the link's spare is no longer serving", async () => {
    const retiredBody = {
      ...body,
      nodes: [body.nodes[0]!, { ...body.nodes[1]!, standing: "evicted" as const }],
    };
    const retired = {
      ...held,
      body: retiredBody,
      signature: signDocumentBody(retiredBody, main.privateKey),
    };
    await writeNodeMembership(suite.db, retired);
    await expect(propose()).resolves.toBeUndefined();
    expect(await readNodeMembership(suite.db)).toEqual(retired);
  });

  it("keeps the chart a handover is using", async () => {
    await withNodeTransaction(suite.node, (tx) =>
      beginHandoverOperationTx(tx, {
        nodeId: main.nodeId,
        operationId: "handover",
        role: "source",
        scenario: "controlled",
        sourceNodeId: main.nodeId,
        destinationNodeId: spare.nodeId,
        binding: {},
        fingerprint: "handover",
        state: "prepared",
        waitingReason: null,
      }),
    );
    await expect(propose()).resolves.toBeUndefined();
    expect(await readNodeMembership(suite.db)).toEqual(held);
  });
});
