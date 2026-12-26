import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readVenueClock, unpaidDepartures } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { overpaidReport, outstandingBills } from "./overpaid-bills.js";
import { readReceiptPayments } from "./receipt-payments.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { numberBill } from "./testing/bill-identities.js";
import { inTx, seatedWith, takeContribution } from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { printBill } from "./testing/split-after-print-fixture.js";
import { readTillPartyBills } from "./till-party-bills.js";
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
const { settled, ok, advances, onAdvance } = dayCloseReopenedSteps(() => advanceVenue);

const at = (instant: string) => vi.setSystemTime(new Date(instant));
beforeEach(() => at("2027-01-12T12:00:00.000Z"));
afterEach(async () => {
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useRealTimers();
});

async function closeDay(day = "2027-01-13") {
  at(`${day}T05:00:00.000Z`);
  expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
  at(`${day}T11:00:00.000Z`);
}

type Bill = { tabId: string; partyId: string; payments: string[] };

/** A 10.00 bill with no receipt that holds these payments: one of its two dishes was cancelled. */
async function overpaid(
  amounts = ["8.00", "6.00", "5.00"],
  method: "cash" | "card" = "card",
): Promise<Bill> {
  const party = await seatedWith(venue(), "Croquettes", "Croquettes");
  const payments: string[] = [];
  for (const [minute, amount] of amounts.entries()) {
    at(`2027-01-12T12:0${minute + 1}:00.000Z`);
    payments.push(await takeContribution(venue(), party.tabId, amount, { method }));
  }
  const { db, app, cookie } = venue();
  ok(
    await cancelItemHttp(db, app, cookie, party.tabId, 1, undefined, {
      reasonId: await inTx(venue(), (tx) => cancelReasonId(tx)),
      approver: settled.ADMIN_PIN(),
    }),
  );
  return { ...party, payments };
}

/** What each screen, list and paper says of the bill now. */
const shown = ({ tabId, partyId }: Pick<Bill, "tabId" | "partyId">, day = "2027-01-12") =>
  inTx(venue(), async (tx) => {
    const now = new Date();
    const clock = await readVenueClock(tx);
    const bill = await readBillBalance(tx, tabId, { now });
    const row = (await readTillPartyBills(tx, venue(), venue().cfg, () => {}, partyId)).find(
      ({ workingOrderId }) => workingOrderId === tabId,
    )!;
    const [{ orderNumber }] = tx.all<{ orderNumber: number }>(
      sql`select order_number as orderNumber from working_orders where id = ${tabId}`,
    ) as [{ orderNumber: number }];
    const listed = (await outstandingBills(tx, clock, now)).filter(({ bill: id }) => id === tabId);
    const report = (await overpaidReport(tx, clock, day)).rows;
    const receipt =
      bill.saleId === undefined || bill.saleId === null
        ? undefined
        : await readReceiptPayments(tx, brandSaleId(bill.saleId), tabId, true);
    return {
      received: bill.received,
      toPay: bill.outstanding,
      over: bill.overpaid,
      table: [row.outstanding, row.wholeOverpaid ?? row.overpaid ?? "0.00"],
      listed: listed.map(({ cents }) => cents),
      report: report.flatMap((each) => (each.orderNumber === orderNumber ? [each.amount] : [])),
      receipt: receipt && {
        payments: receipt.payments?.map(({ amount }) => amount) ?? [],
        owed: receipt.owed ?? null,
      },
    };
  });

/** Each correction of the bill's receipt with what it filed, by rate. */
async function filed(tabId: string) {
  const own = await advances.restId(tabId);
  return Promise.all(
    venue()
      .db.all<{ id: string; total: number }>(
        sql`select id, total from sales where id = ${own} or corrects_sale_id = ${own} order by rowid`,
      )
      .map(({ id, total }) => ({ total, rates: advances.recordBreakdown(id) })),
  );
}

