import { bookingPicker, bookingPickerStyles } from "./booking-picker.js";
import type { FloorBookingChoice } from "@waitron/module";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import type { PaymentFloor } from "./booking-payment-choice.js";
import "./booking-payment-choice.js";
import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import type { FloorSeatBooking } from "@waitron/module";
import type { SeatBookings } from "../api/floor-api.js";
import { warningStrip, tableWarningBandStyles } from "./table-status.js";
import { formatMoney, PARTY_NAME_MAX } from "@waitron/shared";
import { codeMessage } from "../i18n/codes.js";
import {
  formMessage,
  formMessageStyles,
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "./numeric-pad.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { trackDialog } from "./track-dialog.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { watchFirstRead, type FirstReadView } from "../state/first-read.js";
import { seatTableNames } from "../state/floor-today.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function guestPad(
  value: string,
  change: (event: CustomEvent<{ value: string }>) => void,
  confirm: () => void,
) {
  return html`<output class="pad-value" tabindex="-1" aria-label=${t("seat.question")}
      >${value || "0"}</output
    >
    <till-numeric-pad
      mode="pin"
      .value=${value}
      @wt-change=${change}
      @pad-enter=${confirm}
    ></till-numeric-pad>`;
}

export function bookingWarning(warning: SeatBookings["warnings"][number]) {
  return warningStrip({
    fill: "warning",
    icon: "calendar",
    text: fill(t("seat.booking_warning"), {
      guestName: warning.guestName,
      time: warning.time,
      tableLabel: warning.tableLabels ? seatTableNames(warning.tableLabels) : warning.tableLabel,
    }),
  });
}

export type SeatConfirmDetail =
  { guestCount: number; name?: string } | { bookingId: string; fromTableIds?: string[] };

type SeatingDraft = { count: number | null; name: string; pad: string | null };
const emptyDraft: SeatingDraft = { count: null, name: "", pad: null };
const tileCounts = [1, 2, 3, 4, 5, 6, 7];

@customElement("till-seat-dialog")
export class TillSeatDialog extends LitElement {
  @property({ attribute: false }) api?: import("./booking-payment-choice.js").PaymentApi;
  @property({ attribute: false }) floor?: PaymentFloor;
  static override styles = [
    baseStyles,
    bookingPickerStyles,
    actionChoiceStyles,
    formMessageStyles,
    ...firstReadNoticeStyles,
    tableWarningBandStyles,
    css`
      button[data-row-choice] {
        background: var(--wt-color-surface);
        border-radius: var(--wt-radius-md);
        border: var(--wt-field-line-width) solid var(--wt-color-border);
      }
      .fields {
        display: grid;
        gap: calc(var(--wt-space-4) + var(--wt-space-1));
        inline-size: min(var(--wt-form-max-width), calc(100% - 2 * var(--wt-space-4)));
        margin: var(--wt-space-5) auto;
      }

      [hidden] {
        display: none;
      }

      .fields:has(.table-warning-bands),
      .fields:has(.booking) {
        margin-block-start: var(--wt-space-4);
      }

      .booking {
        --wt-color-surface: var(--wt-color-table-reserved);
        --wt-color-border: transparent;
        color: var(--wt-color-on-table-reserved);
        overflow-wrap: anywhere;
      }

      .booking p {
        margin: 0 0 var(--wt-space-2);
      }

      .booking .caption {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin-block-end: var(--wt-space-1);
        color: inherit;
        opacity: 0.8;
      }

      .booking wt-icon {
        color: inherit;
      }

      .booking-name {
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
      }

      .booking-party-size {
        font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }

      .booking-note {
        opacity: 0.85;
        font-size: var(--wt-font-size-md);
      }

      .booking wt-button {
        display: block;
        margin-block-start: var(--wt-space-4);
        --wt-tap-min: var(--wt-menu-row-height);
        --wt-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }

      .walk-in-divider {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        margin: 0;
      }

      .walk-in-divider::before,
      .walk-in-divider::after {
        content: "";
        flex: 1;
        border-block-start: 1px solid var(--wt-color-border);
      }

      .choices {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--wt-space-2);
      }

      .caption {
        margin: 0 0 calc(var(--wt-space-3) + var(--wt-field-line-width));
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }

      #seat-guests {
        margin-block: calc(-1 * var(--wt-space-1) / 2)
          calc(var(--wt-space-3) + var(--wt-space-1) / 2);
      }

      .booking .table-label {
        text-transform: none;
        letter-spacing: normal;
      }

      .optional {
        font-weight: var(--wt-font-weight-normal);
        letter-spacing: normal;
        text-transform: none;
      }

      wt-input {
        --wt-tap-min: calc(var(--wt-field-height) - var(--wt-space-1));
      }

      wt-input::part(field) {
        --wt-field-box-fill: var(--wt-color-surface);
      }

      .choices wt-placeholder,
      wt-choice-tile::part(button) {
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-4));
        text-align: center;
        font-size: var(--wt-font-size-xl);
        font-variant-numeric: tabular-nums;
      }

      wt-choice-tile::part(check) {
        display: none;
      }

      wt-choice-tile[data-count="more"]::part(button) {
        font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }

      wt-choice-tile[selected]::part(button) {
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
      }

      .pad-value {
        min-block-size: var(--wt-tap-min);
        margin: 0;
        text-align: center;
        font-size: var(--wt-font-size-xl);
        font-variant-numeric: tabular-nums;
      }

      .form-message {
        inline-size: min(var(--wt-form-max-width), calc(100% - 2 * var(--wt-space-4)));
        margin-inline: auto;
      }

      wt-foot-button-bar {
        --wt-foot-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }

      [data-seat-confirm] {
        inline-size: min(100%, var(--wt-form-max-width));
        justify-self: center;
      }

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .fields:has(.booking) {
          margin-block-start: var(--wt-space-1);
          gap: var(--wt-space-1);
        }

        .walk-in-divider {
          margin-block-start: calc(var(--wt-space-1) / 2);
        }

        .booking ~ [role="group"] #seat-guests {
          margin-block-end: var(--wt-space-1);
        }

        .booking ~ [role="group"] + div {
          margin-block-start: var(--wt-space-2);
        }

        wt-full-screen-panel:has(.booking) wt-foot-button-bar {
          --wt-foot-padding-bottom: var(--wt-space-2);
        }
      }
    `,
  ];

