import {
  cancelRefundShare,
  compareDecimal,
  decimal,
  divideDecimal,
  multiplyDecimal,
  rowCancelRefund,
  subtractDecimal,
  sumDecimals,
  type Decimal,
  type PendingDiscountView,
} from "@waitron/shared";
import type { CancellationRead } from "../api/line-cancel-types.js";
import { discountedLineIds, inSetMenu } from "./recall-offer.js";
import { trimQuantity, wholePortions } from "../widgets/dish-format.js";

export type CancelOutcome = "keep_charge" | "remove_charge" | "refund";

export interface CancelItemChoice {
  lineId: string;
  quantity: string;
  outcome: CancelOutcome;
  consent: CancellationRead;
  /** The free items coming back with the bill's last paid dish, by line id. */
  withFree?: string[];
  preparationStarted?: boolean;
  reasonId?: string;
  note?: string;
}

/** What a cancel's choices depend on, besides what staff have chosen. */
export interface CancelFacts {
  lineId: string;
  /** Every portion line of the row the till shows as one, `lineId` among them, in `lineNo` order;
   * absent on a single line. */
  lineIds: readonly string[] | undefined;
  wholeLine: boolean;
  consent: CancellationRead | null;
  refundAvailable: boolean;
}

/** The dish or row a cancel is of, as the box last described it. */
type CancelSubject = Pick<CancelFacts, "lineId" | "lineIds" | "consent">;

type Started = { preparationStarted: boolean | null };
type Quantity = { quantity: string };
type Chosen = Quantity & { outcome: CancelOutcome | null };

/**
 * What a cancel of `quantity` refunds before any free item, as the server records it: for a row,
 * its first `quantity` portion refunds; for one line, its share of the line's filed value after
 * `cancelled`. None when the read gives no value.
 */
export function cancelRefundOf(
  read: CancellationRead,
  row: boolean,
  cancelled: Decimal,
  quantity: string,
): Decimal | undefined {
  if (row) return read.rowRefunds && rowCancelRefund(read.rowRefunds, quantity);
  return read.refundValue && cancelRefundShare(read.refundValue, cancelled, quantity);
}

export function cancelQuantityValue(value: string): string {
  return /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, "") : value;
}

export function consentKey(read: CancellationRead | null): string {
  if (read === null) return "";
  return JSON.stringify([
    read.billId,
    read.saleId,
    read.refundValue,
    read.rowRefunds,
    read.withFree,
    read.givenFree,
    read.revision,
    read.billRevision,
    read.context.billStatus,
    read.context.stage,
    [...read.context.components]
      .sort((a, b) => a.lineId.localeCompare(b.lineId))
      .map((row) => [
        row.lineId,
        row.id,
        row.state,
        row.firedAt,
        row.requestedAt,
        row.stationId,
        row.quantity,
        row.kitchenQuantity,
        row.servedQuantity,
        row.cancelledQuantity,
      ]),
  ]);
}

/** The dish components of the line, or of every portion of the row. */
export function cancelDishes(facts: CancelSubject) {
  const ids = facts.lineIds ?? [facts.lineId];
  return (facts.consent?.context.components ?? []).filter((component) =>
    ids.includes(component.lineId),
  );
}

function remainingOf(
  row: CancellationRead["context"]["components"][number],
  settled: boolean,
): Decimal {
  const left = subtractDecimal(decimal(row.quantity), decimal(row.cancelledQuantity));
  return settled ? subtractDecimal(left, decimal(row.servedQuantity)) : left;
}

function remainingIn(
  rows: readonly CancellationRead["context"]["components"][number][],
  settled: boolean,
): Decimal {
  return sumDecimals(rows.map((row) => remainingOf(row, settled)));
}

export function cancelRemaining(facts: CancelSubject): string {
  const rows = cancelDishes(facts);
  if (rows.length === 0) return decimal("0");
  return remainingIn(rows, facts.consent!.context.billStatus === "settled");
}

/** How many whole portions of the row are not yet cancelled; null for a dish sold by weight or
 * measure, or when none are left. */
export function cancelRowPortions(
  facts: CancelSubject & Pick<CancelFacts, "wholeLine">,
): string | null {
  if (facts.wholeLine) return null;
  return wholePortions(trimQuantity(remainingIn(cancelDishes(facts), false)));
}

/** Whether anything of the dish is left to cancel on a bill that can still change. */
function cancellable(facts: CancelSubject, remaining: string): boolean {
  const context = facts.consent?.context;
  return (
    context !== undefined &&
    context.billStatus !== "abandoned" &&
    compareDecimal(decimal(remaining), decimal("0")) > 0
  );
}

