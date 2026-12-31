import type { RecipientIdentifierType } from "@waitron/country";
import type {
  HardwareUnit,
  OptionSnapshot,
  ReceiptPresentation,
  ReceiptElement,
  Dining,
} from "@waitron/shared";
import type { StaffMember } from "./device-session-api.js";
import type { InvoiceIdentity } from "./floor-api.js";
import type { BillEditState } from "./order-types.js";
import type {
  CloseWithoutPayingRequest,
  CloseWithoutPayingResult,
  CloseWithoutPayingView,
} from "./close-without-paying-types.js";
import type { StoredInvoice } from "../state/held-invoice.js";
import type { InvoiceEvidence } from "./invoice-evidence.js";
import type { ItemsInvoice } from "./item-payment-types.js";
import type {
  ItemPaymentAsk,
  ItemPaymentBill,
  ItemPaymentPreview,
  ItemPaymentRequest,
  ItemPaymentResult,
} from "./item-payment-types.js";
import { KitchenApi } from "./kitchen-api.js";
import type { BillEditExpected } from "./order-types.js";
import type { TillRequest, ReadOptions } from "./till-request.js";

/** One VAT band on a ticket: a rate and its taxable base + tax, as decimal strings. */
export interface VatBreakdownEntry {
  rate: string;
  base: string;
  tax: string;
}
type ApproverRight =
  | "adjustment.approve"
  | "payment.take"
  | "sale.refund"
  | "sale.rectify"
  | "sale.void"
  | "node.manage"
  | "order.custom_item";
/** The party a bill belongs to, at its revision after a void or line edit on the bill; null for a
 * bill with no party. */
export type BillParty = { id: string; revision: number } | null;

export type AdjustmentAction = "cancel" | "comp" | "discount_percent" | "discount_amount";
/** A person's role, lowest first. */
export type PersonRole = "staff" | "supervisor" | "manager" | "admin";
/** One reason from `GET /api/adjustment-reasons`. */
export interface AdjustmentReason {
  id: string;
  name: string;
  kind: "void" | "comp";
  /** The actions the reason may be used for. */
  actions: AdjustmentAction[];
  noteRequired: boolean;
  maxPercentBp: number | null;
  maxAmount: string | null;
  startsFinishTable?: boolean;
}

export type AdjustmentApproval =
  | {
      by: "limit";
      permission: "adjustment.approve";
      limit: { kind: "reason" | "bill"; amount: string | null; percentBp: number | null };
    }
  | { by: "served"; permission: "adjustment.approve" };
/** An adjustment of one bill, as a preview and an apply share it. `lineId` names the dish or the
 * extra; null is a discount on the whole bill. `quantity` absent covers the whole line; an extra is
 * taken only whole. */
export interface AdjustmentAsk {
  expectedEdit: BillEditExpected | null;
  /** The bill's revision as the till last read it. */
  expectedRevision: number;
  lineId: string | null;
  /** Every portion line of a row the till shows as one, or that row's lines of one extra product
   * (plan D31, D34); `lineId` among them. */
  lineIds?: string[];
  reasonId: string;
  action: AdjustmentAction;
  quantity?: string;
  percentBp?: number;
  /** A money string, such as "2.50". */
  amount?: string;
  note: string | null;
  /** The pending discount this one replaces. */
  replacesDiscountId?: string;
}
/** An adjustment to apply: made once per person's confirmation, and sent again unchanged only when
 * a request got no answer. `approver` is someone the preview's `needsApproval` admits. */
export interface AdjustmentCommand extends AdjustmentAsk {
  submissionId: string;
  approver?: { personId: string; pin: string };
}
/** What an adjustment would do, read before it is confirmed. `reduction` is what the bill actually
 * loses, which can differ from the discount asked for when a line cannot take its share in whole
 * cents per unit. */
export interface AdjustmentPreview {
  reduction: string;
  nominalValue: string;
  /** Whose PIN it needs, or null when the operator may apply it alone. */
  needsApproval: AdjustmentApproval | null;
  /** The bill's total now and once applied: a set menu worked out again can make the change
   * differ from `reduction`. */
  billTotal: { before: string; after: string };
  lines: {
    lineId: string;
    lineNo: number;
    reduction: string;
    rows: { quantity: string; unitGross: string }[];
  }[];
  /** The set menu's comp or discount this one replaces; absent when there is none. */
  replaces?: {
    action: Exclude<AdjustmentAction, "cancel">;
    percentBp: number | null;
    amount: string;
  };
  /** The other held discounts it takes past their limits, as the box's refusal would name them:
   * each reason once, by one of its discounts, and the bill's limit when passed. */
  pastLimits?: {
    discounts?: { discountId: string; reasonId: string; takes: string; over: string | null }[];
    billLimit?: string;
  };
}
/** A cash tender: the full amount the operator keyed in (the server computes the change). `owed`,
 * here and on {@link CardTender}, is the amount still owed the operator was shown: for a bill that
 * then owes another amount, or is no longer placed, nothing is recorded and the client refuses
 * `bill.allocation_changed`, unless an earlier send of its own got no answer and may have settled
 * it. */
