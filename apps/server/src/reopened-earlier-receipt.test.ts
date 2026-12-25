import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import {
  billRevisionOf,
  dishesOf,
  printBill,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";
import "./errors.js";

const DAY = 86_400_000;

let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionDayCloseVenue(db);
  },
});

afterEach(() => void vi.useRealTimers());

const venue = (): BillVenue => advanceVenue.venue;
const { settled, ok, printedUnpaid, moveToNewBill } = dayCloseReopenedSteps(() => advanceVenue);

interface Bill {
  partyId: string;
  tabId: string;
}

/** Runs `work` with every clock reading the day before today, then goes back to today. */
async function yesterday<T>(work: () => Promise<T>): Promise<T> {
  vi.setSystemTime(new Date(Date.now() - DAY));
  try {
    return await work();
  } finally {
    vi.useRealTimers();
  }
}

const reopen = async (billId: string) =>
  ok(await reopenInPlace(venue(), billId, { approver: settled.ADMIN_PIN() }));

const newDish = () => ({ menuItemId: advanceVenue.offerFor("Small plate"), quantity: "1" });

const editOf = (billId: string) => inTx(venue(), (tx) => readBillEditState(tx, billId));

async function save({ partyId, tabId }: Bill, lines: object[]) {
  const edit = await editOf(tabId);
  return send(venue().app, venue().cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    billId: tabId,
    draftId: edit.draftId,
    revision: edit.draftRevision ?? 0,
    lines,
    expectedEdit: edit,
  });
}

const linesOf = (saved: Awaited<ReturnType<typeof save>>) =>
  (saved.json.draft as { lines: { id: string }[] }).lines;

/** Sends a new dish straight to the bill, with no basket. */
async function order({ partyId, tabId }: Bill, release: "fire" | "hold") {
  return send(venue().app, venue().cookie, "POST", `/api/parties/${partyId}/groups`, {
    billId: tabId,
    expectedEdit: await editOf(tabId),
    submissionId: randomUUID(),
    expectedPartyRevision: await partyRevisionOf(venue(), tabId),
    groups: [{ lines: [newDish()], release }],
  });
}

