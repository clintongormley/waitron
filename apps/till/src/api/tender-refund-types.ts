import type { TillSaleResult } from "./payments-api.js";
import type { TenderMethod } from "./find-bill-types.js";
import type { CorrectionReceiptPrint, GiveBackWaitReason } from "./give-back-types.js";

export interface TenderRefundRequest {
  submissionId: string;
  tenderId: string;
  appliedAmount: string;
  tipAmount: string;
  reason: string;
  manualConfirmed?: boolean;
  /** Makes this refund a card leg of that open invoice correction. */
  invoiceCorrectionId?: string;
  override?: { personId: string; pin: string };
}

export interface RefundableTender {
  tenderId: string;
  method: TenderMethod;
  last4: string | null;
  appliedRemaining: string;
  tipRemaining: string;
  pendingRefundId: string | null;
  manual: boolean;
  /** Set on a payment of a deposit the sale took off, listed for the sale's open correction: the
   * deposit's sale, whose refund address a refund on it is sent to. */
  saleId?: string;
  /** Why a refund on that deposit's payment must wait. */
  waiting?: GiveBackWaitReason | null;
}

export interface TenderRefundView {
  refusalReason?: "provider_balance_unavailable";
  id: string;
  saleId: string;
  tenderId: string;
  state: "pending" | "completed" | "failed";
  appliedAmount: string;
  tipAmount: string;
  createdAt: string;
  completedAt: string | null;
  /** Only on the answer to the request that sent or retried it: that request filed the correction
   * the refund is part of. */
  filedCorrection?: true;
  /** Only with `filedCorrection`: how the receipts that filing printed stand; absent when it printed
   * none, or the box could not read them. */
  receiptPrint?: CorrectionReceiptPrint;
}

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
