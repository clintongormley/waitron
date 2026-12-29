import type { HardwareUnit } from "@waitron/shared";
import type { InvoiceCorrectionView } from "./invoice-correction-types.js";
import type { InvoiceDeliveryAttempt, OriginalReceiptPrint } from "./invoice-delivery-api.js";

/** The code (and params) the write would answer for a choice, line or payment that must wait. */
export interface GiveBackWaitReason {
  code: string;
  params?: Record<string, unknown>;
}

export interface GiveBackAvailability {
  available: boolean;
  /** Null with `available: false` when there is simply nothing left to give back. */
  reason: GiveBackWaitReason | null;
}

export type GiveBackPurpose = "dishes" | "goodwill" | "extra";

export interface GiveBackLine extends GiveBackAvailability {
  id: string;
  descriptions: Record<string, string>;
  optionLabels?: string[];
  quantity: string;
  unitName?: Record<string, string>;
  hardwareUnit?: HardwareUnit;
  gross: string;
  /** A cancelled dish's line counts its priced extras' lines too, so it can exceed `gross`. */
  left: string;
  /** `waiting`: the part of `back` a card refund still waits on the card company for. */
  cancelled: { quantity: string; owed: string; back: string; waiting: string } | null;
  /** The cancels on this dish whose money is not all given back yet. */
  cancelIds: string[];
  /** The cancelled dish's line this priced extra's line is given back with; never ticked itself. */
  partOf: string | null;
  givenFree: boolean;
  /** This dish’s share of filed corrections, excluding cancellation refunds. */
  credited?: string;
  /** Exact amounts to add as portions are picked. */
  portionAmounts?: string[];
}

export interface GiveBackWay {
  /** `"cash"` is every cash payment together, `"outside_waitron"` a booking's payment given back by
   * some means Waitron has no part in; a card is its tender id. */
  way: string;
  last4: string | null;
  manual: boolean;
  moneyLeft: string;
  extraLeft: string;
  tipLeft?: string;
  pending: boolean;
  allowedHere: boolean;
  cashInstead?: GiveBackAvailability;
  reason: GiveBackWaitReason | null;
}

/** `GET /api/transactions/:saleId/give-back`. */
export interface GiveBackView {
  lines: GiveBackLine[];
  ways: GiveBackWay[];
  /** Every way's `extraLeft` together, a closed bill's overpayment counted once. */
  extraPaid: string;
  billExtra?: {
    pending: boolean;
    workingOrderId: string;
    held: string;
    /** A payment with its own receipt holds some of `overpaid`. */
    inAdvances?: boolean;
    overpaid: string;
    destinations: import("./payments-api.js").RefundDestination[];
  };
  underWay: InvoiceCorrectionView | null;
  /** The refunds this read counts; a press sends them back as `refundsSeen`. */
  refundIds: string[];
  choices: Record<GiveBackPurpose, GiveBackAvailability>;
  refundDestinations?: Record<
    GiveBackPurpose,
    (GiveBackAvailability & { way: string; maximum: string; tipLeft?: string })[]
  >;
}

export interface GiveBackRequest {
  purpose: GiveBackPurpose;
  /** The ticked lines, for `dishes` only. */
  lineIds?: string[];
  portionCounts?: Record<string, number>;
  allocation?: GiveBackAllocation;
  /** The money to give back; for `extra`, the extra itself. */
  amount: string;
  /** The extra given back beside dishes or goodwill; "0.00" for `extra`. */
  extra: string;
  way: string;
  cashInstead?: true;
  /** Cash payable now out of amount, excluding any separate extra. Omit for the full amount. */
  cashAmount?: string;
  /** The cancels the window was opened filled in with. */
  fromCancel?: string[];
  cancelCollectionId?: string;
  /** Where the corrective full invoice goes. */
  correctiveDelivery?: PressedCorrectiveDelivery;
}

/** A way staff may choose for a corrective full invoice. */
export type CorrectiveDelivery =
  { medium: "print"; printerId: string } | { medium: "email"; recipient: string };

/** The way a press sends: staff's choice, or, with `byDefault`, the way the form showed when they
 * kept it. */
export type PressedCorrectiveDelivery = CorrectiveDelivery & { byDefault?: true };

/** Where a give-back's corrective full invoice goes, and what staff may choose instead. */
export interface CorrectiveChoice {
  /** The way it goes unless staff choose another; null when the form has none to show. */
  default:
    | { medium: "email"; recipient: string | null }
    | { medium: "a4" | "receipt"; printerId: string; printerName: string }
    | null;
  /** The printers this device may choose, the default's first. */
  printers: { id: string; name: string; kind: "a4" | "receipt" }[];
  emailAvailable: boolean;
  /** This box can send invoice email, but the invoice has no receipt contact address, which an
   * invoice email needs. */
  emailNeedsReceiptContact: boolean;
}

export type GiveBackRight = "payment.take" | "sale.refund" | "sale.rectify";

