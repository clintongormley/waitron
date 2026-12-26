import { paidReadStyles } from "../screens/till-ticket-view-styles.js";
import { paidLoading, printerReadFailure, retryStatus } from "../screens/receipt-printer-note.js";
import { renderOpenInvoiceEmailDialog } from "./invoice-email-dialog.js";
import { css, html, nothing, unsafeCSS, type TemplateResult, type PropertyValues } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { customElement, property, state } from "lit/decorators.js";
import { bottomMessage, formMessage, formMessageStyles, type WtDialog } from "@waitron/ui";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { failedReadPanel } from "./first-read-notice.js";
import {
  deliveryWords,
  deliversAsFullInvoice,
  originalEmailEnded,
} from "../screens/ticket-delivery.js";
import { TillTicketView } from "../screens/till-ticket-view.js";
import { clockTime, currentLocale, earlierCardDeclined, fill, t } from "../i18n/t.js";
import { formatMoney } from "@waitron/shared";
import { shownRecipientAddress } from "@waitron/country-packs";
import { paymentSlipButton, paymentSlipStyles, type PaymentSlipAction } from "./pay-equipment.js";
import { overpaidOf, billLabel, payOf } from "../state/bill-state.js";
import type { PaidPayment } from "../state/paid-payment.js";
import type { PaidTable } from "../state/paid-settlement.js";
import type { SettlementDocument, SettlementNext } from "../state/till-app-types.js";
import { counterItemsPaid, itemsPaid, itemsPaidStyles } from "./items-paid.js";
import { orderLabelFor, type CounterPaidView } from "../state/counter-paid-settlement.js";
import { cashChangePanel, cashChangePanelStyles } from "./cash-change-panel.js";
import { trackDialog } from "./track-dialog.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import "./paid-screen.js";
import {
  pendingReplacements,
  followEarlierCards,
  type EarlierCards,
} from "../state/pending-card-watch.js";
import { pendingCheck, refundOutcomeLine } from "./payment-taken.js";
import { moneyPlus } from "../state/bill-payment.js";
import { billPayBalance } from "./bill-payments-list.js";

import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-segmented-control.js";

export type SettlementDocumentClose = SettlementNext | { done: true } | { counter: true };

@customElement("till-settlement-document-dialog")
export class TillSettlementDocumentDialog extends TillTicketView {
  @property({ attribute: false }) earlierCards?: EarlierCards;
  readonly #earlier = followEarlierCards(this);

