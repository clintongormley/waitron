import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { incidents, invoiceCorrections, refunds } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { payments, type RefundAnswer } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import { seedNode } from "@waitron/db/testing/seed.js";
import type { BillBalance } from "./bill-balance.js";
import { excessRefunds } from "./closed-bill-money.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { attestTenderRefund } from "./tender-refund-sends.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import {
  bookedParty,
  chargeOnReader,
  issueBookingPayment,
  venueToday,
} from "./testing/booked-party.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { confineTo } from "./testing/session-holding.js";
import { ordersFor } from "./testing/order-venue.js";
import { letTheTillPrintReceipts, takeTheTillsPrinter } from "./testing/receipt-printing-till.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let at: AdvanceVenue;
const database = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
beforeEach(async () => {
  at = await provisionDayCloseVenue(database.db);
});
afterEach(() => {
  vi.useRealTimers();
});
const venue = () => at.venue;
const { settled, advances, onAdvance, receipts, billOf, partyOf } = dayCloseReopenedSteps(() => at);
const { ok } = onAdvance;

type Way = "card" | "cash" | "outside_waitron";
const WAYS = ["cash", "card", "outside_waitron"] as const;
const LOST: RefundAnswer = { kind: "uncertain", reason: "timeout" };

const booked = (amount: string, dishes: readonly string[]) =>
  bookedParty(at, "Set dinner", { dishes, amount, invoice: "ticket", reader: true });

/** Takes the booking's payment off the bill, as seating the party does; the payment's id there. */
async function apply(billId: string, advanceSaleId: string): Promise<string> {
  ok(
    await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId },
    ),
  );
  return (await onAdvance.balance(billId)).payments.find((p) => p.saleId === advanceSaleId)!.id;
}

async function seated(amount = "10.00", dishes: readonly string[] = ["Side"]) {
  const { billId, advanceSaleId: sale } = await booked(amount, dishes);
  return { billId, sale, paymentId: await apply(billId, sale) };
}
type Seated = Awaited<ReturnType<typeof seated>>;

const refund = ({ billId, paymentId }: Seated, way: Way, amount: string) =>
  settled.refund(billId, paymentId, amount, {
    overpaid: true,
    ...(way === "cash" && { cashInstead: true }),
    ...(way === "outside_waitron" && { outside: true as const, outsideNote: "TX1" }),
  });

const offers = ({ refundDestinations }: BillBalance) =>
  Object.fromEntries((refundDestinations?.overpaid ?? []).map((o) => [o.method, o.maximum]));
const offeredOn = async ({ billId }: { billId: string }) => offers(await onAdvance.balance(billId));
const everyWay = (amount: string) => Object.fromEntries(WAYS.map((way) => [way, amount]));

const corrections = (sale: string) => onAdvance.correctionsAgainst(sale).map((c) => c.change);
const sent = () => venue().card.refundCalls.map((call) => call.amount);
const chargeRef = (sale: string) =>
  venue().db.get<{ ref: string }>(
    sql`select coalesce(external_ref, payment_ref) as ref from payments where sale_id = ${sale}`,
  )!.ref;

/** Gives `amount` back to the card from the booking's own receipt, before the party is seated. */
async function returnBefore(sale: string, amount: string) {
  const way = await advances.tenderOf(sale);
  ok(await advances.press(sale, await advances.pressBody(sale, amount, way)));
}

const deps = () => {
  const { db, backend, clock, cfg, card } = venue();
  return {
    admission: testTradingAdmission(),
    db,
    backend,
    clock,
    cfg,
    refundProviderFor: async () => card,
  };
};
async function recover(minutes = 2) {
  const later = new Date(Date.now() + minutes * 60_000).toISOString();
  await recoverTenderRefunds({ ...deps(), clock: clockAtIso(later) });
}

/** Staff mark the newest refund, still unanswered, as failed. */
async function markFailed() {
  const row = venue().db.select().from(refunds).all().at(-1)!;
  expect(row.state).toBe("pending");
  await attestTenderRefund(deps(), row.id, "failed", {
    attestedBy: venue().adminId,
    note: "Not listed",
  });
  return row;
}

