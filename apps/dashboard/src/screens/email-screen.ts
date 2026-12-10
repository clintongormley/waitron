import { FirstListRead } from "../widgets/first-list-read.js";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ChangeObserver, baseStyles, FormFeedback, pageTitleStyles } from "@waitron/ui";
import { subscribeLocalDay, formatAbsoluteTime, isValidEmail } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-notice.js";
import "./email-settings-panel.js";
import type { DashboardApi } from "../api/client.js";
import type {
  EmailFailures,
  EmailInbox,
  EmailRetryResult,
  TestEmail,
  TestEmailAddress,
} from "../api/email-theme-api.js";
import { formatRecentMinute } from "../date-utils.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import { LocaleChangeController } from "../state/locale-controller.js";

const displayAddress = (address: TestEmailAddress): string =>
  address.name === "" ? address.address : `${address.name} <${address.address}>`;

@customElement("dashboard-email-screen")
export class EmailScreen extends LitElement {
  static override styles = [
    FirstListRead.styles,
    baseStyles,
    pageTitleStyles,
    css`
      dashboard-email-settings-panel[data-first-read-waiting] ~ [data-test="email-inbox-loading"],
      dashboard-email-settings-panel[data-first-read-waiting]
        ~ [data-test="email-failures-loading"] {
        --dashboard-first-read-notice-display: none;
      }
      :host {
        display: block;
      }
      h1 {
        margin-top: 0;
      }
      .status,
      .message,
      .message-list {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        padding: var(--wt-space-4);
      }
      .pause {
        display: grid;
        justify-items: start;
        gap: var(--wt-space-3);
        margin-block-end: var(--wt-space-3);
      }
      .pause p {
        margin: 0;
      }
      .toolbar {
        margin: var(--wt-space-3) 0;
      }
      .message-list {
        list-style: none;
        display: grid;
        gap: var(--wt-space-2);
        margin: 0;
      }
      .message-list button,
      .failure-row {
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
      }
      .message-list button {
        width: 100%;
        background: transparent;
        color: var(--wt-color-text);
        text-align: start;
        cursor: pointer;
      }
      .message-list strong,
      .message-list span {
        display: block;
      }
      .message-list span,
      .meta,
      .empty {
        color: var(--wt-color-text-muted);
      }
      .message {
        margin-top: var(--wt-space-4);
      }
      .message pre {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font: inherit;
      }
      .message a {
        color: var(--wt-color-primary-text);
      }
      .guide {
        color: var(--wt-color-primary-text);
      }
      .error {
        color: var(--wt-color-danger);
      }
      .failure-row {
        overflow-wrap: anywhere;
      }
      .retry-action {
        display: grid;
        justify-items: start;
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-3);
      }
      .retry-form {
        display: grid;
        gap: var(--wt-space-2);
        inline-size: min(100%, var(--wt-form-max-width));
        --wt-form-actions-surface: var(--wt-color-surface);
      }
      .retry-success {
        color: var(--wt-color-success);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canManage = false;
  @property({ type: Boolean }) canReadCaptured = false;
  @property({ type: Boolean }) canConfigureDailyReport = false;
  @property() intent?: "demo" | "prepare" | "live";
  #messageGeneration = 0;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.errorKey = codeOf(error);
    },
  );
  readonly #failureQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.failureError = codeOf(error);
    },
  );
  @state() private failureError?: string;
  @state() private failures?: EmailFailures | null;
  @state() private resumeRequest?: symbol;
  @state() private resumeFeedback?: "resumed" | "failed";
  @state() private retryDraft?: { id: string; recipient: string };
  @state() private retryBusy?: string;
  @state() private retryError?: { id: string; code: string };
  readonly #retryResults = new Map<
    string,
    { status: EmailRetryResult["status"]; retryAt?: number }
  >();
  readonly #retryFeedback = new FormFeedback(this);
  @state() private inbox?: EmailInbox;
  @state() private message?: TestEmail;
  @state() private errorKey: string | null = null;

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
    this.#watchFailures();
  }

  override disconnectedCallback(): void {
    ++this.#messageGeneration;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("canReadCaptured") || changed.has("api")) {
      ++this.#messageGeneration;
      this.message = undefined;
      if (this.hasUpdated) this.#watchFailures();
    }
  }

  #watchFailures(): void {
    this.#failureQueries.release("getEmailFailures");
    this.failures = undefined;
    this.failureError = undefined;
    this.retryDraft = this.retryError = undefined;
    this.retryBusy = undefined;
    this.#retryResults.clear();
    this.resumeRequest = this.resumeFeedback = undefined;
    if (this.canReadCaptured) void this.#observeFailures().catch(() => undefined);
  }

  #observeFailures(): Promise<void> {
    return this.#failureQueries.watch(
      "getEmailFailures",
      [],
      (value) => {
        this.failures = value;
        this.failureError = undefined;
      },
      { passive: true },
    );
  }

  async #resumePaidMail(pauseId: string): Promise<void> {
    if (this.resumeRequest || !this.canReadCaptured) return;
    const request = Symbol();
    this.resumeRequest = request;
    this.resumeFeedback = undefined;
    const current = () =>
      this.isConnected && this.canReadCaptured && this.resumeRequest === request;
    try {
      const { status } = await this.api.resumePaidMail(pauseId);
      if (!current()) return;
      await this.#observeFailures().catch(() => undefined);
      if (current() && status === "resumed") this.resumeFeedback = status;
    } catch {
      if (current()) this.resumeFeedback = "failed";
    } finally {
      if (current()) this.resumeRequest = undefined;
    }
  }

  async #openRetry(id: string): Promise<void> {
    if (this.retryBusy) return;
    this.#retryFeedback.reset();
    this.retryError = undefined;
    this.retryDraft = { id, recipient: "" };
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(".retry-form wt-input")?.focus();
  }

  async #retry(id: string): Promise<void> {
    const error = this.retryError;
    if (
      this.retryBusy ||
      !this.canReadCaptured ||
      (error?.id === id && error.code === "email.retry_address_mismatch")
    )
      return;
    const recipient = this.retryDraft?.id === id ? this.retryDraft.recipient : "";
    this.retryError = undefined;
    this.#retryFeedback.press();
    if (!isValidEmail(recipient)) {
      await this.#retryFeedback.focus(this.renderRoot);
      return;
    }
    const api = this.api;
    this.retryBusy = id;
    const current = () =>
      this.isConnected && this.canReadCaptured && this.api === api && this.retryBusy === id;
    try {
      const result = await api.retryEmailFailure(id, recipient);
      if (!current()) return;
      const retryAt =
        result.status === "cooldown" ? Date.now() + result.retryAfterSeconds * 1000 : undefined;
      this.#retryResults.set(id, { status: result.status, retryAt });
      this.retryDraft = undefined;
    } catch (error) {
      if (!current()) return;
      this.retryError = { id, code: codeOf(error) };
      if (this.retryError.code === "email.retry_address_mismatch")
        void this.#retryFeedback.focus(this.renderRoot);
    } finally {
      if (current()) this.retryBusy = undefined;
    }
  }

  #renderRetry(row: EmailFailures["entries"][number]) {
    const { messageId: id, retry } = row;
    if (retry === undefined) return nothing;
    const saved = this.#retryResults.get(id);
    const retryAt = saved?.retryAt;
    const status = saved && (retryAt ?? Infinity) > Date.now() ? saved.status : retry;
    const queued = status === "queued" || status === "already_queued";
    const words =
      status === "cooldown" && retryAt !== undefined
        ? fill("email.retry.cooldown_until", {
            date: formatAbsoluteTime(retryAt, currentLocale()),
          })
        : status === "available" || status === "cooldown"
          ? nothing
          : t(`email.retry.${status}`);
    const error = this.retryError?.id === id ? this.retryError.code : undefined;
    const busy = this.retryBusy === id;
    const sendLabel = status === "unknown" ? "email.retry.check_send" : "email.retry.send";
    const draft = this.retryDraft?.id === id ? this.retryDraft : undefined;
    const addressRefused = error === "email.retry_address_mismatch";
    const valid = draft !== undefined && !addressRefused && isValidEmail(draft.recipient);
    const field = addressRefused
      ? codeMessage(error)
      : this.#retryFeedback.attempted && !valid
        ? t("email.retry.invalid")
        : "";
    return html`<div class="retry-action">
      ${
        draft
          ? html`<div class="retry-form">
              <wt-input
                required
                type="email"
                name="recipient"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                maxlength="320"
                .label=${t("email.retry.address")}
                .value=${draft.recipient}
                .error=${field}
                .disabled=${busy}
                @paste=${(event: Event) => event.preventDefault()}
                @drop=${(event: Event) => event.preventDefault()}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  this.retryError = undefined;
                  this.retryDraft = { id, recipient: event.detail.value };
                }}
                @keydown=${(event: KeyboardEvent) => {
                  if (event.key === "Enter" && !event.isComposing) {
                    event.preventDefault();
                    void this.#retry(id);
                  }
                }}
              ></wt-input>
              <wt-form-actions
                .error=${this.#retryFeedback.message(
                  {
                    recipient: field,
                    request: error && !field ? codeMessage(error) : undefined,
                  },
                  new Set(field ? ["recipient"] : []),
                )}
              >
                <wt-button
                  slot="cancel"
                  .disabled=${busy}
                  @click=${() => {
                    this.retryDraft = undefined;
                  }}
                  >${t("action.cancel")}</wt-button
                >
                <wt-button
                  .variant=${valid ? "primary" : "secondary"}
                  .disabled=${!valid}
                  .loading=${busy}
                  @click=${() => void this.#retry(id)}
                  >${t(busy ? "email.retry.sending" : sendLabel)}</wt-button
                >
              </wt-form-actions>
            </div>`
          : html`
              ${
                words !== nothing || error
                  ? html`<wt-notice duration="0" class=${queued ? "retry-success" : "error"}
                      >${error ? codeMessage(error) : words}</wt-notice
                    >`
                  : nothing
              }
              ${
                queued
                  ? nothing
                  : html`<wt-button
                      .disabled=${!!this.retryBusy || status === "cooldown" || status === "allowance_exhausted"}
                      @click=${() => void this.#openRetry(id)}
                      >${t("email.retry.open")}</wt-button
                    >`
              }
            `
      }
    </div>`;
  }

  async #load(): Promise<void> {
    try {
      await this.#queries.watch("getEmailInbox", [], (value) => {
        this.inbox = value;
        this.errorKey = null;
      });
    } catch (error) {
      this.errorKey = codeOf(error);
    }
  }

  async #open(id: string): Promise<void> {
    if (!this.isConnected || !this.canReadCaptured) return;
    const generation = ++this.#messageGeneration;
    const current = () =>
      this.isConnected && this.canReadCaptured && generation === this.#messageGeneration;
    try {
      const message = await this.api.getTestEmail(id);
      if (!current()) return;
      this.message = message;
      this.errorKey = null;
    } catch (error) {
      if (current()) this.errorKey = codeOf(error);
    }
  }

  #accountLink(text: string): string | undefined {
    const candidate = text.match(/https?:\/\/[^\s]+/u)?.[0];
    if (candidate === undefined) return undefined;
    try {
      const url = new URL(candidate);
      return url.origin === window.location.origin ? url.toString() : undefined;
    } catch {
      return undefined;
    }
  }

  #renderLocal(inbox: EmailInbox): TemplateResult {
    return html`
      <p class="status" data-test="local-capture">${t("email.local_capture")}</p>
      <div class="toolbar">
        <wt-button variant="secondary" data-test="refresh" @click=${() => void this.#load()}>
          ${t("email.refresh")}
        </wt-button>
      </div>
      ${
        inbox.messages.length === 0
          ? html`<p class="empty">${t("email.empty")}</p>`
          : html`<ol class="message-list">
              ${inbox.messages.map(
                (message) =>
                  html`<li>
                    <button
                      type="button"
                      data-test="message-${message.id}"
                      @click=${() => void this.#open(message.id)}
                    >
                      <strong>${message.subject}</strong>
                      <span>${displayAddress(message.to[0] ?? { name: "", address: "" })}</span>
                      <span>${message.snippet}</span>
                    </button>
                  </li>`,
              )}
            </ol>`
      }
      ${this.message ? this.#renderMessage(this.message) : nothing}
    `;
  }

  #renderMessage(message: TestEmail): TemplateResult {
    const link = this.#accountLink(message.text);
    return html`<article class="message">
      <h2>${message.subject}</h2>
      <p class="meta">${t("email.from")}: ${displayAddress(message.from)}</p>
      <p class="meta">${t("email.to")}: ${message.to.map(displayAddress).join(", ")}</p>
      <pre data-test="message-body">${message.text}</pre>
      ${
        link
          ? html`<p><a data-test="message-link" href=${link}>${t("email.open_link")}</a></p>`
          : nothing
      }
    </article>`;
  }

  #renderFailures() {
    if (!this.canReadCaptured) return nothing;
    const failed = this.failureError;
    const feed = failed ? null : this.failures;
    const pause = feed?.pause;
    const feedback = this.resumeFeedback;
    if (!failed && !feed && !feedback) {
      return this.failures === undefined
        ? this.#failuresRead.render("email-failures-loading", !!this.inbox || !!this.errorKey)
        : nothing;
    }
    return html`<section>
      <h2>${t("email.failures.title")}</h2>
      ${
        pause
          ? html`<div class="status pause">
              <p>${t("email.pause.notice")}</p>
              ${
                pause.operatorRequired
                  ? html`<p>${t("email.pause.operator")}</p>`
                  : html`<p>${t("email.pause.review")}</p>
                      <wt-button
                        .loading=${this.resumeRequest !== undefined}
                        @click=${() => void this.#resumePaidMail(pause.pauseId)}
                        >${t("email.pause.resume")}</wt-button
                      >`
              }
              ${feedback === "failed" ? html`<wt-notice duration="0" class="error">${t("email.pause.failed")}</wt-notice>` : nothing}
            </div>`
          : nothing
      }
      ${feedback && (!pause || feedback !== "failed") ? html`<p><wt-notice duration="0" class=${feedback === "failed" ? "error" : ""}>${t(`email.pause.${feedback}`)}</wt-notice></p>` : nothing}
      ${failed ? html`<p class="error" role="status">${codeMessage(failed)}</p>` : nothing}
      ${
        feed?.entries.length
          ? html`<ol class="message-list" role="list" aria-label=${t("email.failures.title")}>
              ${feed.entries.map(
                (row) =>
                  html`<li class="failure-row">
                    <strong>${row.recipient ?? t("email.failures.no_address")}</strong>
                    <span>
                      ${t(`email.failures.${row.class}`)} ·
                      <time datetime=${row.failedAt}>${formatRecentMinute(row.failedAt)}</time>
                    </span>
                    <span>${t(`email.failures.${row.reason}`)}</span>
                    ${this.#renderRetry(row)}
                  </li>`,
              )}
            </ol>`
          : feed
            ? html`<p class="empty">${t("email.failures.empty")}</p>`
            : nothing
      }
      ${feed?.olderCount ? html`<p>${fill("email.failures.more", { count: new Intl.NumberFormat(currentLocale()).format(feed.olderCount) })}</p>` : nothing}
    </section>`;
  }

  readonly #firstRead = new FirstListRead(this, () => !this.inbox && !this.errorKey);
  readonly #failuresRead = new FirstListRead(
    this,
    () => this.canReadCaptured && this.failures === undefined && !this.failureError,
  );
  override render(): TemplateResult {
    return html`
      <h1>${t("email.title")}</h1>
      ${this.canManage ? html`<p><a class="guide" href=${guideHref("email.set-up")}>${t("email.settings.guide")}</a></p>` : nothing}
      ${this.canManage ? html`<dashboard-email-settings-panel .api=${this.api} .intent=${this.intent} .canConfigureDailyReport=${this.canConfigureDailyReport}></dashboard-email-settings-panel>` : nothing}
      ${
        this.inbox?.mode === "local_capture"
          ? this.canReadCaptured
            ? this.#renderLocal(this.inbox)
            : html`<p class="status" data-test="local-capture">${t("email.local_capture")}</p>`
          : this.inbox
            ? html`<p class="status" data-test=${this.inbox.mode}>
                ${t(`email.${this.inbox.mode}`)}
              </p>`
            : this.errorKey
              ? nothing
              : this.#firstRead.render("email-inbox-loading")
      }
      ${this.#renderFailures()}
      ${
        this.errorKey
          ? html`<p class="error" role="alert">${codeMessage(this.errorKey)}</p>`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-email-screen": EmailScreen;
  }
}
