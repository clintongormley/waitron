import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { trackDialog } from "./track-dialog.js";
import {
  formMessage,
  formMessageStyles,
  baseStyles,
  EMPTY_REQUIRED,
  focusFirstInvalid,
  fieldFeedbackStyles,
  groupError,
  draftScopeFor,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-icon.js";
import { choiceControlRowStyles } from "@waitron/ui/src/choice-control-row.js";
import { textOf } from "./count-row.js";
import {
  floorQuestionStyles,
  floorSeatCount,
  knownGuestCount,
  seatsFrom,
} from "./floor-question.js";
import type { TableState } from "../api/floor-api.js";
import { countText, fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { totalSeats } from "../state/floor-map.js";
import { shownName, tablesTitle } from "../state/floor-today.js";

export interface SplitJoinedDetail {
  partIds: string[];
  seats: number | null;
}

interface Draft {
  chosen: string[];
  seats: string;
}

@customElement("till-split-joined-dialog")
export class TillSplitJoinedDialog extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    formMessageStyles,
    floorQuestionStyles,
    choiceControlRowStyles,
    css`
      fieldset {
        margin: var(--wt-space-1) 0 0;
        padding: 0;
        border: 0;
        min-inline-size: 0;
      }
      legend {
        margin-block-end: var(--wt-space-2);
        padding: 0;
        color: var(--wt-color-text-muted);
      }
      .choice-label {
        font-size: var(--wt-till-floor-choice-name-size);
      }
      .choice-seats,
      [data-guests-move] {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
      wt-foot-button-bar:only-child {
        padding-block-start: var(--wt-space-4);
      }
      p {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) joined!: TableState;
  @property({ attribute: false }) parts: TableState[] = [];
  @property() name = "";
  /** In a group's window, where the guests go for the tables ticked, one name per party. */
  @property({ attribute: false }) guestsMoveTo: (ticked: readonly string[]) => string[] = () => [];
  /** In a group's window, whether the tables ticked hold every table some party holds. */
  @property({ attribute: false }) strandsGuests: (ticked: readonly string[]) => boolean = () =>
    false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) refusal: { code: string; field?: string } | null = null;

  @state() private chosen: string[] = [];
  @state() private seats = "";
  @state() private attempted = false;
  @state() private refusalDismissed = false;
  @state() private active = true;
  @state() private seatStep = false;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  #baseline?: Draft;
  #seatsEdited = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (
      this.seatStep &&
      changed.has("parts") &&
      changed
        .get("parts")
        ?.some(
          (part, index, parts) =>
            parts.length !== this.parts.length || part.id !== this.parts[index]?.id,
        )
    ) {
      this.seatStep = false;
      this.chosen = [];
      this.#seatsEdited = false;
      this.attempted = false;
    }
    if (changed.has("refusal")) {
      this.refusalDismissed = false;
      if (this.refusal?.field === "partIds") this.seatStep = false;
    }
    if (!this.isConnected || !this.active) return;
    if (!this.#seatsEdited)
      this.seats = String(totalSeats(this.#left().map((part) => part.today?.seats ?? null)) ?? "");
    if (this.#scope) return;
    this.#baseline ??= { chosen: this.#picked(), seats: this.seats };
    const { coordinator, scope } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => ({ chosen: this.#picked(), seats: this.seats }),
      snapshot: (value) => ({ chosen: [...value.chosen], seats: value.seats }),
      equal: (a, b) => {
        const [x, y] = [seatsFrom(a.seats), seatsFrom(b.seats)];
        const sameSeats = x !== null && y !== null ? x === y : a.seats.trim() === b.seats.trim();
        return sameSeats && [...a.chosen].sort().join() === [...b.chosen].sort().join();
      },
      restore: (value) => {
        this.chosen = [...value.chosen];
        this.seats = value.seats;
      },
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

  /** Marks the current choice saved, so the holder can close the window without the leave question. */
  commit(): void {
    if (!this.isConnected || !this.active) return;
    this.#baseline = { chosen: this.#picked(), seats: this.seats };
    this.#scope?.commit(this.#baseline);
  }

  /** In display order. A seated pair defaults to moving the second table away. */
  #picked(): string[] {
    const picked = this.parts.map((part) => part.id).filter((id) => this.chosen.includes(id));
    return picked.length === 0 && this.#choiceKind() === "keep" ? [this.parts[1]!.id] : picked;
  }

  #choiceKind(): "empty-pair" | "keep" | "remove" {
    const [first, second] = this.parts;
    if (this.parts.length !== 2 || !first || !second) return "remove";
    if (first.party === null && second.party === null && this.joined.party === null)
      return "empty-pair";
    if (first.party !== null && first.party.id === second.party?.id) return "keep";
    return "remove";
  }

  #chosen(): string[] {
    return this.#choiceKind() === "empty-pair" ? [this.parts[1]!.id] : this.#picked();
  }

  #ready(): boolean {
    return this.#chosen().length > 0;
  }

  #left(): TableState[] {
    const chosen = this.#chosen();
    return this.parts.filter((part) => !chosen.includes(part.id));
  }

  #partsError(): string {
    if (!this.attempted) return "";
    if (this.#left().length === 0) return t("floor.split_all");
    if (this.strandsGuests(this.#chosen())) return t("floor.split_strands");
    return "";
  }

  #seatsError(): string {
    if (!this.attempted || !this.seatStep || seatsFrom(this.seats) !== null) return "";
    return this.seats.trim() === "" ? EMPTY_REQUIRED : t("floor.seats_invalid");
  }

  /** A refusal naming a field not shown goes to the foot, so it is never silent. */
  #shownRefusal(): { code: string; field?: string } | null {
    if (this.refusal === null || this.refusalDismissed) return null;
    if (this.refusal.field === "partIds" && this.#choiceKind() === "empty-pair")
      return { code: this.refusal.code };
    if (this.refusal.field === "seats" && !this.seatStep) return { code: this.refusal.code };
    return this.refusal;
  }

  #onChoose(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    if (!this.isConnected || !this.active || this.busy || input.disabled) return;
    this.chosen =
      input.type === "radio"
        ? this.parts.filter((part) => part.id !== input.value).map((part) => part.id)
        : input.checked
          ? [...this.#picked(), input.value]
          : this.#picked().filter((id) => id !== input.value);
    if (!this.#seatsEdited)
      this.seats = String(totalSeats(this.#left().map((part) => part.today?.seats ?? null)) ?? "");
    if (this.#shownRefusal()?.field === "partIds") this.refusalDismissed = true;
    this.#scope?.changed();
  }

  #onSeats(event: CustomEvent<{ value: number | null }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.active || this.busy) return;
    this.#seatsEdited = true;
    this.seats = textOf(event.detail.value);
    if (this.refusal?.field === "seats") this.refusalDismissed = true;
    this.#scope?.changed();
  }

  async #confirm(): Promise<void> {
    if (!this.isConnected || !this.active || this.busy) return;
    if (!this.#ready()) return;
    this.attempted = true;
    this.refusalDismissed = true;
    if (this.#partsError() !== "" || this.#seatsError() !== "") {
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    if (!this.seatStep && this.#left().length >= 2) {
      await this.#showSeats(true);
      return;
    }
    this.dispatchEvent(
      new CustomEvent<SplitJoinedDetail>("split-joined-confirm", {
        detail: {
          partIds: this.#chosen(),
          seats: this.seatStep ? seatsFrom(this.seats) : null,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async #showSeats(show: boolean): Promise<void> {
    if (!this.isConnected || !this.active || this.busy) return;
    this.seatStep = show;
    this.attempted = false;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("[slot=heading]")?.focus();
  }

  async #cancel(reason: "cancel" | "escape" | "backdrop" | "swipe" | "navigation"): Promise<void> {
    if (!this.isConnected || !this.active || this.busy) return;
    const leaveReason = reason === "swipe" ? "cancel" : reason;
    if (
      this.#leave &&
      (await this.#leave.request({ scopes: [this], reason: leaveReason, proceed() {} })) !==
        "proceeded"
    )
      return;
    if (!this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(new CustomEvent("split-joined-cancel", { bubbles: true, composed: true }));
  }

  protected override updated(changed: PropertyValues<this>) {
    if (changed.has("refusal") && this.active && this.refusal?.field === "partIds")
      this.renderRoot.querySelector("fieldset")?.focus();
  }

  #choices(message: string) {
    const kind = this.#choiceKind();
    if (kind === "empty-pair") return nothing;
    const keep = kind === "keep";
    const picked = this.#picked();
    return html`<fieldset ${groupError(message ? "split-parts-error" : undefined)}>
      <legend>${t(keep ? "floor.split_keep" : "floor.split_parts")}</legend>
      ${this.parts.map((part) => {
        const selected = picked.includes(part.id);
        const seats = part.today?.seats ?? null;
        return html`<label class="choice-control-row">
          ${
            keep
              ? html`<input
                  name="split-off"
                  type="radio"
                  value=${part.id}
                  .checked=${live(picked.length > 0 && !selected)}
                  ?disabled=${this.busy}
                  @change=${(event: Event) => this.#onChoose(event)}
                />`
              : html`<input
                  name="split-off"
                  type="checkbox"
                  value=${part.id}
                  .checked=${live(selected)}
                  ?disabled=${this.busy || (!selected && picked.length === this.parts.length - 1)}
                  @change=${(event: Event) => this.#onChoose(event)}
                />`
          }
          <span class="choice-control-mark" aria-hidden="true">
            ${keep ? nothing : html`<wt-icon name="choice-check"></wt-icon>`}
          </span>
          <span class="choice-label"
            >${shownName(part)}
            ${seats === null ? nothing : html`<small class="choice-seats"> · ${countText(seats, "floor.seats", "floor.seats_one")}</small>`}
          </span>
        </label>`;
      })}
      ${message ? html`<p class="error" id="split-parts-error">${message}</p>` : nothing}
    </fieldset>`;
  }

  #heading(): string {
    if (this.seatStep)
      return fill(t("floor.split_seats_at"), { tables: tablesTitle(this.#left().map(shownName)) });
    if (this.#choiceKind() === "empty-pair")
      return fill(t("floor.split_pair"), { tables: tablesTitle(this.parts.map(shownName)) });
    return fill(t("floor.split_title"), { table: this.name });
  }

  override render() {
    const partsError = this.#partsError();
    const seatsError = this.#seatsError();
    const refusal = this.#shownRefusal();
    const refusalText = refusal === null ? "" : codeMessage(refusal.code);
    const partsMessage = partsError || (refusal?.field === "partIds" ? refusalText : "");
    const seatsMessage = seatsError || (refusal?.field === "seats" ? refusalText : "");
    const invalid = partsError !== "" || seatsError !== "";
    const footError = refusal?.field === "partIds" || refusal?.field === "seats" ? "" : refusalText;
    const ready = this.#ready();
    const guestsMove = this.#choiceKind() === "remove" ? this.guestsMoveTo(this.#chosen()) : [];
    const heading = this.#heading();
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      centered
      .open=${this.active}
      .busy=${this.busy}
      .backLabel=${this.seatStep ? t("action.back") : ""}
      aria-label=${heading}
      @wt-step-sheet-back=${() => void this.#showSeats(false)}
      @wt-step-sheet-dismiss=${(
        event: CustomEvent<{ reason: "escape" | "backdrop" | "swipe" | "navigation" }>,
      ) => {
        event.stopPropagation();
        void this.#cancel(event.detail.reason);
      }}
    >
      <h2 tabindex="-1" slot="heading" ?data-invalid=${this.seatStep && !!seatsMessage}>
        ${heading}${this.seatStep ? html`<span class="required" aria-hidden="true">*</span>` : nothing}
      </h2>
      <div class="fields">
        ${
          this.seatStep
            ? floorSeatCount({
                value: this.seats,
                error: seatsMessage,
                disabled: this.busy,
                guestCount: knownGuestCount(this.#left().map((part) => part.party)),
                onChange: (event) => this.#onSeats(event),
              })
            : this.#choices(partsMessage)
        }
        ${
          this.seatStep || this.joined.nextReservation === null
            ? nothing
            : html`<p data-reserved>${t("floor.reserved")} ${this.joined.nextReservation.time}</p>`
        }
        ${
          !this.seatStep
            ? guestsMove.map(
                (to) =>
                  html`<p data-guests-move>
                    ${t("floor.split_guests_move").replace("{table}", () => to)}
                  </p>`,
              )
            : nothing
        }
        <wt-foot-button-bar layout="row">
          ${formMessage(footError, "message")}
          <wt-button
            data-split-cancel
            variant="secondary"
            ?disabled=${this.busy}
            @click=${() => void this.#cancel("cancel")}
          >
            ${t("action.cancel")}
          </wt-button>
          <wt-button
            data-split-action
            variant=${ready ? "primary" : "secondary"}
            ?disabled=${this.busy || !ready || invalid}
            @click=${() => void this.#confirm()}
          >
            ${t("floor.split")}
          </wt-button>
        </wt-foot-button-bar>
      </div>
    </wt-step-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-split-joined-dialog": TillSplitJoinedDialog;
  }
}
