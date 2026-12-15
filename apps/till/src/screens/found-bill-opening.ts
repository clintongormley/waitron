import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import { moneyPlus } from "../state/bill-payment.js";
import type { TillApi } from "../api/client.js";
import type { BillRow, TransactionOpen } from "../api/find-bill-types.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { CapabilityFlag } from "../layout.js";
import type { CounterError } from "../state/counter-error.js";
import type { Drill } from "../state/till-app-types.js";
import type { TillNavigation } from "../till-navigation.js";
import type { CancellingItem } from "../state/bill-windows.js";
import type { ItemCancellation } from "./item-cancellation.js";
import type { TillDeferredClose } from "./till-deferred-close.js";
import type {
  HistoricalReceipt,
  HistoricalReceiptOpening,
  TillDocumentDelivery,
} from "./till-document-delivery.js";
import { standsAsFullInvoice } from "./ticket-delivery.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import { NO_RECEIPT_PRINTER } from "../widgets/give-back-dialog.js";
import type { GiveBackCloseDetail, GiveBackFill } from "../widgets/give-back-dialog.js";
import { GiveBackSession } from "../state/give-back.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import {
  TenderRefundAttempts,
  TenderRefundSession,
  type TenderRefundScope,
} from "../state/tender-refund.js";

export type GivingBack = {
  saleId: string;
  session: GiveBackSession;
  corrections: InvoiceCorrectionSession;
  refunds: TenderRefundSession;
  fill: GiveBackFill | null;
};

interface FoundBillOpeningHost {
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
  drill: Drill | undefined;
  setErrorKey(value: CounterError | undefined): void;
  findBillBusy(): boolean;
  setFindBillBusy(value: boolean): void;
  historicalReceipt: HistoricalReceipt | null;
  refundableTenders(): RefundableTender[];
  setRefundableTenders(value: RefundableTender[]): void;
  result(): TillSaleResult | undefined;
  setResult(value: TillSaleResult | undefined): void;
  setTicketWorkingOrderId(value: string | undefined): void;
  givingBack: GivingBack | null;
  setGivingBackHeld(value: object | null): void;
  showTicket(id: string | undefined, historical: HistoricalReceipt): void;
  refundMethodAllowed(row: RefundableTender): boolean;
  onLogout(): void;
  onFindBillOpen(id: string): void;
  leaveFindBill(): void;
}

export class FoundBillOpening {
  #invoiceRecoveryVisit = 0;
  #findBillRead?: AbortController;
  readonly #tenderRefundAttempts = new TenderRefundAttempts();
  #tenderRefundScope?: TenderRefundScope;
  #tenderRefundSession?: TenderRefundSession;
  /** One per sign-in and server: a window opened again before a press's answer came shares the
   * session that sent it, which remembers the answer. */
  #giveBackSession?: GiveBackSession;
  #tenderRefundRead = 0;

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
    if (this.host.drill?.kind !== "find-bill") return;
    this.host.deferredClose().foundSelectionChanged();
    await this.openHistoricalReceipt({
      saleId: detail.row.saleId,
      workingOrderId: detail.row.workingOrderId,
      refundId: detail.row.type === "refund" ? detail.row.refundId : null,
      found: detail.found,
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
        this.host.setResult(result);
        this.host.showTicket(workingOrderId ?? undefined, {
          kind: "invoice",
          saleId,
          workingOrderId,
          returnTo: row.returnTo ?? "find-bill",
          found: row.found,
        });
      }
      if (fromFindBill) this.host.navigation().openFoundDocument();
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
            this.openGiveBack(false, fill);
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
          (row.method === "cash" || row.method === "card") &&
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
      return (
        new GiveBackSession(this.#tenderRefundScope, this.host.api()).read(receipt.saleId) !== null
      );
    } catch {
      return true;
    }
  }

  /** With `underWay`, opens on a receipt whose give-back is under way, which may have nothing left
   * to start: the window reads it and opens on what is left to do. */
  openGiveBack(underWay = false, fill?: GiveBackFill): void {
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
      (!underWay && !this.offersGiveBack())
    )
      return;
    this.host.givingBack = {
      saleId: receipt.saleId,
      session,
      corrections: new InvoiceCorrectionSession(scope, this.host.api()),
      refunds,
      fill: fill ?? null,
    };
  }

  renderGiveBack(): TemplateResult | typeof nothing {
    const open = this.host.givingBack;
    if (!open) return nothing;
    return html`<till-give-back-dialog
      .api=${this.host.api()}
      .saleId=${open.saleId}
      .invoiceNumber=${this.host.result()?.invoiceNumber ?? ""}
      .orderLabel=${this.host.result()?.orderLabel ?? ""}
      .fullInvoice=${standsAsFullInvoice(this.host.result())}
      .receiptPrinter=${this.host.mayPrintReceipt() ? this.host.deviceEquipment()?.roles.find((role) => role.role === "receipt") : NO_RECEIPT_PRINTER}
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

  findBillBody(): TemplateResult | typeof nothing {
    if (this.host.drill?.kind !== "find-bill" && this.host.historicalReceipt === null)
      return nothing;
    return html`<till-find-bill-screen
      slot="drill"
      ?hidden=${this.host.drill?.kind !== "find-bill"}
      .api=${this.host.api()}
      .busy=${this.host.findBillBusy()}
      .active=${this.host.drill?.kind === "find-bill"}
      @find-bill-open=${(event: CustomEvent<{ row: BillRow }>) =>
        void this.host.onFindBillOpen(event.detail.row.workingOrderId)}
      @find-bill-back=${() => this.host.leaveFindBill()}
      @find-transaction-open=${(event: CustomEvent<TransactionOpen>) => void this.#onFindTransactionOpen(event)}
      @find-refund-open=${(event: CustomEvent<{ saleId: string }>) => void this.#onFindRefundOpen(event)}
    ></till-find-bill-screen>`;
  }
}
