import { returnMoney } from "./return-money-alert.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectionSchedule } from "@waitron/db";
import { receiptLabelsFor } from "@waitron/country-packs";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose, computeTopSellers } from "@waitron/reporting";
import { insertAttempting } from "@waitron/payments";
import {
  businessDayAt,
  decimal,
  stringToCents,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { createDepartment } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { lineIdOf, REASONS } from "./testing/adjustment-venue.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { cutDownOn, writtenAsItStood } from "./testing/bill-discounts.js";
import {
  inTx,
  partyRevisionOf,
  seatedHeldWith,
  seatedWith,
  send,
  statusOf,
  strandedPending,
} from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import {
  cancelItemHttp,
  cancelReasonId,
  reasonIdOf,
  seedGivenAwayLine,
} from "./testing/cancel-line.js";
import { newDayCloseJob, type Logged } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import {
  expectClosedByButton,
  pressClose,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { expectNoDishOnTwoLiveReceipts } from "./testing/live-receipts.js";
import {
  dishesOf,
  finishTable,
  payInCash,
  printBill,
  printReopened,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import { serveSent } from "./testing/serve-line.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;
let counterZone: string;
/** Whether the box's time waits to be confirmed. */
let holding = false;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionDayCloseVenue(db);
    counterZone = (
      await inTx(advanceVenue.venue, (tx) =>
        offerProducts(tx, { zone: "counter", orderStart: "counter" }),
      )
    ).zoneId;
  },
});

const venue = () => advanceVenue.venue;
const steps = dayCloseReopenedSteps(() => advanceVenue);
const { settled, advances, onAdvance, receipts, ok, nextDayClose, correctionsOf } = steps;
const { reopeningOf, billOf, everythingFiled, reopen, partyOf, dailyReportEmails } = steps;
const { printedUnpaid, moveToNewBill, moveDish, dishMovedBetweenPaidBills, emptied } = steps;

// The day close passes over a bill a restore marked, so no test's bill reaches the next test's pass.
afterEach(() => void vi.useRealTimers());
afterEach(() => inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore")));

const newJob = (options: {
  at: Date;
  emailing?: boolean;
  stuckBills?: { current: readonly string[] };
}) => newDayCloseJob(venue(), { ...options, holding: () => holding });

/** The day close of the business day after today's, by a job that has not run before. */
const nextDaysJob = async (emailing?: boolean) =>
  newJob({ at: (await nextDayClose()).at, emailing });
/** Its first look comes inside the hour a bill that cannot close holds back the daily report. */
const jobWithinTheHour = async () =>
  newJob({ at: new Date((await nextDayClose()).at.getTime() - 60_000) });

/** Runs the day close, which must fail on nothing, then again by the same job and by a new one,
 * which must write nothing more. What the first pass logged. */
async function dayClose(): Promise<Logged[]> {
  const job = await nextDaysJob();
  expect(await job.pass()).toBeNull();
  const logged = [...job.logged];
  const after = everythingFiled();
  expect(await job.pass()).toBeNull();
  expect(await (await nextDaysJob()).pass()).toBeNull();
  expect(everythingFiled()).toEqual(after);
  return logged;
}

const leftOpen = (billId: string, reason: string): Logged => ({
  event: "close_of_day.left_open",
  fields: { workingOrderId: billId, reason },
});

const reopenedClosed = (billId: string): Logged => ({
  event: "close_of_day.reopened_closed",
  fields: { workingOrderId: billId },
});

const tableFreed = (billId: string): Logged => ({
  event: "close_of_day.table_freed",
  fields: { partyId: partyOf(billId) },
});

const isReopened = (billId: string) => reopeningOf(billId).how === null;

const partyRow = (billId: string) =>
  venue().db.get<{ state: string; closedAt: string | null }>(
    sql`select state, closed_at as closedAt, closed_by as closedBy, table_names as tableNames,
        table_joins as tableJoins
      from parties where id = ${partyOf(billId)}`,
  )!;

const collectedAt = (billId: string) =>
  venue().db.get<{ at: string | null }>(
    sql`select collected_at as at from working_orders where id = ${billId}`,
  )!.at;

const ownReceipts = (billId: string) =>
  venue().db.all<{ total: number; source: string }>(
    sql`select total, source from sales where working_order_id = ${billId}`,
  );

/** A paid €30.00 bill, reopened with €9.50 off. */
async function paidThenChanged() {
  const bill = await settled.settledCardBill();
  await settled.reopenedWithDiscount(bill.tabId);
  return bill;
}

/** Adds a €5.00 Small plate to the reopened bill, on hold: the kitchen is not asked to make it. */
async function holdDish(billId: string) {
  ok(
    await send(venue().app, venue().cookie, "POST", `/api/parties/${partyOf(billId)}/groups`, {
      billId,
      expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(venue(), billId),
      groups: [
        {
          lines: [{ menuItemId: advanceVenue.offerFor("Small plate"), quantity: "1" }],
          release: "hold",
        },
      ],
    }),
  );
}

/** Puts another table's held Small plate on the bill, in the database: the till refuses to add one to
 * a finished table. */
async function heldDishOnto(billId: string) {
  const { tabId } = await seatedWith(venue(), "Small beer");
  await holdDish(tabId);
  venue().db.run(sql`update working_order_lines set working_order_id = ${billId}, line_no = 101
    where id = ${await lineIdOf(venue(), tabId, 2)}`);
}

/** An unsent Small plate on the bill, written to the database: the till refuses to save one on a
 * finished table. */
function unsentBasket(billId: string) {
  const { db, operatorId } = venue();
  const draftId = randomUUID();
  db.run(sql`insert into order_drafts (id, party_id, bill_id, owner_id, created_at, updated_at)
    values (${draftId}, ${partyOf(billId)}, ${billId}, ${operatorId}, ${new Date().toISOString()},
      ${new Date().toISOString()})`);
  db.run(sql`insert into order_draft_lines (id, draft_id, added_at, position, menu_item_id, options,
      extras, quantity)
    values (${randomUUID()}, ${draftId}, ${new Date().toISOString()}, 1,
      ${advanceVenue.offerFor("Small plate")}, '[]', '[]', 1000)`);
}

/** A €5.00 cash tip on the bill, its meal's money given back. */
async function storeTip(billId: string) {
  const id = await storeCash(venue(), billId, "5.00");
  venue().db.run(sql`update bill_payments set applied = 0, tip = 500 where id = ${id}`);
}

/** Reopens the bill at the time the day close runs, so after the business day began. */
async function reopenNextDay(billId: string) {
  const { clock, appAt } = venue();
  const { at } = await nextDayClose();
  const app = appAt({ ...clock, now: () => ({ ...clock.now(), instant: at }) });
  ok(await reopenInPlace(venue(), billId, { app, approver: settled.ADMIN_PIN() }));
}

async function cancelDish(billId: string, lineNo: number) {
  ok(
    await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, lineNo, undefined, {
      reasonId: await inTx(venue(), cancelReasonId),
      approver: settled.ADMIN_PIN(),
    }),
  );
}

