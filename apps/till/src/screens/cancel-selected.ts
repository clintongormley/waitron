import type { CancelDish, CancelWouldClose } from "../api/line-cancel-types.js";
import type { PartyBill } from "../api/floor-api.js";
import { codeMessage, isMoney } from "../i18n/codes.js";
import { refusedOnBill } from "../i18n/t.js";
import type { BillComposition } from "../state/bill-windows.js";
import {
  cancelLeft,
  selectedAnswers,
  type CancelAmounts,
  type CancelAnswers,
} from "../state/cancel-answers.js";
import { overBooking } from "../state/refusal-errors.js";
import type { SentRow } from "../state/sent-sections.js";
import type { Picks } from "../state/portion-selection.js";
import { otherBillRefused } from "../state/table-action-checks.js";

type Row = Omit<CancelDish, "expectedContext">;

export interface SelectedCancel {
  count: number;
  summary: string;
  dishes: CancelDish[];
  answers: CancelAnswers;
  done: () => void;
}

export interface CancelSelection {
  rows: Row[];
  count: number;
  summary: string;
  revision: number;
  current: () => boolean;
  settled: () => void;
  done: () => void;
}

export function selectedRows(rows: SentRow[], picks: Picks) {
  const left = new Set(picks);
  const chosen: Row[] = [];
  for (const row of rows) {
    const ids = row.slices
      .filter((s) => s.kind !== "cancelled_charged" && left.delete(s.row.lineId))
      .map((s) => s.row.lineId);
    if (ids.length) chosen.push({ lineId: ids[0]!, ...(ids.length > 1 ? { lineIds: ids } : {}) });
  }
  return left.size ? [] : chosen;
}

export async function readSelected(
  selection: CancelSelection,
  bill: BillComposition,
  signal: AbortSignal,
  amounts: (ids: string[]) => CancelAmounts | undefined,
) {
  const reads = await Promise.all(
    selection.rows.map(async (row) => {
      const consent = await bill.api.getCancellation(bill.partyId, row.lineId, {
        signal,
        lineIds: row.lineIds,
      });
      return { ...row, lineIds: row.lineIds, consent };
    }),
  );
  if (
    !reads.length ||
    reads.some(
      (row) =>
        row.consent.billId !== bill.billId ||
        row.consent.context.billStatus !== "open" ||
        row.consent.revision !== bill.revisions.expectedPartyRevision ||
        row.consent.billRevision !== selection.revision ||
        !cancelLeft(row),
    )
  )
    throw { code: "tab.cancel_context_changed" };
  const facts = reads.map((row) => ({
    ...row,
    lineIds: row.lineIds,
    wholeLine: true,
    refundAvailable: false,
    preparationStarted: false,
    ...(amounts(row.lineIds ?? [row.lineId]) ?? {
      price: undefined,
      discounts: [],
      setMenuDishes: new Map(),
    }),
  }));
  const selected: SelectedCancel = {
    count: selection.count,
    summary: selection.summary,
    done: selection.done,
    dishes: reads.map(({ consent, ...row }) => ({ ...row, expectedContext: consent.context })),
    answers: selectedAnswers(facts),
  };
  return { consent: reads[0]!.consent, selected };
}

/** What the sheet cancelling a dish of `billId` says of `error`, shown as `code`: under the label of
 * the bill it names when that is another ({@link otherBillRefused}). */
export function cancelSaid(
  error: unknown,
  code: string,
  billId: string,
  bills: readonly PartyBill[],
): string {
  const reason =
    code === "tab.free_item_with_dish" ? (error as { reason?: unknown }).reason : undefined;
  return refusedOnBill(
    otherBillRefused(error, billId, bills),
    codeMessage(code, undefined, overBooking(error) ?? { reason }),
  );
}

export function cancelRefusal(code: string, count?: number) {
  return count !== undefined && count > 1 && code === "tab.cancel_context_changed"
    ? ("cancel.many_changed" as const)
    : { code };
}

/** The bill's total before and after, when the box refused a cancel because it would close the
 * bill (`CancelWouldClose`). */
export function closingBill(error: unknown): CancelWouldClose["billTotal"] | null {
  const refused = error as Partial<CancelWouldClose> | undefined;
  const bill = refused?.billTotal;
  return refused?.code === "bill.cancel_would_close" && isMoney(bill?.before) && isMoney(bill.after)
    ? { before: bill.before, after: bill.after }
    : null;
}
