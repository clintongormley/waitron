import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { tenders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { jobOrigin } from "@waitron/shared";
import { closeAndDeliverReopenedBill, closeReopenedSourcesFirst } from "./bill-reopen-close.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { lineIdOf, REASONS } from "./testing/adjustment-venue.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { cutDownOn, writtenAsItStood } from "./testing/bill-discounts.js";
import {
  inTx,
  seatedHeldWith,
  seatedWith,
  statusOf,
  strandedPending,
} from "./testing/bill-venue.js";
import { reasonIdOf } from "./testing/cancel-line.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { storeCash } from "./testing/exactly-paid-fixture.js";
import { fullInvoice } from "./testing/full-invoice-give-back.js";
import { payInCash, printBill, reopenInPlace, serve } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { drawerJobs, useDepartmentPrinters } from "./testing/venue-printing.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

// The end of the day closing reopened bills, with no till and nobody there to ask.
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
const { settled, advances, onAdvance, receipts, ok, nextDayClose, correctionsOf } = steps;
const { reopeningOf, billOf, endOfDayReopened, everythingFiled, reopen, partyOf } = steps;
const { printedUnpaid, moveToNewBill, emptied } = steps;

const depsAt = (at: Date, emailing = false) => ({
  admission: testTradingAdmission(),
  db: venue().db,
  backend: venue().backend,
  clock: {
    ...venue().clock,
    now: () => ({ ...venue().clock.now(), instant: at }),
  },
  ...(emailing ? { invoiceEmailAvailable: () => Promise.resolve(true) } : {}),
});

/** Closes the reopened bill as the day close does. */
async function dayClose(billId: string, { at, emailing }: { at?: Date; emailing?: boolean } = {}) {
  const deps = depsAt(at ?? (await nextDayClose()).at, emailing);
  await inTx(venue(), (tx) =>
    closeAndDeliverReopenedBill(
      tx,
      deps,
      closeOfDayConfig(venue().cfg),
      billId,
      null,
      () => "day_close",
      undefined,
      { asked: false },
    ),
  );
}

/** Issues the bill's own receipt at the day close. */
async function issueAtDayClose(billId: string) {
  serveSent(venue(), billId);
  const { rule, at } = await nextDayClose();
  return inTx(venue(), (tx) =>
    issueBillAtClose(tx, depsAt(at), closeOfDayConfig(venue().cfg), billId, rule),
  );
}

async function onlyCorrection(billId: string): Promise<string> {
  const corrections = await correctionsOf(billId);
  expect(corrections).toHaveLength(1);
  return corrections[0]!.id;
}

describe("a reopened bill the day close closes", () => {
  it("files what changed as one correction of its own, naming nobody, and is paid as before", async () => {
    const { tabId } = await settled.settledCardBill();
    const before = billOf(tabId);
    await settled.reopenedWithDiscount(tabId);

    await dayClose(tabId);

    const corrections = await correctionsOf(tabId);
    expect(corrections).toMatchObject([
      { total: -950, leaves: 2050, source: "business_day_close" },
    ]);
    expect(reopeningOf(tabId)).toMatchObject({
      how: "day_close",
      closedBy: null,
      filed: corrections[0]!.id,
    });
    expect(billOf(tabId)).toEqual(before);
    await expect(dayClose(tabId)).rejects.toMatchObject({ code: "bill.not_reopened" });
  });

  it("files and sends nothing when nothing changed", async () => {
    const { tabId } = await settled.settledCardBill();
    await reopen(tabId);
    const before = everythingFiled()[0] as Record<string, number>;

    await dayClose(tabId);

    expect(everythingFiled()).toEqual([{ ...before, reopened: before.reopened! - 1 }]);
    expect(reopeningOf(tabId)).toMatchObject({ how: "day_close", closedBy: null, filed: null });
    expect(billOf(tabId).status).toBe("settled");
  });

  it("credits the whole receipt of a paid bill left with no dish", async () => {
    const { tabId } = await settled.settledCardBill();
    await reopen(tabId);
    await emptied(tabId);

    await dayClose(tabId);

    expect(await correctionsOf(tabId)).toMatchObject([
      { total: -3000, source: "business_day_close" },
    ]);
    expect(billOf(tabId).status).toBe("settled");
  });

  it("corrects a full invoice by substitution", async () => {
    const { billId } = await fullInvoice(venue(), { cash: "37.00" });
    await reopen(billId);
    ok(await settled.discountDish(billId, "Steak", "5.00"));

    await dayClose(billId);

    const { filed } = reopeningOf(billId);
    expect(venue().db.all(sql`select total, source from sales where id = ${filed}`)).toEqual([
      { total: -500, source: "business_day_close" },
    ]);
    expect(filedInvoiceOf(venue().db, filed!)).toMatchObject({
      kind: "R1",
      correctionKind: "S",
      total: "32.00",
    });
  });

  it("files an advance's waiting correction on the till that asked for it, then the bill's own", async () => {
    const billId = await advances.seated("Salad bowl", "Small plate");
    const advance = await advances.advance(billId, "20.00");
    await settled.pay(billId, "cash", "5.00");
    await reopen(billId);
    await onAdvance.discount(billId, "Salad bowl", "3.00");
    ok(await onAdvance.refundAdvance(billId, advance, "1.00"));
    expect(onAdvance.correctionsAgainst(advance)).toEqual([]);

    await dayClose(billId);

    expect(
      venue().db.all(sql`select total, restated_total as leaves, source, device_id as device
        from sales where corrects_sale_id = ${advance}`),
    ).toEqual([{ total: -100, leaves: 1900, source: "device", device: venue().deviceId }]);
    expect(
      venue().db.all(sql`select state, ended_by as endedBy from invoice_corrections
        where original_sale_id = ${advance}`),
    ).toEqual([{ state: "filed", endedBy: null }]);
    expect(await correctionsOf(billId)).toMatchObject([
      { total: -200, leaves: 300, source: "business_day_close" },
    ]);
  });
});

describe("a printed, unpaid bill reopened and left", () => {
  it("still owes the rest once its correction is filed", async () => {
    const { tabId } = await printedUnpaid();
    await settled.reopenedWithDiscount(tabId);

    await dayClose(tabId);

    expect(await correctionsOf(tabId)).toMatchObject([{ total: -950, leaves: 2050 }]);
    expect(billOf(tabId)).toEqual({ status: "placed", settledAt: null });
    expect((await onAdvance.balance(tabId)).outstanding).toBe("20.50");
  });

  it("settles when the money taken covers it, its card and cash paying its receipt, on the day it was reopened", async () => {
    const { tabId } = await printedUnpaid();
    await settled.reopenedWithDiscount(tabId);
    const card = await settled.pay(tabId, "card", "10.50");
    const cash = await storeCash(venue(), tabId, "10.00");

    await dayClose(tabId);

    const saleId = await receipts.ownSale(tabId);
    expect(billOf(tabId)).toEqual({
      status: "settled",
      settledAt: await endOfDayReopened(tabId),
    });
    expect(
      await inTx(venue(), (tx) =>
        tx
          .select({ payment: tenders.billPaymentId, amount: tenders.amount })
          .from(tenders)
          .where(eq(tenders.saleId, saleId)),
      ),
    ).toEqual(
      expect.arrayContaining([
        { payment: card, amount: 1050 },
        { payment: cash, amount: 1000 },
      ]),
    );
    expect(
      venue().db.all(sql`select sale_id as saleId from payments where bill_payment_id = ${card}`),
    ).toEqual([{ saleId }]);
  });

  it("settles on the day it was reopened, not the earlier one it was opened in", async () => {
    const party = await seatedWith(venue(), "Octopus", "Croquettes");
    ok(await serve(venue(), party, party.tabId));
    const dayBefore = new Date(Date.now() - 86_400_000).toISOString();
    venue().db.run(sql`update working_orders set trusted_opened_at = ${dayBefore}
      where id = ${party.tabId}`);
    ok(await printBill(venue(), party, party.tabId));
    await reopen(party.tabId);
    await storeCash(venue(), party.tabId, "35.00");

    await dayClose(party.tabId);

    expect(billOf(party.tabId)).toEqual({
      status: "settled",
      settledAt: await endOfDayReopened(party.tabId),
    });
  });

  it("keeps an advance's card tied to the advance's own receipt when the bill settles", async () => {
    const billId = await advances.seated("Salad bowl", "Small plate");
    const advance = await advances.cardDeposit(billId, "20.00", "reader");
    const table = { partyId: partyOf(billId) };
    ok(await serve(venue(), table, billId));
    ok(await printBill(venue(), table, billId));
    await reopen(billId);
    await onAdvance.discount(billId, "Small plate", "3.00");
    await storeCash(venue(), billId, "2.00");

    await dayClose(billId);

    expect(billOf(billId).status).toBe("settled");
    expect(
      venue().db.all(sql`select p.sale_id as saleId from payments p
        join bill_payments bp on bp.id = p.bill_payment_id where bp.working_order_id = ${billId}`),
    ).toEqual([{ saleId: advance }]);
  });

  it("settles with nothing left to pay once every dish has gone, on the day it was reopened", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    await emptied(tabId);

    await dayClose(tabId);

    expect(await correctionsOf(tabId)).toMatchObject([{ total: -3000 }]);
    expect(billOf(tabId)).toEqual({
      status: "settled",
      settledAt: await endOfDayReopened(tabId),
    });
  });

  it("is never settled later than the close itself, on a bill reopened the same day", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    await emptied(tabId);
    const at = new Date();

    await dayClose(tabId, { at });

    expect(billOf(tabId)).toEqual({ status: "settled", settledAt: at.toISOString() });
  });

  it("is settled when it was paid more than it comes to, the extra set aside", async () => {
    const { tabId } = await printedUnpaid();
    await payInCash(venue(), tabId, "25.00");
    await settled.reopenedWithDiscount(tabId);

    await dayClose(tabId);

    expect(await correctionsOf(tabId)).toMatchObject([{ total: -950, leaves: 2050 }]);
    expect(billOf(tabId).status).toBe("settled");
    expect((await onAdvance.balance(tabId)).overpaid).toBe("4.50");
  });
});

