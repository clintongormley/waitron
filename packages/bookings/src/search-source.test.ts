import { sql } from "drizzle-orm";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { expect, it } from "vitest";
import { BOOKINGS_SEARCH_SOURCE } from "./search-source.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });

const columnsOf = (table: string) =>
  suite.db
    .all<{ name: string }>(sql`select name from pragma_table_info(${table})`)
    .map(({ name }) => name);

it("its columns exist", () => {
  const { table, words, phones, order, places, department, deposits } = BOOKINGS_SEARCH_SOURCE;
  expect(columnsOf(table)).toEqual(
    expect.arrayContaining(["id", ...words, ...phones, order, department]),
  );
  expect(columnsOf(places.table)).toEqual(expect.arrayContaining([places.row, places.place]));
  expect(columnsOf(deposits.table)).toEqual(expect.arrayContaining([deposits.row, deposits.sale]));
});

it("never searches a booking's notes", () => {
  const { words, phones } = BOOKINGS_SEARCH_SOURCE;
  expect(columnsOf("bookings")).toContain("notes");
  expect([...words, ...phones]).not.toContain("notes");
});
