import type { TillSaleResult } from "./till-sale.js";
import type { TenderMethod } from "./find-bill-types.js";
import type { Override } from "@waitron/identity";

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
  drawer?: string;
  cashInstead?: true;
  outside?: true;
  /** Give money back's whole extra, on a tip's refund when the extra also takes payment money, from
   * this payment or another: a repeat of its submission id naming another extra is refused as a
   * reused id. */
  extraOf?: string;
}

export interface RefundableTender {
  tenderId: string;
  method: TenderMethod;
  last4: string | null;
  appliedRemaining: string;
  tipRemaining: string;
  pendingRefundId: string | null;
  manual: boolean;
  /** The provider was seen to have returned the whole payment (`returnedElsewhere`). */
  returned?: true;
  cardOnly?: true;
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
  /** On a failed refund: what the provider showed returned of its payment (`failedRefundReturned`). */
  returned?: string;
}

/** A card refund as the request that sent or retried it is answered. */
export type TenderRefundAnswer = TenderRefundView & {
  /** This request filed the correction the refund is part of. */
  filedCorrection?: true;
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
  /** Null for a booking's payment: the box does not know how the guest paid it. */
  method: TenderMethod | null;
  last4: string | null;
};
