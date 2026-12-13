import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import type { AttendanceInbox, AttendancePrompt } from "../attendance-contract.js";
import { effectiveClockEntries } from "../attendance-day-edit.js";
import { attendanceDateInWords } from "./time.js";
import {
  questionAttendanceHistory,
  questionAttendanceProposal,
  questionRotaSentence,
  questionSentence,
} from "./question-history.js";
import { hoursText } from "./strings.js";

/** As the till's `CLOSED_NOTICE_GUARD_MS`: how long a card that moved up drops a press on its buttons. */
const MOVED_CARD_GUARD_MS = 800;

@customElement("workforce-attendance-questions")
export class AttendanceQuestions extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    css`
      :host {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-block-size: 0;
      }
      main {
        flex: 1;
        overflow: auto;
        padding: calc(var(--wt-space-4) + var(--wt-space-1) / 2)
          calc(var(--wt-space-4) + var(--wt-space-1)) var(--wt-space-5);
      }
      @media (min-width: 800px) {
        main {
          padding-inline: var(--wt-space-5);
        }
      }
      :host([in-dialog]) {
        display: block;
      }
      .content {
        max-inline-size: var(--wt-form-max-width);
        margin-inline: auto;
        display: grid;
        gap: var(--wt-space-3);
      }
      header {
        display: grid;
        gap: var(--wt-space-1);
        margin-block-end: var(--wt-space-2);
      }
      h1,
      h2,
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      h1 {
        font-size: var(--wt-font-size-xl);
      }
      h2 {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }
      article {
        display: grid;
        gap: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
        padding: calc(var(--wt-space-4) + var(--wt-space-1));
        border: 1px solid var(--wt-color-border);
        border-radius: calc(var(--wt-radius-md) + var(--wt-space-1));
        background: var(--wt-color-surface);
      }
      article + article {
        margin-block-start: var(--wt-space-1);
      }
      ul {
        display: grid;
        gap: var(--wt-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .sentence {
        font-size: var(--wt-menu-row-label-size);
        line-height: 1.45;
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      .short-time {
        font-weight: var(--wt-font-weight-bold);
      }
      li {
        font-size: var(--wt-menu-row-label-size);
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
        --wt-action-font-size: var(--wt-menu-row-label-size);
      }
      wt-foot-button-bar > wt-button:not([slot]) {
        inline-size: 100%;
        max-inline-size: var(--wt-form-max-width);
        justify-self: center;
      }
      wt-foot-button-bar[data-link-only]::part(footer) {
        gap: 0;
      }
      [slot="link"] {
        --wt-action-font-size: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
      }
    `,
  ];

  @property() locale = "en-GB";
  @property({ type: Boolean, reflect: true, attribute: "in-dialog" }) inDialog = false;
  @property({ type: Boolean }) canRetryRead = false;
  @property({ attribute: false }) inbox: AttendanceInbox | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) blocked = false;
  @property({ type: Boolean }) canRetry = false;
  @property({ type: Boolean }) reading = false;
  /** Answer later is under way: the card stays as it is, with Answer later loading. */
  @property({ type: Boolean }) leaving = false;
  @property() error = "";
  @property({ attribute: false }) readError?: { message: string; unreachable: boolean };

  #movedAt = new Map<string, number>();

  #t(key: Parameters<typeof hoursText>[1]): string {
    return hoursText(this.locale, key);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("inbox")) return;
    const before = (changed.get("inbox") as AttendanceInbox | null | undefined)?.prompts ?? [];
    const after = this.inbox?.prompts ?? [];
    const kept = new Set(after.map(({ id }) => id));
    for (const id of this.#movedAt.keys()) if (!kept.has(id)) this.#movedAt.delete(id);
    if (before.every(({ id }) => kept.has(id))) return;
    const now = performance.now();
    after.forEach(({ id }, index) => {
      const was = before.findIndex((prompt) => prompt.id === id);
      if (was > index) this.#movedAt.set(id, now);
    });
  }

  #emit(event: Event | null, type: string, detail: unknown = null, promptId?: string): void {
    event?.stopPropagation();
    const moved = promptId === undefined ? undefined : this.#movedAt.get(promptId);
    if (
      !this.isConnected ||
      (moved !== undefined && performance.now() - moved < MOVED_CARD_GUARD_MS) ||
      this.busy ||
      this.leaving ||
      (this.reading && type !== "cancel-attendance") ||
      (this.blocked &&
        type !== "cancel-attendance" &&
        type !== "retry-attendance" &&
        type !== "retry-attendance-command")
    )
      return;
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #sentence(prompt: AttendancePrompt) {
    const { history, subject } = prompt;
    if (subject?.kind === "till-use")
      return questionSentence(
        this.locale,
        "attendance.till_use_question",
        { eventAt: subject.at, offsetMinutes: subject.offsetMinutes },
        prompt,
      );
    if (subject?.kind === "rota-shift") return questionRotaSentence(this.locale, subject, prompt);
    if (prompt.kind === "automatic-out") {
      const out = history.find((entry) => entry.entryId === prompt.automaticEntryId);
      return out && questionSentence(this.locale, "attendance.automatic_out_question", out, prompt);
    }
    if (prompt.kind !== "missing-times" || prompt.missingKinds.join() !== "out") return undefined;
    const clock = effectiveClockEntries(history);
    const clockIns = clock.filter(({ entryKind }) => entryKind === "in");
    return clockIns.length === 1 && !clock.some(({ entryKind }) => entryKind === "out")
      ? questionSentence(this.locale, "attendance.missing_out_question", clockIns[0]!, prompt)
      : undefined;
  }

  #prompt(prompt: AttendancePrompt, pendingProposalEntries: ReadonlySet<string>) {
    const disabled = this.busy || this.reading || this.blocked || this.leaving;
    const item = this.inbox?.items.find((candidate) => candidate.id === prompt.itemId);
    const proposal = prompt.kind === "proposal";
    const pending = item?.direction === "manager_proposal" && item.status === "waiting-worker";
    const history = prompt.history.filter((entry) => !pendingProposalEntries.has(entry.entryId));
    const sentence = this.#sentence({ ...prompt, history });
    const notWorking = prompt.subject !== undefined;
    const onlyEdit = prompt.kind === "missing-times" && !notWorking;
    const emit = (event: Event, type: string, detail: unknown) =>
      this.#emit(event, type, detail, prompt.id);
    const lines = notWorking
      ? []
      : sentence
        ? questionAttendanceHistory(this.locale, { ...prompt, history }, this.inbox?.items ?? [], {
            clockTimes: false,
          })
        : proposal && item
          ? questionAttendanceProposal(this.locale, item, prompt.timeZone)
          : questionAttendanceHistory(this.locale, { ...prompt, history }, this.inbox?.items ?? []);
    return html`<article data-prompt=${prompt.id}>
      ${prompt.businessDay ? html`<h2>${attendanceDateInWords(this.locale, prompt.businessDay)}</h2>` : nothing}
      ${proposal && !item ? html`<p>${this.#t("attendance.proposal")}</p>` : nothing}
      ${sentence ? html`<p class="sentence">${sentence}</p>` : nothing}
      ${prompt.kind === "missing-times" && !sentence ? html`<p class="muted">${this.#t(history.length ? "attendance.some_times_missing" : "attendance.no_times_recorded")}</p>` : nothing}
      ${
        lines.length
          ? html`<ul role="list">
              ${lines}
            </ul>`
          : nothing
      }
      ${proposal && !pending ? html`<p>${this.#t("attendance.question_overtaken")}</p>` : nothing}
      ${proposal && pending && !item.readyToApply ? html`<p>${this.#t("attendance.sequence_blocked")}</p>` : nothing}
      <div class="actions">
        ${prompt.kind === "automatic-out" ? html`<wt-button data-confirm variant=${disabled ? "secondary" : "primary"} .disabled=${disabled} @click=${(event: Event) => emit(event, "attendance-confirm", { questionId: prompt.questionId })}>${this.#t("attendance.confirm")}</wt-button>` : nothing}
        ${notWorking ? html`<wt-button data-not-working variant=${disabled ? "secondary" : "primary"} .disabled=${disabled} @click=${(event: Event) => emit(event, "attendance-not-working", { questionId: prompt.questionId })}>${this.#t("attendance.not_working")}</wt-button>` : nothing}
        ${!proposal ? html`<wt-button data-edit variant=${onlyEdit && !disabled ? "primary" : "secondary"} .disabled=${disabled} @click=${(event: Event) => emit(event, "attendance-edit", { prompt })}>${this.#t("attendance.fix_hours")}</wt-button>` : nothing}
        ${
          pending
            ? html`
                <wt-button
                  data-accept
                  variant=${disabled || !item.readyToApply ? "secondary" : "primary"}
                  .disabled=${disabled || !item.readyToApply}
                  @click=${(event: Event) => emit(event, "attendance-decide", { itemId: item.id, action: "accept" })}
                  >${this.#t("attendance.accept")}</wt-button
                >
                <wt-button
                  data-disagree
                  variant="secondary"
                  .disabled=${disabled}
                  @click=${(event: Event) => emit(event, "attendance-decide", { itemId: item.id, action: "disagree" })}
                  >${this.#t("attendance.disagree")}</wt-button
                >
              `
            : nothing
        }
      </div>
    </article>`;
  }

  override render() {
    const pendingProposalEntries = new Set(
      this.inbox?.items.flatMap((item) =>
        item.status === "waiting-worker" ? item.requestEntryIds : [],
      ),
    );
    const failure = this.readError;
    const checkResponse = this.canRetryRead && !failure;
    const content = html`<div class="content">
      ${
        this.inDialog
          ? nothing
          : html`<header>
              <h1>${this.#t("attendance.questions")}</h1>
            </header>`
      }
      ${this.error ? html`<p role="status">${this.error}</p>` : this.reading && !this.leaving ? html`<p role="status">${this.#t("attendance.reading")}</p>` : nothing}
      ${failure ? firstReadNotice(failure.unreachable ? "unreachable" : { failed: failure.message }, readStateCopy(this.locale), () => this.#emit(null, "retry-attendance"), true, this.busy || this.reading) : nothing}
      ${this.inbox?.prompts.map((prompt) => this.#prompt(prompt, pendingProposalEntries))}
    </div>`;
    return html`
      ${this.inDialog ? content : html`<main>${content}</main>`}
      ${
        this.inDialog && !this.canRetry && !checkResponse
          ? nothing
          : html`<wt-foot-button-bar ?data-link-only=${!this.canRetry && !checkResponse}>
              ${this.canRetry ? html`<wt-button data-retry-command variant="primary" .disabled=${this.busy || this.reading} @click=${(event: Event) => this.#emit(event, "retry-attendance-command")}>${this.#t("attendance.retry_response")}</wt-button>` : nothing}
              ${checkResponse ? html`<wt-button data-retry variant="secondary" .disabled=${this.busy || this.reading} @click=${(event: Event) => this.#emit(event, "retry-attendance")}>${this.#t("attendance.retry_read")}</wt-button>` : nothing}
              ${
                this.inDialog
                  ? nothing
                  : html`<wt-button
                      data-cancel
                      slot="link"
                      variant="ghost"
                      .disabled=${this.busy}
                      ?loading=${this.leaving}
                      @click=${(event: Event) => this.#emit(event, "cancel-attendance")}
                      >${this.#t("attendance.answer_later")}</wt-button
                    >`
              }
            </wt-foot-button-bar>`
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "workforce-attendance-questions": AttendanceQuestions;
  }
}
