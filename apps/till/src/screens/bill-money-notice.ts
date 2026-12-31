import { type TemplateResult, css, html, nothing } from "lit";
import { AsyncDirective, directive, type ChildPart } from "lit/async-directive.js";
import "@waitron/ui/src/components/wt-button.js";
import { keepableOverpaid, receivedOnBill, refundRows, remainingOverpaid } from "@waitron/ui";
import {
  compareDecimal,
  type Decimal,
  decimal,
  formatMoney,
  isZeroDecimal,
  subtractDecimal,
  sumDecimals,
} from "@waitron/shared";
import type { BillBalance, BillPaymentView, BillRefundView } from "../api/payments-api.js";
import "../widgets/refund-waiting.js";
import type { TillRefundWaiting } from "../widgets/refund-waiting.js";
import type { TillApi } from "../api/client.js";
import type { OverrideConfirmDetail } from "../widgets/supervisor-override-dialog.js";
import { withinLimit } from "../state/write-answer.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { readRefundAuthorizers } from "./refund-outcome.js";
import {
  refundAvailableAt,
  refundMayStillArrive,
} from "@waitron/ui/src/bill-money/refund-outcome.js";
import { recentTime, currentLocale, fill, t } from "../i18n/t.js";
import { cancelledRefundAmount, moneyPlus } from "../state/bill-payment.js";
import { billNumberLabel, overpaidOf, refundableOverpaid } from "../state/bill-state.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { ignoreEarlyPress } from "../widgets/reason-steps.js";
import {
  alreadyRefundedRow,
  countedPaid,
  tipRow,
  waitingForSumUp,
  waitingLabel,
} from "../widgets/bill-payments-list.js";
import { billTotalPair } from "../widgets/bill-total-pair.js";
import { refundOutcomeLine } from "../widgets/payment-taken.js";
import { liveRefundPayments, liveRefundRefusal } from "./till-bill-refund.js";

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

export function refundActions(
  balance: BillBalance,
  r: BillRefundView,
  checks: RefundChecks,
  inHistory = false,
) {
  const keepable = keepableOverpaid(balance);
  const id = balance.workingOrderId;
  async function submit(request: (signal: AbortSignal) => Promise<BillBalance>) {
    const answer = await withinLimit(request, TABLE_REQUEST_LIMIT_MS);
    if (!answer) throw new Error();
    await checks.refresh(answer);
  }
  return html`<till-refund-waiting
    .inHistory=${inHistory}
    .availableAt=${refundAvailableAt(r)}
    .mayKeep=${checks.permissions.includes("payment.take") && keepable !== null && compareDecimal(decimal(keepable), moneyPlus(r.appliedAmount, r.tipAmount)) === 0}
    .refund=${r}
    .timeZone=${balance.timeZone}
    .allowCount=${checks.capabilities.includes("integrated-card-payment")}
    .askApproval=${
      checks.permissions.includes("sale.refund")
        ? undefined
        : async () => {
            const authorizers = await readRefundAuthorizers(checks.api, undefined);
            if (!authorizers) throw new Error();
            return { authorizers, error: null };
          }
    }
    .check=${(refundId: string) => submit((signal) => checks.api.checkBillRefund(id, refundId, { signal }))}
    .count=${(refundId: string, proof?: OverrideConfirmDetail) => submit((signal) => checks.api.countBillRefund(id, refundId, proof, { signal }))}
  ></till-refund-waiting>`;
}

export interface RefundChecks {
  api: TillApi;
  capabilities: readonly string[];
  permissions: readonly string[];
  refresh: (answer: BillBalance) => unknown;
}