/** A booking's bill, paid with the booking's payment, an advance and cash, then reopened with €150.00
 * off: it comes to €1,050.00, below the €1,100.00 of the first two. */
async function reopenedBelowBookingPayment(): Promise<string> {
  const { billId, advanceSaleId } = await bookedParty(
    { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Tasting menu") },
    "Set dinner",
    { quantity: "10" },
  );
  ok(
    await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId },
    ),
  );
  await advances.advance(billId, "100.00");
  await settled.pay(billId, "cash", "100.00");
  await reopen(billId);
  ok(await settled.billDiscount(billId, "150.00"));
  return billId;
}

/** A card refund of €9.50 of `paymentId` whose answer has not come back. */
function pendingRefund(paymentId: string) {
  const { db, deviceId, cfg, operatorId, adminId } = venue();
  db.run(sql`insert into refunds (id, bill_payment_id, submission_id, fingerprint, applied_amount,
      tip_amount, method, reason, state, source, device_id, node_id, created_at, requested_by,
      authorized_by, provider, provider_payment_ref)
    values (${randomUUID()}, ${paymentId}, ${randomUUID()}, 'pending', 950, 0, 'card', 'x',
      'pending', 'device', ${deviceId}, ${cfg.nodeId}, ${new Date().toISOString()}, ${operatorId},
      ${adminId}, 'fake', ${randomUUID()})`);
}

describe("the day close on a bill left reopened", () => {
  it("files the change of a paid bill once, and says so in the log", async () => {
    const { tabId } = await paidThenChanged();

    const logged = await dayClose();

    expect(logged).toContainEqual(reopenedClosed(tabId));
    expect(await correctionsOf(tabId)).toMatchObject([
      { total: -950, leaves: 2050, source: "business_day_close" },
    ]);
    expect(reopeningOf(tabId)).toMatchObject({ how: "day_close", closedBy: null });
    expect(billOf(tabId).status).toBe("settled");
  });

  it("corrects a printed, unpaid bill, which still owes the rest", async () => {
    const { tabId } = await printedUnpaid();
    await settled.reopenedWithDiscount(tabId);

    await dayClose();

    expect(await correctionsOf(tabId)).toMatchObject([{ total: -950, leaves: 2050 }]);
    expect(billOf(tabId)).toEqual({ status: "placed", settledAt: null });
  });

  it("settles a printed bill holding more than it now comes to, the extra set aside", async () => {
    const { tabId } = await printedUnpaid();
    await payInCash(venue(), tabId, "25.00");
    await settled.reopenedWithDiscount(tabId);

    await dayClose();

    expect(await correctionsOf(tabId)).toMatchObject([{ total: -950, leaves: 2050 }]);
    expect(billOf(tabId).status).toBe("settled");
    expect((await onAdvance.balance(tabId)).overpaid).toBe("4.50");
  });

  it("drops dishes that were never sent", async () => {
    const { partyId, tabId } = await settled.settledCardBill();
    await reopen(tabId);
    const { id } = await receipts.draft(partyId, tabId, advanceVenue.offerFor("Small plate"));

    await dayClose();

    expect(venue().db.get(sql`select state from order_drafts where id = ${id}`)).toEqual({
      state: "discarded",
    });
    expect(reopeningOf(tabId)).toMatchObject({ how: "day_close", filed: null });
  });

  it("closes with a discount that no longer holds as it stands", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    const complaint = await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house));
    await cutDownOn(venue(), { reasonId: { complaint }, staffId: venue().operatorId }, tabId);

    await dayClose();

    expect(reopeningOf(tabId).how).toBe("day_close");
    // €50.00 off a €20.00 dish takes the whole dish and no more.
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -2000, leaves: 1000 }]);
    expect(await writtenAsItStood(venue(), tabId)).toEqual([
      { data: expect.objectContaining({ takes: "20.00", requestedBy: venue().operatorId }) },
    ]);
  });

  it("leaves a finished table as it was", async () => {
    const bill = await settled.settledCardBill();
    ok(await serve(venue(), bill, bill.tabId));
    await finishTable(venue(), bill);
    await settled.reopenedWithDiscount(bill.tabId);
    const before = partyRow(bill.tabId);
    expect(before.state).toBe("closed");

    await dayClose();

    expect(reopeningOf(bill.tabId).how).toBe("day_close");
    expect(partyRow(bill.tabId)).toEqual(before);
  });

  it("closes a Counter order without handing it over again", async () => {
    const orderId = await sentCounterOrder(venue(), counterZone, ["Octopus", "Croquettes"]);
    await payInCash(venue(), orderId, "30.00");
    await settled.reopenedWithDiscount(orderId);
    const before = collectedAt(orderId);

    await dayClose();

    expect(await correctionsOf(orderId)).toMatchObject([{ total: -950, leaves: 2050 }]);
    expect(billOf(orderId).status).toBe("settled");
    expect(collectedAt(orderId)).toBe(before);
  });

  it("corrects the last correction when the bill is reopened again", async () => {
    const { partyId, tabId } = await paidThenChanged();
    // A bill opened the next day keeps the table taken, so a dish can still be sent there.
    const later = (await nextDayClose()).at.toISOString();
    await inTx(venue(), (tx) =>
      seedWorkingOrder(tx, {
        partyId,
        billNumber: 2,
        nodeId: venue().cfg.nodeId,
        trustedOpenedAt: later,
      }),
    );
    await dayClose();
    await reopen(tabId);
    await receipts.sendDish(partyId, tabId);

    await dayClose();

    const [first, second, ...more] = receipts.correctivesOf(await receipts.ownSale(tabId));
    expect(more).toEqual([]);
    expect(first).toMatchObject({ restated: 2050 });
    expect(second).toMatchObject({ restated: 2550, restatesSaleId: first!.id });
    expect((await correctionsOf(tabId)).map(({ total }) => total)).toEqual([-950, 500]);
  });

  it("files one correction when two passes run at once", async () => {
    const { tabId } = await paidThenChanged();
    const [one, other] = [await nextDaysJob(), await nextDaysJob()];

    expect(await Promise.all([one.pass(), other.pass()])).toEqual([null, null]);

    expect(await correctionsOf(tabId)).toHaveLength(1);
    expect(
      [...one.logged, ...other.logged].filter(({ event }) => event.startsWith("close_of_day.")),
    ).toEqual([reopenedClosed(tabId), tableFreed(tabId)]);
  });

  it("closes the others when one fails, and that one at the next look", async () => {
    const failing = await paidThenChanged();
    const next = await paidThenChanged();
    const ordinary = await seatedWith(venue(), "Octopus");
    serveSent(venue(), ordinary.tabId);
    const { db } = venue();
    db.run(
      sql.raw(`create trigger day_close_test before update on bill_reopenings
        when old.working_order_id = '${failing.tabId}' begin select raise(abort, 'refused'); end`),
    );
    const job = await nextDaysJob();
    try {
      await expect(job.pass()).rejects.toThrow();
    } finally {
      db.run(sql`drop trigger day_close_test`);
    }
    expect(isReopened(failing.tabId)).toBe(true);
    expect(await correctionsOf(failing.tabId)).toEqual([]);
    expect(reopeningOf(next.tabId).how).toBe("day_close");
    expect(ownReceipts(ordinary.tabId)).toHaveLength(1);
    expect(job.logged).toContainEqual({
      event: "close_of_day.issue_failed",
      fields: expect.objectContaining({ workingOrderId: failing.tabId }),
    });

    expect(await job.pass()).toBeNull();

    expect(await correctionsOf(failing.tabId)).toMatchObject([{ total: -950 }]);
  });
});

