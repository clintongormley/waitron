import { TABLE_REQUEST_LIMIT_MS, limited } from "../state/draft-request.js";
import { PaidBillClose } from "../state/close-paid-bill.js";
import { payHeldInvoice, shownInvoiceFor } from "../state/pay-invoice-choice.js";
import { payFullRecipient } from "../state/pay-invoice-printer.js";
import { counterZeroTender } from "../state/table-pay-quote.js";
import type { TillApp } from "../till-app.js";

/** Closes the bill on the table order screen once nothing is left to pay on it. */
export function tablePaidBill(app: TillApp["viewOptions"]): PaidBillClose {
  const { bill } = app;
  const table = (billId: string) => ({ billId, surface: "table" as const, visit: bill.orderVisit });
  const editOf = (billId: string) => {
    const edit = app.draftSync?.expectedEditFor(billId);
    if (edit == null) throw { code: "draft.out_of_date" };
    return edit;
  };
  const reread = (billId: string) => app.tableReads().rereadAmounts(billId, bill.orderVisit);
  return new PaidBillClose(
    {
      requestUpdate: () =>
        bill.renderRoot.querySelector("till-table-order-screen")?.requestUpdate(),
    },
    {
      api: () => bill.api,
      operatorSession: () => bill.operatorSession,
      mayPrint: () => bill.mayPrintReceipt,
      equipment: () => bill.deviceEquipment,
      invoice: (billId) => payHeldInvoice(table(billId), app.payInvoiceFacts()),
      printDelivery: (options) => app.payPrinter().printDelivery(null, options),
      saveDelivery: async (billId, delivery) => {
        const limit = limited(TABLE_REQUEST_LIMIT_MS);
        const { revision } = bill.partyBills.find((row) => row.workingOrderId === billId)!;
        const recipient = payFullRecipient(table(billId), app.payInvoiceFacts())!;
        const choice = { invoiceType: "F1" as const, recipient, delivery };
        try {
          await bill.api.setOrderInvoiceChoice(
            billId,
            { revision, ...choice, expectedEdit: editOf(billId) },
            { signal: limit.signal },
          );
        } finally {
          limit.done();
        }
      },
      request: (billId) => ({
        ...counterZeroTender(app.takesCash(), bill.capabilities),
        expectedEdit: editOf(billId),
        dining: app.dining().tableBillDining(billId),
        shownInvoice: shownInvoiceFor(app.payInvoiceFacts(), billId),
      }),
      documentDelivery: () => app.documentDelivery(),
      shows: (billId) => bill.activeTabId === billId && bill.orderScreenShown(),
      say: (error) => (bill.errorKey = error),
      refused: (billId, cause) => {
        if (bill.copiedBills.refused(cause, billId)) bill.errorKey = undefined;
        return reread(billId);
      },
      closed: (billId, ticket, undelivered) => {
        if (undelivered) {
          bill.result = ticket;
          bill.showTicket(billId, true, {
            surface: "table",
            cashChange: null,
            returnTo: billId,
            undelivered,
          });
        }
        return reread(billId);
      },
    },
  );
}
