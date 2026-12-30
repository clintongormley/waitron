import { css, html, nothing } from "lit";
import { leftToBrowser, pressLinkOnSpace } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import type { AttendancePrompt, CorrectionItem } from "../attendance-contract.js";
import { effectiveClockEntries } from "../attendance-day-edit.js";
import {
  questionAttendanceHistory,
  questionAttendanceProposal,
  questionRotaSentence,
  questionSentence,
} from "./question-history.js";
import { hoursText } from "./strings.js";

export type QuestionEmit = (event: Event, type: string, detail: unknown) => void;

export const attendanceQuestionBodyStyles = css`
  .decline-reason {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  ul {
    display: grid;
    gap: var(--wt-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sentence {
    font-size: var(--wt-font-size-till-action);
    line-height: 1.45;
  }
  .muted {
    color: var(--wt-color-text-muted);
  }
  .short-time {
    font-weight: var(--wt-font-weight-bold);
  }
  li {
    font-size: var(--wt-font-size-till-action);
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  time {
    font-variant-numeric: tabular-nums;
  }
  .actions {
    display: grid;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    margin-block-start: calc(var(--wt-space-1) * 1.5);
    --wt-tap-min: calc(var(--wt-field-height) - var(--wt-space-1));
    --wt-action-font-size: var(--wt-font-size-till-action);
  }
`;

export function attendanceQuestionSentence(locale: string, prompt: AttendancePrompt) {
  const { history, subject } = prompt;
  if (subject?.kind === "till-use")
    return questionSentence(
      locale,
      "attendance.till_use_question",
      { eventAt: subject.at, offsetMinutes: subject.offsetMinutes },
      prompt,
    );
  if (subject?.kind === "rota-shift") return questionRotaSentence(locale, subject, prompt);
  if (prompt.kind === "automatic-out") {
    const out = history.find((entry) => entry.entryId === prompt.automaticEntryId);
    return out && questionSentence(locale, "attendance.automatic_out_question", out, prompt);
  }
  const clockIn = loneClockIn(prompt);
  return clockIn && questionSentence(locale, "attendance.missing_out_question", clockIn, prompt);
}

/** The one clock-in of a day that lacks only its clock-out, which has a sentence of its own. */
export function loneClockIn(prompt: AttendancePrompt) {
  if (prompt.kind !== "missing-times" || prompt.missingKinds.join() !== "out") return undefined;
  const clock = effectiveClockEntries(prompt.history);
  const clockIns = clock.filter(({ entryKind }) => entryKind === "in");
  return clockIns.length === 1 && !clock.some(({ entryKind }) => entryKind === "out")
    ? clockIns[0]
    : undefined;
}

export function attendanceQuestionBody(options: {
  locale: string;
  prompt: AttendancePrompt;
  items: readonly CorrectionItem[];
  disabled: boolean;
  emit: QuestionEmit;
  /** Drawn inside one day whose title already shows the date. */
  withinDay?: boolean;
  /** Makes Fix my hours a link to the address it returns. */
  editHref?: (questionId: string) => string;
}) {
  const { locale, prompt, items, disabled, emit, withinDay = false } = options;
  const t = (key: Parameters<typeof hoursText>[1]) => hoursText(locale, key);
  const pendingProposalEntries = new Set(
    items.flatMap((item) => (item.status === "waiting-worker" ? item.requestEntryIds : [])),
  );
  const item = items.find((candidate) => candidate.id === prompt.itemId);
  const editHref = prompt.questionId === null ? undefined : options.editHref?.(prompt.questionId);
  const proposal = prompt.kind === "proposal";
  const pending = item?.direction === "manager_proposal" && item.status === "waiting-worker";
  const history = prompt.history.filter((entry) => !pendingProposalEntries.has(entry.entryId));
  const sentence = attendanceQuestionSentence(locale, { ...prompt, history });
  const notWorking = prompt.subject !== undefined;
  const onlyEdit = prompt.kind === "missing-times" && !notWorking;
  const lines = notWorking
    ? []
    : sentence
      ? questionAttendanceHistory(locale, { ...prompt, history }, items, { clockTimes: false })
      : proposal && item
        ? questionAttendanceProposal(locale, item, prompt.timeZone, { dated: !withinDay })
        : questionAttendanceHistory(locale, { ...prompt, history }, items);
  const edit = (event: MouseEvent) => {
    if (editHref !== undefined) {
      if (leftToBrowser(event)) return;
      event.preventDefault();
    }
    emit(event, "attendance-edit", { prompt });
  };
  return html`${proposal && !item ? html`<p>${t("attendance.proposal")}</p>` : nothing}
    ${sentence ? html`<p class="sentence">${sentence}</p>` : nothing}
    ${prompt.kind === "missing-times" && !sentence ? html`<p class="muted">${t(history.length ? "attendance.some_times_missing" : "attendance.no_times_recorded")}</p>` : nothing}
    ${
      lines.length
        ? html`<ul role="list">
            ${lines}
          </ul>`
        : nothing
    }
    ${proposal && !pending ? html`<p>${t("attendance.question_overtaken")}</p>` : nothing}
    ${proposal && pending && !item.readyToApply ? html`<p>${t("attendance.sequence_blocked")}</p>` : nothing}
    <div class="actions">
      ${prompt.kind === "automatic-out" ? html`<wt-button data-confirm variant=${disabled ? "secondary" : "primary"} .disabled=${disabled} @click=${(event: Event) => emit(event, "attendance-confirm", { questionId: prompt.questionId })}>${t("attendance.confirm")}</wt-button>` : nothing}
      ${notWorking ? html`<wt-button data-not-working variant=${disabled ? "secondary" : "primary"} .disabled=${disabled} @click=${(event: Event) => emit(event, "attendance-not-working", { questionId: prompt.questionId })}>${t("attendance.not_working")}</wt-button>` : nothing}
      ${!proposal ? html`<wt-button data-edit variant=${onlyEdit && !disabled ? "primary" : "secondary"} .disabled=${disabled} .href=${editHref} ?data-own-click=${editHref !== undefined} @keydown=${pressLinkOnSpace} @click=${edit}>${t("attendance.fix_hours")}</wt-button>` : nothing}
      ${
        pending
          ? html`
              <wt-button
                data-accept
                variant=${disabled || !item.readyToApply ? "secondary" : "primary"}
                .disabled=${disabled || !item.readyToApply}
                @click=${(event: Event) => emit(event, "attendance-decide", { itemId: item.id, action: "accept" })}
                >${t("attendance.accept")}</wt-button
              >
              <wt-button
                data-disagree
                variant="secondary"
                .disabled=${disabled}
                @click=${(event: Event) => emit(event, "attendance-decide", { itemId: item.id, action: "disagree" })}
                >${t("attendance.disagree")}</wt-button
              >
            `
          : nothing
      }
    </div>`;
}
