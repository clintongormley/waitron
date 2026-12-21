import type { TillSaleResult } from "./till-sale.js";
import type { TenderMethod } from "./find-bill-types.js";
import type { Override } from "@waitron/identity";
import type { CorrectionReceiptPrint } from "./partial-corrective.js";

export interface TenderRefundRequest {
  submissionId: string;
  tenderId: string;
  appliedAmount: string;
  tipAmount: string;
  reason: string;
  manualConfirmed?: boolean;
  /** The cancels this refund pays back, in the order their dishes are shown. */
  cancellationIds?: string[];
  override?: Override;
  /** The correction this refund gives money back for; `requestId` groups the refunds one request
   * makes. */
  invoiceCorrection?: { id: string; requestId: string; cashRoute?: true };
}

export interface TenderRefundReservationRequest extends TenderRefundRequest {
  cashInstead?: true;
}

export interface RefundableTender {
  tenderId: string;
  method: TenderMethod;
  last4: string | null;
  appliedRemaining: string;
  tipRemaining: string;
  pendingRefundId: string | null;
  manual: boolean;
}

export interface TenderRefundView {
  refusalReason?: import("@waitron/payments").RefundRefusalReason;
  id: string;
  saleId: string;
  tenderId: string;
  state: "pending" | "completed" | "failed";
  appliedAmount: string;
  tipAmount: string;
  createdAt: string;
  completedAt: string | null;
}

/** A card refund as the request that sent or retried it is answered. */
export type TenderRefundAnswer = TenderRefundView & {
  /** This request filed the correction the refund is part of. */
  filedCorrection?: true;
  /** How the receipts that filing printed stand, when it printed any and reading them did not
   * fail. */
  receiptPrint?: CorrectionReceiptPrint;
};

type RefundAcknowledgmentParent =
  | { parent: "sale"; refund: TenderRefundView; invoiceNumber: string }
  | {
      parent: "bill";
      refund: Omit<TenderRefundView, "saleId" | "tenderId"> & { paymentId: string };
      workingOrderId: string;
      paymentReference: string;
    };

export type TenderRefundAcknowledgment = RefundAcknowledgmentParent & {
  printQueued: boolean;
  issuer: NonNullable<TillSaleResult["issuer"]>;
  customerName: string | null;
  method: TenderMethod;
  last4: string | null;
};
