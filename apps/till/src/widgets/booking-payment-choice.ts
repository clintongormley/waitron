import { findBillHeading } from "./find-bill-heading.js";
import { addDecimal, decimal, formatMoney, searchBy } from "@waitron/shared";
import type { PartyBill, TableState } from "../api/floor-api.js";
import { partlyActive } from "../state/sent-panel.js";
import { billLabel, owing } from "../state/bill-state.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import { shownName } from "../state/floor-today.js";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { partyActionRow, tableActionIcon } from "./table-party-actions.js";
import { trackDialog } from "./track-dialog.js";

import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { BillRow, FoundBooking } from "../api/find-bill-types.js";
import { asRefusal } from "../state/draft-sync.js";
import { codeMessage } from "../i18n/codes.js";

export type PaymentApi = Pick<
  TillApi,
  "readCurrentOrders" | "getPartyBills" | "getBooking" | "assignBookingPayments"
>;
export function waitingAmount({ payments, move }: FoundBooking): string {
  const amounts =
    move?.payments.map((p) => p.left) ??
    payments.filter((p) => p.waiting).map((p) => p.left ?? p.total);
  if (!amounts.length) return "";
  const amount = amounts.map((value) => decimal(value)).reduce(addDecimal, decimal("0.00"));
  return formatMoney(amount, currentLocale());
}

export type PaymentFloor = import("../screens/find-bill-open.js").BillListSnapshot;

