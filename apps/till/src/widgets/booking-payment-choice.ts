import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { readyToHandOver } from "../state/counter-ready.js";
import { findBillHeading } from "./find-bill-heading.js";
import {
  addDay,
  calendarDateKey,
  formatDayAndMonth,
  subtractDecimal,
  compareDecimal,
  negateDecimal,
  addDecimal,
  decimal,
  formatMoney,
  searchBy,
} from "@waitron/shared";
import type { PartyBill, TableState } from "../api/floor-api.js";
import { partlyActive } from "../state/sent-panel.js";
import {
  approvalStep,
  approvalStepStyles,
  leaveApproval,
  type ApprovalAsked,
} from "./approval-step.js";
import { reopenApproval } from "../screens/reopen-approval.js";
import type { OverrideConfirmDetail } from "./supervisor-override-dialog.js";
import {
  amountToPay,
  billLabel,
  awaitsReceipt,
  stillOwed,
  wholeOverpaidOf,
} from "../state/bill-state.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { shownName } from "../state/floor-today.js";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { partyActionRow, tableActionIcon } from "./table-party-actions.js";
import { trackDialog } from "./track-dialog.js";

import { isBoxUnreachable, isNetworkFailure, type TillApi } from "../api/client.js";
import { placeName } from "../screens/find-bill-row.js";
import type {
  BillRow,
  FoundBooking,
  TransactionRow,
  BookingDestination,
} from "../api/find-bill-types.js";
import { asRefusal } from "../state/draft-sync.js";
import { codeMessage } from "../i18n/codes.js";

export type PaymentApi = Pick<
  TillApi,
  | "getBillBalance"
  | "getBillReopening"
  | "listApprovers"
  | "readCurrentOrders"
  | "getPartyBills"
  | "getBooking"
  | "assignBookingPayments"
>;
export function waitingTotal({ payments, move }: FoundBooking): string {
  const amounts =
    move?.payments.map((p) => p.left) ??
    payments.filter((p) => p.waiting).map((p) => p.left ?? p.total);
  if (!amounts.length) return "";
  return amounts.map((value) => decimal(value)).reduce(addDecimal, decimal("0.00"));
}

export function waitingAmount(booking: FoundBooking): string {
  const total = waitingTotal(booking);
  return total && formatMoney(total, currentLocale());
}

function billDescription(bill: PartyBill, dishes: string): string {
  if (bill.status !== "settled" || !bill.settlement) return dishes;
  const { at, timeZone } = bill.settlement;
  const paid = t("table.bill_paid") + " " + clockTime(new Date(at), timeZone);
  return dishes ? dishes + " · " + paid : paid;
}

type FoundReceipt = { workingOrderId: string; place: string };

type ReopenFigures = Pick<
  PartyBill,
  | "total"
  | "deferredOwed"
  | "settlement"
  | "stillOwed"
  | "outstanding"
  | "overpaid"
  | "leftUnpaid"
  | "wholeOverpaid"
>;

function reopenMessage(place: string, bill: ReopenFigures, booking: FoundBooking) {
  const locale = currentLocale();
  const amount = decimal(waitingTotal(booking));
  const owed = decimal(bill.deferredOwed ?? stillOwed(bill));
  const over =
    bill.deferredOwed === undefined && bill.stillOwed === undefined
      ? wholeOverpaidOf(bill)
      : undefined;
  const balance = subtractDecimal(addDecimal(amount, decimal(over ?? "0.00")), owed);
  let when =
    compareDecimal(owed, decimal("0")) > 0 && compareDecimal(owed, decimal(bill.total)) < 0
      ? fill(t("table.bill_to_pay"), { amount: formatMoney(owed, locale) })
      : t("found_booking.not_paid");
  if (bill.settlement) {
    const { at, timeZone } = bill.settlement;
    const day = calendarDateKey(at, timeZone);
    const today = calendarDateKey(Date.now(), timeZone);
    when = fill(
      t(
        day === today
          ? "found_booking.paid_at"
          : day === addDay(today, -1)
            ? "found_booking.paid_yesterday"
            : "found_booking.paid_earlier",
      ),
      {
        time: clockTime(new Date(at), timeZone),
        date: formatDayAndMonth(day, locale),
      },
    );
  }
  const difference = compareDecimal(balance, decimal("0.00"));
  return fill(
    t(
      difference > 0
        ? "found_booking.reopen_over"
        : difference === 0
          ? "found_booking.reopen_exact"
          : "found_booking.reopen_left",
    ),
    {
      place,
      total: formatMoney(bill.total, locale),
      when,
      name: booking.contactName,
      amount: formatMoney(amount, locale),
      over: formatMoney(balance, locale),
      left: formatMoney(negateDecimal(balance), locale),
    },
  );
}

