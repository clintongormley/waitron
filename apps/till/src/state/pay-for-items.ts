import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillRevisions, PartyBill } from "../api/floor-api.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentResult,
  ShownInvoice,
} from "../api/payments-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { ReadOptions } from "../api/till-request.js";
import type {
  ItemsInvoice,
  ItemPaymentAsk,
  ItemPaymentPreview,
  ItemPaymentRequest,
  ItemPick,
} from "../api/item-payment-types.js";
import type { StringKey } from "../i18n/strings.js";
import { fill, t } from "../i18n/t.js";
import type { PayLine, PayRefusal, PayRequest } from "../widgets/bill-pay-dialog.js";
import type { PayInvoice } from "../widgets/pay-invoice-line.js";
import { counterBillEdit } from "./bill-edit.js";
import { moneyPlus, paymentAsk, type Confirmation, type PayChoice } from "./bill-payment.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";
import { payInvoiceDeliveryOf } from "./pay-invoice-choice.js";
import type { HeldInvoice } from "./held-invoice.js";

/** Cash and hand-keyed retries must match the original picks and revisions. */
export type ItemsPart = {
  picks: ItemPick[];
  expectedEdits: BillEditExpected[];
  expectedPartyRevision?: number;
  partyId?: string;
  invoice?: ItemsInvoice;
};

type ItemsChoice = Extract<PayChoice, { kind: "items" }>;

/** A row whose held line discounts take its whole price. */
export function owesNothing(line: PayLine): boolean {
  return line.owed !== undefined && compareDecimal(decimal(line.owed), decimal("0")) === 0;
}

function wholeLine(line: PayLine, units: number): boolean {
  return line.unitTotal === null || units === Number(line.quantity);
}

/** The choice for `picks` (units by line number): every line of the bill with something left on it
 * picked whole is the whole bill, paid as today, with the bill's own invoice; otherwise the items
 * carry `invoice`. */
export function itemsChoiceOf(
  lines: readonly PayLine[],
  picks: ReadonlyMap<number, number>,
  invoice?: ItemsInvoice,
): PayChoice {
  const owing = lines.filter((line) => !owesNothing(line));
  const everyLine = owing.every((line) => {
    const units = picks.get(line.lineNo);
    return units !== undefined && wholeLine(line, units);
  });
  if (owing.length > 0 && everyLine) return { kind: "whole" };
  return {
    kind: "items",
    picks: lines.flatMap((line) => {
      const units = picks.get(line.lineNo);
      if (units === undefined) return [];
      const pick = { lineNo: line.lineNo, lineId: line.lineId };
      return [wholeLine(line, units) ? pick : { ...pick, units }];
    }),
    ...(invoice === undefined ? {} : { invoice }),
  };
}

/** Pay for items' invoice line: `line` is what it shows (null for a receipt) and `invoice` what the
 * payment carries, absent while it is the bill's own choice. */
export interface PayItemsInvoice {
  line: PayInvoice | null;
  invoice?: ItemsInvoice;
  /** A part payer's held receipt only: the bill's own choice, which the line shows and the payment
   * carries instead while the payment is over the simplified-invoice limit. */
  overLimit?: PayItemsInvoice;
}

/** The full invoice the box gives the items by default, as Pay for items' line reads it: the
 * bill's own, where the box says the items start as one; null on any other bill. */
function defaultItemsInvoice(
  bill: PartyBill | undefined,
): (ItemsInvoice & { invoiceType: "F1" }) | null {
  if (bill?.itemsStartAsFullInvoice !== true) return null;
  if (bill.invoiceType !== "F1" || bill.recipient === null) return null;
  return { invoiceType: "F1", recipient: bill.recipient, delivery: bill.invoiceDelivery };
}

/** Receipt instead is always offered: the items' total is known only to the preview, which the
 * box refuses over the simplified-invoice limit. */
export function payItemsInvoiceOf(
  bill: PartyBill | undefined,
  chosen: ItemsInvoice | undefined,
  equipment: DeviceEquipment | null,
  printsReceipts = true,
): PayItemsInvoice | null {
  const fallback = defaultItemsInvoice(bill);
  return fallback === null ? null : payerInvoiceOf(fallback, chosen, equipment, printsReceipts);
}

/** The line for a payment's own invoice: `chosen`, else the bill's full invoice `fallback`, null for
 * a receipt. Receipt instead is offered here; Pay's question withholds it from a part payment over
 * the simplified-invoice limit. */
