import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, onTestFinished } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { loadKeyRing, nodeSigningPublicKey } from "@waitron/credentials";
import { openVenueDatabase, stampDeployment, writeNodeMembership } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { endorseKey, signDocumentBody } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { mountReturnRecordsApi } from "./return-records-api.js";
import { runReturnRecordsPass } from "./return-records.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import {
  inTx,
  provisionBillVenue,
  refundAsManager,
  seatedWith,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import * as cancel from "./testing/cancel-line.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { pinMainBoxKey } from "./testing/pinned-main-box.js";
import {
  billRevisionOf,
  printed,
  printReopened,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import { takeOver as recordSuccessor } from "./testing/taken-over.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const first = useVenueDb({ migrations, timeoutMs: 120_000 });
const second = useVenueDb({ migrations, timeoutMs: 120_000 });
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 10).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const manager = (on: BillVenue) => ({ personId: on.adminId, pin: "1234" });
const ok = (answer: Awaited<ReturnType<typeof send>>) =>
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);

async function oldBox() {
  const venue = await provisionBillVenue(first.db, { printReceipts: true });
  await stampDeployment(first.db, "preproduction");
  await establishNodeIdentity({ ownerDb: venue.db, node: first.node, ring }, venue.cfg.nodeId);
  return venue;
}

async function sell(on: BillVenue) {
  const billId = await tabWith(on, "Steak", "House salad");
  const paid = (await sale.payPart(on, billId, { reader: "37.00" }))!;
  return { billId, paid };
}
type Bill = Awaited<ReturnType<typeof sell>>;

async function saladOff(on: BillVenue, billId: string) {
  ok(await reopenInPlace(on, billId));
  const reasonId = await inTx(on, cancel.cancelReasonId);
  const allowed = { reasonId, approver: manager(on), closeConfirmed: true };
  ok(await cancel.cancelItemHttp(on.db, on.app, on.cookie, billId, 2, undefined, allowed));
}

/** The provider makes the refund, and `on` does not hear so until it asks again. */
async function giveBackUnheard(on: BillVenue, { billId, paid }: Bill) {
  on.card.scriptNextRefund({ made: "completed", answer: "throw" });
  ok(await refundAsManager(on, billId, paid, "12.00", { overpaid: true }));
}

/** The box that takes over from `from` in an emergency switch, on a last copy made now. */
async function takeOver(from: BillVenue): Promise<BillVenue> {
  const folder = await mkdtemp(join(tmpdir(), "waiting-refund-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.cfg };
  const switched = { series: "N", standard: true, scenario: "emergency" } as const;
  await recordSuccessor({ ...from, db, cfg }, switched);
  const environment = "preproduction";
  const seat = { clock: from.clock, db, environment, deploymentEnvironment: environment } as const;
  const backend = new VerifactuBackend(seat);
  const spare = { ...from, db, cfg, backend, app: from.appWith({ backend, box: { db, cfg } }) };
  await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  return spare;
}

async function returning(old: BillVenue, spare: BillVenue) {
  const [source, receiver] = [old.cfg.nodeId, spare.cfg.nodeId];
  const sourceKey = await readNodeIdentityKey(first.node, ring, source);
  await establishNodeIdentity({ ownerDb: spare.db, node: second.node, ring }, receiver);
  const receiverKey = await readNodeIdentityKey(second.node, ring, receiver);
  const publicKey = nodeSigningPublicKey(sourceKey);
  await pinMainBoxKey(second.node, receiver, { nodeId: source, publicKey });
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
  const shared = { ring, modules: ALL_MODULES };
  const receiving = { ...shared, db: spare.db, node: second.node, nodeId: receiver };
  const tradingContext = { nodeId: receiver, locale: "es", simplifiedInvoiceLimit: null };
  const idle = { requireWritable: () => {}, wake: () => {}, now: () => new Date() };
  mountReturnRecordsApi(app, { ...receiving, ...idle, tradingContext }, () => {});
  return () =>
    runReturnRecordsPass({
      ...shared,
      db: old.db,
      node: first.node,
      nodeId: source,
      stopped: () => false,
      fetch: async (url, init) => app.request(String(url), init),
    });
}

const admission = testTradingAdmission();
const check = (box: BillVenue) =>
  recoverTenderRefunds({ ...box, admission, refundProviderFor: async () => box.card });
const filedBy = (box: BillVenue, node: string) =>
  box.db.all(sql`select id from verifactu_records where node_id = ${node} order by id`);
const refundsOn = (box: BillVenue) =>
  box.db.all(sql`select state, applied_amount + tip_amount as amount from refunds`);
const billOn = (box: BillVenue, billId: string) =>
  box.db.all(sql`select status, settled_at as at from working_orders where id = ${billId}`);
const correctedOn = (box: BillVenue) =>
  box.db.all(sql`select total from sales where corrects_sale_id is not null order by rowid`);

it.each(["before", "after"])(
  "takes every invoice of the old box past a refund still waiting on a bill reopened %s the copy",
  async (when) => {
    const old = await oldBox();
    const copied = when === "after" ? await takeOver(old) : undefined;
    const bill = await sell(old);
    await saladOff(old, bill.billId);
    await giveBackUnheard(old, bill);
    const spare = copied ?? (await takeOver(old));
    for (let n = 0; n < 25; n++)
      await sale.payPart(old, await tabWith(old, "Steak"), { cash: "25.00" });
    const pass = await returning(old, spare);
    expect(await pass()).toBe("confirmed");
    expect(filedBy(old, old.cfg.nodeId)).toHaveLength(26);
    expect(filedBy(spare, old.cfg.nodeId)).toEqual(filedBy(old, old.cfg.nodeId));
    expect(refundsOn(spare)).toEqual([{ state: "pending", amount: 1200 }]);
    await check(spare);
    expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 1200 }]);
    expect(await pass()).toBe("confirmed");
    expect(correctedOn(spare)).toEqual([]);
    const [paid] = old.db.all<{ at: string }>(sql`select settled_at as at from payments`);
    const shown = when === "after" ? { status: "settled", ...paid } : { status: "open", at: null };
    expect(billOn(spare, bill.billId)).toEqual([shown]);
  },
);