  @property({ attribute: false }) booking:
    (FloorSeatBooking & { tableLabel?: string }) | null | undefined = null;
  @property({ attribute: false }) warnings: SeatBookings["warnings"] = [];
  @property({ attribute: false }) retryBookings?: () => Promise<void>;
  @property({ attribute: false }) choices: FloorBookingChoice[] = [];
  @property() tableId = "";
  @state() private chosen?: FloorBookingChoice;
  @state() private query?: string;
  @property() tableLabel = "";
  @property() room = "";
  @property({ attribute: false }) seats: number | null = null;

  @state() private draft = emptyDraft;
  @property({ type: Boolean }) bookingChanged = false;
  @state() private paymentsChanged = false;
  @state() private attempted = false;
  @state() private active = true;
  @state() private bookingRead: FirstReadView = "quiet";
  #stopBookingRead?: () => void;
  #scope?: DraftScope<SeatingDraft>;
  #leave?: LeaveCoordinator;
  #baseline = emptyDraft;

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.draft.pad !== null && reason === "escape") {
      await this.#backFromPad();
      return false;
    }
    return (
      this.#leave === undefined ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override willUpdate(): void {
    if (this.booking === undefined && this.active && this.isConnected) {
      this.#stopBookingRead ??= watchFirstRead((stage) => (this.bookingRead = stage));
    } else if (this.#stopBookingRead !== undefined) {
      this.#stopBookingRead();
      this.#stopBookingRead = undefined;
      this.bookingRead = "quiet";
    }
    if (!this.isConnected || !this.active || this.#scope) return;
    const { coordinator, scope } = draftScopeFor<SeatingDraft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (draft) => draft,
      equal: (a, b) =>
        a.count === b.count && a.name.trim() === b.name.trim() && (a.pad ?? "") === (b.pad ?? ""),
      restore: (draft) => (this.draft = draft),
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#baseline);
  }

  override disconnectedCallback(): void {
    this.#stopBookingRead?.();
    this.#stopBookingRead = undefined;
    this.bookingRead = "quiet";
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #change(change: Partial<SeatingDraft>): void {
    if (!this.isConnected || !this.active) return;
    this.draft = { ...this.draft, ...change };
    this.#scope?.changed();
  }

  #count(): number | null {
    if (this.draft.pad === null) return this.draft.count;
    const count = Number(this.draft.pad);
    return count >= 8 && count <= 999 ? count : null;
  }

  async #openPad(): Promise<void> {
    this.#change({ pad: (this.draft.count ?? 0) > 7 ? String(this.draft.count) : "" });
    await this.updateComplete;
    this.renderRoot.querySelector("output")?.focus();
  }

  async #backFromPad(): Promise<void> {
    this.#change({ pad: null });
    await this.updateComplete;
    const tile =
      this.renderRoot.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>('[data-count="more"]');
    await tile?.updateComplete;
    tile?.shadowRoot?.querySelector("button")?.focus();
  }

  #padChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    const pad = event.detail.value.replace(/^0+(?=\d)/, "");
    if (pad.length <= 3) this.#change({ pad });
  }

  #nameChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.#change({ name: event.detail.value });
  }

  async #confirm(): Promise<void> {
    if (!this.isConnected || !this.active) return;
    const guestCount = this.#count();
    if (guestCount === null) return;
    this.attempted = true;
    const name = this.draft.name.trim();
    if (name.length > PARTY_NAME_MAX) {
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    this.#change({ count: guestCount, name, pad: null });
    this.#emitConfirm({ guestCount, ...(name === "" ? {} : { name }) });
  }

  #emitConfirm(detail: SeatConfirmDetail): void {
    if (!this.isConnected || !this.active) return;
    this.#baseline = this.draft;
    this.#scope?.commit(this.#baseline);
    this.dispatchEvent(
      new CustomEvent<SeatConfirmDetail>("seat-confirm", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #loadingFields() {
    return html`<div class="fields first-content-read">
      ${
        this.bookingRead === "quiet"
          ? nothing
          : html`
              <div class="choices" aria-hidden="true">
                ${Array.from({ length: tileCounts.length + 1 }, () => html`<wt-placeholder></wt-placeholder>`)}
              </div>
              <wt-placeholder></wt-placeholder>
            `
      }
      ${firstReadNotice(this.bookingRead)}
    </div>`;
  }

  #bookingCard({ id, time, name, partySize, note, paid }: FloorSeatBooking) {
    const fromTableIds = this.chosen?.tableIds ?? this.booking?.tableIds;
    const table = this.chosen ? undefined : this.booking?.tableLabel;
    const free =
      this.chosen && !this.chosen.tableIds.includes(this.tableId) && this.chosen.tableLabel;
    const booked = fill(t("seat.booked_for"), { time });
    return html`
      <wt-card class="booking">
        <p class="caption">
          <wt-icon name="calendar" size="lg" aria-hidden="true"></wt-icon>
          <span
            >${booked}${table ? html` · <span class="table-label">${table}</span>` : nothing}</span
          >
        </p>
        <p class="booking-name">${name}</p>
        <p class="booking-party-size">
          ${t(partySize === 1 ? "seat.booking_guests_one" : "seat.booking_guests_many").replace(
            "{n}",
            String(partySize),
          )}
        </p>
        ${paid ? html`<p class="booking-party-size">${fill(t("table.split_bill_part_paid"), { amount: formatMoney(paid, currentLocale()) })}</p>` : nothing}
        ${note ? html`<p class="booking-note"><q>${note}</q></p>` : nothing}
        ${free ? html`<p>${fill(t("seat.free"), { table: free })}</p>` : nothing}
        <wt-button
          variant="primary"
          @click=${() => this.#emitConfirm(fromTableIds ? { bookingId: id, fromTableIds } : { bookingId: id })}
        >
          ${t("seat.booking_arrived")
            .replace("{n}", String(partySize))
            .replace("{name}", () => name)}
        </wt-button>
      </wt-card>
    `;
  }

  #back(): void {
    if (this.draft.pad !== null) void this.#backFromPad();
    else void this.renderRoot.querySelector<WtDialog>("wt-dialog")?.requestClose("navigation");
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(new CustomEvent("seat-cancel", { bubbles: true, composed: true }));
  }

  override render() {
    const title = t("seat.title").replace("{table}", () => this.tableLabel);
    const capacity =
      this.seats === null
        ? ""
        : t(this.seats === 1 ? "floor.seats_one" : "floor.seats").replace(
            "{n}",
            String(this.seats),
          );
    const subtitle = [this.room, capacity].filter(Boolean).join(" · ");
    const count = this.#count();
    const inPad = this.draft.pad !== null;
    const loading = this.booking === undefined;
    const card = this.chosen ?? this.booking;
    const showBooking = !inPad && card != null;
    const error =
      this.attempted && this.draft.name.trim().length > PARTY_NAME_MAX
        ? t("table.name_too_long")
        : "";
    const seat = html`<wt-dialog
      ${trackDialog()}
      full-screen
      aria-label=${title}
      .open=${this.active}
      .beforeClose=${this.#leave || inPad ? this.#beforeClose : undefined}
      @wt-close=${this.#closed}
    >
      <wt-full-screen-panel body-label=${title}>
        <wt-top-bar
          slot="header"
          wrap-heading
          .heading=${title}
          .subtitle=${subtitle}
          .backLabel=${t(inPad ? "action.back" : "floor.title")}
          @wt-back=${this.#back}
        ></wt-top-bar>
        ${loading ? this.#loadingFields() : nothing}
        <div class="fields" ?hidden=${loading}>
          ${!inPad && this.retryBookings ? firstReadNotice({ failed: "seat.bookings_failed" }, this.retryBookings, true) : nothing}
          ${showBooking ? this.#bookingCard(card) : nothing}
          ${
            !inPad && this.choices.length
              ? html`<button type="button" data-row-choice @click=${() => (this.query = "")}>
                  <wt-menu-row label=${t(card ? "seat.another" : "seat.they")} chevron
                    ><wt-icon slot="leading" name="calendar" size="lg" aria-hidden="true"></wt-icon
                  ></wt-menu-row>
                </button>`
              : nothing
          }
          ${showBooking && !this.chosen && this.booking?.paid ? html`<till-booking-payment-choice @booking-payments-changed=${() => (this.paymentsChanged = true)} .api=${this.api} .floor=${this.floor} .guest=${this.booking.name} .bookingId=${this.booking.id} .amount=${formatMoney(this.booking.paid, currentLocale())}></till-booking-payment-choice>` : nothing}
          ${!inPad && this.bookingChanged && !this.chosen ? formMessage(codeMessage("booking.invalid_transition")) : nothing}
          ${!inPad && this.paymentsChanged ? formMessage(codeMessage("booking.payments_changed")) : nothing}
          ${!inPad && this.warnings.length ? html`<div class="table-warning-bands">${this.warnings.map(bookingWarning)}</div>` : nothing}
          ${showBooking ? html`<p class="walk-in-divider">${t("seat.or_walk_in")}</p>` : nothing}
          ${
            inPad
              ? html`
                  ${guestPad(this.draft.pad!, this.#padChange.bind(this), this.#confirm.bind(this))}
                `
              : html`
                  <div role="group" aria-labelledby="seat-guests">
                    <p class="caption" id="seat-guests">${t("seat.question")}</p>
                    <div class="choices">
                      ${tileCounts.map(
                        (guestCount) =>
                          html`<wt-choice-tile
                            data-count=${guestCount}
                            .label=${String(guestCount)}
                            ?selected=${count === guestCount}
                            @click=${() => this.#change({ count: guestCount })}
                          ></wt-choice-tile>`,
                      )}
                      <wt-choice-tile
                        data-count="more"
                        .label=${count !== null && count > 7 ? String(count) : "8 +"}
                        ?selected=${count !== null && count > 7}
                        @click=${this.#openPad}
                      ></wt-choice-tile>
                    </div>
                  </div>
                `
          }
          <div>
            ${
              showBooking
                ? nothing
                : html`
                    <p class="caption" aria-hidden="true">
                      ${t("table.name_label")} <span class="optional">${t("seat.optional")}</span>
                    </p>
                  `
            }
            <wt-input
              variant="outlined"
              name="partyName"
              autocomplete="off"
              .label=${`${t("table.name_label")} ${t("seat.optional")}`}
              .placeholder=${
                showBooking
                  ? `${t("seat.name_placeholder")} ${t("seat.optional")}`
                  : t("seat.name_placeholder")
              }
              .maxlength=${PARTY_NAME_MAX}
              .value=${live(this.draft.name)}
              .error=${error}
              @wt-change=${this.#nameChange}
              @keydown=${(event: KeyboardEvent) =>
                submitOnEnter(event, this.renderRoot.querySelector("[data-seat-confirm]"))}
            ></wt-input>
          </div>
        </div>
        <div slot="footer" ?hidden=${loading}>
          <wt-foot-button-bar>
            <wt-button
              data-seat-confirm
              variant=${count === null || error ? "secondary" : "primary"}
              ?disabled=${count === null || Boolean(error)}
              @click=${this.#confirm}
            >
              ${
                count === null
                  ? t(card ? "seat.confirm_walk_in" : "seat.confirm")
                  : t(count === 1 ? "seat.confirm_one" : "seat.confirm_many").replace(
                      "{n}",
                      String(count),
                    )
              }
            </wt-button>
          </wt-foot-button-bar>
        </div>
      </wt-full-screen-panel>
    </wt-dialog>`;
    return html`${seat}
    ${
      this.query === undefined
        ? nothing
        : bookingPicker(
            this.choices,
            this.tableLabel,
            this.query,
            (q) => (this.query = q),
            (b) => {
              this.chosen = b;
              this.query = undefined;
            },
          )
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-seat-dialog": TillSeatDialog;
  }
}