interface BillOrderTotals {
  refundChecks?: RefundChecks | undefined;
  /** A sent Counter order shows its figures here but keeps refund actions inside Pay. */
  sentBalance?: BillBalance | null;
  balance: BillBalance | null;
  /** Null while the box has not priced the draft. Undefined uses the saved total. */
  draftTotal?: string | null;
  refundOutcome?: string;
  takesPayment: boolean;
  useTip?: (bill: BillBalance, busy: boolean) => TemplateResult | typeof nothing;
  busy: boolean;
  onGiveBack: (excess: string | null) => void;
  onKeepAsTip: (excess: string) => void;
  keeping?: boolean;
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

function sumUpAnswer(result: BillRefundView) {
  return fill(t(result.state === "completed" ? "refund_waiting.made" : "refund_waiting.failed"), {
    amount: formatMoney(moneyPlus(result.appliedAmount, result.tipAmount), currentLocale()),
  });
}

function countedLine(r: BillRefundView, zone?: string) {
  return html`<div data-counted-refund>
    ${fill(t("refund_waiting.counted"), { amount: formatMoney(moneyPlus(r.appliedAmount, r.tipAmount), currentLocale()), name: r.countedBy!, time: recentTime(r.countedAt!, zone) })}<br />${t("refund_waiting.risk")}
  </div>`;
}

export function refundDecision(balance: BillBalance, id: string) {
  const r = balance.payments.flatMap((p) => p.refunds).find((row) => row.id === id);
  if (!r || r.state === "pending" || r.recordedBy || r.returned || r.superseded) return null;
  if (!r.countedBy) return { line: html`${sumUpAnswer(r)}`, counted: false };
  return r.countedAt && refundMayStillArrive(r)
    ? { line: countedLine(r, balance.timeZone), counted: true }
    : null;
}

// Only the screen that showed the wait announces its result. A balance refresh is not a new action.
class WaitingResult extends AsyncDirective {
  private result?: string;
  private root?: Node;

  private clear = () => {
    this.root?.removeEventListener("click", this.clear, true);
    this.result = undefined;
    this.setValue(nothing);
  };

  protected override disconnected() {
    this.root?.removeEventListener("click", this.clear, true);
    this.result = undefined;
  }

  override update(part: ChildPart, args: Parameters<WaitingResult["render"]>) {
    this.root = part.parentNode.getRootNode();
    const totals = part.parentNode as Element;
    const shown = [...totals.querySelectorAll<TillRefundWaiting>("till-refund-waiting")]
      .filter((widget) => widget.shadowRoot?.querySelector("[role=status]"))
      .map((widget) => widget.refund.id);
    return this.render(args[0], args[1], args[2], shown);
  }

