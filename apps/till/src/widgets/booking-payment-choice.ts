import { findBillHeading } from "./find-bill-heading.js";
import { addDecimal, decimal, formatMoney, searchBy } from "@waitron/shared";
import type { FloorZone, PartyBill, TableState } from "../api/floor-api.js";
import { partlyActive } from "../state/sent-panel.js";
import { billLabel, owing } from "../state/bill-state.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import { shownName } from "../state/floor-today.js";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import { baseStyles } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { partyActionRow, tableActionIcon } from "./table-party-actions.js";
import { trackDialog } from "./track-dialog.js";

import type { TillApi } from "../api/client.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { asRefusal } from "../state/draft-sync.js";
import { codeMessage } from "../i18n/codes.js";

export type PaymentApi = Pick<
  TillApi,
  "readCurrentOrders" | "getPartyBills" | "getBooking" | "assignBookingPayments"
>;
export function waitingAmount({ payments }: FoundBooking): string {
  const waiting = payments.filter((payment) => payment.waiting);
  if (waiting.length === 0) return "";
  const amount = waiting.reduce(
    (total, payment) => addDecimal(total, decimal(payment.left ?? payment.total)),
    decimal("0.00"),
  );
  return formatMoney(amount, currentLocale());
}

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

  @property({ attribute: false }) api?: PaymentApi;
  @property({ attribute: false }) booking?: FoundBooking;
  @state() private busy = false;
  @state() private refusal = "";

  @state() private choices?: {
    table: TableState;
    booking: FoundBooking;
    rows: { bill: PartyBill; dishes: string }[];
  };

  async #table(table: TableState, selected?: PartyBill) {
    const { api, bookingId } = this;
    const party = table.party;
    if (!api || !party || this.busy) return;
    this.busy = true;
    this.refusal = "";
    try {
      const bills = selected
        ? [selected]
        : (await api.getPartyBills(party.id)).filter((b) => b.status !== "abandoned");
      const booking =
        this.choices?.booking ?? this.booking ?? (await api.getBooking(bookingId)).booking;
      if (!this.isConnected || api !== this.api || bookingId !== this.bookingId) return;
      if (!this.floor?.tables.some((row) => row.id === table.id && row.party?.id === party.id))
        return void (this.refusal = t("party.changed_gone"));
      if (waitingAmount(booking) !== this.amount)
        return void (this.refusal = codeMessage("booking.payments_changed"));
      const open = bills.filter(owing);
      if (bills.length && !open.length) {
        this.refusal = fill(t("found_booking.table_closed"), { table: shownName(table) });
        return;
      }
      if (bills.length > 1) {
        const { groups, ungrouped } = await api.readCurrentOrders(party.id);
        const dishes = [...ungrouped, ...groups.flatMap((group) => group.rows)].filter(
          partlyActive,
        );
        this.choices = {
          table,
          booking,
          rows: open.map((bill) => ({
            bill,
            dishes: dishes
              .filter((row) => row.workingOrderId === bill.workingOrderId)
              .map((row) => row.name)
              .join(", "),
          })),
        };
        return;
      }
      const bill = open[0];
      const { workingOrderId } = await api.assignBookingPayments(
        booking,
        {
          partyId: party.id,
          expectedPartyRevision: party.revision,
          ...(bill ? { workingOrderId: bill.workingOrderId, revision: bill.revision } : {}),
        },
        crypto.randomUUID(),
      );
      this.dispatchEvent(
        new CustomEvent("open-table", {
          detail: { tableId: table.id, seated: true, billId: workingOrderId },
          composed: true,
          bubbles: true,
        }),
      );
    } catch (error) {
      const code = asRefusal(error)?.refused ?? "server.internal";
      this.refusal =
        code === "party.not_open" || code === "party.not_found"
          ? t("party.changed_gone")
          : codeMessage(code);
    } finally {
      this.busy = false;
    }
  }

  override render() {
    const label = fill(t("found_booking.put"), { amount: this.amount });
    const back = () => {
      this.refusal = "";
      if (this.choices) this.choices = undefined;
      else if (this.query !== undefined) this.query = undefined;
      else this.open = false;
    };
    const choose = (destination: "bill" | TableState) => {
      if (destination !== "bill") return void this.#table(destination);
      this.dispatchEvent(
        new CustomEvent("booking-destination", {
          detail: { bookingId: this.bookingId, destination },
          composed: true,
          bubbles: true,
        }),
      );
    };
    const choices = this.choices;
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
              .busy=${this.busy}
              focus-sheet
              heading-back
              .heading=${choices ? `${shownName(choices.table)} · ${t("found_booking.which_bill")}` : this.query === undefined ? label : t("found_booking.which_table")}
              .backLabel=${t("action.back")}
              @wt-step-sheet-dismiss=${() => {
                this.refusal = "";
                this.choices = undefined;
                this.query = undefined;
                this.open = false;
              }}
              @wt-step-sheet-back=${back}
            >
              ${
                choices
                  ? choices.rows.map(
                      ({ bill, dishes }) =>
                        html`<wt-answer-row
                          .label=${billLabel(bill)}
                          .description=${dishes}
                          .amount=${formatMoney(bill.total, currentLocale())}
                          @click=${() => void this.#table(choices.table, bill)}
                        ></wt-answer-row>`,
                    )
                  : this.query !== undefined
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
              ${this.refusal ? html`<p data-sheet-message data-tone="danger" role="alert">${this.refusal}</p>` : nothing}
            </wt-step-sheet>`
          : nothing
      }`;
  }
}
