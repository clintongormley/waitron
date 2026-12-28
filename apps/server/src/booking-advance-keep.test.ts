import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  activityLog,
  billPayments,
  parties,
  printJobs,
  readLiveSeriesIdTx,
  saleLines,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { recordCorrection } from "@waitron/core";
import { hashSessionToken, tillSessions } from "@waitron/identity";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  centsToDecimal,
  compareDecimal,
  decimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  subtractDecimal,
} from "@waitron/shared";
import { money } from "./bill-allocation.js";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { reversedLines } from "./cancel-credit.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readOrderRevision } from "./working-order-context.js";
import {
  advanceBills,
  entries,
  ownFigures,
  printed,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import { inTx, partyRevisionOf, send, statusOf, type BillVenue } from "./testing/bill-venue.js";
import { bookedParty, provisionBookingVenue } from "./testing/booked-party.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { fileCorrectiveOf, openCorrection } from "./testing/invoice-correction.js";
import { splitPartyBill } from "./testing/serve-line.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// Worked example E4: Acme SL's €1,000.00 booking payment against a meal of 32 × Group menu
// (€800.00). Keep the difference takes off only the meal, so the bill's invoice comes to €0.00 and
// closes at once, while F/3 still declares the whole €1,000.00.
let at: AdvanceVenue;
let venue: BillVenue;
/** The administrator's own shift session on the second till, and its cookie. */
let adminSessionId: string;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
    venue = at.venue;
    const token = randomUUID();
    const [session] = await db
      .insert(tillSessions)
      .values({
        deviceId: venue.device2Id,
        personId: venue.adminId,
        tokenHash: hashSessionToken(token),
      })
      .returning({ id: tillSessions.id });
    adminSessionId = session!.id;
    adminCookie = await sessionCookieForTest(db, token);
  },
});

const { caption, readTicket } = advanceBills(() => at);
const manager = () => ({ personId: venue.adminId, pin: "1234" });

/** What the till's Keep step shows staying on the payment: what is left of it over what the bill
 * still owes, as the bill's balance reads now. */
async function shownKept(billId: string, advanceSaleId: string): Promise<string> {
  const balance = (
    await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`)
  ).json as { outstanding: string; bookingPaymentsWaiting: { saleId: string; left: string }[] };
  const waiting = balance.bookingPaymentsWaiting.find(({ saleId }) => saleId === advanceSaleId);
  const over = subtractDecimal(decimal(waiting!.left), decimal(balance.outstanding));
  return money(compareDecimal(over, decimal("0")) > 0 ? over : decimal("0"));
}

async function keep(
  billId: string,
  advanceSaleId: string,
  override: { personId: string; pin: string } | null = manager(),
  options: { expectedKept?: string; submissionId?: string; cookie?: string } = {},
) {
  return send(
    venue.app,
    options.cookie ?? venue.cookie,
    "POST",
    `/api/working-orders/${billId}/booking-payments`,
    {
      submissionId: options.submissionId ?? randomUUID(),
      advanceSaleId,
      keepDifference: true,
      expectedKept: options.expectedKept ?? (await shownKept(billId, advanceSaleId)),
      ...(override === null ? {} : { override }),
    },
  );
}

function written() {
  return venue.db.get<Record<string, number>>(sql`select
    (select count(*) from bill_payments) as payments,
    (select count(*) from bill_advances) as advances,
    (select count(*) from invoice_corrections) as corrections,
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records`);
}

async function restOf(billId: string) {
  const [sale] = await inTx(venue, (tx) =>
    tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!;
}

function filedRecord(saleId: string) {
  const records = filedInvoicesOf(venue.db, saleId, new Date());
  expect(records).toHaveLength(1);
  expect(records[0]!.errors).toEqual([]);
  return records[0]!;
}

async function partyOf(billId: string): Promise<string> {
  const [bill] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return bill!.partyId!;
}

function cash(billId: string, amount: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

/** Credits the invoice `saleId` whole as the administrator: its lines reversed as cancelling an
 * order reverses them. The credit's id. */
async function creditWhole(saleId: string): Promise<string> {
  const { saleId: credit } = await inTx(venue, async (tx) => {
    const [sale] = await tx.select({ total: sales.total }).from(sales).where(eq(sales.id, saleId));
    const rows = await tx
      .select()
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo);
    return recordCorrection(tx, venue.backend, {
      origin: venue.cfg.origin,
      operationDescription: "Sale on premises",
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
      correctsSaleId: brandSaleId(saleId),
      authz: { sessionId: adminSessionId },
      clock: venue.clock,
      total: centsToDecimal(-sale!.total),
      lines: reversedLines(rows),
      wholeInvoice: true,
    });
  });
  return credit;
}

/** The bill's invoice printed on the till's receipt printer, as its Print receipt does. */
function printOriginal(billId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/sales/${billId}/receipt`, {});
}

