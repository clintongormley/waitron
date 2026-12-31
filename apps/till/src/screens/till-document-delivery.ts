import { PayEmail } from "../state/pay-email.js";
import { TickingClock } from "@waitron/ui";
import type { LitElement } from "lit";
import { diag } from "../diagnostics.js";
import { isBoxUnreachable, type TillApi } from "../api/client.js";
import type { DeviceEquipment, EquipmentChange, RoleEquipment } from "../api/device-session-api.js";
import type { InvoiceDeliveryStatus, OriginalReceiptPrint } from "../api/invoice-delivery-api.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { TillSaleResult, TransactionReceipt } from "../api/payments-api.js";
import type { TenderRefundAcknowledgment } from "../api/tender-refund-types.js";
import { READ_LIMIT_MS, limited } from "../api/till-request.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import type { CounterError } from "../state/counter-error.js";
import { resendUnanswered } from "../state/draft-request.js";
import { counterError } from "../state/refusal-errors.js";
import { reprintErrorKey } from "../state/sale-refusals.js";
import { UnprintedReceipts, type BillPlace } from "../state/unprinted-receipts.js";
import type {
  InvoiceEmailRefusal,
  InvoiceEmailSendDetail,
} from "../widgets/invoice-email-dialog.js";
import type { ReprintLanguageDetail } from "../widgets/reprint-language-dialog.js";
import type { PrintAgainChoice } from "./print-again-sheet.js";
import {
  DELIVERY_REREAD_MS,
  deliversAsFullInvoice,
  isCorrectiveFullInvoice,
  emailTicketInvoice,
  invoiceDeliveryRefusalOf,
  invoicePrintDestination,
  readTicketInvoiceDelivery,
  readTicketReceiptPrint,
  retryTicketEmail,
  shouldRereadDelivery,
  ticketDeliveryTarget,
  type TicketDeliveryTarget,
} from "./ticket-delivery.js";

export type HistoricalReceipt =
  | {
      kind: "invoice";
      saleId: string;
      workingOrderId: string | null;
      returnTo: "find-bill" | "origin";
      /** The Find a bill row's place, time and person, when it was opened from one. */
      found?: string;
      /** How this till has just closed its bill. */
      closed?: string;
    }
  | {
      kind: "refund";
      refundId: string;
      saleId: string;
      acknowledgment: TenderRefundAcknowledgment;
      returnTo: "find-bill";
    };

/** A finished sale `till-app` opens on its receipt, or on a refund's acknowledgment. */
export interface HistoricalReceiptOpening {
  paymentId?: string;
  saleId: string;
  workingOrderId: string | null;
  refundId: string | null;
  returnTo?: "origin";
  giveBack?: false | "collection";
  found?: string | ((issued: TransactionReceipt) => string);
  closed?: string;
}

interface ReceiptCopyChoice {
  workingOrderId: string;
  filedLanguage?: string;
  refundId?: string;
}

interface DocumentDeliveryView {
  originalReceiptAvailable: boolean;
  originalReceiptPrint?: OriginalReceiptPrint;
  originalReceiptBusy: boolean;
  printOffline?: boolean;
  emailOffline?: boolean;
  originalReceiptReadFailed: boolean;
  invoiceDeliveries?: InvoiceDeliveryStatus | null;
  invoiceDeliveriesReadFailed: boolean;
  invoiceEquipment?: RoleEquipment;
  receiptEquipment?: RoleEquipment;
  invoicePrinterLoading: boolean;
  invoicePrinterReadFailed: boolean;
  invoicePrinterBlocked: boolean;
  invoicePrinterError: string;
  invoicePrinterValue?: string;
  useDeviceInvoicePrinter: boolean;
  invoiceDeliveryBusy: boolean;
  invoiceDeliveryRefusal?: { code?: string };
  invoiceEmailOpen: boolean;
  invoiceEmailRefusal?: InvoiceEmailRefusal;
  /** The address the box last accepted for this document. */
  invoiceEmailedTo?: string;
  refundPrintBusy: boolean;
  reprintAsking: ReceiptCopyChoice | null;
}

interface TillDocumentDeliveryCallbacks {
  api(): TillApi;
  operatorSession(): number;
  signedIn(): boolean;
  billPlace(billId: string): BillPlace;
  result(): TillSaleResult | undefined;
  orderId(): string | undefined;
  historicalReceipt(): HistoricalReceipt | null;
  setHistoricalReceipt(receipt: HistoricalReceipt): void;
  billRefundAcknowledgment(): TenderRefundAcknowledgment | null;
  setBillRefundAcknowledgment(acknowledgment: TenderRefundAcknowledgment): void;
  findBillBusy(): boolean;
  ticketDrillOpen(): boolean;
  settlementOpen(): boolean;
  live(): TillLiveConnection | undefined;
  deviceId(): string | undefined;
  canChoosePrinter(): boolean;
  mayPrintReceipt(): boolean;
  equipment(): DeviceEquipment | null;
  readEquipment(): Promise<boolean>;
  saveEquipment(
    event: CustomEvent<EquipmentChange>,
  ): Promise<DeviceEquipment | { error: string } | undefined>;
  receiptLanguages(): string[];
  reportError(error: CounterError | undefined): void;
  /** Told after each read of the ticket's invoice deliveries lands in `view`. */
  invoiceDeliveriesRead(): void;
}

