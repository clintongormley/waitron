import { compareDecimal, decimal, sumDecimals } from "@waitron/shared";
import { refundMaximum } from "@waitron/ui";
import type {
  CorrectiveDelivery,
  GiveBackLine,
  GiveBackPurpose,
  GiveBackRequest,
  GiveBackView,
  GiveBackWay,
} from "../api/give-back-types.js";

import type { AdjustmentReason } from "../api/payments-api.js";
import { typedMoney } from "../state/bill-payment.js";
import { sentNote } from "./bill-refund-ways.js";

export type Draft = {
  lineIds: string[];
  portionCounts: Record<string, number>;
  amount: string;
  extraOn: boolean;
  way: string;
  reasonId: string;
  note: string;
  outsideNote: string;
  /** Where staff chose to send the corrective full invoice; null for the way it goes anyway. */
  corrective: CorrectiveDelivery | null;
};
export type Field = "dishes" | "amount" | "reason" | "note";
export const blank = (): Draft => ({
  lineIds: [],
  portionCounts: {},
  amount: "",
  extraOn: false,
  way: "",
  reasonId: "",
  note: "",
  outsideNote: "",
  corrective: null,
});
export const PURPOSES: readonly GiveBackPurpose[] = ["dishes", "goodwill", "extra"];
export const AMOUNT_REFUSALS = new Set([
  "sale.correction_amount_invalid",
  "invoice_correction.money_short",
  "tender.refund_exceeds_payment",
  "tender.refund_exceeds_cancelled",
]);
/** Whether a refusal names the amount, so it is drawn under the amount field. */
export const amountRefusal = (refusal: { code: string; field?: string } | null): boolean =>
  refusal !== null &&
  (AMOUNT_REFUSALS.has(refusal.code) ||
    (refusal.code === "management.request_invalid" && refusal.field === "amount"));
/** A payment this device's profile does not take is held, as the preview refuses it. */
export const usable = (way: GiveBackWay) => way.reason === null && way.allowedHere;
/** The way that gives a booking's payment back by some means Waitron has no part in. */
export const OUTSIDE_WAITRON = "outside_waitron";
export const positive = (value: string) => compareDecimal(decimal(value), decimal("0")) > 0;
export function startOf(line: GiveBackLine, count?: number): string {
  if (count === undefined || line.portionAmounts === undefined) return line.left;
  const parts = sumDecimals(line.portionAmounts.slice(0, count).map(decimal));
  return compareDecimal(decimal(parts), decimal(line.left)) < 0 ? parts : line.left;
}

export function pickedTotal(
  lines: readonly GiveBackLine[],
  draft: Pick<Draft, "lineIds" | "portionCounts">,
): string {
  const selected = lines.filter((line) => draft.lineIds.includes(line.id));
  return sumDecimals(selected.map((line) => decimal(startOf(line, draft.portionCounts[line.id]))));
}

export function copyDraft(value: Draft): Draft {
  return { ...value, lineIds: [...value.lineIds], portionCounts: { ...value.portionCounts } };
}

/** For **Refund €3.00 · Tip** (`tipOnly`): the receipt's extra money is only the tips left on it. */
export function tipsOf(view: GiveBackView, tipOnly: boolean): GiveBackView {
  if (!tipOnly) return view;
  return {
    ...view,
    extraPaid: sumDecimals(view.ways.map((way) => decimal(way.tipLeft ?? "0.00"))),
  };
}

/** Whether the tip can be refunded now, so its window opens on it. */
export const tipReady = (view: GiveBackView, ways: readonly GiveBackWay[]): boolean =>
  view.choices.extra.available && ways.some(usable);

export function offeredWays(
  view: GiveBackView,
  purpose: GiveBackPurpose,
  takesCash: boolean,
  tipOnly: boolean,
): GiveBackWay[] {
  const ways = waysFor(view, purpose, takesCash);
  if (!tipOnly) return ways;
  return ways.flatMap((way) => (way.tipLeft ? [{ ...way, extraLeft: way.tipLeft }] : []));
}

function waysFor(view: GiveBackView, purpose: GiveBackPurpose, takesCash: boolean): GiveBackWay[] {
  const destinations = view.refundDestinations;
  if (!destinations)
    return view.ways.filter((way) => positive(purpose === "extra" ? way.extraLeft : way.moneyLeft));
  const offers = destinations[purpose];
  const rows = offers
    .filter((row) => takesCash || row.way !== "cash")
    .map((offer) => {
      const payment = view.ways.find((row) => row.way === offer.way);
      const extra = destinations.extra.find((row) => row.way === offer.way && row.available);
      return {
        way: offer.way,
        last4: payment?.last4 ?? null,
        manual: payment?.manual ?? false,
        pending: payment?.pending ?? false,
        moneyLeft: offer.maximum,
        tipLeft: purpose === "extra" ? offer.tipLeft : extra?.tipLeft,
        extraLeft: purpose === "extra" ? offer.maximum : (extra?.maximum ?? "0.00"),
        allowedHere: offer.available,
        reason: offer.reason,
      };
    });
  return rows;
}

