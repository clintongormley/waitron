import { html, type LitElement } from "lit";
import { compareDecimal, decimal, isZeroDecimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { TillApi } from "../api/client.js";
import type { BillBalance, BillPaymentView, BillRefundResult } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import { moneyPlus, refundableOf, refundOffered } from "../state/bill-payment.js";
import {
  billNumberLabel,
  overpaidOf,
  refundNeedsApproval,
  type RefundRight,
} from "../state/bill-state.js";
import type { CounterError } from "../state/counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import type { BillPaying, PayingOrder } from "../state/table-pay-quote.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import "../widgets/bill-refund-dialog.js";

export interface BillRefundRefusal {
  excess: string;
  billId?: string;
  bill?: string;
  split?: true;
}

interface BillRefundRefusalHost {
  readonly activeTabId: string | undefined;
  readonly partyBills: readonly PartyBill[];
  set errorKey(value: CounterError | undefined);
  requestLeave(proceed: () => void | Promise<void>): void;
  switchBill(billId: string): Promise<void>;
  refund(excess: string): Promise<true | void>;
}

export function refundFromRefusal(
  host: BillRefundRefusalHost,
  { excess, billId, bill, split }: BillRefundRefusal,
): void {
  if (billId === undefined || billId === host.activeTabId) {
    void host.refund(excess);
    return;
  }
  if (!host.partyBills.some((listed) => listed.workingOrderId === billId)) {
    const label = bill ?? billNumberLabel({ billNumber: null });
    host.errorKey = split === true ? { splitGone: label } : { refundGone: label };
    return;
  }
  host.requestLeave(async () => {
    await host.switchBill(billId);
    if (host.activeTabId === billId) await host.refund(excess);
  });
}

function refundsApplied(payment: BillPaymentView, status: BillBalance["status"]): boolean {
  return (
    refundOffered(payment, status) &&
    compareDecimal(decimal(refundableOf(payment).applied), decimal("0")) > 0
  );
}

export function liveRefundPayments(balance: BillBalance, waiting = false): BillPaymentView[] {
  if (!waiting && !isZeroDecimal(decimal(balance.reserved))) return [];
  return balance.payments
    .filter(
      (payment) =>
        payment.hasTicket !== true &&
        (waiting
          ? payment.state === "received" &&
            compareDecimal(decimal(refundableOf(payment).applied), decimal("0")) > 0
          : refundsApplied(payment, balance.status)),
    )
    .sort(
      (a, b) =>
        Number(a.method === "card") - Number(b.method === "card") ||
        (b.receivedAt ?? b.createdAt).localeCompare(a.receivedAt ?? a.createdAt),
    );
}

export function liveRefundRefusal(balance: BillBalance) {
  const payments = balance.payments.filter((payment) => refundsApplied(payment, balance.status));
  return payments.length > 0 && payments.every(({ hasTicket }) => hasTicket === true)
    ? "bill_refund.excess_on_advance"
    : "bill_refund.no_eligible_payment";
}

/** The window gives back only an issued bill's excess; a cancelled one waiting for its money gives
 * each payment back whole, its tip included. */
export function issuedRefund(balance: BillBalance | null): boolean {
  return (
    balance !== null &&
    balance.cancelled !== true &&
    (balance.saleId !== undefined || balance.dayClosed === true)
  );
}

export function refundSuggested(balance: BillBalance, payment: BillPaymentView): string | null {
  const excess = overpaidOf(balance);
  if (excess === null) return null;
  const { applied } = refundableOf(payment);
  return compareDecimal(decimal(excess), decimal(applied)) < 0 ? excess : applied;
}

export async function readRefundBalance(
  api: TillApi,
  billId: string,
): Promise<BillBalance | undefined> {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  const balance = await api
    .getBillBalance(billId, { signal: limit.signal })
    .catch(() => undefined)
    .finally(limit.done);
  return balance?.workingOrderId === billId ? balance : undefined;
}

/** The holders of `permission`, the right the refund needs; unnamed, of `sale.refund`. */
export async function readRefundAuthorizers(
  api: TillApi,
  permission: RefundRight | undefined,
): Promise<StaffMember[] | undefined> {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await (permission === undefined
      ? api.listRefundAuthorizers({ signal: limit.signal })
      : api.listApprovers(permission, { signal: limit.signal }));
  } catch {
    return undefined;
  } finally {
    limit.done();
  }
}

