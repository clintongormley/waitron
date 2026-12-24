import { compareDecimal, decimal, isValidEmail } from "@waitron/shared";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { css, html, nothing, type LitElement } from "lit";
import { ref } from "lit/directives/ref.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { CorrectionDue, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import { t } from "../i18n/t.js";
import type { RefundReceiptAnswer } from "../state/bill-payment.js";
import { needsReceiptChoice, revealDeliveryAddress } from "./pay-delivery.js";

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
  /** Spent once shown, so typing the amount back to the whole extra does not scroll again. */
  #reveals = true;
  readonly #reveal = async (row?: Element) => {
    if (!row || !this.#reveals) return;
    this.#reveals = false;
    // The sheet opens on the amount, and `DialogKeysFit` then scrolls to the keys, at the latest
    // two frames after this row is drawn.
    await this.host.shadowRoot!.querySelector("wt-step-sheet")?.updateComplete;
    for (let frame = 0; frame < 2; frame++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
    revealDeliveryAddress(row);
  };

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

  /** The address `draft` sends to; blank for Print, and while none is typed. */
  recipient(draft = this.draft): string {
    return this.#byEmail(draft) ? this.#address(draft).trim() : "";
  }

  /** What staff chose, or `none` when the sheet said it can go no way; undefined when nothing is
   * drawn, which leaves the way to the box. */
  get choice(): RefundReceiptAnswer | undefined {
    const mode = this.#mode;
    if (mode === "hidden") return undefined;
    if (mode === "none") return "none";
    const recipient = this.recipient();
    // A blank address prints only where staff have no Print to choose.
    return recipient || (mode === "both" && this.#byEmail(this.draft))
      ? { medium: "email", recipient }
      : { medium: "print" };
  }

  clear() {
    this.draft = {};
    this.#invalid = false;
    this.#reveals = true;
  }

  get #acceptable() {
    const choice = this.choice;
    return (
      typeof choice !== "object" || choice.medium === "print" || isValidEmail(choice.recipient)
    );
  }

  get blocked() {
    return this.#invalid && !this.#acceptable;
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
    const full = this.host.receiptOffer!.correctionDue.fullInvoice;
    if (mode === "none")
      return html`<p class="receipt-unavailable">
        ${t(full ? "customer_change.correction_unsendable" : "payment.receipt_no_way")}
      </p>`;
    const sendHeading = t(full ? "give_back.corrective_heading" : "document.receipt");
    const byEmail = this.#byEmail(this.draft);
    return html`<div
      class="receipt-way"
      ?inert=${this.host.busy}
      ${ref(byEmail ? this.#reveal : undefined)}
    >
      ${full ? html`<p class="receipt-heading">${sendHeading}</p>` : nothing}
      ${deliveryChoice({
        labels: {
          sendHeading,
          sendPrint: t(full ? "payment.print_invoice" : "action.print_receipt"),
          sendEmail: t(full ? "payment.email_invoice" : "payment.email_receipt"),
          email: t(full ? "payment.invoice_address" : "payment.receipt_address"),
        },
        medium: byEmail ? "email" : "print",
        showWays: mode === "both",
        email: this.#address(this.draft),
        emailOptional: mode === "email",
        emailError: this.#invalid ? t("invoice.email_invalid") : "",
        onWay: ({ detail }) => {
          this.#reveals = true;
          this.#change({ byEmail: detail.value === "email" });
        },
        onEmail: ({ detail }) => this.#change({ email: detail.value }),
      })}
    </div>`;
  }
}
