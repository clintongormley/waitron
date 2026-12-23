import { compareDecimal, decimal, isValidEmail } from "@waitron/shared";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { css, html, nothing, type LitElement } from "lit";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { CorrectionDue, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { RefundReceiptChoice } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { needsReceiptChoice } from "./pay-delivery.js";

export interface RefundReceiptOffer {
  /** What the bill is paid over: only a refund of all of it files the correction. */
  extra: string;
  mayPrint: boolean;
  emailAvailable: boolean;
  equipment: DeviceEquipment | null;
  correctionDue: CorrectionDue;
}

export function refundReceiptOffer(
  options: InvoiceDeliveryOptions | undefined,
  extra: string | null,
  till: Pick<RefundReceiptOffer, "mayPrint" | "equipment">,
): RefundReceiptOffer | null {
  if (!options?.correctionDue || extra === null) return null;
  const { emailAvailable, correctionDue } = options;
  return { ...till, extra, emailAvailable, correctionDue };
}

/** What staff changed; what they left alone follows the offer, which can arrive later. */
export interface RefundDeliveryDraft {
  byEmail?: boolean;
  email?: string;
}

export const billRefundDeliveryStyles = css`
  .receipt-way {
    display: grid;
    gap: var(--wt-space-2);
  }
  .receipt-unavailable {
    color: var(--wt-color-text-muted);
  }
  .receipt-heading {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    letter-spacing: var(--wt-letter-spacing-caps);
    text-transform: uppercase;
  }
`;

/** How the corrected receipt a refund files goes to the customer. */
export class BillRefundDelivery {
  draft: RefundDeliveryDraft = {};
  #invalid = false;

  constructor(
    private readonly host: LitElement & {
      receiptOffer: RefundReceiptOffer | null;
      busy: boolean;
    },
    private readonly applied: () => string | null,
    private readonly changed: () => void,
  ) {}

  get #mode() {
    const offer = this.host.receiptOffer;
    const applied = this.applied();
    if (!offer || !applied || compareDecimal(decimal(applied), decimal(offer.extra)) !== 0)
      return "hidden";
    const needed = needsReceiptChoice(offer.mayPrint, offer.equipment);
    if (!offer.emailAvailable) return needed ? "none" : "hidden";
    if (!offer.mayPrint) return "email";
    return needed || offer.correctionDue.emailedTo ? "both" : "hidden";
  }

  #address({ email }: RefundDeliveryDraft) {
    return email ?? this.host.receiptOffer?.correctionDue.emailedTo ?? "";
  }

  #byEmail({ byEmail }: RefundDeliveryDraft) {
    const offer = this.host.receiptOffer;
    return offer?.mayPrint === false || (byEmail ?? !!offer?.correctionDue.emailedTo);
  }

  /** The address `draft` sends to; blank prints. */
  recipient(draft = this.draft): string {
    return this.#byEmail(draft) ? this.#address(draft).trim() : "";
  }

  /** What the request says; nothing when no choice is drawn, which leaves the way to the box. */
  get choice(): RefundReceiptChoice | undefined {
    const mode = this.#mode;
    if (mode === "hidden" || mode === "none") return undefined;
    const recipient = this.recipient();
    return recipient ? { medium: "email", recipient } : { medium: "print" };
  }

  clear() {
    this.draft = {};
    this.#invalid = false;
  }

  get #acceptable() {
    const choice = this.choice;
    return choice?.medium !== "email" || isValidEmail(choice.recipient);
  }

  valid(): boolean {
    if (this.#acceptable) return true;
    this.#invalid = true;
    this.host.requestUpdate();
    void this.host.updateComplete.then(() => {
      const field = this.host.shadowRoot?.querySelector<HTMLElement>(".receipt-way wt-input");
      field?.focus();
      field?.scrollIntoView({ block: "nearest" });
    });
    return false;
  }

  #change(change: RefundDeliveryDraft) {
    if (this.host.busy) return;
    this.draft = { ...this.draft, ...change };
    this.#invalid &&= !this.#acceptable;
    this.host.requestUpdate();
    this.changed();
  }

  render() {
    const mode = this.#mode;
    if (mode === "hidden") return nothing;
    if (mode === "none")
      return html`<p class="receipt-unavailable">${t("payment.receipt_no_way")}</p>`;
    const full = this.host.receiptOffer!.correctionDue.fullInvoice;
    const sendHeading = t(full ? "give_back.corrective_heading" : "document.receipt");
    return html`<div class="receipt-way" ?inert=${this.host.busy}>
      ${full ? html`<p class="receipt-heading">${sendHeading}</p>` : nothing}
      ${deliveryChoice({
        labels: {
          sendHeading,
          sendPrint: t(full ? "invoice.send_print" : "action.print_receipt"),
          sendEmail: t(full ? "invoice.send_email" : "payment.email_receipt"),
          email: t(full ? "invoice.email" : "payment.receipt_address"),
        },
        medium: this.#byEmail(this.draft) ? "email" : "print",
        showWays: mode === "both",
        email: this.#address(this.draft),
        emailOptional: true,
        emailError: this.#invalid ? t("invoice.email_invalid") : "",
        onWay: ({ detail }) => this.#change({ byEmail: detail.value === "email" }),
        onEmail: ({ detail }) => this.#change({ email: detail.value }),
      })}
    </div>`;
  }
}