describe("the corrected receipt of a bill the day close closes", () => {
  /** A paid bill, its receipt emailed to a guest, reopened with €9.50 off. */
  async function emailedBefore() {
    const { tabId } = await settled.settledCardBill();
    await receipts.email(await receipts.ownSale(tabId), "guest@example.test");
    await settled.reopenedWithDiscount(tabId);
    return tabId;
  }

  it("is emailed where the bill last was, in the name of whoever reopened it", async () => {
    const tabId = await emailedBefore();
    const drawers = await drawerJobs(venue());

    await dayClose(tabId, { emailing: true });

    const id = await onlyCorrection(tabId);
    expect(
      venue().db.all(sql`select recipient, person_id as askedBy from invoice_deliveries
        where sale_id = ${id}`),
    ).toEqual([{ recipient: "guest@example.test", askedBy: venue().operatorId }]);
    expect(receipts.printersOf(id)).toEqual([]);
    expect(await alertsOf(venue(), id)).toEqual([]);
    expect(await drawerJobs(venue())).toBe(drawers);
  });

  it("emails an advance's correction where its receipt was emailed, as nobody waits at a till for paper", async () => {
    const billId = await advances.seated("Salad bowl", "Small plate");
    const advance = await advances.advance(billId, "20.00");
    venue().db.run(sql`update print_jobs set status = 'done' where sale_id = ${advance}`);
    await receipts.email(advance, "guest@example.test");
    await settled.pay(billId, "cash", "5.00");
    await reopen(billId);
    await onAdvance.discount(billId, "Salad bowl", "3.00");
    ok(await onAdvance.refundAdvance(billId, advance, "1.00"));

    await dayClose(billId, { emailing: true });

    const [{ id }] = venue().db.all<{ id: string }>(
      sql`select id from sales where corrects_sale_id = ${advance}`,
    ) as [{ id: string }];
    expect(await receipts.emailedTo(id)).toEqual([{ recipient: "guest@example.test" }]);
    expect(receipts.printersOf(id)).toEqual([]);
  });

  it("prints once on the department's receipt printer, opening no drawer", async () => {
    const { printsOn } = await useDepartmentPrinters(venue());
    const { tabId } = await settled.settledCardBill();
    await settled.reopenedWithDiscount(tabId);
    const drawers = await drawerJobs(venue());

    await dayClose(tabId);

    const id = await onlyCorrection(tabId);
    expect(receipts.printersOf(id)).toEqual([{ printerId: printsOn }]);
    expect(await alertsOf(venue(), id)).toEqual([]);
    expect(await drawerJobs(venue())).toBe(drawers);
  });

  it("is listed once as not delivered when it can be neither emailed nor printed", async () => {
    const tabId = await emailedBefore();

    await dayClose(tabId);

    const id = await onlyCorrection(tabId);
    expect(receipts.printersOf(id)).toEqual([]);
    expect(await receipts.emailedTo(id)).toEqual([]);
    expect(await alertsOf(venue(), id)).toEqual(["failed"]);
  });
});

