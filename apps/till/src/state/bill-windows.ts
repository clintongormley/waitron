import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type {
  FinishTableCollect,
  FinishTableResolution,
  UnservedDish,
} from "../api/finish-table-types.js";
import type { BillRevisions } from "../api/floor-api.js";
import type { CancellationRead, RefundLink } from "../api/line-cancel-types.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { AdjustmentAsk, AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { AdjustKind, AdjustmentChoice, AdjustTarget } from "../widgets/adjustment-dialog.js";
import type { CancelItemChoice } from "../widgets/cancel-item-dialog.js";
import type { GiveBackFill } from "../widgets/give-back-dialog.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { DepartingBill } from "../widgets/unpaid-departure-dialog.js";
import type { DialogRefusal } from "./bill-payment.js";
import type { ListedDiscount } from "./cancel-below-paid.js";
import type { DraftSync } from "./draft-sync.js";

export interface Sent {
  session: number;
  opens: number;
}

export function finishRefundFill(
  lines: FinishingTable["receipts"],
  cancellations: FinishTableResolution["cancellations"],
  links: RefundLink[],
): GiveBackFill {
  return {
    cancellationIds: lines.flatMap((row) =>
      links.filter((link) => link.lineId === row.lineId).map((link) => link.adjustmentId),
    ),
    reasonId: cancellations.find((row) => row.lineId === lines[0]!.lineId)?.reasonId ?? "",
  };
}

export interface PartyComposition {
  api: TillApi;
  session: number;
  visit: number;
  sync: DraftSync | undefined;
  sent: Sent;
  partyId: string;
  billId: string | undefined;
  revisions: BillRevisions;
  expectedEdits: BillEditExpected[];
}

export interface BillComposition extends PartyComposition {
  billId: string;
}

export interface CancellingItem {
  bill: BillComposition | null;
  counter?: { load: number; revision: number; expectedEdit: BillEditExpected | null };
  id: number;
  partyId: string | null;
  billId: string;
  lineId: string;
  /** Every portion of the row the till shows as one, `lineId` among them; absent on one line. */
  lineIds?: string[];
  name: string;
  unitPrecision: number;
  session: number;
  visit: number;
  api: TillApi;
  consent: CancellationRead;
  refundableTenders: RefundableTender[];
  busy: boolean;
  refusal: string;
  reasons?: AdjustmentReason[];
  reasonsLoading?: boolean;
  refusalField?: "quantity" | "reason" | "note" | null;
  /** The discounts a refusal for leaving the bill below what was paid listed. */
  belowPaid?: ListedDiscount[] | null;
  approval?: {
    choice: CancelItemChoice;
    authorizers: StaffMember[];
    error: ApproverRefusal | null;
  };
}

export interface FinishingTable {
  composition: BillComposition;
  partyRevision: number;
  dishes: UnservedDish[];
  refunds: Record<string, string>;
  /** The finish dialog's `freeItems`: each free item and the paid dishes it comes back with. */
  freeItems: Record<string, string[]>;
  receipts: { saleId: string; workingOrderId: string; lineId: string; label: string }[];
  refundAtTill: boolean;
  reasons: AdjustmentReason[] | null;
  reasonsLoading: boolean;
  busy: boolean;
  refusal: string;
  refusalField?: "reason" | "note" | null;
  command?: Omit<FinishTableResolution, "approver"> | FinishTableCollect;
  unconfirmed?: boolean;
  retryApproverId?: string;
  approval?: { authorizers: StaffMember[]; error: ApproverRefusal | null };
}

export interface Adjusting {
  id: number;
  bill?: BillComposition;
  /** The table's open bill, or the stored order in the counter's basket. */
  surface: "table" | "counter";
  orderId: string;
  revision: number;
  visit: number;
  kind: AdjustKind;
  target: AdjustTarget;
  reasons: AdjustmentReason[];
  choice: AdjustmentChoice | null;
  preview: AdjustmentPreview | null;
  refusal: string | null;
  busy: boolean;
  replacesDiscountId?: string;
}

export function adjustmentAsk(
  open: Adjusting,
  choice: AdjustmentChoice,
  counterEdit: () => BillEditExpected | null,
): AdjustmentAsk {
  return {
    expectedEdit:
      open.surface === "counter"
        ? counterEdit()
        : open.bill === undefined
          ? null
          : open.bill.expectedEdits[0]!,
    expectedRevision: open.revision,
    lineId: open.target.lineId,
    ...choice,
  };
}

/** A selected bill and its opening observations, retained through PIN approval. */
export interface Departing {
  composition: BillComposition;
  bill: DepartingBill;
  id: number;
  partyId: string;
  /** The reason last pressed, which an approver's PIN is sent with. */
  reason: string;
  refusal: DialogRefusal | null;
  busy: boolean;
}
