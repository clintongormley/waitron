import { compareDecimal, decimal } from "@waitron/shared";
import { readBillCustomer, type OpenBillCustomer } from "../customer-change-flow-bill.js";
import {
  awaitsReceipt,
  billLabel,
  reopenedUnsettled,
  tipOrFullyRefunded,
} from "../state/bill-state.js";
import {
  PaidBillClose,
  saveInvoiceDelivery,
  type PaidBillButtons,
  type PaidBillCloseTill,
} from "../state/close-paid-bill.js";
import { customerReadRefusal } from "../state/customer-change-words.js";
import {
  payHeldInvoice,
  receiptAllowed,
  saveReceiptInstead,
  shownInvoiceFor,
} from "../state/pay-invoice-choice.js";
import { payFullRecipient } from "../state/pay-invoice-printer.js";
import { counterZeroTender } from "../state/table-pay-quote.js";
import type { TillApp } from "../till-app.js";
import { focusIn } from "../widgets/focus-in.js";

/** Closes the bill on the table order screen once nothing is left to pay on it. */
export function tablePaidBill(app: TillApp["viewOptions"]): PaidBillButtons {
  const order = () => app.bill.renderRoot.querySelector("till-table-order-screen");
  const till = tablePaidBillTill(app);
  const close = new PaidBillClose({ requestUpdate: () => order()?.requestUpdate() }, till);
  const row = (billId: string) => app.bill.partyBills.find((one) => one.workingOrderId === billId);
  const reread = (billId: string) => app.tableReads().rereadAmounts(billId, app.bill.orderVisit);
  /** Null until the bill's payments are read, or once that failed. */
  const paidSoFar = (billId: string) => {
    const [bill, balance] = [row(billId), app.billBalance()];
    if (bill && !bill.hasPayments && !bill.bookingPaymentWaiting)
      return { payments: [], total: bill.total };
    return balance?.workingOrderId === billId ? balance : null;
  };
  const receiptInstead = async (billId: string) => {
    const session = app.bill.operatorSession;
    const save = async (signal: AbortSignal) => {
      const { expectedEdit } = till.request(billId);
      const { revision } = row(billId)!;
      await saveReceiptInstead(app.bill.api, billId, revision, expectedEdit, { signal });
      await reread(billId);
    };
    await close.save(billId, save, true);
    if (till.invoice(billId) || !till.shows(billId) || session !== app.bill.operatorSession) return;
    const screen = order();
    if (screen) await focusIn(screen, "[data-table-menu]", { preventScroll: true });
  };
  /** The box of a reopened bill whose document is a full invoice, or becomes one once it closes. */
  const reopenedInvoice = (billId: string) => {
    const name = till.invoice(billId)?.recipient.legalName;
    if (name === undefined) return null;
    return {
      name,
      delivery: null,
      receiptAllowed: false,
      readOnly: !till.takesOrders() || !till.fullInvoices(),
      onChange: () => void changeCustomer(billId),
      onReceipt() {},
    };
  };
  /** A reopened bill's customer is its invoice's, which the order's choice does not change. */
  const changeCustomer = async (billId: string) => {
    const { api, operatorSession, orderVisit } = app.bill;
    const current = () =>
      app.bill.api === api &&
      app.bill.operatorSession === operatorSession &&
      app.bill.orderVisit === orderVisit &&
      till.shows(billId);
    const found: OpenBillCustomer[] = [];
    const read = async (signal: AbortSignal) =>
      void found.push(await readBillCustomer(api, billId, signal));
    await close.save(billId, read, true, customerReadRefusal);
    if (found[0] === undefined || !current()) return;
    found[0](app, {
      backLabel: order()?.tableHeading ?? "",
      billName: billLabel(row(billId)!),
      panel: () => ({ panelInset: order()?.orderPaneInset ?? 0, overPay: false }),
      hold: (run) =>
        close.hold(billId, async () => {
          await run();
          await reread(billId);
        }),
      focus: async () => {
        await app.app.updateComplete;
        const screen = order();
        if (!screen || !current()) return;
        const near = ["[data-closing-invoice] till-pay-invoice-line", "[data-table-menu]"];
        await focusIn(screen, near, { preventScroll: true });
      },
    });
  };
  return {
    closes: (billId) => {
      const closes = close.closes(billId, paidSoFar(billId), {
        // The invoice line pressed is drawn from the bill's row, on the order screen.
        onChange: (line) =>
          app.invoiceRecipient().chooseBillInvoice(billId, row(billId)!.revision, order()!, line),
        onReceipt: () => void receiptInstead(billId),
      });
      return "correction" in closes ? { ...closes, invoice: reopenedInvoice(billId) } : closes;
    },
    buttons: (billId) => close.buttons(billId),
    changeCustomer: (billId) => void changeCustomer(billId),
    press: (billId, way) => close.press(billId, way),
    emailStep: (billId) => close.emailStep(billId),
    leave: () => close.leave(),
    changing: (billId) => close.changing(billId),
    hold: (billId, run) =>
      close.hold(billId, async () => {
        if ((await run()) && close.changing(billId)) await reread(billId);
      }),
    receiptAllowed: (billId) => {
      const bill = row(billId);
      const owes = bill && compareDecimal(decimal(bill.outstanding), decimal("0")) > 0;
      if (owes || !bill || !awaitsReceipt(bill.status, bill.invoiceNumber) || bill.reopened)
        return true;
      return receiptAllowed(paidSoFar(billId), till.receiptLimit());
    },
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
  const reopened = (billId: string) =>
    bill.partyBills.find((row) => row.workingOrderId === billId && row.reopened);
  return {
    api: () => bill.api,
    operatorSession: () => bill.operatorSession,
    allergy: () => app.tableAllergy(),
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
      ...(bill.partyBills.find((row) => row.workingOrderId === billId)?.status === "placed"
        ? { sent: true }
        : {}),
      revision: reopened(billId)?.revision,
      expectedEdit: editOf(billId),
      dining: app.dining().tableBillDining(billId),
      shownInvoice: shownInvoiceFor(app.payInvoiceFacts(), billId),
    }),
    emptyAfterPayment: (billId) => {
      const screen = bill.renderRoot.querySelector("till-table-order-screen");
      return (
        screen?.orderId === billId &&
        screen.lines.length === 0 &&
        !reopened(billId) &&
        tipOrFullyRefunded(app.billBalance())
      );
    },
    reopened: (billId) => {
      const row = reopened(billId);
      return row && [row.revision, row.total, row.outstanding, row.overpaid].join();
    },
    unsettled: (billId) => {
      const row = reopened(billId);
      return row && reopenedUnsettled(row) ? row.revision : undefined;
    },
    unsaved: () => app.draftSync?.ownEditWaiting === true,
    documentDelivery: () => app.documentDelivery(),
    shows: (billId) => bill.activeTabId === billId && bill.orderScreenShown(),
    say: (error) => {
      bill.errorKey = error;
      // Another way to close the bill was pressed, so what its Print was told no longer holds.
      if (error === undefined) app.printBill().closeError();
    },
    emailed: (billId, lost) => app.printBill().sayEmailed(billId, lost),
    refused: async (billId, cause) => {
      if (bill.copiedBills.refused(cause, billId)) bill.errorKey = undefined;
      const wasReopened = reopened(billId) !== undefined;
      await reread(billId);
      const row = bill.partyBills.find((each) => each.workingOrderId === billId);
      return row?.status === "settled" || (wasReopened && row !== undefined && !row.reopened);
    },
    closed: (billId, ticket, undelivered) => {
      if (ticket && undelivered) {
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
