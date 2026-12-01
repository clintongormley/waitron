import { sql } from "drizzle-orm";
import { check, foreignKey, index } from "drizzle-orm/sqlite-core";
import { persons } from "../identity/persons.js";
import { products } from "../menus.js";
import { day, id, newId, rate, table, tsString } from "../columns.js";

/**
 * A manager's record that a product's takeaway VAT rate was wrong from `starts_on`, for the
 * accountant; nothing filed is changed. `recorded_at` is spelled as `toISOString()` so it compares
 * as text with `sales.issued_at`.
 */
export const takeawayVatCorrections = table(
  "takeaway_vat_corrections",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    recordingId: id("recording_id").notNull(),
    productId: id("product_id").notNull(),
    startsOn: day("starts_on").notNull(),
    rate: rate("rate").notNull(),
    recordedOn: day("recorded_on").notNull(),
    recordedAt: tsString("recorded_at").notNull(),
    recordedBy: id("recorded_by").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.productId],
      foreignColumns: [products.id],
      name: "takeaway_vat_corrections_product_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.recordedBy],
      foreignColumns: [persons.id],
      name: "takeaway_vat_corrections_recorded_by_fk",
    }).onDelete("restrict"),
    check("takeaway_vat_corrections_rate_ck", sql`${t.rate} between 0 and 10000`),
    check("takeaway_vat_corrections_starts_on_ck", sql`${t.startsOn} < ${t.recordedOn}`),
    index("takeaway_vat_corrections_recorded_on_idx").on(t.recordedOn),
    index("takeaway_vat_corrections_product_recorded_at_idx").on(t.productId, t.recordedAt),
  ],
);
