// Column names miss unfamiliar actor names and people inside JSON. The download tests check the rows.
import * as schema from "@waitron/db/schema/venue-service.js";
import { is } from "drizzle-orm";
import { SQLiteTable, getTableConfig } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";

const READ: string[] = [
  "department_transfer_requests.resolved_by",
  "department_transfer_requests.sender_id",
];

it("classifies each venue-service actor column once", () => {
  const actors = Object.values(schema).flatMap((table) => {
    if (!is(table, SQLiteTable)) return [];
    const { name, columns } = getTableConfig(table);
    return columns
      .filter(({ name }) =>
        /(^|_)(person_id|person|by|operator_id|actor_id|sender_id)$|^(credited_to|owner_id|editor_id)$/.test(
          name,
        ),
      )
      .map((column) => name + "." + column.name);
  });
  expect(actors.sort()).toEqual([...READ].sort());
});
