import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readAccountantInvoices } from "./accountant-export.js";
import { provisionBillVenue, seatedWith, type BillVenue } from "./testing/bill-venue.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import "./errors.js";

let venue: BillVenue;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

describe("accountant workbook after a receipt is made a full invoice", () => {
  it("names the receipt on the credit's row and leaves the other rows as they were", async () => {
    const party = await seatedWith(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, party.tabId, { refundBeer: true });
    const correction = swap.beerRefund!.correction;
    const invoices = await readAccountantInvoices(suite.db, {
      saleIds: [
        swap.receipt.saleId,
        swap.credit.saleId,
        swap.fullInvoice.saleId,
        correction.saleId,
      ],
    });
    const link = (id: string) => {
      const found = invoices.find((invoice) => invoice.id === id)!;
      return {
        invoiceType: found.invoiceType,
        correctsSaleId: found.correctsSaleId,
        originalInvoiceNumber: found.originalInvoiceNumber,
      };
    };
    expect(link(swap.credit.saleId)).toEqual({
      invoiceType: "F2",
      correctsSaleId: swap.receipt.saleId,
      originalInvoiceNumber: swap.receipt.number,
    });
    expect(link(swap.receipt.saleId)).toEqual({
      invoiceType: "F2",
      correctsSaleId: null,
      originalInvoiceNumber: null,
    });
    expect(link(swap.fullInvoice.saleId)).toEqual({
      invoiceType: "F1",
      correctsSaleId: null,
      originalInvoiceNumber: null,
    });
    expect(link(correction.saleId)).toEqual({
      invoiceType: "restatement",
      correctsSaleId: swap.receipt.saleId,
      originalInvoiceNumber: swap.receipt.number,
    });
  });
});
