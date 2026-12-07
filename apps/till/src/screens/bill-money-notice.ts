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
import { refundableOf } from "../state/bill-payment.js";
import { billNumberLabel, overpaidOf } from "../state/bill-state.js";
import { billTotalPair } from "../widgets/bill-total-pair.js";
import {
  issuedRefund,
  liveRefundPayments,
  liveRefundRefusal,
  refundSuggested,
} from "./till-bill-refund.js";

/** "Being paid on Bill 3" while the bill's chosen items wait for their card on a bill of their own. */
export function beingPaidNotice(balance: BillBalance | null): TemplateResult | typeof nothing {
  const on = balance?.beingPaidOn;
  if (on === undefined) return nothing;
  return html`<p class="bill-money-notice" role="status" data-being-paid-on>
    ${fill(t("table.being_paid_on"), { bill: billNumberLabel(on) })}
  </p>`;
}

interface BillOrderTotals {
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

export function cardMoneyCoversTip(
  balance: BillBalance,
  payments: readonly BillPaymentView[],
  excess: string,
): boolean {
  if (issuedRefund(balance) && !balance.dayClosed) return false;
  const cardMoney = sumDecimals(
    payments
      .filter(({ method }) => method === "card")
      .map((payment) => decimal(refundableOf(payment).applied)),
  );
  return compareDecimal(cardMoney, decimal(excess)) >= 0;
}

export function overpaidChoiceReason(
  balance: BillBalance,
  payments: readonly BillPaymentView[],
  tipsEnabled: boolean,
): string {
  if (payments.length === 0) return t(liveRefundRefusal(balance));
  if (!tipsEnabled) return "";
  if (isZeroDecimal(decimal(balance.total))) return t("table.finish_tip_no_sale");
  if (payments.every(({ method }) => method === "cash")) return t("table.finish_tip_cash");
  return "";
}

export function billOrderTotals(notice: BillOrderTotals): TemplateResult | typeof nothing {
  const { balance } = notice;
  const outcome =
    notice.refundOutcome === undefined
      ? nothing
      : html`<p role="status" data-refund-outcome>${notice.refundOutcome}</p>`;
  if (balance === null) return outcome;
  const pending = !isZeroDecimal(decimal(balance.reserved));
  const paid = !isZeroDecimal(decimal(balance.received));
  const hasRefund = balance.payments.some(({ refunds }) =>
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
  const refundPending = balance.payments.some(({ refunds }) =>
    refunds.some(({ state }) => state === "pending"),
  );
  const payments = liveRefundPayments(balance, refundPending);
  const first = payments[0];
  const reason = refundPending
    ? codeMessage("bill.refund_in_progress")
    : overpaidChoiceReason(balance, payments, notice.tipsEnabled);
  const tip = excess === null ? null : keptAsTip(notice, balance, excess);
  const closes =
    notice.closeLabel !== undefined &&
    !notice.busy &&
    excess !== null &&
    tip !== null &&
    compareDecimal(tip, decimal(excess)) === 0 &&
    first !== undefined &&
    refundSuggested(balance, first) === excess;
  return html`<div class="bill-order-totals" ?data-overpaid=${excess !== null}>
    <dl data-bill-totals>
      ${total === null ? nothing : html`<div>${billTotalPair(t("bill_pay.total"), total)}</div>`}
      ${paid ? html`<div data-bill-received>${billTotalPair(t("paid.title"), balance.received)}</div>` : nothing}
      ${pending ? html`<div>${billTotalPair(t("bill_pay.reserved"), balance.reserved)}</div>` : nothing}
      ${
        excess !== null
          ? html`<div data-last>${billTotalPair(t("bill_pay.overpaid"), excess)}</div>`
          : difference > 0
            ? html`<div data-last>${billTotalPair(t("bill_pay.outstanding"), outstanding)}</div>`
            : nothing
      }
    </dl>
    ${outcome}
    ${
      excess !== null && draftTotal === undefined
        ? html`${
            first === undefined
              ? nothing
              : overpaidActions(excess, {
                  busy: notice.busy || refundPending,
                  onGiveBack: notice.onGiveBack,
                  onKeepAsTip: notice.onKeepAsTip,
                  tip: tip ?? undefined,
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
    <p role="status">${t("bill_pay.balance_unavailable")}</p>
    <wt-button variant="secondary" data-bill-balance-retry @click=${retry}
      >${t("bill_pay.retry")}</wt-button
    >
  </div>`;
}

/** What Keep as tip would keep of `excess`, or null when it is not offered: while a refund waits
 * for its answer the box refuses it. */
function keptAsTip(notice: BillOrderTotals, balance: BillBalance, excess: string): Decimal | null {
  if (
    !notice.tipsEnabled ||
    isZeroDecimal(decimal(balance.total)) ||
    balance.payments.some(({ refunds }) => refunds.some(({ state }) => state === "pending"))
  )
    return null;
  const tip = tipCardsHold(balance, excess);
  return isZeroDecimal(tip) ? null : tip;
}

/** Up to `excess`, what the received card payments that paid no advance have left of their applied
 * money after their completed refunds. */
function tipCardsHold(balance: BillBalance, excess: string): Decimal {
  const held = sumDecimals([
    decimal("0"),
    ...balance.payments
      .filter(
        (payment) =>
          payment.method === "card" && payment.state === "received" && payment.hasTicket !== true,
      )
      .map((payment) => decimal(refundableOf(payment).applied)),
  ]);
  return compareDecimal(held, decimal(excess)) < 0 ? held : decimal(excess);
}

export function overpaidActions(
  excess: string,
  actions: {
    busy: boolean;
    onGiveBack?: (excess: string) => void;
    onKeepAsTip?: (excess: string, tip: string) => void;
    tip?: string;
  },
): TemplateResult {
  const amount = formatMoney(decimal(excess), currentLocale());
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
      actions.onKeepAsTip !== undefined && actions.tip !== undefined
        ? html`<wt-button
            variant="secondary"
            size="md"
            data-keep-as-tip
            ?disabled=${actions.busy}
            @click=${() => actions.onKeepAsTip?.(excess, actions.tip!)}
            >${fill(t("table.keep_as_tip"), { amount: formatMoney(decimal(actions.tip), currentLocale()) })}</wt-button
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
    border-block-start: 1px solid var(--wt-color-border);
  }

  .bill-order-totals [data-last] dt {
    color: var(--wt-color-text);
  }

  .bill-order-totals [data-last] dd {
    font-size: var(--wt-font-size-xl);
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
  }

  .bill-order-totals [data-view-payments] {
    margin-block-start: var(--wt-space-2);
  }

  .bill-order-totals .bill-money-actions wt-button::part(button) {
    display: flex;
    block-size: 100%;
  }
`;
