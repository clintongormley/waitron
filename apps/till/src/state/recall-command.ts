import type { ReadOptions } from "../api/till-request.js";
import type { RecallAsk, RecalledLine } from "../api/drafts-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { sentDishRefusal, sentDishRefusalText } from "../i18n/sent-item-refusal.js";
import { errorText } from "../widgets/counter-error-message.js";
import {
  DRAFT_REFUSALS,
  resendUnanswered,
  type DraftRefused,
  type DraftSync,
} from "./draft-sync.js";
import { draftRefusalError } from "./refusal-errors.js";

export interface RecallCommandDeps {
  sync: Pick<DraftSync, "runCommand" | "partyId" | "billId">;
  api: {
    recallLine(
      partyId: string,
      billId: string,
      ask: RecallAsk,
      options?: ReadOptions,
    ): Promise<RecalledLine>;
  };
  /** The bill's and the party's revisions as the till last read them. */
  billRevision: () => number;
  partyRevision: () => number;
  /** False once the person who started the recall has signed out or left the bill. */
  live: () => boolean;
  noteRevisions: (answer: { revision: number; partyRevision: number }) => void;
  /** Reads the bill's sent dishes and the party's bills again. */
  reread: () => Promise<unknown>;
}

/** `unsaved`: New order could not be saved first, so nothing was sent. `failed`: no answer, or the
 * command could not start. */
export type RecallOutcome =
  { recalledLineId: string; reloaded: boolean } | DraftRefused | "unsaved" | "failed";

/**
 * Takes a sent row back into the bill's New order: saves New order, sends the recall (again under
 * the same submission id when no answer came), then reads the bill's dishes and the party's bills
 * again whatever the outcome, and beside that New order once the recall was sent, unless it is
 * refused as naming someone not signed in. Undefined once
 * {@link RecallCommandDeps.live} turns false: before the answer is taken, nothing is noted or read;
 * during the re-read, the result is dropped.
 */
export async function recallSentLine(
  deps: RecallCommandDeps,
  row: Pick<RecallAsk, "lineIds" | "line">,
): Promise<RecallOutcome | undefined> {
  const { sync, api, live } = deps;
  let reread: Promise<unknown> | undefined;
  const readAgain = () => (reread ??= deps.reread());
  const outcome = await sync.runCommand(async (state, options) => {
    const ask: RecallAsk = {
      lineIds: row.lineIds,
      line: row.line,
      expectedBillRevision: deps.billRevision(),
      expectedPartyRevision: deps.partyRevision(),
      expectedEdit: state.expectedEdit,
      submissionId: crypto.randomUUID(),
    };
    try {
      const recalled = await resendUnanswered(
        (signal) => api.recallLine(sync.partyId, sync.billId, ask, { signal }),
        options.signal,
        live,
      );
      const { revision, partyRevision } = recalled;
      if (live()) deps.noteRevisions({ revision, partyRevision });
      return recalled;
    } finally {
      if (live()) void readAgain();
    }
  });
  const result: RecallOutcome =
    typeof outcome === "object" && "applied" in outcome
      ? { recalledLineId: outcome.applied.recalledLineId, reloaded: outcome.reloaded }
      : outcome;
  if (live()) void readAgain();
  await reread;
  return live() ? result : undefined;
}

/** The screen's `recall-line` event; `settled` is called once, with undefined when the recall did
 * not run or its person signed out. */
export interface RecallLineDetail extends Pick<RecallAsk, "lineIds" | "line"> {
  dish: string;
  /** The dish's stored choices `line` leaves out because the till's menu no longer offers them. */
  goneChoices: string[];
  settled: (result: RecallResult | undefined) => void;
}

/** `cancelOnly`: the box will not take the dish back to New order however often it is asked, so
 * Cancel… is the sheet's only way left to change it. */
export type RecallResult =
  { recalledLineId: string } | { refused?: string; text: string; cancelOnly?: true };

/** The recalled line, or the words the sheet shows for why `dish` did not go back. The
 * out-of-date refusals say that what changed has been read again: by then New order and the bill
 * have been. */
export function recallResultOf(
  outcome: RecallOutcome,
  dish: string,
  goneChoices: readonly string[] = [],
): RecallResult {
  if (outcome === "unsaved") return { text: t("table.draft_save_failed") };
  if (outcome === "failed") return { text: t("table.error") };
  if ("recalledLineId" in outcome) return { recalledLineId: outcome.recalledLineId };
  const text = refusalText(outcome, dish, goneChoices);
  return cancelOnly(outcome)
    ? { refused: outcome.refused, text, cancelOnly: true }
    : { refused: outcome.refused, text };
}

const CANCEL_ONLY = new Set([
  "bill.payments_received",
  "line_recall.discounted",
  "line_recall.custom_item",
  "line_recall.set_menu_dish",
  "line_recall.cancelled_part",
]);

function cancelOnly({ refused, field }: DraftRefused): boolean {
  return (
    CANCEL_ONLY.has(refused) ||
    (refused === "management.request_invalid" && field === "line.options") ||
    sentDishRefusal(refused, "") !== undefined
  );
}

function refusalText(
  { refused, field, ownerName, stationName }: DraftRefused,
  dish: string,
  goneChoices: readonly string[],
): string {
  if (refused === "bill.payments_received") return fill(t("table.change_paid"), { dish });
  if (refused === "management.request_invalid" && field === "line.options")
    return choicesGoneText(dish, goneChoices);
  const sentDish = sentDishRefusal(refused, dish, stationName);
  if (sentDish !== undefined) return sentDishRefusalText(sentDish);
  if (DRAFT_REFUSALS.has(refused)) {
    const text = errorText(draftRefusalError({ refused, ownerName }), [], []);
    if (typeof text === "string") return text;
  }
  if (refused === "working_order.out_of_date" || refused === "party.out_of_date")
    return t("held.changed_elsewhere");
  return codeMessage(refused);
}

function choicesGoneText(dish: string, goneChoices: readonly string[]): string {
  if (goneChoices.length === 0) return fill(t("table.change_choice_gone_unknown"), { dish });
  if (goneChoices.length === 1)
    return fill(t("table.change_choice_gone"), { choice: goneChoices[0]!, dish });
  const choices = new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(goneChoices);
  return fill(t("table.change_choices_gone"), { choices, dish });
}