describe("a refund on a bill whose extra the day close set aside", () => {
  it("counts the money set aside towards the bill: 5.00 back of 9.00 over leaves 4.00 over and nothing to pay", async () => {
    const bill = await overpaid();
    await closeDay();
    expect(await shown(bill)).toMatchObject({ received: "10.00", toPay: "0.00", over: "9.00" });
    ok(await settled.refund(bill.tabId, bill.payments[2]!, "5.00"));
    expect(await shown(bill)).toEqual({
      received: "10.00",
      toPay: "0.00",
      over: "4.00",
      table: ["0.00", "4.00"],
      listed: [400],
      report: ["4.00"],
      receipt: { payments: ["5.00", "5.00"], owed: null },
    });
    ok(await settled.refund(bill.tabId, bill.payments[0]!, "3.00", { overpaid: true }));
    ok(await settled.refund(bill.tabId, bill.payments[1]!, "1.00", { overpaid: true }));
    expect(await shown(bill)).toEqual({
      received: "10.00",
      toPay: "0.00",
      over: "0.00",
      table: ["0.00", "0.00"],
      listed: [],
      report: [],
      receipt: { payments: ["5.00", "5.00"], owed: null },
    });
    expect((await filed(bill.tabId)).map(({ total }) => total)).toEqual([1000]);
  });

  it("asks only for what is missing once a refund is larger than the extra, and takes it", async () => {
    const bill = await overpaid(["15.00"], "cash");
    await closeDay();
    ok(await settled.refund(bill.tabId, bill.payments[0]!, "10.00"));
    expect(await shown(bill)).toMatchObject({ toPay: "5.00", over: "0.00", listed: [] });
    ok(await advances.cash(bill.tabId, "5.00"));
    expect(await shown(bill)).toMatchObject({ received: "10.00", toPay: "0.00", over: "0.00" });
    expect((await filed(bill.tabId)).map(({ total }) => total)).toEqual([1000]);
  });

  it("is not left unpaid at the next day close, which frees its table", async () => {
    const bill = await overpaid();
    at("2027-01-13T04:30:00.000Z");
    await inTx(venue(), async (tx) => {
      const { id } = await seedWorkingOrder(tx, { source: "dashboard", partyId: bill.partyId });
      await numberBill(tx, id, bill.partyId);
      tx.run(sql`update working_orders set trusted_opened_at = ${new Date().toISOString()}
        where id = ${id}`);
    });
    await closeDay();
    ok(await settled.refund(bill.tabId, bill.payments[2]!, "5.00"));
    await closeDay("2027-01-14");
    expect(venue().db.all(sql`select state from parties where id = ${bill.partyId}`)).toEqual([
      { state: "closed" },
    ]);
    expect(
      await venue()
        .db.select()
        .from(unpaidDepartures)
        .where(eq(unpaidDepartures.workingOrderId, bill.tabId)),
    ).toEqual([]);
    expect(await shown(bill)).toMatchObject({ toPay: "0.00", over: "4.00", listed: [400] });
  });

  // The amounts these file are what they filed before the money set aside counted towards the bill.
  it.each([
    [["8.00", "6.00", "5.00"], "2.00", 200, "4.00"],
    [["15.00"], "3.00", 300, "0.00"],
  ])(
    "files the same correction for money given back after the refund (%j, %s)",
    async (amounts, goodwill, cents, over) => {
      const bill = await overpaid(amounts, "cash");
      await closeDay();
      ok(await settled.refund(bill.tabId, bill.payments.at(-1)!, "5.00"));
      expect((await filed(bill.tabId)).map(({ total }) => total)).toEqual([1000]);
      await advances.giveBack(await advances.restId(bill.tabId), goodwill);
      expect(await filed(bill.tabId)).toMatchObject([{ total: 1000 }, { total: -cents }]);
      expect(await shown(bill)).toMatchObject({ toPay: "0.00", over });
    },
  );

  it("files the same correction when it is reopened and made cheaper after the refund", async () => {
    const bill = await overpaid();
    await closeDay();
    ok(await settled.refund(bill.tabId, bill.payments[2]!, "5.00"));
    await onAdvance.reopen(bill.tabId);
    ok(await settled.billDiscount(bill.tabId, "4.00"));
    await onAdvance.close(bill.tabId);
    expect(await filed(bill.tabId)).toMatchObject([{ total: 1000 }, { total: -400 }]);
    expect(await shown(bill)).toMatchObject({ toPay: "0.00", over: "8.00" });
  });
});

describe("a cancelled bill whose money the day close set aside", () => {
  it.each([false, true])(
    "has nothing to pay once the money is refunded (receipt printed: %s)",
    async (printed) => {
      const party = await seatedWith(venue(), "Octopus");
      if (printed) ok(await printBill(venue(), party, party.tabId, true));
      const payment = await takeContribution(venue(), party.tabId, "5.00");
      ok(await cancelBillOnTill(venue(), party.tabId, { override: settled.ADMIN_PIN() }));
      await closeDay();
      expect(await shown(party)).toMatchObject({ toPay: "0.00", over: "5.00", listed: [500] });
      ok(await settled.refund(party.tabId, payment, "5.00", { overpaid: true }));
      expect(await shown(party)).toMatchObject({
        received: "0.00",
        toPay: "0.00",
        over: "0.00",
        table: ["0.00", "0.00"],
        listed: [],
      });
    },
  );
});
