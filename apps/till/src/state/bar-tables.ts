import type { TableParty } from "../api/floor-api.js";
import type { DraftSync } from "./draft-sync.js";
/** The bill whose draft this device holds or has just released (D4): how many lines its store
 * holds, and whether someone else now edits the bill (`edit.editorId` set and not this person). */
export interface LocalBill {
  partyId: string | null;
  tableId: string;
  billId: string | null;
  lines: number;
  takenByOther: boolean;
}

export interface ReleasedBill {
  personId: string;
  bill: LocalBill;
  savedBefore?: number;
}

/** A bill this device holds or released: its store's lines, and whether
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

/** D4: a local bill's lines count, never its store's lock. */
const localUnsent = (bill: LocalBill): boolean => bill.lines > 0 && !bill.takenByOther;

/**
 * The bill a table opens — of the party's bills holding `personId`'s unsent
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
