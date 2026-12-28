import {
  capitaliseFirst,
  compareDecimal,
  decimal,
  disjunctionList,
  formatPercent,
  multiplyDecimal,
  negateDecimal,
  subtractDecimal,
} from "@waitron/shared";
import { EMPTY_REQUIRED, parseDecimalInput } from "@waitron/ui";
import { currentLocale, fill, refusedOnBill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { money, replacesSentence } from "./discount-check-words.js";
import { wholePortions } from "../widgets/dish-format.js";
import type { StringKey } from "../i18n/strings.js";
import type { AdjustmentChoice, AdjustTarget } from "./adjust-target.js";
import type { Adjusting } from "./bill-windows.js";
import type {
  AdjustmentAction,
  AdjustmentApproval,
  AdjustmentPreview,
  AdjustmentReason,
} from "../api/payments-api.js";

export type DiscountKind = "free" | "percent" | "amount";

/** What staff have chosen on the Discount sheet. */
export interface DiscountState {
  /** What the sheet was opened on: a dish, a row, an extra, a set menu, or the bill. */
  target: AdjustTarget;
  reason: AdjustmentReason;
  kind: DiscountKind;
  /** A priced extra of the dish chosen in its place; null for the dish and its extras. */
  extraId: string | null;
  /** How many of the dish; null leaves it at one portion. */
  count: string | null;
  value: string;
  note: string;
}

/** Where a refusal is shown: the reasons, few words, How much, or the reasons step's How many;
 * null keeps the step staff were at. */
export type RefusalStep = "reasons" | "few_words" | "how_much" | "how_many" | null;

export const TYPED_AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;
const QUICK_PERCENTS = [10, 20, 50];

const isBill = (target: AdjustTarget) => target.lineId === null;

/** The kinds `reason` allows on `target`, Free before % before €. On the bill Free is sent as a
 * 100% percentage, so it needs a reason allowing both. */
export function reasonKinds(reason: AdjustmentReason, target: AdjustTarget): DiscountKind[] {
  const allows = (...actions: AdjustmentAction[]) =>
    actions.every((action) => reason.actions.includes(action));
  return [
    ...((isBill(target) ? allows("comp", "discount_percent") : allows("comp"))
      ? (["free"] as const)
      : []),
    ...(allows("discount_percent") ? (["percent"] as const) : []),
    ...(allows("discount_amount") ? (["amount"] as const) : []),
  ];
}

/** The reasons offered on `target`: on a dish any reason that is not only a cancel, on the bill
 * any reason allowing one of its kinds. */
export function offeredReasons(
  reasons: readonly AdjustmentReason[],
  target: AdjustTarget,
): AdjustmentReason[] {
  return reasons.filter((reason) =>
    isBill(target)
      ? reasonKinds(reason, target).length > 0
      : reason.actions.some((action) => action !== "cancel"),
  );
}

/** What the discount acts on: the chosen extra, or the target. */
function covers(state: Pick<DiscountState, "target" | "extraId">): AdjustTarget {
  const { target, extraId } = state;
  if (extraId === null || isBill(target)) return target;
  return target.extras?.find((extra) => extra.lineId === extraId) ?? target;
}

/** What the discount acts on is several whole units, so How many is asked. */
export function partial(state: Pick<DiscountState, "target" | "extraId">): boolean {
  return covers(state).unitTotal != null;
}

/** How many of the dish: the one chosen, else one portion, as the Cancel sheet starts, since a
 * one-tap Free sends with no Undo. */
export function count(state: Pick<DiscountState, "count">): string {
  return state.count ?? "1";
}

/** How many of the dish its words name: the count chosen, or all of a dish of whole portions, even
 * one, so two identical rows are told apart; null for the bill, an extra, a set menu or a dish sold
 * by weight or measure, named bare. */
export function namedCount(
  state: Pick<DiscountState, "target" | "extraId" | "count">,
): string | null {
  if (partial(state)) return count(state);
  const covered = covers(state);
  return isBill(state.target) ||
    covered.extra === true ||
    covered.weighed === true ||
    covered.setMenu === true
    ? null
    : wholePortions(covered.quantity);
}

function action(state: DiscountState): Exclude<AdjustmentAction, "cancel"> {
  if (state.kind === "amount") return "discount_amount";
  if (state.kind === "percent" || isBill(state.target)) return "discount_percent";
  return "comp";
}

/** The most a discount can take: the chosen count of the dish, or all it covers. */
export function coveredAmount(state: DiscountState): string {
  const target = covers(state);
  if (!isBill(state.target) && partial(state))
    return compareDecimal(decimal(count(state)), decimal(target.quantity!)) === 0
      ? target.total
      : multiplyDecimal(decimal(target.unitTotal!), decimal(count(state)));
  return target.total;
}

/** The typed value in the form it is sent; left as typed when it is no amount. */
function typedNumber(value: string): string {
  const number = parseDecimalInput(value) ?? value.trim();
  return TYPED_AMOUNT.test(number) ? number.replace(/^0+(?=\d)/, "") : number;
}

/** The count's own check; null when it can be sent or none is asked. */
export function countError(state: DiscountState): string | null {
  if (isBill(state.target) || !partial(state)) return null;
  const chosen = count(state);
  return !/^[1-9]\d*$/.test(chosen) ||
    compareDecimal(decimal(chosen), decimal(state.target.quantity!)) > 0
    ? codeMessage("adjustment.quantity_invalid")
    : null;
}

/** The typed value's own check; null when it can be sent or Free asks none. */
export function valueError(state: DiscountState): string | null {
  if (state.kind === "free") return null;
  if (!state.value.trim()) return EMPTY_REQUIRED;
  const number = typedNumber(state.value);
  // Everything off is Free by another name, which only a reason offering Free allows. A
  // percentage that rounds to everything is left to the server's refusal of the same code.
  const withoutFree = !state.reason.actions.includes("comp");
  if (state.kind === "percent") {
    const percent = Number(number);
    if (!TYPED_AMOUNT.test(number) || percent <= 0 || percent > 100)
      return t("adjust.percent_invalid");
    return percent === 100 && withoutFree ? codeMessage("adjustment.free_not_allowed") : null;
  }
  if (!TYPED_AMOUNT.test(number) || Number(number) <= 0) return t("adjust.amount_invalid");
  if (countError(state) !== null) return null;
  const versus = compareDecimal(decimal(number), decimal(coveredAmount(state)));
  if (versus > 0) return fill(t("adjust.amount_too_large"), { total: money(coveredAmount(state)) });
  return versus === 0 && withoutFree ? codeMessage("adjustment.free_not_allowed") : null;
}

/** The choice the sheet asks the box about and then applies. */
export function discountChoice(state: DiscountState): AdjustmentChoice {
  const note = state.note.trim();
  const choice: AdjustmentChoice = {
    action: action(state),
    reasonId: state.reason.id,
    note: note === "" ? null : note,
  };
  if (!isBill(state.target)) {
    if (state.extraId !== null) choice.lineId = state.extraId;
    if (
      partial(state) &&
      compareDecimal(decimal(count(state)), decimal(state.target.quantity!)) < 0
    )
      choice.quantity = count(state);
  }
  const lineIds = covers(state).lineIds;
  if (lineIds !== undefined) choice.lineIds = [...lineIds];
  const typed = typedNumber(state.value);
  if (choice.action === "discount_percent")
    choice.percentBp = state.kind === "free" ? 10000 : Math.round(Number(typed) * 100);
  if (choice.action === "discount_amount") choice.amount = typed;
  return choice;
}

/** What the bill loses, or, when its set menus make its change differ, what it goes to. */
function billChange(preview: AdjustmentPreview): string {
  const { reduction, billTotal } = preview;
  if (takesOffItsReduction(preview))
    return fill(t("adjust.takes_off"), { amount: money(reduction) });
  if (compareDecimal(decimal(billTotal.before), decimal(billTotal.after)) === 0)
    return fill(t("adjust.bill_stays"), { total: money(billTotal.before) });
  return billGoes(preview);
}

/** The box's facts about a previewed choice: what the bill loses or goes to, the set menu's
 * discount it replaces, and the nearest amount the prices allow when it is not the one asked. */
export function previewFacts(
  choice: AdjustmentChoice,
  preview: AdjustmentPreview,
): { billChange: string; replaces: string | null; nearest: string | null } {
  return {
    billChange: billChange(preview),
    replaces: preview.replaces === undefined ? null : replacesSentence(preview.replaces),
    nearest:
      choice.amount !== undefined &&
      compareDecimal(decimal(choice.amount), decimal(preview.reduction)) !== 0
        ? fill(t("adjust.nearest"), {
            amount: money(preview.reduction),
            asked: money(choice.amount),
          })
        : null,
  };
}

/** Whose PIN the adjustment needs; a reason no longer listed gets the general sentence. */
export function approvalText(
  approval: AdjustmentApproval,
  reason: AdjustmentReason | undefined,
): string {
  switch (approval.by) {
    case "limit":
      return approval.limit.kind === "bill" && approval.limit.amount !== null
        ? fill(t("adjust.approval_bill_limit"), { limit: money(approval.limit.amount) })
        : reason === undefined
          ? t("adjust.approval_any")
          : fill(t("adjust.approval_reason"), { reason: reason.name });
    case "served":
      return t("adjust.approval_served");
  }
}

const KIND_WORDS: Record<DiscountKind, StringKey> = {
  free: "discount.kind_free",
  percent: "discount.kind_percent",
  amount: "discount.kind_amount",
};

/** The line under a reason: the kinds it offers here, and its limits. The limits are where a PIN
 * starts to be needed, not caps; a bill limit of 0 (Always) adds nothing. */
export function reasonWords(reason: AdjustmentReason, target: AdjustTarget): string {
  const locale = currentLocale();
  const kinds = reasonKinds(reason, target);
  const listed = disjunctionList(
    kinds.map((kind) => t(KIND_WORDS[kind])),
    locale,
  );
  const parts = [capitaliseFirst(listed, locale)];
  if (kinds.includes("percent") && reason.maxPercentBp !== null && reason.maxPercentBp < 10000)
    parts.push(
      fill(t("discount.percent_up_to"), {
        percent: formatPercent(reason.maxPercentBp / 100, locale),
      }),
    );
  if (reason.maxAmount !== null && Number(reason.maxAmount) > 0)
    parts.push(fill(t("discount.bill_limit"), { amount: money(reason.maxAmount) }));
  return parts.join(" · ");
}

/** Each What tile's label, and its price as a hint where another tile shares the label, so the
 * two are told apart on screen and when read out; otherwise no hint. */
export function whatTiles(target: AdjustTarget): { label: string; hint: string }[] {
  const labels = [t("comp.whole_dish"), ...(target.extras ?? []).map(({ name }) => name)];
  const uses = new Map<string, number>();
  for (const label of labels) uses.set(label, (uses.get(label) ?? 0) + 1);
  const totals = [target.total, ...(target.extras ?? []).map(({ total }) => total)];
  return labels.map((label, at) => ({
    label,
    hint: uses.get(label)! > 1 ? money(totals[at]!) : "",
  }));
}

/** A reason that finishes on the tap: it allows only Free, needs no note, and the dish offers no
 * extras to choose between (`target.extras`: those still charged and not already made free). Never
 * the bill. */
export function finishesOnTap(reason: AdjustmentReason, target: AdjustTarget): boolean {
  if (isBill(target) || reason.noteRequired || (target.extras ?? []).length > 0) return false;
  const kinds = reasonKinds(reason, target);
  return kinds.length === 1 && kinds[0] === "free";
}

/** The quick percentages at or under the reason's limit; a typed value may still pass it. */
export function quickPercents(reason: AdjustmentReason): number[] {
  const limit = reason.maxPercentBp;
  return QUICK_PERCENTS.filter((percent) => limit === null || percent * 100 <= limit);
}

/** The button's words, and what the box's preview says comes off once it is read, unless the
 * words already name that amount: a typed € amount the box takes off whole. */
export function buttonParts(
  state: DiscountState,
  preview: AdjustmentPreview | null,
): { words: string; off: string | null } {
  const typed = typedNumber(state.value);
  const off =
    state.kind === "percent"
      ? formatPercent(Number(typed) || 0, currentLocale(), 3)
      : money(TYPED_AMOUNT.test(typed) ? typed : "0");
  const covered = covers(state);
  const dish = covered.ownName ?? covered.name;
  const n = namedCount(state);
  const words = isBill(state.target)
    ? state.kind === "free"
      ? t("discount.make_bill_free")
      : fill(t("discount.take_off_bill"), { off })
    : state.kind === "free"
      ? n !== null
        ? fill(t("discount.make_free"), { n, dish })
        : fill(t("discount.make_one_free"), { dish })
      : n !== null
        ? fill(t("discount.take_off"), { off, n, dish })
        : fill(t("discount.take_off_one"), { off, dish });
  const named =
    state.kind === "amount" &&
    TYPED_AMOUNT.test(typed) &&
    preview !== null &&
    compareDecimal(decimal(typed), decimal(preview.reduction)) === 0;
  return {
    words,
    off: preview === null || named ? null : money(negateDecimal(decimal(preview.reduction))),
  };
}

/**
 * The muted lines above the button: the box's facts, and the bill's before and after when the
 * bill would reach zero or be fully paid. A plain "takes off" adds nothing to the button's amount.
 * `received` is what the bill has already taken; unknown, only a zero total counts as paid.
 */
export function factLines(
  choice: AdjustmentChoice,
  preview: AdjustmentPreview,
  received: string | null | undefined,
): string[] {
  const facts = previewFacts(choice, preview);
  const bill = !takesOffItsReduction(preview)
    ? facts.billChange
    : leavesNothingToPay(preview, received)
      ? billGoes(preview)
      : null;
  return [facts.replaces, facts.nearest, bill].filter((line): line is string => line !== null);
}

/** Whether the bill's new total falls by exactly what the preview takes off. */
function takesOffItsReduction({ reduction, billTotal: { before, after } }: AdjustmentPreview) {
  return compareDecimal(subtractDecimal(decimal(before), decimal(after)), decimal(reduction)) === 0;
}

export function billGoes({
  billTotal: { before, after },
}: {
  billTotal: { before: string; after: string };
}): string {
  return fill(t("adjust.bill_goes"), { before: money(before), after: money(after) });
}

/** Whether the bill would have nothing left to pay: its new total reaches zero, or `received`, what
 * it has already taken. */
export function leavesNothingToPay(
  preview: AdjustmentPreview,
  received: string | null | undefined,
): boolean {
  const after = decimal(preview.billTotal.after);
  return (
    compareDecimal(after, decimal("0")) <= 0 ||
    (received !== null && received !== undefined && compareDecimal(after, decimal(received)) <= 0)
  );
}

/** The muted lines above an extra's Cancel's danger button: `factLines`, with the bill's before and
 * after added where those leave the bill out. */
export function cancelStopLines(
  choice: AdjustmentChoice,
  preview: AdjustmentPreview,
  received: string | null | undefined,
): string[] {
  const lines = factLines(choice, preview, received);
  return takesOffItsReduction(preview) && !leavesNothingToPay(preview, received)
    ? [...lines, billGoes(preview)]
    : lines;
}

/**
 * Whether the Discount sheet's one-tap choice applies on the preview's return: only when the preview adds no fact:
 * the bill's new total stays above zero and above what it has already taken, with no set menu's
 * discount replaced and no nearest amount. `received` is what the bill has already taken; unknown,
 * it never applies at once.
 */
export function appliesAtOnce(
  choice: AdjustmentChoice,
  preview: AdjustmentPreview,
  received: string | null | undefined,
): boolean {
  return (
    received !== null && received !== undefined && factLines(choice, preview, received).length === 0
  );
}

/** The step a refusal is shown on, and its words, under the label of `bill` when it names one. */
export function refusalStep(
  code: string,
  context: {
    target: AdjustTarget;
    reason: AdjustmentReason | undefined;
    oneTap: boolean;
    bill?: string | undefined;
    booking?: Adjusting["refusalBooking"];
  },
): { step: RefusalStep; message: string } {
  const valueStep = context.oneTap ? "reasons" : "how_much";
  switch (code) {
    case "adjustment.note_required":
      return { step: "few_words", message: codeMessage(code) };
    case "adjustment.action_not_allowed":
    case "adjustment_reason.not_found":
      return { step: "reasons", message: codeMessage(code) };
    case "adjustment.exceeds_amount":
    case "adjustment.no_reduction":
    case "adjustment.free_not_allowed":
      return { step: valueStep, message: codeMessage(code) };
    case "adjustment.quantity_invalid":
    case "adjustment.weighed_partial":
      return {
        step: context.target.unitTotal != null ? "how_many" : null,
        message: codeMessage(code),
      };
    case "sale.total_exceeds_simplified_limit":
      return { step: valueStep, message: t("adjust.over_simplified_limit") };
    case "management.request_invalid":
      return { step: null, message: codeMessage("server.internal") };
    default:
      return {
        step: null,
        message: refusedOnBill(context.bill, codeMessage(code, undefined, context.booking)),
      };
  }
}
