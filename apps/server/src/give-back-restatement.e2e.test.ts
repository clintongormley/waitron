import { describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { eq } from "drizzle-orm";
import type { GiveBackRequest } from "./give-back-plan.js";
import type { GiveBackView } from "./give-back-read.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask } from "./testing/full-invoice-give-back.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";

let venue: BillVenue;
let reasonId: string;
/** The administrator, holding every right, signed in on the first till. */
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
  },
});

/** A 9.00 receipt of three small beers at 3.00, paid in cash; its sale. */
async function nineEuroReceipt(): Promise<string> {
  const billId = await tabWith(venue, "Small beer", "Small beer", "Small beer");
  await fixture.payPart(venue, billId, { cash: "9.00" });
  return fixture.saleOf(venue, billId);
}

async function linesOf(saleId: string): Promise<GiveBackView["lines"]> {
  const read = await send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/give-back`);
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return (read.json as unknown as GiveBackView).lines;
}

/** Presses `request` on `saleId`, which must go through. */
async function gave(saleId: string, request: GiveBackRequest): Promise<void> {
  const body = await fixture.giveBackBody(venue, adminCookie, saleId, request, reasonId);
  const answer = await send(
    venue.app,
    adminCookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    body,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

describe("Give back on a receipt files a restatement while something is left to pay", () => {
  it("files a dish's 3.00 off a 9.00 receipt as an R5 by substitution naming the receipt", async () => {
    const saleId = await nineEuroReceipt();
    const [beer] = await linesOf(saleId);

    await gave(saleId, ask("dishes", "3.00", { lineIds: [beer!.id] }));

    expect(correctiveRecordsOf(venue.db, saleId)).toEqual([
      { type: "R5", by: "replacement", purpose: "corrective", customer: null, total: -300 },
    ]);
    const [corrective] = await venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId));
    const receipt = filedInvoiceOf(venue.db, saleId);
    const filed = filedInvoiceOf(venue.db, corrective!.id);
    expect(filed).toMatchObject({ correctionKind: "S", total: "6.00" });
    expect(filed.corrects).toEqual([
      { issuerTaxId: receipt.issuerTaxId, number: receipt.number, issuedOn: receipt.issuedOn },
    ]);
  });
});
