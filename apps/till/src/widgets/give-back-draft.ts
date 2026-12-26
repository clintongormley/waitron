import { compareDecimal, decimal, sumDecimals } from "@waitron/shared";
import type {
  CorrectiveDelivery,
  GiveBackLine,
  GiveBackPurpose,
  GiveBackRequest,
  GiveBackView,
  GiveBackWay,
} from "../api/give-back-types.js";

import { typedMoney } from "../state/bill-payment.js";

export type Draft = {
  lineIds: string[];
  portionCounts: Record<string, number>;
  amount: string;
  extraOn: boolean;
  way: string;
  reasonId: string;
  note: string;
  /** Where staff chose to send the corrective full invoice; null for the way it goes anyway. */
  corrective: CorrectiveDelivery | null;
};
export type Field = "dishes" | "amount" | "reason" | "note";
/** What Cancel and refund hands on: the window opens on A dish with the dishes
 * still owed on a cancel ticked, and sends the cancel ids so the cancel's approval covers what goes
 * back without a corrective (D9). */
export interface GiveBackFill {
  cancellationIds: string[];
  reasonId: string;
}
export const blank = (): Draft => ({
  lineIds: [],
  portionCounts: {},
  amount: "",
  extraOn: false,
  way: "",
  reasonId: "",
  note: "",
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
export const positive = (value: string) => compareDecimal(decimal(value), decimal("0")) > 0;
/** What ticking `line` starts the amount at: a cancel's money still owed, otherwise what is left. */
export function startOf(line: GiveBackLine, count?: number): string {
  if (line.cancelled !== null && positive(line.cancelled.owed)) return line.cancelled.owed;
  if (count === undefined || line.portionAmounts === undefined) return line.left;
  const parts = sumDecimals(line.portionAmounts.slice(0, count).map(decimal));
  return compareDecimal(decimal(parts), decimal(line.left)) < 0 ? parts : line.left;
}

export function refundsCancellationFirst(
  lines: readonly GiveBackLine[],
  lineIds: readonly string[],
) {
  return lines.some((line) => {
    const { cancelled } = line;
    return (
      lineIds.includes(line.id) &&
      cancelled !== null &&
      positive(cancelled.owed) &&
      compareDecimal(decimal(cancelled.quantity), decimal(line.quantity)) < 0 &&
      compareDecimal(decimal(cancelled.owed), decimal(line.left)) < 0
    );
  });
}

export function pickedTotal(
  lines: readonly GiveBackLine[],
  draft: Pick<Draft, "lineIds" | "portionCounts">,
): string {
  const selected = lines.filter((line) => draft.lineIds.includes(line.id));
  const cancelFirst = refundsCancellationFirst(selected, draft.lineIds);
  return sumDecimals(
    selected.map((line) =>
      decimal(
        cancelFirst
          ? (line.cancelled?.owed ?? "0.00")
          : startOf(line, draft.portionCounts[line.id]),
      ),
    ),
  );
}

export function copyDraft(value: Draft): Draft {
  return { ...value, lineIds: [...value.lineIds], portionCounts: { ...value.portionCounts } };
}

function depositCash(view: GiveBackView) {
  return (
    view.ways.find((row) => row.way === "cash" && positive(row.moneyLeft)) ??
    view.ways.find(
      (row) =>
        positive(row.moneyLeft) &&
        !row.pending &&
        (row.cashInstead?.available || row.cashInstead?.reason?.code === "drawer.no_printer"),
    )
  );
}

export function offeredWays(
  view: GiveBackView,
  purpose: GiveBackPurpose,
  takesCash: boolean,
): GiveBackWay[] {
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
        ...(payment?.cashInstead && { cashInstead: payment.cashInstead }),
        moneyLeft: offer.maximum,
        extraLeft: purpose === "extra" ? offer.maximum : (extra?.maximum ?? "0.00"),
        allowedHere: offer.available,
        reason: offer.reason,
      };
    });
  // Cash from an advance belongs to the earlier receipt and uses plain cash.
  if (takesCash && purpose !== "extra" && !offers.some((row) => row.way === "cash")) {
    const deposit = depositCash(view);
    if (deposit?.cashInstead)
      rows.unshift({
        ...deposit,
        way: "cash",
        extraLeft: "0.00",
        allowedHere: deposit.cashInstead.available,
        reason: deposit.cashInstead.reason,
      });
    else if (deposit) rows.unshift(deposit);
  }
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
  const left = sumDecimals(view.ways.map((way) => decimal(way.moneyLeft)));
  if (purpose === "dishes") {
    const cancelFirst = refundsCancellationFirst(view.lines, draft.lineIds);
    if (cancelFirst || Object.keys(draft.portionCounts).length > 0) {
      const picked = pickedTotal(view.lines, draft);
      if (compareDecimal(decimal(picked), decimal(left)) < 0)
        return { amount: picked, forDishes: !cancelFirst };
    }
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
  if (checked && line.cancelled === null) {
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

export function refundRequest(
  purpose: GiveBackPurpose,
  draft: Draft,
  extra: string,
  fill: GiveBackFill | null,
  filledLines: readonly string[],
  view: GiveBackView,
): GiveBackRequest {
  const { lines, refundDestinations } = view;
  const cash =
    draft.way === "cash" && refundDestinations?.[purpose].find((row) => row.way === "cash");
  const deposit =
    draft.way === "cash" && purpose !== "extra" && refundDestinations
      ? depositCash(view)
      : undefined;
  const amount = typedMoney(draft.amount)!;
  const plain =
    cash &&
    deposit?.way === "cash" &&
    deposit.moneyLeft === cash.maximum &&
    exceedsOffer(amount, deposit) &&
    view.ways.some((row) => row.cashInstead?.reason?.code === "invoice_correction.own_money_left");
  const card = !cash && deposit?.cashInstead?.available ? deposit.way : undefined;
  const portionCounts = refundsCancellationFirst(lines, draft.lineIds) ? {} : draft.portionCounts;
  const fromCancel =
    purpose === "dishes" &&
    fill !== null &&
    fill.cancellationIds.length > 0 &&
    filledLines.length > 0 &&
    draft.lineIds.length === filledLines.length &&
    draft.lineIds.every((id) => filledLines.includes(id))
      ? [...fill.cancellationIds]
      : undefined;
  return {
    purpose,
    ...(purpose === "dishes" ? { lineIds: [...draft.lineIds] } : {}),
    ...(Object.keys(portionCounts).length === 0 ? {} : { portionCounts: { ...portionCounts } }),
    amount,
    extra,
    way: card ?? draft.way,
    ...(((cash && !plain) || card) && { cashInstead: true }),
    ...(fromCancel === undefined ? {} : { fromCancel }),
  };
}

export function cancelledDishes(view: GiveBackView, fill: GiveBackFill) {
  const owed = view.lines.filter(
    (line) =>
      line.partOf === null &&
      line.available &&
      line.cancelled !== null &&
      positive(line.cancelled.owed) &&
      line.cancelIds.length > 0 &&
      line.cancelIds.every((id) => fill.cancellationIds.includes(id)),
  );
  return {
    lineIds: owed.map((line) => line.id),
    amount: owed.length === 0 ? "" : sumDecimals(owed.map((line) => decimal(line.cancelled!.owed))),
    reasonId: fill.reasonId,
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
