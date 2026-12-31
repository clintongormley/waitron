import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { billKeptTips, dayReports, readVenueClock } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimalToCents, nodeId as brandNodeId, saleId as brandSaleId } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readDailySalesFigures } from "./daily-sales-figures.js";
import { outstandingBills } from "./overpaid-bills.js";
import { readReceiptPayments } from "./receipt-payments.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { numberBill } from "./testing/bill-identities.js";
import { inTx, seatedWith, strandedPending, takeContribution } from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { createTable } from "./testing/live-table.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { printBill, serve, split } from "./testing/split-after-print-fixture.js";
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
const { settled, ok, advances, onAdvance, dailyReportEmails } = dayCloseReopenedSteps(
  () => advanceVenue,
);
const at = (instant: string) => vi.setSystemTime(new Date(instant));
beforeEach(() => at("2027-01-12T12:00:00.000Z"));
afterEach(async () => {
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  await venue().db.delete(dayReports);
  vi.useRealTimers();
});

async function closeDay(day = "2027-01-13") {
  at(`${day}T05:00:00.000Z`);
  expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
  at(`${day}T11:00:00.000Z`);
}

/** A 10.00 bill with no receipt that holds these payments: one of its two dishes was cancelled. */
async function overpaid(
  amounts = ["8.00", "6.00", "5.00"],
  method: "cash" | "card" = "card",
  tip = "0.00",
) {
  const party = await seatedWith(venue(), "Croquettes", "Croquettes");
  const payments: string[] = [];
  for (const [minute, amount] of amounts.entries()) {
    at(`2027-01-12T12:0${minute + 1}:00.000Z`);
    payments.push(await takeContribution(venue(), party.tabId, amount, { method, tip }));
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
const shown = ({ tabId, partyId }: { tabId: string; partyId: string }) =>
  inTx(venue(), async (tx) => {
    const now = new Date();
    const clock = await readVenueClock(tx);
    const bill = await readBillBalance(tx, tabId, { now });
    const row = (await readTillPartyBills(tx, venue(), venue().cfg, () => {}, partyId)).find(
      ({ workingOrderId }) => workingOrderId === tabId,
    )!;
    const listed = (await outstandingBills(tx, clock, now)).filter(({ bill: id }) => id === tabId);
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
      receipt: receipt && {
        payments: receipt.payments?.map(({ amount }) => amount) ?? [],
        owed: receipt.owed ?? null,
      },
    };
  });

/** What the bill's receipt and each correction of it filed: rate, base and tax. */
async function filed(tabId: string) {
  const own = await advances.restId(tabId);
  const rows = venue().db.all<{ id: string }>(
    sql`select id from sales where id = ${own} or corrects_sale_id = ${own} order by rowid`,
  );
  return rows.map(({ id }) => advances.recordBreakdown(id));
}
const TEN = [["10.00", "9.09", "0.91"]];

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
      receipt: { payments: ["5.00", "5.00"], owed: null },
    });
    ok(await settled.refund(bill.tabId, bill.payments[0]!, "3.00", { overpaid: true }));
    ok(await settled.refund(bill.tabId, bill.payments[1]!, "1.00", { overpaid: true }));
    expect(await shown(bill)).toMatchObject({ toPay: "0.00", over: "0.00", listed: [] });
    expect(await filed(bill.tabId)).toEqual([TEN]);
  });

  it("asks only for what is missing once a refund is larger than the extra, and takes it", async () => {
    const bill = await overpaid(["15.00"], "cash");
    await closeDay();
    ok(await settled.refund(bill.tabId, bill.payments[0]!, "10.00"));
    expect(await shown(bill)).toMatchObject({ toPay: "5.00", over: "0.00", listed: [] });
    ok(await advances.cash(bill.tabId, "5.00"));
    expect(await shown(bill)).toMatchObject({ received: "10.00", toPay: "0.00", over: "0.00" });
    expect(await filed(bill.tabId)).toEqual([TEN]);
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
    const departures = sql`select id from unpaid_departures where working_order_id = ${bill.tabId}`;
    expect(venue().db.all(departures)).toEqual([]);
    expect(await shown(bill)).toMatchObject({ toPay: "0.00", over: "4.00", listed: [400] });
  });

  // The amounts these file are what they filed before the money set aside counted towards the bill.
  it.each([
    ["2.00 given back", ["8.00", "6.00", "5.00"], "2.00", "4.00", ["10.00", "7.27", "0.73"]],
    ["reopened, 4.00 off", ["8.00", "6.00", "5.00"], null, "8.00", ["10.00", "5.45", "0.55"]],
  ])(
    "files the same correction after the refund: %s",
    async (_name, paid, goodwill, over, rates) => {
      const bill = await overpaid(paid, "cash");
      await closeDay();
      ok(await settled.refund(bill.tabId, bill.payments.at(-1)!, "5.00"));
      if (goodwill !== null) await advances.giveBack(await advances.restId(bill.tabId), goodwill);
      else {
        await onAdvance.reopen(bill.tabId);
        ok(await settled.billDiscount(bill.tabId, "4.00"));
        await onAdvance.close(bill.tabId);
      }
      expect(await filed(bill.tabId)).toEqual([TEN, [rates]]);
      expect(await shown(bill)).toMatchObject({ toPay: "0.00", over });
    },
  );
});