/** Whether anything of the dish or row is left to cancel on a bill that can still change. */
export function cancelLeft(facts: CancelSubject): boolean {
  return cancellable(facts, cancelRemaining(facts));
}

// Each `remaining` parameter is `cancelRemaining(facts)`, passed in by a caller that has it already.

export function cancelOptions(
  facts: CancelFacts,
  draft: Quantity & Started,
  remaining = cancelRemaining(facts),
): CancelOutcome[] {
  if (!cancellable(facts, remaining)) return [];
  if (cancelAsksPreparation(facts) && draft.preparationStarted === null) return [];
  if (facts.consent!.context.billStatus === "settled")
    return cancelCanRefund(facts) && !cancelFreeServed(facts, draft, remaining)
      ? ["keep_charge", "refund"]
      : ["keep_charge"];
  return cancelStarted(facts, draft) ? ["keep_charge", "remove_charge"] : ["remove_charge"];
}

/** A last paid dish whose own share is €0.00 still gives back the free items that come with it. */
export function cancelCanRefund(facts: CancelFacts): boolean {
  const value = facts.consent?.refundValue;
  return (
    facts.refundAvailable &&
    facts.consent?.givenFree !== true &&
    value !== undefined &&
    (facts.lineIds === undefined || facts.consent?.rowRefunds !== undefined) &&
    compareDecimal(decimal(value.quantity), decimal("0")) > 0 &&
    compareDecimal(
      sumDecimals([
        decimal(value.gross),
        ...(facts.consent?.withFree ?? []).map((item) => decimal(item.refundAmount)),
      ]),
      decimal("0"),
    ) > 0
  );
}

/** What a refund of the chosen quantity gives back, free items included; none for an invalid
 * quantity or a read with no filed value. */
export function cancelRefundTotal(
  facts: CancelFacts,
  draft: Chosen,
  remaining = cancelRemaining(facts),
): Decimal | undefined {
  if (facts.consent === null || !cancelQuantityValid(facts, draft, remaining)) return undefined;
  const own = cancelRefundOf(
    facts.consent,
    facts.lineIds !== undefined,
    sumDecimals(cancelDishes(facts).map((row) => decimal(row.cancelledQuantity))),
    cancelQuantityValue(draft.quantity),
  );
  if (own === undefined) return undefined;
  return sumDecimals([
    own,
    ...cancelFreeBack(facts, draft, remaining).map((item) => decimal(item.refundAmount)),
  ]);
}

/** Whether the cancel takes every portion the dish has left. */
export function cancelTakesAll(
  facts: CancelFacts,
  draft: Quantity,
  remaining = cancelRemaining(facts),
): boolean {
  return (
    cancelQuantityValid(facts, draft, remaining) &&
    compareDecimal(decimal(cancelQuantityValue(draft.quantity)), decimal(remaining)) === 0
  );
}

/** The free items that come back with this cancel: it refunds every portion the bill's last paid
 * dish has left. */
export function cancelFreeBack(
  facts: CancelFacts,
  draft: Chosen,
  remaining = cancelRemaining(facts),
): NonNullable<CancellationRead["withFree"]> {
  const free = facts.consent?.withFree ?? [];
  return free.length > 0 && draft.outcome === "refund" && cancelTakesAll(facts, draft, remaining)
    ? free
    : [];
}

/** Whether the cancel would have to bring back a free item already served, which cannot come
 * back, so it gives no money back. */
export function cancelFreeServed(
  facts: CancelFacts,
  draft: Quantity,
  remaining = cancelRemaining(facts),
): boolean {
  return (
    (facts.consent?.withFree ?? []).some((item) => item.served === true) &&
    cancelTakesAll(facts, draft, remaining)
  );
}

export function cancelAsksPreparation(facts: CancelFacts): boolean {
  return asksPreparation(facts.consent?.context);
}

export function asksPreparation(context?: CancellationRead["context"]): boolean {
  return (
    context?.stage === "not_started" &&
    context.components.some((component) => component.firedAt !== null)
  );
}

export function cancelStarted(facts: CancelFacts, draft: Started): boolean {
  return facts.consent?.context.stage === "started" || draft.preparationStarted === true;
}

export function cancelQuantityValid(
  facts: CancelFacts,
  draft: Quantity,
  remaining?: string,
): boolean {
  const quantity = cancelQuantityValue(draft.quantity);
  if (facts.wholeLine) return compareDecimal(decimal(quantity || "0"), decimal("0")) > 0;
  return (
    /^\d+$/.test(quantity) &&
    compareDecimal(decimal(quantity), decimal("0")) > 0 &&
    compareDecimal(decimal(quantity), decimal(remaining ?? cancelRemaining(facts))) <= 0
  );
}

