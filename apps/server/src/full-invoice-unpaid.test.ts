import { TORTE } from "./testing/venue-dessert.js";
import { inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { saleSettlements, taxpayer, tenders } from "@waitron/db";
import { makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { placedIssuedBill, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { balanceOf, invoiceOf, payInCash, printed } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

describe("a receipt made a full invoice before it is paid", () => {
  it("takes the rest of the bill's money onto the receipt, and the ticket names the full invoice, then its replacement", async () => {
    const party = await printed(venue, await seatedWith(venue, TORTE));
    await payInCash(venue, party.tabId, "5.00");
    const receipt = await invoiceOf(venue, party.tabId);
    const swap = await makeFullInvoice(venue.app, venue.cookie, receipt.id);

    expect((await balanceOf(venue, party.tabId)).json).toMatchObject({
      saleId: receipt.id,
      reissued: true,
      outstanding: "13.00",
    });
    await payInCash(venue, party.tabId, "13.00");

    const documents = [receipt.id, swap.creditSaleId, swap.invoiceSaleId];
    const paid = await inTx(venue, (tx) =>
      tx.select().from(tenders).where(inArray(tenders.saleId, documents)),
    );
    expect(paid.map((row) => [row.saleId, row.amount, row.billPaymentId !== null])).toEqual([
      [receipt.id, 500, true],
      [receipt.id, 1300, true],
    ]);
    const settled = await inTx(venue, (tx) =>
      tx.select().from(saleSettlements).where(inArray(saleSettlements.saleId, documents)),
    );
    expect(settled.map((row) => row.saleId)).toEqual([receipt.id]);
    const ticket = await send(venue.app, venue.cookie, "GET", `/api/sales/${party.tabId}`);
    expect(ticket.json.newestVersion).toEqual({
      saleId: swap.invoiceSaleId,
      number: expect.stringMatching(/^F\//u),
    });

    const replacement = await inTx(venue, (tx) =>
      insertCorrective(tx, swap.invoiceSaleId, { replaces: true }),
    );
    const replaced = await send(venue.app, venue.cookie, "GET", `/api/sales/${party.tabId}`);
    expect(replaced.json.newestVersion).toEqual({
      saleId: replacement,
      number: expect.stringMatching(/^FR\//u),
    });
  });

  it("owes no original of the receipt once it is paid", async () => {
    const jobsAfterPaying = async (swapped: boolean) => {
      const billId = await placedIssuedBill(venue, TORTE);
      const receipt = await invoiceOf(venue, billId);
      if (swapped) await makeFullInvoice(venue.app, venue.cookie, receipt.id);
      await payInCash(venue, billId, "18.00");
      const owed = await send(venue.app, venue.cookie, "POST", `/api/sales/${billId}/receipt`, {
        ifOwed: true,
      });
      expect(owed.status, JSON.stringify(owed.json)).toBe(200);
      return venue.db.all(sql`select id from print_jobs where sale_id = ${receipt.id}`).length;
    };

    expect(await jobsAfterPaying(false)).toBe(1);
    expect(await jobsAfterPaying(true)).toBe(0);
  });
});