describe("a cancelled bill whose money the day close set aside", () => {
  beforeEach(() => setTipsForTest(venue().db, true));

  /** A 20.00 bill with these paid by card, each with its tip. */
  async function tipped(printed: boolean, ...paid: [amount: string, tip: string][]) {
    const party = await seatedWith(venue(), "Octopus");
    if (printed) ok(await printBill(venue(), party, party.tabId, true));
    const payments: string[] = [];
    for (const [amount, tip] of paid)
      payments.push(await takeContribution(venue(), party.tabId, amount, { method: "card", tip }));
    return { ...party, payments };
  }
  const cancel = async (billId: string) =>
    ok(await cancelBillOnTill(venue(), billId, { override: settled.ADMIN_PIN() }));
  const tipsOf = (billId: string) =>
    inTx(venue(), async (tx) => (await readBillBalance(tx, billId, { now: null })).tips);

  /** The card money and the tips of the day the guests paid, as Sales & takings reads them. */
  const takings = () =>
    inTx(venue(), async (tx) => {
      const day = { businessDay: "2027-01-12", ...(await readVenueClock(tx)) };
      const nodeIds = [brandNodeId(venue().cfg.nodeId)];
      const { cash } = (await readDailySalesFigures(tx, { ...day, nodeIds })).close;
      return [cash.tenderTotal, cash.tipTotal].map(decimalToCents);
    });

  it.each([
    ["0.00", "5.00", 500],
    ["1.00", "6.00", 600],
  ])(
    "gives the card tip back with the rest, and then has nothing to pay (no receipt, tip %s)",
    async (tip, over, cents) => {
      const [money, tips] = await takings();
      const bill = await tipped(false, ["5.00", tip]);
      await cancel(bill.tabId);
      expect(await takings()).toEqual([money! + cents, tips! + cents - 500]);
      await closeDay();
      expect(await shown(bill)).toMatchObject({ toPay: "0.00", over, listed: [cents] });
      expect(await takings()).toEqual([money! + cents, tips]);
      ok(await settled.refund(bill.tabId, bill.payments[0]!, over, { overpaid: true }));
      const nothing = { received: "0.00", toPay: "0.00", over: "0.00", table: ["0.00", "0.00"] };
      expect(await shown(bill)).toMatchObject({ ...nothing, listed: [] });
    },
  );

  it("leaves the tips of a day whose report is written: a refund was under way for an hour", async () => {
    const bill = await tipped(false, ["5.00", "1.00"]);
    await cancel(bill.tabId);
    const wasTaken = await takings();
    venue().db
      .run(sql`insert into refunds (id, submission_id, bill_payment_id, node_id, fingerprint,
        applied_amount, reason, authorized_by, requested_by, source, device_id, method, manual, state, created_at)
      select ${randomUUID()}, ${randomUUID()}, id, ${venue().cfg.nodeId}, 'under way', 500, 'error',
        requested_by, requested_by, source, device_id, method, 1, 'pending', created_at
      from bill_payments where id = ${bill.payments[0]!}`);
    const emails = await dailyReportEmails();
    await closeDay();
    expect(await emails()).toBe(1);
    venue().db.run(
      sql`update refunds set state = 'failed', failed_at = created_at where state = 'pending'`,
    );
    await closeDay();
    expect(await shown(bill)).toMatchObject({ over: "5.00", listed: [500] });
    expect(await takings()).toEqual(wasTaken);
  });

  it("leaves the tip of a day whose report is written on a bill reopened since, and gives back a later one", async () => {
    const printed = await seatedWith(venue(), "Octopus");
    ok(await serve(venue(), printed, printed.tabId));
    ok(await printBill(venue(), printed, printed.tabId, true));
    await takeContribution(venue(), printed.tabId, "5.00", { method: "card", tip: "1.00" });
    await closeDay();
    const written = await takings();
    const { id: tableId } = await inTx(venue(), (tx) =>
      createTable(tx, { label: `S-${randomUUID().slice(0, 8)}`, zoneId: venue().zoneId }),
    );
    const { app, cookie, db } = venue();
    const place = { to: { tableId }, otherPartyId: null, expectedEdits: [] };
    const reopened = await split(venue(), printed.tabId, cookie, app, place);
    ok(reopened);
    const tabId = reopened.json.billId as string;
    const { partyId } = db.get<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${tabId}`,
    )!;
    await addDish(venue(), { partyId, tabId }, venue().offerFor("Croquettes"), "fire");
    await takeContribution(venue(), tabId, "3.00", { method: "card", tip: "0.50" });
    seedUnserved(venue(), tabId, 1);
    ok(
      await cancelItemHttp(db, app, cookie, tabId, 1, undefined, {
        reasonId: await inTx(venue(), (tx) => cancelReasonId(tx)),
        approver: settled.ADMIN_PIN(),
      }),
    );
    await cancel(tabId);
    await closeDay("2027-01-14");
    expect(await shown({ tabId, partyId })).toMatchObject({ over: "8.50", listed: [850] });
    expect(await takings()).toEqual(written);
  });

  it("sets each tip aside with its own payment, and never one declined or already given back", async () => {
    const bill = await tipped(true, ["5.00", "1.00"], ["3.00", "0.50"], ["2.00", "0.00"]);
    const declined = await strandedPending(venue(), bill.tabId, 400, 100);
    venue().db.run(
      sql`update bill_payments set state = 'failed', failed_at = created_at where id = ${declined}`,
    );
    await cancel(bill.tabId);
    ok(await settled.refund(bill.tabId, bill.payments[0]!, "5.00", { tip: "1.00" }));
    await closeDay();
    expect(await shown(bill)).toMatchObject({ over: "5.50", listed: [550] });
    ok(await settled.refund(bill.tabId, bill.payments[1]!, "3.50", { overpaid: true }));
    ok(await settled.refund(bill.tabId, bill.payments[2]!, "2.00", { overpaid: true }));
    expect(await shown(bill)).toMatchObject({ toPay: "0.00", over: "0.00", listed: [] });
  });

  it("sets aside a tip left alone once the rest went back", async () => {
    const bill = await tipped(true, ["5.00", "1.00"]);
    await cancel(bill.tabId);
    ok(await settled.refund(bill.tabId, bill.payments[0]!, "5.00"));
    await closeDay();
    expect(await shown(bill)).toMatchObject({ toPay: "0.00", over: "1.00", listed: [100] });
  });

  it("leaves out a tip staff kept", async () => {
    const bill = await tipped(true, ["6.00", "1.00"]);
    const billPaymentId = bill.payments[0]!;
    const kept = { amount: 100, keptBy: venue().operatorId, keptAt: new Date().toISOString() };
    await inTx(venue(), async (tx) => {
      tx.run(sql`update bill_payments set applied = 500, tip = 200 where id = ${billPaymentId}`);
      await tx.insert(billKeptTips).values({ billPaymentId, ...kept });
    });
    await cancel(bill.tabId);
    await closeDay();
    expect(await shown(bill)).toMatchObject({ over: "6.00", listed: [600] });
    expect(await tipsOf(bill.tabId)).toBe("1.00");
  });

  it("stays a tip on a bill nobody cancelled", async () => {
    const bill = await overpaid(["15.00"], "card", "1.00");
    await closeDay();
    expect(await shown(bill)).toMatchObject({ over: "5.00", listed: [500] });
    expect(await tipsOf(bill.tabId)).toBe("1.00");
  });
});
