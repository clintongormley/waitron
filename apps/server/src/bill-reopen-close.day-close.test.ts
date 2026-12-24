import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { readVenueClock, tenders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { businessDayAt, businessDayBounds, jobOrigin } from "@waitron/shared";
import { closeAndDeliverReopenedBill, closeReopenedSourcesFirst } from "./bill-reopen-close.js";
import { closeOfDayConfig, issueBillAtClose, type CloseOfDayRule } from "./close-of-day.js";
import { lineIdOf, REASONS } from "./testing/adjustment-venue.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { cutDownOn } from "./testing/bill-discounts.js";
import {
  inTx,
  partyRevisionOf,
  seatedHeldWith,
  seatedWith,
  send,
  statusOf,
  strandedPending,
} from "./testing/bill-venue.js";
import { reasonIdOf } from "./testing/cancel-line.js";
import { storeCash } from "./testing/exactly-paid-fixture.js";
import { fullInvoice } from "./testing/full-invoice-give-back.js";
import { reopenedAdvanceSteps } from "./testing/reopened-advance-steps.js";
import { reopenedSettleSteps } from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { dishesOf, payInCash, printBill, serve } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { drawerJobs, useDepartmentPrinters } from "./testing/venue-printing.js";
import "./errors.js";

// The end of the day closing reopened bills, with no till and nobody there to ask.
let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    db.run(sql`update departments
      set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
  },
});

const venue = () => advanceVenue.venue;
const settled = settledBillSteps(venue);
const advances = advanceBills(() => advanceVenue);
const onAdvance = reopenedAdvanceSteps(() => advanceVenue);
const receipts = reopenedSettleSteps(() => ({
  venue: venue(),
  flan: advanceVenue.offerFor("Small plate"),
  patatas: advanceVenue.offerFor("Soup bowl"),
  printer1: "",
  printer2: "",
}));
const { ok } = receipts;

/** The rule and the time of a day close an hour into the business day after today's. */
async function nextDayClose(): Promise<{ rule: CloseOfDayRule; at: Date }> {
  const venueClock = await inTx(venue(), readVenueClock);
  const { endAt } = businessDayBounds(venueClock, businessDayAt(venueClock, new Date()));
  return {
    rule: { dayStartedAt: new Date(endAt), venueClock },
    at: new Date(Date.parse(endAt) + 3_600_000),
  };
}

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
  const { rule, at } = await nextDayClose();
  return inTx(venue(), (tx) =>
    issueBillAtClose(tx, depsAt(at), closeOfDayConfig(venue().cfg), billId, rule),
  );
}

const correctionsOf = async (billId: string) =>
  venue().db.all<{ id: string; total: number; leaves: number | null; source: string }>(
    sql`select id, total, restated_total as leaves, source from sales
      where corrects_sale_id = ${await receipts.ownSale(billId)} order by rowid`,
  );

async function onlyCorrection(billId: string): Promise<string> {
  const corrections = await correctionsOf(billId);
  expect(corrections).toHaveLength(1);
  return corrections[0]!.id;
}

const reopeningOf = (billId: string) =>
  venue().db.get<{ how: string | null; closedBy: string | null; at: string; filed: string | null }>(
    sql`select closed_how as how, closed_by as closedBy, reopened_at as at,
        corrective_sale_id as filed
      from bill_reopenings where working_order_id = ${billId} order by rowid desc limit 1`,
  )!;

const billOf = (billId: string) =>
  venue().db.get<{ status: string; settledAt: string | null }>(
    sql`select status, settled_at as settledAt from working_orders where id = ${billId}`,
  )!;

/** The last millisecond of the business day the bill was reopened in. */
async function endOfDayReopened(billId: string): Promise<string> {
  const { venueClock } = (await nextDayClose()).rule;
  const day = businessDayAt(venueClock, new Date(reopeningOf(billId).at));
  return new Date(Date.parse(businessDayBounds(venueClock, day).endAt) - 1).toISOString();
}

const everythingFiled = () =>
  venue().db.all(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records,
    (select count(*) from bill_reopenings where closed_at is null) as reopened,
    (select count(*) from order_drafts where state = 'open') as baskets,
    (select count(*) from print_jobs) as jobs,
    (select count(*) from invoice_deliveries) as deliveries`);

const reopen = (billId: string) => onAdvance.reopen(billId);

const partyOf = (billId: string) =>
  venue().db.get<{ id: string }>(
    sql`select party_id as id from working_orders where id = ${billId}`,
  )!.id;

/** A €30.00 table bill (Octopus, Croquettes), its receipt printed, not paid. */
async function printedUnpaid() {
  const party = await seatedWith(venue(), "Octopus", "Croquettes");
  ok(await serve(venue(), party, party.tabId));
  ok(await printBill(venue(), party, party.tabId));
  return party;
}

/** Moves the bill's line `lineNo` to a new bill of the same table; the new bill's id. */
async function moveToNewBill(billId: string, lineNo = 2): Promise<string> {
  const path = `/api/bills/${billId}/move-dishes`;
  const moved = await send(
    venue().app,
    venue().cookie,
    "POST",
    path,
    await observedBillActionBody(venue().db, path, {
      lineIds: [await lineIdOf(venue(), billId, lineNo)],
      toBillId: null,
      expectedPartyRevision: await partyRevisionOf(venue(), billId),
    }),
  );
  ok(moved);
  return moved.json.billId as string;
}

/** Takes every dish off the bill, onto another table's open bill. */
async function emptied(billId: string) {
  const other = await seatedWith(venue(), "Small beer");
  for (const { id } of await dishesOf(venue(), billId))
    venue().db.run(sql`update working_order_lines
      set working_order_id = ${other.tabId}, line_no = line_no + 100 where id = ${id}`);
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
    expect(
      venue().db.all(sql`select s.total, s.source, r.tipo_factura as type,
          r.tipo_rectificativa as kind
        from sales s join verifactu_records r on r.sale_id = s.id where s.id = ${filed}`),
    ).toEqual([{ total: -500, source: "business_day_close", type: "R1", kind: "S" }]);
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

  it("stays unpaid, with more paid than it comes to", async () => {
    const { tabId } = await printedUnpaid();
    await payInCash(venue(), tabId, "25.00");
    await settled.reopenedWithDiscount(tabId);

    await dayClose(tabId);

    expect(await correctionsOf(tabId)).toMatchObject([{ total: -950, leaves: 2050 }]);
    expect(billOf(tabId)).toEqual({ status: "placed", settledAt: null });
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

    expect(await correctionsOf(tabId)).toMatchObject([{ total: -3000 }]);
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
      "the reopened bill holds a dish the kitchen was never asked to make",
      async () => {
        const party = await seatedHeldWith(venue(), "Octopus", "Croquettes");
        ok(await printBill(venue(), party, party.tabId, true));
        await reopen(party.tabId);
        // Only the reopened bill keeps a held dish.
        const second = await moveToNewBill(party.tabId);
        const moved = await lineIdOf(venue(), second, 1);
        venue().db.run(sql`update ticket_items set fired_at = ${new Date().toISOString()}
          where working_order_line_id = ${moved}`);
        venue().db.run(sql`update working_order_lines set group_id = null where id = ${moved}`);
        return { tabId: party.tabId, second };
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
