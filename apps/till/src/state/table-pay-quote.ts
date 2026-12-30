import { compareDecimal, decimal, equalShare } from "@waitron/shared";
import { isBoxUnreachable, type TillApi } from "../api/client.js";
import type { BillRevisions } from "../api/floor-api.js";
import type { MealEndUnservedDish } from "../api/meal-end-types.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { ItemsInvoice } from "../api/item-payment-types.js";
import type { AllocationPreview, BillBalance, ZeroCloseResult } from "../api/payments-api.js";
import type { StoredInvoice } from "./held-invoice.js";
import type * as PayDialog from "../widgets/bill-pay-dialog.js";
import { t } from "../i18n/t.js";
import { reopenUnservedText } from "../widgets/dish-format.js";
import { cashShort, refusalOf } from "./bill-payment.js";
import {
  counterItemsEditFor,
  itemsAllocatedFrom,
  itemsRefusal,
  paysOnNewBill,
  previewEdit,
  previewPayment,
} from "./pay-for-items.js";
import { changedRefusal } from "./presented-tender.js";
import type { BillNotice } from "./reopened-bill.js";

/** The order a bill payment dialog pays: the table's bill on screen, whose `visit` is the order
 * visit, or the counter's stored order in the basket, whose `visit` is the operator session. */
export interface PayingOrder {
  surface: "table" | "counter";
  billId: string;
  visit: number;
  /** The bill's receipt was issued before the window opened, so the payment settling it issues none. */
  printed?: boolean;
  counterPayPanel?: boolean;
  startAtAmount?: true;
  unpaidPark?: boolean;
  /** A bill opened without loading it into the basket (Find a bill, or Finish table's refund). Use
   * the found edit, label and invoice. */
  found?: {
    counter?: boolean;
    expectedEdit: BillEditExpected | null | undefined;
    label?: string;
    payInvoice?:
      | Pick<
          import("../api/orders-api.js").HeldOrder,
          "revision" | "invoiceType" | "recipient" | "invoiceDelivery"
        >
      | undefined;
    invoice?: StoredInvoice & { failedCountedCard?: string; tables?: readonly string[] };
    /** Paid from a finished bill's receipt, whose own Make it a full invoice stands in for Pay's. */
    finished?: true;
    /** Title of the reopened bill behind Pay. */
    reopenedName?: string;
    /** View payments offers no refund. */
    readOnly?: true;
    /** A finished table's bill: takes over once a refund has saved, with why its document stayed. */
    refunded?: (
      sent: Promise<{ show?: () => unknown; why?: string }>,
      did: import("../screens/refund-outcome.js").RefundDid,
    ) => unknown;
  };
  /** This Pay does not show the guest's bill again. */
  guestHandedBack?: boolean;
}

export interface BillPaying extends PayingOrder {
  openingRefund?: () => boolean;
  id: number;
  way: PayDialog.PayWay;
  amount: string;
  lines: PayDialog.PayLine[];
  balance: BillBalance | null;
  asked: PayDialog.PayRequest | null;
  preview: AllocationPreview | null;
  quote?: TablePayQuote;
  expectedEdit: BillEditExpected | null;
  refusal: PayDialog.PayRefusal | null;
  taken: PayDialog.PayTaken | null;
  refunded: PayDialog.RefundNotice | null;
  refunding?: true;
  refundExcess?: true;
  paymentsOnly?: true;
  /** Pay for items' invoice on a printed full invoice, for this window's payment only. */
  itemsInvoice?: ItemsInvoice;
  /** A part payer's own receipt when it is not the bill's choice, for this window's payment only. */
  ownInvoice?: ItemsInvoice;
  /** The printed bill this window paid from was credited and reopened as the bill it is now on. */
  credited?: BillNotice;
  cancellingOnline?: PayDialog.PayLine[];
  removed?: BillNotice;
  busy: boolean;
}

/** Pay uses its full-screen view for the Counter's amount step even when opened away from its order. */
export function quietPayOf(open: BillPaying): boolean {
  return open.surface === "table" || open.counterPayPanel === true || open.startAtAmount === true;
}

type ZeroTender = Pick<Parameters<TillApi["closeZeroBill"]>[1], "method" | "entry">;

export function counterZeroTender(cash: boolean, capabilities: readonly string[]): ZeroTender {
  if (cash) return { method: "cash" };
  return {
    method: "card",
    entry: capabilities.includes("hand-keyed-card-payment") ? "manual" : "reader",
  };
}