describe("a reopened bill the day close leaves reopened", () => {
  it("is one reopened today", async () => {
    const { tabId } = await paidThenChanged();

    expect(await newJob({ at: new Date() }).pass()).toBeNull();

    expect(isReopened(tabId)).toBe(true);
    expect(await correctionsOf(tabId)).toEqual([]);
  });

  it("is one a restore marked, until staff answer it", async () => {
    const { tabId } = await paidThenChanged();
    await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));

    expect(await dayClose()).toEqual([]);
    expect(isReopened(tabId)).toBe(true);

    venue().db.run(sql`update working_orders set before_restore = 0 where id = ${tabId}`);
    await dayClose();
    expect(reopeningOf(tabId).how).toBe("day_close");
  });

  it("is every one until the box's time is confirmed", async () => {
    const { tabId } = await paidThenChanged();
    const job = await nextDaysJob();
    holding = true;
    try {
      expect(await job.pass()).toBeNull();
      expect(isReopened(tabId)).toBe(true);
    } finally {
      holding = false;
    }

    expect(await job.pass()).toBeNull();

    expect(await correctionsOf(tabId)).toHaveLength(1);
  });

  it.each([
    [
      "a card payment",
      async () => {
        const { tabId } = await printedUnpaid();
        await settled.reopenedWithDiscount(tabId);
        await strandedPending(venue(), tabId, 2050);
        return tabId;
      },
      (billId: string) =>
        sql`update bill_payments set state = 'failed', failed_at = created_at where working_order_id = ${billId}
          and state = 'pending'`,
    ],
    [
      "a card refund",
      async () => {
        const { tabId, cardId } = await paidThenChanged();
        pendingRefund(cardId);
        return tabId;
      },
      (billId: string) =>
        sql`update refunds set state = 'failed', failed_at = created_at where bill_payment_id in
          (select id from bill_payments where working_order_id = ${billId})`,
    ],
  ])(
    "is one with %s under way, which holds the daily report and closes at the look after it ends",
    async (_, setUp, end) => {
      const queued = await dailyReportEmails();
      const billId = await setUp();
      const job = await jobWithinTheHour();

      expect(await job.pass()).toBeNull();
      expect(job.logged).toEqual([]);
      expect(isReopened(billId)).toBe(true);
      expect(await queued()).toBe(0);

      venue().db.run(end(billId));
      expect(await job.pass()).toBeNull();

      expect(await correctionsOf(billId)).toMatchObject([{ total: -950 }]);
      expect(await queued()).toBe(1);
    },
  );

  it("is refused Print below a booking's payment as an overpaid bill", async () => {
    const billId = await reopenedBelowBookingPayment();

    const refused = await printReopened(venue(), billId);

    expect([refused.status, refused.json]).toMatchObject([
      409,
      { code: "bill.overpaid", params: { workingOrderId: billId } },
    ]);
    expect(isReopened(billId)).toBe(true);
  });

  it("is logged once in each business day, however often the day close looks", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    await moveToNewBill(tabId);
    venue().db.run(sql`update working_orders set before_restore = 1 where id = ${tabId}`);
    // A card under way makes the day close look again each minute.
    const other = await printedUnpaid();
    await reopen(other.tabId);
    await strandedPending(venue(), other.tabId, 100);
    const { at } = await nextDayClose();
    const job = newJob({ at });

    for (let look = 0; look < 3; look++) expect(await job.pass()).toBeNull();
    expect(job.logged).toEqual([leftOpen(tabId, "copied_bill_unanswered")]);

    const nextDay = new Date(at.getTime() + 86_400_000);
    for (let look = 0; look < 2; look++) expect(await job.pass(nextDay)).toBeNull();
    expect(job.logged).toEqual([
      leftOpen(tabId, "copied_bill_unanswered"),
      leftOpen(tabId, "copied_bill_unanswered"),
    ]);
  });

  it("is closed at the first look, its dish on hold taken off, below its advance", async () => {
    const billId = await advances.seated("Salad bowl", "Small plate");
    await advances.advance(billId, "20.00");
    await settled.pay(billId, "cash", "5.00");
    await reopen(billId);
    await onAdvance.discount(billId, "Salad bowl", "9.00");
    await holdDish(billId);

    expect(await dayClose()).toEqual([reopenedClosed(billId), tableFreed(billId)]);

    expect(await correctionsOf(billId)).toMatchObject([{ total: -500 }]);
  });

  it.each<[string, () => Promise<{ partyId: string; tabId: string }>, { total: number }[]]>([
    [
      "added after it was paid",
      async () => {
        const { partyId, tabId } = await settled.settledCardBill();
        await reopen(tabId);
        await holdDish(tabId);
        return { partyId, tabId };
      },
      [],
    ],
    [
      "already on its printed receipt",
      async () => {
        const party = await seatedHeldWith(venue(), "Octopus", "Croquettes");
        ok(await printBill(venue(), party, party.tabId, true));
        await settled.reopenedWithDiscount(party.tabId);
        return party;
      },
      [{ total: -3000 }],
    ],
  ])(
    "closes one holding a dish the kitchen was never asked to make, %s, its basket dropped",
    async (_, setUp, corrections) => {
      const { partyId, tabId } = await setUp();
      await receipts.draft(partyId, tabId, advanceVenue.offerFor("Small plate"));

      expect(await dayClose()).toEqual([reopenedClosed(tabId), tableFreed(tabId)]);

      expect(await correctionsOf(tabId)).toMatchObject(corrections);
      expect(venue().db.all(sql`select state from order_drafts where bill_id = ${tabId}`)).toEqual([
        { state: "discarded" },
      ]);
    },
  );
});

