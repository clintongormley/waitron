// Classifies actor columns by name. The behaviour test checks the contents of the download.
import { readFileSync, readdirSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookingTables, bookings } from "./schema/bookings.js";

const ACTOR_COLUMN =
  /(^|_)(person_id|person|by|operator_id|actor_id)$|^(credited_to|owner_id|editor_id)$/;

it("classifies every actor column of the Bookings migration schema", () => {
  const meta = new URL("../drizzle/meta/", import.meta.url);
  const newest = readdirSync(meta)
    .filter((name) => /^\d+_snapshot\.json$/.test(name))
    .sort()
    .at(-1)!;
  const snapshot = JSON.parse(readFileSync(new URL(newest, meta), "utf8")) as {
    tables: Record<string, { name: string; columns: Record<string, { name: string }> }>;
  };
  const actors = Object.values(snapshot.tables).flatMap(({ name, columns }) =>
    Object.values(columns)
      .filter((column) => ACTOR_COLUMN.test(column.name))
      .map((column) => `${name}.${column.name}`),
  );
  expect(actors.sort()).toEqual([
    "booking_advances.recorded_by",
    "bookings.answered_by",
    "bookings.chosen_by",
    "bookings.created_by",
  ]);
});

it("classifies every field of bookings", () => {
  const included = ["id", "created_at", "created_by", "answered_by"];
  const excluded = [
    "booking_date",
    "booking_time",
    "party_size",
    "contact_name",
    "contact_phone",
    "notes",
    "department_id",
    "business_day",
    "arrives_at",
    "until_at",
    "until_set",
    "chosen_by",
    "wanted_zone_id",
    "tab_id",
    "status",
    "source",
    "email",
    "language",
    "allergens",
    "open_ended",
    "asks",
    "asks_limit",
  ];
  const columns = getTableConfig(bookings).columns.map(({ name }) => name);
  expect(columns.sort()).toEqual([...included, ...excluded].sort());
});

it("classifies every field of booking_advances", () => {
  const included = ["id", "booking_id", "created_at", "recorded_by"];
  const excluded = ["advance_sale_id", "submission_id", "fingerprint"];
  const columns = getTableConfig(bookingAdvances).columns.map(({ name }) => name);
  expect(columns.sort()).toEqual([...included, ...excluded].sort());
});

it("keeps table assignments outside the staff download", () => {
  expect(getTableConfig(bookingTables).columns.map(({ name }) => name)).toEqual([
    "id",
    "booking_id",
    "table_id",
    "table_label",
    "position",
  ]);
});