it.each(["open", "closed"])(
  "completes, with no correction yet, the refund of a bill reopened after a copy that held it %s",
  async (there) => {
    const old = await oldBox();
    const { tabId: billId } = await seatedWith(old, "Steak", "House salad");
    const pay = async () => (await sale.payPart(old, billId, { reader: "37.00" }))!;
    let spare: BillVenue, paid: Awaited<ReturnType<typeof pay>>;
    if (there === "open") {
      spare = await takeOver(old);
      paid = await pay();
    } else {
      paid = await pay();
      spare = await takeOver(old);
    }
    await saladOff(old, billId);
    await giveBackUnheard(old, { billId, paid });
    const held = billOn(spare, billId);
    const pass = await returning(old, spare);
    expect(await pass()).toBe("confirmed");
    expect(filedBy(spare, old.cfg.nodeId)).toEqual(filedBy(old, old.cfg.nodeId));
    expect(billOn(spare, billId)).toEqual(held);
    await check(spare);
    expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 1200 }]);
    expect(await pass()).toBe("confirmed");
    expect(correctedOn(spare)).toEqual([]);
    // Once the refund is answered, a bill still open here closes as paid on the old box.
    const closed = there === "open" ? [{ status: "abandoned", at: null }] : held;
    expect(billOn(spare, billId)).toEqual(closed);
  },
);

it.each(["open", "placed"])(
  "takes a payment on account whose tip refund still waits on a bill never reopened: %s",
  async (status) => {
    const old = await oldBox();
    const spare = await takeOver(old);
    const party = await seatedWith(old, "Steak", "House salad");
    const tip = { ownReceipt: true, tip: "2.00", addedTip: "2.00" };
    await sale.payPart(old, party.tabId, { reader: "20.00" }, tip);
    if (status === "placed") await printed(old, party);
    const [{ saleId, tenderId }] = old.db.all<{ saleId: string; tenderId: string }>(
      sql`select sale_id as saleId, id as tenderId from tenders`,
    ) as [{ saleId: string; tenderId: string }];
    old.card.scriptNextRefund({ made: "completed", answer: "throw" });
    const url = `/api/transactions/${saleId}/refunds`;
    const amounts = { appliedAmount: "0.00", tipAmount: "2.00", reason: "Tip" };
    const body = { submissionId: randomUUID(), tenderId, ...amounts, override: manager(old) };
    ok(await send(old.app, old.cookie, "POST", url, body));
    expect(billOn(old, party.tabId)).toEqual([{ status, at: null }]);
    expect(await (await returning(old, spare))()).toBe("confirmed");
    expect(filedBy(spare, old.cfg.nodeId)).toEqual(filedBy(old, old.cfg.nodeId));
    expect(billOn(spare, party.tabId)).toMatchObject([{ status: "settled" }]);
    await check(spare);
    expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 200 }]);
  },
);

it.each(["open", "closed", "reopened again"])(
  "leaves the new box's own bill as it is, and corrects it once: %s there",
  async (there) => {
    const old = await oldBox();
    const { billId, ...bill } = await sell(old);
    await saladOff(old, billId);
    await giveBackUnheard(old, { ...bill, billId });
    const spare = await takeOver(old);
    await check(spare);
    const expectedEdit = await inTx(spare, (tx) => readBillEditState(tx, billId));
    const expectedRevision = await billRevisionOf(spare, billId);
    const answer = { answer: "normal", expectedRevision, expectedEdit };
    const url = `/api/working-orders/${billId}/copied-bill-answer`;
    ok(await send(spare.app, spare.cookie, "POST", url, answer));
    if (there !== "open") ok(await printReopened(spare, billId));
    if (there === "reopened again") ok(await reopenInPlace(spare, billId));
    const held = () =>
      [
        "working_orders",
        "working_order_lines",
        "bill_payments",
        "payments",
        "refunds",
        "sales",
      ].map((table) => spare.db.all(sql`select * from ${sql.identifier(table)} order by id`));
    const before = held();
    const pass = await returning(old, spare);
    for (let n = 0; n < 2; n++) expect(await pass()).toBe("confirmed");
    expect(held()).toEqual(before);
    if (there === "open") ok(await printReopened(spare, billId));
    expect(correctedOn(spare)).toEqual([{ total: -1200 }]);
  },
);
