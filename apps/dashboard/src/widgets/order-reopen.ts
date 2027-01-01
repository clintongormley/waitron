import {
  refusedPermission,
  signInInPlace,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { billMoneyWords } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { html, nothing } from "lit";
import type { DashboardApi } from "../api/client.js";
import type { OrderMoney } from "../api/orders-api.js";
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

/** Reopen bill or Close bill, as pressed at the revision the person saw. */
export interface BillChange {
  id: string;
  change: "reopen" | "close";
  expectedRevision: number;
}

export const BILL_CHANGE = "[data-bill-change]";

/** Whether the bill as read now answers a request that got no answer. */
export const answered = (request: Retry | BillChange, balance: OrderMoney, reopened: boolean) =>
  "change" in request
    ? reopened === (request.change === "reopen")
    : moneyAnswered(request, balance, reopened);

/** Reopen bill under a closed bill's payments, or Close bill under a reopened one's. */
export function billChangeButton(
  id: string,
  balance: OrderMoney,
  reopened: boolean,
  sending: Settlement | BillChange | null,
  press: (request: BillChange) => void,
) {
  if (reopened ? balance.payments.some((p) => p.state === "pending") : !balance.mayReopen)
    return nothing;
  const change = reopened ? "close" : "reopen";
  const loading = !!sending && "change" in sending && sending.id === id;
  return html`<wt-button
    data-bill-change
    variant="secondary"
    .loading=${loading}
    .disabled=${!!sending && !loading}
    @click=${() => press({ id, change, expectedRevision: balance.revision })}
    >${billMoneyWords(currentLocale())[reopened ? "deferred_close.close" : "split.action"]}</wt-button
  >`;
}

/**
 * Sends `request`. When the box names a right the person lacks, it signs in for that right and
 * sends the request again, unless the bill is no longer `shown`.
 */
export async function sendBillChange(
  api: DashboardApi,
  continuation: DashboardPermissionContinuation,
  request: BillChange,
  shown: () => boolean,
): Promise<"done" | "stopped" | "unanswered" | { refusal: string }> {
  const { id, change, expectedRevision } = request;
  const reopening = change === "reopen";
  try {
    await (reopening
      ? api.reopenOrder(id, expectedRevision)
      : api.closeReopenedOrder(id, expectedRevision));
    return "done";
  } catch (error) {
    const permission = refusedPermission(error);
    if (permission) {
      const title = reopening ? "permission_sign_in.reopen_bill" : "permission_sign_in.close_bill";
      await signInInPlace(continuation, permission, title, {
        key: ORDER_SETTLEMENT,
        value: request,
      });
      return shown() && continuation.takeHandOver(ORDER_SETTLEMENT)
        ? sendBillChange(api, continuation, request, shown)
        : "stopped";
    }
    const code = codeOf(error);
    if (unanswered(code)) return "unanswered";
    const why = refusalText(code);
    const words = billMoneyWords(currentLocale());
    return {
      refusal: reopening ? `${words["close_paid.not_reopened"]} ${why.replace(/\.?$/, ".")}` : why,
    };
  }
}
