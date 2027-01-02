import { attestTenderRefund } from "./tender-refund-sends.js";
import { readBillBalance } from "./bill-balance.js";
import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { bookedParty } from "./testing/booked-party.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { invoiceSeries, openVenueDatabase, stampDeployment } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { formatInvoiceNumber, listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAttempting, insertAttempting } from "@waitron/payments";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { centsToDecimal, workingOrderId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { closeReturnedRefundCorrected, raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { establishNodeIdentity } from "./node-identity.js";
import { mountOrdersApi } from "./orders-api.js";
import { refusedInvoices, returnStopAlertSource, type ReturnStops } from "./return-stop-alert.js";
import { warnMissingMoney } from "./return-money-alert.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import {
  inTx,
  capturedPendingPayment,
  provisionBillVenue,
  refundAsManager,
  seatedWith,
  send,
  strandedPending,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import * as cancel from "./testing/cancel-line.js";
import { changeThenPress, pressClose } from "./testing/exactly-paid-fixture.js";
import * as sale from "./testing/full-invoice-give-back.js";
import {
  billRevisionOf,
  printed,
  printReopened,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";
import { returningOver } from "./testing/returning-box.js";
import { takeOver as recordSuccessor } from "./testing/taken-over.js";
import { offerProducts } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";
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

async function saladOff(on: BillVenue, billId: string, line = 2, closed = true) {
  if (closed) ok(await reopenInPlace(on, billId));
  const reasonId = await inTx(on, cancel.cancelReasonId);
  const allowed = { reasonId, approver: manager(on) };
  seedUnserved(on, billId, line);
  ok(await cancel.cancelItemHttp(on.db, on.app, on.cookie, billId, line, undefined, allowed));
}

/** The provider makes the refund, and `on` does not hear so until it asks again. */
async function giveBackUnheard(on: BillVenue, { billId, paid }: Bill, plain = false) {
  on.card.scriptNextRefund({ made: "completed", answer: "throw" });
  ok(await refundAsManager(on, billId, paid, "12.00", plain ? {} : { overpaid: true }));
}

/** The box that takes over from `from` in an emergency switch, on a last copy made now. */
async function takeOver(
  from: BillVenue,
  scenario: "controlled" | "emergency" = "emergency",
): Promise<BillVenue> {
  const folder = await mkdtemp(join(tmpdir(), "waiting-refund-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.cfg };
  const activatedAt = new Date().toISOString();
  const switched = { series: "N", standard: true, scenario, activatedAt } as const;
  await recordSuccessor({ ...from, db, cfg }, switched);
  const environment = "preproduction";
  const seat = { clock: from.clock, db, environment, deploymentEnvironment: environment } as const;
  const backend = new VerifactuBackend(seat);
  const spare = { ...from, db, cfg, backend, app: from.appWith({ backend, box: { db, cfg } }) };
  await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  return spare;
}

const returning = returningOver(() => ({ old: first.node, spare: second.node, ring }));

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
    // A batch arriving after the refund's outcome closes a bill still unanswered here.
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

async function continueCopiedBill(spare: BillVenue, billId: string) {
  const expectedEdit = await inTx(spare, (tx) => readBillEditState(tx, billId));
  const expectedRevision = await billRevisionOf(spare, billId);
  const answer = { answer: "normal", expectedRevision, expectedEdit };
  const url = `/api/working-orders/${billId}/copied-bill-answer`;
  ok(await send(spare.app, spare.cookie, "POST", url, answer));
}

it.each(["open", "closed", "reopened again"])(
  "leaves the new box's own bill as it is, and corrects it once: %s there",
  async (there) => {
    const old = await oldBox();
    const { billId, ...bill } = await sell(old);
    await saladOff(old, billId);
    await giveBackUnheard(old, { ...bill, billId });
    const spare = await takeOver(old);
    await check(spare);
    await continueCopiedBill(spare, billId);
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

const uncorrected = async (box: BillVenue) =>
  (await inTx(box, listOpenIncidents)).filter(
    ({ code }) => code === "bill.returned_refund_uncorrected",
  );
const stopped = (box: BillVenue, stops: ReturnStops) =>
  inTx(box, (tx) => returnStopAlertSource(stops).read({ tx, now: new Date() }));

/** The number printed on the first receipt `box` issued. */
function firstReceiptOf(box: BillVenue) {
  const [first] = box.db.all<{ code: string; number: number }>(sql`select i.code,
    s.invoice_number as number from sales s join invoice_series i on i.id = s.series_id
    order by s.rowid`);
  return formatInvoiceNumber(first!.code, first!.number);
}

/** The invoice number of the order the alert opens on the Dashboard. */
async function openedFrom(box: BillVenue, { params }: { params: Record<string, unknown> }) {
  const orders = new Hono();
  const deps = { ...box, tradingContext: box.cfg, invoiceEmailAvailable: async () => false };
  mountOrdersApi(orders, deps, () => {});
  const { token } = await inTx(box, (tx) =>
    startManagementSession(tx, { method: "password", personId: box.adminId }),
  );
  const cookie = `${MANAGEMENT_COOKIE}=${token}`;
  const url = `/management-api/orders/${String(params.orderId)}`;
  const answer = await send(orders, cookie, "GET", url);
  ok(answer);
  return (answer.json.row as { invoiceNumber: string }).invoiceNumber;
}

/** Gives 12.00 back on a closed bill from Find a bill, and the box does not hear the answer. */
async function goodwillUnheard(
  on: BillVenue,
  billId: string,
  made: "completed" | false = "completed",
) {
  const saleId = await sale.saleOf(on, billId);
  const reasonId = await inTx(on, (tx) => cancel.reasonIdOf(tx, cancel.GIVE_AWAY_REASON));
  const request = sale.ask("goodwill", "12.00", { way: sale.tenderOf(on, saleId, "card") });
  const body = await sale.giveBackBody(on, on.cookie, saleId, request, reasonId);
  on.card.scriptNextRefund({ made, answer: "throw" });
  const url = `/api/transactions/${saleId}/give-back`;
  ok(await send(on.app, on.cookie, "POST", url, { ...body, override: manager(on) }));
}

it.each(["a reopened bill", "a closed bill"])(
  "tells staff once of a refund on %s this box never held, which nobody corrects",
  async (which) => {
    const old = await oldBox();
    const spare = await takeOver(old);
    const bill = await sell(old);
    if (which === "a closed bill") await goodwillUnheard(old, bill.billId);
    else {
      await saladOff(old, bill.billId);
      await giveBackUnheard(old, bill);
    }
    const stops: ReturnStops = new Map();
    const clock = { now: new Date("2020-01-01T00:00:00.000Z") as Date | undefined };
    const pass = await returning(old, spare, stops, () => clock.now ?? new Date());
    await pass();
    expect(await stopped(spare, stops)).toMatchObject([{ params: { clock: true } }]);
    expect(await uncorrected(spare)).toEqual([]);
    clock.now = undefined;
    expect(await pass()).toBe("confirmed");
    const params = {
      invoice: firstReceiptOf(old),
      amount: "12.00",
      receipt: true,
    };
    const told = await uncorrected(spare);
    expect(told).toMatchObject([{ severity: "warning", params }]);
    expect(await openedFrom(spare, told[0]!)).toBe(params.invoice);
    expect(await stopped(spare, stops)).toEqual([]);
    expect(await pass()).toBe("confirmed");
    expect(await uncorrected(spare)).toEqual(told);
    const handled = { id: told[0]!.id, personId: null, handledAt: new Date() };
    await inTx(spare, (tx) => markIncidentHandled(tx, handled));
    expect(await pass()).toBe("confirmed");
    expect(await uncorrected(spare)).toEqual([]);
    await check(spare);
    expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 1200 }]);
    expect(correctedOn(spare)).toEqual([]);
  },
);

it.each(["open", "closed"])(
  "tells staff of a refund on a bill reopened after the copy that held it %s",
  async (there) => {
    const old = await oldBox();
    const { tabId: billId } = await seatedWith(old, "Steak", "House salad");
    const pay = async () => (await sale.payPart(old, billId, { reader: "37.00" }))!;
    const before = there === "closed" ? await pay() : undefined;
    const spare = await takeOver(old);
    const paid = before ?? (await pay());
    await saladOff(old, billId);
    await giveBackUnheard(old, { billId, paid });
    const pass = await returning(old, spare);
    expect(await pass()).toBe("confirmed");
    const told = await uncorrected(spare);
    expect(told).toMatchObject([{ params: { amount: "12.00" } }]);
    expect(await openedFrom(spare, told[0]!)).toBe(told[0]!.params.invoice);
    await check(spare);
    expect(correctedOn(spare)).toEqual([]);
    expect(await pass()).toBe("confirmed");
    expect(await uncorrected(spare)).toEqual(told);
  },
);

it.each(["lacks", "holds"])(
  "opens the receipt a refund was made on, once made a full invoice, on a box that %s its bill",
  async (there) => {
    const old = await oldBox();
    old.db.run(sql`update taxpayer set taxpayer_domicile = 'Calle Fiscal 8, Madrid'`);
    const early = there === "lacks" ? await takeOver(old) : undefined;
    const { billId } = await sell(old);
    const spare = early ?? (await takeOver(old));
    await sale.makeFullInvoice(old.app, old.cookie, await sale.saleOf(old, billId));
    await goodwillUnheard(old, billId);
    expect(await (await returning(old, spare))()).toBe("confirmed");
    const [told] = await uncorrected(spare);
    expect(told).toMatchObject({ params: { amount: "12.00", receipt: true } });
    expect(await openedFrom(spare, told!)).toBe(told!.params.invoice);
  },
);

it("says nothing of a give-back this box holds and corrects when it finishes", async () => {
  const old = await oldBox();
  const { billId } = await sell(old);
  await goodwillUnheard(old, billId);
  const spare = await takeOver(old);
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(await uncorrected(spare)).toEqual([]);
  await check(spare);
  expect(correctedOn(spare)).toEqual([{ total: -1200 }]);
});

it("says nothing of a refund on a bill this box holds, which it corrects itself", async () => {
  const old = await oldBox();
  const bill = await sell(old);
  await saladOff(old, bill.billId);
  await giveBackUnheard(old, bill);
  const spare = await takeOver(old);
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(await uncorrected(spare)).toEqual([]);
});

it("says nothing of a tip refund, which no invoice counts", async () => {
  const old = await oldBox();
  const spare = await takeOver(old);
  const billId = await tabWith(old, "Steak");
  const tip = { tip: "2.00", addedTip: "2.00" };
  const paid = await sale.payPart(old, billId, { reader: "25.00" }, tip);
  old.card.scriptNextRefund({ made: "completed", answer: "throw" });
  ok(await refundAsManager(old, billId, paid!, "0.00", { tip: "2.00" }));
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(refundsOn(spare)).toEqual([{ state: "pending", amount: 200 }]);
  expect(await uncorrected(spare)).toEqual([]);
});

async function keepAsTip(on: BillVenue, billId: string, overpaid: string) {
  const url = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
  ok(await send(on.app, on.cookie, "POST", url, { submissionId: randomUUID(), overpaid }));
}

const addedTip = { tip: "1.00", addedTip: "1.00" };
type Way = "cash" | "outside" | "card";
/** A 25.00 bill whose payment also holds a 1.00 tip: added by the guest, kept by staff, or one of
 * each. */
async function tipped(on: BillVenue, how: "added" | "kept" | "both", way: Way = "card") {
  const added = how === "kept" ? {} : addedTip;
  const billId = await tabWith(on, "Steak", ...(how === "added" ? [] : ["House salad"]));
  const paidBy = (amount: string) => (way === "cash" ? { cash: amount } : { reader: amount });
  const part = paidBy(how === "added" ? "25.00" : "26.00");
  const paid = (await sale.payPart(on, billId, part, added))!;
  if (how !== "added") {
    await saladOff(on, billId, 2, false);
    await keepAsTip(on, billId, "1.00");
    ok(await pressClose(on, on.cookie, billId));
  }
  return { billId, paid };
}

async function tipBack(on: BillVenue, { billId, paid }: Bill, tip: string, way: Way = "card") {
  const outside = way === "outside" ? { outside: true as const } : {};
  ok(await refundAsManager(on, billId, paid, "0.00", { tip, ...outside }));
}

const undoKept = async (on: BillVenue, { billId, paid }: Bill, tip: string) =>
  ok(await refundAsManager(on, billId, paid, "0.00", { tip, keptTip: true }));

/** Serves the steak and ends the day, which closes the bill and sets aside what it is overpaid. */
async function closeDay(
  on: BillVenue,
  party: Awaited<ReturnType<typeof seatedWith>>,
  billId: string,
) {
  ok(await serve(on, party, billId, "Steak"));
  const at = new Date(Date.now() + 24 * 3_600_000);
  vi.useFakeTimers({ toFake: ["Date"], now: at });
  onTestFinished(() => void vi.useRealTimers());
  expect(await newDayCloseJob(on, { at }).pass()).toBeNull();
}

/** What each box gave back, and the too-much-refunded amounts the new box names once `old` is back. */
async function afterReturn(old: BillVenue, spare: BillVenue, afterBatch?: () => Promise<void>) {
  const out = [old, spare].map(
    ({ db, cfg }) =>
      db.all<{ cents: number }>(sql`select coalesce(sum(applied_amount + tip_amount), 0) as cents
        from refunds where state = 'completed' and node_id = ${cfg.nodeId}`)[0]!.cents,
  );
  const pass = await returning(old, spare, undefined, undefined, afterBatch);
  for (let n = 0; n < 2; n++) {
    expect(await pass()).toBe("confirmed");
    await check(spare);
  }
  const open = await inTx(spare, listOpenIncidents);
  const tooMuch = open.filter(({ code }) => code === "bill.excess_refund");
  return { out, tooMuch: tooMuch.map(({ params }) => params.amount) };
}

it.each([
  ["kept", "cash", "1.00", 100, "1.00"],
  ["kept", "outside", "1.00", 100, "1.00"],
  ["kept", "card", "1.00", 100, "1.00"],
  ["kept", "cash", "0.40", 40, "0.40"],
  ["added", "card", "1.00", 100, "1.00"],
] as const)(
  "tells staff once of a tip %s, given back by %s on both boxes, %s of it on the old one",
  async (how, way, first, cents, amount) => {
    const old = await oldBox();
    const bill = await tipped(old, how, way);
    const spare = await takeOver(old);
    await tipBack(old, bill, first, way);
    await tipBack(spare, bill, "1.00", way);
    expect(await afterReturn(old, spare)).toEqual({ out: [cents, 100], tooMuch: [amount] });
  },
);

it.each([
  ["4.00", 400],
  ["1.00", 100],
  ["0.00", 0],
] as const)(
  "counts only the booking tip given back twice after the old box returned %s",
  async (firstTip, cents) => {
    const at = await provisionDayCloseVenue(first.db);
    const old = at.venue;
    await stampDeployment(first.db, "preproduction");
    await establishNodeIdentity({ ownerDb: old.db, node: first.node, ring }, old.cfg.nodeId);
    const { billId, advanceSaleId } = await bookedParty(
      { ...at, offerFor: () => at.offerFor("Small plate") },
      "Set dinner",
      { quantity: "2", amount: "10.00" },
    );
    ok(
      await send(old.app, old.cookie, "POST", `/api/working-orders/${billId}/booking-payments`, {
        submissionId: randomUUID(),
        advanceSaleId,
      }),
    );
    ok(await pressClose(old, old.cookie, billId));
    const steps = dayCloseReopenedSteps(() => at);
    await steps.reopen(billId);
    ok(await steps.settled.billDiscount(billId, "4.00"));
    const tomorrow = new Date(Date.now() + 24 * 3_600_000);
    vi.useFakeTimers({ toFake: ["Date"], now: tomorrow });
    onTestFinished(() => void vi.useRealTimers());
    expect(await newDayCloseJob(old, { at: tomorrow }).pass()).toBeNull();
    await keepAsTip(old, billId, "4.00");
    const paid = old.db.all<{ id: string }>(
      sql`select id from bill_payments where working_order_id = ${billId}`,
    )[0]!.id;
    const spare = await takeOver(old);
    if (firstTip !== "0.00") await undoKept(old, { billId, paid }, firstTip);
    await undoKept(spare, { billId, paid }, "4.00");
    expect(await afterReturn(old, spare)).toEqual({
      out: [cents, 400],
      tooMuch: firstTip === "0.00" ? [] : [firstTip],
    });
  },
);

it("tells staff of an added tip both gave back though the old box then kept 12.00 more", async () => {
  const old = await oldBox();
  const billId = await tabWith(old, "Steak", "House salad");
  const paid = (await sale.payPart(old, billId, { reader: "37.00" }, addedTip))!;
  const spare = await takeOver(old);
  for (const box of [old, spare]) await tipBack(box, { billId, paid }, "1.00");
  await saladOff(old, billId);
  await keepAsTip(old, billId, "12.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [100, 100], tooMuch: ["1.00"] });
});

it("tells staff of an added tip both gave back after one kept from money set aside", async () => {
  const old = await oldBox();
  const party = await seatedWith(old, "Steak", "House salad");
  const billId = party.tabId;
  const paid = (await sale.payPart(old, billId, { reader: "26.00" }, addedTip))!;
  await saladOff(old, billId, 2, false);
  await closeDay(old, party, billId);
  await keepAsTip(old, billId, "1.00");
  const bill = { billId, paid };
  await undoKept(old, bill, "1.00");
  const spare = await takeOver(old);
  for (const box of [old, spare]) await tipBack(box, bill, "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [200, 100], tooMuch: ["1.00"] });
});

it("says nothing when each box gave back one of a payment's two tips", async () => {
  const old = await oldBox();
  const bill = await tipped(old, "both");
  const spare = await takeOver(old);
  for (const box of [old, spare]) await tipBack(box, bill, "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [100, 100], tooMuch: [] });
});

it.each([
  ["nothing", 0, []],
  ["the added tip", 100, []],
  ["the added tip twice over", 200, ["1.00"]],
] as const)(
  "with tips kept and undone twice on the old box since the copy, the new box giving back %s",
  async (_what, cents, tooMuch) => {
    const old = await oldBox();
    const billId = await tabWith(old, "Steak", "House salad", "House salad");
    const paid = (await sale.payPart(old, billId, { reader: "49.00" }, addedTip))!;
    const bill = { billId, paid };
    const spare = await takeOver(old);
    for (const line of [3, 2]) {
      await saladOff(old, billId, line);
      await keepAsTip(old, billId, "12.00");
      ok(await pressClose(old, old.cookie, billId));
      await undoKept(old, bill, "12.00");
    }
    if (cents) await tipBack(spare, bill, "1.00");
    if (cents > 100) await tipBack(old, bill, "1.00");
    const out = [cents > 100 ? 2500 : 2400, Math.min(cents, 100)];
    expect(await afterReturn(old, spare)).toEqual({ out, tooMuch });
  },
);

/** A 37.00 bill for a steak and a salad whose payment also holds a 1.00 tip staff kept. */
async function keptThenSalad(on: BillVenue) {
  const billId = await tabWith(on, "Steak", "House salad", "House salad");
  const paid = (await sale.payPart(on, billId, { reader: "38.00" }))!;
  await saladOff(on, billId, 3, false);
  await keepAsTip(on, billId, "1.00");
  ok(await pressClose(on, on.cookie, billId));
  return { billId, paid };
}

it("tells staff of a kept tip both gave back after the new box alone kept 12.00 more", async () => {
  const old = await oldBox();
  const bill = await keptThenSalad(old);
  const spare = await takeOver(old);
  await saladOff(spare, bill.billId);
  await keepAsTip(spare, bill.billId, "12.00");
  ok(await pressClose(spare, spare.cookie, bill.billId));
  await tipBack(spare, bill, "13.00");
  await tipBack(old, bill, "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [100, 1300], tooMuch: ["1.00"] });
});

it("limit: wrongly says 1.00 too much when the old box undid only a newer 12.00 tip and the new box the 1.00 both knew", async () => {
  const old = await oldBox();
  const bill = await keptThenSalad(old);
  const spare = await takeOver(old);
  await saladOff(old, bill.billId);
  await keepAsTip(old, bill.billId, "12.00");
  ok(await pressClose(old, old.cookie, bill.billId));
  await tipBack(old, bill, "12.00");
  await tipBack(spare, bill, "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [1200, 100], tooMuch: ["1.00"] });
});

/** An open bill for a steak and a salad, 37.00, whose payment also holds a 1.00 tip staff kept, and
 * any the guest `added`. `sendDraft` sends the second salad whose unsent order holds the bill open. */
async function keptWhileOpen(on: BillVenue, added = {}) {
  const party = await seatedWith(on, "Steak", "House salad", "House salad");
  const { partyId, tabId: billId } = party;
  const paid = (await sale.payPart(on, billId, { reader: "38.00" }, added))!;
  await saladOff(on, billId, 3, false);
  const drafts = `/api/parties/${partyId}/drafts`;
  const edit = () => inTx(on, (tx) => readBillEditState(tx, billId));
  const saved = await send(on.app, on.cookie, "PUT", drafts, {
    ...{ billId, draftId: null, revision: 0, expectedEdit: await edit() },
    lines: [{ menuItemId: on.offerFor("House salad"), quantity: "1" }],
  });
  ok(saved);
  await keepAsTip(on, billId, "1.00");
  const { id, revision, lines } = saved.json.draft as {
    id: string;
    revision: number;
    lines: { id: string }[];
  };
  const sendDraft = async () =>
    ok(
      await send(on.app, on.cookie, "POST", `${drafts}/${id}/submit`, {
        ...{ dining: "eat_in", submissionId: randomUUID(), draftRevision: revision },
        expectedPartyRevision: await billRevisionOf(on, billId),
        groups: [{ lineIds: [lines[0]!.id], release: "fire" }],
        expectedEdit: await edit(),
      }),
    );
  return { party, billId, paid, sendDraft };
}

it("says nothing of a tip kept and undone before the invoice, nor of a newer one by the old box", async () => {
  const old = await oldBox();
  const { sendDraft, ...bill } = await keptWhileOpen(old, addedTip);
  await undoKept(old, bill, "1.00");
  expect(old.db.all(sql`select id from sales`)).toEqual([]);
  await sendDraft();
  await sale.payPart(old, bill.billId, { cash: "12.00" });
  const spare = await takeOver(old);
  for (const line of [3, 2]) await saladOff(old, bill.billId, line, line === 3);
  // Half of it comes from the cash.
  await keepAsTip(old, bill.billId, "24.00");
  await tipBack(old, bill, "12.00");
  await tipBack(spare, bill, "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [1300, 100], tooMuch: [] });
});

it("tells staff of a kept tip both gave back after the new box alone undid one from money set aside", async () => {
  const old = await oldBox();
  const { sendDraft, party, ...bill } = await keptWhileOpen(old);
  await sendDraft();
  for (const line of [3, 2]) await saladOff(old, bill.billId, line, false);
  await closeDay(old, party, bill.billId);
  const spare = await takeOver(old);
  vi.setSystemTime(Date.now() + 1000);
  await keepAsTip(spare, bill.billId, "12.00");
  await undoKept(spare, bill, "12.00");
  expect(spare.db.all(sql`select tender_id as tender from refunds`)).toEqual([{ tender: null }]);
  for (const box of [old, spare]) await tipBack(box, bill, "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [100, 1300], tooMuch: ["1.00"] });
});

it("tells a third box of both tips given back by the first box and again by the second", async () => {
  const old = await oldBox();
  const bill = await tipped(old, "both");
  const second = await takeOver(old);
  await tipBack(second, bill, "2.00");
  await recordSuccessor(second, {
    scenario: "emergency",
    activatedAt: new Date().toISOString(),
  });
  const { db, cfg, backend } = second;
  const third = { ...second, app: old.appWith({ backend, box: { db, cfg } }) };
  await tipBack(old, bill, "2.00");
  expect((await afterReturn(old, third)).tooMuch).toEqual(["2.00"]);
});

it("tells staff of a kept tip both gave back on a bill the switch found open, the old box having kept more before the invoice", async () => {
  const old = await oldBox();
  const { sendDraft, ...bill } = await keptWhileOpen(old);
  const spare = await takeOver(old);
  await saladOff(old, bill.billId, 2, false);
  await keepAsTip(old, bill.billId, "12.00");
  await sendDraft();
  await sale.payPart(old, bill.billId, { cash: "12.00" });
  await tipBack(old, bill, "13.00");
  await undoKept(spare, bill, "1.00");
  expect(spare.db.all(sql`select tender_id as tender from refunds`)).toEqual([{ tender: null }]);
  expect(await afterReturn(old, spare)).toEqual({ out: [1300, 100], tooMuch: ["1.00"] });
});

it("tells staff of a kept tip both gave back after the new box’s first try failed", async () => {
  const old = await oldBox();
  const bill = await tipped(old, "kept");
  const spare = await takeOver(old);
  spare.card.scriptNextRefund({ made: "failed", answer: "made" });
  await refundAsManager(spare, bill.billId, bill.paid, "0.00", { tip: "1.00" });
  expect(refundsOn(spare)).toEqual([{ state: "failed", amount: 100 }]);
  for (const box of [old, spare]) await tipBack(box, bill, "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [100, 100], tooMuch: ["1.00"] });
});

it("says nothing of a tip the old box took and gave back on a bill this box never held", async () => {
  const old = await oldBox();
  const spare = await takeOver(old);
  await tipBack(old, await tipped(old, "added"), "1.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [100, 0], tooMuch: [] });
  expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 100 }]);
});

it("tells staff of a kept tip both gave back, the old box then giving back part of another", async () => {
  const old = await oldBox();
  const bill = await keptThenSalad(old);
  const spare = await takeOver(old);
  for (const box of [old, spare]) await tipBack(box, bill, "1.00");
  await saladOff(old, bill.billId);
  await keepAsTip(old, bill.billId, "12.00");
  ok(await pressClose(old, old.cookie, bill.billId));
  await tipBack(old, bill, "5.00");
  expect(await afterReturn(old, spare)).toEqual({ out: [600, 100], tooMuch: ["1.00"] });
});

it("says nothing when each box took off a dish of its own, kept the money and gave it back", async () => {
  const old = await oldBox();
  const billId = await tabWith(old, "Steak", "House salad", "House salad");
  const paid = (await sale.payPart(old, billId, { reader: "49.00" }))!;
  const spare = await takeOver(old);
  for (const [box, line] of [
    [old, 3],
    [spare, 2],
  ] as const) {
    await saladOff(box, billId, line);
    await keepAsTip(box, billId, "12.00");
    await tipBack(box, { billId, paid }, "12.00");
  }
  expect(await afterReturn(old, spare)).toEqual({ out: [1200, 1200], tooMuch: [] });
});

it("says nothing of a kept tip whose correction the old box is still sending", async () => {
  const old = await oldBox();
  const billId = await tabWith(old, "Steak", "House salad");
  const paid = (await sale.payPart(old, billId, { reader: "37.00" }, addedTip))!;
  const spare = await takeOver(old);
  for (let n = 0; n < 25; n++)
    await sale.payPart(old, await tabWith(old, "Steak"), { cash: "25.00" });
  await saladOff(old, billId);
  await keepAsTip(old, billId, "12.00");
  ok(await pressClose(old, old.cookie, billId));
  await tipBack(old, { billId, paid }, "12.00");
  await tipBack(spare, { billId, paid }, "1.00");
  const seen = new Set<string>();
  const checked = async () => {
    await check(spare);
    seen.add(`${refundsOn(spare).length} refunds, ${correctedOn(spare).length} corrections`);
  };
  expect(await afterReturn(old, spare, checked)).toEqual({ out: [1200, 100], tooMuch: [] });
  expect([...seen]).toEqual(["2 refunds, 0 corrections", "2 refunds, 1 corrections"]);
});

it.each(["paid", "reopened", "reopened without refund", "split refund"])(
  "returns later invoices with the bill %s here",
  async (local) => {
    const old = await oldBox();
    const party = await seatedWith(old, "Steak", "House salad");
    const billId = party.tabId;
    await printed(old, party);
    const spare = await takeOver(old);
    const paid = (await sale.payPart(old, billId, { reader: "37.00" }))!;
    if (local !== "reopened without refund") {
      await saladOff(old, billId);
      if (local === "split refund") {
        ok(await refundAsManager(old, billId, paid, "5.00", { overpaid: true }));
        old.card.scriptNextRefund({ made: "completed", answer: "throw" });
        ok(await refundAsManager(old, billId, paid, "7.00", { overpaid: true }));
      } else await giveBackUnheard(old, { billId, paid });
    }
    for (let n = 0; n < 25; n++)
      await sale.payPart(old, await tabWith(old, "Steak"), { cash: "25.00" });
    await continueCopiedBill(spare, billId);
    const paidHere = local === "paid" || local === "split refund";
    if (paidHere) await sale.payPart(spare, billId, { cash: "37.00" });
    else ok(await reopenInPlace(spare, billId));
    const payments = () =>
      spare.db.all(sql`select method, amount from tenders where sale_id in
    (select id from sales where working_order_id = ${billId})`);
    const before = paidHere ? [{ method: "cash", amount: 3700 }] : [];
    const alerts = async () =>
      (await inTx(spare, listOpenIncidents)).filter(
        ({ code }) => code === "bill.returned_payment_conflict",
      );
    const stops: ReturnStops = new Map();
    const pass = await returning(old, spare, stops);
    const invoices = filedBy(old, old.cfg.nodeId);
    expect(invoices).toHaveLength(26);
    for (let n = 0; n < 2; n++) {
      const result = await pass();
      const received = filedBy(spare, old.cfg.nodeId);
      const waiting = !paidHere && n === 0;
      expect(result).toBe(waiting ? "clash" : "confirmed");
      expect(received).toHaveLength(26);
      expect(received).toEqual(invoices);
      expect(await inTx(spare, (tx) => refusedInvoices(tx, stops))).toBe(false);
      const invoice = await openedFrom(old, { params: { orderId: billId } });
      const params = { differs: true, document: "receipt", invoice, payment: true };
      expect(await stopped(spare, stops)).toMatchObject(waiting ? [{ params }] : []);
      const told = (await inTx(spare, listOpenIncidents)).map(({ code }) => code);
      expect(told).not.toContain("handover.payment_difference");
      if (!paidHere) {
        expect(await alerts()).toEqual([]);
        expect(payments()).toEqual(waiting ? [] : [{ method: "card", amount: 3700 }]);
        expect(refundsOn(spare)).toEqual(
          waiting || local === "reopened without refund"
            ? []
            : [{ state: "pending", amount: 1200 }],
        );
        if (waiting) ok(await printReopened(spare, billId));
        else expect(told.includes("bill.returned_refund_uncorrected")).toBe(local === "reopened");
        continue;
      }
      expect(told).not.toContain("bill.returned_refund_uncorrected");
      expect(payments()).toEqual(before);
      expect(refundsOn(spare)).toEqual([]);
      if (n === 0) {
        const rows = await alerts();
        expect(rows).toMatchObject([
          {
            params: {
              orderId: billId,
              old: "payment",
              taken: "37.00",
              pending: local === "split refund" ? "7.00" : "12.00",
            },
          },
        ]);
        if (local === "split refund")
          expect(rows[0]!.params).toMatchObject({ finished: "5.00", hasFinished: true });
        expect(await openedFrom(spare, rows[0]!)).toBe(rows[0]!.params.invoice);
        const folder = await mkdtemp(join(tmpdir(), "returned-money-"));
        onTestFinished(() => rm(folder, { recursive: true }));
        spare.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
        const copy = await openVenueDatabase(folder);
        try {
          expect(await inTx({ ...spare, db: copy.venue }, listOpenIncidents)).toContainEqual(
            rows[0],
          );
        } finally {
          await copy.close();
        }
        const handled = { id: rows[0]!.id, personId: null, handledAt: new Date() };
        await inTx(spare, (tx) => markIncidentHandled(tx, handled));
      } else expect(await alerts()).toEqual([]);
    }
  },
);

it.each(["corrected here", "refused", "refused after one never corrected"])(
  "ends the alert only once nothing is owed a correction: %s",
  async (how) => {
    const old = await oldBox();
    const { billId, paid } = await sell(old);
    const spare = await takeOver(old);
    const twice = how === "refused after one never corrected";
    await saladOff(old, billId, twice ? 1 : 2);
    if (twice) ok(await refundAsManager(old, billId, paid, "12.00", { overpaid: true }));
    await giveBackUnheard(old, { billId, paid });
    expect(await (await returning(old, spare))()).toBe("confirmed");
    await closeReturnedRefundCorrected(spare.db, new Date());
    expect(await uncorrected(spare)).toHaveLength(1);
    if (how === "corrected here") {
      await check(spare);
      await changeThenPress(spare, billId, () => saladOff(spare, billId));
      expect(correctedOn(spare)).toEqual([{ total: -1200 }]);
    } else
      spare.db.run(sql`update refunds set state = 'failed', failed_at = created_at
        where state = 'pending'`);
    await check(spare);
    expect(await uncorrected(spare)).toHaveLength(twice ? 1 : 0);
  },
);

it.each(["refunded", "kept as a tip", "given back"])(
  "keeps the alert past another correction, for money %s, until its own refund is settled",
  async (how) => {
    const old = await oldBox();
    const billId = await tabWith(old, "Steak", "House salad", "House salad");
    const paid = (await sale.payPart(old, billId, { reader: "49.00" }))!;
    if (how === "given back") await goodwillUnheard(old, billId);
    else await saladOff(old, billId);
    await check(old);
    if (how === "refunded")
      ok(await refundAsManager(old, billId, paid, "12.00", { overpaid: true }));
    if (how === "kept as a tip") await keepAsTip(old, billId, "12.00");
    if (how !== "given back") ok(await pressClose(old, old.cookie, billId));
    expect(correctedOn(old)).toEqual([{ total: -1200 }]);
    const spare = await takeOver(old);
    if (how === "given back") ok(await reopenInPlace(old, billId));
    else await saladOff(old, billId, 3);
    await giveBackUnheard(old, { billId, paid }, how === "given back");
    expect(await (await returning(old, spare))()).toBe("confirmed");
    for (let n = 0; n < 2; n++) await check(spare);
    expect(refundsOn(spare)).toContainEqual({ state: "completed", amount: 1200 });
    expect(await uncorrected(spare)).toHaveLength(1);
    const full = { nodeId: spare.cfg.nodeId, code: "NN", purpose: "full" as const };
    await spare.db.insert(invoiceSeries).values(full);
    spare.db.run(sql`update taxpayer set taxpayer_domicile = 'Calle Fiscal 8, Madrid'`);
    await sale.makeFullInvoice(spare.app, spare.cookie, await sale.saleOf(spare, billId));
    await check(spare);
    expect(await uncorrected(spare)).toHaveLength(1);
    if (how === "given back") {
      ok(await reopenInPlace(spare, billId));
      await sale.payPart(spare, billId, { cash: "12.00" });
    } else await changeThenPress(spare, billId, () => saladOff(spare, billId, 3));
    await check(spare);
    expect(await uncorrected(spare)).toEqual([]);
  },
);

it("stores the correction before accepting the payment with a tip refund waiting", async () => {
  const old = await oldBox();
  const party = await seatedWith(old, "Steak", "House salad");
  const billId = party.tabId;
  await printed(old, party);
  const spare = await takeOver(old);
  await saladOff(old, billId);
  ok(await printReopened(old, billId));
  const tip = { tip: "2.00", addedTip: "2.00" };
  const paid = await sale.payPart(old, billId, { reader: "25.00" }, tip);
  old.card.scriptNextRefund({ made: "completed", answer: "throw" });
  ok(await refundAsManager(old, billId, paid!, "0.00", { tip: "2.00" }));
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(spare.db.all(sql`select amount from tenders`)).toEqual([{ amount: 2700 }]);
  expect(refundsOn(spare)).toEqual([{ state: "pending", amount: 200 }]);
  expect((await inTx(spare, listOpenIncidents)).map(({ code }) => code)).not.toContain(
    "bill.returned_payment_conflict",
  );
});

it("excludes the payment already in the copy from a disputed refund", async () => {
  const old = await oldBox();
  const { billId, paid } = await sell(old);
  const spare = await takeOver(old);
  const submissionId = randomUUID();
  await saladOff(old, billId);
  old.card.scriptNextRefund({ made: "completed", answer: "throw" });
  ok(await refundAsManager(old, billId, paid, "12.00", { submissionId, overpaid: true }));
  await saladOff(spare, billId);
  ok(await refundAsManager(spare, billId, paid, "12.00", { submissionId, overpaid: true }));
  expect(await (await returning(old, spare))()).toBe("confirmed");
  const rows = (await inTx(spare, listOpenIncidents)).filter(
    (r) => r.code === "bill.returned_payment_conflict",
  );
  expect(rows).toMatchObject([
    { params: { document: "receipt", old: "refund", taken: "0.00", pending: "12.00" } },
  ]);
});

const moneyAlerts = async (box: BillVenue) =>
  (await inTx(box, listOpenIncidents)).filter((r) => r.code === "bill.returned_payment_conflict");

it("omits an unfinished payment already copied to the spare", async () => {
  const old = await oldBox();
  const id = await tabWith(old, "Steak");
  const payment = await capturedPendingPayment(old, id, 2500);
  const spare = await takeOver(old);
  expect(spare.db.all(sql`select state from bill_payments where id = ${payment}`)).toEqual([
    { state: "pending" },
  ]);
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(await moneyAlerts(spare)).toEqual([]);
});

it("omits an unfinished refund already copied to the spare", async () => {
  const old = await oldBox();
  const id = await tabWith(old, "Steak");
  const payment = await sale.payPart(old, id, { reader: "20.00" });
  old.card.scriptNextRefund({ made: "completed", answer: "throw" });
  ok(await refundAsManager(old, id, payment!, "5.00"));
  const spare = await takeOver(old);
  expect(refundsOn(spare)).toEqual([{ state: "pending", amount: 500 }]);
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(await moneyAlerts(spare)).toEqual([]);
});

it("warns once about an unfinished card payment without recording it", async () => {
  const old = await oldBox();
  const id = await tabWith(old, "Steak");
  const spare = await takeOver(old);
  const payment = await capturedPendingPayment(old, id, 2500);
  const [row] = old.db.all<{ at: string }>(
    sql`select created_at as at from bill_payments where id = ${payment}`,
  );
  const pass = await returning(old, spare);
  for (let n = 0; n < 2; n++) expect(await pass()).toBe("confirmed");
  expect(await moneyAlerts(spare)).toMatchObject([
    {
      params: {
        lines: [{ id: payment, cents: 2500, pending: true, refunded: false, at: row!.at }],
      },
    },
  ]);
  expect(spare.db.all(sql`select id from bill_payments`)).toEqual([]);
});

it.each([true, false])(
  "lists the unfinished refund separately, payment copied: %s",
  async (copied) => {
    const old = await oldBox();
    const id = await tabWith(old, "Steak");
    const pay = () => sale.payPart(old, id, { reader: "20.00" });
    const paid = copied ? await pay() : null;
    const spare = await takeOver(old);
    const payment = paid ?? (await pay());
    old.card.scriptNextRefund({ made: "completed", answer: "throw" });
    ok(await refundAsManager(old, id, payment!, "5.00"));
    const [row] = old.db.all<{ at: string }>(
      sql`select sent_at as at from refunds where state = 'pending'`,
    );
    expect(await (await returning(old, spare))()).toBe("confirmed");
    const refund = { cents: 500, refunded: true, pending: true, at: row!.at };
    const received = { cents: 2000, refunded: false, pending: false };
    expect(await moneyAlerts(spare)).toMatchObject([
      { params: { lines: copied ? [refund] : [received, refund] } },
    ]);
    expect(refundsOn(spare)).toEqual([]);
  },
);

it("Missing money survives replay until staff handle it, without paying the copied bill", async () => {
  const old = await oldBox();
  const id = randomUUID();
  const { zoneId } = await inTx(old, (tx) =>
    offerProducts(tx, { zone: "counter", orderStart: "counter" }),
  );
  await parkOrder(old, old.cfg, {
    id,
    zoneId,
    operatorId: old.operatorId,
    lines: [{ menuItemId: old.offerFor("Steak"), quantity: "1" }],
  });
  const spare = await takeOver(old);
  await sale.payPart(old, id, { cash: "13.00" });
  const pass = await returning(old, spare);
  for (let n = 0; n < 2; n++) expect(await pass()).toBe("confirmed");
  expect(spare.db.all(sql`select id from bill_payments`)).toEqual([]);
  const rows = await moneyAlerts(spare);
  expect(rows).toMatchObject([
    { params: { lines: [{ orderId: id, cents: 1300, method: "cash", refunded: false }] } },
  ]);
  const handled = { id: rows[0]!.id, personId: spare.adminId, handledAt: new Date() };
  await inTx(spare, (tx) => markIncidentHandled(tx, handled));
  expect(await pass()).toBe("confirmed");
  expect(await moneyAlerts(spare)).toEqual([]);
});

it("250 payments leave later invoices intact and count every missing payment", async () => {
  const old = await oldBox();
  const spare = await takeOver(old);
  const party = await seatedWith(old, "Steak");
  await printed(old, party);
  for (let n = 0; n < 250; n++) await sale.payPart(old, party.tabId, { cash: "0.01" });
  await sale.payPart(old, await tabWith(old, "Steak"), { cash: "25.00" });
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(filedBy(old, old.cfg.nodeId)).toHaveLength(2);
  expect(filedBy(spare, old.cfg.nodeId)).toEqual(filedBy(old, old.cfg.nodeId));
  const rows = await moneyAlerts(spare);
  expect(rows).toHaveLength(1);
  const { lines, more } = rows[0]!.params as { lines: unknown[]; more: number };
  expect(lines.length + more).toBe(250);
  expect(lines[0]).toMatchObject({ cents: 1, method: "cash", refunded: false });
  const handled = { id: rows[0]!.id, personId: spare.adminId, handledAt: new Date() };
  await inTx(spare, (tx) => markIncidentHandled(tx, handled));
  old.db.run(sql`insert into bill_payments
    (id, working_order_id, submission_id, fingerprint, kind, method, applied, state, source, device_id, requested_by, tendered, created_at, received_at)
    select hex(randomblob(18)), b.working_order_id, hex(randomblob(18)), b.fingerprint,
      b.kind, b.method, b.applied, b.state, b.source, b.device_id, b.requested_by, b.tendered, b.created_at, b.received_at
    from (select * from bill_payments where working_order_id = ${party.tabId} order by received_at desc limit 30) b cross join bill_payments c limit 7000`);
  expect(await (await returning(old, spare))()).toBe("confirmed");
  const oversized = (await moneyAlerts(spare))[0]?.params;
  expect(oversized?.overflow).toBe(true);
  expect(oversized?.lines).toHaveLength(20);
}, 60_000);

it("separates tips in the missing payment and its refund", async () => {
  const old = await oldBox();
  const id = await tabWith(old, "Steak");
  const spare = await takeOver(old);
  const paid = await sale.payPart(old, id, { reader: "10.00" }, { tip: "2.00", addedTip: "2.00" });
  ok(await refundAsManager(old, id, paid!, "10.00", { tip: "2.00" }));
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(await moneyAlerts(spare)).toMatchObject([
    {
      params: {
        lines: [
          { cents: 1200, tipCents: 200, refunded: false },
          { cents: 1200, tipCents: 200, refunded: true },
        ],
      },
    },
  ]);
});

it("Missing money includes an advance even when its receipt came back", async () => {
  const old = await oldBox();
  const id = await tabWith(old, "Octopus");
  const spare = await takeOver(old);
  await sale.payPart(old, id, { cash: "10.00" }, { ownReceipt: true });
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(filedBy(spare, old.cfg.nodeId)).toHaveLength(1);
  expect(spare.db.all(sql`select id from bill_payments`)).toEqual([]);
  const payment = { cents: 1000, method: "cash", refunded: false, receipt: "A/1" };
  expect(await moneyAlerts(spare)).toMatchObject([{ params: { lines: [payment] } }]);
});

it.each([
  ["cash", { cash: "13.00" }],
  ["card", { reader: "13.00" }],
] as const)(
  "Missing money names a refund of a %s payment made outside Waitron",
  async (method, part) => {
    const old = await oldBox();
    const id = await tabWith(old, "Steak");
    const spare = await takeOver(old);
    const paid = await sale.payPart(old, id, part);
    ok(await refundAsManager(old, id, paid!, "5.00", { outside: true }));
    expect(await (await returning(old, spare))()).toBe("confirmed");
    expect((await moneyAlerts(spare))[0]?.params.lines).toMatchObject([
      { cents: 1300, method, refunded: false },
      { cents: 500, method: "outside_waitron", refunded: true },
    ]);
  },
);

it("Missing money names both the card payment and the completed refund on one printed bill", async () => {
  const old = await oldBox();
  const party = await seatedWith(old, "Steak", "House salad");
  await printed(old, party);
  const spare = await takeOver(old);
  const paid = await sale.payPart(old, party.tabId, { reader: "30.00" });
  ok(await refundAsManager(old, party.tabId, paid!, "5.00"));
  expect(refundsOn(old)).toEqual([{ state: "completed", amount: 500 }]);
  expect(await (await returning(old, spare))()).toBe("confirmed");
  expect(refundsOn(spare)).toEqual([]);
  expect(spare.db.all(sql`select id from bill_payments`)).toEqual([]);
  const rows = await moneyAlerts(spare);
  expect(rows).toMatchObject([
    {
      params: {
        lines: [
          { cents: 3000, method: "card", refunded: false },
          { cents: 500, method: "card", refunded: true },
        ],
      },
    },
  ]);
});

it("warns the third box when the first returns after two emergency switches", async () => {
  const old = await oldBox();
  const id = await tabWith(old, "Steak");
  const third = await takeOver(old);
  await sale.payPart(old, id, { cash: "13.00" });
  await recordSuccessor(third, { scenario: "emergency" });
  expect(await (await returning(old, third))()).toBe("confirmed");
  expect(third.db.all(sql`select id from bill_payments`)).toEqual([]);
  expect(await moneyAlerts(third)).toMatchObject([
    { params: { lines: [{ orderId: id, cents: 1300, method: "cash" }] } },
  ]);
});

it.each(["controlled", "emergency"] as const)(
  "only lists missing payments after switching (%s)",
  async (scenario) => {
    const old = await oldBox();
    const id = await tabWith(old, "Steak");
    await sale.payPart(old, id, { cash: "1.00" });
    const { tabId: ended } = await seatedWith(old, "Steak");
    const paid = await sale.payPart(old, ended, { cash: "13.00" });
    const spare = await takeOver(old, scenario);
    ok(await refundAsManager(old, ended, paid!, "13.00"));
    ok(await cancelBillOnTill(old, ended, { override: manager(old) }));
    const other = await tabWith(old, "Octopus");
    await sale.payPart(old, other, { cash: "3.00" });
    const held = await sale.payPart(old, id, { cash: "5.00" });
    old.db.run(sql`update bill_payments set held = applied, applied = 0 where id = ${held}`);
    expect(await (await returning(old, spare))()).toBe("confirmed");
    const rows = await moneyAlerts(spare);
    if (scenario === "controlled") expect(rows).toEqual([]);
    else {
      const lines = rows[0]?.params.lines as { cents: number }[];
      expect(lines?.map((l) => l.cents).sort((a, b) => a - b)).toEqual([300, 500, 1300]);
      expect(lines).toContainEqual(
        expect.objectContaining({
          orderId: ended,
          refunded: true,
          orderLabel: expect.stringMatching(/^Table s/),
        }),
      );
    }
  },
);

it.each(["bad", null])(
  "logs an unreadable payment (%s) without losing the next one",
  async (bad) => {
    const old = await oldBox();
    const events: string[] = [];
    const line = {
      orderId: randomUUID(),
      orderNumber: 1,
      orderLabel: null,
      at: new Date().toISOString(),
      method: "cash",
      refunded: false,
    };
    const money = {
      ids: [bad, "good"],
      lines: [
        { ...line, id: "bad", cents: 0 },
        { ...line, id: "good", cents: 3000 },
      ],
      overflow: false,
    };
    await inTx(old, (tx) =>
      warnMissingMoney(tx, money, new Date(), (_, event) => events.push(event)),
    );
    expect(events).toEqual(["return-records.invalid-payment"]);
    expect((await moneyAlerts(old))[0]?.params).toMatchObject({
      ids: ["good"],
      lines: [{ cents: 3000 }],
      more: 0,
    });
  },
);

it.each(["old", "spare", "before copy", "both"])(
  "keeps a refund counted on %s through the emergency switch",
  async (when) => {
    const old = await oldBox();
    const bill = await sell(old);
    await saladOff(old, bill.billId);
    await giveBackUnheard(old, bill);
    const count = async (box: BillVenue) => {
      const row = box.db.get<{ id: string }>(sql`select id from refunds where state='pending'`)!;
      await attestTenderRefund(
        { ...box, admission, refundProviderFor: async () => box.card },
        row.id,
        "failed",
        { attestedBy: box.adminId, note: "Not listed" },
      );
    };
    if (when === "before copy") await count(old);
    const spare = await takeOver(old);
    if (when === "both" || when === "old") await count(old);
    if (when === "both" || when === "spare") await count(spare);
    if (when === "old" || when === "spare") {
      if (when === "spare") await continueCopiedBill(spare, bill.billId);
      const box = when === "old" ? old : spare;
      box.card.scriptLookups({ kind: "none" });
      const cash = await refundAsManager(box, bill.billId, bill.paid, "12.00", {
        overpaid: true,
        cashInstead: true,
      });
      box.card.scriptLookups(null);
      ok(cash);
    }
    if (when !== "both") await check(spare);
    const pass = await returning(old, spare);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await pass()).toBe("confirmed");
      const paidCash = when === "old" || when === "spare";
      expect(
        spare.db.all(sql`select method, state, applied_amount + tip_amount as amount
          from refunds order by method`),
      ).toEqual([
        { method: "card", state: when === "both" ? "failed" : "completed", amount: 1200 },
        ...(paidCash ? [{ method: "cash", state: "completed", amount: 1200 }] : []),
      ]);
      if (paidCash)
        expect(
          (await inTx(spare, (tx) => readBillBalance(tx, bill.billId, { now: new Date() })))
            .outstanding,
        ).toBe("12.00");
    }
  },
);

it.each([true, false])("reports €37 twice across a switch, dishes removed %s", async (removed) => {
  const old = await oldBox();
  const { billId, paid } = await sell(old);
  if (removed) {
    await saladOff(old, billId);
    await saladOff(old, billId, 1, false);
  }
  const options = removed ? { overpaid: true as const } : {};
  old.card.scriptNextRefund({ made: "completed", answer: "throw" });
  ok(await refundAsManager(old, billId, paid, "37.00", options));
  const row = old.db.get<{ id: string }>(sql`select id from refunds where state='pending'`)!;
  await attestTenderRefund(
    { ...old, admission, refundProviderFor: async () => old.card },
    row.id,
    "failed",
    { attestedBy: old.adminId, note: "Not listed" },
  );
  const spare = await takeOver(old);
  old.card.scriptLookups({ kind: "none" });
  ok(await refundAsManager(old, billId, paid, "37.00", { ...options, cashInstead: true }));
  old.card.scriptLookups(null);
  await check(spare);
  expect((await afterReturn(old, spare)).tooMuch).toEqual(["37.00"]);
});

const CHARGE = { provider: "fake", paymentRef: "reader-attempt" };
/** The card company's answer, heard by `on`: the card was charged. */
async function heardPaid(on: BillVenue) {
  const answer = { ...CHARGE, externalRef: "company-charge", settledAt: new Date() };
  await inTx(on, (tx) => captureAttempting(tx, answer));
}
const settle = (on: BillVenue) => settlePendingBillPayments({ ...on, admission });
/** The old box starts a 37.00 card payment before or after the copy, files its receipt, and stops with
 * 12.00 of it going back. `made` is whether the company has that refund. */
async function diesRefunding(started: "before the copy" | "after the copy", made = true) {
  const old = await oldBox();
  const billId = await tabWith(old, "Steak", "House salad");
  const start = async () => {
    const billPaymentId = await strandedPending(old, billId, 3700);
    const bill = { workingOrderId: workingOrderId(billId), billPaymentId };
    const { origin, nodeId } = old.cfg;
    const attempt = { ...CHARGE, ...bill, origin, nodeId, amount: centsToDecimal(3700) };
    await inTx(old, (tx) => insertAttempting(tx, attempt));
  };
  if (started === "before the copy") await start();
  const spare = await takeOver(old);
  if (started === "after the copy") await start();
  await heardPaid(old);
  expect(await settle(old)).toMatchObject({ received: 1, errors: [] });
  await goodwillUnheard(old, billId, made && "completed");
  expect(refundsOn(old)).toEqual([{ state: "pending", amount: 1200 }]);
  // A later receipt of the old box must arrive too.
  await sale.payPart(old, await tabWith(old, "Steak"), { cash: "25.00" });
  return { old, spare, billId };
}
const chargesOn = (box: BillVenue) =>
  box.db.all(sql`select state, external_ref as ref from payments where provider = 'fake'
    and payment_ref = ${CHARGE.paymentRef}`);
const salesOn = (box: BillVenue) =>
  box.db.all<{ total: number }>(sql`select total from sales order by rowid`).map((r) => r.total);

it.each(["before the copy", "after the copy"] as const)(
  "learns once from the company of a refund on a card started %s, and sends nothing",
  async (started) => {
    const { old, spare } = await diesRefunding(started);
    const sent = old.card.refundCalls.length;
    const pass = await returning(old, spare);
    for (let n = 0; n < 2; n++) expect(await pass()).toBe("confirmed");
    expect(filedBy(spare, old.cfg.nodeId)).toEqual(filedBy(old, old.cfg.nodeId));
    expect(refundsOn(spare)).toEqual([{ state: "pending", amount: 1200 }]);
    expect(await uncorrected(spare)).toMatchObject([{ params: { amount: "12.00" } }]);
    await check(spare);
    // The company is asked about its own charge, not about this box's name for the attempt.
    expect(old.card.lookupCalls.at(-1)).toMatchObject({ processorRef: "company-charge" });
    expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 1200 }]);
    await settle(spare);
    expect(await pass()).toBe("confirmed");
    expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 1200 }]);
    expect(old.card.refundCalls).toHaveLength(sent);
    expect(salesOn(spare)).toEqual([3700, 2500]);
  },
);

