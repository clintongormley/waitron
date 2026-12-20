import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { billReopenings, sales, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { unansweredCopiedBillRefusal } from "./copied-bill-mark.js";
import { reopenBills, setupReopenVenue, type ReopenVenue } from "./testing/reopened-bill-venue.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// One refund window, PR 2b: a bill reopened when a restore marks it keeps asking "Has this table
// paid?", and its close waits for the answer.
let current: ReopenVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await setupReopenVenue(db);
  },
});

const { add, close, print, reopen, run, taken } = reopenBills(() => current);
const venue = () => current.spec.venue;

const salesCount = () =>
  venue().db.all<{ n: number }>(sql`select count(*) as n from ${sales}`)[0]!.n;

it("refuses to close an edited reopened bill a restore marked until the question is answered", async () => {
  const { billId } = await taken("Rice pot");
  const receiptId = await print(billId);
  await reopen(billId);
  await add(billId, "House wine");
  await run((tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const filed = salesCount();

  await expect(close(billId)).rejects.toMatchObject({
    code: "copied_bill.unanswered",
    params: { workingOrderId: billId },
  });
  expect(salesCount()).toBe(filed);
  expect(await run((tx) => unansweredCopiedBillRefusal(tx, [billId]))).toMatchObject({
    code: "copied_bill.unanswered",
  });

  await run(async (tx) =>
    answerCopiedBill(
      tx,
      specDeps(current.spec),
      venue().cfg,
      billId,
      {
        answer: "normal",
        expectedRevision: await readOrderRevision(tx, billId),
        expectedEdit: await readBillEditState(tx, billId),
      },
      venue().operator.personId,
    ),
  );
  const [bill] = await run((tx) =>
    tx
      .select({ beforeRestore: workingOrders.beforeRestore })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  expect(bill!.beforeRestore).toBe(false);

  const { saleId } = await close(billId);

  expect(salesCount()).toBe(filed + 1);
  const [corrective] = await run((tx) =>
    tx
      .select({ correctsSaleId: sales.correctsSaleId, total: sales.total })
      .from(sales)
      .where(eq(sales.id, saleId!)),
  );
  expect(corrective).toEqual({ correctsSaleId: receiptId, total: 550 });
  const [reopening] = await run((tx) =>
    tx
      .select({ closedHow: billReopenings.closedHow })
      .from(billReopenings)
      .where(eq(billReopenings.workingOrderId, billId)),
  );
  expect(reopening).toEqual({ closedHow: "printed" });
});
