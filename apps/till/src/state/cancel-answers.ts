import {
  compareDecimal,
  decimal,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import type { CancellationRead } from "../api/line-cancel-types.js";
import { trimQuantity, wholePortions } from "../widgets/dish-format.js";

export type CancelOutcome = "keep_charge" | "remove_charge";

export interface CancelItemChoice {
  lineId: string;
  quantity: string;
  outcome: CancelOutcome;
  consent: CancellationRead;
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
}

/** The dish or row a cancel is of, as the box last described it. */
type CancelSubject = Pick<CancelFacts, "lineId" | "lineIds" | "consent">;

type Started = { preparationStarted: boolean | null };
type Quantity = { quantity: string };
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

export interface CancelAnswerFacts extends CancelFacts {
  /** Staff already said, on the till, that the kitchen has started the dish. */
  preparationStarted: boolean;
}

export type CancelReasonNeed = "required" | "optional";

export interface CancelAnswer {
  reason: CancelReasonNeed;
  /** The answer's words key. */
  words: string;
  /** What the answer sends, before any reason. */
  choice: Omit<CancelItemChoice, "reasonId" | "note">;
}

export interface CancelAnswers {
  asksStarted: boolean;
  answers: CancelAnswer[];
  /** `cancelRemaining` of the facts. */
  remaining: string;
}

/** The answers Cancel… offers for one dish or one row, for the quantity chosen. */
export function cancelAnswers(facts: CancelAnswerFacts, draft: Quantity & Started): CancelAnswers {
  const answered = facts.preparationStarted ? true : draft.preparationStarted;
  const asks = cancelAsksPreparation(facts);
  const asksStarted = asks && answered === null;
  const remaining = cancelRemaining(facts);
  const quantity = cancelQuantityValue(draft.quantity);
  const known = { remaining };
  if (!cancellable(facts, remaining)) return { asksStarted, answers: [], ...known };
  const choice = (outcome: CancelOutcome, started: boolean | null) => ({
    lineId: facts.lineId,
    quantity,
    outcome,
    consent: facts.consent!,
    ...(asks && started !== null ? { preparationStarted: started } : {}),
  });
  return kitchenAnswers(
    choice,
    known,
    asksStarted,
    cancelStarted(facts, { preparationStarted: answered }),
    answered,
  );
}

export function selectedAnswers(rows: CancelAnswerFacts[]): CancelAnswers {
  const first = rows[0]!;
  const started = rows.some((row) => row.consent!.context.stage === "started");
  const fired = rows.map((row) => row.consent!.context.components.some((c) => c.firedAt !== null));
  const any = fired.some(Boolean);
  const result = kitchenAnswers(
    (outcome, preparationStarted) => ({
      lineId: first.lineId,
      quantity: cancelRemaining(first),
      consent: first.consent!,
      outcome,
      ...(preparationStarted === null ? {} : { preparationStarted }),
    }),
    { remaining: cancelRemaining(first) },
    any && !started,
    started,
    null,
  );
  if (!fired.every(Boolean))
    result.answers = result.answers.filter((a) => a.choice.outcome !== "keep_charge");
  return result;
}

function kitchenAnswers(
  choice: (outcome: CancelOutcome, started: boolean | null) => CancelAnswer["choice"],
  known: Pick<CancelAnswers, "remaining">,
  asksStarted: boolean,
  started: boolean,
  answered: boolean | null,
): CancelAnswers {
  const answers = dishAnswers(asksStarted, started, answered).map(
    ({ outcome, preparationStarted, words, reason }) => ({
      words,
      reason,
      choice: choice(outcome, preparationStarted),
    }),
  );
  return { asksStarted, ...known, answers };
}

type DishAnswer = Pick<CancelAnswer, "words" | "reason"> & {
  outcome: "remove_charge" | "keep_charge";
  preparationStarted: boolean | null;
};

export function dishAnswers(
  asksStarted: boolean,
  started: boolean,
  answered: boolean | null,
): DishAnswer[] {
  const startedCharge: DishAnswer = {
    words: "cancel.started_charge",
    reason: "optional",
    outcome: "keep_charge",
    preparationStarted: true,
  };
  const startedNoCharge: DishAnswer = {
    words: "cancel.started_no_charge",
    reason: "required",
    outcome: "remove_charge",
    preparationStarted: true,
  };
  if (started && !asksStarted) return [startedCharge, startedNoCharge];
  const remove: DishAnswer = {
    words: asksStarted ? "table.sent_not_started" : "cancel.off_bill",
    reason: "optional",
    outcome: "remove_charge",
    preparationStarted: asksStarted ? false : answered,
  };
  return asksStarted ? [remove, startedCharge, startedNoCharge] : [remove];
}
