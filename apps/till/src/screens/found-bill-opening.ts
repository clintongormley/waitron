import * as bills from "./find-bill-open.js";
import { orderLabelFor } from "../state/counter-paid-settlement.js";
import * as collection from "./found-bill-refresh.js";
import { closedBillHistory } from "../widgets/bill-payments-list.js";
import { rememberFailedCard } from "../state/counter-owed.js";
import { isOrderGone } from "../state/counter-copies-read.js";
import { definitelyRefused, withinLimit } from "../state/write-answer.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import type { FloorZone } from "../api/floor-api.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { CounterListRefresh } from "./counter-list-refresh.js";
import type { BillPaying, PayingOrder } from "../state/table-pay-quote.js";
import type { FoundBillReopen } from "./found-bill-reopen.js";
import { owingTableBill } from "../state/bill-edit.js";
import type { CustomerChangeOpen } from "./till-receipt-customer-change.js";
import type { CustomerChangeFlow } from "../customer-change-flow.js";
import type { FullInvoiceReissueFlow } from "../full-invoice-reissue-flow.js";
import type { CounterPlacementOptions } from "./till-counter-placement.js";
import type { CardOutcomeMark } from "../state/presented-reader.js";
import {
  cardMessage,
  type RecordedCard,
  type FoundBillPay,
  type FoundBillError,
} from "../state/found-bill-pay.js";
import type { WholeBillPay } from "../state/whole-bill-pay.js";
import type { FindBillCloseDetail } from "../widgets/find-bill-dialog.js";
import { printAgainToggled } from "../print-again-history.js";
import type { TillLeaveController } from "../till-leave.js";
import type { TableBillNavigationHost } from "../state/till-table-bill-navigation.js";
import type { PaymentSlipAction } from "../widgets/pay-equipment.js";
import type { TillCounterOrderLoading } from "./till-counter-order-loading.js";
import type { BillPaymentChecks } from "../state/bill-payment-checks.js";
import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import { moneyPlus } from "../state/bill-payment.js";
import type { TillApi } from "../api/client.js";
import type { BillRow, TransactionOpen } from "../api/find-bill-types.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { DeviceEquipment, EquipmentChange } from "../api/device-session-api.js";
import type { CapabilityFlag } from "../layout.js";
import type { StringKey } from "../i18n/strings.js";
import type { CounterError } from "../state/counter-error.js";
import type { Drill, WholePayment } from "../state/till-app-types.js";
import type { TillNavigation } from "../till-navigation.js";
import type { CancellingItem } from "../state/bill-windows.js";
import type { ItemCancellation } from "./item-cancellation.js";
import type { TillDeferredClose } from "./till-deferred-close.js";
import type {
  HistoricalReceipt,
  HistoricalReceiptOpening,
  TillDocumentDelivery,
} from "./till-document-delivery.js";
import { deliversAsFullInvoice, standsAsFullInvoice } from "./ticket-delivery.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import { receiptPrinterOf } from "../widgets/give-back-steps.js";
import "../widgets/give-back-dialog.js";
import type { GiveBackCloseDetail, GiveBackFill } from "../widgets/give-back-dialog.js";
import { GiveBackSession } from "../state/give-back.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import {
  refundableMethod,
  TenderRefundAttempts,
  TenderRefundSession,
  type TenderRefundScope,
} from "../state/tender-refund.js";
export type GivingBack = {
  cancelCollectionId?: string;
  saleId: string;
  session: GiveBackSession;
  corrections: InvoiceCorrectionSession;
  refunds: TenderRefundSession;
  fill: GiveBackFill | null;
};

export interface FoundBillOpeningHost {
  api(): TillApi;
  isConnected(): boolean;
  operatorSession(): number;
  deferredClose(): TillDeferredClose;
  documentDelivery(): TillDocumentDelivery;
  itemCancellation(): ItemCancellation;
  navigation(): TillNavigation;
  mayPrintReceipt(): boolean;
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
  leaveFindBill(): void;
}

export class FoundBillOpening {
  #invoiceRecoveryVisit = 0;
  #findBillRead?: AbortController;
  readonly #tenderRefundAttempts = new TenderRefundAttempts();
  #tenderRefundScope?: TenderRefundScope;
  #tenderRefundSession?: TenderRefundSession;
  /** Reopening during a refund must share the session that will receive its answer. */
  #giveBackSession?: GiveBackSession;
  #tenderRefundRead = 0;
  #history?: ReturnType<typeof closedBillHistory>;

  constructor(private readonly host: FoundBillOpeningHost) {}