export function billRefunding(
  id: number,
  order: PayingOrder & { id?: number },
  payment: BillPaymentView,
  suggested: string | null,
  live?: BillRefunding["live"],
): BillRefunding {
  return {
    surface: order.surface,
    billId: order.billId,
    visit: order.visit,
    id,
    payId: order.id,
    live,
    payment,
    suggested,
    terminal: false,
    asked: null,
    refusal: null,
    busy: false,
    reasons: null,
    reasonsLoading: false,
  };
}

export function refundBalance(open: BillRefunding, paying: BillPaying | null): BillBalance | null {
  return open.live?.balance ?? (paying?.id === open.payId ? paying?.balance : null) ?? null;
}

export async function focusAfterRefundApproval(host: LitElement): Promise<void> {
  await host.updateComplete;
  const refund = host.renderRoot.querySelector("till-bill-refund-dialog");
  await refund?.updateComplete;
  refund?.shadowRoot
    ?.querySelector<HTMLElement>("[data-refund-continue], [data-refund-terminal-done]")
    ?.focus();
}

export async function focusAfterRefundView(
  host: LitElement,
  action: "refund" | "refund-ack",
  id: string,
  direct?: "table" | "counter",
): Promise<void> {
  await host.updateComplete;
  if (direct !== undefined) {
    const order = host.renderRoot.querySelector(
      direct === "table" ? "till-table-order-screen" : "till-counter-screen",
    );
    await order?.updateComplete;
    const root = order?.shadowRoot;
    const target =
      root?.querySelector<HTMLElement>("[data-give-back]") ??
      root?.querySelector<HTMLElement>("[data-view-payments]");
    target?.focus();
    return;
  }
  const dialog = host.renderRoot.querySelector("till-bill-pay-dialog");
  await dialog?.updateComplete;
  const root = dialog?.shadowRoot;
  const top = root?.querySelector("wt-top-bar");
  await top?.updateComplete;
  const fallback =
    action === "refund"
      ? "wt-form-actions wt-button"
      : 'wt-price-input[name="tendered"], wt-input[name="externalRef"]';
  const target =
    root?.querySelector<HTMLElement>(`[data-payment-${action}="${CSS.escape(id)}"]`) ??
    root?.querySelector<HTMLElement>(fallback) ??
    top?.shadowRoot?.querySelector("wt-button");
  target?.focus();
}

export function refundReceiptOf(open: BillPaying, payment: BillPaymentView): string | undefined {
  if (
    payment.saleId !== undefined &&
    ((payment.hasTicket === true && open.printed !== true) ||
      (payment.takenOffBy !== undefined && open.printed === true))
  )
    return payment.fullInvoiceSaleId ?? payment.saleId;
}

export function directBillRefund(
  id: number,
  pay: BillPaying,
  order: PayingOrder,
  current: () => boolean,
): BillRefunding | { error: CounterError } {
  const { balance, refusal } = pay;
  if (refusal?.code === "network") return { error: "bill_pay.unconfirmed" };
  if (refusal?.code === "unread" || balance === null)
    return { error: "bill_pay.balance_unavailable" };
  if (pay.busy || pay.taken?.pending !== undefined || !isZeroDecimal(decimal(balance.reserved)))
    return { error: { code: "order.payment_in_flight" } };
  if (refusal !== null) return { error: "sale.error" };
  if (balance.payments.some(({ refunds }) => refunds.some(({ state }) => state === "pending")))
    return { error: { code: "bill.refund_in_progress" } };
  if (overpaidOf(balance) === null) return { error: { code: "bill.not_overpaid" } };
  const payment = liveRefundPayments(balance)[0];
  if (payment === undefined) return { error: liveRefundRefusal(balance) };
  return billRefunding(id, order, payment, refundSuggested(balance, payment), { balance, current });
}

