import { check, foreignKey, primaryKey } from "drizzle-orm/sqlite-core";
import { id, json, jsonShapeCheck, label, table } from "../columns.js";
import { sales } from "../sales.js";
import { handoverActivations } from "./activations.js";

type Figure = {
  method: string;
  amount: number;
  tip: number;
  outcome: "completed" | "failed" | null;
  at: string;
};

export const handoverPaymentDifferences = table(
  "handover_payment_differences",
  {
    operationId: id("operation_id").notNull(),
    saleId: id("sale_id").notNull(),
    differenceKey: label("difference_key").notNull(),
    oldBox: json<Figure[]>("old_box").notNull(),
    newBox: json<Figure[]>("new_box").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.operationId, t.saleId, t.differenceKey] }),
    foreignKey({
      columns: [t.operationId],
      foreignColumns: [handoverActivations.operationId],
      name: "handover_payment_differences_activation_fk",
    }),
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "handover_payment_differences_sale_fk",
    }),
    check("handover_payment_differences_old_box_ck", jsonShapeCheck(t.oldBox, "array")),
    check("handover_payment_differences_new_box_ck", jsonShapeCheck(t.newBox, "array")),
  ],
);