  startRead() {
    this.cancelFindBillRead();
    return (this.#findBillRead = new AbortController());
  }

  invalidateTenders() {
    this.#tenderRefundRead++;
  }

  get session() {
    return this.#tenderRefundSession;
  }

  get visit() {
    return this.#invoiceRecoveryVisit;
  }

  replaceApi() {
    if (this.#tenderRefundScope !== undefined) {
      this.#tenderRefundSession = new TenderRefundSession(
        this.#tenderRefundScope,
        this.host.api(),
        this.#tenderRefundAttempts,
      );
      this.#giveBackSession = new GiveBackSession(this.#tenderRefundScope, this.host.api());
    }
  }

  signIn(personId: string, deviceId: string | undefined) {
    if (this.#tenderRefundScope?.personId !== personId) this.clearTenderRefundSession();
    if (deviceId !== undefined) {
      this.#tenderRefundScope = { deviceId, personId };
      this.replaceApi();
    }
  }

  cancelFindBillRead(): void {
    this.#invoiceRecoveryVisit++;
    this.#findBillRead?.abort();
    this.#findBillRead = undefined;
    this.host.setFindBillBusy(false);
  }

  async #onFindTransactionOpen({ detail }: CustomEvent<TransactionOpen>): Promise<void> {
    if (this.host.drill?.kind !== "find-bill" || detail.row.saleId === null) return;
    this.host.deferredClose().foundSelectionChanged();
    await this.openHistoricalReceipt({
      saleId: detail.row.saleId,
      workingOrderId: detail.row.workingOrderId,
      refundId: detail.row.type === "refund" ? detail.row.refundId : null,
      found: detail.found,
    });
  }

  openPaidReceipt(detail: Parameters<typeof collection.openPaidReceipt>[2]) {
    return collection.openPaidReceipt(this, this.host, detail);
  }

  openReplacement(saleId: string) {
    return this.openHistoricalReceipt({
      saleId,
      workingOrderId: null,
      refundId: null,
      returnTo: this.host.historicalReceipt?.returnTo === "origin" ? "origin" : undefined,
    });
  }

