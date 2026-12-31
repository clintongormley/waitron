import { eq, sql } from "drizzle-orm";
import { onTestFinished } from "vitest";
import {
  outgoingMail,
  persons,
  readVenueClock,
  saveSettings,
  settings,
  type Database,
} from "@waitron/db";
import { businessDayAt, businessDayBounds } from "@waitron/shared";
import type { CloseOfDayRule } from "../close-of-day.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "../daily-report-mail-settings.js";
import { outstandingBills } from "../overpaid-bills.js";
import { lineIdOf } from "./adjustment-venue.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./advance-bills.js";
import { observedBillActionBody } from "./bill-action-fixture.js";
import { inTx, partyRevisionOf, seatedWith, send, type BillVenue } from "./bill-venue.js";
import { reopenedAdvanceSteps } from "./reopened-advance-steps.js";
import { reopenedSettleSteps } from "./reopened-settle-venue.js";
import { settledBillSteps } from "./settled-bill-fixture.js";
import { dishesOf, printBill, serve } from "./split-after-print-fixture.js";

/** An advance venue whose first till prints receipts, with an address to email them from. */
export async function provisionDayCloseVenue(db: Database): Promise<AdvanceVenue> {
  const provisioned = await provisionAdvanceVenue(db);
  db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
    where name = 'Counter till'`);
  db.run(sql`update departments
    set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
  return provisioned;
}

/** For each time the day close closed the bill, the names of the dishes it took off. */
export const closedByBox = ({ db }: Pick<BillVenue, "db">, billId: string) =>
  db
    .all<{ detail: string }>(
      sql`select detail from order_events where kind = 'bill.closed' and from_order_id = ${billId}
        order by rowid`,
    )
    .map(({ detail }) =>
      (JSON.parse(detail) as { takenOff: { name: string }[] }).takenOff.map(({ name }) => name),
    );

/** The steps the suites of the day close's reopened bills share, on the venue `current()` answers. */
export function dayCloseReopenedSteps(current: () => AdvanceVenue) {
  const venue = () => current().venue;
  const settled = settledBillSteps(venue);
  const advances = advanceBills(current);
  const onAdvance = reopenedAdvanceSteps(current);
  const receipts = reopenedSettleSteps(() => ({
    venue: venue(),
    flan: current().offerFor("Small plate"),
    patatas: current().offerFor("Soup bowl"),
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

  const correctionsOf = async (billId: string) =>
    venue().db.all<{ id: string; total: number; leaves: number | null; source: string }>(
      sql`select id, total, restated_total as leaves, source from sales
        where corrects_sale_id = ${await receipts.ownSale(billId)} order by rowid`,
    );

  const reopeningOf = (billId: string) =>
    venue().db.get<{
      how: string | null;
      closedBy: string | null;
      at: string;
      filed: string | null;
    }>(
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
  async function printedUnpaid(service: "served" | "unserved" = "served") {
    const party = await seatedWith(venue(), "Octopus", "Croquettes");
    if (service === "served") ok(await serve(venue(), party, party.tabId));
    ok(await printBill(venue(), party, party.tabId, service === "unserved"));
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

  /** Moves the bill's line `lineNo` onto `toBillId`, another bill of its table. */
  async function moveDish(billId: string, toBillId: string, lineNo: number) {
    const path = `/api/bills/${billId}/move-dishes`;
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        path,
        await observedBillActionBody(venue().db, path, {
          lineIds: [await lineIdOf(venue(), billId, lineNo)],
          toBillId,
          expectedPartyRevision: await partyRevisionOf(venue(), billId),
        }),
      ),
    );
  }

  /** A table's €30.00 bill and its €10.00 bill, both paid, the smaller reopened first, and the other's
   * €10.00 Croquettes then moved to it: the day close takes the smaller first, and closes the other
   * on the way. */
  async function dishMovedBetweenPaidBills() {
    const { tabId: from } = await seatedWith(venue(), "Octopus", "Croquettes", "Croquettes");
    const to = await moveToNewBill(from, 3);
    const paymentId = await settled.pay(from, "cash", "30.00");
    await settled.pay(to, "cash", "10.00");
    await reopen(to);
    await reopen(from);
    await moveDish(from, to, 2);
    return { from, to, paymentId };
  }

  /** Takes every dish off the bill, onto another table's open bill; that bill's id. */
  async function emptied(billId: string) {
    const other = await seatedWith(venue(), "Small beer");
    for (const { id } of await dishesOf(venue(), billId))
      venue().db.run(sql`update working_order_lines
        set working_order_id = ${other.tabId}, line_no = line_no + 100 where id = ${id}`);
    return other.tabId;
  }

  /** Turns the daily report email on until the test ends; the emails queued. */
  async function dailyReportEmails(): Promise<() => Promise<number>> {
    const { db } = venue();
    const [recipient] = await db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    await inTx(venue(), (tx) =>
      saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
        doc: { enabled: true, recipientIds: [recipient!.id] },
        expectedRevision: 0,
        personId: null,
      }),
    );
    onTestFinished(async () => {
      await db.delete(settings).where(eq(settings.module, DAILY_REPORT_MAIL_SETTINGS.module));
      await db.delete(outgoingMail).where(eq(outgoingMail.kind, "daily_report"));
    });
    return () => db.$count(outgoingMail, eq(outgoingMail.kind, "daily_report"));
  }

  /** What the bill is listed as paid over, in cents, at {@link nextDayClose}. */
  async function listed(billId: string): Promise<number> {
    const { at } = await nextDayClose();
    const over = await inTx(venue(), async (tx) =>
      outstandingBills(tx, await readVenueClock(tx), at),
    );
    return over.find(({ bill }) => bill === billId)?.cents ?? 0;
  }

  return {
    dailyReportEmails,
    listed,
    closedByBox: (billId: string) => closedByBox(venue(), billId),
    settled,
    advances,
    onAdvance,
    receipts,
    ok,
    nextDayClose,
    correctionsOf,
    reopeningOf,
    billOf,
    endOfDayReopened,
    everythingFiled,
    reopen,
    partyOf,
    printedUnpaid,
    moveToNewBill,
    moveDish,
    dishMovedBetweenPaidBills,
    emptied,
  };
}
