import type { SalePlace } from "./find-bill-types.js";
import type { CorrectionReceiptPrint, SentCorrective } from "./give-back-types.js";
import type { TenderRefundView } from "./tender-refund-types.js";

export interface CorrectionSplitLine {
  rate: string;
  base: string;
  tax: string;
}

export interface InvoiceCorrectionCashRequest {
  submissionId: string;
  amount: string;
  tenderId?: string;
  cashInstead?: true;
  drawer?: string;
  override?: { personId: string; pin: string };
}

export interface InvoiceCorrectionFileRequest {
  expectedSplit: CorrectionSplitLine[];
  override?: { personId: string; pin: string };
}

export interface InvoiceCorrectionView {
  id: string;
  saleId: string;
  state: "open" | "filed" | "discarded" | "closed";
  gross: string;
  moneyBack: string;
  pending: string;
  left: string;
  returned?: string;
  /** Provider money already deducted from left. */
  covered?: string;
  collectionCancelled?: true;
  reason: string;
  openedAt: string;
  correctiveSaleId: string | null;
  /** The filed corrective, when it is a full invoice's and the box could read it. */
  corrective?: SentCorrective;
  /** How the receipts a correction's filing printed stand; absent until it is filed, when each has
   * an email delivery that has not failed or is addressed to a named customer, or when the box could
   * not read them. */
  receiptPrint?: CorrectionReceiptPrint;
  legs: TenderRefundView[];
  reopenedBill?: true;
  fileNow:
    | { gross: string; vatBreakdown: CorrectionSplitLine[] }
    | { refusal: string; reason?: string; closable: boolean }
    | null;
}

/** A correction under way, as Find bill lists it, with the number and place of the invoice it
 * corrects. */
export type OpenInvoiceCorrection = Omit<InvoiceCorrectionView, "fileNow"> & {
  invoiceNumber: string;
} & SalePlace;

/** A card refund still waiting on the card company that no open correction lists, as Find bill
 * lists it. */
export type WaitingCardRefund = TenderRefundView & { invoiceNumber: string } & SalePlace;

export interface RefundsUnderWay {
  corrections: OpenInvoiceCorrection[];
  waitingRefunds: WaitingCardRefund[];
}

export interface InvoiceCorrectionCashGiven {
  correction: InvoiceCorrectionView;
  refunds: TenderRefundView[];
  replayed: boolean;
}
