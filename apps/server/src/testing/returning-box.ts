import { Hono } from "hono";
import { ALL_MODULES } from "@waitron/composition";
import { nodeSigningPublicKey, type KeyRing } from "@waitron/credentials";
import { writeNodeMembership, type Database, type NodeDatabase } from "@waitron/db";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import {
  makeReturnedBatches,
  type ReturnedOriginals,
} from "@waitron/fiscal-verifactu/src/handover-return.js";
import { endorseKey, signDocumentBody, type CanonicalValue } from "@waitron/membership";
import { establishNodeIdentity, readNodeIdentityKey } from "../node-identity.js";
import { mountReturnRecordsApi } from "../return-records-api.js";
import { runReturnRecordsPass } from "../return-records.js";
import type { ReturnStops } from "../return-stop-alert.js";
import { systemClock } from "../till-backend.js";
import type { BillVenue } from "./bill-venue.js";
import { pinMainBoxKey } from "./pinned-main-box.js";
import { testTradingAdmission } from "./trading-admission.js";

/** Answers a pass of the old box sending its records to `spare` over the route that receives them;
 * the old box has its node identity already. */
export function returningOver(
  nodes: () => { old: NodeDatabase; spare: NodeDatabase; ring: KeyRing },
  modules: typeof ALL_MODULES = ALL_MODULES,
) {
  return async (
    old: BillVenue,
    spare: BillVenue,
    returnStops: ReturnStops = new Map(),
    now = () => new Date(),
    afterBatch = async () => {},
  ) => {
    const { ring, ...node } = nodes();
    const [source, receiver] = [old.cfg.nodeId, spare.cfg.nodeId];
    const sourceKey = await readNodeIdentityKey(node.old, ring, source);
    await establishNodeIdentity({ ownerDb: spare.db, node: node.spare, ring }, receiver);
    const receiverKey = await readNodeIdentityKey(node.spare, ring, receiver);
    const publicKey = nodeSigningPublicKey(sourceKey);
    await pinMainBoxKey(node.spare, receiver, { nodeId: source, publicKey });
    const body = {
      term: 2,
      nodes: [
        { nodeId: receiver, contactUrl: "https://new.test", standing: "serving-primary" as const },
        { nodeId: source, contactUrl: "https://old.test", standing: "sell-only" as const },
      ],
    };
    const chart = {
      body,
      signerNodeId: receiver,
      signature: signDocumentBody(body, receiverKey),
      endorsements: [endorseKey(receiver, nodeSigningPublicKey(receiverKey), source, sourceKey)],
    };
    await writeNodeMembership(spare.db, chart);
    await writeNodeMembership(old.db, chart);
    const app = new Hono();
    const shared = { ring, modules };
    const receiving = { ...shared, db: spare.db, node: node.spare, nodeId: receiver };
    const tradingContext = { nodeId: receiver, locale: "es", simplifiedInvoiceLimit: null };
    const idle = { requireWritable: () => {}, wake: () => {}, now };
    const { backend, clock } = spare;
    const trading = { admission: testTradingAdmission(), backend, clock };
    const deps = { ...receiving, ...idle, tradingContext, trading, returnStops };
    mountReturnRecordsApi(app, deps, () => {});
    return () =>
      runReturnRecordsPass({
        ...shared,
        db: old.db,
        node: node.old,
        nodeId: source,
        stopped: () => false,
        fetch: async (url, init) => {
          const answer = await app.request(String(url), init);
          await afterBatch();
          return answer;
        },
      });
  };
}

/** Every module, the invoice records sent back one to a batch, after a batch of an earlier box's that
 * holds none. */
export const ONE_RECORD_A_BATCH: typeof ALL_MODULES = ALL_MODULES.map((module) => {
  const seat = module.handover?.returnRecords;
  if (!module.fiscal || !seat) return module;
  const read: typeof seat.read = async (tx, source) =>
    (await seat.read(tx, source)).flatMap((payload) => {
      const batch = payload as unknown as ReturnedOriginals;
      return batch.records.flatMap((record) =>
        makeReturnedBatches({ ...batch, records: [record] }),
      ) as unknown as CanonicalValue[];
    });
  const readOthers: typeof seat.readOthers = async (tx, source) =>
    (await seat.read(tx, source))
      .slice(0, 1)
      .map((batch) => Object.fromEntries(Object.keys(batch as object).map((key) => [key, []])));
  const returnRecords = { ...seat, read, readOthers };
  return { ...module, handover: { ...module.handover, returnRecords } };
});

/** What the receiving route files with, for a suite that has it file nothing. */
export function returnTrading(db: Database) {
  const clock = systemClock();
  const environment = "preproduction";
  const seat = { clock, db, environment, deploymentEnvironment: environment } as const;
  return { admission: testTradingAdmission(), backend: new VerifactuBackend(seat), clock };
}
