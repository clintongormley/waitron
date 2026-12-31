import type { CounterPlacementOptions } from "../screens/till-counter-placement.js";
import type { BillReaderStop } from "./bill-reader-stop.js";
import type { FailedReadView } from "./first-read.js";
import type { MergeInvoiceQuestion } from "./merge-invoice.js";
import type { OriginalDiscountsAsk } from "./original-discounts.js";
import type { BillEditConflictsPrompt } from "../widgets/bill-edit-conflicts-dialog.js";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { DeadEndAnswer } from "../api/drafts-api.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { SplitSelection, TableParty } from "../api/floor-api.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type {
  AdjustmentReason,
  AllocationPreview,
  BillBalance,
  BillPaymentView,
  BillRefundResult,
  ShownInvoice,
  Tender,
} from "../api/payments-api.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import type { StringKey } from "../i18n/strings.js";
import type { TillDestination } from "../navigation.js";
import type { ServeLinesDetail } from "../screens/table-service-details.js";
import type {
  ChangeLineDetail,
  MealEndShown,
  SplitTableDetail,
} from "../screens/till-table-order-screen.js";
import type { PayRefusal, PayTaken } from "../widgets/bill-pay-dialog.js";
import type { ShownPayRequest } from "../widgets/bill-pay-confirmation.js";
import type { CancelCreditDone, CancelCreditRefusal } from "../widgets/cancel-credit-dialog.js";
import type { RepaidPart } from "../widgets/payment-taken.js";
import type { SeatedRead } from "../widgets/table-targets.js";
import type { AgreedTip } from "./agreed-tip.js";
import type {
  Confirmation,
  DialogRefusal,
  RefundAsk,
  RefundReceiptAnswer,
  Submission,
} from "./bill-payment.js";
import type { BillComposition, Sent } from "./bill-windows.js";
import type { CounterError } from "./counter-error.js";
import type { PaidPayment } from "./paid-payment.js";
import type { DraftSync } from "./draft-sync.js";
import type { PaidDishes, PaidItems } from "./items-paid.js";
import type { PayingOrder } from "./table-pay-quote.js";
import type { AllergyPatch, PartyAllergyRead } from "@waitron/module";
import type { Dining } from "@waitron/shared";

export type EditDeadEnds = {
  attempted?: boolean;
  answer: DeadEndAnswer;
  change: ChangeLineDetail;
  composition: BillComposition;
  orderId: string;
  visit: number;
  stationId?: string;
};

export type Screen = "lock" | "counter" | "floor" | "station";

export type SettlementDocument = {
  surface: "counter" | "table";
  cashChange: string | null;
  earlierCards?: import("./pending-card-watch.js").EarlierCards;
  cashTendered?: string;
  paid?: PaidPayment | null;
  slipPaymentId?: string;
  /** Set when the document is a bill of items paid from a table bill: the bill shown at close. */
  returnTo?: string;
  items?: PaidItems;
  /** Set when the document is not the basket's order, so closing it leaves the basket. */
  keepsBasket?: true;
  /** What a refund or a close did, why the document due with it was not delivered, and what prints
   * it: on the printer named, or for a close (`closed`) on the one picked in the window. */
  undelivered?: {
    refunded: string;
    bookingSaleId?: string;
    why: string;
    print?: { on?: string; send(printerId?: string): Promise<void> };
    closed?: "unassigned" | "unsent";
    /** Set when a close's document is the correction of the receipt or invoice the window shows, or
     * another copy of it: how the first one went does not count. */
    correction?: true;
  };
  /** Set when the document follows a payment from Find a bill's window. */
  found?: true;
};

export type SettlementNext = string | { way: "items" | "whole" } | null;

export type PaidTicketContext = Pick<SettlementDocument, "slipPaymentId" | "returnTo" | "items"> & {
  balance?: BillBalance;
  paidOn?: string;
  reader?: string;
};

export type Drill = {
  kind: "table-order" | "ticket" | TillDestination;
  fromFloorChooser?: boolean;
  kitchenStationId?: string;
};

export type RefreshList = "held" | "waiting";

