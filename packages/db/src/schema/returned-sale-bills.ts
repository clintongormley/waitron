import { foreignKey, index } from "drizzle-orm/sqlite-core";
import { id, table } from "./columns.js";
import { nodes } from "./nodes.js";
import { workingOrders } from "./orders.js";
import { refunds } from "./refunds.js";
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

/** A refund the old box gave and handed back, and the refund found at the card provider that is the
 * same money. The old box's own row is not stored here, so `returnedRefundId` names no row, unless both
 * boxes completed the refund they held before the switch: then both ids are that refund's. */
export const returnedRefundMatches = table(
  "returned_refund_matches",
  {
    returnedRefundId: id("returned_refund_id").primaryKey(),
    nodeId: id("node_id").notNull(),
    refundId: id("refund_id").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.nodeId],
      foreignColumns: [nodes.id],
      name: "returned_refund_matches_node_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.refundId],
      foreignColumns: [refunds.id],
      name: "returned_refund_matches_refund_fk",
    }).onDelete("restrict"),
    index("returned_refund_matches_refund_idx").on(t.refundId),
  ],
);
