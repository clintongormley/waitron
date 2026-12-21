import { type TemplateResult, css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import {
  compareDecimal,
  type Decimal,
  decimal,
  formatMoney,
  isZeroDecimal,
  subtractDecimal,
  sumDecimals,
} from "@waitron/shared";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { cancelledRefundAmount, refundableOf } from "../state/bill-payment.js";
import { billNumberLabel, overpaidOf } from "../state/bill-state.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { countedPaid } from "../widgets/bill-payments-list.js";
import { billTotalPair } from "../widgets/bill-total-pair.js";
import { liveRefundPayments, liveRefundRefusal, refundSuggested } from "./till-bill-refund.js";

/** The embedded tender uses the bill's stored total so it never reprices sent dishes. */
export class TabPayStore extends WorkingOrderStore {
  constructor(
    private readonly amount: Decimal,
    private readonly count: number,
  ) {
    super();
  }

  override get total(): Decimal {
    return this.amount;
  }

  override get lineCount(): number {
    return this.count;
  }
}

/** "Being paid on Bill 3" while the bill's chosen items wait for their card on a bill of their own. */
export function beingPaidNotice(balance: BillBalance | null): TemplateResult | typeof nothing {
  const on = balance?.beingPaidOn;
  if (on === undefined) return nothing;
  return html`<p class="bill-money-notice" role="status" data-being-paid-on>
    ${fill(t("table.being_paid_on"), { bill: billNumberLabel(on) })}
  </p>`;
}

/** "Booking payment waiting: €1,000.00" while a booking's payment waits at the bill's tables. */
export function bookingPaymentNotice(balance: BillBalance | null): TemplateResult | typeof nothing {
  const here = balance?.bookingPaymentsWaiting?.filter((payment) => payment.atThisTable) ?? [];
  if (here.length === 0) return nothing;
  return html`${here.map(
    (payment) =>
      html`<p class="bill-money-notice" role="status" data-booking-payment-waiting>
        ${fill(t("table.booking_payment_waiting"), {
          amount: formatMoney(payment.left, currentLocale()),
        })}
      </p>`,
  )}`;
}

interface BillOrderTotals {
  /** A sent Counter order shows its figures here but keeps refund actions inside Pay. */
  sentBalance?: BillBalance | null;
  balance: BillBalance | null;
  /** Null while the box prices the draft. Undefined uses the saved total. */
  draftTotal?: string | null;
  refundOutcome?: string;
  closeLabel?: string;
  tipsEnabled: boolean;
  busy: boolean;
  onGiveBack: (excess: string | null) => void;
  /** `tip` is what Keep as tip showed it would keep of `excess`. */
  onKeepAsTip: (excess: string, tip: string) => void;
}

function outstandingAt(balance: BillBalance, total: string): Decimal {
  return subtractDecimal(
    subtractDecimal(decimal(total), decimal(balance.received)),
    decimal(balance.reserved),
  );
}

/** Use the edited balance for Pay when there is money received or reserved. */
export function draftBillDue(
  balance: BillBalance | null | undefined,
  draftTotal: string | null | undefined,
): Decimal | undefined {
  if (
    balance == null ||
    draftTotal == null ||
    (isZeroDecimal(decimal(balance.received)) && isZeroDecimal(decimal(balance.reserved)))
  )
    return undefined;
  return outstandingAt(balance, draftTotal);
}

export function overpaidChoiceReason(
  balance: BillBalance,
  payments: readonly BillPaymentView[],
): string {
  return payments.length === 0 ? t(liveRefundRefusal(balance)) : "";
}

export function billOrderTotals(notice: BillOrderTotals): TemplateResult | typeof nothing {
  const balance = notice.balance ?? notice.sentBalance ?? null;
  const outcome =
    notice.refundOutcome === undefined
      ? nothing
      : html`<p role="status" data-refund-outcome>${notice.refundOutcome}</p>`;
  if (balance === null) return outcome;
  const pending = !isZeroDecimal(decimal(balance.reserved));
  const full = cancelledRefundAmount(balance);
  const paid = !isZeroDecimal(decimal(full ?? balance.received));
  const hasRefund = notice.balance?.payments.some(({ refunds }) =>
    refunds.some(({ state }) => state === "completed"),
  );
  const history = hasRefund
    ? html`<div class="bill-money-actions">
        <wt-button
          variant="secondary"
          size="md"
          data-view-payments
          ?disabled=${notice.busy}
          @click=${() => notice.onGiveBack(null)}
          >${t("bill_pay.view_payments")}</wt-button
        >
      </div>`
    : nothing;
  if (!paid && !pending) return hasRefund ? html`${outcome}${history}` : outcome;
  const { draftTotal } = notice;
  const total = draftTotal === undefined ? balance.total : draftTotal;
  const outstanding =
    draftTotal == null ? decimal(balance.outstanding) : outstandingAt(balance, draftTotal);
  const difference = draftTotal === null ? 0 : compareDecimal(outstanding, decimal("0"));
  const excess = pending
    ? null
    : draftTotal === undefined
      ? overpaidOf(balance)
      : difference < 0
        ? subtractDecimal(decimal("0"), outstanding)
        : null;
  const shownExcess = pending ? null : (full ?? excess);
  const refundPending = balance.payments.some(({ refunds }) =>
    refunds.some(({ state }) => state === "pending"),
  );
  const payments = liveRefundPayments(balance, refundPending);
  const first = payments[0];
  const reason = refundPending
    ? codeMessage("bill.refund_in_progress")
    : overpaidChoiceReason(balance, payments);
  const tip =
    excess !== null && notice.tipsEnabled && !refundPending
      ? keptAsTip(balance, excess)
      : undefined;
  const closes =
    notice.closeLabel !== undefined &&
    !notice.busy &&
    excess !== null &&
    tip !== undefined &&
    compareDecimal(tip, decimal(excess)) === 0 &&
    first !== undefined &&
    refundSuggested(balance, first) === excess;
  return html`<div class="bill-order-totals" ?data-overpaid=${shownExcess !== null}>
    <dl data-bill-totals>
      ${total === null ? nothing : html`<div>${billTotalPair(t("bill_pay.total"), total)}</div>`}
      ${paid ? html`<div data-bill-received>${billTotalPair(t("paid.title"), full ?? balance.received)}</div>` : nothing}
      ${pending ? html`<div>${billTotalPair(t(countedPaid(balance) ? "bill_pay.counted_pending" : "bill_pay.reserved"), balance.reserved)}</div>` : nothing}
      ${
        shownExcess !== null
          ? html`<div data-last>${billTotalPair(t("bill_pay.overpaid"), shownExcess)}</div>`
          : difference > 0
            ? html`<div data-last>${billTotalPair(t("bill_pay.outstanding"), outstanding)}</div>`
            : nothing
      }
    </dl>
    ${outcome}
    ${
      notice.balance && excess !== null && draftTotal === undefined
        ? html`${
            first === undefined
              ? nothing
              : overpaidActions(excess, {
                  displayAmount: full,
                  busy: notice.busy || refundPending,
                  onGiveBack: notice.onGiveBack,
                  onKeepAsTip: notice.onKeepAsTip,
                  tip,
                })
          }
          ${reason ? html`<p role="status">${reason}</p>` : nothing}
          ${closes ? html`<p data-closes-bill>${fill(t("bill_refund.closes"), { bill: notice.closeLabel!, total: formatMoney(balance.total, currentLocale()) })}</p>` : nothing}`
        : nothing
    }
    ${history}
  </div>`;
}

export function retryBillBalance(retry: () => void): TemplateResult {
  return html`<div class="bill-order-totals">
    ${firstReadNotice({ failed: "bill_pay.balance_unavailable" }, retry, true)}
  </div>`;
}

/** Up to `excess`, what the received card payments that paid no advance have left of their applied
 * money after their completed refunds. */
export function keptAsTip(balance: BillBalance, excess: string): Decimal | undefined {
  if (isZeroDecimal(decimal(balance.total))) return undefined;
  const held = sumDecimals([
    decimal("0"),
    ...balance.payments
      .filter(
        (payment) =>
          payment.method === "card" && payment.state === "received" && payment.hasTicket !== true,
      )
      .map((payment) => decimal(refundableOf(payment).applied)),
  ]);
  if (isZeroDecimal(held)) return undefined;
  return compareDecimal(held, decimal(excess)) < 0 ? held : decimal(excess);
}

export function overpaidActions(
  excess: string,
  actions: {
    busy: boolean;
    displayAmount?: string;
    onGiveBack?: (excess: string) => void;
    onKeepAsTip?: (excess: string, tip: string) => void;
    tip?: string;
  },
): TemplateResult {
  const amount = formatMoney(decimal(actions.displayAmount ?? excess), currentLocale());
  const { onKeepAsTip, tip } = actions;
  return html`<div class="bill-money-actions">
    ${
      actions.onGiveBack === undefined
        ? nothing
        : html`<wt-button
            variant="secondary"
            size="md"
            data-give-back
            ?disabled=${actions.busy}
            @click=${() => actions.onGiveBack?.(excess)}
            >${fill(t("table.give_back"), { amount })}</wt-button
          >`
    }
    ${
      onKeepAsTip !== undefined && tip !== undefined
        ? html`<wt-button
            variant="secondary"
            size="md"
            data-keep-as-tip
            ?disabled=${actions.busy}
            @click=${() => onKeepAsTip(excess, tip)}
            >${fill(t("table.keep_as_tip"), { amount: formatMoney(decimal(tip), currentLocale()) })}</wt-button
          >`
        : nothing
    }
  </div>`;
}

export const billMoneyNoticeStyles = css`
  .bill-money-notice {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: var(--wt-space-2) 0 0;
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }

  .bill-money-notice p {
    margin: 0;
  }

  .bill-money-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--wt-space-2);
  }

  .bill-order-totals {
    border-block-start: 1px solid var(--wt-color-border);
    margin-block-start: var(--wt-space-2);
    padding-block: var(--wt-space-2);
  }

  .bill-order-totals dl {
    margin: 0;
  }

  .bill-order-totals dl > div {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--wt-space-2);
    padding-block: var(--wt-space-1);
    font-weight: var(--wt-font-weight-bold);
  }

  .bill-order-totals dt {
    color: var(--wt-color-text-muted);
  }

  .bill-order-totals dd {
    margin: 0;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .bill-order-totals [data-last] {
    font-size: var(--wt-font-size-xl);
    border-block-start: 1px solid var(--wt-color-border);
  }

  .bill-order-totals [data-last] dt {
    color: var(--wt-color-text);
  }

  .bill-order-totals p {
    color: var(--wt-color-text-muted);
    margin: 0 0 var(--wt-space-2);
  }

  .bill-order-totals .bill-money-actions {
    --wt-button-padding-inline: var(--wt-space-2);
    display: grid;
    grid-template-columns: repeat(
      auto-fit,
      minmax(min(100%, var(--wt-till-settlement-action-min-width)), 1fr)
    );
    grid-auto-rows: 1fr;
    margin-block-start: var(--wt-space-2);
  }

  .bill-order-totals .bill-money-actions wt-button::part(button) {
    display: flex;
    block-size: 100%;
  }
`;
