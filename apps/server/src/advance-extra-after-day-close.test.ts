import { pressClose } from "./testing/exactly-paid-fixture.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPendingDiscounts } from "@waitron/adjustments";
import { readVenueClock } from "@waitron/db";
import { loginWithPin } from "@waitron/identity";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { saleId as brandSaleId } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { creditToZero } from "./cancel-credit.js";
import { correctionPaymentSales } from "./correction-payments.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { outstandingBills } from "./overpaid-bills.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty, issueBookingPayment } from "./testing/booked-party.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { reissue } from "./testing/reissued-receipt.js";
import { billRevisionOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

/** The bases to file a receipt's advance lines at, in place of those worked out. */
const filedAt = vi.hoisted(() => ({ bases: [] as string[] }));
vi.mock("./advance-deduction.js", async (load) => {
  const real = await load<typeof import("./advance-deduction.js")>();
  const deductAdvances: typeof real.deductAdvances = (...given) => {
    const made = real.deductAdvances(...given);
    for (const [at, line] of made.deductionLines.entries())
      line.lineTotal = line.unitPrice = filedAt.bases[at] ?? line.lineTotal;
    return made;
  };
  return { ...real, deductAdvances };
});

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionDayCloseVenue(db);
  },
});
const venue = () => advanceVenue.venue;
const steps = dayCloseReopenedSteps(() => advanceVenue);
const { settled, advances, onAdvance, receipts, ok, billOf, partyOf } = steps;

const noon = (day: number) => vi.setSystemTime(new Date(`2027-01-${day}T12:00:00.000Z`));
beforeEach(() => noon(12));
afterEach(async () => {
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useRealTimers();
});

/** The code the close of the business day before `day` ends with, `null` when it finished. */
async function dayClose(day: number) {
  vi.setSystemTime(new Date(`2027-01-${day}T05:00:00.000Z`));
  return newDayCloseJob(venue(), { at: new Date() }).pass();
}
const reopen = async (bill: string) =>
  ok(await reopenInPlace(venue(), bill, { approver: settled.ADMIN_PIN() }));
const listed = (bill: string) =>
  inTx(venue(), async (tx) =>
    (await outstandingBills(tx, await readVenueClock(tx), new Date()))
      .filter((row) => row.bill === bill)
      .map((row) => row.cents),
  );

/** A bill of 25.00 paid by `paid` advances and 5.00 in cash, reopened and discounted by `off`, and
 * closed by the day close. */
async function closedBelow(
  paid: string[],
  off: string,
  paidInAdvance: (advance: string) => Promise<unknown> = async () => {},
) {
  const bill = await advances.seated("Salad bowl", "Small plate");
  for (const amount of paid) await paidInAdvance(await advances.advance(bill, amount));
  await settled.pay(bill, "cash", "5.00");
  await reopen(bill);
  ok(await settled.billDiscount(bill, off));
  expect(await dayClose(13)).toBeNull();
  expect(billOf(bill).status).toBe("settled");
  noon(13);
  return bill;
}

/** {@link closedBelow}'s bill, reopened the day after. */
async function reopenedAfterClose(...made: Parameters<typeof closedBelow>) {
  const bill = await closedBelow(...made);
  await reopen(bill);
  return bill;
}

/** Takes the bill's one discount off. */
async function undiscount(bill: string) {
  const [discount] = await inTx(venue(), (tx) => readPendingDiscounts(tx, [bill]));
  ok(
    await send(
      venue().app,
      venue().cookie,
      "DELETE",
      `/api/working-orders/${bill}/discounts/${discount!.id}`,
      {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue(), bill),
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, bill)),
      },
    ),
  );
}

/** No till route takes a bill below its advances before its receipt. */
const priceSalad = (bill: string, cents: number) =>
  venue().db.run(sql`update working_order_lines set unit_price_gross = ${cents},
    line_total = ${cents} where working_order_id = ${bill} and name = 'Salad bowl'`);

