import type { LitElement } from "lit";
import type { TenderRefundAcknowledgment } from "../api/tender-refund-types.js";
import type { DeviceEquipment, StaffMember } from "../api/device-session-api.js";
import type { BillBalance, TillSaleResult } from "../api/payments-api.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import type { CounterError } from "../state/counter-error.js";
import type { BillPaying, PayingOrder } from "../state/table-pay-quote.js";
import type { BillRefunding, SettlementDocument } from "../state/till-app-types.js";
import type { TillNavigation } from "../till-navigation.js";
import type { DeviceSheetSource } from "../widgets/pay-device-sheet.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { PrintBillHost } from "./print-bill.js";
import type { BillRefundOutcome } from "./refund-outcome.js";
import type { TableBillConflictsHost } from "./table-bill-conflicts.js";
import type { TillDocumentDelivery } from "./till-document-delivery.js";

export type RefundActions = Pick<
  PrintBillHost,
  | "api"
  | "operatorSession"
  | "activeTabId"
  | "orderVisit"
  | "permissions"
  | "mayPrintReceipt"
  | "payInvoiceFacts"
  | "partyBills"
  | "resend"
> & { readonly copiedBills: Pick<CopiedBillQuestion, "goOn" | "close"> } & Pick<
    TableBillConflictsHost,
    "tableMenus" | "tables"
  > & { errorKey: CounterError | undefined };

export interface RefundHost {
  readonly element: LitElement;
  readonly navigation: TillNavigation;
  readonly documentDelivery: TillDocumentDelivery;
  readonly loadGeneration: number;
  billPaying: BillPaying | null;
  billRefunding: BillRefunding | null;
  billRefundAcknowledgment: TenderRefundAcknowledgment | null;
  refundApprovers: StaffMember[] | undefined;
  refundApproverError: ApproverRefusal | null;
  set billBalance(value: BillBalance);
  set refundedOn(value: BillRefundOutcome | undefined);
  label(open: BillRefunding): string | undefined;
  panelInset(open: BillRefunding): number;
  takesCash(): boolean;
  noDrawer(): boolean;
  equipment(): DeviceEquipment | null;
  readonly deviceSheet: DeviceSheetSource;
  hasLeftCounterOrder(id: string, session: number): boolean;
  openPay(order: PayingOrder | undefined, current: () => boolean): Promise<BillPaying | null>;
  openReceipt(open: BillPaying, saleId: string): void;
  billPayingNow(id: number): BillPaying | null;
  closeBillPaying(): void;
  holdingReload<T>(work: () => Promise<T>): Promise<T>;
  refundClosed(id: string, payId: number | undefined, left: BillBalance | null): Promise<void>;
  /** With `showDocument`, closing that document starts the sale. */
  newSaleAfterSettled(showDocument?: () => void): Promise<void>;
  showDocument(billId: string, ticket: TillSaleResult, document: SettlementDocument): void;
  say(message: string): object;
  unsay(said: object | undefined): void;
  refreshCounter(): void;
  rereadPayingOrder(open: PayingOrder, balance?: BillBalance): Promise<void>;
  rereadBillPaying(id: number, billId: string): Promise<BillBalance | undefined>;
}
