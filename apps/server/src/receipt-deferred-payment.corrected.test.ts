import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readPendingDiscounts } from "@waitron/adjustments";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readDeferredPayment } from "./receipt-deferred-payment.js";
import { layOutSaleReceipt } from "./receipt-print.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, send, takeContribution } from "./testing/bill-venue.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { printedLines } from "./testing/decode-ticket.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { billRevisionOf } from "./testing/split-after-print-fixture.js";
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
const { settled, ok, onAdvance, receipts } = dayCloseReopenedSteps(() => advanceVenue);

beforeEach(() => vi.setSystemTime(new Date("2027-01-12T12:00:00.000Z")));
afterEach(async () => {
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useRealTimers();
});

/** A 30.00 bill with 20.00 paid in cash and the other 10.00 left as a deferred payment. */
async function deferredTen() {
  const { tabId, partyId } = await seatedWith(venue(), "Octopus", "Croquettes");
  await takeContribution(venue(), tabId, "20.00");
  const kit = deferredCloseKit(venue(), "none");
  await kit.close(await kit.requestFor(tabId, "30.00", partyId));
  return tabId;
}

async function takenOff(billId: string, amount: string) {
  await onAdvance.reopen(billId);
  ok(await settled.billDiscount(billId, amount));
}

async function putBack(billId: string) {
  const [discount] = await inTx(venue(), (tx) => readPendingDiscounts(tx, [billId]));
  ok(
    await send(
      venue().app,
      venue().cookie,
      "DELETE",
      `/api/working-orders/${billId}/discounts/${discount!.id}`,
      {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue(), billId),
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      },
    ),
  );
}

/** The newest version of the bill's receipt: what it comes to, what it says is left to pay, and the
 * lines it prints. */
async function newest(billId: string) {
  const own = await receipts.ownSale(billId);
  const [sale] = venue().db.all<{ id: string; total: number }>(
    sql`select id, coalesce(restated_total, total) as total from sales
      where id = ${own} or corrects_sale_id = ${own} order by rowid desc limit 1`,
  );
  return inTx(venue(), async (tx) => ({
    total: sale!.total,
    owed: (await readDeferredPayment(tx, sale!.id))?.owed ?? null,
    lines: printedLines(
      await layOutSaleReceipt(
        venue().backend,
        tx,
        venue().cfg,
        sale!.id,
        false,
        { paperWidth: "80mm", resolution: "180dpi" },
        null,
      ),
    ).map((line) => line.replace(/\s+/gu, " ").trim()),
  }));
}

it("prints what was deferred on the first receipt", async () => {
  const { total, owed, lines } = await newest(await deferredTen());
  expect({ total, owed }).toEqual({ total: 3000, owed: "10.00" });
  expect(lines).toContain("Pendiente 10,00 €");
});

it.each([
  ["4.00", 2600, "6.00"],
  ["9.99", 2001, "0.01"],
  ["10.00", 2000, null],
  ["14.00", 1600, null],
])("prints what is still owed after %s came off", async (off, total, owed) => {
  const billId = await deferredTen();
  await takenOff(billId, off);
  await onAdvance.close(billId);
  const receipt = await newest(billId);
  expect({ total: receipt.total, owed: receipt.owed }).toEqual({ total, owed });
  expect(receipt.lines.filter((line) => line.startsWith("Pendiente"))).toEqual(
    owed === null ? [] : [`Pendiente ${owed.replace(".", ",")} €`],
  );
});

it("prints the whole 10.00 again once 14.00 came off, 4.00 went back and 10.00 was put back", async () => {
  const billId = await deferredTen();
  await takenOff(billId, "14.00");
  const cash = (await onAdvance.balance(billId)).payments.find(({ method }) => method === "cash")!;
  ok(await settled.refund(billId, cash.id, "4.00", { overpaid: true }));
  expect(await newest(billId)).toMatchObject({ total: 1600, owed: null });
  await onAdvance.reopen(billId);
  await putBack(billId);
  ok(await settled.billDiscount(billId, "4.00"));
  await onAdvance.close(billId);
  const { total, owed, lines } = await newest(billId);
  expect({ total, owed }).toEqual({ total: 2600, owed: "10.00" });
  expect(lines).toContain("Pendiente 10,00 €");
});

it("answers what was deferred for a receipt whose bill this box does not hold", async () => {
  const own = await receipts.ownSale(await deferredTen());
  const undone = new Error("undone");
  await expect(
    withTransaction(venue().db, async (tx) => {
      for (const { name } of tx.all<{ name: string }>(
        sql`select name from sqlite_master where type = 'trigger' and tbl_name = 'sales'`,
      ))
        tx.run(sql`drop trigger ${sql.identifier(name)}`);
      tx.run(sql`update sales set working_order_id = null where id = ${own}`);
      expect(await readDeferredPayment(tx, own)).toMatchObject({ owed: "10.00" });
      throw undone;
    }),
  ).rejects.toBe(undone);
});