export interface CashTender {
  method: "cash";
  amount: string;
  owed?: string;
}
export interface OutsideCardDetails {
  externalProvider?: "connected_account" | "other";
  externalMachine?: string;
}

/**
 * A manual card tender, charged on the standalone bank terminal. `amount` is what is still owed
 * (never over-tendered, so no change); `externalRef` is the terminal's optional operation number.
 */
export interface CardTender extends OutsideCardDetails {
  method: "card";
  amount: string;
  owed?: string;
  addedTip?: string;
  externalRef?: string;
  otherCardMachineId?: string;
}
/** A cash or hand-keyed card tender. */
export type Tender = CashTender | CardTender;
/**
 * One line of the FILED composition the receipt identifies (RD 1619/2012 art. 7.1.e): `descriptions`
 * in the invoice locale, the display `quantity`, and the GROSS line total. The receipt renders THESE,
 * never the client basket, so the printed line list cannot diverge from the invoice.
 */
export interface TillSaleLine {
  /** F1 figures read from the filed sale line; unitPrice is per priceQuantity, base is the line total. */
  net?: { unitPrice: string; priceQuantity: string; base: string; rate: string; tax?: string };
  /** The dish's frozen answers to its options lists; absent on a line that answered none and on
   *  every child line. The six names per answer are the server's, copied by value. */
  optionSnapshots?: OptionSnapshot[];
  descriptions: Record<string, string>;
  /** Unit values frozen with the filed line; null for a modifier child. */
  unitName?: Record<string, string> | null;
  hardwareUnit?: HardwareUnit;
  unitPrecision?: number | null;
  /** Presentation marker derived from the working line's stored unit identity. */
  soldInEach?: true;
  quantity: string;
  gross: string;
  /** The line's total before a comp or a discount changed it; present only when that differs from
   *  `gross`. */
  listGross?: string;
  /** The comps and discounts shown beneath this row's dish; absent when there are none. */
  adjustments?: ReceiptAdjustment[];
  /** The `lineNo` of this row's PARENT dish when it is a CHILD modifier line, else null/absent.
   *  Presentation only — never hashed, never a fiscal figure. */
  parentLineNo?: number | null;
  /** On a line taking an advance off this invoice: the advance's number and its issue day
   *  (`YYYY-MM-DD`, the venue's zone). */
  advance?: { invoiceNumber: string; issuedOn: string };
}
/** An amount a comp or a discount took off; `amount` is positive, as a decimal string. */
export interface ReceiptAdjustment {
  /** `comp`: a full comp, printed as the discount word with 100%. */
  kind: "comp" | "discount";
  percentBp?: number;
  amount: string;
}
/**
 * How a filed sale was paid, read back from the committed rows: `unpaid` is an invoice issued before
 * collection, `deferred` a bill closed as a deferred payment, `cash` carries the change, and
 * `card` the whole charge (`charged` = total + tip), the `tip` ("0.00" when none) and the operator
 * `reference` (null for an integrated capture).
 */
export type TenderBlock =
  | { method: "other" }
  | { method: "unpaid" }
  | { method: "deferred" }
  | { method: "cash"; change: string }
  | {
      method: "card";
      charged: string;
      tip: string;
      reference: string | null;
      externalProvider?: "connected_account" | "other";
      externalMachine?: string;
    };