async function askRefund(bill: string, sale: string | null, amount: string) {
  const payment = (await onAdvance.balance(bill)).payments.find((p) => (p.saleId ?? null) === sale);
  return settled.refund(bill, payment!.id, amount, { overpaid: true });
}
const refund = async (bill: string, sale: string | null, amount: string) =>
  ok(await askRefund(bill, sale, amount));

// First, while both series are at their first number.
it("reads two advances of one instant and one number, in two series, by their receipts' ids", async () => {
  const booked = { quantity: "4", amount: "20.00" };
  const at = { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Salad bowl") };
  const { billId, advanceSaleId: booking } = await bookedParty(at, "Set dinner", booked);
  const advance = await advances.advance(billId, "20.00");
  const path = `/api/working-orders/${billId}/booking-payments`;
  // Left to itself the database reads a bill's payments by submission id: the opposite order.
  const digit = booking < advance ? "f" : "0";
  const submissionId = `${digit.repeat(8)}-0000-4000-8000-000000000000`;
  const taking = { submissionId, advanceSaleId: booking };
  ok(await send(venue().app, venue().cookie, "POST", path, taking));
  const issued = venue().db.all(sql`select s.id, s.issued_at as at, s.invoice_number as number
    from sales s join bill_advances b on b.advance_sale_id = s.id order by b.rowid`);
  const same = { at: new Date().toISOString(), number: 1 };
  expect(issued).toEqual([advance, booking].map((id) => ({ id, ...same })));

  const { credits } = await inTx(venue(), (tx) => readBillAdvances(tx, [billId]));
  const read = credits.get(billId)!.map(({ saleId }) => saleId);
  expect(read).toEqual([booking, advance].sort());
});

describe("money given back on a bill the day close left below its advances", () => {
  it("files the return of an advance taken off for nothing", async () => {
    const bill = await reopenedAfterClose(["20.00"], "25.00");
    const [advance] = await advances.advancesOf(bill);

    await refund(bill, null, "5.00");
    await refund(bill, advance!, "20.00");
    ok(await pressClose(venue(), venue().cookie, bill));

    expect(onAdvance.filedByRate(bill)).toEqual({});
    expect(billOf(bill).status).toBe("settled");
    noon(15);
    expect(await listed(bill)).toEqual([]);
  });

  // 25.00 of dishes less 16.00: 9.00 is owed, so 16.00 goes back, 5.00 of it from the cash.
  it.each([
    ["the second whole, then the first in part", 1, "10.00", "1.00"],
    ["the first in part, then the second whole", 0, "1.00", "10.00"],
    ["the second in part, then the first whole", 1, "1.00", "10.00"],
    ["the second nearly whole, then the first in part", 1, "9.00", "2.00"],
  ])("leaves 9.00 filed refunding %s", async (_, which, amount, rest) => {
    const bill = await reopenedAfterClose(["10.00", "10.00"], "16.00");
    const paid = await advances.advancesOf(bill);

    await refund(bill, null, "5.00");
    await refund(bill, paid[which]!, amount);
    await refund(bill, paid[1 - which]!, rest);
    ok(await pressClose(venue(), venue().cookie, bill));

    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 900 });
    expect(billOf(bill).status).toBe("settled");
    noon(15);
    expect(await listed(bill)).toEqual([]);
  });

  it("credits the full invoice an advance taken off for nothing was made", async () => {
    const bill = await reopenedAfterClose(["20.00"], "25.00", (advance) =>
      reissue(venue(), brandSaleId(advance)),
    );
    const [advance] = await advances.advancesOf(bill);

    await refund(bill, null, "5.00");
    await refund(bill, advance!, "20.00");
    ok(await pressClose(venue(), venue().cookie, bill));

    expect(onAdvance.filedByRate(bill)).toEqual({});
    expect(billOf(bill).status).toBe("settled");
  });

  it("lists and files the second's 10.00 once goodwill has come out of the first", async () => {
    const bill = await closedBelow(["10.00", "10.00"], "15.00");
    const [, second] = await advances.advancesOf(bill);
    await refund(bill, null, "5.00");

    const receipt = await receipts.ownSale(bill);
    await advances.giveBack(receipt, "4.00");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 1600 });
    expect(await listed(bill)).toEqual([1000]);

    // The full invoice of 6.00 lists what paid it: the first advance, not the second.
    const { invoiceSaleId } = await reissue(venue(), brandSaleId(receipt));
    expect(await advances.readTicket(invoiceSaleId)).toMatchObject({
      total: "6.00",
      payments: [{ amount: "6.00", refunds: [{ amount: "4.00" }] }],
    });

    await reopen(bill);
    await refund(bill, second!, "10.00");
    ok(await pressClose(venue(), venue().cookie, bill));
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 600 });
    expect(billOf(bill).status).toBe("settled");
    expect(await listed(bill)).toEqual([]);
  });

  it("files it on the closed bill, once", async () => {
    const bill = await closedBelow(["20.00"], "25.00");
    const [advance] = await advances.advancesOf(bill);

    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 2000 });
    expect(await listed(bill)).toEqual([2500]);

    await refund(bill, advance!, "20.00");

    expect(onAdvance.filedByRate(bill)).toEqual({});
    expect(await listed(bill)).toEqual([500]);
    expect(await askRefund(bill, advance!, "0.01")).toMatchObject({
      status: 400,
      json: { code: "tender.refund_unavailable" },
    });
    expect(onAdvance.filedByRate(bill)).toEqual({});
  });
});

