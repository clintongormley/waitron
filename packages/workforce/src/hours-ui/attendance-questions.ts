import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  holdRetryFocus,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { formMessage, formMessageStyles, baseStyles } from "@waitron/ui";
import { MovedItems } from "@waitron/ui/src/moved-press.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import type { AttendanceInbox, AttendancePrompt } from "../attendance-contract.js";
import { attendanceDateInWords, attendanceQuestionDate } from "./time.js";
import {
  attendanceQuestionBody,
  attendanceQuestionBodyStyles,
} from "./attendance-question-body.js";
import { hoursText } from "./strings.js";

@customElement("workforce-attendance-questions")
export class AttendanceQuestions extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    attendanceQuestionBodyStyles,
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
      :host([in-dialog]) wt-foot-button-bar {
        max-inline-size: var(--wt-form-max-width);
        margin-inline: auto;
      }
      :host([in-dialog]) wt-foot-button-bar::part(footer) {
        padding: var(--wt-space-4) 0 0;
        border: 0;
        background: transparent;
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
      wt-foot-button-bar {
        --wt-foot-content-max-width: var(--wt-form-max-width);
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
  /** Makes each question's Fix my hours a link to the address it returns. */
  @property({ attribute: false }) editHref?: (questionId: string) => string;
  @property({ attribute: false }) inbox: AttendanceInbox | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) blocked = false;
  @property({ type: Boolean }) canRetry = false;
  @property({ type: Boolean }) reading = false;
  /** Answer later is under way: the card stays as it is, with Answer later loading. */
  @property({ type: Boolean }) leaving = false;
  @property() error = "";
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  @property({ attribute: false }) readError?: { message: string; unreachable: boolean };

  readonly #pending = new FirstListRead(
    this,
    () => this.reading && !this.leaving && !this.error && !this.readError,
    { locale: () => this.locale },
  );
  #moved = new MovedItems();

  #t(key: Parameters<typeof hoursText>[1]): string {
    return hoursText(this.locale, key);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("inbox")) return;
    const ids = (inbox: AttendanceInbox | null | undefined) =>
      inbox?.prompts.map(({ id }) => id) ?? [];
    this.#moved.reorder(ids(changed.get("inbox")), ids(this.inbox));
  }

  protected override updated(): void {
    for (const card of this.renderRoot.querySelectorAll<HTMLElement>("article[data-prompt]"))
      this.#moved.holdPresses(
        card,
        () => card.dataset.prompt,
        () => this.busy,
      );
  }

  #emit(event: Event | null, type: string, detail: unknown = null): void {
    event?.stopPropagation();
    if (
      !this.isConnected ||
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

  #retryRead(event: Event): void {
    const retryRead = this.retryRead;
    if (!retryRead) return this.#emit(event, "retry-attendance");
    event.stopPropagation();
    if (!this.isConnected || this.busy || this.leaving || this.reading) return;
    const keepFocus = holdRetryFocus(event.currentTarget as Element);
    const settled = () => keepFocus?.();
    void retryRead().then(settled, settled);
  }

  #prompt(prompt: AttendancePrompt) {
    const date = attendanceQuestionDate(prompt);
    return html`<article data-prompt=${prompt.id}>
      ${date ? html`<h2>${attendanceDateInWords(this.locale, date)}</h2>` : nothing}
      ${attendanceQuestionBody({
        locale: this.locale,
        prompt,
        editHref: this.editHref,
        items: this.inbox?.items ?? [],
        disabled: this.busy || this.reading || this.blocked || this.leaving,
        emit: (event, type, detail) => this.#emit(event, type, detail),
      })}
    </article>`;
  }

  override render() {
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
      ${failure ? firstReadNotice(failure.unreachable ? "unreachable" : { failed: failure.message }, readStateCopy(this.locale), this.leaving ? undefined : (this.retryRead ?? (() => this.#emit(null, "retry-attendance"))), true, !this.leaving && (this.busy || this.reading)) : nothing}
      ${this.inbox?.prompts.map((prompt) => this.#prompt(prompt))}
      ${
        this.reading && !this.leaving && !failure && !this.error
          ? html`<div role="status" aria-label=${this.#t("attendance.reading")}>
              ${
                this.inbox
                  ? firstReadNotice(this.#pending.view, readStateCopy(this.locale), undefined, true)
                  : this.#pending.render()
              }
            </div>`
          : nothing
      }
    </div>`;
    return html`
      ${this.inDialog ? content : html`<main>${content}</main>`}
      ${
        this.inDialog && !this.canRetry && !checkResponse && !this.error
          ? nothing
          : html`<wt-foot-button-bar ?data-link-only=${!this.canRetry && !checkResponse}>
              ${formMessage(this.error, "message")}
              ${this.canRetry ? html`<wt-button data-retry-command variant="primary" .disabled=${this.busy || this.reading} @click=${(event: Event) => this.#emit(event, "retry-attendance-command")}>${this.#t("attendance.retry_response")}</wt-button>` : nothing}
              ${checkResponse ? html`<wt-button data-retry variant="secondary" .disabled=${this.busy || this.reading} @click=${(event: Event) => this.#retryRead(event)}>${this.#t("attendance.retry_read")}</wt-button>` : nothing}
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
