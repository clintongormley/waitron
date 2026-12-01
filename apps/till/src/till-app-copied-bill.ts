import type { TillApi } from "./api/client.js";
import type { BillEditExpected } from "./api/order-types.js";
import { codeMessage } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import { askIfPaid, type CopiedBill } from "./widgets/copied-bill-dialog.js";

/** A bill from the copy this box started from, as the answer route expects it read. */
export interface CopiedBillTarget extends CopiedBill {
  billId: string;
  revision: number;
  expectedEdit: BillEditExpected | null;
}

/** `normal` and `paid` once the box has the answer; `back` when staff went back with nothing sent;
 * `stale` when the bill must be read again before anything else is done with it. */
export type CopiedBillOutcome = "normal" | "paid" | "back" | "stale";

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

/**
 * Asks "Has this table paid?" over `host` and sends the answer. A refusal other than an out-of-date
 * bill asks again with the refusal's words above the choices.
 */
export async function askCopiedBill(
  host: HTMLElement,
  api: TillApi,
  { billId, revision, expectedEdit, ...bill }: CopiedBillTarget,
): Promise<CopiedBillOutcome> {
  let shown: CopiedBill = bill;
  for (;;) {
    const answer = await askIfPaid(host, shown);
    if (answer === null) return shown === bill ? "back" : "stale";
    try {
      await api.answerCopiedBill(billId, { expectedRevision: revision, expectedEdit, ...answer });
      return answer.answer === "normal" ? "normal" : "paid";
    } catch (error) {
      const code = (error as { code?: unknown } | undefined)?.code;
      if (code === "working_order.out_of_date") return "stale";
      shown = {
        ...bill,
        refusal: typeof code === "string" ? codeMessage(code) : t("offline.title"),
      };
    }
  }
}