  async openHistoricalReceipt(
    row: HistoricalReceiptOpening,
    cancellation?: CancellingItem | (() => boolean),
    fill?: GiveBackFill,
  ): Promise<void> {
    const originCurrent =
      cancellation === undefined
        ? undefined
        : typeof cancellation === "function"
          ? cancellation
          : () => this.host.itemCancellation().cancellationCurrent(cancellation);
    if (originCurrent !== undefined && !originCurrent()) return;
    if (this.host.findBillBusy()) return;
    const controller = this.startRead();
    const session = this.host.operatorSession();
    const api = this.host.api();
    const visit = this.#invoiceRecoveryVisit;
    const origin = this.host.historicalReceipt;
    const fromFindBill = originCurrent === undefined && this.host.drill?.kind === "find-bill";
    const current = () =>
      this.host.isConnected() &&
      (originCurrent !== undefined
        ? originCurrent()
        : this.host.drill?.kind === "find-bill" ||
          (this.host.drill?.kind === "ticket" && this.host.historicalReceipt === origin)) &&
      api === this.host.api() &&
      session === this.host.operatorSession() &&
      visit === this.#invoiceRecoveryVisit;
    this.host.setFindBillBusy(true);
    this.host.setErrorKey(undefined);
    const { saleId, workingOrderId, refundId } = row;
    try {
      if (refundId !== null) {
        const acknowledgment = await api.getTenderRefundAcknowledgment(refundId, {
          signal: controller.signal,
        });
        if (!current()) return;
        if (
          acknowledgment.refund.id !== refundId ||
          (acknowledgment.parent === "bill"
            ? acknowledgment.workingOrderId !== workingOrderId
            : acknowledgment.refund.saleId !== saleId)
        ) {
          this.host.setErrorKey("refund_ack.load_failed");
          return;
        }
        this.host.setTicketWorkingOrderId(undefined);
        this.host.documentDelivery().showHistoricalRefund();
        this.host.historicalReceipt = {
          kind: "refund",
          refundId,
          saleId,
          acknowledgment,
          returnTo: "find-bill",
        };
        this.host.navigation().pushDrill({ kind: "ticket" });
      } else {
        const result = await api.getTransactionReceipt(saleId, { signal: controller.signal });
        if (!current()) return;
        const billId =
          workingOrderId ??
          (deliversAsFullInvoice(result) ? (result.workingOrderId ?? null) : null);
        this.host.setResult(result);
        this.host.showTicket(billId ?? undefined, {
          kind: "invoice",
          saleId,
          workingOrderId: billId,
          returnTo: row.returnTo ?? "find-bill",
          found: row.found,
        });
      }
      if (
        fromFindBill ||
        (row.returnTo === "origin" &&
          workingOrderId !== null &&
          originCurrent &&
          this.host.navigation().hasTableAddress())
      )
        this.host.navigation().openFoundDocument();
      this.host.setRefundableTenders([]);
      this.host.documentDelivery().resetRefundPrint();
      if (refundId === null) {
        if (!cancellation || row.giveBack === false) void this.#readRefundableTenders();
        else {
          const receipt = this.host.historicalReceipt;
          await this.#readRefundableTenders();
          if (
            this.host.isConnected() &&
            this.host.historicalReceipt === receipt &&
            this.host.operatorSession() === session &&
            this.host.api() === api
          )
            this.openGiveBack(
              false,
              fill,
              row.giveBack === "collection" ? (workingOrderId ?? undefined) : undefined,
            );
        }
      }
    } catch {
      if (current())
        this.host.setErrorKey(
          refundId === null ? "find_bill.invoice_load_failed" : "refund_ack.load_failed",
        );
    } finally {
      if (visit === this.#invoiceRecoveryVisit && session === this.host.operatorSession())
        this.host.setFindBillBusy(false);
    }
  }

  async openRefundOriginal(): Promise<void> {
    const receipt = this.host.historicalReceipt;
    if (
      receipt?.kind !== "refund" ||
      this.host.drill?.kind !== "ticket" ||
      this.host.documentDelivery().view.refundPrintBusy
    )
      return;
    await this.openHistoricalReceipt({
      saleId: receipt.saleId,
      workingOrderId: null,
      refundId: null,
    });
  }

  #hasRefundableTenders(): boolean {
    if (this.host.historicalReceipt?.kind !== "invoice" || this.#tenderRefundSession === undefined)
      return false;
    try {
      if (this.#tenderRefundSession.read(this.host.historicalReceipt.saleId) !== null) return true;
    } catch {
      return true;
    }
    return this.host
      .refundableTenders()
      .some(
        (row) =>
          refundableMethod(row) &&
          (row.pendingRefundId !== null ||
            (this.host.refundMethodAllowed(row) &&
              compareDecimal(moneyPlus(row.appliedRemaining, row.tipRemaining), decimal("0")) > 0)),
      );
  }

  async #readRefundableTenders(afterRefund = false): Promise<void> {
    const receipt = this.host.historicalReceipt;
    if (receipt?.kind !== "invoice") return;
    const session = this.host.operatorSession();
    const api = this.host.api();
    const read = ++this.#tenderRefundRead;
    const bill = receipt.workingOrderId ?? this.host.result()?.workingOrderId;
    this.#history = closedBillHistory(api, bill);
    const current = () =>
      this.host.isConnected() &&
      this.host.historicalReceipt === receipt &&
      this.host.operatorSession() === session &&
      this.host.api() === api &&
      read === this.#tenderRefundRead;
    try {
      const tenders = await api.getRefundableTenders(receipt.saleId, {});
      if (current()) this.host.setRefundableTenders(tenders);
    } catch {
      if (current())
        this.host.setErrorKey(
          afterRefund ? "tender_refund.refresh_failed" : "tender_refund.read_failed",
        );
    }
  }

  clearTenderRefundSession(): void {
    if (this.#tenderRefundScope !== undefined) {
      try {
        this.#tenderRefundAttempts.clear(this.#tenderRefundScope);
      } catch {
        /* Storage refusal cannot keep the device signed in. */
      }
    }
    this.#history = undefined;
    this.#tenderRefundScope = undefined;
    this.#tenderRefundSession = undefined;
    this.#giveBackSession = undefined;
    this.#tenderRefundRead++;
    this.host.setRefundableTenders([]);
    this.host.givingBack = null;
  }

  async #onFindRefundOpen(event: CustomEvent<{ saleId: string }>): Promise<void> {
    if (this.host.drill?.kind !== "find-bill") return;
    this.host.deferredClose().foundSelectionChanged();
    const { saleId } = event.detail;
    await this.openHistoricalReceipt({ saleId, workingOrderId: null, refundId: null });
    if (
      this.host.historicalReceipt?.kind === "invoice" &&
      this.host.historicalReceipt.saleId === saleId
    )
      this.openGiveBack(true);
  }

