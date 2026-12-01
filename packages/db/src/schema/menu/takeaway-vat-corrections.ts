import { sql } from "drizzle-orm";
import { check, foreignKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { persons } from "../identity/persons.js";
import { products } from "../menus.js";
import { count, day, id, newId, rate, table, tsString } from "../columns.js";

/**
 * `recorded_at` is spelled as `toISOString()`, so it compares as text with `sales.issued_at`.
 * `recording_seq` is the order recordings were saved in, one number shared by a recording's rows;
 * the box's clock can repeat or go back, so which of two recordings came first is never read from
 * `recorded_at`.
 */
export const takeawayVatCorrections = table(
  "takeaway_vat_corrections",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    recordingId: id("recording_id").notNull(),
    recordingSeq: count("recording_seq").notNull(),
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
    check("takeaway_vat_corrections_recording_seq_ck", sql`${t.recordingSeq} > 0`),
    check("takeaway_vat_corrections_rate_ck", sql`${t.rate} between 0 and 10000`),
    check("takeaway_vat_corrections_starts_on_ck", sql`${t.startsOn} < ${t.recordedOn}`),
    check(
      "takeaway_vat_corrections_starts_on_day_ck",
      sql`length(${t.startsOn}) = 10 and ${t.startsOn} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      "takeaway_vat_corrections_recorded_on_day_ck",
      sql`length(${t.recordedOn}) = 10 and ${t.recordedOn} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      "takeaway_vat_corrections_recorded_at_ck",
      sql`length(${t.recordedAt}) = 24 and ${t.recordedAt} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'`,
    ),
    index("takeaway_vat_corrections_recording_idx").on(t.recordingId),
    index("takeaway_vat_corrections_recorded_on_idx").on(t.recordedOn),
    index("takeaway_vat_corrections_recording_seq_idx").on(t.recordingSeq),
    uniqueIndex("takeaway_vat_corrections_product_recording_seq_key").on(
      t.productId,
      t.recordingSeq,
    ),
  ],
);
