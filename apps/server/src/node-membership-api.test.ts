import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  readNodeMembership,
  withNodeTransaction,
  withTransaction,
  writeNodeMembership,
  writeNodeMembershipTx,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { loadKeyRing, nodeSigningPublicKey, type KeyRing } from "@waitron/credentials";
import {
  endorseKey,
  generateNodeKeyPair,
  signDocumentBody,
  type MembershipDocumentBody,
  type NodeStanding,
  type SignedMembershipDocument,
} from "@waitron/membership";
import {
  NODE_MIGRATIONS,
  readHandoverRestriction,
  recordHandoverRestrictionTx,
} from "@waitron/node-db";
import { AppError } from "@waitron/shared";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import { createHandoverGate } from "./handover-gate.js";
import {
  stepDown,
  type StepDownDeps,
  type StepDownRequest,
  type StepDownResult,
} from "./handover-stepdown.js";
import {
  applyCloudEmergencyChart,
  mountNodeMembershipApi,
  type NodeMembershipApiDeps,
} from "./node-membership-api.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";

const RING: KeyRing = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 0xe).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

function chart(
  term: number,
  signer: { nodeId: string; privateKey: string },
  nodes: readonly [string, NodeStanding][],
): SignedMembershipDocument {
  const body: MembershipDocumentBody = {
    term,
    nodes: nodes.map(([nodeId, standing], i) => ({
      nodeId,
      contactUrl: `https://box-${i}`,
      standing,
    })),
  };
  return {
    body,
    signerNodeId: signer.nodeId,
    signature: signDocumentBody(body, signer.privateKey),
    endorsements: [],
  };
}

