import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { BillUnsent, PayOutcome, ShownInvoice, TillSaleResult } from "../api/payments-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { PRESENTED_CARD_REFUSALS } from "../till-app-helpers.js";
import type { FindBillPayDetail } from "../widgets/find-bill-dialog.js";
import { outsideCardValues } from "../widgets/outside-card.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import type { PresentedPayDetail } from "../widgets/presented-pay-dialog.js";
import { isPaymentsReceived, paymentNotRecorded } from "./bill-payment.js";
import type { CounterError } from "./counter-error.js";
import type { DeferredOffer } from "./deferred-close.js";
import { heldInvoiceOf, isInvoiceChanged, shownInvoiceOf } from "./held-invoice.js";
import { settlementForTicket } from "./paid-settlement.js";
import { machineRefused } from "./presented-tender.js";
import {
  isReaderRefusal,
  profileRefusalOf,
  saleRefusalOf,
  settlingErrorOf,
  unknownAfterRefusalBeforeRoute,
  wholeTabErrorOf,
} from "./sale-refusals.js";
import type { SettlementDocument, WholePayment } from "./till-app-types.js";

export type FoundBillError =
  | StringKey
  | { overLimit: string }
  | { code: string }
  | { unsentBill: BillUnsent }
  | { clockUnusable: { clockAt: string; offsetMinutes: number } };

/** A found bill's payment: the window's tender, or Pay's reader card. */
export type FoundPayDetail =
  FindBillPayDetail | { workingOrderId: string; invoiced: boolean; reader: { readerId?: string } };

/** What Pay draws for a bill found in Find a bill: what it still owes, named as the window's cash
 * screen names it, whole only. */
export function foundPayView(bill: BillLookupRow) {
  return {
    amount: bill.stillOwed,
    tableName: "",
    billName: bill.label ?? String(bill.invoiceNumber ?? bill.orderNumber),
    canPayInParts: false,
    deferredOffered: { state: "hidden" } satisfies DeferredOffer as DeferredOffer,
  };
}

export function foundPayDetail(bill: BillLookupRow, detail: PresentedPayDetail): FoundPayDetail {
  const { workingOrderId } = bill;
  const invoiced = bill.invoiceNumber !== null;
  if (detail.method === "card")
    return {
      workingOrderId,
      invoiced,
      reader: detail.readerId === undefined ? {} : { readerId: detail.readerId },
    };
  if (detail.method === "cash")
    return { workingOrderId, invoiced, tender: { method: "cash", amount: detail.tendered } };
  return {
    workingOrderId,
    invoiced,
    tender: {
      method: "card",
      amount: bill.stillOwed,
      ...(detail.externalRef === undefined ? {} : { externalRef: detail.externalRef }),
      ...(detail.otherCardMachineId === undefined
        ? outsideCardValues(detail)
        : { otherCardMachineId: detail.otherCardMachineId }),
    },
  };
}

interface Observation {
  billId: string;
  api: TillApi;
  session: number;
  expectedEdit: BillEditExpected | null | undefined;
  shownInvoice: ShownInvoice;
}

type ReaderRequest = Parameters<TillApi["pay"]>[0];