describe("the day close on a reopened bill below its advances", () => {
  /** A €25.00 bill (Salad bowl, Small plate) with `paid` advances and the rest in cash, reopened. */
  async function reopenedWithAdvances(...paid: string[]): Promise<string> {
    const billId = await advances.seated("Salad bowl", "Small plate");
    for (const amount of paid) await advances.advance(billId, amount);
    const rest = 25 - paid.reduce((sum, amount) => sum + Number(amount), 0);
    if (rest > 0) await settled.pay(billId, "cash", rest.toFixed(2));
    await reopen(billId);
    return billId;
  }

  /** What the bill's receipt and corrections take off for each advance, in cents, once each. */
  const deducted = (billId: string) =>
    venue()
      .db.all<{ gross: number }>(
        sql`select -sum(sl.line_gross) as gross from sale_lines sl join sales s on s.id = sl.sale_id
          where sl.advance_role = 'deduction' and (s.working_order_id = ${billId}
            or s.corrects_sale_id in (select id from sales where working_order_id = ${billId}))
          group by sl.deducts_sale_id order by min(sl.rowid)`,
      )
      .map(({ gross }) => gross);

  /** What the bill's receipt and corrections add up to, in cents, all its dishes being at 10%. */
  function filedAtTheRate(billId: string) {
    const rows = venue().db.all<{ total: number; vat: string }>(
      sql`select total, vat_breakdown as vat from sales where working_order_id = ${billId}
        or corrects_sale_id in (select id from sales where working_order_id = ${billId})`,
    );
    const groups = rows.flatMap(({ vat }) => JSON.parse(vat) as { base: string; tax: string }[]);
    const sum = (amounts: number[]) => amounts.reduce((all, amount) => all + amount, 0);
    return {
      total: sum(rows.map(({ total }) => total)),
      base: sum(groups.map(({ base }) => stringToCents(base))),
      tax: sum(groups.map(({ tax }) => stringToCents(tax))),
    };
  }

  /** `cent`: what rounding the dishes one by one leaves between base and VAT beside the advances'
   * exact splits, as on a bill a person closes beside a corrected advance. */
  it.each<[string, () => Promise<string>, number, number[], cent?: number]>([
    [
      "below its advance",
      async () => {
        const billId = await reopenedWithAdvances("20.00");
        await onAdvance.discount(billId, "Salad bowl", "9.00");
        return billId;
      },
      -500,
      [1600],
    ],
    [
      "below its advance, its dishes' bases adding up to a cent more than their total's",
      async () => {
        const billId = await reopenedWithAdvances("20.00");
        await onAdvance.discount(billId, "Salad bowl", "9.95");
        return billId;
      },
      -500,
      [1505],
      1,
    ],
    [
      "below two advances, the later taking off less",
      async () => {
        const billId = await reopenedWithAdvances("10.00", "10.00");
        await onAdvance.discount(billId, "Salad bowl", "9.00");
        return billId;
      },
      -500,
      [1000, 600],
    ],
    [
      "below two advances, the later taking off nothing",
      async () => {
        const billId = await reopenedWithAdvances("10.00", "10.00");
        await onAdvance.cancel(billId, "Salad bowl");
        return billId;
      },
      -500,
      [500, 0],
    ],
    [
      "below a booking's payment and an advance",
      reopenedBelowBookingPayment,
      -10000,
      [100000, 5000],
    ],
    [
      "with every dish cancelled",
      async () => {
        const billId = await reopenedWithAdvances("20.00");
        await onAdvance.cancel(billId, "Salad bowl");
        await onAdvance.cancel(billId, "Small plate");
        return billId;
      },
      -500,
      [0],
    ],
  ])("closes one %s, and the daily report still goes", async (_, setUp, total, taken, cent = 0) => {
    const queued = await dailyReportEmails();
    const billId = await setUp();

    expect(await dayClose()).toEqual([reopenedClosed(billId), tableFreed(billId)]);

    expect(reopeningOf(billId)).toMatchObject({ how: "day_close", closedBy: null });
    expect(billOf(billId).status).toBe("settled");
    expect(await correctionsOf(billId)).toMatchObject([{ total, leaves: null }]);
    expect(filedAtTheRate(billId)).toEqual({ total: 0, base: cent, tax: 0 - cent });
    expect(deducted(billId)).toEqual(taken);
    expect(await queued()).toBe(1);
  });

  it("shows the VAT of the part it took off, not of the whole advance", async () => {
    const billId = await reopenedWithAdvances("20.00");
    await onAdvance.discount(billId, "Salad bowl", "9.00");
    await dayClose();

    const [correction] = await correctionsOf(billId);
    const paper = await inTx(venue(), (tx) =>
      readTransactionReceipt(venue().backend, tx, venue().cfg, correction!.id),
    );

    expect(
      paper.lines.flatMap(({ gross, advance }) =>
        advance ? [[gross, advance.base, advance.tax]] : [],
      ),
    ).toContainEqual(["-16.00", "14.55", "1.45"]);
  });

  it.each([
    ["taking off no more than the meal", "9.00", 1600, 0],
    ["its dishes' bases adding up to a cent more", "9.95", 1505, 1],
  ])("closes one its advance paid alone, %s", async (_, discount, taken, cent) => {
    const billId = await advances.seated("Salad bowl", "Small plate", "Snack");
    await advances.advance(billId, "25.00");
    await onAdvance.cancel(billId, "Snack");
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(ownReceipts(billId)).toEqual([{ total: 0, source: "device" }]);
    await reopen(billId);
    await onAdvance.discount(billId, "Salad bowl", discount);

    expect(await dayClose()).toEqual([reopenedClosed(billId), tableFreed(billId)]);

    expect(await correctionsOf(billId)).toMatchObject([{ total: 0 }]);
    expect(filedAtTheRate(billId)).toEqual({ total: 0, base: cent, tax: 0 - cent });
    expect(deducted(billId)).toEqual([taken]);
  });

  it("is never an ordinary bill, whose receipt comes to 0.00", async () => {
    const queued = await dailyReportEmails();
    const billId = await advances.seated("Salad bowl", "Small plate");
    await advances.advance(billId, "20.00");
    // The till refuses to take a bill below its advance.
    venue().db.run(sql`update working_order_lines set unit_price_gross = 1100, line_total = 1100
      where working_order_id = ${billId} and name = 'Salad bowl'`);
    const job = await nextDaysJob();

    expect(await job.pass()).toBeNull();

    expect(job.logged).toEqual([
      {
        event: "close_of_day.issued",
        fields: { workingOrderId: billId, saleId: expect.any(String) },
      },
      tableFreed(billId),
    ]);
    expect(ownReceipts(billId)).toEqual([{ total: 0, source: "business_day_close" }]);
    expect(deducted(billId)).toEqual([1600]);
    expect(await queued()).toBe(1);
  });
});

it("leaves a paid order for a later day reopened, and closes it, dishes sent, once its day has passed", async () => {
  const billId = await sentCounterOrder(venue(), counterZone, [TORTE, "Croquettes"]);
  await settled.pay(billId, "cash", "28.00");
  const { rule } = await nextDayClose();
  const wanted = rule.dayStartedAt.toISOString();
  await venue().db.insert(collectionSchedule).values({
    orderId: billId,
    wantedAt: wanted,
    countedAt: wanted,
    prepareAt: wanted,
    name: "Guest",
    email: "guest@example.test",
    language: "en",
  });
  await reopen(billId);
  ok(await settled.discountDish(billId, TORTE, "5.00"));

  expect(await dayClose()).toEqual([]);
  expect(isReopened(billId)).toBe(true);
  expect(await correctionsOf(billId)).toEqual([]);

  venue().db.run(sql`update collection_schedule
    set wanted_at = ${new Date(rule.dayStartedAt.getTime() - 1).toISOString()}
    where order_id = ${billId}`);
  expect(await dayClose()).toEqual([reopenedClosed(billId)]);
  expect(await correctionsOf(billId)).toMatchObject([{ total: -500 }]);
});