describe("POST /api/node/membership", () => {
  const suite = useVenueDb({
    migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS],
  });

  async function boxes(options: { selling?: boolean; fullStart?: boolean } = {}) {
    const db = suite.db;
    await seedVenue(db);
    const self = await seedNode(db);
    const peer = await seedNode(db);
    for (const nodeId of [self, peer])
      await establishNodeIdentity({ ownerDb: db, node: suite.node, ring: RING }, nodeId);
    const peerSigner = {
      nodeId: peer,
      privateKey: await readNodeIdentityKey(suite.node, RING, peer),
    };
    const held = chart(4, peerSigner, [
      [self, "serving-primary"],
      [peer, "serving-secondary"],
    ]);
    await writeNodeMembership(db, held);
    const stepDown = vi.fn<(request: StepDownRequest) => Promise<StepDownResult>>(() =>
      Promise.resolve({ restarting: true, replayed: false }),
    );
    const deps: NodeMembershipApiDeps = { db, node: suite.node, nodeId: self };
    if (options.fullStart !== false) {
      deps.stepDown = stepDown;
      deps.selling = () => options.selling ?? true;
    }
    const app = new Hono();
    mountNodeMembershipApi(app, deps, () => {});
    return { db, self, peer, peerSigner, held, app, stepDown, deps };
  }

  async function hand(app: Hono, body: unknown): Promise<{ status: number; body: unknown }> {
    const response = await app.request("/api/node/membership", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  it("a newer chart that fences a selling box closes its gate, stops its outside work, restricts it and restarts", async () => {
    const { app, self, peer, peerSigner, stepDown, db } = await boxes();
    const fencing = chart(5, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    expect(await hand(app, { document: fencing })).toEqual({
      status: 200,
      body: { accepted: true },
    });
    expect(stepDown).toHaveBeenCalledTimes(1);
    expect(stepDown.mock.calls[0]![0]).toMatchObject({
      kind: "superseded",
      successorNodeId: peer,
      membershipTerm: 5,
    });
    expect(stepDown.mock.calls[0]![0].self).toBeDefined();
    expect(await readNodeMembership(db)).toEqual(fencing);
  });

  it("saves the Cloud chart before stepdown and repeats an interrupted stepdown", async () => {
    const { db, deps, self, peer, peerSigner, stepDown } = await boxes();
    const fencing = chart(5, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    const encoded = Buffer.from(JSON.stringify(fencing).padEnd(32768)).toString("base64url");
    const apply = () => applyCloudEmergencyChart(deps, encoded, () => {});
    stepDown.mockImplementationOnce(async () => {
      expect(await readNodeMembership(db)).toEqual(fencing);
      throw new Error("stepdown interrupted");
    });
    await expect(apply()).rejects.toThrow("stepdown interrupted");
    await expect(apply()).resolves.toBe(true);
    expect(stepDown.mock.calls[1]).toEqual([
      { kind: "superseded", successorNodeId: peer, membershipTerm: 5 },
    ]);
  });

  it("finishes the stop its newer held list owes when Cloud sends an older one", async () => {
    const { db, deps, self, peer, peerSigner, stepDown } = await boxes();
    const [older, newer] = [5, 6].map((term) =>
      chart(term, peerSigner, [
        [self, "sell-only"],
        [peer, "serving-primary"],
      ]),
    );
    await writeNodeMembership(db, newer!);
    const encoded = Buffer.from(JSON.stringify(older)).toString("base64url");
    const log = vi.fn();
    await expect(applyCloudEmergencyChart(deps, encoded, log)).resolves.toBe(false);
    expect(log).toHaveBeenCalledExactlyOnceWith("warn", "cloud.emergency_chart_refused", {
      reason: "not_newer",
    });
    const stop = { kind: "superseded" as const, successorNodeId: peer, membershipTerm: 6 };
    expect(stepDown.mock.calls).toEqual([[stop]]);
    expect(await readNodeMembership(db)).toEqual(newer);

    await withNodeTransaction(suite.node, (tx) =>
      recordHandoverRestrictionTx(tx, { nodeId: self, operationId: null, ...stop }),
    );
    await expect(applyCloudEmergencyChart(deps, encoded, log)).resolves.toBe(false);
    expect(stepDown).toHaveBeenCalledTimes(1);
  });

  it("judges a Cloud chart's signer against the list held when it is saved", async () => {
    const { db, deps, self, peer, peerSigner, stepDown } = await boxes();
    const selfSigner = {
      nodeId: self,
      privateKey: await readNodeIdentityKey(suite.node, RING, self),
    };
    const withoutSpare = chart(5, selfSigner, [
      [self, "serving-primary"],
      [peer, "sell-only"],
    ]);
    const received = chart(6, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    const encoded = Buffer.from(JSON.stringify(received)).toString("base64url");
    const log = vi.fn();
    let locked!: () => void, release!: () => void;
    const holding = new Promise<void>((resolve) => (locked = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    const replaced = withTransaction(db, async (tx) => {
      locked();
      await released;
      await writeNodeMembershipTx(tx, withoutSpare);
    });
    await holding;
    const applied = applyCloudEmergencyChart(deps, encoded, log);
    // A read made before the save's own transaction sees the old list by now.
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();
    await replaced;
    await expect(applied).resolves.toBe(false);
    expect(log).toHaveBeenCalledExactlyOnceWith("warn", "cloud.emergency_chart_refused", {
      reason: "signer_not_spare",
    });
    expect(await readNodeMembership(db)).toEqual(withoutSpare);
    expect(stepDown).not.toHaveBeenCalled();
  });

  it("refuses Cloud evidence that is stale, untrusted or has the wrong standings", async () => {
    const { db, deps, self, peer, peerSigner, held, stepDown } = await boxes();
    const standings: [string, NodeStanding][] = [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ];
    const selfSigner = {
      nodeId: self,
      privateKey: await readNodeIdentityKey(suite.node, RING, self),
    };
    const other = await seedNode(db);
    const valid = chart(5, peerSigner, standings);
    const currentChart = JSON.stringify(valid);
    const invalid = [
      chart(3, peerSigner, standings),
      chart(5, { ...peerSigner, privateKey: generateNodeKeyPair().privateKey }, standings),
      chart(5, selfSigner, standings),
      chart(5, peerSigner, [
        [self, "serving-secondary"],
        [peer, "serving-primary"],
      ]),
      chart(5, peerSigner, [...standings, [other, "serving-primary"]]),
      chart(5, peerSigner, [...standings, [other, "sell-only"], [other, "serving-secondary"]]),
    ].map((document) => Buffer.from(JSON.stringify(document)).toString("base64url"));
    for (const encoded of [
      ...invalid,
      Buffer.from(currentChart.padEnd(32769)).toString("base64url"),
      Buffer.from(currentChart).toString("base64url") + "=",
    ]) {
      await expect(applyCloudEmergencyChart(deps, encoded, () => {})).resolves.toBe(false);
      expect(await readNodeMembership(db)).toEqual(held);
    }
    expect(stepDown).not.toHaveBeenCalled();
  });

  it.each(["not_newer", "bad_signature", "signer_not_spare"] as const)(
    "warns and allows reconnect after %s",
    async (reason) => {
      const { db, deps, self, peerSigner, held, stepDown } = await boxes();
      const known = await seedNode(db);
      await establishNodeIdentity({ ownerDb: db, node: suite.node, ring: RING }, known);
      const signer = {
        not_newer: peerSigner,
        bad_signature: { ...peerSigner, privateKey: generateNodeKeyPair().privateKey },
        signer_not_spare: {
          nodeId: known,
          privateKey: await readNodeIdentityKey(suite.node, RING, known),
        },
      }[reason];
      const received = chart(reason === "not_newer" ? 3 : 5, signer, [
        [self, "sell-only"],
        [signer.nodeId, "serving-primary"],
      ]);
      const cloud = await installationFixture();
      const log = vi.fn();
      try {
        const options = {
          ...cloud.options,
          onEmergencyChart: (encoded: unknown) => applyCloudEmergencyChart(deps, encoded, log),
        };
        cloud.revoke(Buffer.from(JSON.stringify(received)).toString("base64url"));
        const client = createCloudConnection(options);
        expect((await client.revoke(async () => {})).installation?.state).toBe("revoked");
        expect(log).toHaveBeenCalledWith("warn", "cloud.emergency_chart_refused", {
          reason,
        });
        const restarted = createCloudConnection(options);
        expect((await restarted.status()).installation).toMatchObject({
          state: "revoked",
          emergencyChartUnconfirmed: true,
        });
        cloud.forgetPairings();
        const reconnected = await restarted.start(false, async () => {});
        expect(reconnected.state).toBe("awaiting_cloud");
        expect(reconnected.installation).toBeUndefined();
        expect(await readNodeMembership(db)).toEqual(held);
        expect(stepDown).not.toHaveBeenCalled();
      } finally {
        await cloud.close();
      }
    },
  );

  it("a newer chart that does not fence it is held, and the box keeps selling", async () => {
    const { app, self, peer, peerSigner, stepDown, db } = await boxes();
    const next = chart(5, peerSigner, [
      [self, "serving-primary"],
      [peer, "serving-secondary"],
    ]);
    expect(await hand(app, { document: next })).toEqual({ status: 200, body: { accepted: true } });
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(next);
  });

  it("an older chart or a different chart at the same term changes nothing", async () => {
    const { app, self, peer, peerSigner, stepDown, db, held } = await boxes();
    for (const term of [3, 4]) {
      const stale = chart(term, peerSigner, [
        [self, "sell-only"],
        [peer, "serving-primary"],
      ]);
      expect(await hand(app, { document: stale })).toEqual({
        status: 200,
        body: { accepted: false },
      });
    }
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(held);
  });

  it("a chart signed by an unknown key changes nothing", async () => {
    const { app, self, peer, stepDown, db, held } = await boxes();
    const stranger = { nodeId: peer, privateKey: generateNodeKeyPair().privateKey };
    const forged = chart(9, stranger, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    expect(await hand(app, { document: forged })).toEqual({
      status: 200,
      body: { accepted: false },
    });
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(held);
  });

  it("refuses the same chart body with a different signature or endorsement", async () => {
    const { app, self, held } = await boxes();
    const key = await readNodeIdentityKey(suite.node, RING, self);
    const endorsement = endorseKey(self, nodeSigningPublicKey(key), self, key);
    for (const document of [
      { ...held, signerNodeId: self, signature: signDocumentBody(held.body, key) },
      { ...held, endorsements: [endorsement] },
    ])
      expect(await hand(app, { document })).toEqual({ status: 200, body: { accepted: false } });
  });

  it("refuses a repeat whose signer was removed by the held chart", async () => {
    const { app, self, peer, peerSigner } = await boxes();
    const retirement = chart(5, peerSigner, [
      [self, "serving-primary"],
      [peer, "evicted"],
    ]);
    expect(await hand(app, { document: retirement })).toEqual({
      status: 200,
      body: { accepted: true },
    });
    expect(await hand(app, { document: retirement })).toEqual({
      status: 200,
      body: { accepted: false },
    });
  });

  it("a chart from a signer that a transaction committing while the request waits evicts is not held", async () => {
    const { app, self, peer, peerSigner, stepDown, db } = await boxes();
    const selfSigner = {
      nodeId: self,
      privateKey: await readNodeIdentityKey(suite.node, RING, self),
    };
    const eviction = chart(5, selfSigner, [
      [self, "serving-primary"],
      [peer, "evicted"],
    ]);
    const incoming = chart(6, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    let opened!: () => void;
    const evicting = new Promise<void>((resolve) => (opened = resolve));
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const writer = withTransaction(db, async (tx) => {
      await writeNodeMembershipTx(tx, eviction);
      opened();
      await released;
    });
    await evicting;
    let queued!: () => void;
    const waiting = new Promise<void>((resolve) => (queued = resolve));
    const lock = db.withWriteLock.bind(db);
    const spy = vi.spyOn(db, "withWriteLock").mockImplementation((work) => {
      queued();
      return lock(work);
    });
    try {
      const posting = hand(app, { document: incoming });
      await waiting;
      release();
      await writer;
      expect(await posting).toEqual({ status: 200, body: { accepted: false } });
    } finally {
      spy.mockRestore();
    }
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(eviction);
  });

  it("control: with that eviction already committed, the same chart is not held", async () => {
    const { app, self, peer, peerSigner, db } = await boxes();
    const selfSigner = {
      nodeId: self,
      privateKey: await readNodeIdentityKey(suite.node, RING, self),
    };
    const eviction = chart(5, selfSigner, [
      [self, "serving-primary"],
      [peer, "evicted"],
    ]);
    await writeNodeMembership(db, eviction);
    const incoming = chart(6, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    expect(await hand(app, { document: incoming })).toEqual({
      status: 200,
      body: { accepted: false },
    });
    expect(await readNodeMembership(db)).toEqual(eviction);
  });

  it("a body that is no chart answers only that it was not accepted", async () => {
    const { app, stepDown, db, held } = await boxes();
    for (const body of [{}, { document: "x" }, "not json", []]) {
      expect(await hand(app, body)).toEqual({ status: 200, body: { accepted: false } });
    }
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(held);
  });

  it("a restricted box stays restricted when handed an older chart", async () => {
    const { app, self, peer, peerSigner, db, held } = await boxes({ fullStart: false });
    const restriction = {
      nodeId: self,
      operationId: null,
      kind: "superseded" as const,
      successorNodeId: peer,
      membershipTerm: 4,
    };
    await withNodeTransaction(suite.node, (tx) => recordHandoverRestrictionTx(tx, restriction));
    const older = chart(3, peerSigner, [
      [self, "serving-primary"],
      [peer, "serving-secondary"],
    ]);
    expect(await hand(app, { document: older })).toEqual({
      status: 200,
      body: { accepted: false },
    });
    expect(await readNodeMembership(db)).toEqual(held);
    expect(await readHandoverRestriction(suite.node, self)).toMatchObject(restriction);
  });

  it("a removal from a till alone neither stops sales nor replaces the saved list", async () => {
    const { app, self, peer, peerSigner, held, stepDown, db } = await boxes();
    const document = chart(5, peerSigner, [
      [self, "evicted"],
      [peer, "serving-primary"],
    ]);
    expect((await hand(app, { document })).body).toEqual({ accepted: false });
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(held);
  });

  it("a restricted box holds a newer fencing chart without a second stepdown", async () => {
    const { app, self, peer, peerSigner, stepDown, db } = await boxes();
    const restriction = {
      nodeId: self,
      operationId: null,
      kind: "superseded" as const,
      successorNodeId: peer,
      membershipTerm: 4,
    };
    await withNodeTransaction(suite.node, (tx) => recordHandoverRestrictionTx(tx, restriction));
    const fencing = chart(6, peerSigner, [
      [self, "evicted"],
      [peer, "serving-primary"],
    ]);
    expect(await hand(app, { document: fencing })).toEqual({
      status: 200,
      body: { accepted: true },
    });
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(fencing);
    expect(await readHandoverRestriction(suite.node, self)).toMatchObject(restriction);
  });

  it("a box that is not selling holds a newer fencing chart without stepping down", async () => {
    const { app, self, peer, peerSigner, stepDown, db } = await boxes({ selling: false });
    const fencing = chart(5, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    expect(await hand(app, { document: fencing })).toEqual({
      status: 200,
      body: { accepted: true },
    });
    expect(stepDown).not.toHaveBeenCalled();
    expect(await readNodeMembership(db)).toEqual(fencing);
  });

  it("a fencing chart that names no serving main box stops the box with no successor named", async () => {
    const { app, self, peer, peerSigner, stepDown, db } = await boxes();
    const fencing = chart(5, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-secondary"],
    ]);
    expect(await hand(app, { document: fencing })).toEqual({
      status: 200,
      body: { accepted: true },
    });
    expect(stepDown).toHaveBeenCalledTimes(1);
    expect(stepDown.mock.calls[0]![0]).toMatchObject({
      kind: "superseded",
      successorNodeId: null,
      membershipTerm: 5,
    });
    expect(await readNodeMembership(db)).toEqual(fencing);
  });

  it("sending the held fencing chart again repairs a stepdown that failed", async () => {
    const { app, self, peer, peerSigner, stepDown } = await boxes();
    stepDown.mockRejectedValueOnce(new Error("the first check failed"));
    const fencing = chart(5, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    expect((await hand(app, { document: fencing })).status).toBe(500);
    const { signature, ...rest } = fencing;
    expect(await hand(app, { document: { signature, ...rest } })).toEqual({
      status: 200,
      body: { accepted: true },
    });
    expect(stepDown).toHaveBeenCalledTimes(2);
    expect(stepDown.mock.calls[1]![0]).toMatchObject({ successorNodeId: peer, membershipTerm: 5 });
  });

  it("a stepdown refused because another chart's stepdown got there first still answers", async () => {
    const { app, self, peer, peerSigner, stepDown } = await boxes();
    stepDown.mockRejectedValueOnce(new AppError("handover.restriction_conflict", {}));
    const fencing = chart(5, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    expect(await hand(app, { document: fencing })).toEqual({
      status: 200,
      body: { accepted: true },
    });
  });

  it("a chart that does not verify does not start a stepdown, even on a box holding a fencing chart", async () => {
    const { app, self, peer, peerSigner, stepDown, db } = await boxes();
    const fencing = chart(5, peerSigner, [
      [self, "sell-only"],
      [peer, "serving-primary"],
    ]);
    await writeNodeMembership(db, fencing);
    const forged = chart(9, { nodeId: peer, privateKey: generateNodeKeyPair().privateKey }, [
      [self, "serving-primary"],
    ]);
    for (const body of [{}, { document: forged }])
      expect(await hand(app, body)).toEqual({ status: 200, body: { accepted: false } });
    expect(stepDown).not.toHaveBeenCalled();
  });
});

describe("POST /api/node/membership with the real stepdown", () => {
  const suite = useVenueDb({
    migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS],
  });

  async function sellingBox() {
    const db = suite.db;
    await seedVenue(db);
    const self = await seedNode(db);
    const peer = await seedNode(db);
    await establishNodeIdentity({ ownerDb: db, node: suite.node, ring: RING }, peer);
    const signer = { nodeId: peer, privateKey: await readNodeIdentityKey(suite.node, RING, peer) };
    await writeNodeMembership(
      db,
      chart(4, signer, [
        [self, "serving-primary"],
        [peer, "serving-secondary"],
      ]),
    );
    const gate = createHandoverGate();
    const restart = vi.fn();
    const deps: StepDownDeps = {
      node: suite.node,
      nodeId: self,
      gate,
      duties: { aborts: [], closers: [] },
      close: () => Promise.resolve(),
      restart,
      log: () => {},
    };
    const app = new Hono();
    app.use("*", gate.middleware);
    mountNodeMembershipApi(
      app,
      {
        db,
        node: suite.node,
        nodeId: self,
        stepDown: (request) => stepDown(deps, request),
        selling: () => true,
      },
      () => {},
    );
    const send = async (body: string) => {
      const response = await app.request("/api/node/membership", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      return response.status;
    };
    return { self, peer, signer, send, restart };
  }

  it("two sends of the same fencing chart together step down once and answer both", async () => {
    const { self, peer, signer, send, restart } = await sellingBox();
    const body = JSON.stringify({
      document: chart(5, signer, [
        [self, "sell-only"],
        [peer, "serving-primary"],
      ]),
    });
    expect(await Promise.all([send(body), send(body)])).toEqual([200, 200]);
    await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
    expect(await readHandoverRestriction(suite.node, self)).toMatchObject({
      kind: "superseded",
      successorNodeId: peer,
      membershipTerm: 5,
    });
  });

  it("two different fencing charts sent together both answer and the box restarts once", async () => {
    const { self, peer, signer, send, restart } = await sellingBox();
    const fencing = (term: number) =>
      JSON.stringify({
        document: chart(term, signer, [
          [self, "sell-only"],
          [peer, "serving-primary"],
        ]),
      });
    expect(await Promise.all([send(fencing(5)), send(fencing(6))])).toEqual([200, 200]);
    await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
    expect(await readHandoverRestriction(suite.node, self)).toMatchObject({
      kind: "superseded",
      successorNodeId: peer,
    });
  });
});
