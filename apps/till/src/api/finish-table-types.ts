import type { HardwareUnit } from "@waitron/shared";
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
  hardwareUnit?: HardwareUnit;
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

export interface FinishTableAnswer {
  /** `open`: the table stays open. Refund the bills over their total, then ask Finish again. */
  state: "closed" | "open";
  /** Each bill reopened to remove dishes, its overpayment, and its correction if only listed. */
  refunds?: { billId: string; overpaid: string; receiptListed?: ListedCorrection }[];
}