describe("the day close on dishes moved off a reopened bill", () => {
  it("corrects the reopened bill, then issues the new one", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    const second = await moveToNewBill(tabId);

    await dayClose();

    expect(reopeningOf(tabId).how).toBe("day_close");
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -1000, leaves: 2000 }]);
    expect(ownReceipts(second)).toEqual([{ total: 1000, source: "business_day_close" }]);
    await inTx(venue(), (tx) => expectNoDishOnTwoLiveReceipts(tx, tabId, second));
  });

  it("closes both a reopened bill left exactly paid and the one split off it", async () => {
    const { tabId, partyId } = await settled.owingTen();
    ok(await serve(venue(), { partyId }, tabId));
    await reopen(tabId);
    const second = await moveToNewBill(tabId);
    expect(reopeningOf(tabId).how).toBeNull();
    expect(await correctionsOf(tabId)).toEqual([]);

    await dayClose();

    expect(reopeningOf(tabId).how).toBe("day_close");
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -1000, leaves: 2000 }]);
    expect(ownReceipts(second)).toEqual([{ total: 1000, source: "business_day_close" }]);
    await inTx(venue(), (tx) => expectNoDishOnTwoLiveReceipts(tx, tabId, second));
  });

  it("closes a paid bill reopened and the one split off it, then paid exactly, and the daily report still goes", async () => {
    const queued = await dailyReportEmails();
    const { tabId } = await seatedWith(venue(), "Octopus", TORTE, "Croquettes");
    await settled.pay(tabId, "cash", "48.00");
    await reopen(tabId);
    const second = await moveToNewBill(tabId, 2);
    await moveDish(tabId, second, 3);
    await seedGivenAwayLine(venue(), second, 1);
    await storeCash(venue(), second, "10.00");
    expect(billOf(second).status).toBe("open");

    await dayClose();

    for (const bill of [tabId, second]) expect(billOf(bill).status).toBe("settled");
    expect(reopeningOf(tabId).how).toBe("day_close");
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -2800, leaves: 2000 }]);
    expect(ownReceipts(second)).toEqual([{ total: 1000, source: "business_day_close" }]);
    await inTx(venue(), (tx) => expectNoDishOnTwoLiveReceipts(tx, tabId, second));
    expect(await queued()).toBe(1);
  });

  it("corrects a bill emptied onto another table's, then issues that one", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    await emptied(tabId);

    await dayClose();

    expect(reopeningOf(tabId).how).toBe("day_close");
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -3000 }]);
    expect(billOf(tabId).status).toBe("settled");
  });

  it("charges each dish once when they moved across three bills", async () => {
    const party = await seatedWith(venue(), "Octopus", "Croquettes", "Red wine bottle");
    ok(await serve(venue(), party, party.tabId));
    const first = party.tabId;
    const second = await moveToNewBill(first, 3);
    ok(await printBill(venue(), party, first));
    ok(await printBill(venue(), party, second));
    // The second bill is looked at first, and closes the first on the way.
    await reopen(second);
    await reopen(first);
    await moveDish(first, second, 2);
    const third = await moveToNewBill(second, 1);

    await dayClose();

    expect(reopeningOf(first)).toMatchObject({ how: "split", closedBy: null });
    expect(reopeningOf(second)).toMatchObject({ how: "day_close", closedBy: null });
    expect(await correctionsOf(first)).toMatchObject([{ total: -1000, leaves: 2000 }]);
    expect(await correctionsOf(second)).toMatchObject([{ total: -2000, leaves: 1000 }]);
    expect(ownReceipts(third)).toEqual([{ total: 3000, source: "business_day_close" }]);
    await inTx(venue(), (tx) => expectNoDishOnTwoLiveReceipts(tx, first, second, third));
  });

  it("closes a bill reopened after the day began when an older bill holds its dish", async () => {
    const { tabId } = await printedUnpaid();
    await reopenNextDay(tabId);
    const second = await moveToNewBill(tabId);

    await dayClose();

    expect(reopeningOf(tabId)).toMatchObject({ how: "split", closedBy: null });
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -1000 }]);
    expect(ownReceipts(second)).toMatchObject([{ total: 1000 }]);
  });

  it("closes both in a table already finished, whose details stay as they were, handing the new bill over then", async () => {
    const bill = await settled.settledCardBill();
    ok(await serve(venue(), bill, bill.tabId));
    await finishTable(venue(), bill);
    await reopen(bill.tabId);
    const second = await moveToNewBill(bill.tabId);
    await storeCash(venue(), second, "10.00");
    const before = partyRow(bill.tabId);
    const started = Date.now();

    await dayClose();

    const ended = Date.now();
    expect(await correctionsOf(bill.tabId)).toMatchObject([{ total: -1000 }]);
    expect(billOf(second).status).toBe("settled");
    expect(partyRow(bill.tabId)).toEqual(before);
    const handedOver = Date.parse(collectedAt(second)!);
    expect(handedOver).toBeGreaterThanOrEqual(started);
    expect(handedOver).toBeLessThanOrEqual(ended);
  });

  it("closes the reopened bill below its advance and issues the one holding its dish", async () => {
    const first = await advances.seated("Salad bowl", "Small plate", "Snack");
    await advances.advance(first, "20.00");
    await settled.pay(first, "cash", "9.00");
    await reopen(first);
    const second = await moveToNewBill(first, 3);
    await onAdvance.discount(first, "Salad bowl", "9.00");
    serveSent(venue(), second);

    expect(await dayClose()).toEqual([
      reopenedClosed(first),
      {
        event: "close_of_day.issued",
        fields: { workingOrderId: second, saleId: expect.any(String) },
      },
      tableFreed(first),
    ]);

    expect(await correctionsOf(first)).toMatchObject([{ total: -900 }]);
    expect(ownReceipts(second)).toEqual([{ total: 400, source: "business_day_close" }]);
  });

  /** A finished table's paid €30.00 bill, reopened, its Croquettes moved to a new bill, `emptied`,
   * and on from there with `moveOn`. */
  async function emptiedInFinishedTable(
    moveOn: (first: string, emptied: string) => Promise<unknown>,
  ) {
    const bill = await settled.settledCardBill();
    ok(await serve(venue(), bill, bill.tabId));
    await finishTable(venue(), bill);
    await reopen(bill.tabId);
    const empty = await moveToNewBill(bill.tabId);
    await moveOn(bill.tabId, empty);
    expect(await statusOf(venue(), empty)).toBe("open");
    return { tabId: bill.tabId, empty };
  }

  it.each([
    ["to a third bill", (_: string, empty: string) => moveToNewBill(empty, 1)],
    [
      "back",
      async (first: string, empty: string) => {
        ok(await settled.discountDish(first, "Octopus", "9.50"));
        await moveDish(empty, first, 1);
      },
    ],
  ])(
    "ends a bill left empty in a table already finished, its dish moved %s, leaving the table's details",
    async (_, moveOn) => {
      const { tabId, empty } = await emptiedInFinishedTable(moveOn);
      const before = partyRow(tabId);

      await dayClose();

      expect(await statusOf(venue(), empty)).toBe("abandoned");
      expect(ownReceipts(empty)).toEqual([]);
      expect(partyRow(tabId)).toEqual(before);
    },
  );

  /** {@link emptiedInFinishedTable}, whose dish staff moved to a third bill and paid for there, which
   * closed the first bill too: the day close has no other bill to close. */
  async function emptyBillLeftAlone(
    withEmpty: (empty: string) => unknown = () => undefined,
  ): Promise<{ tabId: string; empty: string }> {
    const left = await emptiedInFinishedTable(async (_, empty) => {
      const third = await moveToNewBill(empty, 1);
      await withEmpty(empty);
      await settled.pay(third, "cash", "10.00");
    });
    expect(reopeningOf(left.tabId).how).toBe("split");
    return left;
  }

  it("ends a bill left empty in a finished table when staff closed the others by hand", async () => {
    const { tabId, empty } = await emptyBillLeftAlone();
    const before = partyRow(tabId);

    await dayClose();

    expect(await statusOf(venue(), empty)).toBe("abandoned");
    expect(partyRow(tabId)).toEqual(before);
  });

  it("withdraws a request to pass the empty bill it ends to another department", async () => {
    const { empty } = await emptyBillLeftAlone();
    const other = await inTx(venue(), (tx) => createDepartment(tx, { name: "Events" }));
    const requestId = randomUUID();
    venue().db.run(sql`insert into department_transfer_requests
        (id, tab_id, source_department_id, destination_department_id, sender_id, created_at)
      select ${requestId}, ${empty}, department_id, ${other.id},
        ${venue().operatorId}, ${new Date().toISOString()}
      from working_orders where id = ${empty}`);

    await dayClose();

    expect(
      venue().db.get(sql`select status from department_transfer_requests where id = ${requestId}`),
    ).toEqual({ status: "withdrawn" });
  });

  it("ends a bill left empty in a finished table on a night that only issues another bill", async () => {
    const { tabId, empty } = await emptiedInFinishedTable((_, from) => moveToNewBill(from, 1));
    ok(await printReopened(venue(), tabId));

    const logged = await dayClose();

    expect(logged.map(({ event }) => event)).toContain("close_of_day.issued");
    expect(logged).not.toContainEqual(reopenedClosed(tabId));
    expect(await statusOf(venue(), empty)).toBe("abandoned");
  });

  it("does not end an empty bill opened since the business day began", async () => {
    const { empty } = await emptyBillLeftAlone();

    expect(await newJob({ at: new Date() }).pass()).toBeNull();

    expect(await statusOf(venue(), empty)).toBe("open");
  });

  it.each<[string, (empty: string) => unknown]>([
    ["nobody sent to the kitchen", (empty) => heldDishOnto(empty)],
    [
      "a guest ordered and nobody sent to the kitchen",
      async (empty) => {
        await heldDishOnto(empty);
        venue().db.run(sql`update order_groups set submitted_by = null, submitted_by_customer = 1
          where id in (select group_id from working_order_lines where working_order_id = ${empty})`);
      },
    ],
  ])("ends a bill in a finished table that holds only a dish %s", async (_, withEmpty) => {
    const { empty } = await emptyBillLeftAlone(withEmpty);

    await dayClose();

    expect(await statusOf(venue(), empty)).toBe("abandoned");
    expect(ownReceipts(empty)).toEqual([]);
  });

  it.each<[string, (empty: string) => unknown]>([
    ["has a card payment under way", (empty) => strandedPending(venue(), empty, 500)],
    [
      "has a card payment whose answer never came",
      async (empty) => {
        await inTx(venue(), (tx) =>
          insertAttempting(tx, {
            origin: venue().cfg.origin,
            nodeId: venue().cfg.nodeId,
            workingOrderId: brandWorkingOrderId(empty),
            provider: "fake",
            paymentRef: randomUUID(),
            amount: decimal("5.00"),
          }),
        );
      },
    ],
    [
      "has a card refund under way",
      async (empty) => pendingRefund(await storeCash(venue(), empty, "9.50")),
    ],
    [
      "waits for a card paying for its dishes on another bill",
      async (empty) => {
        const { tabId: items } = await seatedWith(venue(), "Small beer");
        venue().db.run(
          sql`update working_orders set items_paid_from = ${empty} where id = ${items}`,
        );
        await strandedPending(venue(), items, 100);
      },
    ],
    [
      "waits for staff to answer a restore's question",
      (empty) =>
        venue().db.run(sql`update working_orders set before_restore = 1 where id = ${empty}`),
    ],
  ])("does not end a bill in a finished table that %s", async (_, withEmpty) => {
    const { empty } = await emptyBillLeftAlone(withEmpty);

    await dayClose();

    expect(await statusOf(venue(), empty)).toBe("open");
  });

  it("ends an empty bill in a finished table, dropping its unsent basket", async () => {
    const { empty } = await emptyBillLeftAlone(unsentBasket);

    await dayClose();

    expect(await statusOf(venue(), empty)).toBe("abandoned");
    expect(
      venue().db.all(sql`select 1 from order_drafts where bill_id = ${empty}
      and state = 'open'`),
    ).toEqual([]);
  });

  it("settles an empty bill in a finished table that holds only a tip", async () => {
    const { empty } = await emptyBillLeftAlone(storeTip);

    await dayClose();

    expect(await statusOf(venue(), empty)).toBe("settled");
    expect(ownReceipts(empty)).toEqual([]);
  });

  it("settles an empty bill in a finished table that holds money", async () => {
    const { empty } = await emptyBillLeftAlone((bill) => storeCash(venue(), bill, "5.00"));
    venue().db.run(sql`update working_orders set label = null where id = ${empty}`);

    await dayClose();

    expect(await statusOf(venue(), empty)).toBe("settled");
    expect(await returnMoney(venue().db)).toMatchObject({
      money: {
        lines: expect.arrayContaining([
          expect.objectContaining({ orderId: empty, orderLabel: expect.any(String) }),
        ]),
      },
    });
  });

  it("does not end an emptied bill in a finished table that was reopened after the day began", async () => {
    const party = await seatedWith(venue(), "Octopus", "Croquettes");
    const other = await moveToNewBill(party.tabId);
    ok(await serve(venue(), party, party.tabId));
    ok(await serve(venue(), party, other));
    // Free, so once emptied it holds no money either.
    const free = await settled.discountDish(party.tabId, "Octopus", "20.00");
    await expectClosedByButton(venue(), venue().cookie, party.tabId, free);
    await settled.pay(other, "cash", "10.00");
    await finishTable(venue(), party);
    await reopen(other);
    await reopenNextDay(party.tabId);
    // The bill its dish went to is not issued, which would close this one first.
    const elsewhere = await emptied(party.tabId);
    venue().db.run(sql`update working_orders set before_restore = 1 where id = ${elsewhere}`);

    await dayClose();

    expect(reopeningOf(other).how).toBe("day_close");
    expect(isReopened(party.tabId)).toBe(true);
    expect(await statusOf(venue(), party.tabId)).toBe("open");
  });

  it("leaves a bill reopened today and its table alone, every dish moved to another table opened today, until the next day's close", async () => {
    const queued = await dailyReportEmails();
    const { tabId } = await printedUnpaid();
    await reopenNextDay(tabId);
    const other = await seatedWith(venue());
    const edit = (billId: string) => inTx(venue(), (tx) => readBillEditState(tx, billId));
    const move = {
      lineIds: (await dishesOf(venue(), tabId)).map(({ id }) => id),
      toTableId: other.tableId,
      expectedPartyRevision: await partyRevisionOf(venue(), tabId),
      otherPartyId: other.partyId,
      expectedOtherPartyRevision: await partyRevisionOf(venue(), other.tabId),
      expectedEdits: [await edit(tabId), await edit(other.tabId)],
    };
    const { app, cookie } = venue();
    ok(await send(app, cookie, "POST", `/api/bills/${tabId}/move-dishes`, move));
    const { at } = await nextDayClose();
    venue().db.run(sql`update working_orders set trusted_opened_at = ${at.toISOString()}
      where party_id = ${other.partyId}`);
    const before = everythingFiled();
    const job = await jobWithinTheHour();

    expect(await job.pass()).toBeNull();

    expect(job.logged).toEqual([]);
    expect(everythingFiled()).toEqual(before);
    expect(partyRow(tabId).state).toBe("open");
    expect(await queued()).toBe(1);

    expect(await newJob({ at: new Date(at.getTime() + 86_400_000) }).pass()).toBeNull();

    expect(reopeningOf(tabId).how).toBe("day_close");
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -3000 }]);
    expect(partyRow(tabId).state).toBe("closed");
  });

  it("issues an unpaid bill in a finished table that still holds a dish", async () => {
    const { tabId, empty: second } = await emptiedInFinishedTable(() => Promise.resolve());

    await dayClose();

    expect(reopeningOf(tabId).how).toBe("day_close");
    expect(ownReceipts(second)).toEqual([{ total: 1000, source: "business_day_close" }]);
  });

  it("ends an empty bill of a table still open, and frees the table", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    const empty = await moveToNewBill(tabId);
    await moveDish(empty, tabId, 1);

    await dayClose();

    expect(reopeningOf(tabId).how).toBe("day_close");
    expect(await statusOf(venue(), empty)).toBe("abandoned");
    expect(partyRow(tabId).state).toBe("closed");
  });

  it.each([
    [
      "a card payment on the reopened bill is under way",
      (tabId: string) => strandedPending(venue(), tabId, 2000),
      () => [],
    ],
    [
      "a restore marked the reopened bill",
      (tabId: string) =>
        venue().db.run(sql`update working_orders set before_restore = 1 where id = ${tabId}`),
      (tabId: string) => [leftOpen(tabId, "copied_bill_unanswered")],
    ],
  ])("closes neither while %s", async (_, stop, expected) => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    const second = await moveToNewBill(tabId);
    await stop(tabId);
    const before = everythingFiled();

    expect(await dayClose()).toEqual(expected(tabId));

    expect(everythingFiled()).toEqual(before);
    expect(await statusOf(venue(), tabId)).toBe("open");
    expect(await statusOf(venue(), second)).toBe("open");
  });

  /** Marks the bill as one staff must still say was paid on the old box or not, or no longer. */
  const mark = (billId: string, waits: 0 | 1) =>
    venue().db.run(sql`update working_orders set before_restore = ${waits} where id = ${billId}`);

  it("names a new bill that cannot close while staff have not answered for the reopened one, holds the report an hour for it, and issues it once they do", async () => {
    await dailyReportEmails();
    const reports = () =>
      venue()
        .db.all<{ stuck: string }>(
          sql`select json_extract(params, '$.stuckBills') as stuck from outgoing_mail
            where kind = 'daily_report'`,
        )
        .map(({ stuck }) => stuck);
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    const second = await moveToNewBill(tabId);
    mark(tabId, 1);
    const anHourIn = (await nextDayClose()).at;
    const stuckBills: { current: readonly string[] } = { current: [] };
    const job = newJob({ at: new Date(anHourIn.getTime() - 60_000), stuckBills });

    expect(await job.pass()).toBeNull();
    expect(stuckBills.current).toEqual([second]);
    expect(reports()).toEqual([]);

    expect(await job.pass(anHourIn)).toBeNull();
    expect(stuckBills.current).toEqual([second]);
    expect(reports()).toEqual([second]);
    expect(job.logged).toEqual([leftOpen(tabId, "copied_bill_unanswered")]);

    mark(tabId, 0);
    expect(await job.pass(new Date(anHourIn.getTime() + 60_000))).toBeNull();
    expect(ownReceipts(second)).toEqual([{ total: 1000, source: "business_day_close" }]);
    expect(stuckBills.current).toEqual([]);
    expect(reports()).toEqual([second]);
  });

  it("names a bill that is itself reopened when it cannot close while staff have not answered for another reopened one", async () => {
    const { from, to } = await dishMovedBetweenPaidBills();
    mark(from, 1);
    const stuckBills: { current: readonly string[] } = { current: [] };
    const job = newJob({ at: (await nextDayClose()).at, stuckBills });

    expect(await job.pass()).toBeNull();

    expect(stuckBills.current).toEqual([to]);
    expect(job.logged).toEqual([leftOpen(from, "copied_bill_unanswered")]);
    for (const id of [from, to]) expect(isReopened(id)).toBe(true);
  });
});

