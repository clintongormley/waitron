import { clockDepartment } from "./clock-department.js";
import type { TillOwnTime } from "../screens/till-own-time.js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { TillApi } from "../api/client.js";
import { currentLocale, t } from "../i18n/t.js";
import {
  failedTillRead,
  watchFirstRead,
  type FirstReadStage,
  type FailedReadView,
} from "../state/first-read.js";
import {
  accountGroupStyles,
  accountSettingsRows,
  type OwnAccountSetting,
} from "../screens/till-own-account-editor.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { menuPanelButtonStyles } from "./menu-panel-button-styles.js";
import { trackDialog } from "./track-dialog.js";
import "@waitron/ui/src/components/wt-placeholder.js";

export interface SignedInAccount {
  time?: TillOwnTime;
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
      gap: var(--wt-space-4);
    }
    till-signed-in-account .account-group {
      position: relative;
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    till-signed-in-account .account-group > wt-menu-row:not([divider]),
    till-signed-in-account .account-group > button[data-my-hours]:last-child {
      --wt-sheet-row-divider-width: 0px;
      --wt-menu-row-outer-divider: 0px;
    }
    till-signed-in-account .account-email {
      min-block-size: 1lh;
      color: var(--wt-color-text-muted);
      overflow-wrap: anywhere;
    }
    till-signed-in-account wt-placeholder {
      inline-size: calc(7 * var(--wt-space-4));
      block-size: var(--wt-space-3);
    }
    .account-email wt-placeholder {
      margin-block-start: var(--wt-space-1);
      inline-size: min(calc(10 * var(--wt-space-4)), 100%);
    }
    .account-phone-placeholder {
      position: absolute;
      inset-inline-end: var(--wt-menu-row-padding-end, var(--wt-space-4));
      inset-block-end: calc((var(--wt-menu-row-height) - var(--wt-space-3)) / 2);
    }
    .account-read-notice {
      ${menuPanelButtonStyles}
      margin-inline: var(--wt-space-5);
    }
    .account-read-notice wt-button::part(button) {
      justify-content: center;
    }
  `,
];

@customElement("till-signed-in-account")
class TillSignedInAccount extends LitElement {
  @property({ attribute: false }) clock: TillOwnTime["clockState"] = null;
  @property({ attribute: false }) account!: SignedInAccount;
  @property({ attribute: false }) displayName = "";
  @property({ attribute: false }) rows: TemplateResult | typeof nothing = nothing;
  @property({ attribute: false }) openPin!: () => void;
  @state() private details?: { email: string | null; telephone: string | null };
  @state() private failure?: FailedReadView;
  @state() private readStage?: FirstReadStage;
  @state() private setting?: Exclude<OwnAccountSetting, "pin">;
  #stopReadNotice?: () => void;

  override createRenderRoot() {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#stopReadNotice?.();
    this.#stopReadNotice = undefined;
    super.disconnectedCallback();
  }

  async #load(): Promise<void> {
    const { api, personId } = this.account;
    this.details = this.failure = undefined;
    this.readStage = undefined;
    const stop = watchFirstRead((stage) => (this.readStage = stage));
    this.#stopReadNotice = stop;
    try {
      const { visit, email, telephone, personId: answered } = await api.resume(personId);
      if (this.#stopReadNotice !== stop) return;
      if (visit || answered !== personId || email === undefined || telephone === undefined)
        this.failure = { failed: "visit.details_failed" };
      else this.details = { email, telephone };
    } catch (error) {
      if (this.#stopReadNotice === stop)
        this.failure = failedTillRead(error, "visit.details_failed");
    } finally {
      stop();
      if (this.#stopReadNotice === stop) {
        this.#stopReadNotice = undefined;
        this.readStage = undefined;
      }
    }
  }

  #close = () => (this.setting = undefined);

  #onDialogKey(event: KeyboardEvent): void {
    if (event.key === "Escape" || event.key === "Tab") event.stopPropagation();
  }

  override render() {
    const placeholder = this.readStage !== undefined;
    const notice = this.failure ?? (this.readStage === "placeholder" ? undefined : this.readStage);
    return html` <div class="floor-operator">
        <wt-initials .name=${this.displayName} .locale=${currentLocale()}></wt-initials>
        <div>
          <div class="floor-operator-name">${this.displayName}</div>
          <div class="account-email">
            ${this.details?.email ?? (placeholder ? html`<wt-placeholder></wt-placeholder>` : nothing)}
          </div>
        </div>
      </div>
      ${notice ? html`<div class="account-read-notice" data-keep-open>${firstReadNotice(notice, this.failure ? () => this.#load() : undefined, true)}</div>` : nothing}
      ${clockDepartment(this.clock, this.account.time?.clockActionBusy ?? true, () => (this.setting = "department"))}
      ${this.rows}
      ${accountSettingsRows(
        (setting) => {
          if (setting === "pin") this.openPin();
          else this.setting = setting;
        },
        this.details?.telephone,
        placeholder,
      )}
      <wt-dialog
        ${trackDialog()}
        full-screen
        data-keep-open
        .open=${this.setting !== undefined}
        .ariaLabel=${t(this.setting === "department" ? "clock.department" : this.setting === "language" ? "shell.language" : "visit.phone")}
        @wt-close=${this.#close}
        @keydown=${this.#onDialogKey}
      >
        ${
          this.setting
            ? html`<till-own-account-editor
                signedIn
                .time=${this.account.time}
                .api=${this.account.api}
                .view=${this.setting}
                .telephone=${this.details?.telephone ?? null}
                .done=${this.#close}
                .phoneSaved=${(telephone: string | null) => {
                  if (this.details) this.details = { ...this.details, telephone };
                }}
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
