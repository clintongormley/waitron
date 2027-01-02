import { unreachableWords, readStyles, failedRead } from "../widgets/read-state.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, buttonRowStyles, fitButtonRow, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { introStyles } from "../form-styles.js";
import { initialOwnerWords } from "../i18n/initial-owner-strings.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";

/** Held as one value because the message and whether to offer a retry answer the same check. */
export interface ConnectionFailure {
  unreachable?: boolean;
  message: () => string;
  /** False when retrying is pointless, so the screen drops its Continue action entirely. */
  canRetry: boolean;
}

/**
 * `fetch` rejects when nothing answers, and `SetupApi` rejects with a `status` when the server did,
 * so a status means an HTTP server answered. A 404 tells us the setup route was unavailable at this
 * address, including when a proxy or a different server answers.
 */
export function describeConnectionFailure(error: unknown): ConnectionFailure {
  const status = (error as { status?: number } | null)?.status;
  if (status === 404)
    return { message: () => t("shell.connection.setup_unavailable"), canRetry: false };
  if (status !== undefined)
    return { message: () => initialOwnerWords(currentLocale()).statusUnreadable, canRetry: true };
  return { message: unreachableWords, canRetry: true, unreachable: true };
}

/**
 * `isSecureContext` and a successful fetch cannot tell a trusted certificate from a warning the
 * operator clicked past (measured for #330 on Chrome 153: past the warning, `isSecureContext` was
 * true and a fetch answered 200), so this screen asks the operator to read the address bar and never
 * reports a verdict. Continue and Join or recover only check that the server answers.
 */
@customElement("setup-connection-screen")
export class SetupConnectionScreen extends LitElement {
  static override styles = [
    readStyles,
    baseStyles,
    buttonRowStyles,
    pageTitleStyles,
    introStyles,
    css`
      :host {
        display: block;
      }
      wt-form-actions {
        margin-top: var(--wt-space-4);
      }
      /* The browser's own warning, shown the way the browser shows it. The literal words carry the
         meaning; the colour is emphasis, so nothing is lost to a reader who cannot see it. */
      .warning-words {
        color: var(--wt-color-danger);
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];
  @property({ type: Boolean }) unreachable = false;
  @property() errorMessage?: string;
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  @property({ type: Boolean }) checking = false;
  /** Set when retrying cannot help, so Continue and Join or recover are withheld. Install
   * certificate stays: the certificate still needs trusting to use this server. */
  @property({ type: Boolean }) setupUnavailable = false;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override render(): TemplateResult {
    return html`
      <h1>${t("connection.heading")}</h1>
      <p class="intro" data-test="instructions">
        ${t("connection.check_address_bar")}
        <span class="warning-words" data-test="warning-words">${t("connection.warning_words")}</span
        >${t("connection.install_before_continuing")}
      </p>
      ${
        this.setupUnavailable
          ? nothing
          : html`<p class="intro" data-test="join-hint">${t("connection.join_hint")}</p>`
      }
      ${this.retryRead && this.errorMessage ? failedRead(this.errorMessage, this.retryRead, this.unreachable) : nothing}
      <wt-form-actions stacked .error=${this.retryRead ? "" : (this.errorMessage ?? "")}>
        <div class="button-row" ${fitButtonRow()}>
          <wt-button
            variant="secondary"
            data-test="trust-help"
            @click=${() => window.open("/setup/trust", "_blank", "noopener")}
            >${t("connection.install_certificate")}</wt-button
          >
          ${
            this.setupUnavailable
              ? nothing
              : html`<wt-button
                    variant="secondary"
                    data-test="join"
                    ?disabled=${this.checking}
                    @click=${() => this.dispatchEvent(new CustomEvent("connection-join"))}
                    >${t("connection.join")}</wt-button
                  ><wt-button
                    variant="primary"
                    data-test="continue"
                    ?disabled=${this.checking}
                    @click=${() => this.dispatchEvent(new CustomEvent("connection-continue"))}
                  >
                    ${this.checking ? t("connection.checking") : t("connection.continue")}
                  </wt-button>`
          }
        </div>
      </wt-form-actions>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-connection-screen": SetupConnectionScreen;
  }
}