it("corrects a reopened bill, its dish on hold taken off, then issues the bill its dish moved to", async () => {
  const { tabId } = await printedUnpaid();
  await reopen(tabId);
  const second = await moveToNewBill(tabId);
  await holdDish(tabId);

  await dayClose();

  expect(await correctionsOf(tabId)).toMatchObject([{ total: -1000, leaves: 2000 }]);
  expect(ownReceipts(second)).toEqual([{ total: 1000, source: "business_day_close" }]);
});

describe("the paper of a bill the day close closes", () => {
  it("is emailed when the bill's last receipt was and this box can email", async () => {
    const { tabId } = await settled.settledCardBill();
    await receipts.email(await receipts.ownSale(tabId), "guest@example.test");
    await settled.reopenedWithDiscount(tabId);

    expect(await (await nextDaysJob(true)).pass()).toBeNull();

    const [correction] = await correctionsOf(tabId);
    expect(await receipts.emailedTo(correction!.id)).toEqual([{ recipient: "guest@example.test" }]);
  });

  it("asks for nothing on an original still waiting at a printer once the close settled the bill", async () => {
    const { tabId } = await printedUnpaid();
    await payInCash(venue(), tabId, "20.00");
    await reopen(tabId);
    const other = await seatedWith(venue(), "Small beer");
    venue().db.run(sql`update working_order_lines
      set working_order_id = ${other.tabId}, line_no = 101
      where id = ${await lineIdOf(venue(), tabId, 2)}`);
    const saleId = await receipts.ownSale(tabId);
    const original = () =>
      decodeTicket(
        venue().db.get<{ payload: Uint8Array }>(sql`select payload from print_jobs
          where sale_id = ${saleId} and receipt_copy = 0 and status = 'queued'`)!.payload,
      );
    const { owed } = receiptLabelsFor("es-ES");
    expect(original()).toMatch(new RegExp(`${owed}\\s+10,00`, "u"));

    await dayClose();

    expect(billOf(tabId).status).toBe("settled");
    expect(original()).not.toContain(owed);
  });
});