const foundAlerts = () =>
  venue()
    .db.select()
    .from(incidents)
    .where(eq(incidents.code, "bill.refund_found"))
    .all()
    .map(({ params }) => params);

const lose = (made: "completed" | "failed" | false) =>
  venue().card.scriptNextRefund({ made, answer: LOST });

async function closes({ billId }: Seated) {
  ok(await pressClose(venue(), venue().cookie, billId));
  expect(billOf(billId).status).toBe("settled");
}

async function dashboard(path: string, body?: unknown) {
  const { token } = await inTx(venue(), (tx) =>
    startManagementSession(tx, { method: "password", personId: venue().adminId }),
  );
  const cookie = `${MANAGEMENT_COOKIE}=${token}`;
  return send(ordersFor(venue()), cookie, "POST", `/management-api/orders/${path}`, body);
}

describe("a booking paid €10.00 on the card reader, on a €6.00 bill", () => {
  it("sends the €4.00 extra to the card, corrects its receipt once and lets staff close", async () => {
    const s = await seated();
    const before = await onAdvance.balance(s.billId);
    expect(before.overpaid).toBe("4.00");
    expect(offers(before)).toEqual(everyWay("4.00"));
    expect(before.refundDestinations!.overpaid.find((o) => o.method === "card")).toMatchObject({
      paymentId: s.paymentId,
      available: true,
    });
    expect(before.payments[0]).toMatchObject({
      method: "booking_advance",
      entry: "reader",
      cardLast4: "4242",
    });

    const answer = ok(await refund(s, "card", "4.00"));
    expect(answer.json).toMatchObject({ refund: { state: "completed", method: "card" } });
    expect(venue().card.refundCalls).toMatchObject([
      { amount: "4.00", processorRef: chargeRef(s.sale) },
    ]);
    expect(corrections(s.sale)).toEqual([-400]);
    const after = await onAdvance.balance(s.billId);
    expect(after).toMatchObject({ status: "open", overpaid: "0.00", outstanding: "0.00" });
    expect(after.payments[0]!.refunds).toMatchObject([{ method: "card", appliedAmount: "4.00" }]);
    await closes(s);
    expect(advances.keptAndDeclared(s.billId)).toEqual({ kept: 600, declared: 600 });
  });

  it.each(["cash", "outside_waitron"] as const)(
    "gives the €4.00 back by %s with the same correction and nothing sent to the card",
    async (way) => {
      const s = await seated();
      ok(await refund(s, way, "4.00"));
      expect(sent()).toEqual([]);
      expect(corrections(s.sale)).toEqual([-400]);
      expect(await onAdvance.balance(s.billId)).toMatchObject({
        overpaid: "0.00",
        outstanding: "0.00",
      });
      await closes(s);
    },
  );

  it("offers every way again when the card company refuses, and files nothing", async () => {
    const s = await seated();
    venue().card.scriptNextRefund({
      made: false,
      answer: { kind: "refused", httpStatus: 422, documented: true },
    });
    expect(ok(await refund(s, "card", "4.00")).json).toMatchObject({ refund: { state: "failed" } });
    expect(corrections(s.sale)).toEqual([]);
    expect(await offeredOn(s)).toEqual(everyWay("4.00"));
    ok(await refund(s, "card", "4.00"));
    expect(corrections(s.sale)).toEqual([-400]);
    await closes(s);
  });

  it.each([
    ["completed", [-400]],
    ["failed", []],
  ] as const)("waits for an unanswered refund, then files on %s", async (made, filed) => {
    const s = await seated();
    lose(made);
    expect(ok(await refund(s, "card", "4.00")).json).toMatchObject({
      refund: { state: "pending" },
    });
    expect(corrections(s.sale)).toEqual([]);
    expect(await offeredOn(s)).toEqual({});
    for (const way of WAYS) expect((await refund(s, way, "4.00")).status).toBe(409);
    await recover();
    await recover(5);
    expect(corrections(s.sale)).toEqual(filed);
    if (made === "failed") {
      expect(await offeredOn(s)).toEqual(everyWay("4.00"));
      ok(await refund(s, "card", "4.00"));
    }
    expect(corrections(s.sale)).toEqual([-400]);
    expect(await onAdvance.balance(s.billId)).toMatchObject({
      overpaid: "0.00",
      outstanding: "0.00",
    });
    await closes(s);
  });

  it.each(["card", "cash"] as const)(
    "asks about a refund marked failed before a second one by %s, and stops when it went through",
    async (way) => {
      const s = await seated();
      lose("completed");
      ok(await refund(s, "card", "4.00"));
      await markFailed();
      venue().card.lookupCalls.length = 0;
      const again = await refund(s, way, "4.00");
      expect(again).toMatchObject({
        status: 409,
        json: { code: "bill.refund_confirmed", params: { provider: "fake", money: "4.00" } },
      });
      expect(venue().card.lookupCalls).toHaveLength(1);
      expect(sent()).toEqual(["4.00"]);
      await recover();
      expect(corrections(s.sale)).toEqual([-400]);
      expect(await onAdvance.balance(s.billId)).toMatchObject({
        overpaid: "0.00",
        outstanding: "0.00",
      });
    },
  );

  it.each([
    ["an open", [-400, -400]],
    ["a closed", [-400]],
  ])(
    "says the €4.00 went back twice when cash was given and the card's yes reaches %s bill",
    async (bill, filed) => {
      const s = await seated();
      lose(false);
      ok(await refund(s, "card", "4.00"));
      const row = await markFailed();
      ok(await refund(s, "cash", "4.00"));
      expect(corrections(s.sale)).toEqual([-400]);
      if (bill === "a closed") await closes(s);
      venue().card.scriptLookups({
        kind: "match",
        outcome: "completed",
        providerRefundRef: "late",
        providerStatus: "completed",
      });
      await recover();
      expect(corrections(s.sale)).toEqual(filed);
      expect((await onAdvance.balance(s.billId)).outstanding).toBe("4.00");
      expect(foundAlerts()).toMatchObject([
        { orderId: s.billId, provider: row.provider, amount: "4.00", lateOutcome: "twice" },
      ]);
    },
  );
});

