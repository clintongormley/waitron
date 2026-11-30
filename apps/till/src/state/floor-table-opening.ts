import type { TableState } from "../api/floor-api.js";
import { mergeMembersOf } from "./floor-today.js";

export interface TablesRead {
  number: number;
  startedAt: number;
}

/** The tables a seat holds: each one it named, with every member of that table's merge. */
export function seatedTables(tables: readonly TableState[], named: readonly string[]): string[] {
  const held = new Set<string>();
  for (const id of named) {
    held.add(id);
    const table = tables.find((each) => each.id === id);
    if (table === undefined) continue;
    for (const member of mergeMembersOf(tables, table)) held.add(member.id);
  }
  return [...held];
}
