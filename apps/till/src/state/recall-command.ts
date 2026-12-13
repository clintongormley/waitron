import { conjunctionList } from "@waitron/shared";
import type { ReadOptions } from "../api/till-request.js";
import type { RecallAsk, RecalledLine } from "../api/drafts-api.js";
import { codeHasWords, codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, named, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { resendUnanswered, type DraftRefused, type DraftSync } from "./draft-sync.js";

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

/** The recalled line, or the words the sheet shows for why `dish` did not go back: the recall's
 * own words say what failed alone; a code the till words elsewhere keeps those shared words. None
 * says that anything was read again, as the read after a refusal can fail. */
export function recallResultOf(
  outcome: RecallOutcome,
  dish: string,
  goneChoices: readonly string[] = [],
): RecallResult {
  if (outcome === "unsaved") return { text: fill(t("table.change_unsaved"), { dish }) };
  if (outcome === "failed") return { text: t("table.error") };
  if ("recalledLineId" in outcome) return { recalledLineId: outcome.recalledLineId };
  const { text, cancelOnly } = refusalOf(outcome, dish, goneChoices);
  return cancelOnly
    ? { refused: outcome.refused, text, cancelOnly: true }
    : { refused: outcome.refused, text };
}

/** The words for a refusal, and whether the box gives it however often it is asked, leaving
 * Cancel… the sheet's only way to change the dish. */
function refusalOf(
  { refused, field, ownerName, stationName = "", reason }: DraftRefused,
  dish: string,
  goneChoices: readonly string[],
): { text: string; cancelOnly: boolean } {
  const words = (key: StringKey, withStation: StringKey = key) =>
    fill(t(stationName === "" ? key : withStation), { dish, name: stationName });
  const final = (text: string) => ({ text, cancelOnly: true });
  const passing = (text: string) => ({ text, cancelOnly: false });
  switch (refused) {
    case "management.request_invalid":
      return field === "line.options"
        ? final(choicesGoneText(dish, goneChoices))
        : passing(t("table.error"));
    case "bill.payments_received":
      return final(words("table.change_paid"));
    case "ticket.already_served":
      return final(words("table.change_served"));
    case "ticket.already_fired":
      return final(words("table.change_fired", "table.change_fired_named"));
    case "ticket.already_started":
      return final(words("table.change_dish_started", "table.change_dish_started_named"));
    case "line_recall.discounted":
    case "line_recall.custom_item":
    case "line_recall.set_menu_dish":
    case "line_recall.cancelled_part":
      return final(codeMessage(refused));
    case "working_order.out_of_date":
    case "party.out_of_date":
      return passing(words("table.change_changed_elsewhere"));
    case "draft.not_found":
      return passing(words("table.change_draft_gone"));
    case "draft.already_submitted":
      return passing(words("table.change_draft_sent"));
    case "draft.out_of_date":
      return passing(t("table.draft_changed_elsewhere"));
    case "draft.taken_over":
      return passing(
        named(
          ownerName ?? "",
          t("table.draft_taken_over_unsaved"),
          t("table.draft_taken_over_unsaved_unnamed"),
        ),
      );
    case "order.payment_in_flight":
      return passing(words("table.change_payment_in_flight"));
    case "tab.not_open":
      return passing(codeMessage("working_order.not_open"));
  }
  return passing(
    codeHasWords(refused) ? codeMessage(refused, currentLocale(), { reason }) : t("table.error"),
  );
}

function choicesGoneText(dish: string, goneChoices: readonly string[]): string {
  if (goneChoices.length === 0) return fill(t("table.change_choice_gone_unknown"), { dish });
  if (goneChoices.length === 1)
    return fill(t("table.change_choice_gone"), { choice: goneChoices[0]!, dish });
  const choices = conjunctionList(goneChoices, currentLocale());
  return fill(t("table.change_choices_gone"), { choices, dish });
}
