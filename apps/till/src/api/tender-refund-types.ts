import type { TillSaleResult } from "./payments-api.js";
import type { TenderMethod } from "./find-bill-types.js";
import type { GiveBackWaitReason } from "./give-back-types.js";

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
  /** Set on a payment of a deposit the sale took off, listed while the sale's correction is open:
   * the deposit's sale, which the box records a refund on it against. */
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