describe("an advance a closed bill no longer takes off, but whose money still paid it", () => {
  const paying = async (bill: string) => {
    const receipt = await receipts.ownSale(bill);
    return (await inTx(venue(), (tx) => correctionPaymentSales(tx, receipt))).slice(1);
  };

  it("stays one of the bill's payments once it was refunded whole", async () => {
    const bill = await reopenedAfterClose(["10.00", "10.00"], "16.00");
    const [first, second] = await advances.advancesOf(bill);
    expect(await paying(bill)).toEqual([]);

    await refund(bill, null, "5.00");
    await refund(bill, second!, "10.00");
    await refund(bill, first!, "1.00");
    ok(await pressClose(venue(), venue().cookie, bill));

    expect(await paying(bill)).toEqual([
      { saleId: first, advance: { standing: true } },
      { saleId: second, advance: { standing: false } },
    ]);
  });

  it("stays one of the bill's payments once its receipt was credited whole", async () => {
    const bill = await advances.seated("Salad bowl", "Small plate");
    const advance = await advances.advance(bill, "20.00");
    await settled.pay(bill, "cash", "5.00");
    const receipt = { id: brandSaleId(await receipts.ownSale(bill)), total: 500 };
    await inTx(venue(), async (tx) => {
      const { deviceId, adminId: personId, backend, clock, cfg } = venue();
      const { id: sessionId } = await loginWithPin(tx, { deviceId, personId, pin: "1234" });
      const ask = { reason: "other", personId, askedAt: cfg.origin } as const;
      await creditToZero(tx, { backend, clock }, cfg, receipt, { sessionId }, ask);
    });

    expect(await paying(bill)).toEqual([{ saleId: advance, advance: { standing: false } }]);
  });
});