/** The table's bill that took a part payment off, by its receipt's or full invoice's number. */
export interface TakenOffBy {
  saleId: string;
  invoiceNumber: string;
}
/** A part payment's own ticket, as printed: its local issue day is `YYYY-MM-DD`. */
export interface AdvanceTicket {
  invoiceNumber: string;
  kind: "ticket" | "full";
  issuedOn: string;
  total: string;
  vatBreakdown: VatBreakdownEntry[];
}
/** A ticket as the ticket view reads it. */
export interface TransactionReceipt extends TillSaleResult {
  workingOrderId?: string;
  /** On a correction, the bill it corrects. */
  billId?: string;
  /** The person who issued it, or who closed the reopened bill it corrects; absent when neither is
   * recorded. */
  issuedBy?: string;
  closedByBox?: true;
  /** On a part payment's ticket, the table's bill that took it off; absent on any other ticket
   * and on a corrective. Shown on screen only. */
  takenOffBy?: TakenOffBy;
}
/** The recorded ticket carried by payment answers and receipt reads. */
export interface TillSaleResult extends ReceiptPresentation {
  restoredCard?: { ref: string; advanceSaleId?: string };
  /** The payment returned by this action. Ticket reads have no payment from the current action. */
  payment?: BillPaymentView;
  settledBalance?: BillBalance;
  slipPaymentId?: string;
  receiptPreview?: readonly ReceiptElement[];
  simulatedCardPayment?: boolean;
  /** The newest version (`latestVersionIdSql`) of the invoice the sale now stands for, when that is
   * not the sale itself: of the full invoice it was made into or moved to, else of its own full
   * invoice once restated or replaced. Absent while there is none. */
  newestVersion?: { saleId: string; number: string };
  invoiceEvidence?: InvoiceEvidence;
  issuedOffsetMinutes?: number;
  invoiceType?: "F1" | "F2" | "R1" | "R4" | "R5";
  /** The day of the sale (`YYYY-MM-DD`) when it is not its issue day. */
  saleDay?: string;
  /** On a corrective Find a bill lists as a cancellation, as the ticket read
   * (`GET /api/transactions/:saleId/receipt`) says. Shown on
   * screen only. */
  cancellation?: true;
  /** On a bill payment's receipt recorded as not delivered or whose email failed or may have
   * arrived, or a correction or credit of a receipt with a recorded delivery or a print that gave
   * up, as the ticket read says: its delivery reads answer. Shown on screen only. */
  deliveryTracked?: true;
  /** On a corrective invoice (R1, R4, R5), the version it corrects; `inFull` when it replaces it
   * whole, with its change as `rectificationAmount`; `replacement` only on a Q37 replacement. */
  corrects?: {
    invoiceNumber: string;
    issuedAt: string;
    issuedOffsetMinutes?: number;
    inFull?: true;
    rectificationAmount?: string;
    replacement?: true;
  };
  /** On a full invoice made from a receipt, what stood for the receipt when it was issued. */
  replaces?: {
    invoiceNumber: string;
    issuedAt: string;
    issuedOffsetMinutes?: number;
  };
  /** On the credit cancelling a receipt made into a full invoice, what stood for the receipt then. */
  credits?: {
    invoiceNumber: string;
    issuedAt: string;
    issuedOffsetMinutes?: number;
  };
  recipient?: {
    taxId: string;
    legalName: string;
    countryCode: string;
    address: string;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  };
  /** Issuer identity stored with the filed invoice; immediate issuance responses may omit it. */
  issuer?: { venueName: string; nif: string; domicile?: string };
  receiptHeader?: { tradingName: string; printTradingName: boolean };
  /** The table/operator label and venue order number printed on every document as its grouping key. */
  orderLabel: string | null;
  orderNumber: number;
  /** The order was taken away; absent when it was eaten here. */
  takeAway?: true;
  invoiceNumber: string;
  issuedAt: string;
  total: string;
  vatBreakdown: VatBreakdownEntry[];
  /** The filed line list. */
  lines: TillSaleLine[];
  /** Discounts on the whole bill, shown after the goods; absent when there are none. */
  billAdjustments?: ReceiptAdjustment[];
  /** A restatement's corrected bill: by rate, what its versions filed less their rows naming a line,
   * the dishes they added and what they took off those dishes, with its base and VAT; absent when
   * there is none. */
  reductions?: { rate: string; gross: string; base: string; tax: string }[];
  /** The FIRST payment only when the bill was paid in parts; `payments` then lists them all. */
  tender: TenderBlock;
  /** Every bill payment the sale was paid with, or, while it is unpaid, received so far. */
  payments?: BillTenderLine[];
  qr: string;
  /** The fiscal backend's words around the QR; present only beside a non-empty `qr`. */
  qrText?: { caption: string; legend: string };
  /** The language the sale was filed in. */
  locale?: string;
  /** The language the dish names are looked up by; absent reads as {@link locale}. */
  namesLocale?: string;
}
/**
 * One payment of a bill paid in parts, as the invoice lists it. `change` is what the payment handed
 * back when it was taken. A card's `amount` is its charge less what was refunded of it.
 */
export type BillTenderLine = (
  | { method: "cash"; amount: string; tip: string; tendered: string; change: string }
  | ({ method: "card"; amount: string; tip: string; reference: string | null } & OutsideCardDetails)
) & { refunds: BillTenderRefund[] };
/** A completed refund of a bill payment before its invoice, oldest first. */
export interface BillTenderRefund {
  amount: string;
  tip: string;
}
/** What a bill payment asks for, before the operator has seen its allocation. */
export interface BillPaymentAsk {
  expectedEdit: BillEditExpected | null;
  dining?: Dining;
  kind: "contribution" | "share";
  /** `contribution` only. */
  amount?: string;
  /** `share` only: how many people are still to pay. The server works out the share. */
  shareOf?: number;
  method: "cash" | "card";
  /** Cash only: the money handed over. */
  tendered?: string;
  /** Card only: what is charged above what is due. */
  addedTip?: string;
}
/**
 * A bill payment as taken: the ask, the `applied` and `tip` the operator was shown, and its retry
 * key. A card is `manual` (charged on a terminal the till does not drive, with its optional operation
 * number) or `reader`.
 */
