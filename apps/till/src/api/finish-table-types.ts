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
  | "reasonId"
  | "note"
> & { lineId: string; removeCharge?: boolean };

export interface FinishTableResolution {
  submissionId: string;
  cancellations: FinishCancellation[];
  expectedRefunds?: { billId: string; overpaid: string }[];
  approver?: CancelItemRequest["approver"];
}

export type FinishTableAnswer =
  | { state: "open"; changedBillIds: string[] }
  | {
      state: "closed";
      /** Each bill reopened to remove dishes, its overpayment, and its correction if only listed. */
      refunds?: { billId: string; overpaid: string; receiptListed?: ListedCorrection }[];
    };
