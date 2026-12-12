import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { TillApi } from "../api/client.js";
import { currentLocale, t } from "../i18n/t.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import {
  accountGroupStyles,
  accountSettingsRows,
  type OwnAccountSetting,
} from "../screens/till-own-account-editor.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { trackDialog } from "./track-dialog.js";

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
  @state() private details?: { email: string | null; telephone: string | null };
  @state() private failure?: FailedReadView;
  @state() private setting?: OwnAccountSetting;

  override createRenderRoot() {
    return this;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("account")) return;
    const previous = changed.get("account");
    const { api, personId, session } = this.account;
    if (previous?.api === api && previous.personId === personId && previous.session === session)
      return;
    this.setting = undefined;
    void this.#load();
  }

  async #load(): Promise<void> {
    const { api, personId, session } = this.account;
    const current = () =>
      this.isConnected &&
      this.account.api === api &&
      this.account.personId === personId &&
      this.account.session === session;
    this.details = this.failure = undefined;
    try {
      const { visit, email, telephone, personId: answered } = await api.resume(personId);
      if (!current()) return;
      if (visit || answered !== personId || email === undefined || telephone === undefined)
        this.failure = { failed: "visit.details_failed" };
      else this.details = { email, telephone };
    } catch (error) {
      if (current()) this.failure = failedTillRead(error, "visit.details_failed");
    }
  }

  #close = () => (this.setting = undefined);

  #open(setting: OwnAccountSetting): void {
    if (setting === "pin") {
      this.account.confirmPinChange(() => {
        if (this.isConnected) this.setting = setting;
      });
    } else this.setting = setting;
  }

  override render() {
    const label =
      this.setting === "language"
        ? "shell.language"
        : this.setting === "phone"
          ? "visit.phone"
          : "visit.change_pin";
    return html` <div class="floor-operator">
        <wt-initials .name=${this.displayName} .locale=${currentLocale()}></wt-initials>
        <div>
          <div class="floor-operator-name">${this.displayName}</div>
          ${this.details?.email ? html`<div class="account-email">${this.details.email}</div>` : nothing}
        </div>
      </div>
      ${this.failure ? html`<div data-keep-open>${firstReadNotice(this.failure, () => void this.#load(), true)}</div>` : nothing}
      ${this.rows} ${accountSettingsRows((setting) => this.#open(setting), this.details?.telephone)}
      <wt-dialog
        ${trackDialog()}
        full-screen
        data-keep-open
        .open=${this.setting !== undefined}
        .ariaLabel=${t(label)}
        @wt-close=${this.#close}
        @keydown=${(event: KeyboardEvent) => {
          if (event.key === "Escape" || event.key === "Tab") event.stopPropagation();
        }}
      >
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
                .pinChanged=${() => this.account.pinChanged()}
              ></till-own-account-editor>`
            : nothing
        }
      </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-signed-in-account": TillSignedInAccount;
  }
}
