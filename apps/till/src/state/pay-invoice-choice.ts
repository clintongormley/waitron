import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { InvoiceDeliveryChoice } from "../api/invoice-delivery-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { BillBalance } from "../api/payments-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";
import type { PayInvoice, PayInvoiceDelivery } from "../widgets/pay-invoice-line.js";
import { billLabel, type storedInvoiceOf } from "./bill-state.js";
import { heldInvoiceOf, shownInvoiceOf, type HeldInvoice } from "./held-invoice.js";
import { ownInvoicePrinter, savedElsewhere } from "./invoice-printer-here.js";
import type { PayingOrder } from "./table-pay-quote.js";

/** A full invoice as Pay's line reads it: the customer's name and how it is sent. */
export interface SavedFullInvoice {
  legalName: string;
  delivery?: InvoiceDeliveryChoice | undefined;
}

/** The name the device's equipment read gives a printer, null when it lists none. */
function printerName(equipment: DeviceEquipment | null, id: string): string | null {
  for (const role of equipment?.roles ?? []) {
    if (role.resolved?.id === id) return role.resolved.name;
    const item = [role.chosen, role.default, ...role.choices].find((each) => each?.id === id);
    if (item) return item.name;
  }
  return null;
}

/** The name of receipt printer `id` when this device may print receipts and the printer is its own
 * invoice or receipt printer while switched on, or is listed in its invoice role's choices, which
 * hold only switched-on printers; null otherwise. */
function invoiceReceiptPrinterName(
  equipment: DeviceEquipment | null,
  id: string,
  printsReceipts: boolean,
): string | null {
  if (!printsReceipts) return null;
  for (const role of equipment?.roles ?? []) {
    if (role.role !== "invoice" && role.role !== "receipt") continue;
    if (role.resolved?.id === id) return role.resolved.available ? role.resolved.name : null;
    if (role.role !== "invoice") continue;
    const listed = role.choices.find((each) => each.id === id && each.kind === "receipt");
    if (listed !== undefined) return listed.name;
  }
  return null;
}

/** Receipt paper is named after the receipt printer this device chose while the box still prints
 * its invoices there, else its own receipt printer; with none, or on a device that may not print
 * receipts, no delivery is shown, since "Printed on A4" would be wrong for it. A choice another
 * device saved is named after this device's own invoice printer (only an A4 one on a device that may
 * not print receipts), else its receipt printer. */
export function payInvoiceDeliveryOf(
  delivery: InvoiceDeliveryChoice | undefined,
  equipment: DeviceEquipment | null,
  printsReceipts: boolean,
): PayInvoiceDelivery {
  if (delivery === undefined) return null;
  if (delivery.medium === "email") return { by: "email", address: delivery.recipient };
  const elsewhere = savedElsewhere(delivery, equipment?.deviceId);
  const own = elsewhere ? ownInvoicePrinter(equipment) : null;
  if (own !== null && (printsReceipts || own.kind === "a4"))
    return { by: "print", printer: own.name, printerId: own.id };
  if (delivery.medium === "a4" && !elsewhere) {
    const printerId = delivery.pagePrinterId;
    return { by: "print", printer: printerName(equipment, printerId), printerId };
  }
  const printerId = delivery.medium === "receipt" && !elsewhere ? delivery.printerId : undefined;
  const chosen =
    printerId === undefined
      ? null
      : invoiceReceiptPrinterName(equipment, printerId, printsReceipts);
  if (printerId !== undefined && chosen !== null)
    return { by: "print", printer: chosen, printerId };
  if (!printsReceipts) return null;
  const receipt = equipment?.roles.find((role) => role.role === "receipt")?.resolved;
  return receipt == null ? null : { by: "print", printer: receipt.name, printerId: receipt.id };
}

export type PaidSoFar = Pick<BillBalance, "payments" | "total">;

/** The server refuses Receipt instead once a payment other than an advance is received
 * (`working-order-invoice.ts`), and the payment refuses a simplified invoice over the limit. */
export function receiptAllowed(balance: PaidSoFar | null, limit: string | null): boolean {
  if (balance === null) return false;
  if (balance.payments.some((payment) => payment.state === "received" && !payment.hasTicket))
    return false;
  return limit === null || compareDecimal(decimal(balance.total), decimal(limit)) <= 0;
}

export function payInvoiceOf(
  invoice: SavedFullInvoice | null,
  equipment: DeviceEquipment | null,
  balance: PaidSoFar | null,
  limit: string | null,
  printsReceipts = true,
): PayInvoice | null {
  if (invoice === null) return null;
  return {
    name: invoice.legalName,
    delivery: payInvoiceDeliveryOf(invoice.delivery, equipment, printsReceipts),
    receiptAllowed: receiptAllowed(balance, limit),
  };
}

/** What Pay's choice reads from the till: the table's bills, and the Counter order's choice. */
export interface PayInvoiceFacts {
  fullInvoices: boolean;
  bills: readonly PartyBill[];
  partyOpen: boolean;
  counterOrderId: string;
  chosen: { orderId: string; invoice: InvoiceRecipientDetail } | undefined;
  stored: ReturnType<typeof storedInvoiceOf> | undefined;
  equipment: DeviceEquipment | null;
  limit: string | null;
  printsReceipts: boolean;
}

/** A saved invoice keeps its Receipt instead action on a zero-total Counter bill. `receiptSaleId` is
 * the receipt staff may make a full invoice; `reopened`, the bill whose customer Change changes. */