/** The invoice the till showed for the bill: null a receipt, else the full invoice's customer. The
 * box refuses `invoice.choice_changed` when the bill's own differs. */
export type ShownInvoice = InvoiceIdentity | null;
export interface BillPaymentRequest extends BillPaymentAsk, OutsideCardDetails {
  submissionId: string;
  shownInvoice: ShownInvoice;
  applied: string;
  tip: string;
  entry?: "manual" | "reader";
  externalRef?: string;
  otherCardMachineId?: string;
  readerId?: string;
  /** The practice simulator only. */
  simulationOutcome?: "captured" | "declined" | "attempting";
  receiptLanguage?: string;
  /** The payer wants their own receipt for this amount. */
  ownReceipt?: true;
  /** That receipt's own choice; absent, the box copies the bill's. */
  invoice?: ItemsInvoice;
}
/** How one payment splits between the bill, change and tip. */
export interface AllocationPreview {
  kind: "allocated";
  applied: string;
  tip: string;
  /** Cash only. */
  change: string | null;
  /** Card only: what the card is charged. */
  charged: string | null;
  /** Pay for items only: the chosen items' price. */
  total?: string;
  /** Pay for items only: the checked prices and grouping of the chosen items. */
  itemsBill?: ItemPaymentBill;
}

export interface BillRefundView {
  superseded?: true;
  countedBy?: string;
  countedAt?: string;
  recordedBy?: string;
  recordedAt?: string;
  sentAt?: string;
  boxTime?: string;
  provider?: string;
  lastLookupAt?: string;
  lastLookupAnswer?: "none" | "pending" | "ambiguous" | "unreachable" | null;
  forBill?: true;
  by?: string;
  keptTipAmount?: string;
  /** How it went back, where that is not how the payment was made. */
  method?: "cash" | "card" | "outside_waitron";
  refusalReason?: "provider_balance_unavailable";
  id: string;
  paymentId: string;
  submissionId: string;
  appliedAmount: string;
  tipAmount: string;
  reason: string;
  note?: string;
  state: "pending" | "completed" | "failed";
  createdAt: string;
  completedAt: string | null;
  returned?: string;
}

export interface BillPaymentView extends OutsideCardDetails {
  fromTip?: true;
  by?: string;
  keptTip?: string;
  canChoose?: true;
  readerChoice?: "count-paid" | "replace";
  readerCheckedAt?: string;
  externalRef?: string;
  cardLast4?: string;
  /** It paid an advance, whose own ticket is the sale `saleId`; `left` and `tipLeft` are what
   * that ticket's corrections have not given back. */
  hasTicket?: true;
  saleId?: string;
  /** Once that ticket was made a full invoice: the invoice's sale, which `ticket` shows and
   * Refund opens; the money stays on `saleId`. */
  fullInvoiceSaleId?: string;
  ticket?: AdvanceTicket;
  /** The bill's invoice that took the advance off, once issued; never a corrective of it. */
  takenOffBy?: TakenOffBy;
  left?: string;
  tipLeft?: string;
  /** What plain refunds, no leg of a correction, gave back from the advance's ticket; `left`
   * still counts it. */
  givenBack?: string;
  id: string;
  submissionId: string;
  kind: "contribution" | "share";
  shareOf: number | null;
  method: "cash" | "card" | "booking_advance";
  /** Cash that entered no drawer and no waiter's float. */
  uncountedCash?: true;
  /** Who made a booking's payment. One without an invoice's customer is named only by
   * `getBillBalance`. */
  payer?: string;
  stopRequested?: true;
  entry: "manual" | "reader" | "online" | null;
  applied: string;
  held?: string;
  tip: string;
  tendered: string | null;
  /** Cash only: handed back when the payment was taken. */
  change: string | null;
  state: "pending" | "received" | "failed" | "declined";
  createdAt: string;
  receivedAt: string | null;
  /** What a refund of it to its card and one in cash need; absent for a booking's payment. */
  refundNeeds?: {
    toCard?: "payment.take" | "sale.refund";
    inCash: "payment.take" | "sale.refund";
    tipInCash?: "payment.take" | "sale.refund";
  };
  /** Its refunds, those given back from the tender it became included. */
  refunds: BillRefundView[];
  /** What is left of it to refund. The box always sends this and the two below; optional only so
   * the many test balances need not name them. */
  refundable?: { applied: string; tip: string };
  /** Its tip left, and its applied money left up to what the bill is overpaid. */
  refundableWithoutOwing?: string;
  move?:
    | { allowed: true }
    | { refusal: "bill.payment_settled" | "bill.refund_in_progress" | "bill.advance_not_moved" };
}

