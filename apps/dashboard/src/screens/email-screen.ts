import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { dashboardPath } from "../navigation.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  UrlStateController,
  encodePathSegment,
  ListRefusalActions,
  itemEditLink,
  ChangeObserver,
  baseStyles,
  EMPTY_REQUIRED,
  FormFeedback,
  formMessage,
  formMessageStyles,
  pageTitleStyles,
} from "@waitron/ui";
import { isUnreachableReadError, type VenueConnectionFailure } from "@waitron/dashboard-kit";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { numberFormat, subscribeLocalDay, formatAbsoluteTime, isValidEmail } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-notice.js";
import { emailAdminSignIn } from "./email-settings-panel.js";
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
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

const displayAddress = (address: TestEmailAddress): string =>
  address.name === "" ? address.address : `${address.name} <${address.address}>`;

@customElement("dashboard-email-screen")
export class EmailScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    formMessageStyles,
    FirstListRead.styles,
    baseStyles,
    pageTitleStyles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      dashboard-email-settings-panel[data-first-read-waiting] ~ * {
        --dashboard-first-read-notice-display: none;
      }
      .first-content-read + .first-content-read {
        margin-block-start: var(--wt-space-4);
      }
      :host {
        display: block;
      }
      h1 {
        margin-top: 0;
      }
      .status,
      article,
      .empty-list,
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
      .pause .form-message {
        margin: var(--wt-space-1) 0 0;
      }
      .pause p:not(.form-message) {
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
      .message-list a,
      .failure-row {
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
      }
      .message-list a {
        display: block;
        box-sizing: border-box;
        text-decoration: none;
        width: 100%;
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
        cursor: pointer;
      }
      .message-list strong,
      .message-list span {
        display: block;
      }
      .message-list span,
      .meta {
        color: var(--wt-color-text-muted);
      }
      article,
      .load-error {
        margin-top: var(--wt-space-4);
      }
      article pre {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font: inherit;
      }
      article a {
        color: var(--wt-color-primary-text);
      }
      .guide {
        color: var(--wt-color-primary-text);
      }
      .failures-error + .message-list {
        margin-block-start: var(--wt-space-3);
      }
      .failure-row {
        overflow-wrap: anywhere;
      }
      .retry-action {
        --wt-form-message-margin: var(--wt-space-1) 0;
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

  @property({ type: Boolean }) safeMode = false;
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canManage = false;
  @property({ type: Boolean }) canReadCaptured = false;
  @property({ type: Boolean }) canConfigureDailyReport = false;
  @property() intent?: "demo" | "prepare" | "live";
  #messageGeneration = 0;
  readonly #url = new UrlStateController(this, () => this.#restore(), dashboardPath);
  readonly #address = new ItemAddress(this.#url, "email", "message");
  @state() private unavailable?: string;
  readonly #refusals = new ListRefusalActions(this, ".message-list", () => {
    this.unavailable = undefined;
  });
  #reading?: string;

  #refuse(id: string, code: string) {
    this.unavailable = code;
    void this.#address.clear(id);
  }

  #restore() {
    const id = this.#address.id;
    if (!this.inbox || !this.#address.onList) return;
    if (!id || !this.canReadCaptured || this.inbox.mode !== "local_capture") {
      ++this.#messageGeneration;
      this.#reading = undefined;
      this.message = this.messageFailure = undefined;
      if (id)
        this.#refuse(
          id,
          this.inbox.mode !== "local_capture"
            ? "email.test_inbox_unavailable"
            : "authorization.not_permitted",
        );
    } else if (id !== this.#reading) void this.#open(id);
  }
  async #follow(id: string) {
    if (!this.canReadCaptured || this.inbox?.mode !== "local_capture") return;
    if (!this.#address.onList || this.messageFailure?.id === id) return this.#open(id);
    await this.#address.open(id);
    this.#restore();
  }
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => undefined,
  );
  @state() private failures?: EmailFailures | null;
  @state() private resumeRequest?: symbol;
  @state() private resumeFeedback?: "resumed" | "failed";
  @state() private retryDraft?: { id: string; recipient: string };
  @state() private retryBusy?: { id: string };
  @state() private retryError?: { id: string; code: string };
  readonly #retryResults = new Map<
    string,
    { status: EmailRetryResult["status"]; retryAt?: number }
  >();
  readonly #retryFeedback = new FormFeedback(this);
  @state() private inbox?: EmailInbox;
  @state() private message?: TestEmail;
  @state() private messageFailure?: { id: string; error: unknown };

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
    this.#reading = undefined;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("canReadCaptured") || changed.has("api")) {
      ++this.#messageGeneration;
      this.message = this.messageFailure = undefined;
      this.#reading = undefined;
      if (this.hasUpdated) {
        this.#watchFailures();
        this.#restore();
      }
    }
  }

  #watchFailures(): void {
    this.#queries.release("getEmailFailures");
    this.failures = undefined;
    this.retryDraft = this.retryError = undefined;
    this.retryBusy = undefined;
    this.#retryResults.clear();
    this.resumeRequest = this.resumeFeedback = undefined;
    if (this.canReadCaptured) void this.#observeFailures();
  }

  /** Never rejects: the queries hold the failure. */
  #observeFailures(): Promise<void> {
    return this.#queries
      .watch(
        "getEmailFailures",
        [],
        (value) => {
          this.failures = value;
        },
        { passive: true },
      )
      .catch(() => undefined);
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
      await this.#observeFailures();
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
    const attempt = (this.retryBusy = { id });
    const current = () =>
      this.isConnected && this.canReadCaptured && this.api === api && this.retryBusy === attempt;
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
    const busy = this.retryBusy?.id === id;
    const sendLabel = status === "unknown" ? "email.retry.check_send" : "email.retry.send";
    const draft = this.retryDraft?.id === id ? this.retryDraft : undefined;
    const addressRefused = error === "email.retry_address_mismatch";
    const valid = draft !== undefined && !addressRefused && isValidEmail(draft.recipient);
    const field = addressRefused
      ? codeMessage(error)
      : draft && this.#retryFeedback.attempted && !valid
        ? draft.recipient.trim()
          ? t("email.retry.invalid")
          : EMPTY_REQUIRED
        : "";
    const disabled = !draft?.recipient || !!field;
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
                  .variant=${draft.recipient ? "primary" : "secondary"}
                  .disabled=${disabled}
                  .loading=${busy}
                  @click=${() => void this.#retry(id)}
                  >${t(busy ? "email.retry.sending" : sendLabel)}</wt-button
                >
              </wt-form-actions>
            </div>`
          : html`
              ${
                error
                  ? formMessage(codeMessage(error))
                  : words === nothing
                    ? nothing
                    : queued
                      ? html`<wt-notice duration="0" class="retry-success">${words}</wt-notice>`
                      : formMessage(words)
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

  /** Never rejects: the queries hold the failure. */
  #load(): Promise<void> {
    return this.#queries
      .watch("getEmailInbox", [], (value) => {
        this.inbox = value;
        this.#restore();
      })
      .catch(() => undefined);
  }

  async #open(id: string): Promise<void> {
    if (!this.isConnected || !this.canReadCaptured || this.inbox?.mode !== "local_capture") return;
    this.#reading = id;
    this.message = undefined;
    this.unavailable = undefined;
    const generation = ++this.#messageGeneration;
    if (this.messageFailure?.id !== id) this.messageFailure = undefined;
    const current = () =>
      this.isConnected &&
      this.canReadCaptured &&
      this.inbox?.mode === "local_capture" &&
      generation === this.#messageGeneration;
    try {
      const message = await this.api.getTestEmail(id);
      if (!current()) return;
      this.message = message;
      this.messageFailure = undefined;
      await this.updateComplete;
      if (current()) this.renderRoot.querySelector("article")?.scrollIntoView({ block: "nearest" });
    } catch (error) {
      if (!current()) return;
      this.message = undefined;
      const code = codeOf(error);
      if (
        [
          "email.message_not_found",
          "authorization.not_permitted",
          "email.test_inbox_unavailable",
        ].includes(code)
      ) {
        this.messageFailure = undefined;
        this.#reading = undefined;
        this.#refuse(id, code);
      } else this.messageFailure = { id, error };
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

  @state() private retrySettings?: () => Promise<unknown>;
  readonly #settingsFailure: VenueConnectionFailure = (failed, retry) => {
    this.retrySettings = failed ? retry : undefined;
  };

  @state() private retryGuest?: () => Promise<unknown>;
  readonly #guestFailure: VenueConnectionFailure = (failed, retry) => {
    this.retryGuest = failed ? retry : undefined;
  };

  @state() private retryReport?: () => Promise<unknown>;
  readonly #reportFailure: VenueConnectionFailure = (failed, retry) => {
    this.retryReport = failed ? retry : undefined;
  };

  #connectionPanel() {
    const retries: Array<() => Promise<unknown>> = [];
    if (this.canManage && this.retryGuest) retries.push(this.retryGuest);
    if (this.canManage && this.retryReport) retries.push(this.retryReport);
    if (this.canManage && this.retrySettings) retries.push(this.retrySettings);
    if (isUnreachableReadError(this.#queries.failure("getEmailInbox")?.error))
      retries.push(() => this.#load());
    if (this.canReadCaptured) {
      if (isUnreachableReadError(this.#queries.failure("getEmailFailures")?.error))
        retries.push(() => this.#observeFailures());
      const message = this.messageFailure;
      if (message && isUnreachableReadError(message.error))
        retries.push(() => this.#open(message.id));
    }
    return retries.length
      ? html`<div data-test="connection-error">
          ${dashboardReadNotice({ code: "connection.failed" }, () => Promise.all(retries.map((retry) => retry())))}
        </div>`
      : nothing;
  }

  #renderInboxPanel(): TemplateResult | typeof nothing {
    const failure = this.#queries.failure("getEmailInbox");
    if (!failure || isUnreachableReadError(failure.error)) return nothing;
    return html`<div data-test="inbox-read-error">
      ${dashboardReadNotice(failure.error, () => this.#load(), t("email.load_failed"))}
    </div>`;
  }

  #renderInbox(): TemplateResult | typeof nothing {
    const { inbox } = this;
    if (!inbox)
      return this.#queries.failing("getEmailInbox")
        ? this.#renderInboxPanel()
        : this.#firstRead.render("email-inbox-loading");
    const local = inbox.mode === "local_capture";
    const paused = this.safeMode && !local && inbox.mode !== "smtp";
    return html`
      ${paused ? (this.canManage ? nothing : html`<p>Waitron Cloud · <span>${t("mode.safe.off")}</span></p>`) : html`<p class="status" data-test=${local ? "local-capture" : inbox.mode}>${t(`email.${inbox.mode}`)}</p>`}
      ${this.#renderInboxPanel()}
      ${
        local && this.canReadCaptured
          ? html`<div class="toolbar">
              <wt-button variant="secondary" data-test="refresh" @click=${() => void this.#load()}>
                ${t("email.refresh")}
              </wt-button>
            </div>`
          : nothing
      }
      ${
        this.unavailable === "authorization.not_permitted"
          ? html`${formMessage(codeMessage(this.unavailable))}
            ${emailAdminSignIn(this, "message-admin-sign-in")}`
          : local
            ? this.#messageNotice()
            : nothing
      }
      ${local && this.canReadCaptured ? this.#renderLocal(inbox) : nothing}
    `;
  }

  #renderLocal(inbox: EmailInbox): TemplateResult {
    const { messageFailure } = this;
    return html`
      ${
        inbox.messages.length === 0
          ? html`<div class="empty-list" data-test="inbox-empty">
              ${emptyReadMessage(t("email.empty"))}
            </div>`
          : html`<ol class="message-list">
              ${inbox.messages.map(
                (message) =>
                  html`<li>
                    ${itemEditLink({
                      test: `message-${message.id}`,
                      href: `/email/message/${encodePathSegment(message.id)}`,
                      disabled: false,
                      open: () => void this.#follow(message.id),
                      content: html`
                        <strong>${message.subject}</strong>
                        <span>${displayAddress(message.to[0] ?? { name: "", address: "" })}</span>
                        <span>${message.snippet}</span>
                      `,
                    })}
                  </li>`,
              )}
            </ol>`
      }
      ${
        messageFailure && !isUnreachableReadError(messageFailure.error)
          ? html`<div class="load-error" data-test="message-read-error">
              ${dashboardReadNotice(
                messageFailure.error,
                () => this.#open(messageFailure.id),
                t("email.message_load_failed"),
              )}
            </div>`
          : this.message
            ? this.#renderMessage(this.message)
            : nothing
      }
    `;
  }

  #renderMessage(message: TestEmail): TemplateResult {
    const link = this.#accountLink(message.text);
    return html`<article>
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

  #messageNotice() {
    return this.#refusals.render(
      this.unavailable ? codeMessage(this.unavailable) : null,
      t("action.close"),
    );
  }

  #renderFailures() {
    const notice =
      this.inbox &&
      this.inbox.mode !== "local_capture" &&
      this.unavailable !== "authorization.not_permitted"
        ? this.#messageNotice()
        : nothing;
    if (!this.canReadCaptured) return notice;
    const failed = this.#queries.failure("getEmailFailures");
    const feed = this.failures;
    const pause = failed ? undefined : feed?.pause;
    const feedback = this.resumeFeedback;
    const spokenFor = isUnreachableReadError(failed?.error);
    if (spokenFor && !feed?.entries.length && !feedback) return notice;
    const heading = html`<h2>${t("email.failures.title")}</h2>`;
    if (!failed && !feed && !feedback) {
      return this.failures === undefined
        ? html`<section>
            ${heading}${this.#failuresRead.render("email-failures-loading", !this.#inboxPending)}${notice}
          </section>`
        : notice;
    }
    return html`<section>
      ${heading}
      ${
        pause
          ? html`<div class="status pause">
              <p>${t("email.pause.notice")}</p>
              ${
                pause.operatorRequired
                  ? html`<p>${t("email.pause.operator")}</p>`
                  : html`<p>${t("email.pause.review")}</p>
                      ${feedback === "failed" ? formMessage(t("email.pause.failed")) : nothing}
                      <wt-button
                        .loading=${this.resumeRequest !== undefined}
                        @click=${() => void this.#resumePaidMail(pause.pauseId)}
                        >${t("email.pause.resume")}</wt-button
                      >`
              }
            </div>`
          : nothing
      }
      ${feedback === "resumed" ? html`<p><wt-notice duration="0">${t("email.pause.resumed")}</wt-notice></p>` : nothing}
      ${feedback === "failed" && (!pause || pause.operatorRequired) ? formMessage(t("email.pause.failed")) : nothing}
      ${
        failed && !spokenFor
          ? html`<div class="failures-error" data-test="failures-read-error">
              ${dashboardReadNotice(
                failed.error,
                () => this.#observeFailures(),
                t("email.failures.load_failed"),
              )}
            </div>`
          : nothing
      }
      ${notice}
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
          : feed && !failed
            ? html`<div class="empty-list" data-test="failures-empty">
                ${emptyReadMessage(t("email.failures.empty"))}
              </div>`
            : nothing
      }
      ${feed?.olderCount ? html`<p>${fill("email.failures.more", { count: numberFormat(currentLocale(), {}).format(feed.olderCount) })}</p>` : nothing}
    </section>`;
  }

  get #inboxPending(): boolean {
    return !this.inbox && !this.#queries.failing("getEmailInbox");
  }
  readonly #firstRead = new FirstListRead(this, () => this.#inboxPending);
  readonly #failuresRead = new FirstListRead(
    this,
    () =>
      this.canReadCaptured &&
      this.failures === undefined &&
      !this.#queries.failing("getEmailFailures"),
  );
  override render(): TemplateResult {
    return html`
      <h1>${t("email.title")}</h1>
      ${this.#connectionPanel()}
      ${this.canManage ? html`<p><a class="guide" href=${guideHref("email.set-up")}>${t("email.settings.guide")}</a></p>` : nothing}
      ${this.canManage ? html`<dashboard-email-settings-panel .safeMode=${this.safeMode} .onConnectionFailure=${this.#settingsFailure} .onGuestFailure=${this.#guestFailure} .onReportFailure=${this.#reportFailure} .api=${this.api} .intent=${this.intent} .canConfigureDailyReport=${this.canConfigureDailyReport}></dashboard-email-settings-panel>` : nothing}
      ${this.#renderInbox()} ${this.#renderFailures()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-email-screen": EmailScreen;
  }
}
