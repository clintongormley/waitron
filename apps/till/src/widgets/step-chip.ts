import { css, html, type TemplateResult } from "lit";
import "@waitron/ui";
import type { TableState } from "../api/floor-api.js";
import { warningElapsed, warningLabel, type TableWarning } from "../state/table-signals.js";
import { t } from "../i18n/t.js";

type QuietWarning = Extract<TableWarning, { kind: "quiet_table" }>;

export type WarningReply =
  { answer: "snooze"; warning: TableWarning } | { answer: "checked"; warning: QuietWarning };

export type TableWarningAnswer = { tableId: string; partyId: string; dueAt: string } & (
  | { kind: TableWarning["kind"]; answer: "snooze" }
  | { kind: QuietWarning["kind"]; answer: "checked" }
);

export function warningReplies(warning: TableWarning): WarningReply[] {
  const later: WarningReply = { answer: "snooze", warning };
  return warning.kind === "quiet_table" ? [later, { answer: "checked", warning }] : [later];
}

export function warningReplyText(reply: WarningReply): string {
  return t(reply.answer === "snooze" ? "floor.snooze_warning" : "floor.checked_warning");
}

/** The box copies a party's warning onto every table the party sits at, so the table is not part
 * of the key: answers from two joined tables' cards are answers to one warning. */
export function warningAnswerKey(at: Pick<TableWarningAnswer, "partyId" | "dueAt">) {
  return `${at.partyId} ${at.dueAt}`;
}

export function answeringWarning(
  pending: ReadonlySet<string>,
  table: TableState,
  warning: TableWarning,
): boolean {
  return pending.has(warningAnswerKey({ partyId: table.party!.id, dueAt: warning.dueAt }));
}

export function warningAnswerDetail(table: TableState, reply: WarningReply): TableWarningAnswer {
  const at = { tableId: table.id, partyId: table.party!.id };
  // Two identical branches: one spread of the union does not narrow to TableWarningAnswer.
  return reply.answer === "checked"
    ? { ...at, ...reply.warning, answer: reply.answer }
    : { ...at, ...reply.warning, answer: reply.answer };
}

/** `name` is the table's spoken name, so each card's answers say which table they act on. */
export function warningChip(
  warning: TableWarning,
  name: string,
  now: number,
  onAnswer: (reply: WarningReply) => void,
  disabled = false,
): TemplateResult {
  const replies = warningReplies(warning);
  const label = warningLabel(warning);
  const words = html`<span class="step-name"
    ><span class="step-title"><wt-icon name="floor-timer" size="sm"></wt-icon>${label}</span
    ><span class="step-time"
      ><span class="step-separator" aria-hidden="true"> · </span
      >${warningElapsed(Date.parse(warning.dueAt), now)}</span
    ></span
  >`;
  const click = (reply: WarningReply) => (event: Event) => {
    event.stopPropagation();
    if (!disabled) onAnswer(reply);
  };
  return html`<span
    class="step-warning"
    data-chip="table-warning"
    data-warning-kind=${warning.kind}
  >
    <span class="step-chip">${words}</span>
    <span class="step-answers">
      ${replies.map(
        (reply) =>
          html`<wt-button
            variant="secondary"
            ?data-warning-snooze=${reply.answer === "snooze"}
            ?data-warning-checked=${reply.answer === "checked"}
            .disabled=${disabled}
            aria-label=${`${warningReplyText(reply)} · ${name}`}
            @click=${click(reply)}
            >${warningReplyText(reply)}</wt-button
          >`,
      )}
    </span>
  </span>`;
}

export const stepChipStyles = css`
  .step-chip {
    display: inline-flex;
    align-items: stretch;
    border: 1px solid var(--wt-color-warning);
    border-radius: var(--wt-radius-sm);
  }

  .step-name {
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  .step-name {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1);
    padding: var(--wt-space-1) var(--wt-space-2);
    border-radius: inherit;
    background: var(--wt-color-tab-warning-tint);
    color: var(--wt-color-text);
  }

  .step-title {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
  }

  .step-time {
    white-space: nowrap;
  }

  .step-title wt-icon {
    flex: none;
    color: inherit;
  }

  .step-warning {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    flex-basis: 100%;
    gap: var(--wt-space-2);
  }

  .step-answers {
    display: flex;
    flex-wrap: wrap;
    align-self: stretch;
    gap: var(--wt-space-2);
  }

  /* Narrow padding keeps "Posponer 5 min" on one line on the narrowest card the grid draws. */
  .step-answers > wt-button {
    --wt-button-padding-inline: var(--wt-space-1);
    white-space: nowrap;
  }
`;

export const warningCardStyles = css`
  .card-open {
    position: absolute;
    inset: 0;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: inherit;
    background: transparent;
    cursor: pointer;
  }

  .card-open:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  /* Above the cover, so Snooze and Checked take their own clicks. */
  .step-card .step-answers {
    position: relative;
    z-index: 1;
  }

  .step-card {
    container: step-card / inline-size;
  }

  .step-card .badges:has(.step-answers) {
    align-self: stretch;
  }

  /* Narrow cards stack the warning and its action. */
  @container step-card (width < 180px) {
    .step-card .badges {
      align-self: stretch;
    }

    .step-card .step-chip {
      flex-direction: column;
      width: 100%;
    }

    .step-card .step-name {
      font-weight: var(--wt-font-weight-medium);
      padding-inline: var(--wt-space-1);
    }

    .step-card [data-warning-kind="quiet_table"] .step-name {
      flex-direction: column;
      align-items: flex-start;
      font-weight: var(--wt-font-weight-bold);
    }

    .step-card [data-warning-kind="quiet_table"] .step-separator {
      display: none;
    }

    .step-card [data-warning-kind="quiet_table"] .step-time {
      margin-inline-start: calc(var(--wt-font-size-sm) + var(--wt-space-1));
    }
  }

  @container step-card (width < 145px) {
    .step-card .step-name {
      flex-direction: column;
      align-items: flex-start;
    }

    .step-card .step-separator {
      display: none;
    }

    .step-card .step-time {
      margin-inline-start: calc(var(--wt-font-size-sm) + var(--wt-space-1));
    }
  }
`;