export interface BillUnsent {
  billId: string;
}

export interface CaptureWarning {
  requestedAmount: string;
  reportedAmount: string;
}

export interface KeepAsTipAsk {
  overpaid: string;
}

export interface RefundDestination {
  method: "cash" | "card" | "outside_waitron";
  paymentId?: string;
  shares?: { paymentId: string; amount: string }[];
  maximum: string;
  available: boolean;
  reason: { code: string } | null;
}

/** An equal split guests started on their phones: how many people are still to pay and how many are
 * paid for, and each remaining person's share and part of the tip in turn. */
export interface GuestSplit {
  left: number;
  paid: number;
  shares: string[];
  tips: string[];
  /** What the guests chose, `amount` being the whole split's; null with no tip or tips off. */
  tip: { percent: number } | { amount: string } | null;
}

export interface BillBalance {
  split?: GuestSplit;
  alreadyRefunded?: string;
  timeZone?: string;
  tipAvailable?: string;
  tipToUse?: string;
  tipsUsed?: { id: string; at: string; by: string; amount: string }[];
  keeps?: { by: string; at: string; amount: string }[];
  refundDestinations?: { overpaid: RefundDestination[]; keptTip: RefundDestination[] };
  captureWarning?: CaptureWarning;
  workingOrderId: string;
  /** The bill's revision, read with these figures: the one its lines are read at. */
  revision: number;
  /** Hand-over at Counter or the end of service at a table. */
  collectedAt?: string;
  /** The sale the bill issued; absent while it has none. */
  saleId?: string;
  /** That sale was made a full invoice, or reissued by Change customer. */
  reissued?: true;
  dayClosed?: true;
  status: "open" | "placed" | "settled" | "abandoned";
  /** A cancelled bill that has not ended yet. */
  cancelled?: true;
  total: string;
  /** The net applied of the received payments; on a settled or reopened bill, the total less what
   * it owes. */
  received: string;
  /** The applied amount of the pending payments. */
  reserved: string;
  /** The total less received and reserved, negative when overpaid; zero once the bill is
   * abandoned. */
  outstanding: string;
  /** All the bill is overpaid, `overpaidInAdvances` included; zero on an abandoned bill.
   * Optional only so the many test balances need not name it; absent reads as zero. */
  overpaid?: string;
  overpaidInAdvances?: string;
  keepAsTip?: string;
  /** The net tips of the received payments. */
  tips: string;
  payments: BillPaymentView[];
  /** Present on a finished bill that owes, once the payment check has found a refund on it: the
   * edit state (null for a bill at no table) and the invoice its payment names. */
  payAgain?: { edit: BillEditState | null; invoice: StoredInvoice };
  /** On an open bill, or a sent Counter order with no receipt: the bill its chosen items moved to
   * while a card payment of theirs is pending. */
  beingPaidOn?: { billId: string; billNumber: number | null };
  /** Booking payments this bill could take off, the ones at its party's tables first. */
  bookingPaymentsWaiting?: WaitingBookingPayment[];
}

/** A booking's payment Pay lists while no bill has taken it off. */
export interface WaitingBookingPayment {
  saleId: string;
  invoiceNumber: string;
  kind: "ticket" | "full";
  payer: string;
  /** `YYYY-MM-DD`. */
  bookingDate: string;
  partySize: number;
  left: string;
  atThisTable: boolean;
}

export type BillReaderStopOutcome = "requested" | "unavailable" | "refused" | "unknown";

export interface BillPaymentResult {
  failureReason?: string;
  /** A reader card's own answer is `declined`, `timeout` (still pending) or `network_unavailable`
   * (failed, nothing charged); a resend answers the state it finds. */
  outcome: "received" | "pending" | "failed" | "declined" | "timeout" | "network_unavailable";
  payment: BillPaymentView;
  balance: BillBalance;
  /** Present when the bill is invoiced: by this payment, or, on a resend, since. */
  invoice?: TillSaleResult;
}
/** Money to give back from one bill payment. `override` is a holder of the refund permission;
 * `manualConfirmed` says staff has already refunded a hand-keyed card on its terminal. */
