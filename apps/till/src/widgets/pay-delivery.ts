import { isValidEmail } from "@waitron/shared";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { html, nothing } from "lit";
import { t } from "../i18n/t.js";
import { payPrinterOf } from "../state/pay-equipment.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";

export interface ReceiptDelivery {
  mayPrint: boolean;
  emailAvailable: boolean;
}

export class PayDelivery {
  #email = "";
  #chosen = false;
  #invalid = false;

  constructor(
    private readonly pay: TillBillPayDialog,
    private readonly whole: () => boolean,
  ) {}

  get #mode() {
    const offer = this.pay.receiptDelivery;
    if (!offer || !this.whole() || this.pay.invoice || this.pay.savedInvoice) return "hidden";
    const printer = payPrinterOf(this.pay.equipment);
    if (offer.mayPrint && (printer.kind === "ready" || printer.kind === "switched_off"))
      return "hidden";
    if (!offer.emailAvailable) return "none";
    return offer.mayPrint ? "both" : "email";
  }

  get unavailable() {
    return this.#mode === "none";
  }

  get recipient() {
    return this.#mode === "email" || (this.#mode === "both" && this.#chosen)
      ? this.#email.trim()
      : undefined;
  }

  clear() {
    this.#email = "";
    this.#chosen = false;
    this.#invalid = false;
  }

  valid() {
    const address = this.recipient;
    if (address === undefined || isValidEmail(address)) return true;
    this.#invalid = true;
    this.pay.requestUpdate();
    return false;
  }

  render() {
    if (this.#mode === "hidden") return nothing;
    if (this.unavailable)
      return html`<div class="receipt-unavailable">${t("payment.receipt_no_way")}</div>`;
    return html`<div class="receipt-way">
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
        emailError: this.#invalid ? t("invoice.email_invalid") : "",
        onWay: ({ detail }) => {
          this.#chosen = detail.value === "email";
          this.#invalid = false;
          this.pay.requestUpdate();
        },
        onEmail: ({ detail }) => {
          this.#email = detail.value;
          this.#invalid = false;
          this.pay.requestUpdate();
        },
      })}
    </div>`;
  }
}
