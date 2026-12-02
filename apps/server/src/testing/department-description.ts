import { sql } from "drizzle-orm";
import { onTestFinished } from "vitest";
import { filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import type { BillVenue } from "./bill-venue.js";

/** The description of each invoice record filed for `saleId`. */
export const filedDescriptions = (venue: Pick<BillVenue, "db" | "clock">, saleId: string) =>
  filedInvoicesOf(venue.db, saleId, venue.clock.now().instant).map((record) => record.description);

/** Sets the operation description of `saleId`'s receipt department until the test ends. */
export function describeDepartmentOf(
  venue: Pick<BillVenue, "db">,
  saleId: string,
  text: string,
): void {
  const department = sql`(select receipt_department_id from sales where id = ${saleId})`;
  const [{ was }] = venue.db.all<{ was: string | null }>(
    sql`select operation_description as was from departments where id = ${department}`,
  ) as [{ was: string | null }];
  venue.db.run(
    sql`update departments set operation_description = ${text} where id = ${department}`,
  );
  onTestFinished(() => {
    venue.db.run(
      sql`update departments set operation_description = ${was} where id = ${department}`,
    );
  });
}
