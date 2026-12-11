import type { TableParty, TableState } from "../api/floor-api.js";
import type { DraftSync } from "./draft-sync.js";
import { FLOOR_JOIN_SEPARATOR } from "./floor-today.js";
import { groupTables } from "./table-signals.js";

export interface BarTable {
  tableId: string;
  name: string;
  unsent: boolean;
  current: boolean;
  /** The button goes back to the held bill rather than opening its table. */
  held: boolean;
}

/** The bill whose draft this device holds or has just released (D4): how many lines its store
 * holds, and whether someone else now edits the bill (`edit.editorId` set and not this person). */
export interface LocalBill {
  partyId: string | null;
  tableId: string;
  billId: string | null;
  lines: number;
  takenByOther: boolean;
}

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

/** The bill this device holds, and whether the order screen shows it. */
export type HeldBill = LocalBill & { onScreen: boolean };

/** D4: a local bill's lines count, never its store's lock. */
const localUnsent = (bill: LocalBill): boolean => bill.lines > 0 && !bill.takenByOther;

/** The party whose button stands for the held table: its own while the read lists it, else an open
 * party the read seats at the held table since. */
function heldPartyOf(held: HeldBill | null, tables: readonly TableState[]): string | null {
  if (held === null) return null;
  if (held.partyId !== null && tables.some((table) => table.party?.id === held.partyId))
    return held.partyId;
  const there = tables.find((table) => table.id === held.tableId)?.party;
  return there?.state === "open" ? there.id : null;
}

/** D13: while the order screen shows a table being opened, that table stands in for the held bill
 * unless the held bill is already its party's, or the same partyless table's. */
function shownBill(
  held: HeldBill | null,
  opening: BarLocal["opening"],
  tables: readonly TableState[],
): HeldBill | null {
  if (opening?.onScreen !== true) return held;
  const tableId = opening.tableId;
  // The party the read lists there, not the held bill's, which an open sets before it is done.
  const partyId = tables.find((table) => table.id === tableId)?.party?.id ?? null;
  const same =
    held !== null &&
    (partyId === null
      ? held.partyId === null && held.tableId === tableId
      : held.partyId === partyId);
  return same
    ? held
    : { partyId, tableId, billId: null, lines: 0, takenByOther: false, onScreen: true };
}

export interface BarLocal {
  held: HeldBill | null;
  /** Later records of one bill win over earlier ones. */
  released: readonly LocalBill[];
  /** The table being opened, and whether the order screen is still shown. */
  opening?: { tableId: string; onScreen: boolean };
}

/**
 * The tables a handheld's bar gives a button (D3, D4, D13): each open party where `personId` has
 * something unsent, and the party at the held table (its own, or one seated there since), or a held
 * table whose party the read does not list, while it is on screen, in `tables`' order.
 * Per bill the held answer wins, then a released one, then the floor read. A button opens the held
 * table only while the read seats its party there, so it never opens a table it does not name.
 */
export function barTables(
  tables: readonly TableState[],
  personId: string,
  local: BarLocal,
): BarTable[] {
  if (personId === "") return [];
  const held = shownBill(local.held, local.opening, tables);
  const heldPartyId = heldPartyOf(held, tables);
  // D13: a held party the read does not list yet still has its table on screen.
  const unlisted = held !== null && heldPartyId === null ? held : null;

  const unsentOf = (party: TableParty | null, mine: LocalBill | null): boolean => {
    const answers = new Map<string | null, boolean>();
    if (party !== null) {
      for (const draft of party.unsentDrafts) {
        answers.set(draft.billId, draft.ownerId === personId && draft.lineCount > 0);
      }
      for (const bill of local.released) {
        if (bill.partyId === party.id) answers.set(bill.billId, localUnsent(bill));
      }
    }
    if (mine !== null) answers.set(mine.billId, localUnsent(mine));
    return [...answers.values()].some(Boolean);
  };

  /** D9: a button goes back to the held bill when it names the held table, no other table is being
   * opened, and the read seats no other open party there. */
  const goesBack = (tableId: string): boolean => {
    const bill = local.held;
    if (bill === null || tableId !== bill.tableId) return false;
    if ((local.opening?.tableId ?? tableId) !== tableId) return false;
    const seated = tables.find((table) => table.id === tableId)?.party;
    return !(seated?.state === "open" && seated.id !== bill.partyId);
  };

  return groupTables<{ party: TableParty | null; here: HeldBill | null }>(
    tables,
    (table) => {
      if (unlisted?.tableId === table.id) {
        return { key: `table:${table.id}`, value: { party: null, here: unlisted } };
      }
      const party = table.party;
      if (party?.state === "open") {
        return { key: party.id, value: { party, here: heldPartyId === party.id ? held : null } };
      }
      return null;
    },
    FLOOR_JOIN_SEPARATOR,
  ).flatMap(({ value: { party, here }, table, name }) => {
    // A party seated at the held table since shares its place on screen, never its lines.
    const mine = party === null || here?.partyId === party.id ? here : null;
    const unsent = unsentOf(party, mine);
    const current = here?.onScreen === true;
    const seatsHeld =
      here !== null &&
      (party === null ||
        tables.some((each) => each.id === here.tableId && each.party?.id === party.id));
    const tableId = seatsHeld ? here.tableId : table.id;
    return unsent || current ? [{ tableId, name, unsent, current, held: goesBack(tableId) }] : [];
  });
}

/**
 * Slice 11, D5: the bill a bar button opens — of the party's bills holding `personId`'s unsent
 * dishes, the one saved last; a tie goes to the lower bill number, an unnumbered bill last. Each
 * `local` record of the party, oldest first, replaces its bill's read answer and counts as saved
 * after every read. `undefined` when no bill counts.
 */
export function barBillToOpen(
  party: TableParty,
  personId: string,
  local: readonly LocalBill[],
): string | undefined {
  // [tier, order]: a read's save time ranks below every local record, later records higher.
  const saved = new Map<string, readonly [number, number]>();
  const numbers = new Map<string, number>();
  for (const draft of party.unsentDrafts) {
    numbers.set(draft.billId, draft.billNumber ?? Number.POSITIVE_INFINITY);
    if (draft.ownerId === personId && draft.lineCount > 0) {
      saved.set(draft.billId, [0, Date.parse(draft.savedAt)]);
    }
  }
  local.forEach((bill, index) => {
    if (bill.partyId !== party.id || bill.billId === null) return;
    if (localUnsent(bill)) saved.set(bill.billId, [1, index]);
    else saved.delete(bill.billId);
  });
  const ranked = [...saved].map(([billId, [tier, order]]) => ({
    billId,
    tier,
    order,
    number: numbers.get(billId) ?? Number.POSITIVE_INFINITY,
  }));
  ranked.sort((a, b) => b.tier - a.tier || b.order - a.order || a.number - b.number);
  return ranked[0]?.billId;
}
