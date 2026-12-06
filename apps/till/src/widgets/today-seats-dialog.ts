import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { trackDialog } from "./track-dialog.js";
import { baseStyles, focusFirstInvalid, draftScopeFor, saveActionState } from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { floorQuestionStyles, floorSeatCount, seatsFrom } from "./floor-question.js";
import { focusCountRow, submitCountOnEnter, textOf } from "./count-row.js";
import { t } from "../i18n/t.js";

export interface TodaySeatsDetail {
  seats: number;
}

@customElement("till-today-seats-dialog")
export class TillTodaySeatsDialog extends LitElement {
  static override styles = [
    baseStyles,
    floorQuestionStyles,
    css`
      .join .question {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
      .join .required {
        color: var(--wt-color-danger);
      }
      .join wt-count-row::part(label) {
        display: none;
      }
    `,
  ];

  @property() heading = "";
  @property({ attribute: false }) seats: number | null = null;
  @property() action: "join" | "save" = "save";
  @property({ attribute: false }) guestCount: number | null = null;

  @state() private value = "";
  @state() private attempted = false;
  @state() private active = true;
  #scope?: DraftScope<string>;
  #leave?: LeaveCoordinator;
  #baseline?: string;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override willUpdate(): void {
    if (!this.isConnected || !this.active || this.#scope) return;
    if (this.#baseline === undefined) {
      this.#baseline = this.seats !== null && this.seats > 0 ? String(this.seats) : "";
      this.value = this.#baseline;
    }
    const { coordinator, scope } = draftScopeFor<string>(this, {
      id: this,
      current: () => this.value,
      snapshot: (value) => value,
      equal: (a, b) => {
        const [x, y] = [seatsFrom(a), seatsFrom(b)];
        return x !== null && y !== null ? x === y : a.trim() === b.trim();
      },
      restore: (value) => (this.value = value),
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#baseline);
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  override async firstUpdated(): Promise<void> {
    await this.renderRoot.querySelector("wt-step-sheet")!.updateComplete;
    await focusCountRow(this.renderRoot.querySelector("wt-count-row")!);
  }

  #actionState() {
    return saveActionState(this.#scope, {
      savableAtOpen: this.action === "join" && seatsFrom(this.value) !== null,
    });
  }

  #invalid(): boolean {
    return this.attempted && seatsFrom(this.value) === null;
  }

  #error(): string {
    if (!this.#invalid()) return "";
    return this.value.trim() === "" ? t("floor.seats_missing") : t("floor.seats_invalid");
  }

  #onCount(event: CustomEvent<{ value: number | null }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.active) return;
    this.value = textOf(event.detail.value);
    this.#scope?.changed();
  }

  async #confirm(): Promise<void> {
    if (!this.isConnected || !this.active) return;
    if (this.#actionState().unchanged) return;
    this.attempted = true;
    const seats = seatsFrom(this.value);
    if (seats === null) {
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    this.#baseline = this.value;
    this.#scope?.commit(this.value);
    this.dispatchEvent(
      new CustomEvent<TodaySeatsDetail>("today-seats-confirm", {
        detail: { seats },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async #cancel(reason: LeaveReason): Promise<void> {
    if (!this.isConnected || !this.active) return;
    if (
      this.#leave &&
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) !== "proceeded"
    )
      return;
    if (!this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(new CustomEvent("today-seats-cancel", { bubbles: true, composed: true }));
  }

  override render() {
    const invalid = this.#invalid();
    const actionState = this.#actionState();
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      centered
      .open=${this.active}
      aria-label=${this.heading}
      @wt-step-sheet-dismiss=${(
        event: CustomEvent<{ reason: "escape" | "backdrop" | "swipe" }>,
      ) => {
        event.stopPropagation();
        void this.#cancel(event.detail.reason === "swipe" ? "cancel" : event.detail.reason);
      }}
    >
      <h2 slot="heading">${this.heading}</h2>
      <div class=${this.action === "join" ? "fields join" : "fields"}>
        ${this.action === "join" ? html`<p class="question">${t("floor.seats_question")} <span class="required" aria-hidden="true">*</span></p>` : nothing}
        ${floorSeatCount({
          value: this.value,
          error: this.#error(),
          guestCount: this.guestCount,
          onChange: (event) => this.#onCount(event),
          onKeydown: (event) =>
            submitCountOnEnter(event, this.renderRoot.querySelector("[data-seats-action]")),
        })}
        <wt-foot-button-bar layout="row">
          <wt-button
            data-seats-cancel
            variant="secondary"
            @click=${() => void this.#cancel("cancel")}
          >
            ${t("action.cancel")}
          </wt-button>
          <wt-button
            data-seats-action
            variant=${actionState.variant}
            ?disabled=${actionState.unchanged || invalid}
            @click=${() => void this.#confirm()}
          >
            ${t(this.action === "join" ? "floor.seats_join" : "floor.seats_save")}
          </wt-button>
        </wt-foot-button-bar>
      </div>
    </wt-step-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-today-seats-dialog": TillTodaySeatsDialog;
  }
}