export function payerInvoiceOf(
  fallback: HeldInvoice | null,
  chosen: ItemsInvoice | undefined,
  equipment: DeviceEquipment | null,
  printsReceipts = true,
): PayItemsInvoice {
  const shown = chosen ?? (fallback && { invoiceType: "F1" as const, ...fallback });
  const line =
    shown === null || shown.invoiceType === "F2"
      ? null
      : {
          name: shown.recipient.legalName,
          delivery: payInvoiceDeliveryOf(shown.delivery, equipment, printsReceipts),
          receiptAllowed: true,
        };
  return chosen === undefined ? { line } : { line, invoice: chosen };
}

/** `open` without its payment's invoices: a choice is for one payment, never the next guest's. */
export function withoutPayInvoices<
  T extends { itemsInvoice?: ItemsInvoice; ownInvoice?: ItemsInvoice },
>(open: T): T {
  const next = withoutItemsInvoice(open);
  delete next.ownInvoice;
  return next;
}

/** `open` without its items' invoice. A card that took nothing keeps the payer's own choice, as Pay
 * keeps their Yes, for Try again. */
export function withoutItemsInvoice<T extends { itemsInvoice?: ItemsInvoice }>(open: T): T {
  const next = { ...open };
  delete next.itemsInvoice;
  return next;
}

function sameValues(a: object | undefined, b: object | undefined): boolean {
  const entries = (value: object | undefined) =>
    Object.entries(value ?? {})
      .filter(([, each]) => each !== undefined)
      .sort(([x], [y]) => (x < y ? -1 : 1));
  return JSON.stringify(entries(a)) === JSON.stringify(entries(b));
}

/** `chosen`, or undefined when it is the full invoice the box gives the items of `bill` anyway. */
export function itemsInvoiceChosen(
  bill: PartyBill | undefined,
  chosen: ItemsInvoice,
): ItemsInvoice | undefined {
  const fallback = defaultItemsInvoice(bill);
  return fallback === null ? chosen : payerInvoiceChosen(fallback, chosen);
}

/** `chosen`, or undefined when it is the bill's own choice `fallback` (null for a receipt), which
 * the box copies anyway. */
export function payerInvoiceChosen(
  fallback: HeldInvoice | null,
  chosen: ItemsInvoice,
): ItemsInvoice | undefined {
  if (chosen.invoiceType === "F2") return fallback === null ? undefined : chosen;
  return fallback !== null &&
    sameValues(chosen.recipient, fallback.recipient) &&
    sameValues(chosen.delivery, fallback.delivery)
    ? undefined
    : chosen;
}

function itemsOf(asked: PayRequest): ItemsChoice {
  if (asked.choice.kind !== "items") throw new Error("Pay for items needs an items choice");
  return asked.choice;
}

function picksOf(choice: ItemsChoice): ItemPick[] {
  return choice.picks.map((pick) =>
    pick.units === undefined
      ? { lineId: pick.lineId }
      : { lineId: pick.lineId, quantity: String(pick.units) },
  );
}

export function itemsAsk(asked: PayRequest): ItemPaymentAsk {
  const ask: ItemPaymentAsk = { picks: picksOf(itemsOf(asked)), method: asked.pay.method };
  if (asked.pay.method === "cash") ask.tendered = asked.pay.tendered;
  else if (asked.pay.addedTip !== undefined) ask.addedTip = asked.pay.addedTip;
  if (asked.pay.method === "card" && asked.card?.entry === "reader") ask.entry = "reader";
  const { invoice } = itemsOf(asked);
  if (invoice !== undefined) ask.invoice = invoice;
  return ask;
}

/** The items preview as the dialog shows a bill payment's. */
export function itemsAllocated(
  preview: ItemPaymentPreview,
  method: "cash" | "card",
): AllocationPreview {
  return {
    kind: "allocated",
    applied: preview.applied,
    tip: preview.tip,
    change: preview.change,
    charged: method === "card" ? moneyPlus(preview.applied, preview.tip) : null,
    total: preview.total,
    itemsBill: preview.bill,
  };
}

/** Why the Pay window offers no Items, as Pay for items refuses: from Find a bill; on a Counter
 * order whose receipt is issued; on a closed bill; on one sent to the kitchen in a mode that takes
 * payment first; or on a bill `placed` with no receipt at a table (a Counter order sent and then
 * moved there); else null. */