export interface BillRefundRequest {
  split?: true;
  drawer?: string;
  submissionId: string;
  appliedAmount: string;
  tipAmount: string;
  reason: string;
  overpaid?: true;
  keptTip?: true;
  override?: { personId: string; pin: string };
  manualConfirmed?: boolean;
  cashInstead?: true;
  /** Money given back without a till; Waitron only records it. */
  outside?: true;
  outsideNote?: string;
  /** How the corrected receipt goes; absent leaves it to the box. */
  receipt?: RefundReceiptChoice;
}
export type RefundReceiptChoice = { medium: "print" } | { medium: "email"; recipient: string };

/** The correction 0.00 filed when it closed a reopened bill. */
export type ClosingCorrection = {
  saleId: string;
  fullInvoice: boolean;
  /** Issued to a new customer, correcting nothing. */
  files?: "new";
  /** `listed` is under Alerts. */
  way?: "printed" | "emailed" | "listed";
  recipient?: string;
};
/** The bill's receipt, which `correction` can be later than. */
export type ZeroCloseResult = TillSaleResult & { correction?: ClosingCorrection };

export interface BillRefundResult {
  refund: BillRefundView;
  balance: BillBalance;
  /** What the box did with the document this refund issued; `listed` is under Alerts, with the
   * sale of a correction. */
  receipt?:
    { way: "emailed"; recipient: string } | { way: "printed" } | { way: "listed"; saleId?: string };
  /** This refund had already ended, completed or failed, before this send of the same press; false
   * when this send carried on a pending one. Always true from `refundIn`, even for a pending one. */
  replayed: boolean;
}
/** The till's Pay result, mapped from the bill payment response. */
export type PayOutcome = (
  | { outcome: "captured"; ticket: TillSaleResult; settledBalance?: BillBalance }
  | { outcome: "partial"; balance: BillBalance; slipPaymentId?: string }
  /** `owedChanged`: the bill now owes another amount than Pay sent. */
  | { outcome: "declined"; failureReason?: string; owedChanged?: true }
  /** `pending`: the box said only that the payment is unresolved, not that the reader was silent. */
  | { outcome: "timeout"; pending?: true }
  | { outcome: "network_unavailable"; owedChanged?: true }
) & { captureWarning?: CaptureWarning };

export class PaymentsApi extends KitchenApi {
  #mayRequestReceipt?: () => boolean;

  setReceiptCapability(source: () => boolean): void {
    this.#mayRequestReceipt = source;
  }

