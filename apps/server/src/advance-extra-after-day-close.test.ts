import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readVenueClock } from "@waitron/db";
import { loginWithPin } from "@waitron/identity";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { creditToZero } from "./cancel-credit.js";
import { correctionPaymentSales } from "./correction-payments.js";
import { outstandingBills } from "./overpaid-bills.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { reissue } from "./testing/reissued-receipt.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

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
const { settled, advances, onAdvance, receipts, ok, billOf } = dayCloseReopenedSteps(
  () => advanceVenue,
);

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

async function askRefund(bill: string, sale: string | null, amount: string) {
  const payment = (await onAdvance.balance(bill)).payments.find((p) => (p.saleId ?? null) === sale);
  return settled.refund(bill, payment!.id, amount, { overpaid: true });
}
const refund = async (bill: string, sale: string | null, amount: string) =>
  ok(await askRefund(bill, sale, amount));

describe("money given back on a bill the day close left below its advances", () => {
  it("files the return of an advance taken off for nothing", async () => {
    const bill = await reopenedAfterClose(["20.00"], "25.00");
    const [advance] = await advances.advancesOf(bill);

    await refund(bill, null, "5.00");
    await refund(bill, advance!, "20.00");

    expect(onAdvance.filedByRate(bill)).toEqual({});
    expect(billOf(bill).status).toBe("settled");
    noon(15);
    expect(await listed(bill)).toEqual([]);
  });

  // 25.00 of dishes less 16.00: 9.00 is owed, so 16.00 goes back, 5.00 of it from the cash.
  it.each([
    [
      "the second whole, then the first in part",
      [
        [1, "10.00"],
        [0, "1.00"],
      ],
    ],
    [
      "the first in part, then the second whole",
      [
        [0, "1.00"],
        [1, "10.00"],
      ],
    ],
  ] as [string, [number, string][]][])("leaves 9.00 filed refunding %s", async (_, parts) => {
    const bill = await reopenedAfterClose(["10.00", "10.00"], "16.00");
    const paid = await advances.advancesOf(bill);

    await refund(bill, null, "5.00");
    for (const [which, amount] of parts) await refund(bill, paid[which]!, amount);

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
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 600 });
    expect(billOf(bill).status).toBe("settled");
    expect(await listed(bill)).toEqual([]);
  });

  it("refuses it on the closed bill, saying the bill took the advance off", async () => {
    const bill = await closedBelow(["20.00"], "25.00");
    const [advance] = await advances.advancesOf(bill);

    const answer = await askRefund(bill, advance!, "20.00");

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "advance.taken_off_final_invoice", params: { saleId: advance } },
    });
    expect(onAdvance.filedByRate(bill)).toEqual({ "10.00": 2000 });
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
