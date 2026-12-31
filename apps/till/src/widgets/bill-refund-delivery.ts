import { firstReadNotice } from "./first-read-notice.js";
import { deliveryEmailError } from "./delivery-email-error.js";
import { compareDecimal, decimal, isValidEmail, isZeroDecimal } from "@waitron/shared";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { css, html, nothing, type LitElement } from "lit";
import { ref } from "lit/directives/ref.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { CorrectionDue } from "../api/invoice-delivery-api.js";
import type { RepaidPart } from "./payment-taken.js";
import type { BillBalance } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import type { RefundReceiptAnswer } from "../state/bill-payment.js";
import { overpaidOf } from "../state/bill-state.js";
import { NO_WAY, documentDue } from "../state/close-paid-bill.js";
import { payHeldInvoice } from "../state/pay-invoice-choice.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { needsReceiptChoice, revealDeliveryAddress } from "./pay-delivery.js";

export type DeliveryWait = NonNullable<BillRefunding["deliveryRead"]> & {
  retry: () => Promise<void>;
};

export interface RefundReceiptOffer {
  extra: string;
  mayPrint: boolean;
  emailAvailable: boolean;
  equipment: DeviceEquipment | null;
  correctionDue: CorrectionDue;
}

interface RefundReceiptAsk extends Pick<RefundReceiptOffer, "mayPrint" | "equipment"> {
  open: BillRefunding;
  balance: BillBalance | null;
  invoices: Parameters<typeof payHeldInvoice>[1];
}

export function refundReceiptOffer(
  ask: RefundReceiptAsk,
  parts: () => RepaidPart[],
  amount: string,
): RefundReceiptOffer | null {
  const { open, balance, mayPrint, equipment } = ask;
  if (!open.deliveryOptions) return null;
  const { emailAvailable, correctionDue } = open.deliveryOptions;
  const { bookingCorrections } = open.deliveryOptions;
  if (bookingCorrections) {
    const bookings = parts().filter(({ payment }) => payment.method === "booking_advance");
    if (bookings.length !== 1) return null;
    const bookingId = bookings[0]!.payment.id;
    const due = bookingCorrections[bookingId];
    return due
      ? {
          mayPrint,
          equipment,
          extra: amount,
          emailAvailable: due.emailAvailable,
          correctionDue: due,
        }
      : null;
  }
  const extra = overpaidOf(balance);
  if (extra === null) return null;
  const document = correctionDue ?? firstReceiptOf(ask);
  return document ? { mayPrint, equipment, extra, emailAvailable, correctionDue: document } : null;
}

/** The first receipt the bill gets once it is exactly paid. A full invoice goes its own way, and
 * the box issues nothing for a bill whose total is zero. */
function firstReceiptOf({ open, balance, invoices }: RefundReceiptAsk): CorrectionDue | undefined {
  if (!balance || balance.saleId !== undefined || isZeroDecimal(decimal(balance.total))) return;
  return payHeldInvoice(open, invoices) ? undefined : { fullInvoice: false };
}

const HEADING = {
  receipt: "document.receipt",
  invoice: "give_back.corrective_heading",
  new: "document.invoice",
} as const;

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

/** How the document a refund window or Close's page asks about goes to the customer. */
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
    /** Asks also where a printer is assigned, without the document's heading, and starts on Print
     * unless a new invoice was saved to go by email. */
    private readonly always = false,
  ) {}

  get #mode() {
    const offer = this.host.receiptOffer;
    const applied = this.applied();
    if (!offer || !applied) return "hidden";
    if (compareDecimal(decimal(applied), decimal(offer.extra)) !== 0) return "hidden";
    const needed = needsReceiptChoice(offer.mayPrint, offer.equipment);
    if (!offer.emailAvailable) return needed ? "none" : "hidden";
    if (!offer.mayPrint) return "email";
    return this.always || needed || offer.correctionDue.emailedTo ? "both" : "hidden";
  }

  #address({ email }: RefundDeliveryDraft) {
    return email ?? this.host.receiptOffer?.correctionDue.emailedTo ?? "";
  }

  #byEmail({ byEmail }: RefundDeliveryDraft) {
    const offer = this.host.receiptOffer;
    const due = offer?.correctionDue;
    const starts = !!due?.emailedTo && (!this.always || due.files === "new");
    return offer?.mayPrint === false || (byEmail ?? starts);
  }

  /** The address `draft` sends to; blank for Print, and while none is typed. */
  recipient(draft = this.draft): string {
    return this.#byEmail(draft) ? this.#address(draft).trim() : "";
  }

  /** The address staff typed in place of the one filled in; undefined for none, or for Print. */
  typed(draft = this.draft): string | undefined {
    const email = draft.byEmail === false ? undefined : draft.email?.trim();
    const filledIn = this.host.receiptOffer?.correctionDue.emailedTo ?? "";
    return email === filledIn ? undefined : email;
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

  render(wait?: DeliveryWait) {
    if (wait?.failure) return firstReadNotice(wait.failure, wait.retry, true, wait.loading);
    if (wait?.waiting) return firstReadNotice("waiting", undefined, true);
    const mode = this.#mode;
    if (mode === "hidden") return nothing;
    const document = documentDue(this.host.receiptOffer!.correctionDue);
    const full = document !== "receipt";
    if (mode === "none") return html`<p class="receipt-unavailable">${t(NO_WAY[document])}</p>`;
    const sendHeading = t(HEADING[document]);
    const byEmail = this.#byEmail(this.draft);
    return html`<div
      class="receipt-way"
      ?inert=${this.host.busy}
      ${ref(byEmail ? this.#reveal : undefined)}
    >
      ${full && !this.always ? html`<p class="receipt-heading">${sendHeading}</p>` : nothing}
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
        emailError: this.#invalid ? deliveryEmailError(this.recipient()) : "",
        onWay: ({ detail }) => {
          this.#reveals = true;
          this.#change({ byEmail: detail.value === "email" });
        },
        onEmail: ({ detail }) => this.#change({ email: detail.value }),
      })}
    </div>`;
  }
}