/** What the bill holds for the dish, from the lines the till shows. */
export interface CancelPrice {
  /** Each line's total on the bill, extras included, by line id: a row's portions, or the one
   * line. */
  totals: Readonly<Record<string, string>>;
  /** The quantity a single line's total is for. */
  quantity: string;
}

export interface CancelAnswerFacts extends CancelFacts {
  /** Staff already said, on the till, that the kitchen has started the dish. */
  preparationStarted: boolean;
  price: CancelPrice | undefined;
  /** The bill's held discounts. */
  discounts: readonly Pick<PendingDiscountView, "lines" | "target">[];
  setMenuDishes: ReadonlyMap<string, unknown>;
}

/** What a cancel's amounts are worked out from; without it the answers show none. */
export type CancelAmounts = Pick<CancelAnswerFacts, "discounts" | "setMenuDishes"> & {
  price: CancelPrice;
};

export type CancelReasonNeed = "required" | "optional" | "none";

export interface CancelAnswer {
  /** The answer's words key. */
  words: string;
  /** The words key for what it does to the bill, where the answer's own words do not say. */
  does: string | null;
  /** What the bill loses, or the refund gives back; absent where the till cannot know it. */
  amount?: Decimal;
  reason: CancelReasonNeed;
  /** The free items that come back with a refund. */
  free?: NonNullable<CancellationRead["withFree"]>;
  /** What the answer sends, before any reason. */
  choice: Omit<CancelItemChoice, "reasonId" | "note">;
}

export interface CancelAnswers {
  /** "Has the kitchen started it?" applies: some of the dish has fired, the box says it has not
   * started and staff have not said. On an unpaid bill the answers carry it; on a paid one it is
   * asked first and `answers` stays empty until it is answered. */
  asksStarted: boolean;
  answers: CancelAnswer[];
  /** `cancelRemaining` of the facts. */
  remaining: string;
  /** `cancelFreeServed` of the facts and the quantity chosen. */
  freeServed: boolean;
}

/** The answers Cancel… offers for one dish or one row, for the quantity chosen. */
export function cancelAnswers(facts: CancelAnswerFacts, draft: Quantity & Started): CancelAnswers {
  const answered = facts.preparationStarted ? true : draft.preparationStarted;
  const asks = cancelAsksPreparation(facts);
  const asksStarted = asks && answered === null;
  const remaining = cancelRemaining(facts);
  const quantity = cancelQuantityValue(draft.quantity);
  const known = { remaining, freeServed: cancelFreeServed(facts, { quantity }, remaining) };
  if (!cancellable(facts, remaining)) return { asksStarted, answers: [], ...known };
  const choice = (outcome: CancelOutcome, started: boolean | null) => ({
    lineId: facts.lineId,
    quantity,
    outcome,
    consent: facts.consent!,
    ...(asks && started !== null ? { preparationStarted: started } : {}),
  });
  if (facts.consent!.context.billStatus === "settled") {
    if (asksStarted) return { asksStarted, answers: [], ...known };
    const answers: CancelAnswer[] = [
      {
        words: "cancel.paid_still_charge",
        does: null,
        reason: "optional",
        choice: choice("keep_charge", answered),
      },
    ];
    if (
      cancelOptions(facts, { quantity, preparationStarted: answered }, remaining).includes("refund")
    ) {
      const chosen = { quantity, outcome: "refund" as const };
      const free = cancelFreeBack(facts, chosen, remaining);
      const amount = cancelRefundTotal(facts, chosen, remaining);
      answers.push({
        words: "cancel_item.refund",
        does: null,
        ...(amount === undefined ? {} : { amount }),
        reason: "optional",
        ...(free.length > 0 ? { free } : {}),
        choice: {
          ...choice("refund", answered),
          ...(free.length > 0 ? { withFree: free.map((item) => item.lineId) } : {}),
        },
      });
    }
    return { asksStarted, answers, ...known };
  }
  return unpaidAnswers(
    choice,
    known,
    asksStarted,
    cancelStarted(facts, { preparationStarted: answered }),
    answered,
    billLoses(facts, quantity, remaining),
  );
}