function recordOwedFailure(error: unknown) {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  diag.record(
    "warn",
    "receipt.owed_request_failed",
    typeof code === "string"
      ? { code }
      : { errorType: error instanceof Error ? error.name : "Unknown" },
  );
}

export class TillDocumentDelivery {
  readonly #view: DocumentDeliveryView = {
    originalReceiptAvailable: false,
    originalReceiptBusy: false,
    originalReceiptReadFailed: false,
    invoiceDeliveriesReadFailed: false,
    invoicePrinterLoading: false,
    invoicePrinterReadFailed: false,
    invoicePrinterBlocked: false,
    invoicePrinterError: "",
    useDeviceInvoicePrinter: false,
    invoiceDeliveryBusy: false,
    invoiceEmailOpen: false,
    refundPrintBusy: false,
    reprintAsking: null,
  };
  #invoicePrinterPick = 0;
  #documentPrinterRole: "receipt" | "invoice" = "invoice";
  #invoicePrinterReads = 0;
  #invoiceDeliveryReads = 0;
  #invoicePrinterChoice?: EquipmentChange;
  #invoicePrinterSaved = false;
  readonly #deliveryClock: TickingClock;
  readonly payEmail = new PayEmail();
  readonly unprinted: UnprintedReceipts;
  #receiptPrintVisit = 0;
  #refundPrint?: object;

  constructor(
    private readonly host: LitElement,
    private readonly callbacks: TillDocumentDeliveryCallbacks,
  ) {
    this.unprinted = new UnprintedReceipts(host, (id) => callbacks.billPlace(id));
    this.#deliveryClock = new TickingClock(host, DELIVERY_REREAD_MS, undefined, {
      startOnConnect: false,
    });
  }

  get view(): Readonly<DocumentDeliveryView> {
    return this.#view;
  }

  #update(changes: Partial<DocumentDeliveryView>): void {
    if (
      Object.entries(changes).every(([key, value]) =>
        Object.is(this.#view[key as keyof DocumentDeliveryView], value),
      )
    )
      return;
    Object.assign(this.#view, changes);
    this.host.requestUpdate();
  }

  showTicket(invoiceIssuedNow: boolean): void {
    this.#receiptPrintVisit++;
    this.#update({
      originalReceiptPrint: undefined,
      originalReceiptReadFailed: false,
      originalReceiptBusy: false,
      invoiceDeliveries: undefined,
      invoiceDeliveriesReadFailed: false,
      invoiceEquipment: undefined,
      receiptEquipment: undefined,
      invoicePrinterValue: undefined,
      invoicePrinterLoading: false,
      invoicePrinterReadFailed: false,
      invoicePrinterBlocked: false,
      invoicePrinterError: "",
    });
    this.#invoicePrinterChoice = undefined;
    this.#invoicePrinterSaved = false;
    this.#update({
      useDeviceInvoicePrinter: false,
      invoiceDeliveryBusy: false,
      invoiceDeliveryRefusal: undefined,
      invoiceEmailOpen: false,
      invoiceEmailRefusal: undefined,
      invoiceEmailedTo: undefined,
    });
    this.stopDeliveryReread();
    this.#update({ originalReceiptAvailable: invoiceIssuedNow });
  }

  clearTicket(): void {
    this.#receiptPrintVisit++;
    this.stopDeliveryReread();
    this.#update({ invoiceEmailOpen: false });
  }

  showHistoricalRefund(): void {
    this.#update({ originalReceiptAvailable: false });
    this.#receiptPrintVisit++;
    this.stopDeliveryReread();
  }

  clearOriginalAvailability(): void {
    this.#update({ originalReceiptAvailable: false });
  }

  resetRefundPrint(): void {
    this.#refundPrint = undefined;
    this.#update({ refundPrintBusy: false });
  }

  cancelReprint(): void {
    this.#update({ reprintAsking: null });
  }

  async refreshForLive(live: TillLiveConnection): Promise<void> {
    const target = this.ticketDeliveryTarget();
    const session = this.callbacks.operatorSession();
    const visit = this.#receiptPrintVisit;
    if (
      !this.host.isConnected ||
      this.callbacks.live() !== live ||
      target === undefined ||
      !this.#ticketIsCurrent(target, session, visit)
    )
      return;
    if (deliversAsFullInvoice(this.callbacks.result()))
      await this.#readTicketDelivery(target, session, visit);
    else await this.#readReceiptPrint(target, session, visit);
  }

  async onReprint(): Promise<void> {
    const receipt = this.callbacks.historicalReceipt();
    if (receipt?.kind === "refund") {
      if (
        receipt.acknowledgment.printQueued ||
        this.#view.refundPrintBusy ||
        this.callbacks.findBillBusy() ||
        this.#view.reprintAsking !== null
      )
        return;
      if (receipt.acknowledgment.parent === "sale" && this.callbacks.receiptLanguages().length > 1)
        this.#update({
          reprintAsking: {
            workingOrderId: receipt.saleId,
            refundId: receipt.refundId,
          },
        });
      else await this.sendRefundReprint(receipt.refundId);
      return;
    }
    const orderId = this.callbacks.orderId();
    // A found receipt prints from Print again's sheet.
    if (receipt !== null || orderId === undefined) return;
    await this.reprint(orderId, this.callbacks.result()?.locale);
  }

  /** Settles, never rejects, once the request is answered or given up. */
  askForOwedReceipt(): Promise<unknown> | undefined {
    const owed = this.callbacks.orderId();
    if (!this.callbacks.settlementOpen() || owed === undefined) return;
    const advance = this.callbacks.result()?.restoredCard?.advanceSaleId;
    if (advance) {
      if (
        this.callbacks.mayPrintReceipt() &&
        this.#view.originalReceiptPrint?.status === "not_queued" &&
        !this.#view.originalReceiptBusy &&
        !this.#view.invoiceDeliveryBusy &&
        this.#view.invoiceDeliveries?.originalCompleted === false &&
        !this.#view.invoiceDeliveries.history.some(
          (a) => a.designation === "original" && a.status !== "failed",
        )
      )
        return this.callbacks
          .api()
          .reprintTransaction(advance)
          .catch(() => undefined);
      return;
    }
    return this.printOwedReceipt(owed);
  }

  readonly #betweenShifts = new WeakMap<TillApi, Set<string>>();

  retryOwedReceipts(): void {
    const owed = this.#betweenShifts.get(this.callbacks.api());
    owed?.forEach((id) => void this.printOwedReceipt(id, true, { says: false }));
    owed?.clear();
  }

  /** The receipt of a bill whose invoice was issued with no receipt window to close. `says` is false
   * where something else tells staff it did not print, or nobody now signed in asked. */
  printOwedReceipt(
    billId: string,
    signedIn = true,
    { says = true }: { says?: boolean } = {},
  ): Promise<boolean | void> | undefined {
    const email = this.payEmail.send(
      this.callbacks.api(),
      billId,
      this.callbacks.operatorSession(),
    );
    void email?.then((went) => went && this.unprinted.remove(billId)).catch(() => {});
    if (email) return email.catch(recordOwedFailure);
    if (!this.callbacks.mayPrintReceipt()) return;
    if (!signedIn) {
      const api = this.callbacks.api();
      const owed = this.#betweenShifts.get(api) ?? new Set<string>();
      this.#betweenShifts.set(api, owed.add(billId));
    }
    return this.#sendOwedPrint(billId, says && signedIn && this.callbacks.signedIn());
  }

  async #sendOwedPrint(billId: string, says: boolean): Promise<void> {
    const [api, session] = [this.callbacks.api(), this.callbacks.operatorSession()];
    const live = () => session === this.callbacks.operatorSession();
    const ask = says ? this.unprinted.asked(billId) : undefined;
    const send = async (signal: AbortSignal) => {
      try {
        await api.printReceipt(billId, { ifOwed: true, signal });
      } catch (error) {
        recordOwedFailure(error);
        throw error;
      }
    };
    const limit = limited(READ_LIMIT_MS);
    try {
      await resendUnanswered(send, limit.signal, live);
      this.unprinted.remove(billId);
    } catch {
      if (ask) void this.unprinted.add(api, billId, ask, live);
    } finally {
      limit.done();
    }
  }

  /** Prints a filed sale's receipt again: with several receipt languages the dialog asks which first. */
  async reprint(workingOrderId: string, filedLanguage: string | undefined): Promise<void> {
    this.callbacks.reportError(undefined);
    if (this.copyLanguages(filedLanguage).length > 1) {
      this.#update({ reprintAsking: { workingOrderId, filedLanguage } });
      return;
    }
    await this.#sendReprint(workingOrderId);
  }

  async #sendReprint(workingOrderId: string, language?: string): Promise<void> {
    const target = this.ticketDeliveryTarget();
    const send = () =>
      this.callbacks.result()?.restoredCard?.advanceSaleId && target
        ? this.callbacks.api().reprintTransaction(target.id, language)
        : language === undefined
          ? this.callbacks.api().reprint(workingOrderId)
          : this.callbacks.api().reprint(workingOrderId, language);
    if (deliversAsFullInvoice(this.callbacks.result()) && target !== undefined) {
      await this.#deliveryAction(target, send);
      return;
    }
    try {
      await send();
      if (!target?.transaction) this.unprinted.remove(workingOrderId);
    } catch (error) {
      this.callbacks.reportError(reprintErrorKey(error));
    }
  }

  /** Print again's sheet on a found receipt: its original or a copy on the receipt printer chosen
   * for this print only, or a full invoice whole on one of its own printers. Answers the refusal's
   * words, or undefined once sent or once the receipt or person on screen has changed. */
  readonly printAgain = async (
    choice: PrintAgainChoice,
    original: boolean,
  ): Promise<string | undefined> => {
    const receipt = this.callbacks.historicalReceipt();
    if (receipt?.kind !== "invoice") return undefined;
    const api = this.callbacks.api();
    const session = this.callbacks.operatorSession();
    const { printerId } = choice;
    const target = this.ticketDeliveryTarget();
    const words = ({ code }: { code?: string }) =>
      codeMessage(
        original && code === "receipt.no_printer"
          ? "invoice_delivery.receipt_unavailable"
          : (code ?? ""),
      );
    let refusal: string | undefined;
    if (choice.whole && printerId !== undefined && target !== undefined) {
      await this.#deliveryAction(target, this.#invoicePrint(target, printerId), {
        refused: (refused) => (refusal = words(refused)),
      });
      return refusal;
    }
    if (original && target?.transaction === false) {
      // A bill's original prints on the device's own receipt printer: its route takes no printer.
      await this.onPrintReceipt(false, (error) => {
        refusal =
          typeof error !== "string"
            ? codeMessage("code" in error ? error.code : "")
            : error === "receipt.error"
              ? codeMessage("")
              : t(error);
      });
      return refusal;
    }
    const copy = () => api.reprintTransaction(receipt.saleId, choice.language, printerId);
    if (target === undefined)
      return copy().then(
        () => undefined,
        (error: unknown) =>
          this.host.isConnected &&
          this.callbacks.historicalReceipt() === receipt &&
          session === this.callbacks.operatorSession()
            ? words(invoiceDeliveryRefusalOf(error))
            : undefined,
      );
    await this.#deliveryAction(target, copy, { refused: (refused) => (refusal = words(refused)) });
    return refusal;
  };

  async onReprintLanguage(event: CustomEvent<ReprintLanguageDetail>): Promise<void> {
    const asking = this.#view.reprintAsking;
    this.cancelReprint();
    if (asking?.refundId !== undefined) {
      const receipt = this.callbacks.historicalReceipt();
      if (
        receipt?.kind === "refund" &&
        receipt.refundId === asking.refundId &&
        this.callbacks.receiptLanguages().includes(event.detail.language)
      )
        await this.sendRefundReprint(asking.refundId, event.detail.language);
    } else if (asking !== null)
      await this.#sendReprint(asking.workingOrderId, event.detail.language);
  }

  async sendRefundReprint(refundId: string, language?: string): Promise<void> {
    const receipt = this.callbacks.historicalReceipt();
    const bill = this.callbacks.billRefundAcknowledgment();
    const acknowledgment = bill ?? (receipt?.kind === "refund" ? receipt.acknowledgment : null);
    if (
      acknowledgment === null ||
      acknowledgment.refund.id !== refundId ||
      acknowledgment.printQueued ||
      this.#view.refundPrintBusy ||
      (bill === null && !this.callbacks.ticketDrillOpen())
    )
      return;
    const operation = (this.#refundPrint = {});
    const api = this.callbacks.api(),
      session = this.callbacks.operatorSession();
    const current = () =>
      this.host.isConnected &&
      this.callbacks.api() === api &&
      session === this.callbacks.operatorSession() &&
      this.callbacks.historicalReceipt() === receipt &&
      this.callbacks.billRefundAcknowledgment() === bill &&
      this.#refundPrint === operation;
    this.#update({ refundPrintBusy: true });
    this.callbacks.reportError(undefined);
    try {
      await api.reprintTenderRefund(refundId, language);
    } catch (error) {
      if (current()) {
        const refusal = reprintErrorKey(error);
        this.callbacks.reportError(
          refusal === "receipt.error" ? "refund_ack.print_failed" : refusal,
        );
      }
      return;
    } finally {
      if (current()) this.#update({ refundPrintBusy: false });
    }
    if (!current()) return;
    if (bill !== null) this.callbacks.setBillRefundAcknowledgment({ ...bill, printQueued: true });
    else if (receipt?.kind === "refund")
      this.callbacks.setHistoricalReceipt({
        ...receipt,
        acknowledgment: { ...receipt.acknowledgment, printQueued: true },
      });
    await this.host.updateComplete;
    this.host.shadowRoot!.querySelector("till-refund-acknowledgment")?.focusBack();
  }

  /** The languages a copy may print in: the offered ones, and the sale's own when it is not one. */
  copyLanguages(filedLanguage: string | undefined): string[] {
    const languages = this.callbacks.receiptLanguages();
    return filedLanguage === undefined || languages.includes(filedLanguage)
      ? languages
      : [...languages, filedLanguage];
  }

  ticketDeliveryTarget(): TicketDeliveryTarget | undefined {
    const advance = this.callbacks.result()?.restoredCard?.advanceSaleId;
    if (advance) return { id: advance, transaction: true };
    return ticketDeliveryTarget(
      this.callbacks.historicalReceipt(),
      this.callbacks.result(),
      this.callbacks.orderId(),
    );
  }

  get billFullInvoice(): boolean {
    return (
      this.callbacks.result()?.invoiceType === "F1" &&
      this.ticketDeliveryTarget()?.transaction === false
    );
  }

  #ticketIsCurrent(target: TicketDeliveryTarget, session: number, visit: number): boolean {
    const currentTarget = this.ticketDeliveryTarget();
    return (
      this.#receiptPrintVisit === visit &&
      currentTarget?.id === target.id &&
      currentTarget.transaction === target.transaction &&
      this.callbacks.operatorSession() === session &&
      (this.callbacks.settlementOpen() || this.callbacks.ticketDrillOpen())
    );
  }

  readonly onRefreshReceipt = (event: CustomEvent & { read?: Promise<void> }): void => {
    event.read = this.refreshReceiptPrint(event);
  };

  readonly refreshReceiptPrint = async (event?: CustomEvent): Promise<void> => {
    const target = this.ticketDeliveryTarget();
    if (target === undefined || this.#view.originalReceiptBusy) return;
    const session = this.callbacks.operatorSession();
    const visit = this.#receiptPrintVisit;
    this.#update({ originalReceiptBusy: true });
    try {
      if (!target.transaction && event?.detail !== "read-only") {
        const email = this.payEmail.send(this.callbacks.api(), target.id, session);
        if (email) {
          try {
            if (await email) this.unprinted.remove(target.id);
          } catch (error) {
            if (this.#ticketIsCurrent(target, session, visit))
              this.#refusedInSection(invoiceDeliveryRefusalOf(error));
          }
          if (!this.#ticketIsCurrent(target, session, visit)) return;
        }
      }
      await this.#readTicketDelivery(target, session, visit);
    } finally {
      if (this.#ticketIsCurrent(target, session, visit))
        this.#update({ originalReceiptBusy: false });
    }
  };

  #readTicketDelivery(target: TicketDeliveryTarget, session: number, visit: number) {
    return Promise.all([
      this.#readReceiptPrint(target, session, visit),
      this.#readInvoiceDeliveries(target, session, visit),
    ]);
  }

  async #readReceiptPrint(
    target: TicketDeliveryTarget,
    session: number,
    visit: number,
  ): Promise<void> {
    try {
      const status = await readTicketReceiptPrint(this.callbacks.api(), target);
      if (!this.#ticketIsCurrent(target, session, visit)) return;
      this.#update({ originalReceiptPrint: status, originalReceiptReadFailed: false });
    } catch (error) {
      if (!this.#ticketIsCurrent(target, session, visit)) return;
      this.#update({ originalReceiptReadFailed: true, printOffline: isBoxUnreachable(error) });
      if (deliversAsFullInvoice(this.callbacks.result()))
        this.#scheduleDeliveryReread(target, session, visit);
    }
  }

  async #readInvoiceDeliveries(
    target: TicketDeliveryTarget,
    session: number,
    visit: number,
  ): Promise<void> {
    const read = ++this.#invoiceDeliveryReads;
    try {
      const fullInvoice = deliversAsFullInvoice(this.callbacks.result());
      const status = await readTicketInvoiceDelivery(this.callbacks.api(), target, fullInvoice);
      if (!this.#ticketIsCurrent(target, session, visit) || read !== this.#invoiceDeliveryReads)
        return;
      this.#update({ invoiceDeliveries: status, invoiceDeliveriesReadFailed: false });
      this.callbacks.invoiceDeliveriesRead();
      if (this.#view.invoicePrinterBlocked && this.#invoicePrinterSaved) {
        const offered = status?.actions.print?.printers[0];
        const confirmed =
          status != null &&
          (offered === undefined || offered.id === this.#view.invoiceEquipment?.resolved?.id);
        this.#update({
          invoicePrinterBlocked: !confirmed,
          invoicePrinterError: confirmed ? "" : t("invoice.delivery_read_failed"),
        });
      }
    } catch (error) {
      if (!this.#ticketIsCurrent(target, session, visit) || read !== this.#invoiceDeliveryReads)
        return;
      this.#update({ invoiceDeliveriesReadFailed: true, emailOffline: isBoxUnreachable(error) });
      if (this.#view.invoicePrinterBlocked && this.#invoicePrinterSaved)
        this.#update({ invoicePrinterError: t("invoice.delivery_read_failed") });
    }
    this.#scheduleDeliveryReread(target, session, visit);
  }

  async readInvoicePrinters(role: "receipt" | "invoice" = "invoice"): Promise<void> {
    const target = this.ticketDeliveryTarget();
    if (target === undefined || this.callbacks.deviceId() === undefined) return;
    const session = this.callbacks.operatorSession();
    const visit = this.#receiptPrintVisit;
    if (role !== this.#documentPrinterRole) {
      this.#documentPrinterRole = role;
      this.#invoicePrinterPick++;
      this.#invoicePrinterChoice = undefined;
      this.#invoicePrinterSaved = false;
      this.#update({
        invoicePrinterBlocked: false,
        invoicePrinterValue: undefined,
        invoicePrinterError: "",
      });
    }
    const read = ++this.#invoicePrinterReads;
    const pick = this.#invoicePrinterPick;
    this.#update({ invoicePrinterLoading: true });
    const answered = await this.callbacks.readEquipment();
    if (!this.#ticketIsCurrent(target, session, visit) || read !== this.#invoicePrinterReads)
      return;
    this.#update({ invoicePrinterLoading: false, invoicePrinterReadFailed: !answered });
    if (answered && pick === this.#invoicePrinterPick) {
      const equipment = this.callbacks.equipment();
      this.#update({
        invoiceEquipment: equipment?.roles.find((each) => each.role === "invoice"),
        receiptEquipment: equipment?.roles.find((each) => each.role === "receipt"),
      });
      if (!this.#view.invoicePrinterBlocked) {
        this.#update({ invoicePrinterValue: undefined });
        const offered = this.#view.invoiceDeliveries?.actions.print?.printers[0]?.id;
        const resolved = this.#view.invoiceEquipment?.resolved;
        const usable = role === "invoice" || resolved?.available ? resolved?.id : undefined;
        if (
          (role === "invoice" ||
            (offered !== undefined && this.callbacks.historicalReceipt() !== null)) &&
          deliversAsFullInvoice(this.callbacks.result()) &&
          usable !== offered
        ) {
          if (role === "invoice") {
            this.#invoicePrinterSaved = true;
            this.#update({ invoicePrinterBlocked: true });
            await this.#readInvoiceDeliveries(target, session, visit);
          } else await this.#readTicketDelivery(target, session, visit);
        }
      }
    }
  }

  onInvoiceEquipmentChange(event: CustomEvent<EquipmentChange>): void {
    event.stopPropagation();
    void this.chooseInvoicePrinter(event.detail);
  }

  onInvoicePrinterRetry(): void {
    if (this.#invoicePrinterSaved) void this.refreshReceiptPrint();
    else if (this.#invoicePrinterChoice) void this.chooseInvoicePrinter(this.#invoicePrinterChoice);
  }

  async chooseInvoicePrinter(
    change: EquipmentChange,
  ): Promise<DeviceEquipment | { error: string } | undefined> {
    const target = this.ticketDeliveryTarget();
    if (
      target === undefined ||
      this.callbacks.deviceId() === undefined ||
      !this.callbacks.canChoosePrinter() ||
      (change.role !== "invoice" && change.role !== "receipt")
    )
      return;
    const session = this.callbacks.operatorSession();
    const visit = this.#receiptPrintVisit;
    const pick = ++this.#invoicePrinterPick;
    const current = () =>
      this.#ticketIsCurrent(target, session, visit) && pick === this.#invoicePrinterPick;
    this.#documentPrinterRole = change.role;
    this.#invoicePrinterChoice = change;
    this.#update({
      invoicePrinterValue: change.selection === "default" ? "" : change.selection.id,
      invoicePrinterBlocked: true,
    });
    this.#invoicePrinterSaved = false;
    this.#update({ invoicePrinterError: "" });
    const stored = await this.callbacks.saveEquipment(
      new CustomEvent("equipment-change", { detail: change }),
    );
    if (!current()) return stored;
    if (stored === undefined || "error" in stored) {
      this.#update({ invoicePrinterError: stored?.error ?? t("pay_equipment.not_saved") });
      await this.readInvoicePrinters(change.role);
      return stored;
    }
    this.#update({
      invoiceEquipment: stored.roles.find((role) => role.role === "invoice"),
      receiptEquipment: stored.roles.find((role) => role.role === "receipt"),
    });
    this.#invoicePrinterSaved = true;
    this.#update({ invoicePrinterValue: undefined });
    if (change.role === "receipt") this.#update({ invoicePrinterBlocked: false });
    else {
      this.#update({ useDeviceInvoicePrinter: this.#view.invoiceEquipment?.resolved != null });
      await this.#readInvoiceDeliveries(target, session, visit);
    }
    return stored;
  }

  #scheduleDeliveryReread(target: TicketDeliveryTarget, session: number, visit: number): void {
    this.stopDeliveryReread();
    const stale =
      this.#view.invoiceDeliveriesReadFailed ||
      this.#view.originalReceiptReadFailed ||
      (this.#view.invoicePrinterBlocked && this.#invoicePrinterSaved);
    const live = this.callbacks.live()?.up;
    if (
      !shouldRereadDelivery(
        this.#view.invoiceDeliveries,
        deliversAsFullInvoice(this.callbacks.result()),
        live,
        stale,
      )
    )
      return;
    this.#deliveryClock.schedule(() => {
      if (!this.#ticketIsCurrent(target, session, visit)) return;
      void this.#readTicketDelivery(target, session, visit);
    });
  }

  stopDeliveryReread(): void {
    this.#deliveryClock.stop();
  }

  async onPrintInvoice(): Promise<void> {
    if (this.#view.invoicePrinterBlocked) return;
    const target = this.ticketDeliveryTarget();
    const printer = invoicePrintDestination(
      this.#view.invoiceDeliveries,
      this.billFullInvoice && !this.#view.useDeviceInvoicePrinter,
      this.#view.useDeviceInvoicePrinter ? this.#view.invoiceEquipment?.resolved?.id : undefined,
    );
    if (target === undefined || printer === undefined) return;
    await this.#deliveryAction(target, this.#invoicePrint(target, printer.id));
  }

  #invoicePrint(target: TicketDeliveryTarget, printerId: string) {
    return (requestKey: string) =>
      target.transaction
        ? this.callbacks.api().printTransactionInvoice(target.id, printerId, requestKey)
        : this.callbacks.api().requestPrintDelivery(target.id, printerId, requestKey);
  }

  async onReceiptInstead(): Promise<void> {
    const target = this.ticketDeliveryTarget();
    const offer = this.#view.invoiceDeliveries?.actions.receiptInstead;
    if (target === undefined || offer == null) return;
    await this.#deliveryAction(target, (requestKey) =>
      target.transaction
        ? this.callbacks.api().transactionReceiptInstead(target.id, offer.deliveryId, requestKey)
        : this.callbacks.api().switchA4ToReceipt(target.id, offer.deliveryId, requestKey),
    );
  }

  onEmailInvoice(): void {
    if (
      this.ticketDeliveryTarget() === undefined ||
      this.#view.invoiceDeliveries?.actions.email == null
    )
      return;
    this.#update({ invoiceEmailRefusal: undefined, invoiceEmailOpen: true });
  }

  onEmailCancel(): void {
    this.#update({ invoiceEmailOpen: false, invoiceEmailRefusal: undefined });
  }

  async onSendEmail(event: Event): Promise<void> {
    const target = this.ticketDeliveryTarget();
    if (target === undefined) return;
    const { recipient } = (event as CustomEvent<InvoiceEmailSendDetail>).detail;
    await this.#deliveryAction(
      target,
      (requestKey) => emailTicketInvoice(this.callbacks.api(), target, recipient, requestKey),
      {
        sent: () => {
          this.#update({ invoiceEmailedTo: recipient });
          this.onEmailCancel();
        },
        refused: (refusal) => this.#update({ invoiceEmailRefusal: refusal }),
      },
    );
  }

  async onRetryEmail(): Promise<void> {
    const target = this.ticketDeliveryTarget();
    const status = this.#view.invoiceDeliveries;
    const deliveryId = status?.current?.id;
    if (target === undefined || status?.actions.retryOriginal?.medium !== "email" || !deliveryId)
      return;
    await this.#deliveryAction(target, (requestKey) =>
      retryTicketEmail(this.callbacks.api(), target, deliveryId, requestKey),
    );
  }

  /** Each press sends under a new request key; both statuses are read again whatever the answer. */
  async #deliveryAction(
    target: TicketDeliveryTarget,
    send: (requestKey: string) => Promise<unknown>,
    on: { sent?: () => void; refused?: (refusal: InvoiceEmailRefusal) => void } = {},
  ): Promise<void> {
    if (
      !this.callbacks.result() ||
      this.#view.invoiceDeliveryBusy ||
      this.#view.originalReceiptBusy
    )
      return;
    const session = this.callbacks.operatorSession();
    const visit = this.#receiptPrintVisit;
    this.#update({
      invoiceDeliveryBusy: true,
      invoiceDeliveryRefusal: undefined,
      invoiceEmailRefusal: undefined,
    });
    try {
      const sent = (await send(crypto.randomUUID())) as { status?: string } | undefined;
      if (sent?.status !== "failed" && sent?.status !== "unknown") this.unprinted.remove(target.id);
      if (this.#ticketIsCurrent(target, session, visit)) on.sent?.();
    } catch (error) {
      if (this.#ticketIsCurrent(target, session, visit)) {
        (on.refused ?? this.#refusedInSection)(invoiceDeliveryRefusalOf(error));
      }
    }
    try {
      if (this.#ticketIsCurrent(target, session, visit))
        await this.#readTicketDelivery(target, session, visit);
    } finally {
      if (this.#ticketIsCurrent(target, session, visit))
        this.#update({ invoiceDeliveryBusy: false });
    }
  }

  readonly #refusedInSection = (refusal: InvoiceEmailRefusal): void => {
    this.#update({
      invoiceDeliveryRefusal: refusal.code === undefined ? {} : { code: refusal.code },
    });
  };

  async confirmReceiptHandover(): Promise<void> {
    const target = this.ticketDeliveryTarget();
    const print = this.#view.originalReceiptPrint;
    if (
      target === undefined ||
      !deliversAsFullInvoice(this.callbacks.result()) ||
      print?.status !== "done" ||
      print.handover !== undefined ||
      this.#view.originalReceiptBusy ||
      this.#view.invoiceDeliveryBusy
    )
      return;
    const session = this.callbacks.operatorSession();
    const visit = this.#receiptPrintVisit;
    this.#update({ originalReceiptBusy: true });
    this.callbacks.reportError(undefined);
    try {
      const confirmed = await (target.transaction
        ? this.callbacks.api().confirmTransactionReceiptHandover(target.id)
        : this.callbacks.api().confirmReceiptHandover(target.id));
      if (!this.#ticketIsCurrent(target, session, visit)) return;
      this.#update({ originalReceiptPrint: confirmed });
    } catch (error) {
      if (this.#ticketIsCurrent(target, session, visit))
        this.callbacks.reportError(counterError(error, "invoice.handover_failed"));
    } finally {
      if (this.#ticketIsCurrent(target, session, visit))
        this.#update({ originalReceiptBusy: false });
    }
  }

  async onPrintReceipt(
    retry = false,
    refused = (error: CounterError) => this.callbacks.reportError(error),
  ): Promise<void> {
    const target = this.ticketDeliveryTarget();
    // The reprint route prints a corrective invoice's original while none has completed.
    if (target?.transaction && !retry && isCorrectiveFullInvoice(this.callbacks.result()))
      return this.#deliveryAction(
        target,
        () => this.callbacks.api().reprintTransaction(target.id),
        {
          refused: (refusal) =>
            this.#refusedInSection(
              refusal.code === "receipt.no_printer"
                ? { code: "invoice_delivery.receipt_unavailable" }
                : refusal,
            ),
        },
      );
    if (
      target === undefined ||
      (target.transaction && !retry && !this.callbacks.result()?.restoredCard?.advanceSaleId) ||
      this.#view.originalReceiptBusy ||
      this.#view.invoiceDeliveryBusy
    )
      return;
    const session = this.callbacks.operatorSession();
    const visit = this.#receiptPrintVisit;
    const full = deliversAsFullInvoice(this.callbacks.result());
    if (
      retry &&
      (this.#view.originalReceiptPrint?.status !== "failed" ||
        !this.#view.originalReceiptPrint.canRetry ||
        this.#view.originalReceiptPrint.printerWithdrawn === true)
    )
      return;
    if (full && !retry && this.#view.originalReceiptPrint?.status !== "not_queued") return;
    this.#update({ originalReceiptBusy: true });
    this.callbacks.reportError(undefined);
    try {
      if (retry) {
        if (target.transaction) await this.callbacks.api().retryTransactionReceipt(target.id);
        else await this.callbacks.api().retryReceipt(target.id);
      } else if (target.transaction) await this.callbacks.api().reprintTransaction(target.id);
      else await this.callbacks.api().printReceipt(target.id);
      if (!target.transaction) this.unprinted.remove(target.id);
      if (!this.#ticketIsCurrent(target, session, visit)) return;
      this.#update({ originalReceiptAvailable: false, originalReceiptPrint: undefined });
      await Promise.all([
        this.#readReceiptPrint(target, session, visit),
        this.#readInvoiceDeliveries(target, session, visit),
      ]);
    } catch (error) {
      if (this.#ticketIsCurrent(target, session, visit)) {
        const code = (error as { code?: string } | undefined)?.code;
        refused(
          code === "storage.disk_full"
            ? { code }
            : code !== "receipt.no_printer"
              ? "receipt.error"
              : full
                ? { code: "invoice_delivery.receipt_unavailable" }
                : "document.no_receipt_printer",
        );
      }
    } finally {
      if (this.#ticketIsCurrent(target, session, visit))
        this.#update({ originalReceiptBusy: false });
    }
  }
}
