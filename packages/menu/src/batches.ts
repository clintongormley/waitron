import { sql, type SQL } from "drizzle-orm";

/** Rows or ids one statement carries at most. A statement binds at most 32,766 values
 * (`SQL_VARIABLE_LIMIT` in `@waitron/store`), so 1,000 rows fit a table of 32 columns or fewer. */
export const BATCH_SIZE = 1000;

export function batches<T>(items: readonly T[], size: number = BATCH_SIZE): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += size)
    result.push(items.slice(start, start + size));
  return result;
}

/** `values` bound as one JSON value, for `inArray`: one statement whatever their number. */
export function oneBoundList(values: readonly string[]): SQL {
  return sql`(select value from json_each(${JSON.stringify(values)}))`;
}

export function groupBy<T>(
  values: readonly T[],
  keyOf: (value: T) => string | null,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const key = keyOf(value);
    if (key === null) continue;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [value]);
    else group.push(value);
  }
  return groups;
}
