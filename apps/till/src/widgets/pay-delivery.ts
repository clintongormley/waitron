import { isValidEmail } from "@waitron/shared";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { html, nothing } from "lit";
import { t } from "../i18n/t.js";
import { payPrinterOf } from "../state/pay-equipment.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";

export interface ReceiptDelivery {
  mayPrint: boolean;
  emailAvailable: boolean;
  invoicePrinter?: boolean;
}

export function needsReceiptChoice(mayPrint: boolean, equipment: TillBillPayDialog["equipment"]) {
  if (!mayPrint) return true;
  if (!equipment) return false;
  const printer = payPrinterOf(equipment);
  return printer.kind === "unset" || printer.kind === "none_listed";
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

  refused() {
    if (
      this.pay.refusal?.code === "declined" ||
      this.pay.refusal?.code === "unread" ||
      !this.pay.refusal ||
      this.pay.confirmationLocked ||
      this.pay.taken?.pending
    )
      return false;
    const chosen = !!this.recipient;
    this.clear();
    return chosen;
  }

  get visible() {
    return this.#mode !== "hidden";
  }

  clear() {
    this.#email = "";
    this.#chosen = false;
    this.#invalid = false;
  }

  get blocked() {
    return this.#invalid && this.recipient !== undefined;
  }

  get #acceptable() {
    const address = this.recipient;
    return (
      address === undefined || (address === "" && this.#mode === "email") || isValidEmail(address)
    );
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

  render() {
    if (this.#mode === "hidden") return nothing;
    if (this.#mode === "none")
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
        emailOptional: this.#mode === "email",
        emailError: this.#invalid ? t("invoice.email_invalid") : "",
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
