import type { ListedCorrection } from "./invoice-delivery-api.js";
import type { CancelItemRequest, CancellationContext } from "./line-cancel-types.js";

export interface UnservedDish {
  needsFinishPreview?: boolean;
  billId: string;
  billRevision: number;
  lineId: string;
  name: string;
  quantity: string;
  unitName?: Record<string, string>;
  context: CancellationContext;
}

export type FinishCancellation = Pick<
  CancelItemRequest,
  | "quantity"
  | "expectedBillRevision"
  | "expectedContext"
  | "preparationStarted"
  | "refundHandoff"
  | "reasonId"
  | "note"
> & { lineId: string };

export interface FinishTableResolution {
  submissionId: string;
  cancellations: FinishCancellation[];
  expectedRefunds?: { billId: string; overpaid: string }[];
  approver?: CancelItemRequest["approver"];
}

export interface FinishTableCollect {
  submissionId: string;
  collect: { bills: { billId: string; expectedBillRevision: number }[] };
  cancellations?: never;
  approver?: never;
}

export interface FinishTableAnswer {
  state: "closed";
  /** Each bill reopened to remove dishes, its overpayment, and its correction if only listed. */
  refunds?: { billId: string; overpaid: string; receiptListed?: ListedCorrection }[];
}