export interface SplitRefusalReads {
  partyId: string;
  /** The runs of reads under way, which a refusal and the panel it reopens can both have. */
  running: number;
  /** A refusal saying the table was reloaded is waiting on the read that brings the panel's rows. */
  rowsOwed: boolean;
  ended: AbortController;
}

/** How reading an adjusted order again ended. */
export type Reread = "read" | "unread" | "gone";

export interface RefreshRetry {
  /** What the retry notice says: what the write before the failed refresh achieved, or, when no write
   * came before it, only that the list could not refresh. */
  messageKey: StringKey;
  failures: number;
  secondsLeft: number;
  inFlight: boolean;
}

export interface TableAllergyRead {
  api: TillApi;
  partyId: string;
  billId: string | undefined;
  session: number;
  visit: number;
  current: () => boolean;
  controller?: AbortController;
  timer?: ReturnType<typeof setTimeout>;
  live?: { stop(): void };
}

export interface PreparedTableAllergy {
  patch?: AllergyPatch;
  revision: number;
  key: string;
  current: () => boolean;
  api: TillApi;
  /** The party's allergies as last read, a review in the dialog included. */
  read: () => PartyAllergyRead | undefined;
}

/** A draft opened for the order: `sync` is undefined for an order with no party, and `read` false
 * when its read failed. Undefined when the operator session it was opened in has ended. */
export type OpenedDraft = { sync: DraftSync | undefined; read: boolean } | undefined;

export interface AskedBill {
  api: TillApi;
  expectedEdit: BillEditExpected;
  revision: number;
  partyId: string;
  session: number;
}

/** A Print the bill send with no confirmed answer. The server replays its recorded answer for the
 * same id, person and `printAnyway`, so a press matching all three is sent under this id again.
 * `submissionId` is null once the server has said the id belongs to another request. */
export interface UnansweredPrint {
  submissionId: string | null;
  personId: string;
  printAnyway: boolean;
}

/** The press an answer of Print the bill belongs to. `number` orders presses by when they were made. */
export type MealEndPress = Pick<
  BillComposition,
  "api" | "session" | "sent" | "partyId" | "billId"
> & {
  number: number;
};

export type PressedBill = BillComposition & MealEndPress;

/** What a press of Print the bill was answered: words for the banner, or what the bill's panel
 * shows. A not-served list holds the party revision it describes: once the party moves past it, the
 * list is taken down, and Print anyway sends that revision, so the server refuses it for a table
 * changed since. */
export type MealEndSaid = { error: CounterError } | { shown: MealEndShown; revision?: number };

export type MealEndAnswer = { press: MealEndPress; said: MealEndSaid; seen: boolean };

export interface TableRelocation {
  source: BillComposition;
  destination: BillEditExpected[];
  expectedEdits: BillEditExpected[];
  target: SeatedRead;
}

export interface CounterRelocation {
  api: TillApi;
  session: number;
  generation: number;
  basket: string;
  orderId: string;
  tableId: string;
  target: SeatedRead;
  expectedEdits: BillEditExpected[];
  screen: Screen;
  tab: BuiltInScreen | undefined;
  drill: Drill | undefined;
}

export interface PresentedPaying {
  id: number;
  billId: string;
  visit: number;
  session: number;
  refusal: PayRefusal | null;
  /** Opened over Find a bill's window for its bill, rather than for the open table's. */
  found?: true;
}

export interface WholePayment {
  presented: boolean;
  /** The way the screen showed the bill; sent with an open bill's sale. */
  dining?: Dining;
  invoiced: boolean;
  outstanding: string;
  bill: BillLookupRow | null;
  tender: Tender;
  /** As `RetainedTender`'s: shown, never sent. */
  machineName?: string;
  expectedEdit: BillEditExpected | null;
  closeZeroOnReader?: true;
  shownInvoice: ShownInvoice;
}

export type CounterPaymentPlacement = Pick<
  CounterPlacementOptions,
  | "store"
  | "operatorSession"
  | "stage"
  | "say"
  | "setResult"
  | "showTicket"
  | "hasLeftCounterOrder"
  | "refreshListsAfterWrite"
>;