export function chooseRefundPayment(
  now: BillRefunding | null,
  payment: BillPaymentView,
): BillRefunding | null {
  if (!now?.live || now.busy || now.terminal) return null;
  return {
    ...now,
    payment,
    suggested: refundSuggested(now.live.balance, payment),
    asked: null,
    refusal: null,
  };
}

export function renderBillRefunding(view: {
  open: BillRefunding;
  balance: BillBalance | null;
  billLabel: string | undefined;
  panelInset: number;
  takesCash: boolean;
  permissions: readonly string[];
  approvers?: StaffMember[];
  approverError: ApproverRefusal | null;
  choose: (payment: BillPaymentView) => void;
  retryReasons: () => void;
  ask: (event: Event) => void;
  close: () => void;
  approve: (event: Event) => void;
  cancelApproval: () => void;
}) {
  const { open, balance, billLabel } = view;
  const excess = overpaidOf(balance);
  const excessOnly = issuedRefund(balance);
  const overpaid = open.live
    ? { payments: liveRefundPayments(open.live.balance), excess: excess ?? "0.00" }
    : excessOnly && excess !== null
      ? { payments: [open.payment], excess }
      : undefined;
  const bill = billLabel
    ? fill(
        t(open.surface === "table" ? "bill_refund.table_bill" : "bill_refund.named_counter_order"),
        {
          bill: billLabel,
        },
      )
    : t("bill_refund.counter_order");
  return html`<till-bill-refund-dialog
      .panelInset=${view.panelInset}
      .payment=${open.payment}
      .suggested=${open.suggested ?? (overpaid && balance ? refundSuggested(balance, open.payment) : null)}
      .needsApproval=${{
        card: refundNeedsApproval(open.payment, false, view.permissions),
        cash: refundNeedsApproval(open.payment, true, view.permissions),
      }}
      .overpaid=${overpaid && { ...overpaid, bill, excessOnly }}
      .takesCash=${view.takesCash}
      .terminal=${open.terminal}
      .refusal=${open.refusal}
      .busy=${open.busy}
      .reasons=${open.reasons}
      .reasonsLoading=${open.reasonsLoading}
      .reasonsFailure=${open.reasonsFailure}
      @bill-refund-payment=${(event: CustomEvent<BillPaymentView>) => view.choose(event.detail)}
      @bill-refund-reasons=${(event: Event) => {
        event.stopPropagation();
        view.retryReasons();
      }}
      @bill-refund-continue=${view.ask}
      @bill-refund-close=${view.close}
    ></till-bill-refund-dialog>
    ${
      view.approvers === undefined
        ? null
        : html`<till-supervisor-override-dialog
            data-refund-approval
            .reason=${open.asked?.cashInstead ? t("refund_payout.pin") : undefined}
            .authorizers=${view.approvers}
            .error=${view.approverError}
            @override-confirm=${view.approve}
            @override-cancel=${(event: Event) => {
              event.stopPropagation();
              view.cancelApproval();
            }}
          ></till-supervisor-override-dialog>`
    }`;
}

export function refundNoticeOf(
  open: BillRefunding,
  refund: BillRefundResult["refund"],
): RefundNotice {
  return {
    state: refund.state,
    ...(refund.refusalReason === "provider_balance_unavailable"
      ? { refusalReason: refund.refusalReason }
      : {}),
    amount: moneyPlus(refund.appliedAmount, refund.tipAmount),
    method: refund.method ?? (open.payment.method === "cash" ? "cash" : "card"),
    terminal: open.asked!.manualConfirmed === true,
  };
}

export interface BillRefundOutcome {
  id: string;
  notice: RefundNotice;
  current: () => boolean;
}

export function shownRefundOutcome(
  outcome: BillRefundOutcome | undefined,
  balance: BillBalance | null | undefined,
): string | undefined {
  if (!outcome?.current()) return undefined;
  const { notice } = outcome;
  if (notice.state !== "pending") return refundedText(notice);
  const saved = balance?.payments
    .flatMap(({ refunds }) => refunds)
    .find(({ id }) => id === outcome.id);
  return refundedText(
    saved ? { ...notice, state: saved.state, refusalReason: saved.refusalReason } : notice,
  );
}