export function selectedAnswers(rows: CancelAnswerFacts[]): CancelAnswers {
  const first = rows[0]!;
  const started = rows.some((row) => row.consent!.context.stage === "started");
  const fired = rows.map((row) => row.consent!.context.components.some((c) => c.firedAt !== null));
  const any = fired.some(Boolean);
  const reductions = rows.map((row) => {
    const left = cancelRemaining(row);
    return billLoses(row, trimQuantity(left), left);
  });
  const result = unpaidAnswers(
    (outcome, preparationStarted) => ({
      lineId: first.lineId,
      quantity: cancelRemaining(first),
      consent: first.consent!,
      outcome,
      ...(preparationStarted === null ? {} : { preparationStarted }),
    }),
    { remaining: cancelRemaining(first), freeServed: false },
    any && !started,
    started,
    null,
    reductions.every((n) => n !== undefined) ? sumDecimals(reductions) : undefined,
  );
  if (!fired.every(Boolean))
    result.answers = result.answers.filter((a) => a.choice.outcome !== "keep_charge");
  return result;
}

function unpaidAnswers(
  choice: (outcome: CancelOutcome, started: boolean | null) => CancelAnswer["choice"],
  known: Pick<CancelAnswers, "remaining" | "freeServed">,
  asksStarted: boolean,
  started: boolean,
  answered: boolean | null,
  loses: Decimal | undefined,
): CancelAnswers {
  const answers = dishAnswers(asksStarted, started, answered, loses).map(
    ({ outcome, preparationStarted, ...answer }) => ({
      ...answer,
      choice: choice(outcome, preparationStarted),
    }),
  );
  return { asksStarted, ...known, answers };
}

type DishAnswer = Pick<CancelAnswer, "words" | "does" | "amount" | "reason"> & {
  outcome: "remove_charge" | "keep_charge";
  preparationStarted: boolean | null;
};

export function dishAnswers(
  asksStarted: boolean,
  started: boolean,
  answered: boolean | null,
  loses?: Decimal,
): DishAnswer[] {
  const lost = loses === undefined ? {} : { amount: loses };
  const startedCharge: DishAnswer = {
    words: "cancel.started_charge",
    does: "cancel.started_charge_says",
    amount: decimal("0.00"),
    reason: "optional",
    outcome: "keep_charge",
    preparationStarted: true,
  };
  const startedNoCharge: DishAnswer = {
    words: "cancel.started_no_charge",
    does: "cancel.off_bill",
    ...lost,
    reason: "required",
    outcome: "remove_charge",
    preparationStarted: true,
  };
  if (started && !asksStarted) return [startedCharge, startedNoCharge];
  const remove: DishAnswer = {
    words: asksStarted ? "table.sent_not_started" : "cancel.off_bill",
    does: asksStarted ? "cancel.off_bill" : null,
    ...lost,
    reason: "none",
    outcome: "remove_charge",
    preparationStarted: asksStarted ? false : answered,
  };
  return asksStarted ? [remove, startedCharge, startedNoCharge] : [remove];
}

/**
 * What the bill loses when `quantity` of the dish comes off it: a row gives up its last portions
 * still left (`line-cancel.ts`'s `taken`); a single line its total, or its share when that is whole
 * cents. None where a discount, a set menu or rounding would make the box's sum differ.
 */
function billLoses(
  facts: CancelAnswerFacts,
  quantity: string,
  remaining: string,
): Decimal | undefined {
  const price = facts.price;
  if (price === undefined || !cancelQuantityValid(facts, { quantity }, remaining)) return undefined;
  const ids = facts.lineIds ?? [facts.lineId];
  const discounted = discountedLineIds(facts.discounts);
  if (
    ids.some((id) => discounted.has(id)) ||
    inSetMenu(
      ids.map((id) => ({ id })),
      facts.setMenuDishes,
    ) ||
    facts.discounts.some(({ target }) => target.kind === "bill")
  )
    return undefined;
  const totalOf = (id: string) => price.totals[id];
  if (facts.lineIds !== undefined) {
    const settled = facts.consent!.context.billStatus === "settled";
    const open = new Set(
      cancelDishes(facts)
        .filter((row) => compareDecimal(remainingOf(row, settled), decimal("0")) > 0)
        .map((row) => row.lineId),
    );
    const left = facts.lineIds.filter((id) => open.has(id));
    const taken = left.slice(left.length - Number(quantity)).map(totalOf);
    if (taken.some((total) => total === undefined)) return undefined;
    return sumDecimals(taken.map((total) => decimal(total!)));
  }
  const total = totalOf(facts.lineId);
  if (total === undefined) return undefined;
  if (compareDecimal(decimal(quantity), decimal(price.quantity)) === 0) return decimal(total);
  const product = multiplyDecimal(decimal(total), decimal(quantity));
  const share = divideDecimal(product, decimal(price.quantity), 2);
  return compareDecimal(multiplyDecimal(share, decimal(price.quantity)), product) === 0
    ? share
    : undefined;
}