export interface FoundBillPayHost {
  submitting(): boolean;
  setSubmitting(on: boolean): void;
  setWindowBusy(on: boolean): void;
  setWindowError(error: FoundBillError | undefined): void;
  holdRefusal(billId: string): StringKey | null;
  observation(): Observation | undefined;
  session(): number;
  api(): TillApi;
  visit(): number;
  isConnected(): boolean;
  readonly unanswered: Map<string, WholePayment>;
  hasDraft(): boolean;
  flushDraft(): Promise<boolean>;
  expectedEditFor(billId: string): BillEditExpected | null | undefined;
  shownInvoiceFor(billId: string): ShownInvoice;
  collectionBill(): BillLookupRow | null;
  send(api: TillApi, billId: string, payment: WholePayment): Promise<TillSaleResult>;
  paid(billId: string, result: TillSaleResult, invoiced: boolean, paid: SettlementDocument): void;
  rereadInvoice(billId: string): void;
  copiedRefused(error: unknown, billId: string): boolean;
  refreshAfterWrite(session: number): void;
  /** Settles once the till has drawn its latest state, so a closed Pay has let go of its draft. */
  rendered(): Promise<unknown>;
  payOpen(id: number): boolean;
  closePay(id: number): void;
  showRefusal(id: number, refusal: PayRefusal): void;
  rereadSetup(): void;
  payRefused(id: number, error: CounterError): void;
  started(): void;
  payOnReader(
    request: ReaderRequest,
    here: () => boolean,
    id: number,
  ): Promise<PayOutcome & { noPaymentTaken?: true }>;
  sendEnded(billId: string, error?: unknown): boolean;
  markUnknown(billId: string): void;
  reader(readerId: string | undefined): { name: string | undefined; printsSlip: boolean };
  setCaptureWarning(warning: PayOutcome["captureWarning"] | null): void;
  readerNotHeld(billId: string): Promise<void>;
  reopen(billId: string): void;
}

/**
 * A payment on a bill found in Find a bill, from the window or from Pay opened over it (`payId`).
 * Cash and a hand-keyed card are kept until answered and resent as first sent; a reader card is
 * kept by the client instead, and an unanswered one marks the bill.
 */
export class FoundBillPay {
  constructor(private readonly host: FoundBillPayHost) {}

