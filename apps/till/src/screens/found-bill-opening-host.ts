import type { FloorZone } from "../api/floor-api.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { CounterListRefresh } from "./counter-list-refresh.js";
import type { FoundBillReopen } from "./found-bill-reopen.js";
import type { CustomerChangeFlow } from "../customer-change-flow.js";
import type { FullInvoiceReissueFlow } from "../full-invoice-reissue-flow.js";
import type { CounterPlacementOptions } from "./till-counter-placement.js";
import type { CardOutcomeMark } from "../state/presented-reader.js";
import type { FoundBillPay, FoundBillError } from "../state/found-bill-pay.js";
import type { WholeBillPay } from "../state/whole-bill-pay.js";
import type { TillLeaveController } from "../till-leave.js";
import type { TableBillNavigationHost } from "../state/till-table-bill-navigation.js";
import type { PaymentSlipAction } from "../widgets/pay-equipment.js";
import type { TillCounterOrderLoading } from "./till-counter-order-loading.js";
import type { BillPaymentChecks } from "../state/bill-payment-checks.js";
import type { TillApi } from "../api/client.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { CapabilityFlag } from "../layout.js";
import type { CounterError } from "../state/counter-error.js";
import type { Drill, WholePayment } from "../state/till-app-types.js";
import type { TillNavigation } from "../till-navigation.js";
import type { TillDeferredClose } from "./till-deferred-close.js";
import type { HistoricalReceipt, TillDocumentDelivery } from "./till-document-delivery.js";
import type { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import type { GiveBackSession } from "../state/give-back.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { TenderRefundSession } from "../state/tender-refund.js";

export type GivingBack = {
  tipOnly?: boolean;
  cancelCollectionId?: string;
  saleId: string;
  session: GiveBackSession;
  corrections: InvoiceCorrectionSession;
  refunds: TenderRefundSession;
};

export interface FoundBillOpeningHost {
  live(): import("../api/live-connection.js").TillLiveConnection | undefined;
  update(): void;
  /** `here`, from the bill's table or receipt: whether this till reopened it. */
  openReopenedBill(billId: string, here?: boolean): void;
  api(): TillApi;
  isConnected(): boolean;
  operatorSession(): number;
  deferredClose(): TillDeferredClose;
  documentDelivery(): TillDocumentDelivery;
  navigation(): TillNavigation;
  mayPrintReceipt(): boolean;
  deviceSheet: import("../widgets/pay-device-sheet.js").DeviceSheetSource;
  bookingPayActive(id?: string): void;
  equipmentBusy(): boolean;
  withBookingReader<T>(run: () => Promise<T>): Promise<T>;
  deviceEquipment(): DeviceEquipment | null;
  capabilities(): CapabilityFlag[];
  permissions(): string[];
  renderRoot(): ParentNode;
  refreshFloor(): Promise<boolean>;
  rendered(): Promise<unknown>;
  drill: Drill | undefined;
  showCardReceived(): void;
  setErrorKey(value: CounterError | undefined): void;
  copiedBills(): import("../state/copied-bill-question.js").CopiedBillQuestion;
  findBillBusy(): boolean;
  setFindBillBusy(value: boolean): void;
  historicalReceipt: HistoricalReceipt | null;
  refundableTenders(): RefundableTender[];
  setRefundableTenders(value: RefundableTender[]): void;
  result(): TransactionReceipt | undefined;
  setResult(value: TransactionReceipt | undefined): void;
  setTicketWorkingOrderId(value: string | undefined): void;
  givingBack: GivingBack | null;
  setGivingBackHeld(value: object | null): void;
  showTicket(id: string | undefined, historical: HistoricalReceipt | null): void;
  refundMethodAllowed(row: RefundableTender): boolean;
  onLogout(): void;
  opening: Pick<
    TableBillNavigationHost,
    | "activeTab"
    | "formFactor"
    | "resolveScreen"
    | "tables"
    | "requestLeave"
    | "draftReady"
    | "flushDraft"
    | "tableMenuActive"
    | "orderVisit"
    | "activeTabId"
    | "orderScreenShown"
    | "loadPartyBills"
  >;
  placement: Pick<CounterPlacementOptions, "store" | "fullInvoices">;
  unansweredWholePayments: Map<string, WholePayment>;
  unknownCardOutcome: Map<string, CardOutcomeMark>;
  basketOwner: object;
  foundReopen(): FoundBillReopen;
  paymentChecks(): BillPaymentChecks;
  loading(): TillCounterOrderLoading;
  counterListRefresh(): CounterListRefresh;
  wholePay(): WholeBillPay;
  foundBillPay(): FoundBillPay;
  customerChange(): CustomerChangeFlow;
  fullInvoice(): FullInvoiceReissueFlow;
  mayOpenDrawer(): boolean;
  leave(): TillLeaveController;
  collectionBill(): BillLookupRow | null;
  setCollectionBill(value: BillLookupRow | null): void;
  findBillError(): FoundBillError | undefined;
  setFindBillError(value: FoundBillError | undefined): void;
  foundSlip(): { billId: string; paymentId: string } | null;
  setFoundSlip(value: { billId: string; paymentId: string } | null): void;
  findingBill(): boolean;
  setFindingBill(value: boolean): void;
  handheldMode(): boolean;
  zones(): FloorZone[];
  giveBackOffered(): boolean;
  invoiceLocale(): string;
  deviceId(): string | undefined;
  paymentsPaused(): boolean;
  paymentSent(id: string): boolean;
  onBackToCounter(): void;
  onTabSelect(key: string, fromHistory: boolean, replace: boolean, counterFloor: boolean): void;
  releaseCounterOrder(id: string): void;
  closeBillPaying(): void;
  paymentSlip(id: string, paymentId: string): PaymentSlipAction | undefined;
  takesCash(): boolean;
  readerOnly(id: string | undefined): boolean;
  panelInset(): number;
}