  offersGiveBack(): boolean {
    if (this.#hasRefundableTenders()) return true;
    const receipt = this.host.historicalReceipt;
    if (receipt?.kind !== "invoice" || this.#tenderRefundScope === undefined) return false;
    try {
      const [scope, api] = [this.#tenderRefundScope, this.host.api()];
      return (
        new GiveBackSession(scope, api).read(receipt.saleId) !== null ||
        new InvoiceCorrectionSession(scope, api).savedCashOn(receipt.saleId) !== undefined
      );
    } catch {
      return true;
    }
  }

  openGiveBack(underWay = false, fill?: GiveBackFill, cancelCollectionId?: string): void {
    const receipt = this.host.historicalReceipt;
    const scope = this.#tenderRefundScope;
    const refunds = this.#tenderRefundSession;
    const session = this.#giveBackSession;
    if (
      !this.host.isConnected() ||
      this.host.drill?.kind !== "ticket" ||
      receipt?.kind !== "invoice" ||
      this.host.givingBack ||
      scope === undefined ||
      refunds === undefined ||
      session === undefined ||
      (!underWay && !cancelCollectionId && !this.offersGiveBack())
    )
      return;
    this.host.givingBack = {
      cancelCollectionId,
      saleId: receipt.saleId,
      session,
      corrections: new InvoiceCorrectionSession(scope, this.host.api()),
      refunds,
      fill: fill ?? null,
    };
  }

  renderGiveBack(refund: (id: string, excess: string) => void, note?: string | { error: string }) {
    const open = this.host.givingBack;
    if (!open) return nothing;
    const receipt = this.host.result();
    return html`<till-give-back-dialog
      .collectionNumber=${open.cancelCollectionId && receipt ? orderLabelFor(receipt.orderNumber) : ""}
      .refundBill=${refund}
      .billStatus=${note}
      .api=${this.host.api()}
      .saleId=${open.saleId}
      .cancelCollectionId=${open.cancelCollectionId}
      .invoiceNumber=${this.host.result()?.invoiceNumber ?? ""}
      .orderLabel=${this.host.result()?.orderLabel ?? ""}
      .fullInvoice=${standsAsFullInvoice(this.host.result())}
      .receiptPrinter=${receiptPrinterOf(this.host.mayPrintReceipt(), this.host.deviceEquipment())}
      .namesLocale=${this.host.result()?.namesLocale ?? this.host.result()?.locale ?? ""}
      .session=${open.session}
      .corrections=${open.corrections}
      .refunds=${open.refunds}
      .fill=${open.fill}
      .capabilities=${this.host.capabilities()}
      .permissions=${this.host.permissions()}
      @give-back-close=${(event: CustomEvent<GiveBackCloseDetail>) => {
        event.stopPropagation();
        if (this.host.givingBack !== open) return;
        this.host.givingBack = null;
        void this.#readRefundableTenders(true);
        this.host.renderRoot().querySelector("till-ticket-view")?.readFullInvoice();
        if (event.detail?.destination === "find-bill") this.backToFindBill();
      }}
      @give-back-held=${(event: CustomEvent<{ held: boolean }>) => {
        event.stopPropagation();
        if (this.host.givingBack === open)
          this.host.setGivingBackHeld(event.detail.held ? open : null);
      }}
      @give-back-signed-out=${(event: Event) => {
        event.stopPropagation();
        if (this.host.givingBack === open) void this.host.onLogout();
      }}
    ></till-give-back-dialog>`;
  }

  backToFindBill(retire = false): void {
    if (this.host.historicalReceipt === null) return;
    if (this.host.navigation().read("till-payment") === "receipt")
      return this.host.navigation().closePayReceipt(null);
    const toOrigin = this.host.historicalReceipt.returnTo === "origin";
    if (!retire)
      return void this.host
        .navigation()
        .backFromFoundDocument(false, () => this.backToFindBill(true));
    this.clearFoundDocument();
    const drill = this.host.drill;
    const leave = () => {
      this.host.drill = drill;
      if (!toOrigin) return this.host.navigation().pushDrill({ kind: "find-bill" });
      this.host.navigation().popDrill();
      this.host.navigation().onHistory();
    };
    if (this.host.navigation().retireFoundDocument(false, leave))
      this.host.drill = { kind: "find-bill" };
  }

  clearFoundDocument(): void {
    this.cancelFindBillRead();
    this.host.historicalReceipt = null;
    this.host.documentDelivery().resetRefundPrint();
    this.host.setRefundableTenders([]);
    this.host.documentDelivery().cancelReprint();
    this.host.setErrorKey(undefined);
  }

  findBillBody(...sources: bills.BillSources): TemplateResult | typeof nothing {
    if (this.host.drill?.kind !== "find-bill" && this.host.historicalReceipt === null)
      return nothing;
    const snapshot = bills.billSnapshot(this.host, sources);
    return html`<till-find-bill-screen
      .capabilities=${this.host.capabilities()}
      .permissions=${this.host.permissions()}
      .equipment=${this.host.deviceEquipment()}
      slot="drill"
      ?hidden=${this.host.drill?.kind !== "find-bill"}
      .api=${this.host.api()}
      .busy=${this.host.findBillBusy()}
      .active=${this.host.drill?.kind === "find-bill"}
      .snapshot=${snapshot}
      @find-bill-payments=${(event: CustomEvent<string>) => {
        if (this.host.drill?.kind === "find-bill" && !this.host.findBillBusy())
          snapshot.payments(event.detail);
      }}
      @find-bill-open=${(event: CustomEvent<{ row: BillRow; timeZone?: string }>) =>
        bills.selectBill(this.host, this, event.detail)}
      @give-back-signed-out=${() => void this.host.onLogout()}
      @find-bill-back=${() => this.host.leaveFindBill()}
      @find-transaction-open=${(event: CustomEvent<TransactionOpen>) => void this.#onFindTransactionOpen(event)}
      @find-refund-open=${(event: CustomEvent<{ saleId: string }>) => void this.#onFindRefundOpen(event)}
    ></till-find-bill-screen>`;
  }
  #collectionObservation?: ReturnType<typeof collection.observeCollection>;
  get observation() {
    return this.#collectionObservation;
  }
  async onFindBillOpen(
    workingOrderId: string,
    reopened?: { paid: boolean } | "after-payment",
    unanswered?: StringKey,
  ): Promise<void> {
    const h = this.host;
    if (h.drill?.kind !== "find-bill" || h.findBillBusy()) return;
    h.deferredClose().foundSelectionChanged();
    const stop = this.startRead().signal;
    if (reopened === "after-payment") {
      await withinLimit(
        (signal) => this.#openBill(workingOrderId, stop, undefined, signal),
        TABLE_REQUEST_LIMIT_MS,
        stop,
      );
      return;
    }
    await this.#openBill(workingOrderId, stop, reopened, undefined, undefined, unanswered);
  }

  /** `unanswered` is the sentence for an earlier change to this bill that got no answer. */
  async #openBill(
    workingOrderId: string,
    signal: AbortSignal,
    reopened?: { paid: boolean },
    paymentRead?: AbortSignal,
    recorded?: RecordedCard,
    unanswered?: StringKey,
  ) {
    const h = this.host;
    const sayUnanswered = () => unanswered && h.setErrorKey(unanswered);
    const session = h.operatorSession();
    const api = h.api();
    const visit = this.visit;
    const current = () =>
      h.isConnected() &&
      api === h.api() &&
      h.drill?.kind === "find-bill" &&
      session === h.operatorSession() &&
      visit === this.visit;
    h.setFindBillBusy(true);
    h.setErrorKey(undefined);
    try {
      if (
        recorded &&
        recorded.refusal === undefined &&
        recorded.answer.outcome === "received" &&
        (recorded.answer.advanceSaleId || recorded.answer.invoiceNumber)
      ) {
        const advance = recorded.answer.advanceSaleId;
        const ticket = advance
          ? await api.getTransactionReceipt(advance, { signal })
          : await api.getFiledTicket(workingOrderId, { signal, receiptPreview: true });
        if (!current()) return;
        h.foundBillPay().received(workingOrderId, {
          ...ticket,
          restoredCard: { ref: recorded.ref, advanceSaleId: advance },
          payment: { ...recorded.payment, state: "received" },
        });
        return;
      }
      const showPaid = async () => {
        const result = await h.api().getFiledTicket(workingOrderId, {
          receiptPreview: true,
          ...(paymentRead && { signal: paymentRead }),
        });
        if (!current()) return;
        h.setResult(result);
        h.showTicket(workingOrderId, null);
        h.navigation().openFoundDocument();
      };
      if (reopened?.paid) return await showPaid();
      let row;
      try {
        row = await collection.readFoundBill(h, workingOrderId, paymentRead ?? signal);
      } catch (error) {
        if (unanswered && !definitelyRefused(error)) {
          if (current()) sayUnanswered();
          return;
        }
        if (!recorded || !isOrderGone(error)) throw error;
        if (!current()) return;
        if (recorded.refusal === "server.internal") return await showPaid();
        if (recorded.refusal === undefined && recorded.answer.outcome === "received") {
          h.showCardReceived();
          return;
        }
        throw error;
      }
      if (!current()) return;
      const pending = h.unansweredWholePayments.get(row.workingOrderId);
      const restored =
        pending === undefined &&
        row.restoredCardIds?.length &&
        h.capabilities().includes("integrated-card-payment") &&
        h.permissions().includes("payment.take")
          ? (await api.getBillBalance(workingOrderId, { signal })).payments.flatMap(
              (payment, index) =>
                payment.state === "pending" && row.restoredCardIds!.includes(payment.id)
                  ? [{ payment, number: index + 1 }]
                  : [],
            )
          : [];
      if (!current()) return;
      if (row.state !== "paid-not-handed-over") sayUnanswered();
      const presentedWithoutCounter =
        !this.#canLoadFoundCounterBill() && row.orderStatus === "placed" && row.partyId === null;
      if (
        recorded ||
        restored.length > 0 ||
        row.collectionStatus !== null ||
        pending !== undefined ||
        (row.pendingReader && h.readerOnly(row.workingOrderId)) ||
        (presentedWithoutCounter && !row.pendingReader)
      ) {
        const held = pending !== undefined || h.paymentChecks().billPaymentHeld(row.workingOrderId);
        if (!held && h.paymentsPaused()) return;
        const preparing =
          presentedWithoutCounter && !recorded && !reopened && !paymentRead && !held;
        if (preparing && bills.openPreparingOrder(h, row)) return;
        this.showCollection(row, restored, recorded);
        if (unanswered) {
          h.setErrorKey(undefined);
          h.setFindBillError(unanswered);
        }
        h.setFindingBill(true);
        return h.navigation().openPay(row.workingOrderId, "counter");
      }
      if (row.pendingReader || owingTableBill(row))
        return await collection.openBillPay(h, row, session);
      if (row.partyId !== null) return await bills.openParty(h, row.partyId, current);
      if (row.state === "paid-not-handed-over") {
        if (await collection.checkClosedPayment(h, workingOrderId, current)) return;
        return await showPaid();
      }
      if (row.orderStatus === "placed" && !h.paymentSent(row.workingOrderId) && h.paymentsPaused())
        return;
      if (row.orderStatus === "placed" && !reopened && !paymentRead && bills.openReadyOrder(h, row))
        return;
      await h.leave().coordinator.request({
        scopes: [h.basketOwner],
        reason: "navigation",
        proceed: async () => {
          if (!current()) return;
          if (row.orderStatus === "placed") {
            await h
              .loading()
              .onPayWaitingOrder(
                new CustomEvent("pay-waiting-order", { detail: { id: row.workingOrderId } }),
                () => !current(),
                signal,
              );
            if (current() && h.placement.store.id === row.workingOrderId) {
              rememberFailedCard(h.placement.store, row.failedCountedCard, row.stillOwed);
              h.onBackToCounter();
            }
          } else if (row.orderStatus === "open") {
            // The held list predates this bill; the Counter reads what was paid on it from there.
            const toCounter =
              reopened !== undefined && h.opening.resolveScreen("counter") === "counter";
            if (toCounter) await h.counterListRefresh().refreshHeldUntilNewest(() => !current());
            await h.loading().loadHeldOrder(row.workingOrderId, () => !current(), signal);
            if (!current() || h.placement.store.id !== row.workingOrderId) return;
            rememberFailedCard(h.placement.store, row.failedCountedCard, row.stillOwed);
            if (toCounter) return h.onTabSelect("counter", false, false, true);
            h.onBackToCounter();
            const unpaid = row.state !== "part-paid";
            if (!unpaid || !this.#canLoadFoundCounterBill()) {
              // Only a handheld's pay window offers the whole bill as a way to pay.
              const whole = unpaid && h.handheldMode();
              await h
                .paymentChecks()
                .openBillPaying(
                  whole ? "whole" : "contribution",
                  h.paymentChecks().counterPayLines(),
                  unpaid && !whole ? row.stillOwed : undefined,
                  {
                    surface: "counter",
                    billId: row.workingOrderId,
                    visit: session,
                    unpaidPark: unpaid,
                  },
                );
            }
          } else h.setErrorKey("held.stale");
        },
      });
    } catch (error) {
      if (!current()) return;
      await collection.handleOpeningError(h, workingOrderId, error, current);
    } finally {
      if (session === h.operatorSession() && visit === this.visit) h.setFindBillBusy(false);
    }
  }
  async rereadFoundInvoice(billId: string): Promise<void> {
    const before = this.observation;
    if (before?.billId !== billId) return;
    const api = this.host.api();
    const row = await api.getFindBill(billId).catch(() => undefined);
    if (row?.workingOrderId === billId && before === this.observation)
      this.#collectionObservation = { ...before, ...collection.invoiceUpdate(row) };
  }
  #canLoadFoundCounterBill(): boolean {
    return (
      this.host.opening.formFactor() === "till" &&
      this.host.opening.resolveScreen("counter") === "counter"
    );
  }

  releasePaidBill(open: PayingOrder): void {
    this.releaseFoundCounterBill(open);
    if (open.found) this.refreshPaidBill(open.billId);
  }

  releaseFoundCounterBill(open: PayingOrder): void {
    if (
      open.surface !== "counter" ||
      this.host.opening.activeTab() === "counter" ||
      this.#canLoadFoundCounterBill()
    )
      return;
    this.host.releaseCounterOrder(open.billId);
  }

  backToCollection(open: BillPaying): boolean {
    if (!open.found) return false;
    if (!this.host.findingBill()) {
      this.host.renderRoot().querySelector("till-find-bill-screen")?.readAgain();
      return false;
    }
    this.host.closeBillPaying();
    void collection.refreshCollection(this.host, this, open.billId, undefined, open);
    return true;
  }

  closeFoundPaid(): void {
    this.host.renderRoot().querySelector("till-find-bill-dialog")?.closeSaved();
    this.host.setFoundSlip(null);
    this.host.setFindingBill(false);
  }

  refreshPaidBill(billId: string): void {
    const pay = this.host.paymentChecks().billPaying;
    if (pay?.found && pay.billId === billId) this.host.closeBillPaying();
    if (this.host.findingBill() && this.host.collectionBill()?.workingOrderId === billId) {
      this.host.wholePay().closePresented();
      this.closeFoundPaid();
    }
    this.host.renderRoot().querySelector("till-find-bill-screen")?.readAgain();
  }

  foundWindowError(): FoundBillError | undefined {
    const h = this.host;
    return h.foundBillPay().windowError(h.findBillError(), h.unknownCardOutcome, h.paymentChecks());
  }

  async openReceiptFromPay(open: BillPaying, saleId: string, giveBack?: false): Promise<void> {
    if (this.host.paymentChecks().billPaying?.id !== open.id) return;
    const origin = this.host.drill;
    this.host.closeBillPaying();
    this.releaseFoundCounterBill(open);
    await this.openHistoricalReceipt(
      { saleId, workingOrderId: null, refundId: null, returnTo: "origin", giveBack },
      () => this.host.drill === origin,
    );
  }

  findBill() {
    this.host.opening.requestLeave(() => {
      this.cancelFindBillRead();
      this.host.setFindBillError(undefined);
      this.host.historicalReceipt = null;
      this.host.navigation().pushDrill({ kind: "find-bill" });
    });
  }
  closeWindow(detail: FindBillCloseDetail | null) {
    this.host.foundReopen().reset();
    this.host.setFoundSlip(null);
    this.host.navigation().dismissPay("counter");
    if (detail && "deferred" in detail)
      return this.host.deferredClose().openFound(this.host.collectionBill());
    const sale = detail && { ...detail, workingOrderId: null, refundId: null };
    if (sale) void this.openHistoricalReceipt(sale);
  }

  openFoundPay(billId: string, check?: boolean) {
    collection.openFoundPay(this.host, this, billId, check);
  }

  refreshCollection(billId: string, invoice?: number | { afterSave: number }) {
    return collection.refreshCollection(this.host, this, billId, invoice);
  }

  showCollection(
    row: Awaited<ReturnType<TillApi["getFindBill"]>>,
    restored?: BillLookupRow["restoredCards"],
    recorded?: RecordedCard,
    waiting = false,
  ) {
    const h = this.host;
    const pending = h.unansweredWholePayments.get(row.workingOrderId);
    this.#collectionObservation = collection.observeCollection(h, row, waiting);
    const bill = h.foundReopen().collection(row, pending, {
      fullInvoices: h.placement.fullInvoices(),
      capabilities: h.capabilities(),
      permissions: h.permissions(),
    });
    if (restored?.length) bill.restoredCards = restored;
    h.setCollectionBill(bill);
    h.setFindBillError(cardMessage(recorded));
  }

  collectionWindow() {
    const h = this.host;
    if (!h.findingBill()) return nothing;
    const bill = h.collectionBill();
    const sending = bill !== null && h.paymentChecks().billPaymentSending(bill.workingOrderId);
    return html`<till-find-bill-dialog
        .api=${h.api()}
        @card-recorded=${(event: CustomEvent<RecordedCard>) => {
          if (bill === null || bill !== h.collectionBill()) return;
          h.setFindingBill(false);
          h.setCollectionBill(null);
          if (event.detail.refusal === undefined) h.foundBillPay().refreshAfterConfirmation();
          void this.#openBill(
            bill.workingOrderId,
            this.startRead().signal,
            undefined,
            undefined,
            event.detail,
          );
        }}
        .bill=${bill}
        .behindPay=${(h.wholePay().presentedNow()?.found === true || h.paymentChecks().billPaying?.found !== undefined) && h.panelInset() > 0}
        .unconfirmed=${bill !== null && h.unansweredWholePayments.has(bill.workingOrderId)}
        .tenderUnanswered=${bill !== null && h.paymentChecks().unconfirmedTender(bill.workingOrderId)}
        .takesCash=${h.takesCash()}
        .takesManualCard=${h.capabilities().includes("hand-keyed-card-payment")}
        .takesReaderCard=${h.capabilities().includes("integrated-card-payment")}
        .busy=${h.findBillBusy()}
        .paymentSending=${sending}
        .cardUnanswered=${this.observation?.waiting || !!bill?.restoredCards || (bill !== null && h.unknownCardOutcome.has(bill.workingOrderId)) || (!sending && bill !== null && h.paymentChecks().billPaymentHeld(bill.workingOrderId))}
        .error=${this.foundWindowError()}
        .paymentSlip=${collection.foundSlipAction(h)}
        .reopen=${h.foundReopen().view(h.opening.tables(), h.zones())}
      ></till-find-bill-dialog
      >${h.foundReopen().render()}`;
  }
  ticketBody(message: unknown) {
    const h = this.host;
    const delivery = h.documentDelivery().view;
    if (h.historicalReceipt?.kind === "refund")
      return html`<till-refund-acknowledgment
        slot="drill"
        .acknowledgment=${h.historicalReceipt.acknowledgment}
        .busy=${h.findBillBusy() || delivery.refundPrintBusy}
        .canPrint=${h.mayPrintReceipt()}
        @refund-original=${(event: Event) => {
          event.stopPropagation();
          void this.openRefundOriginal();
        }}
        @back-to-find-bill=${() => this.backToFindBill()}
        >${message}</till-refund-acknowledgment
      >`;
    return html`<till-ticket-view
      .history=${h.historicalReceipt ? this.#history : undefined}
      .refundable=${h.giveBackOffered()}
      .refundableTenders=${h.refundableTenders()}
      .found=${h.historicalReceipt?.kind === "invoice" ? h.historicalReceipt.found : ""}
      @give-back-open=${() => this.openGiveBack()}
      .fullInvoiceApi=${h.capabilities().includes("take-orders") ? h.api() : undefined}
      .customerChangeApi=${h.capabilities().includes("take-orders") ? h.api() : undefined}
      @customer-change-open=${(event: CustomEvent<CustomerChangeOpen>) => h.customerChange().start(event.detail)}
      .saleId=${h.historicalReceipt?.saleId ?? ""}
      .fullInvoiceLine=${h.fullInvoice().lineFor(h.historicalReceipt) || h.customerChange().lineFor(h.historicalReceipt)}
      .fullInvoiceLineParts=${h.fullInvoice().lineFor(h.historicalReceipt) ? h.fullInvoice().partsFor(h.historicalReceipt) : h.customerChange().partsFor(h.historicalReceipt)}
      .fullInvoiceMade=${h.fullInvoice().madeFrom(h.historicalReceipt?.saleId)}
      @full-invoice-open=${(event: CustomEvent<{ saleId: string }>) => void h.fullInvoice().start(event.detail.saleId, h.result()?.invoiceNumber ?? "", h.historicalReceipt?.kind === "invoice" ? h.historicalReceipt.workingOrderId : null)}
      @full-invoice-show=${(event: CustomEvent<{ saleId: string }>) => void this.openReplacement(event.detail.saleId)}
      .historical=${h.historicalReceipt !== null}
      .receiptCopiesOnly=${h.documentDelivery().ticketDeliveryTarget()?.transaction === true}
      .historicalDelivery=${h.historicalReceipt?.kind === "invoice" && h.documentDelivery().ticketDeliveryTarget() !== undefined}
      .autoRefreshBillDelivery=${h.documentDelivery().billFullInvoice}
      .useDeviceInvoicePrinter=${delivery.useDeviceInvoicePrinter}
      @back-to-find-bill=${() => h.navigation().backFromFoundDocument(false, () => h.opening.requestLeave(() => this.backToFindBill()))}
      .backKey=${h.historicalReceipt?.returnTo === "origin" ? "action.back" : "floor.bills"}
      slot="drill"
      .result=${h.result()}
      .invoiceLocale=${h.invoiceLocale()}
      .originalReceiptAvailable=${delivery.originalReceiptAvailable}
      .originalReceiptPrint=${delivery.originalReceiptPrint}
      .originalReceiptBusy=${delivery.originalReceiptBusy}
      .originalReceiptReadFailed=${delivery.originalReceiptReadFailed}
      .deliveries=${delivery.invoiceDeliveries}
      .deliveriesReadFailed=${delivery.invoiceDeliveriesReadFailed}
      .invoicePrintersEnabled=${h.deviceId() !== undefined && h.documentDelivery().ticketDeliveryTarget() !== undefined}
      .invoiceEquipment=${delivery.invoiceEquipment}
      .receiptEquipment=${delivery.receiptEquipment}
      .deviceReceiptRole=${h.deviceEquipment()?.roles.find((role) => role.role === "receipt")}
      .copyLanguages=${h.documentDelivery().copyLanguages(h.result()?.locale)}
      .printAgain=${h.documentDelivery().printAgain}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => printAgainToggled(h.navigation(), event)}
      .invoicePrinterValue=${delivery.invoicePrinterValue}
      .invoicePrinterLoading=${delivery.invoicePrinterLoading}
      .invoicePrinterReadFailed=${delivery.invoicePrinterReadFailed}
      .invoicePrinterBlocked=${delivery.invoicePrinterBlocked}
      .invoicePrinterError=${delivery.invoicePrinterError}
      @invoice-printer-open=${(event: CustomEvent<{ role: "receipt" | "invoice" }>) => void h.documentDelivery().readInvoicePrinters(event.detail.role)}
      @equipment-change=${(event: CustomEvent<EquipmentChange>) => h.documentDelivery().onInvoiceEquipmentChange(event)}
      @invoice-printer-retry=${() => h.documentDelivery().onInvoicePrinterRetry()}
      .deliveryBusy=${delivery.invoiceDeliveryBusy}
      .deliveryRefusal=${delivery.invoiceDeliveryRefusal}
      .emailOpen=${delivery.invoiceEmailOpen}
      .emailRefusal=${delivery.invoiceEmailRefusal}
      .canPrintReceipt=${h.mayPrintReceipt()}
      .canOpenDrawer=${h.mayOpenDrawer()}
      >${message}</till-ticket-view
    >`;
  }
}
