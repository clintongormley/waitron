import { foreignKey, index } from "drizzle-orm/sqlite-core";
import { id, table } from "./columns.js";
import { workingOrders } from "./orders.js";
import { sales } from "./sales.js";

/** The bill held here that a sale the old box handed back was sold on, or that a correction it handed
 * back closed. */
export const returnedSaleBills = table(
  "returned_sale_bills",
  {
    saleId: id("sale_id").primaryKey(),
    workingOrderId: id("working_order_id").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "returned_sale_bills_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "returned_sale_bills_working_order_fk",
    }).onDelete("restrict"),
    index("returned_sale_bills_working_order_idx").on(t.workingOrderId),
  ],
);
