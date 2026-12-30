import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import { currentLocale, elsewhereText, fill, t } from "../i18n/t.js";
import { reservedOf } from "../state/bill-state.js";
import { settledTaken, takenPayment, type PaidItems } from "../state/items-paid.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { ShareRun } from "../state/share-run.js";
import { nextShareLabel } from "./next-share-label.js";
import type { StringKey } from "../i18n/strings.js";
import { paymentSlipButton, type PaymentSlipAction, type SheetView } from "./pay-equipment.js";
import { ignoreEarlyPress } from "./reason-steps.js";

export interface RepaidPart {
  payment: BillPaymentView;
  amount: string;
}

/** What the receipt says of a refund of its bill's extra. */
export interface ReceiptRefundStatus {
  error?: string;
  said?: string;
  repaid?: RepaidPart[];
}

/** What a refund just did: the amount given back, how, and whether it was keyed on a separate card
 * terminal; a card refund may still be waiting for its provider, or have failed. */
export interface RefundNotice {
  /** Whose money a completed refund gave back, the first repaid first. */
  repaid?: RepaidPart[];
  id?: string;
  refusalReason?: "provider_balance_unavailable";
  state: "completed" | "pending" | "failed";
  amount: string;
  returned?: string;
  method: "cash" | "card" | "outside_waitron";
  terminal: boolean;
  /** Where the box emailed the corrected receipt, when staff did not see that address. */
  emailedTo?: string;
}

/** The payment just taken: the change it handed back, null for a card; for a card still at the
 * reader, the amount it holds on the bill; on a handheld, for a card charged on a reader, the
 * reader it was sent to and what it charged. `settled` marks a card the payment form's balance
 * already includes. */
export interface PayTaken {
  change: string | null;
  /** The payment taken, when the answer names it. */
  paymentId?: string;
  slipPaymentId?: string;
  /** The bill holding `slipPaymentId` when it is not the dialog's: Pay for items' new bill. */
  slipBillId?: string;
  items?: PaidItems;
  pending?: string;
  onReceipt?: (payment?: BillPaymentView, paidOn?: string, late?: boolean) => void;
  check?: () => Promise<void>;
  separatePayment?: BillPaymentView;
  settled?: true;
  reader?: string;
  charged?: string;
}

const money = (amount: string) => formatMoney(decimal(amount), currentLocale());

/** "€30.00 by card on Garden Terrace Reader 2". The reader's name is one inline box: it moves to the
 * next line whole where it fits, and one too wide for a line wraps between its words inside the
 * box, never between its last two. The box styles itself, as it is drawn in several hosts. */
export function takenOnReaderText(amount: string, reader: string): TemplateResult {
  const [before, after] = fill(t("bill_pay.taken_on_reader"), { amount }).split("{reader}");
  return html`${before}<span style="display: inline-block; max-inline-size: 100%"
      >${reader.replace(/ (?=\S+$)/, "\u00a0")}</span
    >${after}`;
}

export function nextPaymentActions(next: {
  body: TemplateResult | typeof nothing;
  /** The equal shares this payment leaves guests still to pay in, null for none. */
  shares: ShareRun | null;
  error: string;
  recovery: TemplateResult | typeof nothing;
  busy: boolean;
  close: () => void;
  proceed: () => void;
}): SheetView {
  return {
    body: next.body,
    actions: html`<wt-form-actions slot="footer" .error=${next.error}
      >${next.recovery}
      <wt-button
        slot="cancel"
        variant="secondary"
        data-pay-close
        .disabled=${next.busy}
        @click=${next.close}
      >
        ${t("bill_pay.close")}
      </wt-button>
      <wt-button variant="primary" data-pay-next .disabled=${next.busy} @click=${next.proceed}>
        ${next.shares ? nextShareLabel(next.shares.paidCount + 1, next.shares.of!) : t("bill_pay.next")}
      </wt-button>
    </wt-form-actions>`,
  };
}

export function payHeldNotices(
  pay: Pick<TillBillPayDialog, "handheld" | "taken" | "balance">,
  editing: boolean,
): TemplateResult | typeof nothing {
  const reserved = reservedOf(pay.balance);
  const taken = pay.taken;
  const payment = takenPayment(pay.balance, taken);
  let notice: TemplateResult | typeof nothing = nothing;
  if (editing && taken?.settled) notice = paymentTaken(taken, false, undefined, false);
  else if (taken?.pending !== undefined && !lateCardRefusal(pay))
    notice =
      !pay.handheld && payment?.kind === "share" && payment.state === "received"
        ? paymentTaken(settledTaken(payment, taken), false, undefined, false)
        : uncertainPayment(
            taken.pending,
            true,
            !pay.handheld && taken.slipBillId !== undefined,
            taken.check,
          );
  if (notice === nothing && reserved === null) return nothing;
  return html`${notice}
  ${
    reserved === null
      ? nothing
      : html`<p class="muted" data-pay-reserved>${t("bill_pay.reserved")} · ${money(reserved)}</p>`
  }`;
}

export function lateCardRefusal(
  pay: Pick<TillBillPayDialog, "handheld" | "taken" | "balance">,
): string {
  if (pay.handheld || pay.taken?.pending === undefined) return "";
  const state = takenPayment(pay.balance, pay.taken)?.state;
  if (state !== "declined" && state !== "failed") return "";
  return fill(t("bill_pay.late_not_charged"), { amount: money(pay.taken.pending) });
}