export interface BillPaymentInFlight {
  dialogId: number;
  shown: PendingBillPayment["shown"];
  checking: boolean;
  readerStop?: BillReaderStop;
}

export interface PendingBillPayment extends Submission<
  Confirmation & { shownInvoice: ShownInvoice }
> {
  onReceipt?: PayTaken["onReceipt"];
  pendingRefusal?: PayRefusal;
  readerName?: string;
  readerMakesSlip: boolean;
  dishes: PaidDishes;
  shown: {
    printed?: true;
    asked: ShownPayRequest;
    preview: AllocationPreview;
    expectedEdit: BillEditExpected | null;
  };
}

/** The card payments dialog `dialogId` sent that still need their outcomes shown. */
export interface PendingReread {
  dialogId: number;
  /** The bill read when it is not the dialog's: Pay for items' new bill. */
  billId?: string;
  pending: Map<string, PayTaken>;
  stop(): void;
  out: boolean;
  retry: boolean;
}

/** One confirm of the window asking before a deferred close: what it was sent with, and whether
 * the till is still where it was. */
export interface DeferredSend {
  api: TillApi;
  party: TableParty | null;
  sent: Sent;
  /** The same server and the same signed-in session. */
  same: () => boolean;
  /** As `same`, and the bill is still the one on screen. */
  live: () => boolean;
}

export interface BillRefunding extends PayingOrder {
  id: number;
  payId?: number;
  live?: {
    balance: BillBalance;
    current: () => boolean;
    cashReturned?: string;
    undelivered?: Extract<BillRefundResult["receipt"], { way: "listed" }>;
    /** Whose money made up `cashReturned`. */
    repaid?: RepaidPart[];
  };
  payment: BillPaymentView;
  /** An amount to offer as the part given back: the excess a refused move named. */
  suggested: string | null;
  /** The most the window offers back: what Finish table said the bill is now paid over. */
  most?: string;
  /** Opened from Finish table's sheet over the order, which would hide what the order says. */
  fromFinish?: true;
  terminal: boolean;
  asked: RefundAsk | null;
  receipt?: RefundReceiptAnswer;
  deliveryOptions?: InvoiceDeliveryOptions;
  deliveryRead?: { loading: boolean; failure?: FailedReadView; waiting?: boolean };
  refusal: DialogRefusal | null;
  busy: boolean;
  reasons: AdjustmentReason[] | null;
  reasonsLoading: boolean;
  reasonsFailure?: FailedReadView;
}

/** How a printed bill is paid once it is reopened, with the tip its guest agreed on the whole of it. */
export interface ReopenedPaymentWay {
  way: "share" | "contribution";
  agreed: AgreedTip | null;
}

export interface CancelCrediting {
  id: number;
  paymentWay?: ReopenedPaymentWay;
  /** The bill's revision when Pay asked; only Pay's question sends it. */
  revision?: number;
  partyId: string;
  workingOrderId: string;
  invoiceNumber: string | null;
  /** The legal name of the customer the bill's full invoice names; null on a receipt. */
  customer: string | null;
  refusal: CancelCreditRefusal | null;
  busy: boolean;
  done: CancelCreditDone | null;
  /** Set on a bill that reopens without a question; `approvers` once the box wants a PIN. */
  paid?: { revision: number; approvers?: StaffMember[]; error: ApproverRefusal | null };
}

export interface ServedCommand {
  api: TillApi;
  partyId: string;
  billId: string;
  visit: number;
  session: number;
  expiresAt: number;
  items: ServeLinesDetail["items"];
  names: string[];
}

export interface SplitSent {
  tableId: string;
  guestCounts: SplitTableDetail["guestCounts"];
  prompt: object | undefined;
  selection: SplitSelection;
}

export interface OwnBillsHold {
  take: () => void;
  release: () => void;
}

export type BillQuestion =
  | {
      kind: "merge" | "move";
      question: MergeInvoiceQuestion;
      answer: (keep: "into" | "from") => Promise<void>;
    }
  | OriginalDiscountsAsk;

export type ActiveBillEditConflict = BillEditConflictsPrompt & { current: () => boolean };