  #lateCharge(amount: string, tip: string) {
    return html`<p class="receipt-status">
      ${fill(t("bill_pay.late_received"), { amount })}
      ${tip === "0.00" ? nothing : html`<br />${fill(t("paid.items_tip"), { amount: formatMoney(tip, currentLocale()) })}`}
    </p>`;
  }

  #cardAnswer(checkAtFoot: boolean) {
    const cards = this.earlierCards;
    if (!cards) return nothing;
    const { balance } = cards;
    return html`
      ${repeat(
        pendingReplacements(balance),
        (p) => p.submissionId,
        (p) =>
          html` <div slot="receipt" class="paid-receipt counted-pending">
            <p class="earlier">
              ${fill(t("bill_pay.earlier_pending"), { amount: formatMoney(moneyPlus(p.applied, p.tip), currentLocale()) })}
            </p>
            ${p.readerCheckedAt ? html`<p>${fill(t("bill_pay.last_checked"), { time: clockTime(Date.parse(p.readerCheckedAt)) })}</p>` : nothing}
            ${checkAtFoot ? nothing : pendingCheck(() => this.#earlier.check(p.submissionId), !!this.#earlier.checking && this.#earlier.checking !== p.submissionId)}
          </div>`,
      )}
      <div slot="receipt" class="paid-receipt" role="status">
        ${balance.payments
          .filter((p) => p.state === "received" && cards.choices?.get(p.submissionId) === "replace")
          .map((p) =>
            this.#lateCharge(formatMoney(moneyPlus(p.applied, p.tip), currentLocale()), p.tip),
          )}
      </div>
      ${overpaidOf(balance) === null ? nothing : billPayBalance(balance)}
    `;
  }

  @property() captureMessage = "";

  @property({ attribute: false }) actionError: string | TemplateResult = "";
  static override styles = [
    ...TillTicketView.styles,
    formMessageStyles,
    paidReadStyles,
    css`
      wt-amount-block[slot="result"]::part(amount) {
        font-size: calc(var(--wt-font-size-xl) + var(--wt-space-2));
      }
      .earlier {
        font-weight: var(--wt-font-weight-bold);
        text-wrap: balance;
      }
      till-paid-screen .counted-pending > p + p {
        color: var(--wt-color-text-muted);
      }
      till-paid-screen .counted-pending {
        display: block;
        margin-block: var(--wt-space-3);
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-warning);
      }
      .settlement-footer {
        width: 100%;
        display: grid;
        gap: var(--wt-space-3);
      }
      .settlement-footer > .form-message {
        margin: 0;
        contain: inline-size;
      }
    `,
    itemsPaidStyles,
    cashChangePanelStyles,
    paymentSlipStyles,
    css`
      :host([slot="counter-paid"]) {
        display: block;
        block-size: 100%;
        min-block-size: 0;
      }

      :is(.paid-facts, .balance) {
        margin: var(--wt-space-3) var(--wt-space-5);
        border-block-start: 1px solid var(--wt-color-border);
        font-size: var(--wt-font-size-md);
      }

      :is(.paid-facts, .balance) div {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-3);
        padding: var(--wt-space-3) var(--wt-space-1);
        border-block-end: 1px solid var(--wt-color-border);
      }

      :is(.paid-facts, .balance) dt {
        color: var(--wt-color-text-muted);
      }

      :is(.paid-facts, .balance) dd {
        margin: 0;
        text-align: end;
        font-variant-numeric: tabular-nums;
      }

      .paid-receipt[slot="result"]:has(.receipt-status) {
        margin-block-start: var(--wt-space-4);
      }

      .paid-receipt {
        margin: 0 var(--wt-space-3);
        color: var(--wt-color-text-muted);
        text-align: center;
        font-size: var(--wt-font-size-sm);
      }

      [data-paid-cash-change] {
        margin-block-start: var(--wt-space-2);
      }

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        till-paid-screen[data-counter-paid] > [data-paid-cash-change] {
          margin-block-end: 0;
          padding-block: var(--wt-space-2);
        }

        /* Tighter than on the upright Paid screens, leaving the result's column room for the first
           owed dish. */
        till-paid-screen[data-counter-paid] .items-paid-remaining h2 {
          padding-block-start: var(--wt-space-1);
        }

        till-paid-screen[data-counter-paid] .items-paid-remaining wt-dish-pick-row::part(row) {
          min-block-size: var(--wt-tap-min);
        }
      }

      till-paid-screen[data-counter-docked] > [data-paid-cash-change] {
        padding-block: var(--wt-space-2);
      }

      till-paid-screen[data-counter-docked] .items-paid-remaining wt-dish-pick-row::part(row) {
        min-block-size: var(--wt-tap-min);
      }

      .paid-receipt[data-delivery-failed] .receipt-status {
        color: var(--wt-color-danger);
        --wt-action-text: var(--wt-color-danger);
      }

      .paid-receipt p {
        margin: 0;
      }

      .paid-receipt p.receipt-status {
        font-size: var(--wt-font-size-md);
      }

      .paid-delivery {
        margin: var(--wt-space-3);
      }

      .paid-delivery > .form-message {
        max-width: var(--wt-modal-compact-width);
        margin-inline: auto;
      }

      .paid-delivery > .form-message + .form-message {
        margin-top: var(--wt-space-3);
      }

      .paid-delivery [data-test="retry-receipt"] {
        inline-size: 100%;
        margin-block-end: var(--wt-space-2);
      }

      .document-actions:has(> .open-drawer) {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: start;
        gap: var(--wt-space-2);
      }

      .document-actions:has(> .open-drawer) > .delivery {
        min-block-size: calc(8 * var(--wt-tap-min));
        overflow-wrap: anywhere;
        padding: var(--wt-space-1);
        margin: calc(-1 * var(--wt-space-1));
      }

      .payment-slip {
        grid-column: 1 / -1;
        margin-block: var(--wt-space-2);
      }

      :is(
        [data-settlement-choice],
        [data-print-undelivered],
        .document-actions > .delivery > :is(.invoice-printer, wt-button),
        wt-dialog[form-width] > .invoice-printer,
        wt-dialog[form-width] > .invoice-printer + [data-test="print-invoice"]
      ) {
        margin-block-end: var(--wt-space-2);
      }

      /* Two buttons in one line of text would make the window as wide as both side by side. */
      wt-dialog[form-width]
        > .invoice-printer
        + :is([data-print-undelivered], [data-test="print-invoice"]) {
        display: block;
      }
    `,
  ];

  protected override get autoRefreshDelivery(): boolean {
    return this.result.invoiceType === "F1";
  }

  protected override get prefersInvoiceDeliveryPrinter(): boolean {
    return this.printDocument === "invoice" && !this.useDeviceInvoicePrinter;
  }

  @property() countedSlipId?: string;
  @property({ attribute: false }) paymentSlip?: PaymentSlipAction;

  @property({ attribute: false }) cashChange: string | null = null;

  @property({ attribute: false }) undelivered?: SettlementDocument["undelivered"];
  @property({ attribute: false }) emailedTo?: string;

  @property({ attribute: false }) paid: PaidPayment | null = null;
  @property({ attribute: false }) panelInset?: number;
  @property({ attribute: false }) deliveryOffline?: boolean;
  @property({ attribute: false }) paidTable?: PaidTable;
  @property({ attribute: false }) counterPaid?: CounterPaidView;
  readonly #checkingBills = () =>
    this.counterPaid === undefined
      ? !!this.paidTable?.checking
      : this.counterPaid.remaining === undefined;
  readonly #billsRead = new FirstListRead(this, this.#checkingBills, { locale: currentLocale });
  @property({ attribute: false }) paidTendered?: string;
  @property({ type: Boolean }) newSale = false;

  @state() private printed = false;
  @state() private paidDelivery = false;
  @state() private choice: "receipt" | "invoice" = "receipt";

  constructor() {
    super();
    this.printDocument = "receipt";
  }

  // The server's `owesOriginal` (apps/server/src/owed-receipts.ts) prints nothing at close beside
  // any original attempt that may have arrived.
  #originalMayHaveArrived(): boolean {
    return (
      this.deliveries?.history.some(
        (attempt) => attempt.designation === "original" && attempt.status !== "failed",
      ) === true
    );
  }

  #closingState(): "prints" | "switched-off" | "no-printer" | "not-allowed" | null {
    if (this.receiptDesignation() !== "original" || this.#originalMayHaveArrived()) return null;
    if (!this.canPrintReceipt) return "not-allowed";
    if (this.receiptEquipment === undefined) return null;
    const { resolved: printer, choices } = this.receiptEquipment;
    if (printer == null) return choices.length === 0 ? null : "no-printer";
    return printer.available ? "prints" : "switched-off";
  }

  protected override renderReceiptPrinterNote(designation: "original" | "duplicate") {
    const closingSaysWhy =
      designation === "original" &&
      this.paid === null &&
      !this.invoicePrinterReadFailed &&
      this.#closingState() !== null;
    return closingSaysWhy ? nothing : super.renderReceiptPrinterNote(designation);
  }

  protected override renderReceiptRetry(
    failedButSuperseded: boolean,
    variant: "secondary" | "primary" = "secondary",
  ) {
    return super.renderReceiptRetry(failedButSuperseded, variant, this.paid === null ? "md" : "lg");
  }

  protected override closingQueuesOriginal(): boolean {
    const state = this.#closingState();
    return state === "prints" || state === "switched-off";
  }

  protected override lastInvoiceEmailAttempt(): undefined {
    return undefined;
  }

  protected override emailAction() {
    return this.paid && this.result.invoiceType !== "F1"
      ? (this.deliveries?.actions.email ?? null)
      : super.emailAction();
  }

  #closingText(state: "prints" | "switched-off" | "no-printer" | "not-allowed") {
    const email = this.emailAction() !== null;
    return state === "not-allowed"
      ? t("settlement.closing_not_allowed")
      : state === "no-printer"
        ? t("settlement.closing_no_printer")
        : state === "switched-off"
          ? t("settlement.closing_switched_off").replace(
              "{printer}",
              () => this.receiptEquipment!.resolved!.name,
            )
          : t(email ? "settlement.closing_prints" : "settlement.closing_prints_no_email");
  }

  #closingLine() {
    const state = this.#closingState();
    return state === null
      ? nothing
      : html`<p data-settlement-closing=${state}>${this.#closingText(state)}</p>`;
  }

  #tapped = false;
  #followed = false;

  /** Until a choice is tapped, the choice follows the result's document. */
  override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("receiptEquipment") || this.choice !== "receipt") {
      const dialog = this.renderRoot.querySelector<WtDialog>(
        "wt-dialog:has(> .document-actions > .open-drawer)",
      );
      if (dialog)
        dialog.blockStart =
          this.choice === "receipt" ? (dialog.blockStart ?? dialog.openBlockStart) : undefined;
    }
    if (changed.get("undelivered"))
      [this.printed, this.deliveryBusy, this.actionError] = [false, false, ""];
    if (this.shadowRoot?.activeElement?.hasAttribute("data-check-pending"))
      void this.renderRoot.querySelector("till-paid-screen")?.focusBack({ preserveFocus: true });
    if (this.#tapped || !changed.has("result") || this.result === undefined) return;
    const choice = this.result.invoiceType === "F1" ? "invoice" : "receipt";
    if (choice === this.choice) return;
    this.choice = choice;
    this.printDocument = choice;
    this.#followed = true;
  }

  override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.counterPaid !== undefined && changed.has("result"))
      void this.renderRoot.querySelector("till-paid-screen")?.focusBack();
    if (!this.#followed) return;
    this.#followed = false;
    this.readInvoicePrinters();
  }

  #close(detail: SettlementDocumentClose = null): void {
    this.dispatchEvent(
      new CustomEvent<SettlementDocumentClose>("settlement-close", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  readonly #deliveryRead = new FirstListRead(
    this,
    () => !!this.paid && this.#paidReceiptStatus().state === "loading",
    { locale: currentLocale },
  );

  #paidReceiptStatus(): {
    text: string;
    state?: "done" | "failed" | "pending" | "options" | "loading" | "unread";
  } {
    if (this.receiptNeedsHandover) return { text: t("invoice.print_done") };
    const original = this.deliveries?.history.find(
      (attempt) => attempt.designation === "original" && attempt.status === "sent",
    );
    const receipt = this.originalReceiptPrint;
    const invoice = deliversAsFullInvoice(this.result);
    const printed = (printer?: string) =>
      printer === undefined
        ? t(invoice ? "paid.invoice_printed_unnamed" : "paid.receipt_printed_unnamed")
        : fill(t(invoice ? "paid.invoice_printed" : "paid.receipt_printed"), { printer });
    if (original !== undefined)
      return {
        text: deliveryWords(original, false, false, !invoice) ?? printed(original.printerName),
        state: "done",
      };
    if (receipt?.status === "done") return { text: printed(receipt.printerName), state: "done" };
    const current = this.deliveries?.current;
    if (current?.designation === "original") {
      if (!invoice && current.medium === "email" && current.status === "failed")
        return { text: t("paid.receipt_not_sent"), state: "failed" };
      const text = deliveryWords(current, false, false, !invoice);
      if (text !== undefined) {
        const status = current.status;
        if ((status === "queued" || status === "sending") && current.printerHold === null)
          return { text, state: "pending" };
        return {
          text,
          state: status === "sent" ? "done" : status === "failed" ? "failed" : undefined,
        };
      }
    }
    if (receipt?.status === "queued" || receipt?.status === "printing")
      return {
        text: t(invoice ? `invoice.print_${receipt.status}` : "paid.receipt_printing"),
        state: "pending",
      };
    if (receipt?.status === "failed")
      return { text: t(invoice ? "invoice.print_failed" : "paid.receipt_failed"), state: "failed" };
    if (this.originalReceiptReadFailed || this.deliveriesReadFailed)
      return this.autoRefreshDelivery
        ? { text: t("invoice.delivery_rechecking") }
        : { text: t("paid.open_delivery"), state: "unread" };
    if (this.originalReceiptBusy || this.invoicePrinterLoading)
      return { text: "", state: "loading" };
    if (!invoice && this.deliveryRefusal?.code === "invoice_delivery.active")
      return { text: t("paid.receipt_active") };
    if (!invoice && this.deliveryRefusal)
      return { text: t("paid.receipt_not_sent"), state: "failed" };
    const closing = this.#closingState();
    if (
      closing === "no-printer" ||
      (closing === null &&
        !invoice &&
        this.canPrintReceipt &&
        !this.invoicePrinterReadFailed &&
        !this.receiptEquipment?.resolved &&
        this.receiptDesignation() === "original")
    )
      return { text: t("paid.receipt_no_printer") };
    if (closing === "prints" || (closing === "not-allowed" && this.emailAction() !== null))
      return {
        text: t(invoice ? "paid.invoice_options" : "paid.receipt_options"),
        state: "options",
      };
    return {
      text:
        closing === null
          ? t(invoice ? "invoice.not_delivered" : "paid.receipt_not_sent")
          : this.#closingText(closing),
    };
  }

  #paidReceipt(retryBills?: () => void) {
    const { text, state } = this.#paidReceiptStatus();
    if (state === "loading")
      return html`<div slot="receipt" class="paid-receipt">
        ${paidLoading(this.#deliveryRead.view)}
      </div>`;
    return html`<div
      slot="receipt"
      class="paid-receipt"
      ?data-delivery-failed=${state === "failed"}
    >
      ${
        state === "unread"
          ? printerReadFailure(
              t(this.deliveryOffline ? "server.none_answering" : "paid.receipt_read_failed"),
              this.originalReceiptBusy,
              () => {
                retryBills?.();
                return retryStatus(this);
              },
            )
          : nothing
      }
      ${
        state !== "done" &&
        state !== "pending" &&
        (this.canPrintReceipt || this.receiptNeedsHandover || this.emailAction() !== null)
          ? html`<wt-button
              variant="link"
              class="receipt-status"
              aria-label=${state === "options" || state === "unread" ? text : `${text} — ${t("paid.open_delivery")}`}
              data-paid-delivery
              @click=${() => {
                this.paidDelivery = true;
              }}
              >${text}</wt-button
            >`
          : state === "unread"
            ? nothing
            : html`<p class="receipt-status" role="status">${text}</p>`
      }
    </div>`;
  }

  #deliveryScreen(heading: string) {
    const title = t(
      this.result.invoiceType === "F1" ? "settlement.full_invoice" : "document.receipt",
    );
    return html`<wt-dialog
      ${trackDialog()}
      open
      full-screen
      .panelInset=${this.panelInset}
      data-paid-delivery-screen
      aria-label=${title}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.paidDelivery = false;
      }}
    >
      <wt-full-screen-panel .bodyLabel=${title}>
        <wt-top-bar
          slot="header"
          .heading=${title}
          .backLabel=${heading}
          @wt-back=${(event: Event) => {
            event.stopPropagation();
            const bar = event.currentTarget as HTMLElement;
            void bar.closest<WtDialog>("wt-dialog")?.requestClose("navigation");
          }}
        ></wt-top-bar>
        <div class="paid-delivery">
          ${this.#deliveryControls()}${formMessage(this.actionError)}${formMessage(this.captureMessage)}
        </div>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }

  #paid(payment: PaidPayment) {
    const money = (amount: string) => formatMoney(amount, currentLocale());
    const cards = this.earlierCards;
    const counted = cards?.balance.payments.find((p) => p.submissionId === cards.counted);
    const pending = counted?.state === "pending";
    const received = counted?.state === "received";
    const failed = counted?.state === "declined" || counted?.state === "failed";
    const owed = cards?.balance.outstanding;
    const short = counted && owed !== "0.00" && overpaidOf(cards!.balance) === null;
    const decline = failed
      ? counted
      : short
        ? cards?.balance.payments.find(
            (p) =>
              cards.choices?.get(p.submissionId) === "count-paid" &&
              (p.state === "declined" || p.state === "failed"),
          )
        : undefined;
    const refusal =
      decline &&
      (owed === "0.00"
        ? t("bill_pay.payment_failed")
        : earlierCardDeclined(
            money(moneyPlus(decline.applied, decline.tip)),
            owed === decline.applied && decline.tip === "0.00" ? undefined : money(owed!),
          ));
    const amount = money(counted ? moneyPlus(counted.applied, counted.tip) : payment.amount);
    const heading = failed || short ? t("bill_pay.balance") : t("paid.title");
    const counter = this.counterPaid;
    const inline = counter !== undefined && (this.panelInset ?? 0) > 0;
    if (this.paidDelivery && !inline) return this.#deliveryScreen(heading);
    const { table = "", bill = "", next, retry, items } = this.paidTable ?? {};
    const order =
      counter === undefined ? "" : orderLabelFor(counter.sourceNumber ?? counter.number);
    const counterDue = counter?.remaining?.due ?? null;
    const itemView =
      counter === undefined
        ? items === undefined
          ? undefined
          : itemsPaid(items, bill)
        : {
            subtitle:
              counterDue !== null
                ? fill(t("paid.items_left"), { bill: order, amount: money(counterDue) })
                : counter.remaining?.due === null
                  ? fill(t("paid.counter_all_paid"), { order })
                  : order,
            rest:
              counterDue === null
                ? null
                : fill(t("paid.pay_the_rest"), { amount: money(counterDue) }),
            content: counterItemsPaid(counter),
          };
    const continuingItems = itemView?.rest != null;
    const replaced = cards && pendingReplacements(cards.balance);
    const check = pending
      ? counted
      : !continuingItems && replaced?.length === 1
        ? replaced[0]
        : undefined;
    const loading = this.#checkingBills();
    const retryRead =
      counter === undefined ? retry : counter.remaining === null ? counter.retry : undefined;
    const combined =
      this.deliveryOffline &&
      this.paidTable?.offline &&
      this.#paidReceiptStatus().state === "unread";
    const billsUnconfirmed = loading || retryRead !== undefined;
    const restored = this.result.restoredCard;
    const place = restored ? t("find_bill.title") : counter !== undefined ? order : table;
    const back =
      place !== ""
        ? fill(t(counter === undefined ? "paid.back_to" : "paid.counter_back_order"), { place })
        : t(this.newSale ? "action.new_sale" : "action.back");
    const backToCounter = () => this.#close({ counter: true });
    const close = () => (counter === undefined ? this.#close() : this.#close({ done: true }));
    const nextLabel = continuingItems
      ? t("paid.items_next_guest")
      : counter !== undefined
        ? t("paid.counter_back")
        : next === undefined
          ? (this.paidTable?.backLabel ?? back)
          : fill(t("paid.pay_bill"), { bill: billLabel(next) });
    const owedNext = next === undefined || continuingItems ? null : payOf(next);
    const tableBalance =
      next === undefined || owedNext === null
        ? nothing
        : html`<div>
            <dt>${fill(t("paid.owed_on_table"), { table })}</dt>
            <dd>${billLabel(next)} ${money(owedNext)}</dd>
          </div>`;
    const paidBy = t(payment.method === "cash" ? "tender.cash" : "tender.card");
    const screen = html`<till-paid-screen
      ?data-counted-paid=${!!counted}
      ?data-restored-paid=${!!restored}
      ?data-counter-paid=${counter !== undefined}
      ?data-counter-docked=${inline}
      ?data-items-paid=${itemView !== undefined}
      .heading=${heading}
      .refusal=${this.paidDelivery ? nothing : bottomMessage(this.actionError, this.#earlier.failed ? t("first_read.failed") : null, refusal)}
      .subtitle=${restored?.ref ?? itemView?.subtitle ?? bill}
      .backLabel=${restored ? place : counter === undefined ? table || t("action.back") : t("tab.counter")}
      .back=${counter === undefined ? undefined : backToCounter}
      .sentence=${fill(t(payment.method === "cash" ? "paid.in_cash" : "paid.by_card"), { amount })}
      .extraLine=${counter === undefined && itemView !== undefined && payment.change !== null && payment.change !== "0.00" ? fill(t("paid.change"), { amount: money(payment.change) }) : null}
      .next=${billsUnconfirmed ? null : nextLabel}
      .checkingCard=${!!check && this.#earlier.checking === check.submissionId}
      .payRest=${check ? t("bill_pay.recheck") : billsUnconfirmed ? null : (itemView?.rest ?? null)}
      .backToTable=${billsUnconfirmed || continuingItems || next !== undefined ? back : null}
      .slip=${counted && (!received || counted.id !== this.countedSlipId) ? null : (this.paymentSlip ?? null)}
      @paid-next=${() => (counter !== undefined && !continuingItems ? backToCounter() : this.#close(continuingItems ? { way: "items" } : next?.workingOrderId))}
      @paid-rest=${() => (check ? this.#earlier.check(check.submissionId) : this.#close({ way: "whole" }))}
      @paid-back=${close}
      @keydown=${(event: KeyboardEvent) => {
        if (!inline || event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        backToCounter();
      }}
    >
      ${this.paidDelivery ? nothing : formMessage(this.captureMessage, "message")}
      ${
        pending
          ? html`<wt-amount-block slot="result">
              ${fill(t("paid.by_card"), { amount })}
              <div slot="breakdown">
                <strong class="counted-pending">${t("bill_pay.counted_pending")}</strong>
                ${counted.readerCheckedAt ? html`<p>${fill(t("bill_pay.last_checked"), { time: clockTime(Date.parse(counted.readerCheckedAt)) })}</p>` : nothing}
              </div>
            </wt-amount-block>`
          : failed || short
            ? html`<div slot="result" class="paid-receipt">
                ${!failed ? this.#lateCharge(amount, counted.tip) : nothing}
              </div>`
            : nothing
      }
      ${failed || short ? billPayBalance(cards!.balance) : nothing}
      ${this.#cardAnswer(!pending && !!check)}
      ${this.#paidReceipt(combined ? retryRead : undefined)}
      ${
        counter !== undefined &&
        payment.change !== null &&
        payment.change !== "0.00" &&
        this.paidTendered !== undefined
          ? cashChangePanel(payment.change, this.paidTendered)
          : nothing
      }
      ${itemView?.content}
      ${
        counted && !received && (counted.tip === "0.00" || failed) && tableBalance === nothing
          ? nothing
          : counted && !received
            ? html`<dl class="paid-facts">
                ${
                  counted.tip !== "0.00" && !failed
                    ? html`<div>
                        <dt>${t("bill_pay.tip")}</dt>
                        <dd>${money(counted.tip)}</dd>
                      </div>`
                    : nothing
                }
                ${tableBalance}
              </dl>`
            : itemView !== undefined || (restored && payment.tip === "0.00")
              ? tableBalance === nothing
                ? nothing
                : html`<dl class="paid-facts">${tableBalance}</dl>`
              : html`<dl class="paid-facts">
                  <div>
                    <dt>${t("bill_pay.method")}</dt>
                    <dd>
                      ${payment.reader === undefined ? paidBy : `${paidBy} · ${payment.reader}`}
                    </dd>
                  </div>
                  ${
                    payment.tip === "0.00"
                      ? nothing
                      : html`<div>
                          <dt>${t("bill_pay.tip")}</dt>
                          <dd>${money(payment.tip)}</dd>
                        </div>`
                  }
                  ${
                    payment.change === null || payment.change === "0.00"
                      ? nothing
                      : html`<div data-settlement-change>
                          <dt>${t("label.change")}</dt>
                          <dd>${money(payment.change)}</dd>
                        </div>`
                  }
                  ${tableBalance}
                </dl>`
      }
      ${
        loading
          ? html`<div slot="message" class="bill-check">${paidLoading(this.#billsRead.view)}</div>`
          : combined || retryRead === undefined
            ? nothing
            : html`<div slot="message" class="bill-check">
                ${failedReadPanel(
                  this.paidTable?.offline
                    ? t("server.none_answering")
                    : counter === undefined
                      ? fill(t("paid.bills_read_failed"), {
                          table: table.replace(/ (?=\S+$)/, "\u00a0"),
                        })
                      : fill(t("paid.counter_read_failed"), { order }),
                  retryRead,
                )}
              </div>`
      }
    </till-paid-screen>`;
    if (inline) return this.paidDelivery ? html`${screen}${this.#deliveryScreen(heading)}` : screen;
    return html`<wt-dialog
      ${trackDialog()}
      open
      full-screen
      .panelInset=${this.panelInset}
      aria-label=${heading}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (counter === undefined) this.#close();
        else backToCounter();
      }}
    >
      ${screen}
    </wt-dialog>`;
  }

  #deliveryControls() {
    const receipt = this.choice === "receipt" || this.result.invoiceType !== "F1";
    const designation = this.receiptDesignation();
    const printer = this.receiptEquipment?.resolved;
    return html`
      ${this.renderInvoicePrinter()}
      ${
        receipt
          ? designation === null || !this.canPrintReceipt
            ? nothing
            : printer == null
              ? this.renderReceiptPrinterNote(designation)
              : html`<wt-button
                    data-test=${designation === "original" ? "print-receipt" : "reprint"}
                    variant="primary"
                    ?disabled=${!printer.available || this.invoicePrinterLoading || this.invoicePrinterBlocked || this.originalReceiptBusy || this.deliveryBusy}
                    @click=${() => this.dispatchEvent(new CustomEvent(designation === "original" ? "print-receipt" : "reprint", { bubbles: true, composed: true }))}
                    >${t(designation === "original" ? "invoice.print_on" : "invoice.print_on_copy").replace("{printer}", () => printer.name)}</wt-button
                  >${this.renderReceiptPrinterNote(designation)}`
          : this.savedA4Retry === undefined
            ? this.renderInvoicePrint()
            : nothing
      }
      ${this.renderOriginalDelivery({ includeRetry: true, retryFirst: this.paidDelivery })}
      ${renderOpenInvoiceEmailDialog(this, this.emailAction() !== null)}
    `;
  }

  async #printUndelivered(): Promise<void> {
    const { undelivered } = this;
    if (this.deliveryBusy) return;
    this.deliveryBusy = true;
    const failed = await undelivered!.print!.send().catch(() => "failed");
    if (this.undelivered !== undelivered) return;
    [this.deliveryBusy, this.printed] = [false, !failed];
    this.actionError = failed ? t("invoice.print_failed") : "";
  }

  #printButton(printer?: string) {
    if (printer === undefined) return nothing;
    return html`<wt-button
      variant="secondary"
      data-print-undelivered
      ?disabled=${this.deliveryBusy || this.invoicePrinterBlocked}
      @click=${() => void this.#printUndelivered()}
      >${fill(t("invoice.print_on"), { printer })}</wt-button
    >`;
  }

  /** After a close, a printer picked here answers that none was assigned. */
  #closedParts({ closed, why }: NonNullable<SettlementDocument["undelivered"]>, full: boolean) {
    if (closed === undefined)
      return { why, controls: this.#printButton(this.undelivered?.print?.on) };
    const status = this.originalReceiptPrint?.status;
    if (
      this.#originalMayHaveArrived() ||
      (status !== undefined && status !== "not_queued" && status !== "failed")
    )
      return { why: "", controls: nothing };
    const printer = (full ? this.invoiceEquipment : this.receiptEquipment)?.resolved;
    const print = full
      ? this.invoicePrintersEnabled && this.savedA4Retry === undefined
        ? this.renderInvoicePrint()
        : nothing
      : this.#printButton(printer?.available ? printer.name : undefined);
    return {
      why:
        closed === "unsent" || !printer
          ? why
          : printer.available
            ? ""
            : fill(t("equipment.printer_switched_off"), { item: printer.name }),
      controls: html`${this.renderInvoicePrinter()}${print}`,
    };
  }

  #undelivered(undelivered: NonNullable<SettlementDocument["undelivered"]>, done: TemplateResult) {
    const emailed = this.emailedTo !== undefined && !originalEmailEnded(this.deliveries);
    const full = deliversAsFullInvoice(this.result);
    const { medium, status } = this.deliveries?.current ?? {};
    const unread = this.canPrintReceipt && this.deliveriesReadFailed;
    const { why, controls } = this.#closedParts(undelivered, full);
    const problem = this.actionError || why;
    return html`<wt-dialog
      ${trackDialog()}
      open
      form-width
      .heading=${t("settlement.document")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
      }}
    >
      ${refundOutcomeLine(undelivered.refunded)}
      ${emailed || this.printed || !problem ? nothing : html`<div data-undelivered>${formMessage(problem)}</div>`}
      ${
        unread
          ? failedReadPanel(
              t(full ? "invoice.delivery_read_failed" : "paid.receipt_read_failed"),
              () =>
                void this.dispatchEvent(
                  new CustomEvent("refresh-receipt", { bubbles: true, composed: true }),
                ),
            )
          : emailed || this.printed
            ? html`<p role="status" ?data-emailed-to=${emailed}>
                ${
                  this.printed
                    ? t(full ? "invoice.print_queued" : "paid.receipt_printing")
                    : medium === "email" && status === "sent"
                      ? fill(t("invoice.pay_emailed_to"), { address: this.emailedTo! })
                      : t(full ? "invoice.delivery_sending" : "paid.receipt_sending")
                }
              </p>`
            : this.canPrintReceipt
              ? html`${controls}${this.renderDelivery()}`
              : nothing
      }
      ${renderOpenInvoiceEmailDialog(this, this.emailAction() !== null)}
      <wt-form-actions slot="footer">${done}</wt-form-actions>
    </wt-dialog>`;
  }

  override render() {
    if (this.paid !== null) return this.#paid(this.paid);
    const done = html`<wt-button
      data-settlement-done
      slot="cancel"
      variant="secondary"
      @click=${() => this.#close({ done: true })}
      >${t("settlement.done")}</wt-button
    >`;
    if (this.undelivered !== undefined) return this.#undelivered(this.undelivered, done);
    return html`<wt-dialog
      ${trackDialog()}
      open
      form-width
      .heading=${t("settlement.document")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
      }}
    >
      ${
        this.cashChange !== null && this.cashChange !== "0.00"
          ? html`<p data-settlement-change>
              ${t("label.change")} ${formatMoney(this.cashChange, currentLocale())}
            </p>`
          : nothing
      }
      <wt-segmented-control
        data-settlement-choice
        equal-width
        hide-label
        manual-activation
        reselect
        .label=${t("settlement.document")}
        .value=${this.choice}
        .options=${[
          { value: "receipt", label: t("document.receipt") },
          { value: "invoice", label: t("settlement.full_invoice") },
        ]}
        @wt-change=${(event: CustomEvent<{ value: "receipt" | "invoice" }>) => {
          event.stopPropagation();
          this.#tapped = true;
          this.choice = event.detail.value;
          this.printDocument =
            this.choice === "invoice" && this.result.invoiceType === "F1" ? "invoice" : "receipt";
          this.readInvoicePrinters();
        }}
      ></wt-segmented-control>
      ${
        this.choice === "invoice" && this.result.invoiceType !== "F1"
          ? html`<p>${t("settlement.replacement_unavailable")}</p>`
          : nothing
      }
      ${
        this.choice === "invoice" && this.result.recipient
          ? html`<p>
              ${this.result.recipient.legalName}<br />${this.result.recipient.taxId}<br />${shownRecipientAddress(this.result.recipient.address, this.result.recipient.countryCode)}
            </p>`
          : nothing
      }
      <div class=${this.choice === "receipt" ? "document-actions" : nothing}>
        <div class="delivery">${this.#deliveryControls()} ${this.#closingLine()}</div>
        ${this.renderDrawer("md")}
        ${
          this.paymentSlip === undefined
            ? nothing
            : html`<div class="payment-slip">${paymentSlipButton(this.paymentSlip)}</div>`
        }
      </div>
      ${
        this.captureMessage
          ? html`<div class="settlement-footer" slot="footer">
              ${formMessage(this.actionError)}${formMessage(this.captureMessage)}
              <wt-form-actions>${done}</wt-form-actions>
            </div>`
          : html`<wt-form-actions slot="footer" .error=${this.actionError}
              >${done}</wt-form-actions
            >`
      }
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-settlement-document-dialog": TillSettlementDocumentDialog;
  }
}