describe("a bill raised again after the day close took an advance off for nothing", () => {
  it.each([
    ["one advance, the whole bill made free by mistake", ["20.00"], "25.00"],
    ["the later of two, 16.00 taken off by mistake", ["10.00", "10.00"], "16.00"],
  ])("%s: closes at its price once the discount goes", async (_, paid, off) => {
    const bill = await reopenedAfterClose(paid, off);
    await undiscount(bill);

    expect(await dayClose(14)).toBeNull();

    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 2500 });
    noon(15);
    expect(await listed(bill)).toEqual([]);
  });

  it("takes off only the part of that advance the bill needs", async () => {
    const bill = await reopenedAfterClose(["10.00", "10.00"], "16.00");
    const [first, second] = await advances.advancesOf(bill);
    await refund(bill, null, "5.00");
    await refund(bill, first!, "10.00");

    for (const night of [14, 15]) expect(await dayClose(night)).toBeNull();

    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 1000 });
    expect(await listed(bill)).toEqual([100]);
    noon(15);
    await reopen(bill);
    await refund(bill, second!, "1.00");
    ok(await pressClose(venue(), venue().cookie, bill));
    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 900 });
    expect(await listed(bill)).toEqual([]);
  });

  it("takes off 16.00 of a 20.00 advance at the day close, and not when a person prints", async () => {
    const bill = await reopenedAfterClose(["20.00"], "25.00");
    const [advance] = await advances.advancesOf(bill);
    await refund(bill, null, "5.00");
    await undiscount(bill);
    ok(await settled.billDiscount(bill, "9.00"));

    expect(await onAdvance.close(bill)).toMatchObject({ json: { code: "bill.overpaid" } });
    for (const night of [14, 15]) expect(await dayClose(night)).toBeNull();

    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 2000 });
    expect(await listed(bill)).toEqual([400]);
    noon(15);
    await reopen(bill);
    await refund(bill, advance!, "4.00");
    ok(await pressClose(venue(), venue().cookie, bill));
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 1600 });
    expect(await listed(bill)).toEqual([]);
  });

  it("takes off part of the second once goodwill came out of the first", async () => {
    const bill = await closedBelow(["10.00", "10.00"], "15.00");
    await refund(bill, null, "5.00");
    await advances.giveBack(await receipts.ownSale(bill), "4.00");
    await reopen(bill);

    for (const night of [14, 15]) expect(await dayClose(night)).toBeNull();

    // The meal comes to 6.00; the 16.00 the guest has left on the bill is 10.00 too much.
    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 1000 });
    expect(await listed(bill)).toEqual([1000]);
  });

  it("counts an advance its receipt never took off as the bill's own from then on", async () => {
    const bill = await advances.seated("Salad bowl", "Small plate");
    const first = await advances.advance(bill, "10.00");
    const second = await advances.advance(bill, "10.00");
    priceSalad(bill, 400);
    expect(await dayClose(13)).toBeNull();
    noon(13);
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 2000 });
    expect(await listed(bill)).toEqual([1100]);
    await reopen(bill);
    priceSalad(bill, 2000);
    await settled.pay(bill, "cash", "5.00");
    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 2500 });

    for (const advance of [first, second])
      expect(
        await advances.previewGiveBack(advance, { purpose: "goodwill", amount: "1.00" }),
      ).toMatchObject({ status: 409, json: { code: "advance.taken_off_final_invoice" } });
    await advances.giveBack(await receipts.ownSale(bill), "12.00");

    expect(advances.keptAndDeclared(bill)).toEqual({ kept: 1300, declared: 1300 });
    expect(onAdvance.correctionsAgainst(first)).toEqual([{ change: -1000, leaves: null }]);
    expect(onAdvance.correctionsAgainst(second)).toEqual([{ change: -1000, leaves: null }]);
  });
});