it("says when the corrected receipt of a card refund could not be printed", async () => {
  const s = await seated();
  await letTheTillPrintReceipts(venue());
  await takeTheTillsPrinter(venue());
  const { json } = ok(
    await settled.refund(s.billId, s.paymentId, "4.00", {
      overpaid: true,
      receipt: { medium: "print" },
    }),
  );
  const { id } = venue().db.get<{ id: string }>(
    sql`select id from sales where corrects_sale_id = ${s.sale}`,
  )!;
  expect(json.receipt).toEqual({ way: "listed", saleId: id });
});

describe("money returned to the card before the party is seated", () => {
  it.each(WAYS)("offers and returns the €1.00 left spare by %s", async (way) => {
    const { billId, advanceSaleId: sale } = await booked("10.00", ["Snack"]);
    await returnBefore(sale, "5.00");
    const s = { billId, sale, paymentId: await apply(billId, sale) };
    expect(await onAdvance.balance(billId)).toMatchObject({ overpaid: "1.00" });
    expect(await offeredOn(s)).toEqual(everyWay("1.00"));
    ok(await refund(s, way, "1.00"));
    expect(sent()).toEqual(way === "card" ? ["5.00", "1.00"] : ["5.00"]);
    expect(corrections(sale)).toEqual([-500, -100]);
    await closes(s);
  });

  it("offers only the €2.00 left of a €4.00 extra", async () => {
    const { billId, advanceSaleId: sale } = await booked("10.00", ["Side"]);
    await returnBefore(sale, "2.00");
    const s = { billId, sale, paymentId: await apply(billId, sale) };
    expect(await offeredOn(s)).toEqual(everyWay("2.00"));
    expect(await refund(s, "card", "2.01")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed" },
    });
    expect(sent()).toEqual(["2.00"]);
  });

  it("files a late return approved by one person whose correction another approved", async () => {
    const { billId, advanceSaleId: sale } = await booked("10.00", ["Side"]);
    const v = venue();
    const body = await advances.pressBody(sale, "3.00", await advances.tenderOf(sale));
    await confineTo(v.db, v.operatorId, [
      "payment.take",
      "sale.refund",
      "sale.view",
      "order.take",
      "sale.create",
    ]);
    lose("completed");
    ok(await advances.press(sale, body));
    const first = await markFailed();
    const correction = v.db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.originalSaleId, sale))
      .get()!;
    expect([first.authorizedBy, correction.authorizedBy]).toEqual([v.operatorId, v.adminId]);
    const closed = await send(
      v.app,
      v.cookie,
      "POST",
      `/api/invoice-corrections/${correction.id}/close`,
      { override: settled.ADMIN_PIN() },
    );
    expect(closed.json).toMatchObject({ state: "discarded" });
    const s = { billId, sale, paymentId: await apply(billId, sale) };
    expect(await offeredOn(s)).toEqual(everyWay("4.00"));
    await recover();
    expect(corrections(sale)).toEqual([-300]);
    expect(await offeredOn(s)).toEqual(everyWay("1.00"));
    ok(await refund(s, "card", "1.00"));
    expect(corrections(sale)).toEqual([-300, -100]);
    await closes(s);
  });
});