export function itemsBarredReason(open: {
  found: boolean;
  counter: boolean;
  printed: boolean;
  paysAfterSending: boolean;
  status: BillBalance["status"] | undefined;
}): StringKey | null {
  if (open.found) return "bill_pay.items_barred_found";
  if (open.counter && open.printed) return "bill_pay.items_barred_counter_receipt";
  if (open.status === "settled") return "bill_pay.items_barred_closed";
  if (open.status !== "placed" || open.printed) return null;
  if (!open.counter) return "bill_pay.items_barred_moved_to_table";
  return open.paysAfterSending ? null : "bill_pay.items_barred_counter_prepay";
}

/** Whether `preview` is Pay for items': only it carries the chosen items' price, as they are paid
 * on a bill of their own. */
export function paysOnNewBill(
  preview: AllocationPreview | null,
): preview is AllocationPreview & { total: string } {
  return preview?.total !== undefined;
}

/** A `bill.allocation_changed` refusal's fresh preview: a whole payment of the would-be new bill,
 * which holds nothing else, so what it applies is the items' total. */
export function itemsAllocatedFrom(preview: AllocationPreview): AllocationPreview {
  return { ...preview, total: preview.applied };
}

/** The Pay window's words for a set-menu dish that leaves only with its set menu, and, on Pay for
 * items, for customer details refused: the code's own words serve screens without its Change. */
export function itemsRefusal(refusal: PayRefusal, choice?: PayChoice): PayRefusal {
  if (refusal.code === "invoice.recipient_invalid" && choice?.kind === "items")
    return { ...refusal, text: t("bill_pay.items_recipient_invalid") };
  if (refusal.code !== "set_menu.moves_with_set_menu" || refusal.dishName === undefined)
    return refusal;
  return {
    ...refusal,
    text: fill(t("bill_pay.items_set_menu_dish"), { dishName: refusal.dishName }),
  };
}

/** `confirmation` with its items part, for an items choice paid on a bill of its own. */
export function withItems(
  confirmation: Confirmation,
  asked: PayRequest,
  expectedEdit: BillEditExpected | null,
  revisions: BillRevisions,
): Confirmation {
  if (asked.choice.kind !== "items") return confirmation;
  // The route refuses an items payment with no edit state, and a resend would repeat it.
  if (expectedEdit === null) throw new Error("Pay for items needs the bill's edit state");
  return {
    ...confirmation,
    items: {
      picks: picksOf(asked.choice),
      expectedEdits: [expectedEdit],
      ...(revisions.expectedPartyRevision === undefined
        ? {}
        : { expectedPartyRevision: revisions.expectedPartyRevision }),
      ...(revisions.partyId === undefined ? {} : { partyId: revisions.partyId }),
      ...(asked.choice.invoice === undefined ? {} : { invoice: asked.choice.invoice }),
    },
  };
}

/** The items route's body: the route reads no own receipt or receipt language, and a hand-keyed
 * card's details only for a hand-keyed card. */
export function itemsRequestOf(
  request: Confirmation & { submissionId: string; items: ItemsPart; shownInvoice: ShownInvoice },
): ItemPaymentRequest {
  const { items } = request;
  const body: ItemPaymentRequest = {
    submissionId: request.submissionId,
    shownInvoice: request.shownInvoice,
    picks: items.picks,
    expectedEdits: items.expectedEdits,
    ...(items.expectedPartyRevision === undefined
      ? {}
      : { expectedPartyRevision: items.expectedPartyRevision }),
    ...(items.partyId === undefined ? {} : { partyId: items.partyId }),
    ...(items.invoice === undefined ? {} : { invoice: items.invoice }),
    method: request.method,
    applied: request.applied,
    tip: request.tip,
  };
  if (request.tendered !== undefined) body.tendered = request.tendered;
  if (request.addedTip !== undefined) body.addedTip = request.addedTip;
  if (request.method !== "card") return body;
  if (request.entry === "reader") {
    body.entry = "reader";
    if (request.readerId !== undefined) body.readerId = request.readerId;
    if (request.simulationOutcome !== undefined) body.simulationOutcome = request.simulationOutcome;
    return body;
  }
  if (request.externalRef !== undefined) body.externalRef = request.externalRef;
  if (request.otherCardMachineId !== undefined)
    body.otherCardMachineId = request.otherCardMachineId;
  if (request.externalProvider !== undefined) body.externalProvider = request.externalProvider;
  if (request.externalMachine !== undefined) body.externalMachine = request.externalMachine;
  return body;
}

