import { findBillHeading } from "./find-bill-heading.js";
import { searchBy } from "@waitron/shared";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { shownName } from "../state/floor-today.js";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import { baseStyles } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { fill, t } from "../i18n/t.js";
import { partyActionRow, tableActionIcon } from "./table-party-actions.js";
import { trackDialog } from "./track-dialog.js";

export interface PaymentFloor {
  tables: readonly TableState[];
  zones?: readonly FloorZone[];
}

@customElement("till-booking-payment-choice")
export class BookingPaymentChoice extends LitElement {
  static override styles = [
    baseStyles,
    findBillHeading,
    actionChoiceStyles,
    tablePickerStyles,
    css`
      .tables {
        display: grid;
        gap: var(--wt-space-3);
        padding: var(--wt-space-4);
      }
      :host {
        display: block;
      }
      :host > button[data-row-choice] {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
      }
    `,
  ];
  @property({ attribute: false }) floor?: PaymentFloor;
  @state() private query?: string;
  @property() bookingId = "";
  @property() amount = "";
  @property({ type: Boolean }) disabled = false;
  @state() private open = false;

  override render() {
    const label = fill(t("found_booking.put"), { amount: this.amount });
    const back = () => {
      if (this.query !== undefined) this.query = undefined;
      else this.open = false;
    };
    const choose = (destination: "bill" | TableState) => {
      this.dispatchEvent(
        new CustomEvent("booking-destination", {
          detail: { bookingId: this.bookingId, destination },
          composed: true,
          bubbles: true,
        }),
      );
    };
    const search = t("floor.destination_search");
    const zones = this.floor?.zones ?? [];
    const seated =
      this.query === undefined
        ? []
        : pickableTables(this.floor?.tables.filter((table) => table.party !== null) ?? [], zones);
    return html`<button
        type="button"
        data-row-choice
        ?disabled=${this.disabled}
        @click=${() => (this.open = true)}
      >
        <wt-menu-row label=${label} chevron
          >${tableActionIcon("floor.destination_bill")}</wt-menu-row
        >
      </button>
      ${
        this.open
          ? html`<wt-step-sheet
              ${trackDialog()}
              open
              focus-sheet
              heading-back
              .heading=${this.query === undefined ? label : t("found_booking.which_table")}
              .backLabel=${t("action.back")}
              @wt-step-sheet-dismiss=${() => {
                this.query = undefined;
                this.open = false;
              }}
              @wt-step-sheet-back=${back}
            >
              ${
                this.query !== undefined
                  ? html`<div class="tables">
                      <wt-input
                        type="search"
                        variant="outlined"
                        hide-label
                        label=${search}
                        placeholder=${search}
                        clear-label=${t("menu.clear_search")}
                        .value=${this.query}
                        @wt-change=${(event: CustomEvent<{ value: string }>) => (this.query = event.detail.value)}
                      ></wt-input>
                      ${tablePicker(searchBy(this.query, seated, shownName), choose, { zones, empty: t(seated.length ? "find_page.none" : "found_booking.no_seated") })}
                    </div>`
                  : html`<div data-menu-options>
                      ${partyActionRow("table", "floor.destination_table", null, () => (this.query = ""))}
                      ${partyActionRow("bill", "floor.destination_bill_search", null, () => choose("bill"))}
                    </div>`
              }
            </wt-step-sheet>`
          : nothing
      }`;
  }
}
