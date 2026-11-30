import type { TableState } from "../api/floor-api.js";
import type { BarTable, LocalBill } from "./bar-tables.js";
import type { DraftSync } from "./draft-sync.js";
import { mergeMembersOf } from "./floor-today.js";

/** A till draws no table buttons; one shared list, so the shell never sees a new one. */
export const NO_BAR_TABLES: readonly BarTable[] = Object.freeze([]);

export interface ReleasedBill {
  personId: string;
  bill: LocalBill;
  savedBefore?: number;
}

/** A bill this device holds or released for the bar: its store's lines, and whether
 * someone else now edits it. A failed save reloads the store from the box and keeps this device's
 * lines as the candidate. */
export function localBill(
  ids: Pick<LocalBill, "partyId" | "tableId" | "billId">,
  store: { readonly lines: readonly unknown[] } | null,
  sync: DraftSync | undefined,
): LocalBill {
  const editorId = sync?.edit?.editorId ?? null;
  return {
    ...ids,
    lines: (store?.lines.length ?? 0) || (sync?.candidate?.lines.length ?? 0),
    takenByOther: editorId !== null && editorId !== sync?.personId,
  };
}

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