describe("a bill given goodwill, then cut below its advance", () => {
  // 25.00 paid 20.00 in advance and 5.00 in cash.
  it.each([
    ["1.00", "10.00", 1000],
    ["1.00", "5.00", 500],
    ["5.00", "10.00", 1000],
  ])("closes with %s given and %s off", async (goodwill, off, extra) => {
    const bill = await advances.seated("Salad bowl", "Small plate");
    await advances.advance(bill, "20.00");
    await settled.pay(bill, "cash", "5.00");
    await advances.giveBack(await receipts.ownSale(bill), goodwill);
    await reopen(bill);
    ok(await settled.billDiscount(bill, off));

    for (const night of [13, 14, 15]) expect(await dayClose(night)).toBeNull();

    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 2000 });
    expect(await listed(bill)).toEqual([extra]);
  });

  it("counts only the goodwill, not the advance it was given back from", async () => {
    // The first advance and the 5.00 of cash pay the 10.00 left; the second is cut to nothing.
    const bill = await closedBelow(["10.00", "10.00"], "15.00");
    await refund(bill, null, "5.00");
    await advances.giveBack(await receipts.ownSale(bill), "4.00");
    await reopen(bill);
    await undiscount(bill);
    // At 19.00 less the 4.00, all of the second goes on the bill again.
    ok(await settled.billDiscount(bill, "6.00"));

    expect(await dayClose(14)).toBeNull();

    expect(billOf(bill).status).toBe("settled");
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 1500 });
    expect(await listed(bill)).toEqual([100]);
  });
});

describe("a booking's payment the bill took only part of, cut and then needed again", () => {
  /** A 120.00 bill paid 70.00 in advance, `cash`, and by `kept` less than a booking's 1,000.00,
   * issued last, so cut first. */
  async function keptDifference(cash: string | null, kept: string) {
    const { billId, ...booking } = await bookedParty(
      { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Tasting menu") },
      "Set dinner",
      { quantity: "1", amount: "50.00" },
    );
    await advances.advance(billId, "70.00");
    if (cash !== null) await settled.pay(billId, "cash", cash);
    vi.setSystemTime(new Date("2027-01-12T12:10:00.000Z"));
    const advanceSaleId = await issueBookingPayment(
      advanceVenue,
      { ...booking, day: "2027-01-12" },
      { amount: "1000.00" },
    );
    const path = `/api/working-orders/${billId}/booking-payments`;
    const taking = { submissionId: randomUUID(), advanceSaleId, keepDifference: true };
    const agreed = { expectedKept: kept, override: settled.ADMIN_PIN() };
    ok(await send(venue().app, venue().cookie, "POST", path, { ...taking, ...agreed }));
    expect(billOf(billId).status).toBe("settled");
    return billId;
  }

  it.each(["open", "closed"])(
    "keeps only the guest's excess when the bill is %s",
    async (state) => {
      const bill = await keptDifference(null, "950.00");
      await reopen(bill);
      ok(await settled.billDiscount(bill, "50.00"));
      if (state === "closed") expect(await dayClose(13)).toBeNull();
      const { app, cookie } = venue();
      const before = await onAdvance.balance(bill);
      expect(before.overpaid).toBe("50.00");
      if (state === "closed") expect(before).toMatchObject({ keepAsTip: "0.00" });
      const result = await send(
        app,
        cookie,
        "POST",
        `/api/working-orders/${bill}/overpaid/keep-as-tip`,
        { submissionId: randomUUID(), overpaid: "50.00" },
      );
      if (state === "closed") {
        expect(result).toMatchObject({ status: 409 });
        expect((await onAdvance.balance(bill)).tips).toBe("0.00");
      } else {
        ok(result);
        const { payments } = await onAdvance.balance(bill);
        expect(payments.find((p) => p.method === "booking_advance")).toMatchObject({
          applied: "50.00",
          tip: "0.00",
        });
        expect(payments.find((p) => p.method === "cash")).toMatchObject({
          applied: "20.00",
          tip: "50.00",
        });
      }
    },
  );

  it.each([
    ["20.00", "970.00", { "10.00": 109000 }],
    [null, "950.00", { "10.00": 107000 }],
  ])("closes at its price with %s in cash", async (cash, kept, filed) => {
    const billId = await keptDifference(cash, kept);
    expect(onAdvance.filedByRate(billId)).toEqual(filed);
    await reopen(billId);
    ok(await settled.billDiscount(billId, "50.00"));
    expect(await dayClose(13)).toBeNull();
    expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 107000 });
    noon(13);
    await reopen(billId);
    await undiscount(billId);

    for (const night of [14, 15]) expect(await dayClose(night)).toBeNull();

    expect(billOf(billId).status).toBe("settled");
    expect(onAdvance.filedByRate(billId)).toEqual(filed);
    expect(await listed(billId)).toEqual([]);
  });
});

