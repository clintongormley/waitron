import type { BillSetMenuState, PendingDiscountView } from "@waitron/shared";
import type {
  BillBalance,
  BillPaymentRequest,
  BillPaymentResult,
  OutsideCardDetails,
} from "./payments-api.js";
import type { BillEditExpected } from "./order-types.js";
import type { InvoiceDeliveryChoice } from "./invoice-delivery-api.js";
import type { OrdersApi } from "./orders-api.js";
import type { TabLine } from "./kitchen-api.js";

/** The invoice the items paid for get when it is not the bill's own choice; the box takes it only
 * on a bill marked `itemsStartAsFullInvoice`. */
export type ItemsInvoice =
  | { invoiceType: "F2" }
  | {
      invoiceType: "F1";
      recipient: NonNullable<Parameters<OrdersApi["setOrderInvoiceChoice"]>[1]["recipient"]>;
      delivery?: InvoiceDeliveryChoice | undefined;
    };

/** A dish chosen to pay for, by line id; with no `quantity` the whole line. */
export interface ItemPick {
  lineId: string;
  quantity?: string;
}

/** What a preview of Pay for items is asked → `POST /api/working-orders/:id/item-payments/preview`. */
export interface ItemPaymentAsk {
  picks: ItemPick[];
  method: "cash" | "card";
  /** Cash only: the money handed over. */
  tendered?: string;
  /** Card only: what is charged above what is due. */
  addedTip?: string;
  /** A card charged on a reader, whose payment the server refuses differently from a hand-keyed
   * card's. */
  entry?: "reader";
  invoice?: ItemsInvoice;
}

/** The chosen items' price as the server reads it, allocated as a whole payment of a bill of that
 * total. */
export interface ItemPaymentPreview {
  total: string;
  applied: string;
  tip: string;
  change: string | null;
  bill: ItemPaymentBill;
}

export interface ItemPaymentBill {
  lines: TabLine[];
  setMenus: BillSetMenuState;
  discounts: PendingDiscountView[];
}

/** A payment for the chosen items on a bill of their own → `POST /api/working-orders/:id/item-payments`.
 * `expectedEdits` and the party's revision are the source bill's; the server's retry fingerprint
 * reads them, so a resend carries the same. `externalRef` and `OutsideCardDetails` are a hand-keyed
 * card's only. */
export interface ItemPaymentRequest
  extends
    ItemPaymentAsk,
    OutsideCardDetails,
    Pick<
      BillPaymentRequest,
      | "submissionId"
      | "applied"
      | "tip"
      | "externalRef"
      | "otherCardMachineId"
      | "readerId"
      | "simulationOutcome"
      | "shownInvoice"
    > {
  expectedEdits: BillEditExpected[];
  expectedPartyRevision?: number;
  partyId?: string;
}

/** The new bill and its payment; `payment.balance` is the new bill's, `sourceBalance` the bill the
 * items came from, as the payment left it. */
export interface ItemPaymentResult {
  billId: string;
  payment: BillPaymentResult;
  sourceBalance: BillBalance;
}