/** The first `count` dishes, €25.00 each, paid in cash on a bill of their own. */
async function payForDishes(billId: string, count: number): Promise<void> {
  const partyId = await partyOf(billId);
  const lines = (await linesOn(billId)).slice(0, count);
  const amount = `${count * 25}.00`;
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments`,
    {
      submissionId: randomUUID(),
      picks: lines.map(({ id }) => ({ lineId: id, quantity: "1" })),
      partyId,
      expectedPartyRevision: await partyRevisionOf(venue, billId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

/** One Group menu saved on the bill and not sent: the bill's invoice waits for it. */
async function unsentRound(billId: string): Promise<void> {
  const partyId = await partyOf(billId);
  await inTx(venue, (tx) =>
    saveDraftForTest(tx, partyId, venue.operatorId, {
      billId,
      draftId: null,
      revision: 0,
      lines: [{ menuItemId: at.offerFor("Group menu"), quantity: "1" }],
    }),
  );
}

function linesOn(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo),
  );
}

async function removeOne(billId: string) {
  const partyId = await partyOf(billId);
  const [line] = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId)),
  );
  const ask = await inTx(venue, async (tx) => ({
    expectedEdit: await readBillEditState(tx, billId),
    expectedPartyRevision: (await tx.select().from(parties).where(eq(parties.id, partyId)))[0]!
      .revision,
    expectedBillRevision: await readOrderRevision(tx, billId),
    expectedContext: await readCancellationContext(tx, partyId, line!.id),
    submissionId: randomUUID(),
  }));
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/parties/${partyId}/lines/${line!.id}/cancel-item`,
    { ...ask, quantity: "1", outcome: "remove_charge" },
  );
}

describe("A reopened bill whose booking payment kept the difference", () => {
  const steps = settledBillSteps(() => venue);
  const bills = advanceBills(() => at);
  const paymentsOf = async (billId: string) =>
    (await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }))).payments;
  const everything = () => ({
    ...written(),
    ...venue.db.get<Record<string, number>>(sql`select
      (select count(*) from refunds) as refunds,
      (select count(*) from drawer_opens) as drawers,
      (select count(*) from print_jobs) as jobs`),
  });
  const refundIt = (billId: string, paymentId: string, amount: string) =>
    steps.refund(billId, paymentId, amount, { overpaid: true });

  it("refuses one dish off, then the whole meal, and offers none of the payment back, writing nothing", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    const [kept] = await paymentsOf(billId);
    expect(kept).toMatchObject({
      method: "booking_advance",
      applied: "800.00",
      refundable: { applied: "0.00", tip: "0.00" },
      refundableWithoutOwing: "0.00",
    });
    const before = everything();

    for (const [off, mealTotal] of [
      ["25.00", "775.00"],
      ["800.00", "0.00"],
    ] as const)
      expect(await steps.billDiscount(billId, off)).toMatchObject({
        status: 409,
        json: { code: "advance.exceeds_bill", params: { mealTotal, advances: "800.00" } },
      });
    expect(await refundIt(billId, kept!.id, "25.00")).toMatchObject({
      status: 409,
      json: { code: "advance.taken_off_final_invoice", params: { saleId: advanceSaleId } },
    });
    expect(everything()).toEqual(before);
  });

  it("offers no refund and no Correct invoice from the payment's own receipt while its bill waits to be issued, writing nothing", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    await unsentRound(billId);
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("open");
    const before = everything();
    const none = { available: false, reason: null };
    expect(await bills.viewOf(advanceSaleId)).toMatchObject({
      ways: [],
      refundDestinations: { dishes: [], goodwill: [], extra: [] },
      choices: { dishes: none, goodwill: none, extra: none },
    });
    const asked = { purpose: "goodwill", amount: "25.00" };
    for (const ask of [asked, { ...asked, cashInstead: true }])
      expect(await bills.previewGiveBack(advanceSaleId, ask)).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid" },
      });
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const correction = {
      submissionId: randomUUID(),
      gross: "200.00",
      reasonId: reason!.id,
      note: "Difference asked back",
      expectedSplit: [{ rate: "10.00", base: "181.82", tax: "18.18" }],
      override: manager(),
    };
    expect(await openCorrection(venue, advanceSaleId, correction, venue.cookie)).toMatchObject({
      json: { code: "invoice_correction.money_short", params: { moneyLeft: "0.00" } },
    });
    expect(everything()).toEqual(before);
  });

  it("gives the guests' own money back for a dish, never the booking's", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await cash(billId, "50.00")).status).toBe(200);
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    expect((await steps.billDiscount(billId, "25.00")).status).toBe(200);
    const before = everything();
    const [guests, booking] = await paymentsOf(billId);

    expect((await refundIt(billId, booking!.id, "25.00")).json.code).toBe(
      "advance.taken_off_final_invoice",
    );
    expect(everything()).toEqual(before);
    expect(await steps.billDiscount(billId, "25.01")).toMatchObject({
      json: { code: "advance.exceeds_bill", params: { mealTotal: "749.99", advances: "750.00" } },
    });

    expect((await refundIt(billId, guests!.id, "25.00")).status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(await bills.correctivesAgainst(advanceSaleId)).toEqual([]);
    // €25.00 of cash and the booking's €750.00 pay the meal; its document still says €1,000.00.
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 77500, declared: 102500 });
    expect(await bills.integrityIssues()).toEqual([]);
  });
});