export function counterZeroPay(
  open: BillPaying,
  available: () => boolean,
  current: () => BillPaying | null,
  show: (pay: BillPaying) => void,
  send: () => Promise<ZeroCloseResult>,
  paid: (receipt: ZeroCloseResult) => Promise<void>,
  reread: () => Promise<BillBalance | undefined>,
): (() => Promise<void>) | undefined {
  const eligible = ({ counterPayPanel, balance }: BillPaying) =>
    counterPayPanel === true &&
    balance?.status === "open" &&
    Number(balance.total) === 0 &&
    balance.payments.length === 0 &&
    available();
  if (!eligible(open)) return;
  return async () => {
    const now = current();
    if (now === null || now.busy || !eligible(now)) return;
    show({ ...now, busy: true, refusal: null });
    try {
      const receipt = await send();
      if (current() !== null) await paid(receipt);
    } catch (error) {
      const left = current();
      if (left === null) return;
      const refusal = refusalOf(error);
      if (refusal.code === "network") refusal.text = t("deferred_close.unanswered");
      if (refusal.code === "management.request_invalid" && refusal.field === "amount") {
        show({ ...left, balance: null, busy: false, refusal: { code: "bill.allocation_changed" } });
        if ((await reread()) === undefined) {
          const currentBill = current();
          if (currentBill?.balance === null)
            show({ ...currentBill, refusal: { code: "zero_close.unread" } });
        }
      } else show({ ...left, busy: false, refusal });
    }
  };
}

export interface TablePayQuoteRequest {
  context: string;
  asked: PayDialog.PayRequest;
  card: boolean;
  cash: boolean;
}

export function quoteKeyOf(request: TablePayQuoteRequest | null): string {
  return request === null ? "" : JSON.stringify(request);
}

export interface TablePayQuote {
  request: TablePayQuoteRequest;
  preview: AllocationPreview | null;
  cash: AllocationPreview | null;
  refusal: PayDialog.PayRefusal | null;
  revisions: BillRevisions;
}

export function tablePayContext(
  { id, balance }: { id: number; balance: BillBalance | null },
  edit: BillEditExpected | null | undefined,
  revisions: BillRevisions,
  unsent: boolean,
  {
    counterVisit,
    invoiceType,
  }: {
    counterVisit?: readonly [session: number, visit: number, revision: number];
    /** A table bill's invoice type: a change of it from Pay reads the amount again. */
    invoiceType?: "F1" | "F2";
  } = {},
): string {
  return JSON.stringify([
    id,
    balance?.status,
    balance?.outstanding,
    balance?.reserved,
    edit,
    revisions,
    unsent,
    counterVisit,
    invoiceType,
  ]);
}

interface QuoteRead {
  preview: AllocationPreview | null;
  refusal: PayDialog.PayRefusal | null;
  error?: unknown;
}

type QuoteArgs = [
  api: TillApi,
  billId: string,
  request: TablePayQuoteRequest,
  edit: BillEditExpected | null | undefined,
  revisions: BillRevisions,
  surface: PayingOrder["surface"],
  current?: () => boolean,
];

/** Reads `request`'s payment as asked, turning a refusal into what Pay shows of it. */
function quoteReader(
  ...[api, billId, request, edit, , surface, current = () => true]: QuoteArgs
): (asked: PayDialog.PayRequest) => Promise<QuoteRead> {
  const editForQuote = async () => {
    const { expectedEdit, readCounterEdit } = previewEdit(edit, { surface }, request.asked.choice);
    return readCounterEdit ? counterItemsEditFor(api, billId) : expectedEdit;
  };
  let checkedEdit: Promise<BillEditExpected | null> | undefined;
  return async (asked) => {
    try {
      checkedEdit ??= editForQuote();
      const paidEdit = await checkedEdit;
      return {
        preview: current() ? await previewPayment(api, billId, asked, paidEdit) : null,
        refusal: null,
      };
    } catch (error) {
      const refusal = itemsRefusal(refusalOf(error), asked.choice);
      const { dishes } = (error ?? {}) as { dishes?: MealEndUnservedDish[] };
      if (refusal.code === "bill.unserved_dishes" && Array.isArray(dishes) && dishes.length > 0) {
        refusal.text = reopenUnservedText(dishes);
      }
      const unread = refusal.code === "network" || refusal.code === "server.internal";
      return {
        preview: null,
        refusal: unread ? { code: "unread", unreachable: isBoxUnreachable(error) } : refusal,
        error,
      };
    }
  };
}

/** The amount the bill's way pays, asked without cash handed over. */
function withoutTender({ choice }: PayDialog.PayRequest): PayDialog.PayRequest {
  return {
    choice,
    pay:
      choice.kind === "contribution"
        ? { method: "cash", tendered: choice.amount }
        : { method: "card" },
  };
}