/** On a handheld, a payment taken shows as a block, naming the reader a card was charged on. */
export function paymentTaken(
  taken: PayTaken | null,
  handheld: boolean,
  paymentSlip: PaymentSlipAction | undefined,
  itemsWaiting: boolean,
): TemplateResult | typeof nothing {
  if (taken === null) return nothing;
  if (handheld && taken.pending !== undefined)
    return uncertainPayment(taken.pending, true, false, taken.check);
  const line = html`<p class="taken" role="status" data-pay-taken>
    ${takenText(taken, itemsWaiting)}
  </p>`;
  const slip = paymentSlipButton(paymentSlip);
  if (!handheld) return html`${line} ${pendingCheck(taken.check)} ${slip}`;
  return html`<div class="taken-block">
    ${line}
    ${
      taken.reader === undefined || taken.charged === undefined
        ? nothing
        : html`<p data-pay-taken-reader>
            ${takenOnReaderText(money(taken.charged!), taken.reader!)}
          </p>`
    }
    ${slip}
  </div>`;
}

export function runPendingCheck(check: () => Promise<void>) {
  return async (event: Event) => {
    const button = event.currentTarget as HTMLElementTagNameMap["wt-button"];
    if (button.loading) return;
    button.loading = true;
    try {
      await check();
    } finally {
      button.loading = false;
    }
  };
}

export function pendingCheck(
  check: PayTaken["check"],
  busy = false,
  buttonClass?: string,
  action: "check" | "count-paid" | "refund-check" = "check",
) {
  if (!check) return nothing;
  return html`<wt-button
    variant=${buttonClass ? "primary" : "secondary"}
    class=${buttonClass ?? nothing}
    ?data-check-pending=${action !== "count-paid"}
    ?data-count-paid=${action === "count-paid"}
    ${action !== "check" ? ignoreEarlyPress() : nothing}
    .disabled=${busy}
    @click=${runPendingCheck(check)}
    >${t(action === "count-paid" ? "bill_pay.count_paid" : "bill_pay.recheck")}</wt-button
  >`;
}

export function uncertainPayment(
  pending: string,
  announced = true,
  items = false,
  check?: PayTaken["check"],
): TemplateResult {
  return html`<div class="tone" role=${announced ? "status" : nothing} data-pay-uncertain>
    <p class="tone-title" data-pay-uncertain-title>${t("bill_pay.uncertain_title")}</p>
    <p class="tone-body" data-pay-taken>
      ${t(items ? "bill_pay.card_pending_items" : "bill_pay.uncertain").replace("{amount}", () => money(pending))}
    </p>
    ${pendingCheck(check)}
  </div>`;
}

function takenText(taken: PayTaken, itemsWaiting: boolean): string {
  if (taken.pending !== undefined && itemsWaiting)
    return fill(t("bill_pay.card_pending_items"), { amount: money(taken.pending) });
  if (taken.pending !== undefined)
    return t("bill_pay.card_pending").replace("{amount}", () => money(taken.pending!));
  return taken.change === null || compareDecimal(decimal(taken.change), decimal("0")) === 0
    ? t("bill_pay.taken")
    : t("bill_pay.taken_change").replace("{amount}", () => money(taken.change!));
}

export const paymentTakenStyles = css`
  .taken {
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }
`;

const refundLine = (said: string | undefined): TemplateResult | typeof nothing =>
  said === undefined ? nothing : html`<p class="taken" role="status" data-pay-refunded>${said}</p>`;

export const refundNotice = (refunded: RefundNotice | null) =>
  refundLine(refunded === null ? undefined : refundedText(refunded));

export const payRefundNotice = ({
  refunded,
  balance,
}: Pick<TillBillPayDialog, "refunded" | "balance">) =>
  refundLine(refunded === null ? undefined : refundLeftToSay(refunded, balance));

/** `refunded` as `balance` lists it, for one that was waiting when it was made. */
export function refundNow(
  refunded: RefundNotice,
  balance: BillBalance | null | undefined,
): RefundNotice {
  if (refunded.state !== "pending") return refunded;
  const saved = balance?.payments
    .flatMap(({ refunds }) => refunds)
    .find(({ id }) => id === refunded.id);
  const { state, refusalReason, returned } = saved ?? refunded;
  return { ...refunded, state, refusalReason, returned };
}

/** What the order and Pay say of a refund: nothing once it is done, unless the box emailed an
 * address staff did not see. */
export function refundLeftToSay(
  refunded: RefundNotice,
  balance: BillBalance | null | undefined,
): string | undefined {
  const now = refundNow(refunded, balance);
  if (now.state !== "completed") return refundedText(now);
  return now.emailedTo === undefined ? undefined : emailingText(now.emailedTo);
}

const emailingText = (address: string) => fill(t("bill_refund.correction_emailing"), { address });

export const refundOutcomeLine = (said: string | undefined) =>
  said === undefined ? nothing : html`<p role="status" data-refund-outcome>${said}</p>`;

export function refundedText(refunded: RefundNotice): string {
  if (refunded.returned) return elsewhereText(refunded.returned);
  const key: StringKey =
    refunded.state === "failed"
      ? "bill_refund.failed"
      : refunded.state === "pending"
        ? "bill_refund.pending"
        : refunded.method === "outside_waitron"
          ? "bill_refund.done_outside"
          : refunded.method === "cash"
            ? "bill_refund.done_cash"
            : refunded.terminal
              ? "bill_refund.done_terminal"
              : "bill_refund.done_card";
  const message = t(key).replace("{amount}", () => formatMoney(refunded.amount, currentLocale()));
  if (refunded.emailedTo !== undefined) return `${message} ${emailingText(refunded.emailedTo)}`;
  return refunded.state === "failed" && refunded.refusalReason === "provider_balance_unavailable"
    ? `${message} ${t("refund.provider_balance_unavailable")}`
    : message;
}