it.each(["before the copy", "after the copy"] as const)(
  "leaves waiting, unsent, a refund the company never got on a card started %s",
  async (started) => {
    const { old, spare } = await diesRefunding(started, false);
    const sent = old.card.refundCalls.length;
    expect(await (await returning(old, spare))()).toBe("confirmed");
    await check(spare);
    expect(refundsOn(spare)).toEqual([{ state: "pending", amount: 1200 }]);
    expect(old.card.refundCalls).toHaveLength(sent);
  },
);

it("takes the refund where this box heard of the charge itself and has filed nothing", async () => {
  const { old, spare } = await diesRefunding("before the copy");
  await heardPaid(spare);
  const pass = await returning(old, spare);
  for (let n = 0; n < 2; n++) expect(await pass()).toBe("confirmed");
  expect(await uncorrected(spare)).toMatchObject([{ params: { amount: "12.00" } }]);
  await check(spare);
  expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 1200 }]);
});

it("names the receipt and the refund where this box filed the same card itself", async () => {
  const { old, spare } = await diesRefunding("before the copy");
  const sent = old.card.refundCalls.length;
  await heardPaid(spare);
  expect(await settle(spare)).toMatchObject({ received: 1 });
  const pass = await returning(old, spare);
  for (let n = 0; n < 2; n++) {
    expect(await pass()).toBe("confirmed");
    expect(await moneyAlerts(spare)).toMatchObject([
      {
        params: {
          document: "receipt",
          invoice: firstReceiptOf(old),
          old: "refund",
          taken: "0.00",
          pending: "12.00",
        },
      },
    ]);
  }
  expect(filedBy(spare, old.cfg.nodeId)).toEqual(filedBy(old, old.cfg.nodeId));
  await check(spare);
  expect(old.card.refundCalls).toHaveLength(sent);
  expect(chargesOn(spare)).toEqual([{ state: "captured", ref: "company-charge" }]);
  expect(salesOn(spare)).toEqual([3700, 3700, 2500]);
  await raiseCorrectedTwice(spare.db, new Date());
  expect((await inTx(spare, listOpenIncidents)).map((r) => r.code)).toContain(
    "bill.corrected_twice",
  );
});

it.each(["asks nobody", "then settles its own bill"])(
  "finishes a return broken off on its way, where this box %s",
  async (meanwhile) => {
    const { old, spare } = await diesRefunding("before the copy");
    let cut = true;
    const pass = await returning(old, spare, undefined, undefined, async () => {
      if (cut) throw new Error("connection lost");
    });
    expect(await pass().catch(() => "broken off")).not.toBe("confirmed");
    expect(refundsOn(spare)).toEqual([{ state: "pending", amount: 1200 }]);
    if (meanwhile !== "asks nobody") await settle(spare);
    cut = false;
    expect(await pass()).toBe("confirmed");
    await check(spare);
    expect(refundsOn(spare)).toEqual([{ state: "completed", amount: 1200 }]);
    expect(filedBy(spare, old.cfg.nodeId)).toEqual(filedBy(old, old.cfg.nodeId));
  },
);
