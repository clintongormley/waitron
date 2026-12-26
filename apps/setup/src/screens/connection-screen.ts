import { readStyles, failedRead } from "../widgets/read-state.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { introStyles } from "../form-styles.js";
import { t } from "../i18n/t.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";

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
      <wt-form-actions .error=${this.retryRead ? "" : (this.errorMessage ?? "")}>
        <wt-button
          slot="start"
          variant="secondary"
          data-test="trust-help"
          @click=${() => window.open("/setup/trust", "_blank", "noopener")}
          >${t("connection.install_certificate")}</wt-button
        >
        ${
          this.setupUnavailable
            ? nothing
            : html`<wt-button
                  slot="start"
                  variant="secondary"
                  data-test="join"
                  ?disabled=${this.checking}
                  @click=${() => this.dispatchEvent(new CustomEvent("connection-join"))}
                  >${t("connection.join")}</wt-button
                ><wt-button
                  slot="start"
                  variant="primary"
                  data-test="continue"
                  ?disabled=${this.checking}
                  @click=${() => this.dispatchEvent(new CustomEvent("connection-continue"))}
                >
                  ${this.checking ? t("connection.checking") : t("connection.continue")}
                </wt-button>`
        }
      </wt-form-actions>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-connection-screen": SetupConnectionScreen;
  }
}