describe("a booking and a guest's cash on one bill", () => {
  /** €10.00 by booking and €5.00 in cash on a bill that falls to €7.00. */
  async function twoPayers() {
    const s = await seated("10.00", ["Salad", "Small plate"]);
    const cashId = await settled.pay(s.billId, "cash", "5.00");
    ok(await settled.billDiscount(s.billId, "9.00"));
    return { ...s, cashId };
  }

  it("offers the whole €8.00 in cash and only the booking's €3.00 to its card", async () => {
    const s = await twoPayers();
    expect(await offeredOn(s)).toEqual({ cash: "8.00", card: "3.00", outside_waitron: "8.00" });
    ok(await refund(s, "card", "3.00"));
    expect(corrections(s.sale)).toEqual([-300]);
    expect(await offeredOn(s)).toEqual({ cash: "5.00", outside_waitron: "5.00" });
  });

  it("gives the €8.00 back in cash across both without touching the card", async () => {
    const s = await twoPayers();
    // A till with no drawer of its own says where the cash comes from.
    venue().db.run(sql`update devices set cash_drawer_printer_id = null`);
    ok(
      await settled.refund(s.billId, s.cashId, "8.00", {
        overpaid: true,
        split: true,
        drawer: "none",
      }),
    );
    expect(sent()).toEqual([]);
    expect(corrections(s.sale)).toEqual([-300]);
    expect((await onAdvance.balance(s.billId)).overpaid).toBe("0.00");
  });
});

