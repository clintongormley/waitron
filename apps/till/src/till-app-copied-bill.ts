import type { TillApi } from "./api/client.js";
import type { BillEditExpected } from "./api/order-types.js";
import { codeMessage } from "./i18n/codes.js";
import type { StringKey } from "./i18n/strings.js";
import { t } from "./i18n/t.js";
import { askIfPaid, type CopiedBill } from "./widgets/copied-bill-dialog.js";

/** A bill from the copy this box started from, as the answer route expects it read. */
export interface CopiedBillTarget extends CopiedBill {
  billId: string;
  revision: number;
  expectedEdit: BillEditExpected | null;
}

/** `normal` and `paid` once the box has the answer; `back` when staff went back with nothing sent,
 * or the sheet was closed for them; `stale` when the bill must be read again before anything else
 * is done with it. */
export type CopiedBillOutcome = "normal" | "paid" | "back" | "stale";

/** The answer route's refusals (apps/server/src/copied-bill-answer.ts), worded for this question. */
const REFUSALS: Record<string, StringKey> = {
  "bill.payments_received": "copied_bill.refused_payments",
  "order.payment_in_flight": "copied_bill.refused_payment_in_flight",
  "bill.refund_in_progress": "copied_bill.refused_refund_in_progress",
  "bill.unsent_dishes": "copied_bill.refused_unsent",
};

/** The bill as the box holds it now, or null when it no longer needs asking. */
export async function readCopiedBill(
  api: TillApi,
  billId: string,
  shown: { label?: string; invoiceNumber?: string | null } = {},
): Promise<CopiedBillTarget | null> {
  const order = await api.retrieveWorkingOrder(billId);
  if (order.fromCopy !== true) return null;
  return {
    billId,
    revision: order.revision,
    expectedEdit: order.expectedEdit,
    label: shown.label ?? order.billName ?? order.label ?? String(order.orderNumber),
    ...(shown.invoiceNumber == null ? {} : { invoiceNumber: shown.invoiceNumber }),
  };
}

/** What the sheet shows again after `error` refused an answer: a refusal of the old invoice number
 * goes under its field, any other above the choices. */
function refusedOn(bill: CopiedBill, error: unknown): CopiedBill {
  const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
  if (code === "management.request_invalid" && field === "oldInvoiceNumber")
    return { ...bill, numberError: t("copied_bill.number_too_long") };
  if (typeof code !== "string") return { ...bill, refusal: t("offline.title") };
  const key = REFUSALS[code];
  return { ...bill, refusal: key === undefined ? codeMessage(code) : t(key) };
}

/**
 * Asks "Has this table paid?" over `host` and sends the answer. A refusal other than an out-of-date
 * bill asks again, on the step and with the number the refused answer was sent from, saying why.
 * Aborting `signal` takes the sheet away.
 */
export async function askCopiedBill(
  host: HTMLElement,
  api: TillApi,
  { billId, revision, expectedEdit, ...bill }: CopiedBillTarget,
  signal?: AbortSignal,
): Promise<CopiedBillOutcome> {
  let shown: CopiedBill = bill;
  for (;;) {
    const reply = await askIfPaid(host, shown, signal);
    if (reply === null) return shown === bill || signal?.aborted === true ? "back" : "stale";
    const { answer, number } = reply;
    try {
      await api.answerCopiedBill(billId, { expectedRevision: revision, expectedEdit, ...answer });
      return answer.answer === "normal" ? "normal" : "paid";
    } catch (error) {
      if ((error as { code?: unknown } | undefined)?.code === "working_order.out_of_date")
        return "stale";
      const step = answer.answer === "normal" ? "question" : "number";
      shown = refusedOn({ ...bill, step, ...(number === undefined ? {} : { number }) }, error);
    }
  }
}
