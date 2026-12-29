import { workingOrders } from "@waitron/db";
import { jsonFile, type ModulePersonalData } from "@waitron/module";
import { asc, eq } from "drizzle-orm";
import { payments } from "./schema/payments.js";

export function paymentOwner({
  order,
  bookingId,
}: {
  order: number | null;
  bookingId: string | null;
}) {
  return bookingId === null ? { order } : { bookingId };
}

export const PAYMENTS_PERSONAL_DATA: ModulePersonalData = {
  files: ["payment-holds.json"],

  async prepare(tx, { personId }) {
    const rows = await tx
      .select({
        order: workingOrders.orderNumber,
        bookingId: payments.bookingId,
        decision: payments.holdOutcome,
        at: payments.holdDecidedAt,
      })
      .from(payments)
      .leftJoin(workingOrders, eq(workingOrders.id, payments.workingOrderId))
      .where(eq(payments.holdDecidedBy, personId))
      .orderBy(asc(payments.holdDecidedAt), asc(payments.id));

    const entries = rows.map((row) => ({
      ...paymentOwner(row),
      decision: row.decision,
      at: row.at,
    }));
    return async () => (entries.length === 0 ? [] : [jsonFile("payment-holds.json", { entries })]);
  },
};