describe("the booking's own receipt", () => {
  const receipt = (sale: string) => inTx(venue(), (tx) => readRefundableTenders(tx, sale));

  it("offers the whole payment to the card while it is on no bill and on an open one", async () => {
    const { billId, advanceSaleId: sale } = await booked("10.00", ["Side"]);
    const whole = [{ method: "card", last4: "4242", appliedRemaining: "10.00" }];
    expect(await receipt(sale)).toMatchObject(whole);
    await apply(billId, sale);
    expect(await receipt(sale)).toMatchObject(whole);
  });

  /** A €6.00 bill the booking paid, reopened, lowered by €2.00 and closed by the day close. */
  async function closedWithExtra() {
    vi.setSystemTime(new Date("2027-01-12T12:00:00.000Z"));
    const s = await seated("6.00");
    await closes(s);
    expect(await receipt(s.sale)).toEqual([]);
    ok(await onAdvance.reopen(s.billId));
    ok(await settled.billDiscount(s.billId, "2.00"));
    vi.setSystemTime(new Date("2027-01-13T05:00:00.000Z"));
    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
    expect(billOf(s.billId).status).toBe("settled");
    return s;
  }

  it("offers a closed bill's extra only", async () => {
    const s = await closedWithExtra();
    expect(await receipt(s.sale)).toMatchObject([{ method: "card", appliedRemaining: "2.00" }]);
    expect(await offeredOn(s)).toEqual(everyWay("2.00"));
    ok(await refund(s, "card", "2.00"));
    expect(corrections(s.sale)).toEqual([-200]);
    expect(await receipt(s.sale)).toEqual([]);
  });

  it("names an unanswered refund of a closed bill's extra even where none can be offered", async () => {
    const s = await closedWithExtra();
    lose(false);
    ok(await refund(s, "card", "2.00"));
    const [row] = await inTx(venue(), (tx) =>
      readRefundableTenders(tx, s.sale, { closedBooking: false }),
    );
    expect(row).toMatchObject({ appliedRemaining: "0.00", pendingRefundId: expect.any(String) });
  });

  it("lets the Dashboard send a closed bill's extra to the card, and Check again finish it", async () => {
    const s = await closedWithExtra();
    lose("completed");
    const { json } = ok(
      await dashboard(`${s.billId}/payments/${s.paymentId}/refunds`, {
        submissionId: randomUUID(),
        appliedAmount: "2.00",
        tipAmount: "0.00",
        reason: "Extra",
        overpaid: true,
      }),
    );
    expect(sent()).toEqual(["2.00"]);
    expect(corrections(s.sale)).toEqual([]);
    const { id } = json.refund as { id: string };
    expect(ok(await dashboard(`${s.billId}/refunds/${id}/resolve`)).json).toEqual({
      outcome: "completed",
    });
    expect(corrections(s.sale)).toEqual([-200]);
  });
});

const keep = async ({ billId }: Partial<Seated>, overpaid: string) =>
  ok(
    await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      { submissionId: randomUUID(), overpaid },
    ),
  );
const storedTips = () =>
  venue()
    .db.select({
      method: refunds.method,
      applied: refunds.appliedAmount,
      tip: refunds.tipAmount,
      kept: refunds.keptTipAmount,
    })
    .from(refunds)
    .all();

const excess = () => inTx(venue(), async (tx) => excessRefunds(tx).map((found) => found.excess));

const add = ({ billId }: { billId: string }, dish: string) =>
  addDish(venue(), { partyId: partyOf(billId), tabId: billId }, at.offerFor(dish), "fire");