  async pay(detail: FoundPayDetail, payId?: number): Promise<void> {
    const host = this.host;
    if (host.submitting()) return;
    const { workingOrderId, invoiced } = detail;
    const refuse = (error: FoundBillError) =>
      payId === undefined ? host.setWindowError(error) : host.payRefused(payId, error);
    const held = host.holdRefusal(workingOrderId);
    if (held !== null) return refuse(held);
    const observation = host.observation();
    const session = host.session();
    const api = host.api();
    const visit = host.visit();
    const key = workingOrderId;
    const unanswered = host.unanswered.get(key);
    if (
      observation !== undefined &&
      (observation.billId !== workingOrderId ||
        (unanswered === undefined && (observation.api !== api || observation.session !== session)))
    )
      return;
    const current = () =>
      host.isConnected() &&
      session === host.session() &&
      api === host.api() &&
      visit === host.visit();

    let payment = unanswered;
    let reread = false;
    let readerLost = false;
    if (payId !== undefined) host.started();
    host.setSubmitting(true);
    host.setWindowBusy(true);
    host.setWindowError(undefined);
    let collected = false;
    try {
      if ((unanswered === undefined && host.hasDraft() && !(await host.flushDraft())) || !current())
        return;
      if (payment === undefined) {
        let expectedEdit = observation?.expectedEdit;
        let shownInvoice =
          observation === undefined
            ? host.shownInvoiceFor(workingOrderId)
            : observation.shownInvoice;
        if (observation === undefined) {
          expectedEdit = host.expectedEditFor(workingOrderId);
          if (expectedEdit === undefined) {
            const bill = await api.getFindBill(workingOrderId);
            if (!current()) return;
            if (bill.workingOrderId !== workingOrderId) throw { code: "draft.out_of_date" };
            shownInvoice = shownInvoiceOf(heldInvoiceOf(undefined, bill));
            expectedEdit =
              bill.partyId === null
                ? null
                : bill.edit == null
                  ? undefined
                  : {
                      billId: bill.edit.billId,
                      editorVersion: bill.edit.editorVersion,
                      draftId: bill.edit.draftId,
                      draftRevision: bill.edit.draftRevision,
                    };
          }
        }
        if (expectedEdit === undefined) throw { code: "draft.out_of_date" };
        if (!("reader" in detail)) {
          const collection = host.collectionBill();
          payment = structuredClone({
            presented: true,
            tender: detail.tender,
            invoiced,
            outstanding: collection?.stillOwed ?? detail.tender.amount,
            expectedEdit,
            bill: collection?.workingOrderId === workingOrderId ? collection : null,
            shownInvoice,
          });
        } else if (payId !== undefined) {
          const request = { expectedEdit, id: workingOrderId, lines: [], shownInvoice };
          const ended = await this.#onReader(
            { ...request, ...detail.reader },
            invoiced,
            payId,
            current,
          );
          collected = ended === "paid";
          reread = ended === "reread";
          readerLost = ended === "reader_lost";
        }
      }
      if (payment !== undefined) {
        host.unanswered.set(key, payment);
        const result = await host.send(api, workingOrderId, payment);
        if (host.unanswered.get(key) === payment) host.unanswered.delete(key);
        if (!current()) return;
        if (payId !== undefined) host.closePay(payId);
        host.paid(workingOrderId, result, payment.invoiced, settlementForTicket("counter", result));
        collected = true;
      }
    } catch (error) {
      if (
        (unanswered === undefined || paymentNotRecorded(error)) &&
        !isNetworkFailure(error) &&
        host.unanswered.get(key) === payment
      )
        host.unanswered.delete(key);
      if (!current()) return;
      if (isInvoiceChanged(error)) host.rereadInvoice(workingOrderId);
      if (host.copiedRefused(error, workingOrderId)) {
        if (payId !== undefined) host.closePay(payId);
        return;
      }
      if (payId !== undefined && machineRefused(error, payId, host)) return;
      const tender = payment?.tender ?? ("tender" in detail ? detail.tender : undefined);
      refuse(
        unknownAfterRefusalBeforeRoute(error, unanswered !== undefined)
          ? "sale.unconfirmed"
          : (saleRefusalOf(error, { manualCard: tender?.method === "card" }) ??
              profileRefusalOf(error) ??
              settlingErrorOf(error)),
      );
    } finally {
      host.setSubmitting(false);
      if (current()) host.setWindowBusy(false);
    }
    if (readerLost) await host.readerNotHeld(workingOrderId);
    if (reread && current()) host.reopen(workingOrderId);
    if (!collected || !current()) return;
    await host.rendered();
    if (current()) host.refreshAfterWrite(session);
  }

  /** The reader card from Pay, answered as Pay answers it for a table's bill. */
  async #onReader(
    request: ReaderRequest,
    invoiced: boolean,
    payId: number,
    current: () => boolean,
  ): Promise<"paid" | "reread" | "reader_lost" | undefined> {
    const host = this.host;
    const billId = request.id;
    const reader = host.reader(request.readerId);
    const here = () => current() && host.payOpen(payId);
    const markUnknown = () => {
      host.markUnknown(billId);
      if (current()) host.setWindowError("sale.unconfirmed");
    };
    let unknown = false;
    try {
      const out = await host.payOnReader(request, here, payId).then(
        (answer) => {
          host.sendEnded(billId);
          if (answer.outcome === "timeout") markUnknown();
          return answer;
        },
        (error: unknown) => {
          unknown = host.sendEnded(billId, error);
          if (isNetworkFailure(error)) markUnknown();
          throw error;
        },
      );
      if (!here()) return undefined;
      host.setCaptureWarning(out.captureWarning ?? null);
      if (out.outcome === "partial") {
        host.closePay(payId);
        return "reread";
      }
      if (out.outcome === "captured") {
        host.closePay(payId);
        const { ticket } = out;
        host.paid(billId, ticket, invoiced, settlementForTicket("counter", ticket, reader));
        return "paid";
      }
      host.showRefusal(
        payId,
        out.noPaymentTaken
          ? { code: "payment_failed", text: t("bill_pay.no_payment_taken") }
          : { code: PRESENTED_CARD_REFUSALS[out.outcome] },
      );
      return undefined;
    } catch (error) {
      if (!here()) return undefined;
      if (host.copiedRefused(error, billId)) {
        host.closePay(payId);
        return undefined;
      }
      if ((error as { code?: unknown } | null)?.code === "reader.not_held") return "reader_lost";
      if (isInvoiceChanged(error)) host.rereadInvoice(billId);
      host.payRefused(
        payId,
        isReaderRefusal(error)
          ? "card_reader.not_set_up"
          : unknown
            ? "sale.unconfirmed"
            : wholeTabErrorOf(error, { manualCard: false }),
      );
      return isPaymentsReceived(error) ? "reread" : undefined;
    }
  }
}