it("gives back in cash, once reopened, what a booking's payment holds over a bill the day close cut below it", async () => {
  const { billId, advanceSaleId } = await bookedParty(
    { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Small plate") },
    "Set dinner",
    { quantity: "5", amount: "20.00" },
  );
  const path = `/api/working-orders/${billId}/booking-payments`;
  const taking = { submissionId: randomUUID(), advanceSaleId };
  ok(await send(venue().app, venue().cookie, "POST", path, taking));
  await settled.pay(billId, "cash", "5.00");
  await reopen(billId);
  ok(await settled.billDiscount(billId, "13.00"));
  expect(await dayClose(13)).toBeNull();
  expect(await listed(billId)).toEqual([1300]);
  expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 2000 });
  noon(13);
  await reopen(billId);

  await refund(billId, null, "5.00");
  await refund(billId, advanceSaleId, "8.00");

  for (const night of [14, 15]) expect(await dayClose(night)).toBeNull();
  expect(billOf(billId).status).toBe("settled");
  expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 1200 });
  expect(await listed(billId)).toEqual([]);
});

describe("30.00 of dishes with 0.01 in cash, cut below its two advances", () => {
  it.each([
    ["with a 0.01 advance", ["29.98", "0.01"], [], [2723, -2182, 1], [2998, -2400, 1]],
    ["rounded on its last one", ["20.00", "9.99"], ["-18.18", "-9.06"], [906, -364], [999, -400]],
  ])("%s, puts back the lines its receipt filed", async (_name, paid, old, bases, grosses) => {
    const bill = await advances.seated("Side", "Side", "Side", "Side", "Side");
    for (const amount of paid) await advances.advance(bill, amount);
    filedAt.bases = old;
    await settled.pay(bill, "cash", "0.01");
    filedAt.bases = [];
    await reopen(bill);
    ok(await settled.billDiscount(bill, "6.00"));

    expect(await dayClose(13)).toBeNull();

    expect(
      venue().db.all(sql`select l.line_total as base, l.line_gross as gross from sale_lines l
        join sales s on s.id = l.sale_id where l.advance_role = 'deduction'
        and s.corrects_sale_id = ${await receipts.ownSale(bill)} order by l.line_no`),
    ).toEqual(bases.map((base, at) => ({ base, gross: grosses[at] })));
  });
});

it("closes a 3.90 bill paid by nine advances of 0.39, then cut by 3.60", async () => {
  const bill = await advances.seated("Salad bowl");
  priceSalad(bill, 390);
  for (let paid = 0; paid < 9; paid++) await advances.advance(bill, "0.39");
  await settled.pay(bill, "cash", "0.39");
  await reopen(bill);
  ok(await settled.billDiscount(bill, "3.60"));

  expect(await dayClose(13)).toBeNull();
  expect(billOf(bill).status).toBe("settled");
});

it("closes a 120.00 bill that needs again the advances its largest alone had covered", async () => {
  const bill = await advances.seated("Tasting menu", "Small plate");
  await advances.advance(bill, "24.97");
  for (let paid = 0; paid < 19; paid++) await advances.advance(bill, "5.00");
  await settled.pay(bill, "cash", "5.03");
  await reopen(bill);
  ok(await settled.discountDish(bill, "Tasting menu", "95.03"));
  await onAdvance.cancel(bill, "Small plate");
  expect(await dayClose(13)).toBeNull();
  noon(13);
  await reopen(bill);
  await undiscount(bill);
  await refund(bill, null, "5.00");

  expect(await dayClose(14)).toBeNull();

  expect(billOf(bill).status).toBe("settled");
  expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 12000 });
});