export type PaymentFloor = import("../screens/find-bill-open.js").BillListSnapshot;

@customElement("till-booking-payment-choice")
export class BookingPaymentChoice extends LitElement {
  static override styles = [
    baseStyles,
    approvalStepStyles,
    formMessageStyles,
    findBillHeading,
    actionChoiceStyles,
    tablePickerStyles,
    css`
      .form-message {
        width: auto;
        --wt-form-message-margin: var(--wt-space-4);
      }
      wt-step-sheet[modal]::part(rows) {
        padding-inline: 0;
      }
      wt-form-actions {
        width: auto;
        margin: var(--wt-space-4) var(--wt-space-4) 0;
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

  @state() private reopening?: {
    place: string;
    bill: ReopenFigures;
    confirm: (approver?: OverrideConfirmDetail) => Promise<void>;
    destination?: BookingDestination;
    booking: FoundBooking;
    approval?: ApprovalAsked;
    checking?: boolean;
    approverId?: string;
    refused?: boolean;
  };
  @state() private choices?: {
    table: TableState;
    booking: FoundBooking;
    rows: { bill: PartyBill; dishes: string }[];
  };

  #unanswered?: {
    reopening?: BookingPaymentChoice["reopening"];
    tableId: string | undefined;
    selectedId?: string;
    request: Parameters<PaymentApi["assignBookingPayments"]>;
  };

  async #send(
    api: PaymentApi,
    target: TableState | BillRow | undefined,
    selectedId: string | undefined,
    request: Parameters<PaymentApi["assignBookingPayments"]>,
  ) {
    try {
      const { workingOrderId } = await api.assignBookingPayments(...request);
      const order = this.floor?.orders?.find((row) => row.id === workingOrderId);
      this.#unanswered = undefined;
      this.open = this.finding = false;
      this.reopening = undefined;
      this.choices = undefined;
      if (!target || ("offTable" in target && target.offTable)) {
        this.dispatchEvent(
          new CustomEvent("open-reopened-bill", {
            detail: workingOrderId,
            composed: true,
            bubbles: true,
          }),
        );
        return;
      }
      this.dispatchEvent(
        new CustomEvent("id" in target ? "open-table" : "open-parked", {
          detail:
            "id" in target
              ? { tableId: target.id, seated: true, billId: workingOrderId }
              : {
                  id: workingOrderId,
                  zoneId: target.zoneId,
                  placed: target.orderStatus === "placed",
                  ready: order && readyToHandOver(order),
                },
          composed: true,
          bubbles: true,
        }),
      );
    } catch (error) {
      if ("approver" in request[1]) {
        if (this.reopening)
          this.reopening = { ...this.reopening, approverId: request[1].approver?.personId };
        const destination = { ...request[1] };
        delete destination.approver;
        request = [request[0], destination, request[2]];
      }
      this.#unanswered =
        isNetworkFailure(error) || (this.reopening && isBoxUnreachable(error))
          ? {
              reopening: this.reopening,
              tableId: target && "id" in target ? target.id : undefined,
              selectedId,
              request,
            }
          : undefined;
      throw error;
    }
  }

  async #showBills(api: PaymentApi, table: TableState, booking: FoundBooking, bills: PartyBill[]) {
    const party = table.party;
    if (!party || !bills.length) return;
    const { groups, ungrouped } = await api.readCurrentOrders(party.id);
    const dishes = [...ungrouped, ...groups.flatMap((group) => group.rows)].filter(partlyActive);
    this.choices = {
      table,
      booking,
      rows: bills.map((bill) => ({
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
    this.reopening = undefined;
    this.choices = undefined;
    this.query = undefined;
    this.dispatchEvent(
      new CustomEvent("booking-payments-changed", { detail, bubbles: true, composed: true }),
    );
  }

  async #assign(
    target: TableState | BillRow | FoundReceipt,
    selected?: PartyBill,
    approver?: OverrideConfirmDetail,
  ) {
    const { api, bookingId } = this;
    if (!api || this.busy) return;
    const retry = this.#unanswered;
    const targetParty =
      "id" in target
        ? target.party?.id
        : "place" in target
          ? (this.reopening?.destination?.partyId ??
            (retry?.selectedId === target.workingOrderId ? retry.request[1].partyId : undefined))
          : (target.partyId ?? undefined);
    const table =
      "id" in target
        ? target
        : targetParty && !("offTable" in target && target.offTable)
          ? this.floor?.tables.find((row) => row.party?.id === targetParty)
          : undefined;
    const selectedId =
      "workingOrderId" in target
        ? target.workingOrderId
        : this.choices
          ? selected?.workingOrderId
          : undefined;
    this.busy = true;
    this.refusal = "";
    try {
      if (
        retry &&
        retry.tableId === table?.id &&
        retry.selectedId === selectedId &&
        retry.request[0].id === bookingId &&
        retry.request[1].partyId === targetParty
      ) {
        if (!this.reopening && retry.reopening) {
          this.reopening = { ...retry.reopening, approval: undefined, checking: false };
          return;
        }
        await this.#send(
          api,
          table ?? ("place" in target ? undefined : target),
          retry.selectedId,
          retry.request,
        );
        return;
      }
      const booking =
        this.reopening?.booking ??
        this.choices?.booking ??
        this.booking ??
        (await api.getBooking(bookingId)).booking;
      if (!this.isConnected || api !== this.api || bookingId !== this.bookingId) return;
      if ((!this.booking && booking.move) || waitingAmount(booking) !== this.amount)
        return this.#paymentsChanged();
      if ("place" in target) {
        const workingOrderId = target.workingOrderId;
        const destination = this.reopening?.destination;
        if (destination) {
          await this.#send(api, table, workingOrderId, [
            booking,
            { ...destination, ...(approver && { approver }) },
            crypto.randomUUID(),
          ]);
          return;
        }
        const [found, balance] = await Promise.all([
          api.getBillReopening(workingOrderId),
          api.getBillBalance(workingOrderId),
        ]);
        if (!this.isConnected || api !== this.api || bookingId !== this.bookingId) return;
        if (found.reopened)
          return void (this.refusal = codeMessage("bill.reopened").replace(/\.?$/, "."));
        if (found.revision !== balance.revision) return void (this.refusal = t("held.stale"));
        const { partyId, expectedPartyRevision, revision, settlement } = found;
        if (partyId && expectedPartyRevision === undefined)
          return void (this.refusal = t("held.stale"));
        const bill = { workingOrderId, revision, reopen: true as const };
        this.reopening = {
          place: target.place,
          bill: {
            total: balance.total,
            leftUnpaid: found.leftUnpaid,
            deferredOwed: found.deferredOwed,
            outstanding: settlement ? amountToPay(balance.outstanding) : balance.outstanding,
            ...(settlement
              ? { settlement, overpaid: balance.overpaid }
              : { stillOwed: balance.outstanding }),
          },
          booking,
          destination: partyId
            ? { ...bill, partyId, expectedPartyRevision: expectedPartyRevision! }
            : bill,
          confirm: (approval) => this.#assign(target, undefined, approval),
          refused: found.leftUnpaid,
        };
        if (found.leftUnpaid) this.refusal = t("split.refused_left_unpaid");
        return;
      }
      if ("workingOrderId" in target) {
        const { workingOrderId, revision, partyId, expectedPartyRevision } = target;
        if (revision === undefined) return void (this.refusal = t("held.stale"));
        const bill = { workingOrderId, revision };
        if (partyId === null) {
          if (!target.zoneId) return void (this.refusal = t("held.stale"));
          await this.#send(api, target, workingOrderId, [booking, bill, crypto.randomUUID()]);
        } else {
          if ((!table && !target.offTable) || expectedPartyRevision === undefined)
            return void (this.refusal = t("party.changed_gone"));
          await this.#send(api, table ?? target, workingOrderId, [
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
      const destinations = bills.filter((b) => b.workingOrderId !== booking.move?.fromOrderId);
      if (!destinations.length && (bills.length || this.finding))
        return void (this.refusal = t("find_page.none"));
      if (bills.length > 1 || (this.finding && !selected)) {
        await this.#showBills(api, target, booking, destinations);
        return;
      }
      const bill = destinations[0];
      if (bill && !awaitsReceipt(bill.status, bill.invoiceNumber) && !this.reopening) {
        this.reopening = {
          place: shownName(target),
          bill,
          booking,
          confirm: (approval) => this.#assign(target, bill, approval),
          refused: bill.leftUnpaid,
        };
        if (bill.leftUnpaid) this.refusal = t("split.refused_left_unpaid");
        return;
      }
      await this.#send(api, target, selectedId, [
        booking,
        {
          partyId: party.id,
          expectedPartyRevision: party.revision,
          ...(this.reopening ? { reopen: true as const, ...(approver && { approver }) } : {}),
          ...(bill ? { workingOrderId: bill.workingOrderId, revision: bill.revision } : {}),
        },
        crypto.randomUUID(),
      ]);
    } catch (failure) {
      let error = failure;
      if (this.reopening) {
        const answer = await reopenApproval(
          api,
          error,
          approver,
          this.reopening.approval?.authorizers,
        );
        if ("approvers" in answer) {
          this.reopening = {
            ...this.reopening,
            checking: false,
            approval: {
              authorizers: answer.approvers,
              error: answer.error,
              initialPersonId: this.reopening.approverId,
            },
          };
          return;
        }
        if (this.#unanswered?.reopening && (isNetworkFailure(error) || isBoxUnreachable(error))) {
          this.reopening = { ...this.reopening, approval: undefined, checking: true };
          this.refusal = t("split.unconfirmed");
          return;
        }
        error = answer.refused;
        this.reopening = {
          ...this.reopening,
          approval: undefined,
          refused: !isNetworkFailure(error),
        };
      }
      if (isNetworkFailure(error)) return void (this.refusal = t("deferred_close.unanswered"));
      const code = asRefusal(error)?.refused ?? "server.internal";
      if (code === "booking.payments_changed") return this.#paymentsChanged();
      if (code === "working_order.out_of_date" && this.booking?.move)
        return this.#paymentsChanged(code);
      if (code === "working_order.out_of_date" && this.choices && table?.party) {
        this.reopening = undefined;
        const { party } = table;
        const { booking } = this.choices;
        this.choices = undefined;
        try {
          const bills = await api.getPartyBills(party.id);
          await this.#showBills(
            api,
            table,
            booking,
            bills.filter((bill) => bill.status !== "abandoned"),
          );
        } catch (readError) {
          this.refusal = isNetworkFailure(readError)
            ? t("deferred_close.unanswered")
            : codeMessage("server.internal");
          return;
        }
      }
      if (this.reopening && code === "bill.left_unpaid")
        return void (this.refusal = t("split.refused_left_unpaid"));
      this.refusal =
        code === "party.not_open" || code === "party.not_found"
          ? t("party.changed_gone")
          : codeMessage(code, currentLocale(), {
              legalName:
                error && typeof error === "object" && "legalName" in error
                  ? error.legalName
                  : undefined,
            });
      if (this.reopening) this.refusal = this.refusal.replace(/\.?$/, ".");
    } finally {
      this.busy = false;
    }
  }

  #picked?: HTMLElement;
  #found = (bill: BillRow | TransactionRow) => {
    const picked = deepActiveElement();
    this.#picked = picked instanceof HTMLElement ? picked : undefined;
    if ("type" in bill) {
      if (bill.workingOrderId)
        void this.#assign({
          workingOrderId: bill.workingOrderId,
          place: bill.tables || placeName(bill) || "—",
        });
      return;
    }
    if (bill.revision !== undefined || bill.partyId === null) {
      if (bill.orderStatus === "placed" && bill.saleId) {
        return void this.#assign({
          workingOrderId: bill.workingOrderId,
          place:
            bill.tables.join(", ") ||
            placeName({ ...bill, tableName: null, customerName: null }) ||
            "—",
        });
      }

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
      if (this.busy) return;
      this.refusal = "";
      if (this.reopening?.approval) this.reopening = { ...this.reopening, approval: undefined };
      else if (this.reopening) {
        this.reopening = undefined;
        if (this.finding && !this.choices)
          void this.updateComplete.then(() => this.#picked?.focus());
      } else if (this.choices) this.choices = undefined;
      else if (this.finding) this.finding = false;
      else if (this.query !== undefined) this.query = undefined;
      else this.open = false;
    };
    const reopen = this.reopening;
    const what =
      reopen &&
      (reopen.bill.leftUnpaid
        ? reopen.place
        : reopen.refused
          ? reopen.place + ", " + formatMoney(reopen.bill.total, currentLocale()) + "."
          : reopenMessage(reopen.place, reopen.bill, reopen.booking));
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
        this.finding
          ? html`<wt-dialog
              ${trackDialog()}
              .open=${!choices}
              full-screen
              .dismissible=${!this.busy}
              aria-label=${t("found_booking.which_bill")}
              @wt-back=${(event: Event) => {
                event.stopPropagation();
                back();
              }}
              @wt-close=${(event: Event) => {
                event.stopPropagation();
                if (!this.choices && !this.reopening) back();
              }}
            >
              <till-find-bill-screen
                .api=${this.api}
                .active=${true}
                .busy=${this.busy}
                .bookingSubtitle=${this.amount + " · " + (this.booking?.contactName ?? this.guest)}
                .snapshot=${this.floor}
                .bookingRefusal=${!reopen && this.refusal ? { said: this.refusal, close: () => (this.refusal = "") } : undefined}
                .bookingSourceOrderId=${source}
                .chooseBookingBill=${this.#found}
              ></till-find-bill-screen>
            </wt-dialog>`
          : nothing
      }
      ${
        reopen
          ? html`<wt-step-sheet
              ${trackDialog()}
              open
              focus-sheet
              .busy=${this.busy}
              .modal=${this.finding}
              .heading=${t("split.action")}
              .nameDetail=${what}
              @wt-step-sheet-dismiss=${(event: CustomEvent) => leaveApproval(this.renderRoot, event.detail.reason, back)}
              @override-cancel=${back}
              @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => void reopen.confirm(event.detail)}
            >
              ${
                reopen.approval
                  ? approvalStep({ approval: reopen.approval, what: what!, busy: this.busy })
                  : html` <p data-sheet-message>${what}</p>
                      ${formMessage(this.refusal)}
                      <wt-form-actions>
                        <wt-button
                          slot="cancel"
                          variant="secondary"
                          .disabled=${this.busy}
                          @click=${back}
                          >${t("action.back")}</wt-button
                        >
                        ${
                          reopen.refused
                            ? nothing
                            : html`<wt-button
                                variant="primary"
                                .loading=${this.busy}
                                @click=${() => void reopen.confirm()}
                                >${t(reopen.checking ? "bill_pay.recheck" : "split.action")}</wt-button
                              > `
                        }
                      </wt-form-actions>`
              }
            </wt-step-sheet>`
          : nothing
      }
      ${
        !reopen && this.open && (!this.finding || choices)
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
                          .description=${billDescription(bill, dishes)}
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