describe("a bill issued at the day close with dishes of a reopened one", () => {
  /** A printed bill reopened, its Octopus never sent, its Croquettes moved to `second` as sent. */
  async function heldOnReopened(options: { app?: Hono } = {}) {
    const party = await seatedHeldWith(venue(), "Octopus", "Croquettes");
    ok(await printBill(venue(), party, party.tabId, true));
    ok(await reopenInPlace(venue(), party.tabId, { ...options, approver: settled.ADMIN_PIN() }));
    const second = await moveToNewBill(party.tabId);
    const moved = await lineIdOf(venue(), second, 1);
    venue().db.run(sql`update ticket_items set fired_at = ${new Date().toISOString()}
      where working_order_line_id = ${moved}`);
    venue().db.run(sql`update working_order_lines set group_id = null, served_quantity = quantity
      where id = ${moved}`);
    return { tabId: party.tabId, second };
  }

  it("has the reopened bill corrected first, its unsent basket dropped, naming nobody", async () => {
    const { partyId, tabId } = await printedUnpaid();
    await reopen(tabId);
    const second = await moveToNewBill(tabId);
    await receipts.draft(partyId, tabId, advanceVenue.offerFor("Small plate"));

    expect(await issueAtDayClose(second)).toMatchObject({ kind: "issued" });

    expect(
      venue().db.all(sql`select total, source, working_order_id as bill from sales
        order by rowid desc limit 2`),
    ).toEqual([
      { total: 1000, source: "business_day_close", bill: second },
      { total: -1000, source: "business_day_close", bill: null },
    ]);
    expect(reopeningOf(tabId)).toMatchObject({ how: "split", closedBy: null });
    expect(venue().db.all(sql`select state from order_drafts where bill_id = ${tabId}`)).toEqual([
      { state: "discarded" },
    ]);
    const id = await onlyCorrection(tabId);
    expect(await alertsOf(venue(), id)).toEqual(["failed"]);
  });

  it("closes the reopened bill with a discount that no longer holds as it stands", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    const second = await moveToNewBill(tabId);
    const complaint = await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house));
    await cutDownOn(venue(), { reasonId: { complaint }, staffId: venue().operatorId }, tabId);

    expect(await issueAtDayClose(second)).toMatchObject({ kind: "issued" });

    // €10.00 for the dish moved off, €20.00 for the discount.
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -3000 }]);
    expect(await writtenAsItStood(venue(), tabId)).toEqual([
      { data: expect.objectContaining({ takes: "20.00" }) },
    ]);
  });

  it.each([
    [
      "a card payment on the reopened bill is under way",
      async () => {
        const { tabId } = await printedUnpaid();
        await reopen(tabId);
        const second = await moveToNewBill(tabId);
        await receipts.draft(partyOf(tabId), tabId, advanceVenue.offerFor("Small plate"));
        await strandedPending(venue(), tabId, 2000);
        return { tabId, second };
      },
      "order.payment_in_flight",
    ],
    [
      "the reopened bill, reopened since the day began, holds a dish the kitchen was never asked to make",
      async () => {
        const { at } = await nextDayClose();
        return heldOnReopened({ app: venue().appAt(clockAt(at.getTime())) });
      },
      "bill.dish_not_made",
    ],
  ])("is not issued while %s, and nothing is written", async (_, setUp, code) => {
    const { tabId, second } = await setUp();
    const before = everythingFiled();

    await expect(issueAtDayClose(second)).rejects.toMatchObject({
      code,
      params: { workingOrderId: tabId },
    });

    expect(everythingFiled()).toEqual(before);
    expect(await statusOf(venue(), tabId)).toBe("open");
    expect(await statusOf(venue(), second)).toBe("open");
  });

  it("takes the reopened bill's dish on hold off it first", async () => {
    const { tabId, second } = await heldOnReopened();

    expect(await issueAtDayClose(second)).toMatchObject({ kind: "issued" });

    // €10.00 for the dish moved off, €20.00 for the one never sent.
    expect(await correctionsOf(tabId)).toMatchObject([{ total: -3000 }]);
    expect(venue().db.all(sql`select total from sales where working_order_id = ${second}`)).toEqual(
      [{ total: 1000 }],
    );
  });

  it("is refused to any other work done without a till", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);
    const second = await moveToNewBill(tabId);
    const { at } = await nextDayClose();

    await expect(
      inTx(venue(), (tx) =>
        closeReopenedSourcesFirst(
          tx,
          depsAt(at),
          { ...venue().cfg, origin: jobOrigin("dashboard") },
          second,
          { personId: null },
        ),
      ),
    ).rejects.toMatchObject({ code: "bill.reopened", params: { workingOrderId: tabId } });
  });
});
