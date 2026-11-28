import { expect, it } from "vitest";
import { sales, taxpayer, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { readReceiptPresentation } from "./receipt-presentation.js";
import { requireReceiptBytes } from "./receipt-print.js";
import { inTx, provisionBillVenue, tabWith, type BillVenue } from "./testing/bill-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    // A full invoice names the business's address.
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
  },
});

/** How many query-builder selects `step` makes from `sales` through its transaction; raw SQL and
 * relational queries are not counted. */
async function salesSelects(step: (tx: Transaction) => Promise<unknown>): Promise<number> {
  let count = 0;
  await inTx(venue, async (tx) => {
    const counting = new Proxy(tx, {
      get(target, key) {
        const value = Reflect.get(target, key, target) as unknown;
        if (typeof value !== "function") return value;
        if (key !== "select") return value.bind(target);
        return (...args: unknown[]) => {
          const builder = (value as (...a: unknown[]) => { from: (t: unknown) => unknown }).apply(
            target,
            args,
          );
          const from = builder.from.bind(builder);
          builder.from = (table: unknown) => {
            if (table === sales) count++;
            return from(table);
          };
          return builder;
        };
      },
    });
    await step(counting);
  });
  return count;
}

const cases = [
  {
    kind: "a full invoice",
    sale: async () => (await fixture.fullInvoice(venue, { cash: "37.00" })).saleId,
    counts: { presentation: 1, receiptBytes: 3, document: 2, findABill: 1 },
  },
  {
    kind: "a receipt",
    sale: async () => {
      const billId = await tabWith(venue, "Steak");
      await fixture.payPart(venue, billId, { cash: "25.00" });
      return fixture.saleOf(venue, billId);
    },
    counts: { presentation: 1, receiptBytes: 2, document: 2, findABill: 1 },
  },
];

it.each(cases.map((one) => [one.kind, one] as const))(
  "reads %s's sale for its letterhead only where its row is not already read",
  async (_kind, { sale, counts: expected }) => {
    const saleId = await sale();
    const ticket = await inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, saleId),
    );
    const counts = {
      presentation: await salesSelects((tx) =>
        readReceiptPresentation(tx, saleId, ticket.locale, false),
      ),
      receiptBytes: await salesSelects((tx) =>
        requireReceiptBytes(
          tx,
          venue.cfg,
          ticket,
          saleId,
          false,
          { paperWidth: "80mm", resolution: "203dpi" },
          null,
        ),
      ),
      document: await salesSelects((tx) =>
        readReceiptEmailDocument(venue.backend, tx, venue.cfg, saleId),
      ),
      findABill: await salesSelects((tx) =>
        readTransactionReceipt(venue.backend, tx, venue.cfg, saleId),
      ),
    };
    expect(counts).toEqual(expected);
  },
);