describe("Keep the difference on a booking's payment", () => {
  it("E4: the bill's invoice takes off only the meal, files 0.00 and closes; F/3 still declares 909.09 + 90.91", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });

    const kept = await keep(billId, advanceSaleId);

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({
      total: "800.00",
      received: "800.00",
      outstanding: "0.00",
      payments: [{ method: "booking_advance", applied: "800.00", state: "received" }],
    });
    expect(await statusOf(venue, billId)).toBe("settled");
    const rest = await restOf(billId);
    const lines = await inTx(venue, (tx) =>
      tx
        .select({
          advanceRole: saleLines.advanceRole,
          deductsSaleId: saleLines.deductsSaleId,
          lineTotal: saleLines.lineTotal,
          lineGross: saleLines.lineGross,
        })
        .from(saleLines)
        .where(eq(saleLines.saleId, rest.id))
        .orderBy(saleLines.lineNo),
    );
    expect(lines).toEqual([
      { advanceRole: null, deductsSaleId: null, lineTotal: 72727, lineGross: 80000 },
      {
        advanceRole: "deduction",
        deductsSaleId: advanceSaleId,
        lineTotal: -72727,
        lineGross: -80000,
      },
    ]);
    const record = filedRecord(rest.id);
    expect(record).toMatchObject({ total: "0.00", vatTotal: "0.00" });
    const advance = filedRecord(advanceSaleId);
    expect(advance).toMatchObject({ total: "1000.00", vatTotal: "90.91" });
    expect(advance.breakdown).toEqual([["10.00", "909.09", "90.91"]]);
    const correctives = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, advanceSaleId)),
    );
    expect(correctives).toEqual([]);
  });

  it("records who approved it: a manager's PIN on a staff member's request, the payment and the 200.00 kept", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });

    const kept = await keep(billId, advanceSaleId);

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    const [payment] = await inTx(venue, (tx) =>
      tx
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, billId)),
    );
    const entries = await inTx(venue, (tx) =>
      tx
        .select()
        .from(activityLog)
        .where(
          and(
            eq(activityLog.kind, "bill.booking_payment_difference_kept"),
            eq(activityLog.subjectId, billId),
          ),
        ),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      personId: venue.operatorId,
      deviceId: venue.deviceId,
      data: { billPaymentId: payment!.id, kept: "200.00", authorizedBy: venue.adminId },
    });
  });

  it("records the sender as the approver when they hold sale.rectify themselves and give no PIN", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });

    const kept = await keep(billId, advanceSaleId, null, { cookie: adminCookie });

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    const entries = await inTx(venue, (tx) =>
      tx
        .select()
        .from(activityLog)
        .where(
          and(
            eq(activityLog.kind, "bill.booking_payment_difference_kept"),
            eq(activityLog.subjectId, billId),
          ),
        ),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      personId: venue.adminId,
      deviceId: venue.device2Id,
      data: { kept: "200.00", authorizedBy: venue.adminId },
    });
  });

  it("the bill's printed invoice takes off -800,00 on F/3's line", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await keep(billId, advanceSaleId)).status).toBe(200);

    const lines = printed(await readTicket((await restOf(billId)).id));

    const words = await caption(advanceSaleId);
    const taken = lines.filter((line) => line.includes(words));
    expect(taken).toHaveLength(1);
    expect(taken[0]).toMatch(/-800,00$/);
  });

  it.each([
    {
      paid: "no cash",
      cashFirst: null,
      taken: "-800,00",
      own: ownFigures("727,27", "10 %", "72,73"),
      split: { base: "727.27", tax: "72.73" },
    },
    {
      paid: "300.00 cash",
      cashFirst: "300.00",
      taken: "-500,00",
      own: ownFigures("454,55", "10 %", "45,45"),
      split: { base: "454.55", tax: "45.45" },
    },
  ])(
    "with $paid paid first, the queued original, a reprint and the emailed copy show under the line $taken the part of F/3 the invoice took off",
    async ({ cashFirst, taken, own, split }) => {
      const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
      if (cashFirst !== null) expect((await cash(billId, cashFirst)).status).toBe(200);
      expect((await keep(billId, advanceSaleId)).status).toBe(200);
      const rest = await restOf(billId);
      const words = await caption(advanceSaleId);
      const detail = (lines: string[]) => {
        const at = lines.findIndex((line) => line.includes(words));
        return [lines[at], lines[at + 1]];
      };
      const expected = [`${words} ${taken}`, own];

      const emailed = await inTx(venue, (tx) =>
        readReceiptEmailDocument(venue.backend, tx, venue.cfg, rest.id),
      );
      const deductions = emailed.result.lines.filter((line) => line.advance !== undefined);
      expect(deductions).toHaveLength(1);
      expect(deductions[0]!.advance).toMatchObject(split);

      expect(detail(printed(await readTicket(rest.id)))).toEqual(expected);
      const original = await printOriginal(billId);
      expect(original.status, JSON.stringify(original.json)).toBe(200);
      const reprint = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/transactions/${rest.id}/reprint`,
        {},
      );
      expect(reprint.status, JSON.stringify(reprint.json)).toBe(200);
      const jobs = await inTx(venue, (tx) =>
        tx
          .select({ payload: printJobs.payload, copy: printJobs.receiptCopy })
          .from(printJobs)
          .where(eq(printJobs.saleId, rest.id))
          .orderBy(printJobs.createdAt),
      );
      expect(jobs.map((job) => job.copy)).toEqual([false, true]);
      for (const job of jobs) expect(detail(entries(job.payload!))).toEqual(expected);
    },
  );

  it("a whole credit of the kept bill's 0.00 invoice gives back the 800,00 it took off F/3, with that part's own figures beneath", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    const rest = await restOf(billId);

    const credit = await creditWhole(rest.id);

    const lines = printed(await readTicket(credit));
    const words = await caption(advanceSaleId);
    const shown = lines.findIndex((line) => line.includes(words));
    expect([lines[shown], lines[shown + 1]]).toEqual([
      `${words} × -1 800,00`,
      ownFigures("727,27", "10 %", "72,73"),
    ]);
  });

  it("a booking payment taken off whole prints its own figures, as any advance does", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "40" });
    const taken = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId },
    );
    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    const rest = await restOf(billId);
    const words = await caption(advanceSaleId);
    expect((await printOriginal(billId)).status).toBe(200);
    const [job] = await inTx(venue, (tx) =>
      tx
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .where(eq(printJobs.saleId, rest.id)),
    );
    for (const lines of [printed(await readTicket(rest.id)), entries(job!.payload!)]) {
      const at = lines.findIndex((line) => line.includes(words));
      expect([lines[at], lines[at + 1]]).toEqual([
        `${words} -1000,00`,
        ownFigures("909,09", "10 %", "90,91"),
      ]);
    }
  });

  it("after €300 cash, Keep takes off the 500.00 the meal still owes, and the rest's invoice files the 300.00 paid", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await cash(billId, "300.00")).status).toBe(200);

    const kept = await keep(billId, advanceSaleId);

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({ status: "settled", received: "800.00", outstanding: "0.00" });
    expect(kept.json.payments).toContainEqual(
      expect.objectContaining({ method: "booking_advance", applied: "500.00" }),
    );
    const rest = await restOf(billId);
    const record = filedRecord(rest.id);
    expect(record).toMatchObject({ total: "300.00", vatTotal: "27.28" });
    expect(record.breakdown).toEqual([["10.00", "272.72", "27.28"]]);
  });

  it("a Keep sent after another till took €300 cash is refused advance.keep_changed with the 500.00 that would stay now, and nothing is written", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    const shown = await shownKept(billId, advanceSaleId);
    expect(shown).toBe("200.00");
    expect((await cash(billId, "300.00")).status).toBe(200);
    const before = written();

    const refused = await keep(billId, advanceSaleId, manager(), { expectedKept: shown });

    expect(refused).toEqual({
      status: 409,
      json: { code: "advance.keep_changed", params: { workingOrderId: billId, kept: "500.00" } },
    });
    expect(written()).toEqual(before);
    expect(await statusOf(venue, billId)).toBe("open");
    const kept = await keep(billId, advanceSaleId, manager(), { expectedKept: "500.00" });
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  });

  it("a Keep sent once the payment is no longer more than the bill still owes is refused advance.keep_changed with 0.00 staying, and nothing is written", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "48" });
    expect(await shownKept(billId, advanceSaleId)).toBe("0.00");
    const before = written();

    const refused = await keep(billId, advanceSaleId, manager(), { expectedKept: "0.00" });

    expect(refused).toEqual({
      status: 409,
      json: { code: "advance.keep_changed", params: { workingOrderId: billId, kept: "0.00" } },
    });
    expect(written()).toEqual(before);
    expect(await statusOf(venue, billId)).toBe("open");
  });

  it("refuses a Keep that names no amount staying, and writes nothing", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    const before = written();

    const refused = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId, keepDifference: true, override: manager() },
    );

    expect(refused).toMatchObject({
      status: 400,
      json: { params: { field: "expectedKept" } },
    });
    expect(written()).toEqual(before);
  });

  it("answers a Keep resent under its submission id with the bill, and refuses that id for a plain Take off or another amount staying", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    const submissionId = randomUUID();
    const first = await keep(billId, advanceSaleId, manager(), {
      submissionId,
      expectedKept: "200.00",
    });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = written();

    const again = await keep(billId, advanceSaleId, manager(), {
      submissionId,
      expectedKept: "200.00",
    });
    expect(again.status).toBe(200);
    const plain = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/booking-payments`,
      { submissionId, advanceSaleId },
    );
    const otherAmount = await keep(billId, advanceSaleId, manager(), {
      submissionId,
      expectedKept: "100.00",
    });

    const reused = {
      status: 409,
      json: { code: "submission.id_reused", params: { submissionId } },
    };
    expect(plain).toEqual(reused);
    expect(otherAmount).toEqual(reused);
    expect(written()).toEqual(after);
  });

  it("when money received already covers what is left of the meal, Keep is refused bill.nothing_outstanding and nothing is written", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await cash(billId, "400.00")).status).toBe(200);
    await payForDishes(billId, 20);
    const before = written();

    const refused = await keep(billId, advanceSaleId);

    expect(refused).toEqual({
      status: 409,
      json: { code: "bill.nothing_outstanding", params: { workingOrderId: billId } },
    });
    expect(written()).toEqual(before);
  });

  it("without sale.rectify it is refused authorization.not_permitted and nothing is written", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    const before = written();

    const refused = await keep(billId, advanceSaleId, null);

    expect(refused).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    expect(written()).toEqual(before);
    expect(await statusOf(venue, billId)).toBe("open");
  });

  it("with a second open bill of the party it is refused advance.party_bill_open and nothing is written", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu");
    const other = await inTx(venue, (tx) =>
      splitPartyBill(
        tx,
        venue.cfg,
        billId,
        [33, 34, 35, 36, 37, 38, 39, 40].map((lineNo) => ({ lineNo })),
      ),
    );
    const before = written();

    const refused = await keep(billId, advanceSaleId);

    expect(refused).toEqual({
      status: 409,
      json: { code: "advance.party_bill_open", params: { workingOrderId: other.billId } },
    });
    expect(written()).toEqual(before);
  });

  it("with a round saved but not sent, Keep leaves the bill open, and removing a dish is refused bill.below_advances against the 800.00 kept", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    await unsentRound(billId);
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("open");
    const before = written();

    const refused = await removeOne(billId);

    expect(refused).toEqual({
      status: 409,
      json: {
        code: "bill.below_advances",
        params: { workingOrderId: billId, advances: "800.00", excess: "25.00" },
      },
    });
    expect(written()).toEqual(before);
  });

  it("with a round saved but not sent, after Keep a round sent to the table goes on the same bill", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    await unsentRound(billId);
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    const partyId = await partyOf(billId);
    const linesBefore = await linesOn(billId);

    const { tabId } = await inTx(venue, async (tx) =>
      placeGroups(tx, venue.cfg, partyId, {
        groups: [
          { lines: [{ menuItemId: at.offerFor("Group menu"), quantity: "1" }], release: "fire" },
        ],
        operatorId: venue.operatorId,
        billId,
        expectedEdit: await readBillEditState(tx, billId),
      }),
    );

    expect(tabId).toBe(billId);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(await linesOn(billId)).toHaveLength(linesBefore.length + 1);
  });

  it.each([
    ["whole", "0.00"],
    ["with 100.00 of it given back first", "100.00"],
  ])(
    "with a round saved but not sent, after Keep on a payment %s Bills counts only the 800.00 kept, and a 25.00 dish ordered next as owed, as Pay does",
    async (_, back) => {
      const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
      if (back !== "0.00")
        await fileCorrectiveOf(venue, brandSaleId(advanceSaleId), back, adminSessionId);
      await unsentRound(billId);
      expect((await keep(billId, advanceSaleId)).status).toBe(200);
      const partyId = await partyOf(billId);
      const inBills = async () =>
        (await send(venue.app, venue.cookie, "GET", `/api/bills/${billId}`)).json;
      expect(await inBills()).toMatchObject({ total: "800.00", paid: "800.00", stillOwed: "0.00" });

      await inTx(venue, async (tx) =>
        placeGroups(tx, venue.cfg, partyId, {
          groups: [
            { lines: [{ menuItemId: at.offerFor("Group menu"), quantity: "1" }], release: "fire" },
          ],
          operatorId: venue.operatorId,
          billId,
          expectedEdit: await readBillEditState(tx, billId),
        }),
      );

      const pay = await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));
      expect(pay).toMatchObject({ total: "825.00", received: "800.00", outstanding: "25.00" });
      expect(await inBills()).toMatchObject({
        total: "825.00",
        paid: "800.00",
        stillOwed: "25.00",
      });
    },
  );

  it("once Keep has closed the bill, removing a dish is refused tab.not_open and nothing is written", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    const before = written();

    const refused = await removeOne(billId);

    expect(refused).toMatchObject({ status: 409, json: { code: "tab.not_open" } });
    expect(written()).toEqual(before);
  });

  it("after Keep, a round sent to the table goes on a new bill of the party", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Group menu", { quantity: "32" });
    expect((await keep(billId, advanceSaleId)).status).toBe(200);
    const partyId = await partyOf(billId);
    const linesBefore = await linesOn(billId);

    const { tabId } = await inTx(venue, (tx) =>
      placeGroups(tx, venue.cfg, partyId, {
        groups: [
          { lines: [{ menuItemId: at.offerFor("Group menu"), quantity: "1" }], release: "fire" },
        ],
        operatorId: venue.adminId,
      }),
    );

    expect(tabId).not.toBe(billId);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(await statusOf(venue, tabId)).toBe("open");
    expect(await linesOn(billId)).toEqual(linesBefore);
    expect(await linesOn(tabId)).toHaveLength(1);
  });
});