it("opens a closed bill at all it is overpaid, offering all of it", async () => {
  const { app, cookie } = venue();
  const bill = await advances.seated("Salad bowl", "Small plate", "Snack");
  await advances.advance(bill, "20.00");
  await settled.pay(bill, "cash", "8.00");
  await onAdvance.cancel(bill, "Snack");
  expect(await dayClose(13)).toBeNull();
  noon(13);
  await reopen(bill);
  ok(await settled.discountDish(bill, "Salad bowl", "9.00"));
  expect(await dayClose(14)).toBeNull();
  noon(14);
  const keep = (overpaid: string) =>
    send(app, cookie, "POST", `/api/working-orders/${bill}/overpaid/keep-as-tip`, {
      submissionId: randomUUID(),
      overpaid,
    });

  const inTableList = async () => {
    const { json } = await send(app, cookie, "GET", `/api/parties/${partyOf(bill)}/bills`);
    const [row] = json as unknown as { overpaid?: string; wholeOverpaid?: string }[];
    return [row!.overpaid, row!.wholeOverpaid];
  };

  expect(await listed(bill)).toEqual([1200]);
  expect(await inTableList()).toEqual(["5.00", "12.00"]);
  expect(await onAdvance.balance(bill)).toMatchObject({
    total: "16.00",
    overpaid: "12.00",
    overpaidInAdvances: "4.00",
    keepAsTip: "12.00",
    refundDestinations: {
      overpaid: [
        { method: "cash", maximum: "12.00" },
        { method: "outside_waitron", maximum: "12.00" },
      ],
    },
  });
  const giveBack = `/api/transactions/${await receipts.ownSale(bill)}/give-back`;
  const { billExtra } = (await send(app, cookie, "GET", giveBack)).json;
  expect(billExtra).toMatchObject({ held: "3.00", overpaid: "12.00" });
  expect(billExtra).toMatchObject({ inAdvances: true });
  expect(await keep("8.00")).toMatchObject({
    json: { code: "bill.overpaid_changed", params: { overpaid: "12.00" } },
  });
  expect(await listed(bill)).toEqual([1200]);
  ok(await keep("12.00"));
  const opened = await onAdvance.balance(bill);
  expect(opened).toMatchObject({ outstanding: "0.00", overpaid: "0.00", tips: "12.00" });
  expect(opened.refundDestinations!.overpaid).toEqual([]);
  expect(await inTableList()).toEqual([undefined, undefined]);
  expect(advances.keptAndDeclared(bill)).toEqual({ kept: 1600, declared: 1600 });
});

it("keeps a bill closed at 0.00 on its own day, also once paid more and refunded", async () => {
  noon(19);
  const bill = await advances.seated("Salad bowl", "Small plate");
  await advances.advance(bill, "23.50");
  priceSalad(bill, 400);
  expect(await dayClose(20)).toBeNull();
  const on = (day: string) =>
    inTx(venue(), async (tx) => {
      const dates = `type=overpaid&preset=custom&from=${day}&to=${day}`;
      const query = parseTransactionsQuery(new URLSearchParams(dates));
      const found = (await readFindTransactions(tx, query)).rows.map((row) => row.businessDay);
      const close = await computeDailyClose(tx, {
        ...(await readVenueClock(tx)),
        businessDay: day,
      });
      return [found, close.departmentTakings.map((row) => row.billsClosed.count)];
    });
  const days = async () => [await on("2027-01-19"), await on("2027-01-20")].flat();
  expect(await days()).toEqual([["2027-01-19"], [1], [], []]);
  noon(20);
  await reopen(bill);
  priceSalad(bill, 2000);
  await settled.pay(bill, "cash", "1.50");
  const cash = (await onAdvance.balance(bill)).payments.find((p) => !p.saleId)!;
  ok(await settled.refund(bill, cash.id, "1.50"));
  expect(await days()).toEqual([[], [1], [], [0]]);
});
