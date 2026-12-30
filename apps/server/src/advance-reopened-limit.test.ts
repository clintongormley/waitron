import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPendingDiscounts } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimalToCents } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { billRevisionOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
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
const { settled, onAdvance, ok, billOf } = dayCloseReopenedSteps(() => advanceVenue);

const noon = (day: number) => vi.setSystemTime(new Date(`2027-01-${day}T12:00:00.000Z`));
beforeEach(() => noon(12));
afterEach(async () => {
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useRealTimers();
});

const post = async (path: string, body: object) =>
  ok(
    await send(venue().app, venue().cookie, "POST", path, { submissionId: randomUUID(), ...body }),
  );
const reopen = async (bill: string) =>
  ok(await reopenInPlace(venue(), bill, { approver: settled.ADMIN_PIN() }));

async function refund(bill: string, sale: string | null, amount: string) {
  const { payments } = await onAdvance.balance(bill);
  const payment = payments.find(({ saleId }) => (saleId ?? null) === sale);
  ok(await settled.refund(bill, payment!.id, amount, { overpaid: true }));
}

/** A 25.00 bill, 20.00 of it a booking's payment and 5.00 cash, reopened and cut to 12.00. */
async function cutBelowBooking() {
  const { billId, advanceSaleId } = await bookedParty(
    { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Small plate") },
    "Set dinner",
    { quantity: "5", amount: "20.00" },
  );
  await post(`/api/working-orders/${billId}/booking-payments`, { advanceSaleId });
  await settled.pay(billId, "cash", "5.00");
  await reopen(billId);
  ok(await settled.billDiscount(billId, "13.00"));
  return { billId, advanceSaleId };
}

const keepAsTip = (billId: string) =>
  post(`/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "13.00" });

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

/** Closes the bill by Print, or by the day close early on `day`. */
async function close(bill: string, by: "print" | "day", day: number) {
  if (by === "print") await settled.closeReopenedByPrint(bill);
  else {
    vi.setSystemTime(new Date(`2027-01-${day}T05:00:00.000Z`));
    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
  }
  expect(billOf(bill).status).toBe("settled");
  noon(day);
}

/** Core's `record-correction.reopening.test.ts` guards against a cap on what the bill may take off
 * for a booking's payment, and guards the list of the bill's own advances. These cases pass without
 * either guard. */
describe("a booking's payment on a reopened bill cut below it", () => {
  it("counts for all its receipt stands at while its tip's correction waits, 12.00 of it the bill's", async () => {
    const { billId, advanceSaleId } = await cutBelowBooking();
    await keepAsTip(billId);

    const { credits } = await inTx(venue(), (tx) => readBillAdvances(tx, [billId]));

    expect(credits.get(billId)!.map(({ gross }) => gross)).toEqual(["20.00"]);
    const { payments } = await onAdvance.balance(billId);
    expect(payments.find(({ saleId }) => saleId === advanceSaleId)).toMatchObject({
      applied: "12.00",
      tip: "8.00",
    });
    expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 2500 });
  });

  it.each([
    ["tip", "print"],
    ["tip", "day"],
    ["refund", "print"],
    ["refund", "day"],
  ] as const)(
    "files 12.00, then 25.00 once the discount goes: %s, closed by %s",
    async (money, by) => {
      const { billId, advanceSaleId } = await cutBelowBooking();
      if (money === "tip") await keepAsTip(billId);
      else {
        await refund(billId, null, "5.00");
        await refund(billId, advanceSaleId, "8.00");
      }
      await close(billId, by, 13);
      expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 1200 });

      await reopen(billId);
      await undiscount(billId);
      // Paying the 13.00 it owes again closes the bill.
      if (by === "print") await settled.pay(billId, "cash", "13.00");
      else await close(billId, by, 14);
      expect(billOf(billId).status).toBe("settled");
      expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 2500 });
    },
  );
});

describe("what is left to refund of a booking's payment on a reopened bill", () => {
  it.each([
    ["15.00", "0.00"],
    ["5.00", "10.00"],
  ])("leaves out %s already given back, before and after the close", async (back, left) => {
    const { billId, advanceSaleId } = await bookedParty(
      { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Small plate") },
      "Set dinner",
      { quantity: "12", amount: "15.00" },
    );
    await post(`/api/working-orders/${billId}/booking-payments`, { advanceSaleId });
    await settled.pay(billId, "card", "45.00");
    await reopen(billId);
    ok(await settled.billDiscount(billId, "50.00"));
    const refundable = async () => {
      const { payments } = await onAdvance.balance(billId);
      return payments.map(({ saleId, refundable: { applied }, refundableWithoutOwing }) => [
        saleId === advanceSaleId ? "booking" : "card",
        applied,
        refundableWithoutOwing,
      ]);
    };
    expect(await refundable()).toEqual([
      ["booking", "15.00", "15.00"],
      ["card", "45.00", "45.00"],
    ]);

    await refund(billId, advanceSaleId, back);
    expect(await refundable()).toEqual([
      ["booking", left, left],
      ["card", "45.00", back === "15.00" ? "35.00" : "45.00"],
    ]);

    await refund(billId, null, back === "15.00" ? "35.00" : "45.00");
    await close(billId, "print", 13);
    expect((await refundable())[0]!.slice(0, 2)).toEqual(["booking", left]);
    expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 1000 });
  });
});

describe("a booking's 20.00 on a reopened 12.00 bill, 8.00 of it kept as a tip", () => {
  type Ask = [applied: string, tip: string, how?: { keptTip?: true; overpaid?: true }];
  const REFUSED = "advance.taken_off_final_invoice";
  const NOT_OVER = "bill.overpaid_changed";
  const KEPT: Ask = ["0.00", "8.00", { keptTip: true }];
  const cases: [string, { cutAgain?: true; asks: [Ask, string][]; back: number; filed: number }][] =
    [
      [
        "20.00, then the tip",
        {
          asks: [
            [["20.00", "0.00"], REFUSED],
            [["20.00", "0.00", { overpaid: true }], NOT_OVER],
            [KEPT, "ok"],
          ],
          back: 800,
          filed: 1200,
        },
      ],
      [
        "the tip, then 20.00",
        {
          asks: [
            [KEPT, "ok"],
            [["20.00", "0.00"], REFUSED],
            [["20.00", "0.00", { overpaid: true }], NOT_OVER],
          ],
          back: 800,
          filed: 1200,
        },
      ],
      ["28.00 at once", { asks: [[["20.00", "8.00"], REFUSED]], back: 0, filed: 1200 }],
      [
        "20.00, 8.00 twice and the tip, once the bill falls to 4.00",
        {
          cutAgain: true,
          asks: [
            [["20.00", "0.00", { overpaid: true }], NOT_OVER],
            [["8.00", "0.00", { overpaid: true }], "ok"],
            [["8.00", "0.00", { overpaid: true }], NOT_OVER],
            [KEPT, "ok"],
          ],
          back: 1600,
          filed: 400,
        },
      ],
    ];

  describe.each(["cash", "outside"] as const)("given back by %s", (way) => {
    it.each(cases)(
      "never offers or gives back more than was paid: %s",
      async (_, { cutAgain, asks, back, filed }) => {
        const { billId, advanceSaleId } = await bookedParty(
          { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Small plate") },
          "Set dinner",
          { quantity: "4", amount: "20.00" },
        );
        await post(`/api/working-orders/${billId}/booking-payments`, { advanceSaleId });
        ok(await pressClose(venue(), venue().cookie, billId));
        await reopen(billId);
        ok(await settled.billDiscount(billId, "8.00"));
        await post(`/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "8.00" });
        if (cutAgain) ok(await settled.billDiscount(billId, "8.00"));
        const booking = async () => (await onAdvance.balance(billId)).payments[0]!;
        const givenBack = (id: string) =>
          venue().db.get<{ cents: number }>(
            sql`select coalesce(sum(applied_amount + tip_amount), 0) as cents from refunds
              where state = 'completed' and (sale_id = ${advanceSaleId} or bill_payment_id = ${id})`,
          )!.cents;
        const { id, refundable } = await booking();
        expect(refundable).toEqual({ applied: "12.00", tip: "8.00" });

        for (const [[applied, tip, how], answer] of asks) {
          const { status, json } = await settled.refund(billId, id, applied, {
            tip,
            ...how,
            ...(way === "outside" && { outside: true, outsideNote: "By bank" }),
          });
          expect(status === 200 ? "ok" : json.code).toBe(answer);
          const left = (await booking()).refundable;
          expect(decimalToCents(left.applied) + decimalToCents(left.tip)).toBe(
            2000 - givenBack(id),
          );
        }
        expect(givenBack(id)).toBe(back);

        await settled.closeReopenedByPrint(billId);
        expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": filed });
      },
    );
  });
});
