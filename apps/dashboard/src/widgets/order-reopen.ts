import {
  refusedPermission,
  signInInPlace,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { formatMoney, stringToCents } from "@waitron/shared";
import { rememberRefundDrawer } from "@waitron/ui";
import { billMoneyWords, fill } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { html, nothing } from "lit";
import type { DashboardApi } from "../api/client.js";
import type { OrderCashPayment, OrderMoney, OrderTipPayment } from "../api/orders-api.js";
import { codeOf } from "../i18n/codes.js";
import { currentLocale } from "../i18n/t.js";
import { ORDER_SETTLEMENT } from "../permission-continuation.js";
import {
  answered as moneyAnswered,
  refusalText,
  unanswered,
  type Retry,
  type Settlement,
} from "./order-money.js";

/** Reopen bill or Close bill, as pressed at the revision the person saw, or a payment on the
 * reopened bill, as first sent. */
export type BillChange = { id: string } & (
  { change: "reopen" | "close"; expectedRevision: number } | ReopenedPayment
);

export type ReopenedPayment =
  { change: "cash"; payment: OrderCashPayment } | { change: "tip"; payment: OrderTipPayment };

/** Anything the bill's window sends about the bill's money. */
export type BillRequest = Settlement | BillChange;

/** The request a sign-in kept while the bill's window was drawn again. */
export const handedOver = (continuation?: DashboardPermissionContinuation) =>
  continuation?.takeHandOver(ORDER_SETTLEMENT) as BillRequest | undefined;

const BILL_CHANGE = "[data-bill-change]";
export const PAY = "[data-pay-bill]";

/** Where the focus goes once `change` went through; the heading when nothing there matches. */
export const nextButton = (change: BillChange) =>
  "payment" in change ? PAY : `${PAY}, ${BILL_CHANGE}`;

/** Whether the bill as read now stands as Reopen bill or Close bill asked, by whoever's press. */
export const standsAs = (request: BillChange, reopened: boolean) =>
  !("payment" in request) && reopened === (request.change === "reopen");

/** Whether the bill as read now answers a request that got no answer. */
export const answered = (request: Retry | BillChange, balance: OrderMoney, reopened: boolean) =>
  "change" in request
    ? reopened === (request.change === "reopen")
    : moneyAnswered(request, balance, reopened);

/** Whether a payment can go on the bill: reopened, owing, and read with who is writing on it. */
export const takesPayment = (balance: OrderMoney, reopened: boolean) =>
  reopened && !!balance.edit && stringToCents(balance.outstanding) > 0;

const isSending = (sending: BillRequest | null, id: string, ...changes: BillChange["change"][]) =>
  !!sending && "change" in sending && sending.id === id && changes.includes(sending.change);

export function payButton(
  id: string,
  balance: OrderMoney,
  reopened: boolean,
  sending: BillRequest | null,
  press: () => void,
) {
  if (!takesPayment(balance, reopened)) return nothing;
  const loading = isSending(sending, id, "cash", "tip");
  return html`<wt-button
    data-pay-bill
    variant="secondary"
    .loading=${loading}
    .disabled=${!!sending && !loading}
    @click=${press}
    >${fill(billMoneyWords(currentLocale())["bill_pay.amount_pay"], {
      amount: formatMoney(balance.outstanding, currentLocale()),
    })}</wt-button
  >`;
}

/** Reopen bill under a closed bill's payments, or Close bill under a reopened one's. */
export function billChangeButton(
  id: string,
  balance: OrderMoney,
  reopened: boolean,
  sending: BillRequest | null,
  press: (request: BillChange) => void,
) {
  if (reopened ? balance.payments.some((p) => p.state === "pending") : !balance.mayReopen)
    return nothing;
  const change = reopened ? "close" : "reopen";
  const loading = isSending(sending, id, change);
  return html`<wt-button
    data-bill-change
    variant="secondary"
    .loading=${loading}
    .disabled=${!!sending && !loading}
    @click=${() => press({ id, change, expectedRevision: balance.revision })}
    >${billMoneyWords(currentLocale())[reopened ? "deferred_close.close" : "split.action"]}</wt-button
  >`;
}

const SIGN_IN_TITLES = {
  reopen: "permission_sign_in.reopen_bill",
  close: "permission_sign_in.close_bill",
  cash: "permission_sign_in.take_payment",
  tip: "permission_sign_in.take_payment",
} as const;

async function send(api: DashboardApi, request: BillChange) {
  const { id } = request;
  switch (request.change) {
    case "reopen":
      return api.reopenOrder(id, request.expectedRevision);
    case "close":
      return api.closeReopenedOrder(id, request.expectedRevision);
    case "tip":
      return api.payOrderFromTip(id, request.payment);
    case "cash":
      await api.payOrderInCash(id, request.payment);
      if (request.payment.drawer) rememberRefundDrawer(request.payment.drawer);
  }
}

/**
 * Sends `request`. When the box names a right the person lacks, it signs in for that right and
 * sends the request again, unless the bill is no longer `shown`. That sign-in keeps `draft`.
 */
export async function sendBillChange(
  api: DashboardApi,
  continuation: DashboardPermissionContinuation,
  request: BillChange,
  shown: () => boolean,
  draft?: object,
): Promise<"done" | "stopped" | "unanswered" | { refusal: string }> {
  try {
    await send(api, request);
    return "done";
  } catch (error) {
    const permission = refusedPermission(error);
    if (permission) {
      await signInInPlace(continuation, permission, SIGN_IN_TITLES[request.change], {
        key: ORDER_SETTLEMENT,
        draft,
        value: request,
      });
      return shown() && continuation.takeHandOver(ORDER_SETTLEMENT)
        ? sendBillChange(api, continuation, request, shown, draft)
        : "stopped";
    }
    const code = codeOf(error);
    if (unanswered(code)) return "unanswered";
    const why = refusalText(code === "working_order.out_of_date" ? "bill.changed" : code);
    const words = billMoneyWords(currentLocale());
    return {
      refusal:
        request.change === "reopen"
          ? `${words["close_paid.not_reopened"]} ${why.replace(/\.?$/, ".")}`
          : why,
    };
  }
}
