import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, formMessage, formMessageStyles, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { dispatchSetupGoto } from "../events.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { t } from "../i18n/t.js";

@customElement("setup-cloud-sign-in-screen")
export class SetupCloudSignInScreen extends LitElement {
  static override styles = [baseStyles, pageTitleStyles, formMessageStyles];

  @property({ attribute: false }) start!: (isCurrent: () => boolean) => Promise<void>;
  @property({ attribute: false }) failure?: "error" | "expired";
  @property({ attribute: false }) boxName?: string;
  @state() private busy = false;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  async #signIn(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.failure = undefined;
    try {
      await this.start(() => this.isConnected);
    } catch {
      this.failure = "error";
      this.busy = false;
    }
  }

  override render() {
    return html`
      <h1>${t("cloud_sign_in.heading")}</h1>
      <p>${t("cloud_sign_in.copy")}</p>
      ${this.boxName ? html`<p data-test="box-name">${t("cloud_sign_in.box")} <strong>${this.boxName}</strong></p>` : nothing}
      ${formMessage(this.failure ? t(`cloud_sign_in.${this.failure}`) : "")}
      <wt-form-actions>
        <wt-button
          data-test="skip"
          variant="ghost"
          @click=${() => dispatchSetupGoto(this, "venue")}
        >
          ${t("cloud_sign_in.skip")}
        </wt-button>
        <wt-button
          data-test="sign-in"
          variant="primary"
          .disabled=${this.busy}
          @click=${() => void this.#signIn()}
        >
          ${t("cloud_sign_in.sign_in")}
        </wt-button>
      </wt-form-actions>
    `;
  }
}
