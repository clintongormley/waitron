import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, pageTitleStyles, type DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "./email-settings-panel.js";
import type { DashboardApi } from "../api/client.js";
import type {
  EmailFailures,
  EmailInbox,
  TestEmail,
  TestEmailAddress,
} from "../api/email-theme-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import { LocaleChangeController } from "../state/locale-controller.js";

const displayAddress = (address: TestEmailAddress): string =>
  address.name === "" ? address.address : `${address.name} <${address.address}>`;

type DeliveryFailure = EmailFailures["entries"][number];

@customElement("dashboard-email-screen")
export class EmailScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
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
      .toolbar {
        margin: var(--wt-space-3) 0;
      }
      .message-list {
        list-style: none;
        display: grid;
        gap: var(--wt-space-2);
        margin: 0;
      }
      .message-list button {
        width: 100%;
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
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
      wt-data-table {
        --wt-table-cell-padding-inline: var(--wt-space-2);
      }
      wt-data-table::part(failure-cell) {
        overflow-wrap: anywhere;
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
  @state() private failures: EmailFailures | null = null;
  @state() private inbox?: EmailInbox;
  @state() private message?: TestEmail;
  @state() private errorKey: string | null = null;

  constructor() {
    super();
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
    this.failures = null;
    this.failureError = undefined;
    if (!this.canReadCaptured) return;
    void this.#failureQueries
      .watch(
        "getEmailFailures",
        [],
        (value) => {
          this.failures = value;
          this.failureError = undefined;
        },
        { passive: true },
      )
      .catch(() => undefined);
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
    if (!failed && !feed) return nothing;
    const date = new Intl.DateTimeFormat(currentLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const columns: DataTableColumn<DeliveryFailure>[] = [
      {
        key: "recipient",
        label: t("email.to"),
        cell: (row) => row.recipient ?? t("email.failures.no_address"),
      },
      {
        key: "class",
        label: t("email.failures.message"),
        cell: (row) => t(`email.failures.${row.class}`),
      },
      {
        key: "failedAt",
        label: t("email.failures.when"),
        cell: (row) => date.format(new Date(row.failedAt)),
      },
      {
        key: "reason",
        label: t("email.failures.reason"),
        cell: (row) => t(`email.failures.${row.reason}`),
      },
    ];
    return html`<section>
      <h2>${t("email.failures.title")}</h2>
      ${failed ? html`<p class="error" role="status">${codeMessage(failed)}</p>` : nothing}
      ${
        feed?.entries.length
          ? html`<wt-data-table
              wrap-to-fit
              aria-label=${t("email.failures.title")}
              .rows=${feed.entries}
              .rowCellParts=${() => "failure-cell"}
              .columns=${columns}
              .rowKey=${(row: DeliveryFailure) => row.messageId}
            ></wt-data-table>`
          : feed
            ? html`<p class="empty">${t("email.failures.empty")}</p>`
            : nothing
      }
      ${feed?.olderCount ? html`<p>${fill("email.failures.more", { count: new Intl.NumberFormat(currentLocale()).format(feed.olderCount) })}</p>` : nothing}
    </section>`;
  }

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
            : nothing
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