@customElement("till-booking-payment-choice")
export class BookingPaymentChoice extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    findBillHeading,
    actionChoiceStyles,
    tablePickerStyles,
    css`
      .form-message {
        width: auto;
        --wt-form-message-margin: var(--wt-space-4);
      }
      .tables {
        display: grid;
        gap: var(--wt-space-3);
        padding-inline: var(--wt-space-4);
      }
      :host {
        display: block;
      }
      :host > button[data-row-choice] {
        background: var(--wt-color-surface);
        border-radius: var(--wt-radius-md);
        border: var(--wt-field-line-width) solid var(--wt-color-border);
      }
    `,
  ];
  @property({ attribute: false }) floor?: PaymentFloor;
  @state() private query?: string;
  @state() private finding = false;
  @property() guest = "";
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

  #unanswered?: {
    tableId: string | undefined;
    selectedId?: string;
    request: Parameters<PaymentApi["assignBookingPayments"]>;
  };

  async #send(
    api: PaymentApi,
    target: TableState | BillRow,
    selectedId: string | undefined,
    request: Parameters<PaymentApi["assignBookingPayments"]>,
  ) {
    try {
      const { workingOrderId } = await api.assignBookingPayments(...request);
      this.#unanswered = undefined;
      this.open = this.finding = false;
      this.choices = undefined;
      this.dispatchEvent(
        new CustomEvent("id" in target ? "open-table" : "open-parked", {
          detail:
            "id" in target
              ? { tableId: target.id, seated: true, billId: workingOrderId }
              : {
                  id: workingOrderId,
                  zoneId: target.zoneId,
                  placed: target.orderStatus === "placed",
                },
          composed: true,
          bubbles: true,
        }),
      );
    } catch (error) {
      this.#unanswered = isNetworkFailure(error)
        ? { tableId: "id" in target ? target.id : undefined, selectedId, request }
        : undefined;
      throw error;
    }
  }

  async #showBills(api: PaymentApi, table: TableState, booking: FoundBooking, open: PartyBill[]) {
    const party = table.party;
    if (!party || !open.length) return;
    const { groups, ungrouped } = await api.readCurrentOrders(party.id);
    const dishes = [...ungrouped, ...groups.flatMap((group) => group.rows)].filter(partlyActive);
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
  }

  #paymentsChanged(detail = "booking.payments_changed") {
    this.open = false;
    this.finding = false;
    this.choices = undefined;
    this.query = undefined;
    this.dispatchEvent(
      new CustomEvent("booking-payments-changed", { detail, bubbles: true, composed: true }),
    );
  }

  async #assign(target: TableState | BillRow, selected?: PartyBill) {
    const { api, bookingId } = this;
    if (!api || this.busy) return;
    const table =
      "id" in target ? target : this.floor?.tables.find((row) => row.party?.id === target.partyId);
    const selectedId =
      "workingOrderId" in target ? target.workingOrderId : selected?.workingOrderId;
    this.busy = true;
    this.refusal = "";
    try {
      const retry = this.#unanswered;
      if (
        retry &&
        retry.tableId === table?.id &&
        retry.selectedId === selectedId &&
        retry.request[0].id === bookingId &&
        retry.request[1].partyId === table?.party?.id
      ) {
        await this.#send(api, table ?? target, retry.selectedId, retry.request);
        return;
      }
      const booking =
        this.choices?.booking ?? this.booking ?? (await api.getBooking(bookingId)).booking;
      if (!this.isConnected || api !== this.api || bookingId !== this.bookingId) return;
      if ((!this.booking && booking.move) || waitingAmount(booking) !== this.amount)
        return this.#paymentsChanged();
      if ("workingOrderId" in target) {
        const { workingOrderId, revision, partyId, expectedPartyRevision } = target;
        if (revision === undefined) return void (this.refusal = t("held.stale"));
        const bill = { workingOrderId, revision };
        if (partyId === null) {
          if (!target.zoneId) return void (this.refusal = t("held.stale"));
          await this.#send(api, target, workingOrderId, [booking, bill, crypto.randomUUID()]);
        } else {
          if (!table || expectedPartyRevision === undefined)
            return void (this.refusal = t("party.changed_gone"));
          await this.#send(api, table, workingOrderId, [
            booking,
            { ...bill, partyId, expectedPartyRevision },
            crypto.randomUUID(),
          ]);
        }
        return;
      }
      const party = target.party;
      if (!party) return;
      const bills = selected
        ? [selected]
        : (await api.getPartyBills(party.id)).filter((b) => b.status !== "abandoned");
      if (!this.isConnected || api !== this.api || bookingId !== this.bookingId) return;
      if (!this.floor?.tables.some((row) => row.id === target.id && row.party?.id === party.id))
        return void (this.refusal = t("party.changed_gone"));
      const open = bills.filter((b) => owing(b) && b.workingOrderId !== booking.move?.fromOrderId);
      if (!open.length && bills.some((b) => b.workingOrderId === booking.move?.fromOrderId))
        return void (this.refusal = t("find_page.none"));
      if ((bills.length || this.finding) && !open.length) {
        this.refusal = fill(t("found_booking.table_closed"), { table: shownName(target) });
        return;
      }
      if (bills.length > 1 || (this.finding && !selected)) {
        await this.#showBills(api, target, booking, open);
        return;
      }
      const bill = open[0];
      await this.#send(api, target, selectedId, [
        booking,
        {
          partyId: party.id,
          expectedPartyRevision: party.revision,
          ...(bill ? { workingOrderId: bill.workingOrderId, revision: bill.revision } : {}),
        },
        crypto.randomUUID(),
      ]);
    } catch (error) {
      if (isNetworkFailure(error)) return void (this.refusal = t("deferred_close.unanswered"));
      const code = asRefusal(error)?.refused ?? "server.internal";
      if (code === "booking.payments_changed") return this.#paymentsChanged();
      if (code === "working_order.out_of_date" && this.booking?.move)
        return this.#paymentsChanged(code);
      if (code === "working_order.out_of_date" && this.choices && table?.party) {
        const { party } = table;
        const { booking } = this.choices;
        this.choices = undefined;
        try {
          const bills = await api.getPartyBills(party.id);
          await this.#showBills(api, table, booking, bills.filter(owing));
        } catch (readError) {
          this.refusal = isNetworkFailure(readError)
            ? t("deferred_close.unanswered")
            : codeMessage("server.internal");
          return;
        }
      }
      this.refusal =
        code === "party.not_open" || code === "party.not_found"
          ? t("party.changed_gone")
          : codeMessage(code, currentLocale(), {
              legalName:
                error && typeof error === "object" && "legalName" in error
                  ? error.legalName
                  : undefined,
            });
    } finally {
      this.busy = false;
    }
  }

  #found = (bill: BillRow) => {
    if (bill.revision !== undefined || bill.partyId === null) {
      if (
        bill.orderStatus !== "open" &&
        !(bill.orderStatus === "placed" && bill.partyId === null && !bill.saleId)
      )
        return void (this.refusal = codeMessage("working_order.not_open"));
      return void this.#assign(bill);
    }
    const table = this.floor?.tables.find((row) => row.party?.id === bill.partyId);
    if (table) void this.#assign(table);
    else this.refusal = t("party.changed_gone");
  };

  override render() {
    const label = fill(t(this.booking?.move ? "found_booking.move" : "found_booking.put"), {
      amount: this.amount,
    });
    const back = () => {
      this.refusal = "";
      if (this.choices) this.choices = undefined;
      else if (this.finding) this.finding = false;
      else if (this.query !== undefined) this.query = undefined;
      else this.open = false;
    };
    const choices = this.choices;
    const search = t("floor.destination_search");
    const zones = this.floor?.zones ?? [];
    const seated =
      this.query === undefined
        ? []
        : pickableTables(this.floor?.tables.filter((table) => table.party !== null) ?? [], zones);
    const source = this.booking?.move?.fromOrderId;
    const destinations = seated.filter(
      ({ party }) => !source || party?.billCount !== 1 || party.openingBillId !== source,
    );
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
        this.finding && !choices
          ? html`<wt-dialog
              ${trackDialog()}
              open
              full-screen
              .dismissible=${!this.busy}
              aria-label=${t("found_booking.which_bill")}
              @wt-back=${(event: Event) => {
                event.stopPropagation();
                back();
              }}
              @wt-close=${(event: Event) => {
                event.stopPropagation();
                back();
              }}
            >
              <till-find-bill-screen
                .api=${this.api}
                .active=${true}
                .busy=${this.busy}
                .bookingSubtitle=${this.amount + " · " + (this.booking?.contactName ?? this.guest)}
                .snapshot=${this.floor}
                .bookingRefusal=${this.refusal ? { said: this.refusal, close: () => (this.refusal = "") } : undefined}
                .chooseBookingBill=${this.#found}
              ></till-find-bill-screen>
            </wt-dialog>`
          : nothing
      }
      ${
        this.open && (!this.finding || choices)
          ? html`<wt-step-sheet
              ${trackDialog()}
              open
              .busy=${this.busy}
              focus-sheet
              heading-back
              .heading=${choices ? `${shownName(choices.table)} · ${t("found_booking.which_bill")}` : this.query === undefined ? label : t("found_booking.which_table")}
              .backLabel=${t("action.back")}
              @wt-step-sheet-dismiss=${() => {
                if (this.busy) return;
                this.refusal = "";
                this.choices = undefined;
                this.query = undefined;
                this.finding = false;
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
                          @click=${() => void this.#assign(choices.table, bill)}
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
                        ${tablePicker(searchBy(this.query, destinations, shownName), (table) => void this.#assign(table), { zones, empty: t(seated.length ? "find_page.none" : "found_booking.no_seated") })}
                      </div>`
                    : html`<div data-menu-options>
                        ${partyActionRow("table", "floor.destination_table", null, () => (this.query = ""))}
                        ${partyActionRow("bill", "floor.destination_bill_search", null, () => (this.finding = true))}
                      </div>`
              }
              ${formMessage(this.refusal)}
            </wt-step-sheet>`
          : nothing
      }`;
  }
}