export type GiveBackAllocation = Record<string, { count: number; cents: number }>;

/** The write compares every field of each part, the ids included, with what it plans again. */
export type GiveBackPart =
  | { kind: "refund"; amount: string; way: string; cancellationIds?: string[] }
  | { kind: "extra"; amount: string; way: string }
  | {
      kind: "correction";
      amount: string;
      way: string;
      lineIds: string[];
      allocation?: GiveBackAllocation;
    };

/** `POST /api/transactions/:saleId/give-back/preview`. */
export interface GiveBackPreview {
  parts: GiveBackPart[];
  /** What the chosen way cannot hold, left under way for the other payments. */
  leftUnderWay: string;
  /** The rights the parts need that the person signed in lacks. */
  needs: GiveBackRight[];
  manual: boolean;
  /** Present only when the give-back files a corrective full invoice: where it would go, and
   * `cancellation` when it would take the invoice to zero. */
  corrective?: CorrectiveChoice & { cancellation?: true };
}

/** The ids one press writes under, one per part it may write; a resend reuses them. */
export interface GiveBackSubmissionIds {
  refund: string;
  extra: string;
  correction: string;
  leg: string;
}

/** What one press holds, less its ids and any PIN. */
export interface GiveBackAsk {
  drawer?: string;
  request: GiveBackRequest;
  reasonId: string;
  note: string | null;
  /** The parts the preview answered; the write refuses `give_back.changed` when they differ. */
  expected: GiveBackPart[];
  /** The refunds the window had read at the press or, for a rest, those its first press had seen and
   * made, until a refusal has the receipt read again; the write refuses `give_back.changed` on
   * another, except when recording a hand-keyed card's refund. */
  refundsSeen: string[];
  /** What the preview left under way, which the press does not send now. */
  leftUnderWay?: string;
  /** Staff have already given the money back on the separate terminal. */
  manualConfirmed?: boolean;
}

/** `POST /api/transactions/:saleId/give-back`, which takes `request`'s fields at the top level. */
export interface GiveBackWrite extends Omit<GiveBackAsk, "leftUnderWay"> {
  submissionIds: GiveBackSubmissionIds;
  override?: { personId: string; pin: string };
}

/** A filed corrective full invoice as a give-back's answer and an invoice correction's view show it
 * (`SentCorrective`, `apps/server/src/corrective-delivery.ts`). */
export interface SentCorrective {
  saleId: string;
  invoiceNumber: string;
  customerName: string | null;
  /** The money it takes off the invoice, as a positive amount. */
  amount: string;
  /** The original attempt that was sent, else the newest original attempt; null when no original
   * attempt is recorded. The address is there only for a device that may print receipts. */
  delivery: InvoiceDeliveryAttempt | null;
  /** Staff kept the pressing till's own receipt printer, the previous way the give-back form's
   * default came from having gone on A4 when they pressed, and the send recorded when it was filed
   * queued it there. */
  printedOnReceiptNotA4: boolean;
  /** Find a bill lists it as a cancellation invoice. */
  cancellation?: true;
}

export type CorrectionReceiptPrint = {
  status: OriginalReceiptPrint["status"];
  /** The sale was filed under this device. */
  thisDevice: boolean;
};

export interface GiveBackOutcome {
  /** One entry per part, except a refund or extra whose card refunds differ in state, or an extra a
   * reader stopped after its tip: one entry per refund. */
  parts: {
    kind: GiveBackPart["kind"];
    amount: string;
    state: "completed" | "pending" | "failed" | "not_started";
    refundId?: string;
    /** The entry's other refunds, when it stands for more than one. */
    moreRefundIds?: string[];
    correctionId?: string;
    corrective?: SentCorrective;
    /** The corrective this correction filed took its receipt or invoice to zero: Find a bill lists
     * it as a cancellation receipt or invoice. */
    cancellation?: true;
    /** How the receipts a correction's filing printed stand; absent until it is filed, when each has
     * an email delivery that has not failed or is addressed to a named customer, or when the box could
     * not read them. */
    receiptPrint?: CorrectionReceiptPrint;
    /** What this press itself gave back of its correction in cash, when it did; `amount` is the
     * whole correction, which another press may have finished or ended since. */
    cashGiven?: string;
    /** What a correction that has ended, filed or not, did not give back, when anything; its
     * `amount` is what it did. On an extra's tip refund, the overpayment's refund a reader stopped
     * before sending: this press never gives it back. */
    left?: string;
  }[];
  /** A later part refused after an earlier one moved money. */
  refusal: { code: string; params: Record<string, unknown> } | null;
  /** Why the card company made no refund; a resend's answer leaves it out. */
  refusalReason?: "provider_balance_unavailable";
  underWay: InvoiceCorrectionView | null;
  /** What was not sent yet: it goes once the card company answers, under fresh ids. */
  rest: GiveBackRequest | null;
  /** This send repeated an earlier one of the same press, and moved no money. */
  replayed: boolean;
}
