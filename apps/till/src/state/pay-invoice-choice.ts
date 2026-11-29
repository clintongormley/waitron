import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { InvoiceDeliveryChoice } from "../api/invoice-delivery-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { BillBalance } from "../api/payments-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";
import type { PayInvoice, PayInvoiceDelivery } from "../widgets/pay-invoice-line.js";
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

/** Receipt paper is named after the device's receipt printer; with none, no delivery is shown,
 * since "Printed on A4" would be wrong for it. */
function deliveryOf(
  delivery: InvoiceDeliveryChoice | undefined,
  equipment: DeviceEquipment | null,
): PayInvoiceDelivery {
  if (delivery === undefined) return null;
  if (delivery.medium === "email") return { by: "email", address: delivery.recipient };
  if (delivery.medium === "a4")
    return { by: "print", printer: printerName(equipment, delivery.pagePrinterId) };
  const receipt = equipment?.roles.find((role) => role.role === "receipt")?.resolved?.name;
  return receipt === undefined ? null : { by: "print", printer: receipt };
}

/** The server refuses Receipt instead once a payment other than an advance is received
 * (`working-order-invoice.ts`), and the payment refuses a simplified invoice over the limit. */
function receiptAllowed(balance: BillBalance | null, limit: string | null): boolean {
  if (balance === null) return false;
  if (balance.payments.some((payment) => payment.state === "received" && !payment.hasTicket))
    return false;
  return limit === null || compareDecimal(decimal(balance.total), decimal(limit)) <= 0;
}

export function payInvoiceOf(
  invoice: SavedFullInvoice | null,
  equipment: DeviceEquipment | null,
  balance: BillBalance | null,
  limit: string | null,
): PayInvoice | null {
  if (invoice === null) return null;
  return {
    name: invoice.legalName,
    delivery: deliveryOf(invoice.delivery, equipment),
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
  stored:
    | {
        orderId: string;
        invoiceType: "F1" | "F2";
        recipient?: { legalName: string } | null | undefined;
        invoiceDelivery?: InvoiceDeliveryChoice | undefined;
      }
    | undefined;
  equipment: DeviceEquipment | null;
  limit: string | null;
}

/** Offered where the bill's menu or the Counter's button offers Full invoice: a bill in the
 * table's list with a party open, or the Counter order in the basket. */
export function payInvoiceChoice(
  open: PayingOrder & { balance: BillBalance | null },
  facts: PayInvoiceFacts,
): { offered: boolean; invoice: PayInvoice | null } {
  const id = open.billId;
  const bill =
    open.surface === "table" ? facts.bills.find((row) => row.workingOrderId === id) : undefined;
  const offered =
    facts.fullInvoices &&
    open.printed !== true &&
    (bill === undefined
      ? open.counterPayPanel === true && id === facts.counterOrderId
      : facts.partyOpen);
  if (!offered) return { offered, invoice: null };
  const chosen = facts.chosen?.orderId === id ? facts.chosen.invoice : undefined;
  const stored = bill ?? (facts.stored?.orderId === id ? facts.stored : undefined);
  const saved = chosen
    ? { legalName: chosen.recipient.legalName, delivery: chosen.delivery }
    : stored?.invoiceType === "F1" && stored.recipient
      ? { legalName: stored.recipient.legalName, delivery: stored.invoiceDelivery }
      : null;
  return { offered, invoice: payInvoiceOf(saved, facts.equipment, open.balance, facts.limit) };
}

/** Receipt instead from Pay: today's request, which clears the customer. */
export function saveReceiptInstead(
  api: TillApi,
  orderId: string,
  revision: number,
  expectedEdit: BillEditExpected | null,
): Promise<{ revision: number }> {
  return api.setOrderInvoiceChoice(orderId, {
    revision,
    invoiceType: "F2",
    recipient: null,
    expectedEdit,
  });
}

/** Focus back on Pay's link, or on Change once a full invoice is saved. */
export async function focusPayInvoice(
  app: { updateComplete: Promise<unknown>; renderRoot: ParentNode },
  still: () => boolean,
): Promise<void> {
  await app.updateComplete;
  const pay = app.renderRoot.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "till-bill-pay-dialog",
  );
  await pay?.updateComplete;
  const line = pay?.shadowRoot?.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "till-pay-invoice-line",
  );
  await line?.updateComplete;
  if (still()) line?.focus();
}

/** The Counter order's stored choice once Receipt instead is saved: its customer and delivery go. */
export function storedAsReceipt<
  T extends { invoiceType: "F1" | "F2"; recipient?: unknown; invoiceDelivery?: unknown },
>(stored: T): T {
  const next = { ...stored, invoiceType: "F2" as const };
  delete next.recipient;
  delete next.invoiceDelivery;
  return next;
}