  protected paymentBody<T extends object>(request: T) {
    return this.#mayRequestReceipt?.() === false ? { ...request, noReceiptRequest: true } : request;
  }

  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  /** `reader`: nothing was queued, as the payment's card reader is set to print its own slip. */
  printPaymentSlip(orderId: string, paymentId: string): Promise<{ slip: "queued" | "reader" }> {
    return this.#request(`/api/working-orders/${orderId}/payment-slip`, "POST", { paymentId });
  }
  /** Who may approve a bill refund → `GET /api/refund-authorizers`: the active holders of
   * `sale.refund`, by id and name. */
  listRefundAuthorizers(options: ReadOptions = {}): Promise<StaffMember[]> {
    return this.#request<StaffMember[]>(
      "/api/refund-authorizers",
      "GET",
      undefined,
      options.signal,
    );
  }
  /** The reasons a cancel, a give-away or a discount can be made under →
   * `GET /api/adjustment-reasons`. */
  listAdjustmentReasons(): Promise<AdjustmentReason[]> {
    return this.#request<AdjustmentReason[]>("/api/adjustment-reasons", "GET");
  }
  /** The active people holding every one of `permission`. */
  listApprovers(
    permission: ApproverRight | readonly ApproverRight[],
    options: ReadOptions = {},
  ): Promise<StaffMember[]> {
    const rights = typeof permission === "string" ? [permission] : permission;
    return this.#request<StaffMember[]>(
      `/api/adjustment-approvers?${rights.map((right) => `permission=${encodeURIComponent(right)}`).join("&")}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /** What an adjustment would take off the bill, and whether it needs approval, writing nothing →
   * `POST /api/working-orders/:orderId/adjustments/preview`. Refuses as the apply would, and
   * `working_order.out_of_date` when the bill changed since `expectedRevision`. */
  previewAdjustment(orderId: string, ask: AdjustmentAsk): Promise<AdjustmentPreview> {
    return this.#request(`/api/working-orders/${orderId}/adjustments/preview`, "POST", ask);
  }
  /** Cancels, gives away or discounts → `POST /api/working-orders/:orderId/adjustments`. Answers the
   * bill's new revision and its party. A resend with the same submission id is answered as the
   * first was. Refuses, among others, `working_order.out_of_date`, `adjustment.approval_required`
   * (naming `approval`), `pin.invalid` and the `adjustment.*` codes. */
  applyAdjustment(
    orderId: string,
    command: AdjustmentCommand,
    options: ReadOptions = {},
  ): Promise<{
    adjustmentIds: string[];
    revision: number;
    party: BillParty;
    invoice?: TillSaleResult;
  }> {
    return this.#request(
      `/api/working-orders/${orderId}/adjustments`,
      "POST",
      command,
      options.signal,
    );
  }
  /** Takes a pending discount off the bill →
   * `DELETE /api/working-orders/:orderId/discounts/:discountId`. A resend keeps `submissionId`,
   * so the box answers it as it answered the first. Refuses `adjustment.approval_required`, naming
   * `discounts`, when it would take another discount past its limit and `approver` is absent. */
  removeDiscount(
    orderId: string,
    discountId: string,
    observed: {
      expectedRevision: number;
      expectedEdit: BillEditExpected | null;
      submissionId: string;
      approver?: { personId: string; pin: string };
    },
    options: ReadOptions = {},
  ): Promise<{ revision: number; party: BillParty; invoice?: TillSaleResult }> {
    return this.#request(
      `/api/working-orders/${orderId}/discounts/${discountId}`,
      "DELETE",
      observed,
      options.signal,
    );
  }
  countBillRefund(
    billId: string,
    refundId: string,
    override?: BillRefundRequest["override"],
    options: ReadOptions = {},
  ): Promise<BillBalance> {
    return this.#request(
      `/api/working-orders/${billId}/refunds/${refundId}/count`,
      "POST",
      { override },
      options.signal,
    );
  }
  checkBillRefund(
    billId: string,
    refundId: string,
    options: ReadOptions = {},
  ): Promise<BillBalance> {
    return this.#request(
      `/api/working-orders/${billId}/refunds/${refundId}/check`,
      "POST",
      {},
      options.signal,
    );
  }
  /** The bill's total, what it has received and reserved, what it still owes, its payments and
   * the quantity of each line already paid → `GET /api/working-orders/:id/payments`. */
  getBillBalance(billId: string, options: ReadOptions = {}): Promise<BillBalance> {
    return this.#request(
      `/api/working-orders/${billId}/payments`,
      "GET",
      undefined,
      options.signal,
    );
  }
  attestRestoredCard(
    bill: string,
    id: string,
    body: {
      outcome: "received" | "failed";
      note: string;
      override: { personId: string; pin: string };
    },
  ): Promise<{
    outcome: "received" | "not_charged";
    invoiceNumber?: string;
    advanceSaleId?: string;
  }> {
    return this.#request(`/api/working-orders/${bill}/payments/${id}/attest`, "POST", body);
  }

  /** How a payment would split between the bill, change and tip, writing nothing →
   * `POST /api/working-orders/:id/payments/preview`. Refuses as the payment would. */
  previewBillPayment(
    billId: string,
    ask: BillPaymentAsk,
    options: ReadOptions = {},
  ): Promise<AllocationPreview> {
    return this.#request(
      `/api/working-orders/${billId}/payments/preview`,
      "POST",
      ask,
      options.signal,
    );
  }
  /**
   * Takes a payment against the bill → `POST /api/working-orders/:id/payments`. A resend with the
   * same submission id and body is answered as the first was. A reader card's decline is an answer,
   * not a refusal. Refuses, among others, `bill.allocation_changed` (carrying the fresh `preview`),
   * `bill.tip_not_allowed` (carrying `chargeable`), `bill.nothing_outstanding`,
   * `order.payment_in_flight`, `bill.refund_in_progress`, `working_order.not_open` and
   * `submission.id_reused`.
   */
  takeBillPayment(
    billId: string,
    request: BillPaymentRequest,
    options: ReadOptions = {},
  ): Promise<BillPaymentResult> {
    return this.#request(
      `/api/working-orders/${billId}/payments`,
      "POST",
      this.paymentBody(request),
      options.signal,
    );
  }
  /** What paying for the chosen items would take, leaving nothing behind →
   * `POST /api/working-orders/:id/item-payments/preview`. Refuses as the payment would. */
  previewItemPayment(
    billId: string,
    ask: ItemPaymentAsk,
    options: ReadOptions = {},
  ): Promise<ItemPaymentPreview> {
    return this.#request(
      `/api/working-orders/${billId}/item-payments/preview`,
      "POST",
      ask,
      options.signal,
    );
  }
  /** Moves the chosen items to a new bill and takes the payment there →
   * `POST /api/working-orders/:id/item-payments`. A reader card's Stop is keyed by this bill's id. */
  payForItems(
    billId: string,
    request: ItemPaymentRequest,
    options: ReadOptions = {},
  ): Promise<ItemPaymentResult> {
    return this.#request(
      `/api/working-orders/${billId}/item-payments`,
      "POST",
      this.paymentBody(request),
      options.signal,
    );
  }
  /** Changes who is still to pay in the phones' split; the answer has no `split` once it has ended →
   * `POST /api/working-orders/:id/guest-split`. */
  changeGuestSplit(
    billId: string,
    submissionId: string,
    { people, paid }: { people: number; paid: number },
    options: ReadOptions = {},
  ): Promise<BillBalance> {
    return this.#request(
      `/api/working-orders/${billId}/guest-split`,
      "POST",
      { submissionId, people, paid },
      options.signal,
    );
  }
  useTip(
    billId: string,
    request: import("@waitron/ui").TipUseRequest &
      Pick<BillPaymentRequest, "expectedEdit" | "shownInvoice" | "receiptLanguage">,
    options: ReadOptions = {},
  ): Promise<BillPaymentResult> {
    return this.#request(
      `/api/working-orders/${billId}/use-tip`,
      "POST",
      this.paymentBody(request),
      options.signal,
    );
  }
  keepOverpaidAsTip(
    billId: string,
    submissionId: string,
    ask: KeepAsTipAsk,
    options: ReadOptions = {},
  ): Promise<BillBalance> {
    return this.#request(
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      "POST",
      { submissionId, overpaid: ask.overpaid },
      options.signal,
    );
  }
  /** Takes a booking's payment off the bill → `POST /api/working-orders/:id/booking-payments`. */
  takeOffBookingPayment(
    billId: string,
    submissionId: string,
    advanceSaleId: string,
    options: ReadOptions = {},
  ): Promise<BillBalance> {
    return this.#request(
      `/api/working-orders/${billId}/booking-payments`,
      "POST",
      { submissionId, advanceSaleId },
      options.signal,
    );
  }
  async checkBillReaderPayment(
    billId: string,
    submissionId: string,
    options: ReadOptions & {
      closeIfMissing?: boolean;
      choice?: BillPaymentView["readerChoice"];
    } = {},
  ): Promise<(BillPaymentResult & { paidOn?: string; sourceBalance?: BillBalance }) | undefined> {
    const checked = await this.#request<{ outcome?: string; billId?: string; sourceId?: string }>(
      `/api/working-orders/${billId}/payments/${encodeURIComponent(submissionId)}/${options.choice ?? "check"}`,
      "POST",
      options.closeIfMissing ? { closeIfMissing: true } : undefined,
      options.signal,
    );
    if (options.closeIfMissing && checked.outcome === "not_received")
      throw { code: "not_received" };
    if (checked.billId === undefined && !options.choice) return undefined;
    // Selected dishes can have moved to their own bill before the reply was lost.
    const balance = await this.getBillBalance(checked.billId ?? billId, options);
    const payment = balance.payments.find((row) => row.submissionId === submissionId);
    if (!payment) return undefined;
    const result = { outcome: payment.state, payment, balance };
    if (!checked.sourceId) return result;
    const sourceBalance = await this.getBillBalance(checked.sourceId, options);
    return { ...result, paidOn: checked.billId, sourceBalance };
  }

  cancelBillReaderPayment(
    billId: string,
    submissionId: string,
    options: ReadOptions = {},
  ): Promise<{ outcome: BillReaderStopOutcome }> {
    return this.#request(
      `/api/working-orders/${billId}/payments/${encodeURIComponent(submissionId)}/cancel`,
      "POST",
      undefined,
      options.signal,
    );
  }
  /** Gives money back from one payment of the bill →
   * `POST /api/working-orders/:id/payments/:paymentId/refunds`. Refuses, among others,
   * `authorization.not_permitted`, `pin.invalid`, `bill.refund_exceeds_payment`,
   * `bill.refund_in_progress` and `bill.refund_unsupported`; on a settled bill, also
   * `tender.refund_unavailable` when the tender the payment became cannot give this refund, as for
   * a part refund its card's provider cannot take. */
  refundBillPayment(
    billId: string,
    paymentId: string,
    request: BillRefundRequest,
    options: ReadOptions = {},
  ): Promise<BillRefundResult> {
    return this.#request(
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      "POST",
      request,
      options.signal,
    );
  }
  /** What closing the bill without payment would do, writing nothing →
   * `GET /api/bills/:id/close-without-paying`. */
  readCloseWithoutPaying(
    billId: string,
    options: ReadOptions = {},
  ): Promise<CloseWithoutPayingView> {
    return this.#request(
      `/api/bills/${billId}/close-without-paying`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /** Closes the bill without payment as the view `shown` described →
   * `POST /api/bills/:id/close-without-paying`. */
  closeWithoutPaying(
    billId: string,
    request: CloseWithoutPayingRequest,
    options: ReadOptions = {},
  ): Promise<CloseWithoutPayingResult> {
    return this.#request(
      `/api/bills/${billId}/close-without-paying`,
      "POST",
      request,
      options.signal,
    );
  }
}
