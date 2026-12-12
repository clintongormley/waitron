import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { TillApi } from "../api/client.js";
import { currentLocale } from "../i18n/t.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import {
  accountGroupStyles,
  accountSettingsRows,
  type OwnAccountSetting,
} from "../screens/till-own-account-editor.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";

export interface SignedInAccount {
  api: TillApi;
  personId: string;
  session: number;
  confirmPinChange(open: () => void): void;
  pinChanged(): void;
}

export const signedInAccountStyles = [
  accountGroupStyles,
  firstReadNoticeStyles,
  css`
    till-signed-in-account {
      display: grid;
      gap: var(--wt-space-3);
    }
    .account-email {
      color: var(--wt-color-text-muted);
      overflow-wrap: anywhere;
    }
  `,
];

@customElement("till-signed-in-account")
class TillSignedInAccount extends LitElement {
  @property({ attribute: false }) account!: SignedInAccount;
  @property({ attribute: false }) displayName = "";
  @property({ attribute: false }) rows: TemplateResult | typeof nothing = nothing;
  @property({ attribute: false }) openPin!: () => void;
  @state() private details?: { email: string | null; telephone: string | null };
  @state() private failure?: FailedReadView;
  @state() private setting?: Exclude<OwnAccountSetting, "pin">;

  override createRenderRoot() {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  async #load(): Promise<void> {
    const { api, personId } = this.account;
    this.details = this.failure = undefined;
    try {
      const { visit, email, telephone, personId: answered } = await api.resume(personId);
      if (!this.isConnected) return;
      if (visit || answered !== personId || email === undefined || telephone === undefined)
        this.failure = { failed: "visit.details_failed" };
      else this.details = { email, telephone };
    } catch (error) {
      if (this.isConnected) this.failure = failedTillRead(error, "visit.details_failed");
    }
  }

  #close = () => (this.setting = undefined);

  override render() {
    return html` <div class="floor-operator">
        <wt-initials .name=${this.displayName} .locale=${currentLocale()}></wt-initials>
        <div>
          <div class="floor-operator-name">${this.displayName}</div>
          ${this.details?.email ? html`<div class="account-email">${this.details.email}</div>` : nothing}
        </div>
      </div>
      ${this.failure ? html`<div data-keep-open>${firstReadNotice(this.failure, () => void this.#load(), true)}</div>` : nothing}
      ${this.rows}
      ${accountSettingsRows((setting) => {
        if (setting === "pin") this.openPin();
        else this.setting = setting;
      }, this.details?.telephone)}
      ${
        this.setting
          ? html`<till-own-account-editor
              signedIn
              .api=${this.account.api}
              .view=${this.setting}
              .telephone=${this.details?.telephone ?? null}
              .done=${this.#close}
              .phoneSaved=${(telephone: string | null) => {
                if (this.details) this.details = { ...this.details, telephone };
              }}
            ></till-own-account-editor>`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-signed-in-account": TillSignedInAccount;
  }
}