export function exceedsOffer(amount: string | null, way: GiveBackWay | undefined): boolean {
  return (
    amount !== null &&
    way !== undefined &&
    compareDecimal(decimal(amount), decimal(way.moneyLeft)) > 0
  );
}

export function refundLimit(
  purpose: GiveBackPurpose | null,
  view: GiveBackView,
  draft: Draft,
  extraOffers: GiveBackWay[],
): { amount: string; forDishes: boolean } {
  if (purpose === "extra") {
    const amount = extraOffers
      .filter(usable)
      .reduce(
        (largest, payment) =>
          compareDecimal(decimal(payment.extraLeft), decimal(largest)) > 0
            ? payment.extraLeft
            : largest,
        "0.00",
      );
    return { amount, forDishes: false };
  }
  // Cash already counts the booking's money that Outside Waitron would give back.
  const ways = view.ways.filter(({ way }) => way !== OUTSIDE_WAITRON);
  const left = sumDecimals([
    decimal(view.returned ?? "0.00"),
    ...ways.map((way) => decimal(way.moneyLeft)),
  ]);
  if (purpose === "dishes" && Object.keys(draft.portionCounts).length > 0) {
    const picked = pickedTotal(view.lines, draft);
    if (compareDecimal(decimal(picked), decimal(left)) < 0)
      return { amount: picked, forDishes: true };
  }
  return { amount: left, forDishes: false };
}

/** A draft as staff would compare it: dishes in any order, an amount however it was typed. */
export function comparable(value: Draft) {
  return {
    lineIds: [...value.lineIds].sort(),
    portionCounts: Object.entries(value.portionCounts).sort(([a], [b]) => a.localeCompare(b)),
    amount: typedMoney(value.amount) ?? value.amount,
    extraOn: value.extraOn,
    way: value.way,
    reasonId: value.reasonId,
    note: value.note.trim(),
    outsideNote: value.outsideNote.trim(),
    corrective: value.corrective,
  };
}

export function tickDish(
  lines: readonly GiveBackLine[],
  draft: Draft,
  line: GiveBackLine,
  checked: boolean,
  amountTyped: boolean,
): Partial<Draft> {
  const others = draft.lineIds.filter((id) => id !== line.id);
  const lineIds = checked ? [...others, line.id] : others;
  const portionCounts = { ...draft.portionCounts };
  delete portionCounts[line.id];
  if (checked) {
    const count = line.portionAmounts?.length ?? (line.quantity === "1.000" ? 1 : 0);
    if (count > 0) portionCounts[line.id] = count;
  }
  const change = { lineIds, portionCounts };
  if (amountTyped) return change;
  return { ...change, amount: lineIds.length === 0 ? "" : pickedTotal(lines, change) };
}

/** `draft` without the dishes and portions of `before` that `now`, read later, does not offer. */
export function stillOffered(
  before: readonly GiveBackLine[],
  now: readonly GiveBackLine[],
  draft: Draft,
  amountTyped: boolean,
): Draft {
  let kept = copyDraft(draft);
  for (const line of before.filter(({ id }) => draft.lineIds.includes(id))) {
    const offered = now.find(({ id, available }) => id === line.id && available);
    const most = offered?.portionAmounts?.length;
    if (offered === undefined) kept = { ...kept, ...tickDish(now, kept, line, false, amountTyped) };
    else if (most !== undefined && kept.portionCounts[line.id]! > most)
      kept.portionCounts[line.id] = most;
  }
  return kept;
}

/** The reason and both notes as sent: the reason's own, and the one under Outside Waitron. */
export function reasonAndNotes(reasons: readonly AdjustmentReason[], draft: Draft) {
  const reason = reasons.find((row) => row.id === draft.reasonId)!;
  return {
    reasonId: reason.id,
    note: reason.noteRequired ? draft.note.trim() : null,
    ...sentNote(draft.way, draft.outsideNote),
  };
}

export function refundRequest(
  purpose: GiveBackPurpose,
  draft: Draft,
  extra: string,
  view: GiveBackView,
): GiveBackRequest {
  const { refundDestinations } = view;
  const cash =
    draft.way === "cash" && refundDestinations?.[purpose].find((row) => row.way === "cash");
  const amount = typedMoney(draft.amount)!;
  const cashAmount = cash && purpose !== "extra" ? refundMaximum(cash.maximum, amount) : amount;
  const { portionCounts } = draft;
  return {
    purpose,
    ...(purpose === "dishes" ? { lineIds: [...draft.lineIds] } : {}),
    ...(Object.keys(portionCounts).length === 0 ? {} : { portionCounts: { ...portionCounts } }),
    amount,
    ...(cashAmount !== amount && { cashAmount }),
    extra,
    way: draft.way,
    ...(cash && { cashInstead: true }),
  };
}

export function collectionRefusal(view: GiveBackView) {
  const [card] = view.ways;
  const choice = view.choices.goodwill;
  if (
    choice.available &&
    view.ways.length === 1 &&
    card &&
    card.way !== "cash" &&
    !card.manual &&
    usable(card) &&
    positive(card.moneyLeft)
  )
    return null;
  return choice.reason ?? card?.reason ?? { code: "cancel_item.refund_at_till" };
}
