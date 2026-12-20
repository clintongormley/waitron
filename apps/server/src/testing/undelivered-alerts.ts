import { withTransaction } from "@waitron/db";
import { readUndeliveredInvoices, type UndeliveredInvoice } from "../alert-sources.js";
import type { BillVenue } from "./bill-venue.js";

/** What each of the dashboard's undelivered alerts for the sale says. */
export async function alertsOf(
  venue: Pick<BillVenue, "db">,
  saleId: string,
): Promise<UndeliveredInvoice["kind"][]> {
  const rows = await withTransaction(venue.db, (tx) =>
    readUndeliveredInvoices(tx, new Date(), { holdOn: () => null }),
  );
  return rows.filter(({ sale }) => sale.id === saleId).map(({ found }) => found.kind);
}

/** The ids of the sales the dashboard's undelivered alerts list. */
export async function undeliveredSaleIds(venue: Pick<BillVenue, "db">): Promise<string[]> {
  const rows = await withTransaction(venue.db, (tx) =>
    readUndeliveredInvoices(tx, new Date(), { holdOn: () => null }),
  );
  return rows.map(({ sale }) => sale.id);
}