describe("the reports of a bill the day close closes", () => {
  /** What today's and the next day's reports say, and the best sellers of each and of both. */
  async function reported(): Promise<Record<string, number>> {
    const { rule, at } = await nextDayClose();
    const clock = rule.venueClock;
    const [today, next] = [new Date(), at].map((instant) => businessDayAt(clock, instant));
    const figures: Record<string, number> = {};
    await inTx(venue(), async (tx) => {
      for (const [day, businessDay] of [
        ["today", today!],
        ["next day", next!],
      ] as const) {
        const { counts, vat } = await computeDailyClose(tx, { ...clock, businessDay });
        figures[`${day}: sales`] = counts.sales;
        figures[`${day}: corrections`] = counts.corrections;
        figures[`${day}: gross`] = Number(vat.grossTotal);
      }
      for (const [days, fromBusinessDay, toBusinessDay] of [
        ["today", today!, today!],
        ["next day", next!, next!],
        ["both", today!, next!],
      ] as const)
        for (const { name, quantity, total } of await computeTopSellers(tx, {
          ...clock,
          fromBusinessDay,
          toBusinessDay,
          limit: 100,
        })) {
          figures[`${days}: ${name} sold`] = Number(quantity);
          figures[`${days}: ${name} net`] = Number(total);
        }
    });
    return figures;
  }

  /** The figures {@link reported} that `work` changes, and by how much. */
  async function changeOf(work: () => Promise<unknown>): Promise<Record<string, number>> {
    const before = await reported();
    await work();
    const after = await reported();
    return Object.fromEntries(
      Object.keys({ ...before, ...after })
        .map((key) => [key, Number(((after[key] ?? 0) - (before[key] ?? 0)).toFixed(2))] as const)
        .filter(([, change]) => change !== 0),
    );
  }

  /** Reopens the bill and takes the Croquettes' whole price off, which leaves the dish sold. */
  async function croquettesGivenFree(billId: string) {
    await reopen(billId);
    ok(await settled.discountDish(billId, "Croquettes", "10.00"));
  }

  it.each<[string, (billId: string) => Promise<unknown>, number, Record<string, number>]>([
    [
      "with a dish made cheaper",
      (billId) => settled.reopenedWithDiscount(billId),
      1,
      { "today: gross": 20.5, "today: Octopus sold": 1, "today: Croquettes sold": 1 },
    ],
    [
      "with a dish cancelled",
      async (billId) => {
        await reopen(billId);
        await cancelDish(billId, 2);
      },
      1,
      { "today: gross": 20, "today: Octopus sold": 1 },
    ],
    [
      "with a dish given free",
      croquettesGivenFree,
      1,
      { "today: gross": 20, "today: Octopus sold": 1, "today: Croquettes sold": 1 },
    ],
    [
      "unchanged, after a dish given free was closed with Print",
      async (billId) => {
        await croquettesGivenFree(billId);
        await settled.closeReopenedByPrint(billId);
        await reopen(billId);
      },
      1,
      { "today: gross": 20, "today: Octopus sold": 1, "today: Croquettes sold": 1 },
    ],
    [
      "with a dish made cheaper, after a dish given free was closed with Print",
      async (billId) => {
        await croquettesGivenFree(billId);
        await settled.closeReopenedByPrint(billId);
        await settled.reopenedWithDiscount(billId);
      },
      2,
      { "today: gross": 10.5, "today: Octopus sold": 1, "today: Croquettes sold": 1 },
    ],
  ])(
    "say the same of one left reopened %s as if it had been closed with Print",
    async (_, setUp, corrections, expected) => {
      const reopened = async () => {
        const { tabId } = await settled.settledCardBill();
        await setUp(tabId);
        return tabId;
      };

      const printed = await changeOf(async () => settled.closeReopenedByPrint(await reopened()));
      const left = await changeOf(async () => {
        await reopened();
        await dayClose();
      });

      expect(left).toMatchObject({ ...expected, "today: corrections": corrections });
      expect(left["today: Croquettes sold"]).toBe(expected["today: Croquettes sold"]);
      expect(Object.keys(left).filter((key) => key.startsWith("next day"))).toEqual([]);
      expect(left).toEqual(printed);
    },
  );

  it("count the corrections of two paid bills a dish moved between on the day they were reopened", async () => {
    const changed = await changeOf(async () => {
      const { from, to } = await dishMovedBetweenPaidBills();
      ok(await settled.discountDish(from, "Octopus", "20.00"));
      await dayClose();
      expect(reopeningOf(from).how).toBe("split");
      expect(reopeningOf(to).how).toBe("day_close");
      expect(await correctionsOf(from)).toMatchObject([{ total: -3000 }]);
      expect(await correctionsOf(to)).toMatchObject([{ total: 1000 }]);
    });

    expect(changed).toMatchObject({
      "today: sales": 2,
      "today: corrections": 2,
      "today: gross": 20,
      "today: Octopus sold": 1,
      "today: Croquettes sold": 2,
      "both: Croquettes sold": 2,
    });
    expect(Object.keys(changed).filter((key) => key.startsWith("next day"))).toEqual([]);
  });

  it("count a bill the button closes the next day once on the day it was sold, its correction on the next", async () => {
    const { at } = await nextDayClose();
    const changed = await changeOf(async () => {
      const { tabId } = await settled.owingTen();
      await reopen(tabId);
      await cancelDish(tabId, 2);
      expect(reopeningOf(tabId).how).toBeNull();
      expect(await correctionsOf(tabId)).toEqual([]);
      vi.setSystemTime(at);
      ok(await pressClose(venue(), venue().cookie, tabId));
      vi.useRealTimers();
      expect(await correctionsOf(tabId)).toMatchObject([{ total: -1000, leaves: 2000 }]);
    });

    expect(changed).toMatchObject({
      "today: sales": 1,
      "today: gross": 30,
      "today: Octopus sold": 1,
      "today: Croquettes sold": 1,
      "next day: corrections": 1,
      "next day: gross": -10,
      "both: Octopus sold": 1,
    });
    expect(changed).not.toHaveProperty("today: corrections");
    expect(changed).not.toHaveProperty("next day: sales");
  });
});
