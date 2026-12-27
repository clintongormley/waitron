import type { FailedReadView } from "./first-read.js";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { FinishTableResolution, UnservedDish } from "../api/finish-table-types.js";
import type { BillRevisions } from "../api/floor-api.js";
import type {
  CancellationRead,
  CancelItemRequest,
  CancelWouldClose,
} from "../api/line-cancel-types.js";
import type { ListedCorrection } from "../api/invoice-delivery-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import type { AdjustKind, AdjustmentChoice, AdjustTarget } from "./adjust-target.js";
import type { CancelAmounts, CancelItemChoice } from "./cancel-answers.js";
import type { DishUnit } from "../widgets/dish-format.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { ListedDiscount } from "./cancel-below-paid.js";
import type { DraftSync } from "./draft-sync.js";

export interface Sent {
  session: number;
  opens: number;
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
  selected?: import("../screens/cancel-selected.js").SelectedCancel;
  bill: BillComposition | null;
  counter?: { load: number; revision: number; expectedEdit: BillEditExpected | null };
  id: number;
  partyId: string | null;
  billId: string;
  lineId: string;
  /** Every portion of the row the till shows as one, `lineId` among them; absent on one line. */
  lineIds?: string[];
  /** Staff already said, on the table screen, that the kitchen has started the dish. */
  preparationStarted?: true;
  amounts?: CancelAmounts;
  name: string;
  wholeLine: boolean;
  unit?: DishUnit;
  session: number;
  visit: number;
  api: TillApi;
  consent: CancellationRead;
  refundableTenders: RefundableTender[];
  busy: boolean;
  refusal: string;
  reasons?: AdjustmentReason[];
  reasonsLoading?: boolean;
  reasonsFailure?: FailedReadView;
  refusalField?: "quantity" | "reason" | "note" | null;
  /** The discounts a refusal for leaving the bill below what was paid listed. */
  belowPaid?: ListedDiscount[] | null;
  approval?: {
    choice: CancelItemChoice;
    authorizers: StaffMember[];
    error: ApproverRefusal | null;
  };
  /** The box said the cancel sent would close the bill. Its button sends `command` again, same
   * submission and approver, with `closeConfirmed`. */
  stop?: {
    bill: CancelWouldClose["billTotal"];
    command: CancelItemRequest;
    choice: CancelItemChoice;
    /** Who could approve the PIN the cancel was sent with, for asking again if it is refused. */
    authorizers?: StaffMember[];
  };
}

/** A single approver must hold every missing right for the dishes taken off the bill. */
export type FinishRight = "sale.rectify" | "adjustment.approve";

export interface FinishingTable {
  composition: BillComposition;
  partyRevision: number;
  dishes: (UnservedDish & { alreadyRefunded?: string })[];
  refunds: Record<string, string>;
  menuBills?: string[];
  /** The finish dialog's `freeItems`: each free item and the paid dishes it comes back with. */
  freeItems: Record<string, string[]>;
  allowKeepCharge?: boolean;
  refundAtTill: boolean;
  reasons: AdjustmentReason[] | null;
  reasonsLoading: boolean;
  reasonsFailure?: FailedReadView;
  serving?: boolean;
  busy: boolean;
  refusal: string;
  /** `answers`: the refusal, shown above the button, goes when an answer changes. */
  refusalField?: "reason" | "note" | "answers" | null;
  command?: Omit<FinishTableResolution, "approver">;
  unconfirmed?: boolean;
  retryApproverId?: string;
  /** The rights the approver last asked for must hold, each one a refusal named. */
  approverRights?: FinishRight[];
  approval?: { authorizers: StaffMember[]; error: ApproverRefusal | null };
}

export interface FinishRefunds {
  api: TillApi;
  session: number;
  visit: number;
  tab: BuiltInScreen | undefined;
  bills: { billId: string; overpaid: string; label: string; receiptListed?: ListedCorrection }[];
  /** What the last refund did, until the next one opens. */
  refunded?: string;
  busy: boolean;
  refusal: string;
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
  /** The label of the bill `refusal` names, when that is not the one being adjusted. */
  refusalBill?: string | undefined;
  /** The amounts `refusal` names, when a booking's payment is more than the bill would come to. */
  refusalBooking?: ReturnType<typeof import("./refusal-errors.js").overBooking>;
  busy: boolean;
  replacesDiscountId?: string;
  /** What the box said the bill had taken when last asked while the sheet was open. */
  taken?: string;
  /** An extra's one-tap Cancel that waits for the sheet's danger button: its preview's new total
   * reaches zero or what the bill has taken, or what the bill has taken could not be read. */
  stop?: boolean;
  /** The sent row whose ⋮ opened it: drawn as the Discount sheet, whose Back reopens that ⋮. */
  sentLineId?: string;
}
