import { deliveryEmailError } from "./delivery-email-error.js";
import { itemsChoiceOf } from "../state/pay-for-items.js";
import type { EntryOptions } from "./bill-pay-entry.js";
import type { TillApi } from "../api/client.js";
import { sendReceiptEmail } from "../state/pay-email.js";
import { deliveryWords, invoiceDeliveryRefusalOf } from "../screens/ticket-delivery.js";
import { compareDecimal, decimal, isValidEmail } from "@waitron/shared";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { html, nothing } from "lit";
import { ref } from "lit/directives/ref.js";
import { t } from "../i18n/t.js";
import { payPrinterOf } from "../state/pay-equipment.js";
import type { BillPayCharge } from "./bill-pay-charge.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";

export function revealDeliveryAddress(row?: Element) {
  if (row)
    requestAnimationFrame(() =>
      row.querySelector("wt-input")?.scrollIntoView({ block: "nearest" }),
    );
}

export interface ReceiptDelivery {
  mayPrint: boolean;
  emailAvailable: boolean;
  invoicePrinter?: boolean;
  customer?: string | null;
  itemsOnly?: boolean;
  saveInvoice?: (email: string | undefined, target?: "items" | "own") => Promise<boolean>;
}

export function needsReceiptChoice(mayPrint: boolean, equipment: TillBillPayDialog["equipment"]) {
  return !mayPrint || missingPrinter(equipment);
}

function missingPrinter(equipment: TillBillPayDialog["equipment"]) {
  if (!equipment) return false;
  const printer = payPrinterOf(equipment);
  return printer.kind === "unset" || printer.kind === "none_listed";
}

export class PayDelivery {
  #customer?: string | null;
  #invoiceEmail?: string;
  #invoiceChosen?: boolean;
  #email = "";
  #chosen = false;
  #invalid = false;

  constructor(
    private readonly pay: TillBillPayDialog,
    private readonly options: Pick<
      EntryOptions,
      "chosenWay" | "ownReceipt" | "people" | "picks" | "quietAmount"
    >,
  ) {}

  whole() {
    const way = this.options.chosenWay();
    return (
      way === "whole" ||
      this.#lastShare() ||
      this.#finalAmount() ||
      (way === "items" && itemsChoiceOf(this.pay.lines, this.options.picks()).kind === "whole")
    );
  }

