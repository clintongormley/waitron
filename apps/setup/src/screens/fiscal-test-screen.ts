import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, formMessage, formMessageStyles, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { actionsStyles } from "../form-styles.js";
import { dispatchFiscalTestRequested, dispatchSetupGoto } from "../events.js";
import { t } from "../i18n/t.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";

const CERTIFICATE_NOT_ACCEPTED = "fiscal.certificate_not_accepted";

@customElement("setup-fiscal-test-screen")
export class SetupFiscalTestScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    actionsStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }
      .form-message + .actions {
        margin-top: 0;
      }
      .success {
        color: var(--wt-color-success);
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  @property() nextScreen: "review" | "email" = "review";
  @property() status?: "accepted" | "rejected" | "uncertain";
  @property({ attribute: false }) rejections: { code: string | null; message: string | null }[] =
    [];
  @property({ type: Boolean }) running = false;
  @property() errorMessage?: string;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override render(): TemplateResult {
    return html`
      <h1>${t("fiscal_test.heading")}</h1>
      <p>${t("fiscal_test.intro")}</p>
      <p>${t("fiscal_test.name_limit")}</p>
      ${
        this.status === "accepted"
          ? html`<p class="success" role="status">${t("fiscal_test.accepted")}</p>`
          : this.status === "rejected"
            ? formMessage(
                html`<span>
                    ${t(
                      this.rejections.some(({ code }) => code === CERTIFICATE_NOT_ACCEPTED)
                        ? "fiscal_test.certificate_not_accepted"
                        : "fiscal_test.rejected",
                    )}
                  </span>
                  ${this.rejections
                    .filter(({ code }) => code !== CERTIFICATE_NOT_ACCEPTED)
                    .map(
                      ({ code, message }) =>
                        html`<br />${code}${code && message ? ": " : ""}${message}`,
                    )} `,
              )
            : this.status === "uncertain"
              ? formMessage(t("fiscal_test.uncertain"))
              : this.errorMessage
                ? formMessage(this.errorMessage)
                : nothing
      }
      <div class="actions">
        <wt-button variant="ghost" @click=${() => dispatchSetupGoto(this, "cert")}
          >${t("fiscal_test.back")}</wt-button
        >
        ${
          this.status === "accepted"
            ? html`<wt-button
                variant="primary"
                data-test="continue"
                @click=${() => dispatchSetupGoto(this, this.nextScreen)}
                >${t("fiscal_test.continue")}</wt-button
              >`
            : html`<wt-button
                variant="primary"
                data-test="run"
                ?disabled=${this.running}
                @click=${() => dispatchFiscalTestRequested(this)}
                >${t(this.running ? "fiscal_test.running" : "fiscal_test.run")}</wt-button
              >`
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-fiscal-test-screen": SetupFiscalTestScreen;
  }
}
