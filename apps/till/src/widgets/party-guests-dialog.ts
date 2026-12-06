import { LitElement, css, html, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { trackDialog } from "./track-dialog.js";
import { baseStyles, focusFirstInvalid, draftScopeFor, saveActionState } from "@waitron/ui";
import type { WtDialog, DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { MAX_GUEST_COUNT } from "@waitron/shared";
import { parseGuestCount, sameGuestCount } from "./guest-count.js";
import {
  countOf,
  decreaseLabel,
  focusCountRow,
  increaseLabel,
  submitCountOnEnter,
  textOf,
} from "./count-row.js";
import { t } from "../i18n/t.js";

export interface PartyGuestsDetail {
  /** null clears the count. */
  guestCount: number | null;
}

@customElement("till-party-guests-dialog")
export class TillPartyGuestsDialog extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    css`
      .fields {
        margin: var(--wt-space-4);
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        --wt-count-row-inset: 0;
        width: var(--wt-form-max-width);
        max-width: calc(100% - 2 * var(--wt-space-4));
      }

      .form-message {
        padding-inline: var(--wt-space-4);
      }
    `,
  ];

  /** The party's tables, as the heading names them. */
  @property() tables = "";
  @property() backLabel = "";
  @property({ attribute: false }) panelInset = 0;
  @property() value = "";
  @property({ attribute: false }) savedValue: string | undefined;
  @property() refusal = "";

  @state() private attempted = false;

  @state() private active = true;
  #scope?: DraftScope<string>;
  #leave?: LeaveCoordinator;
  #baseline?: string;
  #storedChanged = false;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("savedValue")) this.#storedChanged = true;
    if (!this.isConnected || !this.active) return;
    if (!this.#scope) this.#track();
    if (this.#storedChanged) this.#followStored();
  }

  #track(): void {
    this.#baseline ??= this.savedValue ?? this.value;
    const { coordinator, scope } = draftScopeFor<string>(this, {
      id: this,
      current: () => this.value,
      snapshot: (value) => value,
      equal: sameGuestCount,
      restore: (value) => (this.value = value),
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#baseline);
  }

  /** A count stored elsewhere while the window is open becomes what Save compares against, and
   * replaces the field only while the field still reads the previous stored count. */
  #followStored(): void {
    this.#storedChanged = false;
    const stored = this.savedValue;
    if (stored === undefined || sameGuestCount(stored, this.#baseline!)) return;
    if (sameGuestCount(this.value, this.#baseline!)) this.value = stored;
    this.#baseline = stored;
    this.#scope!.commit(stored);
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  override async firstUpdated(): Promise<void> {
    await this.renderRoot.querySelector<WtDialog>("wt-dialog")!.updateComplete;
    await focusCountRow(this.renderRoot.querySelector("wt-count-row")!);
  }

  #invalid(): boolean {
    return this.attempted && parseGuestCount(this.value) === undefined;
  }

  #fieldError(): string {
    if (this.#invalid()) return t("seat.guest_count_invalid");
    return this.refusal;
  }

  #onCount(event: CustomEvent<{ value: number | null }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.active) return;
    this.value = textOf(event.detail.value);
    this.#scope?.changed();
    this.refusal = "";
  }

  async #save(): Promise<void> {
    if (!this.isConnected || !this.active) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.attempted = true;
    this.refusal = "";
    const parsed = parseGuestCount(this.value);
    if (parsed === undefined) {
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    this.#baseline = this.value;
    this.#scope?.commit(this.value);
    this.dispatchEvent(
      new CustomEvent<PartyGuestsDetail>("party-guests-confirm", {
        detail: parsed,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#reportClose();
  }

  #reportClose(): void {
    this.dispatchEvent(new CustomEvent("party-guests-cancel", { bubbles: true, composed: true }));
  }

  override render() {
    const error = this.#fieldError();
    const saveAction = saveActionState(this.#scope);
    const title = t("table.guests_title").replace("{tables}", () => this.tables);
    return html`<wt-dialog
      ${trackDialog()}
      full-screen
      .panelInset=${this.panelInset}
      aria-label=${title}
      .open=${this.active}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <wt-full-screen-panel body-label=${title}>
        <wt-top-bar
          slot="header"
          .heading=${t("table.action_guests")}
          .backLabel=${this.backLabel || t("action.back")}
          @wt-back=${() => void this.renderRoot.querySelector("wt-dialog")!.requestClose("navigation")}
        ></wt-top-bar>
        <div class="fields">
          <wt-count-row
            name="guestCount"
            clearable
            .min=${1}
            .max=${MAX_GUEST_COUNT}
            .label=${t("seat.guest_count")}
            .decreaseLabel=${decreaseLabel}
            .increaseLabel=${increaseLabel}
            .value=${live(countOf(this.value))}
            .error=${error}
            @wt-count-change=${(event: CustomEvent<{ value: number | null }>) =>
              this.#onCount(event)}
            @keydown=${(event: KeyboardEvent) =>
              submitCountOnEnter(
                event,
                this.shadowRoot!.querySelector<HTMLElement>("[data-guests-save]"),
              )}
          ></wt-count-row>
        </div>
        <div slot="footer">
          ${formMessage(error === "" ? "" : t("form.fix_fields"))}
          <wt-foot-button-bar>
            <wt-button
              data-guests-save
              variant=${saveAction.variant}
              ?disabled=${saveAction.unchanged || this.#invalid()}
              @click=${() => void this.#save()}
            >
              ${t("table.guests_save")}
            </wt-button>
          </wt-foot-button-bar>
        </div>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-party-guests-dialog": TillPartyGuestsDialog;
  }
}