export async function readTablePayQuote(...args: QuoteArgs): Promise<TablePayQuote> {
  const [, , request, , revisions, surface] = args;
  const read = quoteReader(...args);
  const { asked, card, cash } = request;
  const checked = card ? await read(asked) : { preview: null, refusal: null };
  let cashPreview = cash ? checked.preview : null;
  let refusal = checked.refusal;
  // Pay for items' preview for a reader adds the reader payment's own refusals, which Cash may pass.
  const readerItems = asked.choice.kind === "items" && asked.card?.entry === "reader";
  if (
    cash &&
    (!card || (readerItems && refusal !== null) || refusal?.code === "bill.tip_not_allowed")
  ) {
    const answer = await read(withoutTender(asked));
    cashPreview = answer.preview;
    if (readerItems && refusal !== null && answer.refusal === null)
      refusal = { ...refusal, cashTakes: true };
    refusal ??= answer.refusal;
  }
  return {
    request,
    preview: checked.preview,
    cash: cashPreview,
    refusal,
    revisions: surface === "table" ? revisions : {},
  };
}

/** A read of `request` that came to nothing: no figures, and no refusal of its own to show. */
export function unreadQuote(
  request: TablePayQuoteRequest,
  revisions: BillRevisions = {},
): TablePayQuote {
  return { request, preview: null, cash: null, refusal: null, revisions };
}

/** The Cash screen's read of the cash chosen. Cash found short is read again without it, so the
 * screen can show the new amount to pay; any other refusal, that read's included, comes back as
 * `error`, with nothing in the quote. */
export async function readCashQuote(
  ...args: QuoteArgs
): Promise<{ quote: TablePayQuote; error?: unknown }> {
  const [, , request, , revisions, surface] = args;
  const read = quoteReader(...args);
  const quote = (answer: Omit<QuoteRead, "error">, cash = answer.preview): TablePayQuote => ({
    request,
    preview: answer.preview,
    cash,
    refusal: answer.refusal,
    revisions: surface === "table" ? revisions : {},
  });
  const unread = (error: unknown) => ({
    quote: unreadQuote(request, surface === "table" ? revisions : {}),
    error,
  });
  const tendered = await read(request.asked);
  if (!cashShort(tendered.refusal))
    return tendered.error === undefined ? { quote: quote(tendered) } : unread(tendered.error);
  const again = await read(withoutTender(request.asked));
  return again.error === undefined
    ? { quote: quote(tendered, again.preview) }
    : unread(again.error);
}

/** The check answered the figures `quote` shows for its way to pay, the cash figure for cash:
 * amount, tip, charge and change. */
export function sameAllocation(quote: TablePayQuote, b: AllocationPreview): boolean {
  const a = quote.request.asked.pay.method === "cash" ? quote.cash : quote.preview;
  return (
    a?.applied === b.applied && a.tip === b.tip && a.charged === b.charged && a.change === b.change
  );
}

/** The box prices a guest's share in the phones' split otherwise than the bill Pay last read. */
export function splitMoved(
  balance: BillBalance | null,
  { choice }: PayDialog.PayRequest,
  price: AllocationPreview | null,
): boolean {
  if (!balance?.split || choice.kind !== "share" || price === null) return false;
  const expected = equalShare(decimal(balance.outstanding), choice.shareOf);
  return compareDecimal(expected, decimal(price.applied)) !== 0;
}

export function replaceAllocation(quote: TablePayQuote, preview: AllocationPreview): TablePayQuote {
  return { ...quote, preview, cash: quote.cash === null ? null : preview };
}

/** Pay once the box has refused `asked` because the bill changed, on `preview`, the new amounts the
 * refusal carries. A card charged on another machine (`manualCard`) is not offered for confirmation
 * at them. */
export function afterChangedBill(
  now: BillPaying,
  asked: PayDialog.PayRequest,
  preview: AllocationPreview,
  manualCard: boolean,
): BillPaying {
  const fresh = paysOnNewBill(now.preview) ? itemsAllocatedFrom(preview) : preview;
  const quote = now.quote?.request.asked === asked ? now.quote : undefined;
  const confirms = quote === undefined && !manualCard;
  return {
    ...now,
    asked: confirms ? asked : null,
    preview: confirms ? fresh : null,
    quote: quote === undefined ? now.quote : replaceAllocation(quote, fresh),
    refusal: changedRefusal(manualCard),
    busy: false,
  };
}