/** The preview for `asked`: an items choice through Pay for items, every other through today's bill
 * payment preview. Given up at the till's request time limit. */
export async function previewPayment(
  api: TillApi,
  billId: string,
  asked: PayRequest,
  expectedEdit: BillEditExpected | null,
): Promise<AllocationPreview> {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  const options = { signal: limit.signal };
  try {
    if (asked.choice.kind === "items")
      return itemsAllocated(
        await api.previewItemPayment(billId, itemsAsk(asked), options),
        asked.pay.method,
      );
    return await api.previewBillPayment(
      billId,
      paymentAsk(asked.choice, asked.pay, expectedEdit),
      options,
    );
  } finally {
    limit.done();
  }
}

/** The edit state Pay for items sends for a Counter order with no party, whose held read carries
 * none (`working-order-held-read.ts`) while the items route checks one; refused as
 * `counterBillEdit` refuses. */
export async function counterItemsEdit(
  api: TillApi,
  billId: string,
  options: ReadOptions,
): Promise<BillEditExpected> {
  return counterBillEdit(await api.getFindBill(billId, options), billId);
}

/** The edit state `expectedEdit` the Pay window's preview of `choice` holds, refused as out of
 * date when unknown, or when there is none for a table bill or an items choice; except that Pay for
 * items on a Counter order not from Find a bill, holding none, reads the bill's (`readCounterEdit`). */
export function previewEdit(
  expectedEdit: BillEditExpected | null | undefined,
  open: { surface: "table" | "counter"; found?: unknown },
  choice: PayChoice,
): { expectedEdit: BillEditExpected | null; readCounterEdit: boolean } {
  const readCounterEdit =
    expectedEdit === null &&
    open.found === undefined &&
    open.surface === "counter" &&
    choice.kind === "items";
  if (
    expectedEdit === undefined ||
    (expectedEdit === null &&
      !readCounterEdit &&
      (open.surface === "table" || choice.kind === "items"))
  )
    throw { code: "draft.out_of_date" };
  return { expectedEdit, readCounterEdit };
}

/** The edit state Pay for items sends for Counter order `billId`: the bill's, read within the time
 * limit. */
export async function counterItemsEditFor(api: TillApi, billId: string): Promise<BillEditExpected> {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await counterItemsEdit(api, billId, { signal: limit.signal });
  } finally {
    limit.done();
  }
}

/** Refresh the part-paid banner's amount only from the same bill's balance. */
export function billPaymentsBannerOutstanding(
  said: string | object | undefined,
  balance: BillBalance | undefined,
  billId: string,
): string | undefined {
  if (typeof said !== "object" || !("billPayments" in said)) return undefined;
  return balance?.workingOrderId === billId ? balance.outstanding : undefined;
}

/** Takes the payment: with an items part through Pay for items, answering the new bill as
 * `paidOn` and the bill the items came from as `sourceBalance`; otherwise through today's bill
 * payment. */
export async function takePayment(
  api: TillApi,
  billId: string,
  choice: PayChoice,
  request: Confirmation & { submissionId: string; shownInvoice: ShownInvoice },
  { checking, ...options }: ReadOptions & { checking?: boolean },
): Promise<BillPaymentResult & { paidOn?: string; sourceBalance?: BillBalance }> {
  if (request.useTip) {
    const { submissionId, expectedEdit, shownInvoice } = request;
    return api.useTip(
      billId,
      { submissionId, ...request.useTip, expectedEdit, shownInvoice },
      options,
    );
  }
  const { items } = request;
  if (checking) {
    const checked = await api.checkBillReaderPayment(billId, request.submissionId, {
      ...options,
      closeIfMissing: true,
    });
    if (!checked) throw { code: "not_checked" };
    if (checked.balance.status === "settled")
      checked.invoice = await api.getFiledTicket(checked.balance.workingOrderId);
    return checked;
  }
  // An items choice is asked for as a whole bill, so the bill's own route would charge all of it.
  if (items === undefined && choice.kind === "items")
    throw new Error("Pay for items needs its items part");
  if (items === undefined) return api.takeBillPayment(billId, request, options);
  const paid = await api.payForItems(billId, itemsRequestOf({ ...request, items }), options);
  return { ...paid.payment, paidOn: paid.billId, sourceBalance: paid.sourceBalance };
}