const pressUseTip = async (
  { billId }: { billId: string },
  amount: string,
  submissionId = randomUUID(),
) =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/use-tip`, {
    submissionId,
    amount,
    outstanding: (await onAdvance.balance(billId)).outstanding,
    expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
    shownInvoice: null,
  });

/** The extra kept as a tip, which then pays for a €4.00 dish and closes the bill. */
async function tipSpent() {
  const s = await seated();
  await keep(s, "4.00");
  await add(s, "Snack");
  ok(await pressUseTip(s, "4.00"));
  expect(billOf(s.billId).status).toBe("settled");
  return s;
}

describe("a booking's extra kept as a tip", () => {
  const undo = ({ billId, paymentId }: Seated, tip: string) =>
    settled.refund(billId, paymentId, "0.00", { tip, keptTip: true });
  /** The box this one took over gave the same tip back too. */
  async function againOnOldBox() {
    const row = venue().db.select().from(refunds).get()!;
    const nodeId = await seedNode(venue().db);
    const again = { id: randomUUID(), submissionId: randomUUID(), providerRefundRef: null };
    await venue()
      .db.insert(refunds)
      .values({ ...row, ...again, nodeId });
  }

  it("is sent back to the card as that tip", async () => {
    const s = await seated();
    await keep(s, "4.00");
    const ways = (await onAdvance.balance(s.billId)).refundDestinations!.keptTip;
    expect(ways.map(({ method, maximum }) => [method, maximum])).toEqual(
      WAYS.map((way) => [way, "4.00"]),
    );
    lose("completed");
    ok(await undo(s, "4.00"));
    await recover();
    expect(sent()).toEqual(["4.00"]);
    expect(storedTips()).toEqual([{ method: "card", applied: 0, tip: 400, kept: 400 }]);
    expect(corrections(s.sale)).toEqual([-400]);
    expect(await onAdvance.balance(s.billId)).toMatchObject({ tips: "0.00", outstanding: "0.00" });
    expect(await excess()).toEqual([]);
    await againOnOldBox();
    expect(await excess()).toEqual([400]);
  });

  it("still counts once the tip of a guest's card payment with a receipt of its own", async () => {
    const { billId } = await booked("10.00", ["Side"]);
    const paid = await advances.cash(billId, "5.00", {
      ownReceipt: true,
      method: "card",
      entry: "reader",
      tendered: undefined,
      tip: "1.00",
      addedTip: "1.00",
    });
    const { saleId } = ok(paid).json.payment as { saleId: string };
    const body = await advances.pressBody(saleId, "1.00", await advances.tenderOf(saleId), {
      purpose: "extra",
    });
    ok(await advances.press(saleId, body));
    expect(await excess()).toEqual([]);
    await againOnOldBox();
    expect(await excess()).toEqual([100]);
  });

  it("keeps the €1.00 left spare after a return before the party was seated", async () => {
    const { billId, advanceSaleId: sale } = await booked("10.00", ["Snack"]);
    await returnBefore(sale, "5.00");
    const s = { billId, sale, paymentId: await apply(billId, sale) };
    await keep(s, "1.00");
    expect(await onAdvance.balance(billId)).toMatchObject({ overpaid: "0.00", tips: "1.00" });
    expect(corrections(sale)).toEqual([-500, -100]);
  });

  it("is sent back to the card while its correction waits for the bill to close", async () => {
    const s = await seated("6.00");
    await closes(s);
    ok(await onAdvance.reopen(s.billId));
    ok(await settled.billDiscount(s.billId, "2.00"));
    await receipts.draft(partyOf(s.billId), s.billId, at.offerFor("Small plate"));
    await keep(s, "2.00");
    expect(corrections(s.sale)).toEqual([]);
    lose("completed");
    ok(await undo(s, "2.00"));
    await recover();
    expect(storedTips()).toEqual([{ method: "card", applied: 0, tip: 200, kept: 200 }]);
  });

  async function withCardTip(cardTip: string) {
    const { billId, advanceSaleId: sale } = await bookedParty(at, "Set dinner", {
      dishes: ["Side"],
      amount: "10.00",
      invoice: "ticket",
      reader: true,
      cardTip,
    });
    return { billId, sale, paymentId: await apply(billId, sale) };
  }

  it.each(["0.00", "2.00"])(
    "leaves only a card tip of €%s on the booking's own receipt",
    async (cardTip) => {
      const s = await withCardTip(cardTip);
      await keep(s, "4.00");
      await closes(s);
      expect((await advances.viewOf(s.sale)).extraPaid).toBe(cardTip);
    },
  );

  it("does not hide a tip the card itself paid, which goes back as one", async () => {
    const { sale } = await withCardTip("2.00");
    const way = await advances.tenderOf(sale);
    lose("completed");
    ok(
      await advances.press(sale, await advances.pressBody(sale, "2.00", way, { purpose: "extra" })),
    );
    await recover();
    expect(storedTips()).toEqual([{ method: "card", applied: 0, tip: 200, kept: 0 }]);
    expect(corrections(sale)).toEqual([]);
  });
});

describe("a booking's kept tip used to pay its bill, which then falls", () => {
  /** €4.00 of a €5.00 dish paid from the booking's tip before the dish came off. */
  async function fallen(s: { billId: string }) {
    await keep(s, "4.00");
    await add(s, "Small plate");
    ok(await pressUseTip(s, "4.00"));
    await onAdvance.cancel(s.billId, "Small plate");
    expect(await onAdvance.balance(s.billId)).toMatchObject({ status: "open", overpaid: "4.00" });
  }

  it("offers the booking's card, corrects its receipt once and lets staff close", async () => {
    const s = await seated();
    await fallen(s);
    const { refundDestinations } = await onAdvance.balance(s.billId);
    expect(refundDestinations!.overpaid).toMatchObject(
      WAYS.map((method) => ({ method, maximum: "4.00", paymentId: s.paymentId })),
    );
    ok(await refund(s, "card", "4.00"));
    expect(sent()).toEqual(["4.00"]);
    expect(corrections(s.sale)).toEqual([-400, -400]);
    for (const way of WAYS) expect((await refund(s, way, "4.00")).status).not.toBe(200);
    expect(sent()).toEqual(["4.00"]);
    await closes(s);
    expect(await onAdvance.balance(s.billId)).toMatchObject({
      overpaid: "0.00",
      outstanding: "0.00",
    });
    expect(advances.keptAndDeclared(s.billId)).toEqual({ kept: 600, declared: 600 });
  });

  it("offers the used tip first where the booking was paid outside Waitron", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", {
      dishes: ["Side"],
      amount: "10.00",
      invoice: "ticket",
    });
    await apply(billId, advanceSaleId);
    await fallen({ billId });
    const { payments, refundDestinations } = await onAdvance.balance(billId);
    const { id: paymentId } = payments.find((payment) => payment.fromTip)!;
    expect(refundDestinations!.overpaid).toMatchObject([
      { method: "cash", maximum: "4.00", paymentId },
      { method: "outside_waitron", maximum: "4.00", paymentId },
    ]);
  });

  it("gives the used tip back after what the bookings still hold", async () => {
    const party = await booked("7.50", ["Small plate"]);
    const sale = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { amount: "7.50", invoice: "ticket" },
    );
    await chargeOnReader(venue(), sale);
    const first = { ...party, sale, paymentId: await apply(party.billId, sale) };
    await apply(party.billId, party.advanceSaleId);
    await keep(first, "10.00");
    await add(first, "Wine");
    await add(first, "Snack");
    ok(await pressUseTip(first, "10.00"));
    await onAdvance.cancel(first.billId, "Wine");
    await onAdvance.cancel(first.billId, "Snack");
    expect(await offeredOn(first)).toEqual({
      cash: "10.00",
      card: "5.00",
      outside_waitron: "10.00",
    });
    const { paymentId } = (await onAdvance.balance(first.billId)).refundDestinations!.overpaid.find(
      ({ method }) => method === "card",
    )!;
    ok(await refund({ ...first, paymentId: paymentId! }, "card", "5.00"));
    expect(await offeredOn(first)).toEqual({ cash: "5.00", outside_waitron: "5.00" });
    const { id } = (await onAdvance.balance(first.billId)).payments.find((p) => p.fromTip)!;
    ok(await settled.refund(first.billId, id, "5.00", { overpaid: true }));
    await closes(first);
    expect(advances.keptAndDeclared(first.billId)).toEqual({ kept: 500, declared: 500 });
  });

  /** Lets the till's operator reopen an earlier day's bill, then closes the day. */
  async function closeDay({ billId }: Seated) {
    const permissions = ["payment.take", "sale.refund", "sale.rectify", "order.take"];
    await confineTo(venue().db, venue().operatorId, [...permissions, "sale.create"]);
    vi.setSystemTime(new Date("2027-01-13T05:00:00.000Z"));
    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
    expect(billOf(billId).status).toBe("settled");
  }
  const NOT_TO_CARD = { cash: "4.00", outside_waitron: "4.00" };

  it("leaves the card out while a day close holds the extra, also once reopened", async () => {
    vi.setSystemTime(new Date("2027-01-12T12:00:00.000Z"));
    const s = await seated();
    await fallen(s);
    await closeDay(s);
    expect(await offeredOn(s)).toEqual(NOT_TO_CARD);
    ok(await onAdvance.reopen(s.billId));
    expect(await offeredOn(s)).toEqual(NOT_TO_CARD);
  });

  it("leaves the card out once a day close corrected the bill, until it is reopened", async () => {
    vi.setSystemTime(new Date("2027-01-12T12:00:00.000Z"));
    const s = await tipSpent();
    ok(await onAdvance.reopen(s.billId));
    await onAdvance.cancel(s.billId, "Snack");
    await closeDay(s);
    expect(await offeredOn(s)).toEqual(NOT_TO_CARD);
    ok(await onAdvance.reopen(s.billId));
    expect(await offeredOn(s)).toEqual(everyWay("4.00"));
    ok(await refund(s, "card", "4.00"));
    await closes(s);
    expect(corrections(s.sale)).toEqual([-400, -400]);
    expect(advances.keptAndDeclared(s.billId)).toEqual({ kept: 600, declared: 600 });
  });
});

describe("a booking's kept tip whose card refund staff marked as failed", () => {
  it.each(["completed", "failed"] as const)(
    "is used only after the card company is asked, whose answer is %s",
    async (made) => {
      const s = await seated();
      await keep(s, "4.00");
      lose(made);
      ok(await settled.refund(s.billId, s.paymentId, "0.00", { tip: "4.00", keptTip: true }));
      await markFailed();
      await add(s, "Small plate");
      venue().card.lookupCalls.length = 0;
      const answer = await pressUseTip(s, "4.00");
      expect(venue().card.lookupCalls).toHaveLength(1);
      const after = await onAdvance.balance(s.billId);
      if (made === "failed") {
        ok(answer);
        expect(after).toMatchObject({ outstanding: "1.00", tips: "0.00" });
        return;
      }
      expect(answer).toMatchObject({
        status: 409,
        json: { code: "bill.refund_confirmed", params: { provider: "fake", money: "4.00" } },
      });
      expect(after).toMatchObject({ outstanding: "5.00", tips: "0.00" });
      expect(after).not.toHaveProperty("tipsUsed");
    },
  );
});

describe("a refund made on the card company's own site", () => {
  const find = (sale: string, amount: string) =>
    inTx(venue(), async (tx) => {
      const [payment] = await tx.select().from(payments).where(eq(payments.saleId, sale));
      const at = new Date();
      return storeFoundRefunds(tx, { nodeId: venue().cfg.nodeId, now: at }, payment!.id, [
        { providerRefundRef: randomUUID(), amount: decimal(amount), at },
      ]);
    });

  it("is flagged on the meal's bill, its kept tip as a tip", async () => {
    const s = await seated();
    await keep(s, "4.00");
    await find(s.sale, "10.00");
    expect(foundAlerts()).toMatchObject([{ orderId: s.billId, amount: "10.00" }]);
    expect(storedTips()).toEqual([{ method: "card", applied: 600, tip: 400, kept: 400 }]);
  });

  it("is flagged, and owed again, after the kept tip was used to pay the bill", async () => {
    const s = await tipSpent();
    await find(s.sale, "4.00");
    expect(foundAlerts()).toMatchObject([{ orderId: s.billId, amount: "4.00" }]);
    expect((await onAdvance.balance(s.billId)).outstanding).toBe("4.00");
  });

  it("is not over what was paid when it returned the whole charge after the tip was used", async () => {
    const s = await tipSpent();
    await find(s.sale, "10.00");
    expect((await onAdvance.balance(s.billId)).outstanding).toBe("10.00");
    expect(await excess()).toEqual([]);
  });

  it("counts as meal money first after a return before the party was seated", async () => {
    const { billId, advanceSaleId: sale } = await booked("10.00", ["Snack"]);
    await returnBefore(sale, "5.00");
    await keep({ billId, sale, paymentId: await apply(billId, sale) }, "1.00");
    await find(sale, "4.00");
    expect(storedTips().at(-1)).toEqual({ method: "card", applied: 400, tip: 0, kept: 0 });
  });
});