/** Sends the bill's basket, which holds `lineIds`. */
async function sendBasket({ partyId, tabId }: Bill, lineIds: string[]) {
  const edit = await editOf(tabId);
  return send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/parties/${partyId}/drafts/${edit.draftId}/submit`,
    {
      dining: "eat_in",
      submissionId: randomUUID(),
      draftRevision: edit.draftRevision,
      expectedEdit: edit,
      expectedPartyRevision: await partyRevisionOf(venue(), tabId),
      groups: [{ lineIds, release: "fire" }],
    },
  );
}

/** What a refused order must leave as it was. */
const written = ({ partyId, tabId }: Bill) =>
  venue().db.all(sql`select
    (select count(*) from working_order_lines where working_order_id = ${tabId}) as dishes,
    (select json_group_array(json_array(id, state, revision)) from order_drafts
      where bill_id = ${tabId}) as baskets,
    (select count(*) from order_draft_lines) as basketLines,
    (select count(*) from print_jobs) as jobs,
    (select json_array(editor_id, editor_version, revision) from working_orders
      where id = ${tabId}) as bill,
    (select revision from parties where id = ${partyId}) as party`);

async function expectRefused(bill: Bill, ask: () => ReturnType<typeof send>) {
  const before = written(bill);
  expect(await ask()).toMatchObject({
    status: 409,
    json: { code: "bill.reopened_away", params: { workingOrderId: bill.tabId } },
  });
  expect(written(bill)).toEqual(before);
}

/** A €30.00 bill printed yesterday, unpaid, and reopened today. */
async function reopenedToday() {
  const bill = await yesterday(printedUnpaid);
  await reopen(bill.tabId);
  return bill;
}

describe("a new dish on a reopened bill whose receipt is from an earlier day", () => {
  it("is refused when it is saved in the basket", async () => {
    const bill = await reopenedToday();
    await expectRefused(bill, () => save(bill, [newDish()]));
  });

  it("is refused when it is sent, now or on hold", async () => {
    const bill = await reopenedToday();
    await expectRefused(bill, () => order(bill, "fire"));
    await expectRefused(bill, () => order(bill, "hold"));
  });

  it("is refused when the basket was saved before the day changed, and can be taken out of it", async () => {
    const { bill, lines } = await yesterday(async () => {
      const bill = await printedUnpaid();
      await reopen(bill.tabId);
      const saved = await save(bill, [
        newDish(),
        { ...newDish(), menuItemId: advanceVenue.offerFor("Soup bowl") },
      ]);
      ok(saved);
      return { bill, lines: linesOf(saved) };
    });
    const [plate, soup] = lines.map(({ id }) => id);

    await expectRefused(bill, () => sendBasket(bill, [plate!, soup!]));
    await expectRefused(bill, () => save(bill, [...lines, newDish()]));

    const kept = await save(bill, [lines[0]!]);
    ok(kept);
    expect(linesOf(kept).map(({ id }) => id)).toEqual([plate]);
    ok(await save(bill, []));
  });

  it("is refused when the day close issued the receipt today, of a bill opened yesterday", async () => {
    const bill = await yesterday(() => seatedWith(venue(), "Octopus", "Croquettes"));
    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
    expect(
      venue().db.get(sql`select source from sales where working_order_id = ${bill.tabId}`),
    ).toEqual({ source: "business_day_close" });
    await reopen(bill.tabId);

    await expectRefused(bill, () => save(bill, [newDish()]));
    await expectRefused(bill, () => order(bill, "fire"));
  });

  it("is accepted on a bill opened yesterday whose receipt was printed today", async () => {
    const bill = await yesterday(() => seatedWith(venue(), "Octopus"));
    ok(await serve(venue(), bill, bill.tabId));
    ok(await printBill(venue(), bill, bill.tabId));
    await reopen(bill.tabId);

    const saved = await save(bill, [newDish()]);
    ok(saved);
    ok(await sendBasket(bill, [linesOf(saved)[0]!.id]));
    ok(await order(bill, "hold"));
  });

  it("is accepted on the new bill a dish of the reopened bill was moved to", async () => {
    const { partyId, tabId } = await reopenedToday();
    const bill = { partyId, tabId: await moveToNewBill(tabId) };

    ok(await save(bill, [newDish()]));
  });
});

describe("a reopened bill whose receipt is from an earlier day still lets staff", () => {
  it("cancel a dish, take money off one and move one off", async () => {
    const cancelled = await reopenedToday();
    ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, cancelled.tabId, 2, undefined, {
        closeConfirmed: true,
        reasonId: await inTx(venue(), cancelReasonId),
        approver: settled.ADMIN_PIN(),
      }),
    );

    const { tabId } = await reopenedToday();
    ok(await settled.discountDish(tabId, "Octopus", "9.50"));
    expect(await statusOf(venue(), await moveToNewBill(tabId))).toBe("open");
  });

  it("take back a dish on hold, then remove it from the basket", async () => {
    const bill = await yesterday(async () => {
      const bill = await printedUnpaid();
      await reopen(bill.tabId);
      ok(await order(bill, "hold"));
      return bill;
    });
    const [held] = (await dishesOf(venue(), bill.tabId)).slice(-1);
    const { app, cookie } = venue();

    const recalled = await send(
      app,
      cookie,
      "POST",
      `/api/parties/${bill.partyId}/bills/${bill.tabId}/recall`,
      {
        submissionId: randomUUID(),
        lineIds: [held!.id],
        expectedBillRevision: await billRevisionOf(venue(), bill.tabId),
        expectedPartyRevision: await partyRevisionOf(venue(), bill.tabId),
        expectedEdit: await editOf(bill.tabId),
        line: { ...newDish(), variantId: null, options: [], extras: [], note: held!.note },
      },
    );

    ok(recalled);
    expect((await dishesOf(venue(), bill.tabId)).map(({ id }) => id)).not.toContain(held!.id);
    await expectRefused(bill, () => sendBasket(bill, [recalled.json.recalledLineId as string]));
    ok(await save(bill, []));
  });
});