export function payInvoiceChoiceFor(
  open: PayingOrder & { balance: BillBalance | null },
  facts: PayInvoiceFacts,
): {
  offered: boolean;
  invoice: PayInvoice | null;
  receiptSaleId?: string;
  reopened?: string;
} {
  const id = open.billId;
  const bill =
    open.surface === "table" ? facts.bills.find((row) => row.workingOrderId === id) : undefined;
  if (open.printed === true) {
    const reopened = open.found?.reopenedName ?? (bill?.reopened ? billLabel(bill) : undefined);
    const held = reopened !== undefined ? payHeldInvoice(open, facts) : null;
    // The box takes no receipt or printer from a reopened bill's own choice.
    if (held !== null)
      return {
        offered: facts.fullInvoices && (open.found?.reopenedName !== undefined || facts.partyOpen),
        invoice: { name: held.recipient.legalName, delivery: null, receiptAllowed: false },
        reopened: reopened!,
      };
    const saleId =
      open.balance?.reissued || open.found?.finished ? undefined : open.balance?.saleId;
    return facts.fullInvoices && saleId !== undefined && payHeldInvoice(open, facts) === null
      ? { offered: true, invoice: null, receiptSaleId: saleId }
      : { offered: false, invoice: null };
  }
  const offered =
    facts.fullInvoices &&
    (bill === undefined
      ? open.found
        ? !!open.found.payInvoice
        : open.counterPayPanel === true && id === facts.counterOrderId
      : facts.partyOpen);
  if (!offered) return { offered, invoice: null };
  const invoice = paySavedInvoice(open, facts);
  if (
    invoice === null &&
    bill === undefined &&
    open.balance !== null &&
    compareDecimal(decimal(open.balance.total), decimal("0")) <= 0
  )
    return { offered: false, invoice: null };
  return { offered, invoice };
}

/** The full invoice the bill holds, whether or not Pay offers its choice: a payer's own invoice is
 * issued to its customer and sent its way. */
export function paySavedInvoice(
  open: PayingOrder & { balance: BillBalance | null },
  facts: Omit<PayInvoiceFacts, "fullInvoices" | "partyOpen" | "counterOrderId">,
): PayInvoice | null {
  const held = payHeldInvoice(open, facts);
  return payInvoiceOf(
    held && { legalName: held.recipient.legalName, delivery: held.delivery },
    facts.equipment,
    open.balance,
    facts.limit,
    facts.printsReceipts,
  );
}

/** The choice this till holds for the bill Pay is open on, which Pay draws and its payment names,
 * also where Pay hides the line. */
export function payHeldInvoice(
  open: PayingOrder,
  facts: Pick<PayInvoiceFacts, "bills" | "chosen" | "stored">,
): HeldInvoice | null {
  const id = open.billId;
  const bill =
    open.surface === "table" ? facts.bills.find((row) => row.workingOrderId === id) : undefined;
  if (open.found?.payInvoice) return heldInvoiceOf(undefined, open.found.payInvoice);
  const read = bill ?? open.found?.invoice;
  return read === undefined
    ? counterHeldInvoice(id, facts)
    : heldInvoiceOf(chosenFor(id, facts), read);
}

/** The choice {@link payHeldInvoice} reads for the Counter bill `id`: this till's own choice, then
 * the Counter order as last read. Unlike a found row's, its customer carries the address a deferred
 * close sends. */
export function counterHeldInvoice(id: string, facts: Pick<PayInvoiceFacts, "chosen" | "stored">) {
  return heldInvoiceOf(
    chosenFor(id, facts),
    facts.stored?.orderId === id ? facts.stored : undefined,
  );
}

function chosenFor(id: string, facts: Pick<PayInvoiceFacts, "chosen">) {
  return facts.chosen?.orderId === id ? facts.chosen.invoice : undefined;
}

export function saveReceiptInstead(
  api: TillApi,
  orderId: string,
  revision: number,
  expectedEdit: BillEditExpected | null,
  ...options: [] | [{ signal: AbortSignal }]
): Promise<{ revision: number }> {
  return api.setOrderInvoiceChoice(
    orderId,
    { revision, invoiceType: "F2", recipient: null, expectedEdit },
    ...options,
  );
}

/** Focus back on Pay's link, or on Change once a full invoice is saved; `"language"` focuses the
 * receipt language's Change instead. */
export async function focusPayInvoice(
  app: { updateComplete: Promise<unknown>; renderRoot: ParentNode },
  still: () => boolean,
  target: "invoice" | "language" = "invoice",
): Promise<void> {
  await app.updateComplete;
  const pay = app.renderRoot.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "till-bill-pay-dialog",
  );
  await pay?.updateComplete;
  const line = pay?.shadowRoot?.querySelector("till-pay-invoice-line");
  await line?.updateComplete;
  if (!still()) return;
  if (target === "language") line?.focusReceiptLanguage();
  else line?.focus();
}

/** What a payment or print of bill `billId` names as the invoice this till holds for it. */
export function shownInvoiceFor(
  facts: Pick<PayInvoiceFacts, "bills" | "chosen" | "stored">,
  billId: string,
): ReturnType<typeof shownInvoiceOf> {
  const chosen = facts.chosen?.orderId === billId ? facts.chosen.invoice : undefined;
  const bill = facts.bills.find((row) => row.workingOrderId === billId);
  const stored = facts.stored?.orderId === billId ? facts.stored : undefined;
  return shownInvoiceOf(heldInvoiceOf(chosen, bill ?? stored));
}