  #lastShare() {
    return this.options.chosenWay() === "share" && Number(this.options.people()) === 1;
  }

  #finalAmount() {
    if (this.options.chosenWay() !== "contribution" || !this.pay.balance) return false;
    const amount = this.options.quietAmount();
    return amount !== null && compareDecimal(amount, decimal(this.pay.balance.outstanding)) >= 0;
  }

  separate() {
    return this.options.ownReceipt() === true && !this.#finalAmount();
  }

  #sent?: { paymentId: string; line: string; refused: boolean };

  sendSeparate(api: TillApi, paymentId: string, id: string, recipient: string, late = false) {
    const sent = { paymentId, line: t("paid.receipt_sending"), refused: false };
    if (!late) this.#sent = sent;
    let unanswered = false;
    void sendReceiptEmail(api, { id, transaction: true }, recipient, () => {
      unanswered = true;
    }).then(
      (attempt) => {
        sent.refused = attempt.status === "failed" || attempt.status === "unknown";
        sent.line = deliveryWords(attempt, false, false, true) ?? t("paid.receipt_not_sent");
        this.pay.requestUpdate();
      },
      (error: unknown) => {
        sent.refused = true;
        sent.line = t(
          invoiceDeliveryRefusalOf(error).code === "invoice_delivery.active"
            ? "paid.receipt_active"
            : unanswered
              ? "invoice.delivery_late_check"
              : "paid.receipt_not_sent",
        );
        this.pay.requestUpdate();
      },
    );
  }

  emailResult(paymentId?: string) {
    return this.#sent && this.#sent.paymentId === paymentId ? this.#sent : undefined;
  }

  get #target() {
    if (this.options.chosenWay() === "items" && !this.whole()) return "items";
    return this.separate() ? "own" : undefined;
  }

  get #full() {
    if (
      this.#target === "items" &&
      !this.pay.invoiceReadOnly &&
      this.pay.receiptDelivery?.emailAvailable
    )
      return this.pay.itemsInvoice?.line ?? null;
    if (this.pay.receiptDelivery?.itemsOnly) return null;
    if (this.separate() && !this.pay.invoiceReadOnly && this.pay.receiptDelivery?.emailAvailable)
      return this.pay.ownInvoice?.line ?? null;
    return this.whole() &&
      !this.pay.invoiceReadOnly &&
      this.pay.invoiceChoiceOffered &&
      this.pay.receiptDelivery?.emailAvailable
      ? this.pay.invoice
      : null;
  }

  get #emailOnly() {
    const offer = this.pay.receiptDelivery;
    return !!this.#full && !offer?.mayPrint && !offer?.invoicePrinter;
  }

  get #address() {
    const saved = this.#full?.delivery;
    const email = saved?.by === "email" ? saved.address : undefined;
    return this.#emailOnly || (this.#invoiceChosen ?? email !== undefined)
      ? (this.#invoiceEmail ?? email ?? "")
      : undefined;
  }

  invoiceChoice() {
    this.#syncCustomer();
    if (!this.#full) return nothing;
    const email = this.#address;
    return html`<div
      class="receipt-way invoice-way"
      ${ref(email === undefined ? undefined : revealDeliveryAddress)}
    >
      ${deliveryChoice({
        labels: {
          sendHeading: t("invoice.send_heading"),
          sendPrint: t("payment.print_invoice"),
          sendEmail: t("payment.email_invoice"),
          email: t("payment.invoice_address"),
        },
        medium: email === undefined ? "print" : "email",
        showWays: !this.#emailOnly,
        emailOptional: this.#emailOnly,
        email: email ?? "",
        emailError: this.#invalid ? deliveryEmailError(email) : "",
        onWay: ({ detail }) => {
          this.#invoiceChosen = detail.value === "email";
          this.#invalid = false;
          this.pay.requestUpdate();
        },
        onEmail: ({ detail }) => {
          this.#invoiceEmail = detail.value;
          this.#invalid &&= !this.#acceptable;
          this.pay.requestUpdate();
        },
      })}
    </div>`;
  }

  get #mode() {
    const offer = this.pay.receiptDelivery;
    if (!offer || offer.itemsOnly) return "hidden";
    if (this.options.chosenWay() === "items") {
      if (this.whole() ? this.pay.invoice || this.pay.savedInvoice : this.pay.itemsInvoice?.line)
        return "hidden";
    } else if (this.separate()) {
      if (this.pay.ownInvoice ? this.pay.ownInvoice.line : this.pay.savedInvoice) return "hidden";
    } else if (!this.whole() || this.pay.invoice || this.pay.savedInvoice) return "hidden";
    if (!needsReceiptChoice(offer.mayPrint, this.pay.equipment)) return "hidden";
    if (!offer.emailAvailable) return "none";
    return offer.mayPrint ? "both" : "email";
  }

  get invoiceUnavailable() {
    return this.#mode === "none" && !this.pay.receiptDelivery?.invoicePrinter;
  }

  get recipient() {
    return this.#mode === "email" || (this.#mode === "both" && this.#chosen)
      ? this.#email.trim()
      : undefined;
  }

  get visible() {
    return this.#full !== null || this.#mode !== "hidden";
  }

  clear() {
    this.#invoiceChosen = this.#invoiceEmail = undefined;
    this.#email = "";
    this.#chosen = false;
    this.#invalid = false;
  }

  get blocked() {
    return this.#invalid && !this.#acceptable;
  }

  get #acceptable() {
    const address = this.#full ? this.#address?.trim() : this.recipient;
    return (
      address === undefined ||
      (address === "" && (this.#emailOnly || this.#mode === "email")) ||
      isValidEmail(address)
    );
  }

  proceed(charge: BillPayCharge, action: (saved: boolean) => void) {
    if (!this.valid()) return;
    const invoice = this.#full;
    const save = this.pay.receiptDelivery?.saveInvoice;
    const saved = invoice?.delivery;
    const address = this.#address?.trim() || undefined;
    if (!invoice || !save || address === (saved?.by === "email" ? saved.address : undefined)) {
      action(false);
      return;
    }
    charge.stopQuotes();
    const target = this.#target;
    void (target ? save(address, target) : save(address)).then(async (ok) => {
      if (!ok) return;
      await this.pay.updateComplete;
      if (
        this.pay.isConnected &&
        (target ? this.#target === target : this.whole()) &&
        !this.pay.busy
      )
        action(true);
    });
  }

  valid() {
    if (this.#acceptable) return true;
    this.#invalid = true;
    this.pay.requestUpdate();
    void this.pay.updateComplete.then(() => {
      const field = this.pay.shadowRoot?.querySelector<HTMLElement>(".receipt-way wt-input");
      field?.focus();
      field?.scrollIntoView({ block: "nearest" });
    });
    return false;
  }

  #syncCustomer() {
    const customer = this.pay.receiptDelivery?.customer;
    if (this.#customer !== customer) {
      this.#customer = customer;
      this.clear();
    }
  }

  render() {
    this.#syncCustomer();
    if (this.#mode === "hidden") return nothing;
    if (this.#mode === "none")
      return html`<div class="receipt-unavailable">${t("payment.receipt_no_way")}</div>`;
    return html`<div
      class="receipt-way"
      ${ref(this.separate() && this.recipient !== undefined ? revealDeliveryAddress : undefined)}
    >
      ${deliveryChoice({
        labels: {
          sendHeading: t("document.receipt"),
          sendPrint: t("action.print_receipt"),
          sendEmail: t("payment.email_receipt"),
          email: t("payment.receipt_address"),
        },
        medium: this.recipient === undefined ? "print" : "email",
        showWays: this.#mode === "both",
        email: this.#email,
        emailOptional: this.#mode === "email",
        emailError: this.#invalid ? deliveryEmailError(this.#email) : "",
        onWay: ({ detail }) => {
          this.#chosen = detail.value === "email";
          this.#invalid = false;
          this.pay.requestUpdate();
        },
        onEmail: ({ detail }) => {
          this.#email = detail.value;
          this.#invalid &&= !this.#acceptable;
          this.pay.requestUpdate();
        },
      })}
    </div>`;
  }
}
