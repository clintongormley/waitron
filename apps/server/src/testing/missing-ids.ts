import { sql } from "drizzle-orm";
import type { Database } from "@waitron/db";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

export const rowsIn = (db: Database, table: string) =>
  db.all<Record<string, unknown>>(sql`select * from ${sql.identifier(table)}`);

/** Every value of a row in these tables of `target`, linked or not, holding the id of a row of
 * `source` that `target` lacks. It finds an id by its shape, in any column. */
export function missingIds(names: readonly string[], source: Database, target: Database): string[] {
  const idsIn = (db: Database) =>
    new Map(names.flatMap((name) => rowsIn(db, name).map((row) => [row.id, name] as const)));
  const from = idsIn(source);
  const held = idsIn(target);
  const found = new Set<string>();
  for (const name of names)
    for (const row of rowsIn(target, name))
      for (const [column, value] of Object.entries(row))
        for (const id of typeof value === "string" ? (value.match(UUID) ?? []) : [])
          if (from.has(id) && !held.has(id)) found.add(`${name}.${column} -> ${from.get(id)}`);
  return [...found].sort();
}
