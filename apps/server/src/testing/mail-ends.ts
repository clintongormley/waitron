import { desc, eq } from "drizzle-orm";
import { invoiceDeliveries, withTransaction } from "@waitron/db";
import { settleInvoiceEmail, startInvoiceEmail } from "../invoice-delivery.js";
import type { BillVenue } from "./bill-venue.js";

/** The mail worker's final report on the newest email of each of `saleIds`. */
export function mailEnds(
  venue: Pick<BillVenue, "db">,
  status: "sent" | "failed",
  ...saleIds: string[]
): Promise<void> {
  return withTransaction(venue.db, async (tx) => {
    for (const saleId of saleIds) {
      const [newest] = await tx
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, saleId))
        .orderBy(desc(invoiceDeliveries.generation));
      await startInvoiceEmail(tx, newest!.id);
      await settleInvoiceEmail(
        tx,
        newest!,
        1,
        status === "sent" ? { status } : { status, failureCode: "transport_failed" },
        new Date(),
        false,
      );
    }
  });
}
