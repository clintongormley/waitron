import {
  PaidBillClose,
  saveInvoiceDelivery,
  type PaidBillButtons,
  type PaidBillCloseTill,
} from "../state/close-paid-bill.js";
import { payHeldInvoice, shownInvoiceFor } from "../state/pay-invoice-choice.js";
import { payFullRecipient } from "../state/pay-invoice-printer.js";
import { counterZeroTender } from "../state/table-pay-quote.js";
import type { TillApp } from "../till-app.js";

/** Closes the bill on the table order screen once nothing is left to pay on it. */
export function tablePaidBill(app: TillApp["viewOptions"]): PaidBillButtons {
  const order = () => app.bill.renderRoot.querySelector("till-table-order-screen");
  const till = tablePaidBillTill(app);
  const close = new PaidBillClose({ requestUpdate: () => order()?.requestUpdate() }, till);
  const change = (billId: string) => {
    const bill = app.bill.partyBills.find((row) => row.workingOrderId === billId);
    const screen = order();
    if (bill && screen) app.invoiceRecipient().chooseBillInvoice(billId, bill.revision, screen);
  };
  return {
    closes: (billId, paid) =>
      close.closes(billId, paid, { onChange: () => change(billId), onReceipt: () => {} }),
    press: (billId, way) => close.press(billId, way),
    emailStep: (billId) => close.emailStep(billId),
    leave: () => close.leave(),
  };
}

/** What closing one of the table's bills reads and changes in the till. */
export function tablePaidBillTill(app: TillApp["viewOptions"]): PaidBillCloseTill {
  const { bill } = app;
  const table = (billId: string) => ({ billId, surface: "table" as const, visit: bill.orderVisit });
  const editOf = (billId: string) => {
    const edit = app.draftSync?.expectedEditFor(billId);
    if (edit == null) throw { code: "draft.out_of_date" };
    return edit;
  };
  const reread = (billId: string) => app.tableReads().rereadAmounts(billId, bill.orderVisit);
  return {
    api: () => bill.api,
    operatorSession: () => bill.operatorSession,
    mayPrint: () => bill.mayPrintReceipt,
    takesOrders: () => bill.capabilities.includes("take-orders"),
    fullInvoices: () => app.placement.fullInvoices(),
    receiptLimit: () => app.simplifiedInvoiceLimit(),
    equipment: () => bill.deviceEquipment,
    invoice: (billId) => payHeldInvoice(table(billId), app.payInvoiceFacts()),
    printDelivery: (options) => app.payPrinter().printDelivery(null, options),
    saveDelivery: async (billId, delivery) => {
      const { revision } = bill.partyBills.find((row) => row.workingOrderId === billId)!;
      const recipient = payFullRecipient(table(billId), app.payInvoiceFacts())!;
      const choice = { revision, recipient, delivery, expectedEdit: editOf(billId) };
      await saveInvoiceDelivery(bill.api, billId, choice);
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
    refused: async (billId, cause) => {
      if (bill.copiedBills.refused(cause, billId)) bill.errorKey = undefined;
      await reread(billId);
      const row = bill.partyBills.find((each) => each.workingOrderId === billId);
      return row?.status === "settled";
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
  };
}