  render(
    refunds: BillRefundView[],
    waiting: BillRefundView[],
    fallback: ReturnType<typeof refundOutcomeLine>,
    shown: string[] = [],
  ) {
    const settled = refunds.find(
      (r) =>
        shown.includes(r.id) &&
        r.state !== "pending" &&
        !r.countedBy &&
        !r.recordedBy &&
        !r.returned &&
        !r.superseded,
    );
    if (waiting.length) {
      this.result = undefined;
      return nothing;
    }
    if (settled) {
      this.result = settled.id;
      this.root?.addEventListener("click", this.clear, true);
    }
    const result = refunds.find((r) => r.id === this.result);
    return result ? refundOutcomeLine(sumUpAnswer(result)) : fallback;
  }
}
const waitingResult = directive(WaitingResult);

export function billOrderTotals(notice: BillOrderTotals): TemplateResult | typeof nothing {
  const balance = notice.balance ?? notice.sentBalance ?? null;
  const outcome = refundOutcomeLine(notice.refundOutcome);
  if (balance === null) return outcome;
  const pending = !isZeroDecimal(decimal(balance.reserved));
  const full = cancelledRefundAmount(balance);
  const held =
    balance.status === "settled" && balance.payments.some((payment) => payment.held !== undefined)
      ? overpaidOf(balance)
      : null;
  const received = receivedOnBill(balance);
  const paid = !isZeroDecimal(received) || balance.overpaidInAdvances !== undefined;
  const hasPayments = notice.balance && notice.balance.payments.length > 0;
  const tip =
    notice.takesPayment && notice.draftTotal === undefined
      ? notice.useTip?.(balance, notice.busy)
      : nothing;
  const history = hasPayments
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
  if (!paid && !pending && !balance.tipToUse)
    return hasPayments ? html`${outcome}${history}` : outcome;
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
  const back = pending ? null : refundableOverpaid(balance);
  const whole = balance.overpaidInAdvances && balance.overpaid;
  const shownExcess = pending ? null : remainingOverpaid(balance, full ?? whole ?? excess);
  const refunds = balance.payments.flatMap((payment) => payment.refunds);
  const refundPending = refunds.some((refund) => refund.state === "pending");
  const checks = notice.refundChecks;
  const waiting = checks ? refunds.filter(waitingForSumUp) : [];
  const counted = refunds.filter((r) => {
    const at = r.countedAt;
    if (r.superseded || !r.countedBy || !at || !refundMayStillArrive(r)) return false;
    if (shownExcess) return true;
    const settled = sumDecimals([
      ...refunds
        .filter(
          (other) =>
            other.paymentId === r.paymentId &&
            other.state === "completed" &&
            other.completedAt &&
            other.completedAt > at,
        )
        .map((other) => moneyPlus(other.appliedAmount, other.tipAmount)),
      ...(balance.keeps ?? []).filter((keep) => keep.at > at).map((keep) => decimal(keep.amount)),
    ]);
    return compareDecimal(settled, moneyPlus(r.appliedAmount, r.tipAmount)) < 0;
  });
  const payments = liveRefundPayments(balance);
  const first = payments[0];
  const reason = overpaidChoiceReason(balance, payments);
  const keep = notice.takesPayment && !refundPending && !pending ? keepableOverpaid(balance) : null;
  return html`<div class="bill-order-totals" ?data-overpaid=${shownExcess !== null}>
    <dl data-bill-totals>
      ${total === null ? nothing : html`<div>${billTotalPair(t("bill_pay.total"), total)}</div>`}
      ${alreadyRefundedRow(balance)} ${tipRow(balance)}
      ${paid ? html`<div data-bill-received>${billTotalPair(t("bill_pay.paid"), received)}</div>` : nothing}
      ${refundRows(balance, currentLocale(), waiting, waitingLabel())}
      ${pending ? html`<div>${billTotalPair(t(countedPaid(balance) ? "bill_pay.counted_pending" : "bill_pay.reserved"), balance.reserved)}</div>` : nothing}
      ${
        !waiting.length && shownExcess !== null
          ? html`<div data-last>${billTotalPair(t("bill_pay.overpaid"), shownExcess)}</div>`
          : difference > 0
            ? html`<div data-last>${billTotalPair(t("bill_pay.outstanding"), outstanding)}</div>`
            : nothing
      }
    </dl>
    ${waitingResult(refunds, waiting, outcome)}
    ${counted.map((r) => countedLine(r, balance.timeZone))}
    ${
      waiting.length && checks
        ? waiting.map((r) => refundActions(balance, r, checks))
        : notice.balance &&
            !refundPending &&
            !held &&
            (back !== null || keep !== null) &&
            draftTotal === undefined
          ? html`${
              !keep && !first
                ? nothing
                : overpaidActions(keep ?? back!, {
                    displayAmount: full ?? back,
                    busy: notice.busy,
                    keeping: notice.keeping === true,
                    onGiveBack: first && back ? () => notice.onGiveBack(back) : undefined,
                    onKeepAsTip: keep ? notice.onKeepAsTip : undefined,
                  })
            }
            ${reason && !keep ? html`<p role="status">${reason}</p>` : nothing}`
          : nothing
    }
    ${tip} ${history}
  </div>`;
}

export function retryBillBalance(retry: () => void): TemplateResult {
  return html`<div class="bill-order-totals">
    ${firstReadNotice({ failed: "bill_pay.balance_unavailable" }, retry, true)}
  </div>`;
}

export function overpaidActions(
  excess: string,
  actions: {
    busy: boolean;
    keeping?: boolean;
    displayAmount?: string | null;
    onGiveBack?: () => void;
    onKeepAsTip?: (excess: string) => void;
  },
): TemplateResult {
  const amount = formatMoney(decimal(actions.displayAmount ?? excess), currentLocale());
  const { onKeepAsTip } = actions;
  return html`<div class="bill-money-actions">
    ${
      actions.onGiveBack === undefined
        ? nothing
        : html`<wt-button
            variant="secondary"
            size="md"
            data-give-back
            ?disabled=${actions.busy}
            @click=${() => actions.onGiveBack?.()}
            >${fill(t("table.give_back"), { amount })}</wt-button
          >`
    }
    ${
      onKeepAsTip !== undefined
        ? html`<wt-button
            variant="secondary"
            size="md"
            data-keep-as-tip
            .loading=${actions.keeping ?? false}
            ?disabled=${actions.busy}
            @click=${() => onKeepAsTip(excess)}
            ${ignoreEarlyPress()}
            >${fill(t("table.keep_as_tip"), { amount: formatMoney(decimal(excess), currentLocale()) })}</wt-button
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

  .bill-order-totals [data-waiting-refund] dt {
    color: var(--wt-color-warning);
  }
  .bill-order-totals :is(till-refund-waiting, [data-counted-refund]) {
    margin-block-start: var(--wt-space-2);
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

  .bill-order-totals [data-refund-outcome] {
    color: var(--wt-color-text);
    margin-block-start: var(--wt-space-2);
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
