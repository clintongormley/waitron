import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { adminTillCookie, chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import "./errors.js";

// A €120.00 tasting menu to Harbour Foods that took a €30.00 payment on account, made as a plain
// receipt, off: the full invoice comes to €90.00, and Change customer moves it to Lighthouse.
let advanceVenue: AdvanceVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    adminCookie = await inTx(advanceVenue.venue, (tx) => adminTillCookie(tx, advanceVenue.venue));
  },
});

const venue = () => advanceVenue.venue;
const { seated, advance, cash, restId } = advanceBills(() => advanceVenue);

/** The tasting menu's bill with `deposit` paid on account on a plain receipt, then set to be
 * invoiced to Harbour Foods. */
async function tastingMenuBill(deposit?: string): Promise<string> {
  const billId = await seated("Tasting menu");
  if (deposit !== undefined) await advance(billId, deposit);
  await chooseFullInvoice(venue(), billId);
  return billId;
}

/** Moves the full invoice `saleId` to Lighthouse; the new invoice's sale. */
async function moved(saleId: string): Promise<string> {
  const answer = await send(
    venue().app,
    adminCookie,
    "POST",
    `/api/transactions/${saleId}/customer-change`,
    { submissionId: randomUUID(), recipient: LIGHTHOUSE },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({ kind: "reissued" });
  return (answer.json as { invoice: { saleId: string } }).invoice.saleId;
}

/** The payments the paper of `saleId` lists, as method, amount and the refunds listed under each,
 * and its total. */
async function paperPayments(saleId: string) {
  const answer = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/transactions/${saleId}/receipt`,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  const paper = answer.json as {
    total: string;
    payments?: { method: string; amount: string; refunds: { amount: string }[] }[];
  };
  return {
    total: paper.total,
    payments: (paper.payments ?? []).map((line) => [
      line.method,
      line.amount,
      line.refunds.map((refund) => refund.amount),
    ]),
  };
}

describe("the paper of a full invoice that took a payment on account off, moved to another customer", () => {
  it("the new invoice lists only the €90.00 paid on the night, not the payment on account it takes off again", async () => {
    const billId = await tastingMenuBill("30.00");
    const paid = await cash(billId, "90.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const saleId = await restId(billId);

    const invoiceSaleId = await moved(saleId);

    expect(await paperPayments(invoiceSaleId)).toEqual({
      total: "90.00",
      payments: [["cash", "90.00", []]],
    });
    expect(await paperPayments(saleId)).toEqual({
      total: "90.00",
      payments: [["cash", "90.00", []]],
    });
  });
});
