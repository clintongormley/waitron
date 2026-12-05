import { html } from "lit";
import { compareDecimal, decimal, isZeroDecimal } from "@waitron/shared";
import type { StaffMember } from "../api/device-session-api.js";
import type { TillApi } from "../api/client.js";
import type { BillBalance, BillPaymentView, BillRefundResult } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { moneyPlus, refundableOf, refundOffered } from "../state/bill-payment.js";
import { overpaidOf } from "../state/bill-state.js";
import type { CounterError } from "../state/counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import type { BillPaying, PayingOrder } from "../state/table-pay-quote.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import "../widgets/bill-refund-dialog.js";

export function liveRefundPayments(balance: BillBalance, onReceipt = false): BillPaymentView[] {
  if (balance.dayClosed || !isZeroDecimal(decimal(balance.reserved))) return [];
  return balance.payments
    .filter(
      (payment) =>
        (onReceipt
          ? payment.hasTicket === true && payment.saleId !== undefined
          : payment.hasTicket !== true) &&
        refundOffered(payment, balance.status) &&
        compareDecimal(decimal(refundableOf(payment).applied), decimal("0")) > 0,
    )
    .sort(
      (a, b) =>
        Number(a.method === "card") - Number(b.method === "card") ||
        (b.receivedAt ?? b.createdAt).localeCompare(a.receivedAt ?? a.createdAt),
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

interface ReceiptRefundTarget {
  saleId: string;
  workingOrderId: null;
  refundId: null;
  returnTo: "origin";
}

export function directBillRefund(
  id: number,
  pay: BillPaying,
  order: PayingOrder,
  current: () => boolean,
): BillRefunding | { error: CounterError } | { receipt: ReceiptRefundTarget } | undefined {
  if (pay.refusal?.code === "unread") return { error: "bill_pay.balance_unavailable" };
  if (
    pay.balance === null ||
    pay.printed ||
    pay.refusal !== null ||
    pay.busy ||
    pay.taken?.pending !== undefined
  )
    return undefined;
  const excess = overpaidOf(pay.balance);
  if (excess === null) return { error: { code: "bill.not_overpaid" } };
  const payment = liveRefundPayments(pay.balance)[0];
  if (payment === undefined) {
    const receipt = liveRefundPayments(pay.balance, true)[0];
    const saleId = receipt?.fullInvoiceSaleId ?? receipt?.saleId;
    if (saleId !== undefined)
      return { receipt: { saleId, workingOrderId: null, refundId: null, returnTo: "origin" } };
    return undefined;
  }
  return billRefunding(id, order, payment, refundSuggested(pay.balance, payment), {
    balance: pay.balance,
    current,
  });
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
  bill: string;
  panelInset: number;
  takesCash: boolean;
  approvers?: StaffMember[];
  approverError: ApproverRefusal | null;
  choose: (payment: BillPaymentView) => void;
  retryReasons: () => void;
  ask: (event: Event) => void;
  close: () => void;
  approve: (event: Event) => void;
  cancelApproval: () => void;
}) {
  const { open, balance } = view;
  const excess = overpaidOf(balance);
  return html`<till-bill-refund-dialog
      .panelInset=${view.panelInset}
      .payment=${open.payment}
      .suggested=${open.suggested}
      .pinFreeUpTo=${balance?.dayClosed ? null : excess}
      .overpaid=${open.live && { excess: excess ?? "0.00", bill: view.bill, payments: liveRefundPayments(open.live.balance) }}
      .takesCash=${view.takesCash}
      .terminal=${open.terminal}
      .refusal=${open.refusal}
      .busy=${open.busy}
      .reasons=${open.reasons}
      .reasonsLoading=${open.reasonsLoading}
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
    method: refund.method ?? open.payment.method,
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
