import { codeMessage } from "../i18n/codes.js";
import { lateCardNotice } from "./paid-settlement.js";
import { t } from "../i18n/t.js";
import type { BillPaymentView } from "../api/payments-api.js";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { UnsentRefusal } from "./bill-unsent.js";
import type { ShownInvoice, Tender, TillSaleResult } from "../api/payments-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { StringKey } from "../i18n/strings.js";
import type { FindBillPayDetail } from "../widgets/find-bill-dialog.js";
import { refusalText, type PayRefusal } from "../widgets/pay-refusal.js";
import type { PresentedPayDetail } from "../widgets/presented-pay-dialog.js";
import type { BillPaymentChecks } from "./bill-payment-checks.js";
import { paymentNotRecorded } from "./bill-payment.js";
import type { CounterError } from "./counter-error.js";
import type { DeferredOffer } from "./deferred-close.js";
import { isInvoiceChanged } from "./held-invoice.js";
import { settlementForTicket } from "./paid-settlement.js";
import {
  answerReader,
  type CardOutcomeMark,
  type PresentedReaderHost,
  type ReaderAnswer,
  type ReaderEnd,
  settleCardMark,
  unansweredCard,
} from "./presented-reader.js";
import { CHANGED, changedRefusal, machineRefused, wholeTender } from "./presented-tender.js";
import {
  profileRefusalOf,
  saleRefusalOf,
  settlingErrorOf,
  unknownAfterRefusalBeforeRoute,
} from "./sale-refusals.js";
import { settleWindowCards } from "./settled-cards.js";
import type { BillPaying } from "./table-pay-quote.js";
import type { SettlementDocument, WholePayment } from "./till-app-types.js";

export type RecordedCard =
  | { refusal: string }
  | {
      refusal?: never;
      ref: string;
      answer: Awaited<ReturnType<TillApi["attestRestoredCard"]>>;
      payment: BillPaymentView;
      amount: string;
    };

export function cardMessage(recorded?: RecordedCard): FoundBillError | undefined {
  let message: FoundBillError | undefined;
  if (recorded && recorded.refusal === undefined)
    message = {
      received: recorded.answer.outcome === "received",
      cardNotice: t(
        recorded.answer.outcome === "received"
          ? "bill_pay.restored_received"
          : "bill_pay.restored_not_charged",
      ).replace("{amount}", recorded.amount),
    };
  else if (recorded) {
    const code = recorded.refusal;
    if (code === "authorization.not_permitted") message = "override.not_permitted";
    else if (code === "bill.payment_not_stuck") message = "bill_pay.cash_bill_changed";
    else message = code === "server.internal" ? "sale.error" : { code };
  }
  return message;
}

export type FoundBillError = FoundBillRefusal | { cardNotice: string; received: boolean };

type FoundBillRefusal =
  | StringKey
  | { overLimit: string }
  | { code: string }
  | UnsentRefusal
  | { clockUnusable: { clockAt: string; offsetMinutes: number } };

/** What Pay draws for a bill found in Find a bill: what it still owes, whole only. */
export function foundPayView(bill: BillLookupRow) {
  return {
    amount: bill.stillOwed,
    tableName: "",
    billName: bill.label ?? String(bill.invoiceNumber ?? bill.orderNumber),
    canPayInParts: false,
    deferredOffered: { state: "hidden" } satisfies DeferredOffer as DeferredOffer,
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

/** How Pay's payment ended; a `reread` with the amount it was sent for, the refusal Pay showed, null
 * when the box refused a reader card, and cash or a hand-keyed card that was not recorded. */
type FoundEnd =
  ReaderEnd | { end: "reread"; owed: string; said: PayRefusal | null; notRecorded?: Tender };

/** Cash or a hand-keyed card, from the window or from Pay (`payId`); or Pay's reader card. */
type FoundWay =
  | { payId?: number; tender: Tender }
  | {
      payId: number;
      reader: Pick<ReaderRequest, "readerId" | "simulationOutcome">;
      owed: string;
      checkSubmissionId?: string;
    };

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
  collectionBill(): BillLookupRow | null;
  send(
    api: TillApi,
    billId: string,
    payment: WholePayment,
    current: () => boolean,
  ): Promise<TillSaleResult | null>;
  paid(billId: string, result: TillSaleResult, invoiced: boolean, paid: SettlementDocument): void;
  paidLate(billId: string): void;
  /** Says, once the window has closed, that the payment it was given was not recorded. */
  notRecorded(tender: Tender): void;
  rereadInvoice(billId: string): void;
  copiedRefused(error: unknown, billId: string): boolean;
  refreshAfterWrite(session: number): void;
  /** Settles once the till has drawn its latest state, so a closed Pay has let go of its draft. */
  rendered(): Promise<unknown>;
  payOpen(id: number): boolean;
  closePay(id: number): void;
  showRefusal(id: number, refusal: PayRefusal | null): void;
  rereadSetup(): void;
  payRefused(id: number, error: CounterError): void;
  started(): void;
  payOnReader(
    request: ReaderRequest,
    here: () => boolean,
    id: number,
    options: {
      owed: string;
      checkSubmissionId?: string;
      onSubmission: (submissionId: string) => void;
    },
  ): Promise<ReaderAnswer | null>;
  readerAnswers(id: number, here: () => boolean): PresentedReaderHost;
  reader(readerId: string | undefined): { name: string | undefined; printsSlip: boolean };
  offerSlip(billId: string, slipPaymentId: string | undefined): void;
  readerNotHeld(billId: string): Promise<void>;
  /** Opens the bill as its row in the list does, read again. */
  reopen(billId: string): Promise<void>;
  /** The part payment shown, which may be for a bill found in Find a bill. */
  billPaying(): BillPaying | null;
  showBillPaying(open: BillPaying): void;
}

/**
 * A payment on the bill Find a bill's window shows, from the window or from Pay opened over it.
 * Cash and a hand-keyed card are kept until answered and resent as first sent; a reader card is
 * kept by the client instead, and an unanswered one marks the bill.
 */
export class FoundBillPay {
  constructor(private readonly host: FoundBillPayHost) {}

  received(billId: string, result: TillSaleResult) {
    this.host.paid(billId, result, false, {
      ...settlementForTicket("counter", result),
      keepsBasket: true,
    });
  }

  refreshAfterConfirmation() {
    this.host.refreshAfterWrite(this.host.session());
  }

  /** Pay `payId` just opened on a bill whose card may be unconfirmed: {@link settleCardMark}. The
   * window keeps the amount it read, so unless the bill still owes that, it closes, and opens again
   * on a bill that still owes, saying that the bill changed. */
  opened(payId: number, marks: Map<string, CardOutcomeMark>, check?: boolean): void {
    const { host } = this;
    const { workingOrderId: billId, stillOwed, invoiceNumber } = host.collectionBill()!;
    if (check) {
      const checkSubmissionId = marks.get(billId)?.submissionId;
      if (checkSubmissionId !== undefined && !host.unanswered.has(billId))
        void this.#run(billId, invoiceNumber !== null, {
          payId,
          reader: {},
          owed: stillOwed,
          checkSubmissionId,
        });
      return;
    }
    const session = host.session();
    void settleCardMark(marks, host.api(), billId, {
      idle: () => !host.submitting() && host.payOpen(payId) && session === host.session(),
      reread: async ({ status, outstanding }) => {
        if (status !== "settled" && outstanding === stillOwed) return true;
        host.paidLate(billId);
        if (status !== "settled") void this.#reopenChanged(billId, stillOwed, session);
        return true;
      },
      redraw: () => host.showRefusal(payId, null),
    });
  }

  reportLate(id: string, payment: BillPaymentView, root: ParentNode): boolean {
    const { message, tone } = lateCardNotice(payment);
    if (root.querySelector("till-find-bill-dialog")?.bill?.workingOrderId === id) {
      this.host.setWindowError({ received: tone === "info", cardNotice: message });
      return true;
    }
    const page = root.querySelector("till-find-bill-screen");
    if (!page || tone === "info") return false;
    page.cardDecline = message;
    return true;
  }

  reconcileWindow(
    id: number,
    marks: Map<string, CardOutcomeMark>,
    close: (settled: boolean, key?: string, payment?: BillPaymentView) => void,
  ): void {
    const pay = this.host.billPaying();
    const row = this.host.collectionBill();
    if (!pay || pay.id !== id || pay.busy || pay.asked || pay.refusal) return;
    if (!pay.balance || row?.workingOrderId !== pay.billId) return;
    const { billId, balance } = pay;
    const mark = marks.get(billId);
    const last = mark?.windowCards?.[0]?.id;
    if (
      last === undefined ||
      mark?.submissionId ||
      balance.payments.some((p) => p.state === "pending")
    )
      return;
    settleWindowCards(marks, balance.payments);
    if (marks.has(billId) && balance.status !== "settled") return;
    marks.delete(billId);
    if (balance.status !== "settled" && balance.outstanding === row.stillOwed) return;
    const payment = balance.payments.find((p) => p.submissionId === last);
    close(balance.status === "settled", last, payment);
    this.host.paidLate(billId);
    if (balance.status !== "settled")
      void this.#reopenChanged(billId, row.stillOwed, this.host.session(), payment);
  }

  /** Opens `billId` again for what it owes and, when it owes another amount than `owed`, says that
   * the bill changed on the window, or on the part payment that opens in its place unless that
   * already shows a refusal. */
  async #reopenChanged(
    billId: string,
    owed: string,
    session: number,
    payment?: BillPaymentView,
  ): Promise<void> {
    const { host } = this;
    await host.reopen(billId);
    if (session !== host.session()) return;
    const bill = host.collectionBill();
    if (bill?.workingOrderId === billId && bill.stillOwed !== owed) {
      if (!payment) host.setWindowError(CHANGED);
      else {
        const { message, tone } = lateCardNotice(payment);
        const received = tone === "info";
        host.setWindowError({
          received,
          cardNotice: received ? message : message + " " + codeMessage(CHANGED.code),
        });
      }
    } else this.#sayChangedOnPart(billId, owed);
  }

  #sayChangedOnPart(billId: string, owed: string, said: PayRefusal | null = null): void {
    const part = this.host.billPaying();
    if (!part?.found || part.billId !== billId || part.amount === owed || part.refusal) return;
    const text = said === null ? {} : { text: refusalText(said, { owed: part.amount }) };
    this.host.showBillPaying({ ...part, refusal: { ...CHANGED, ...text } });
  }

  windowError(
    own: FoundBillError | undefined,
    marks: ReadonlyMap<string, CardOutcomeMark>,
    checks: BillPaymentChecks,
  ): FoundBillError | undefined {
    const id = this.host.collectionBill()?.workingOrderId ?? "";
    if (own !== undefined) return own;
    if (
      (checks.unconfirmedTender(id) && !checks.billPaymentSending(id)) ||
      (this.host.unanswered.has(id) && !this.host.submitting())
    )
      return "sale.unconfirmed";
    const card = marks.get(id);
    return card && unansweredCard(card);
  }

  /** The window's own payment, for a bill that owes nothing. */
  pay(detail: FindBillPayDetail): Promise<void> {
    return this.#run(detail.workingOrderId, detail.invoiced, { tender: detail.tender });
  }

  /** Pay's tender for the window's bill, for what it still owes. */
  payFromPay(payId: number, detail: PresentedPayDetail): Promise<void> {
    const bill = this.host.collectionBill()!;
    return this.#run(
      bill.workingOrderId,
      bill.invoiceNumber !== null,
      detail.method === "card"
        ? {
            payId,
            reader: {
              ...(detail.readerId === undefined ? {} : { readerId: detail.readerId }),
              ...(detail.simulationOutcome === undefined
                ? {}
                : { simulationOutcome: detail.simulationOutcome }),
            },
            owed: bill.stillOwed,
          }
        : { payId, tender: wholeTender(detail, bill.stillOwed) },
    );
  }

  /** Pay's Confirm payment: the window's bill's payment that got no answer, sent as first sent. */
  resend(payId: number): Promise<void> {
    const billId = this.host.collectionBill()!.workingOrderId;
    const sent = this.host.unanswered.get(billId);
    return sent === undefined
      ? Promise.resolve()
      : this.#run(billId, sent.invoiced, { payId, tender: sent.tender });
  }

  async #run(workingOrderId: string, invoiced: boolean, way: FoundWay): Promise<void> {
    const host = this.host;
    if (host.submitting()) return;
    const { payId } = way;
    const refuse = (error: FoundBillRefusal) =>
      payId === undefined ? host.setWindowError(error) : host.payRefused(payId, error);
    const held = host.holdRefusal(workingOrderId);
    if (held !== null) return refuse(held);
    const observation = host.observation();
    const session = host.session();
    const api = host.api();
    const visit = host.visit();
    const unanswered = host.unanswered.get(workingOrderId);
    if (
      observation?.billId !== workingOrderId ||
      (unanswered === undefined && (observation.api !== api || observation.session !== session))
    )
      return;
    const current = () =>
      host.isConnected() &&
      session === host.session() &&
      api === host.api() &&
      visit === host.visit();

    let payment = unanswered;
    let ended: FoundEnd = null;
    if (payId !== undefined) host.started();
    host.setSubmitting(true);
    host.setWindowBusy(true);
    host.setWindowError(undefined);
    try {
      if ((unanswered === undefined && host.hasDraft() && !(await host.flushDraft())) || !current())
        return;
      if (payment === undefined) {
        const { expectedEdit, shownInvoice } = observation;
        if (expectedEdit === undefined) throw { code: "draft.out_of_date" };
        if ("tender" in way) {
          const bill = host.collectionBill()!;
          payment = structuredClone({
            presented: true,
            tender: way.tender,
            invoiced,
            outstanding: bill.stillOwed,
            expectedEdit,
            bill,
            shownInvoice,
          });
        } else
          ended = await this.#onReader(
            { expectedEdit, id: workingOrderId, lines: [], shownInvoice, ...way.reader },
            invoiced,
            way,
            current,
          );
      }
      if (payment !== undefined) {
        host.unanswered.set(workingOrderId, payment);
        const result = await host.send(
          api,
          workingOrderId,
          payment,
          () =>
            current() &&
            host.collectionBill()?.workingOrderId === workingOrderId &&
            (payId === undefined || host.payOpen(payId)),
        );
        if (host.unanswered.get(workingOrderId) === payment) host.unanswered.delete(workingOrderId);
        if (!result) return;
        if (!current()) return host.paidLate(workingOrderId);
        if (payId !== undefined) host.closePay(payId);
        ended = { end: "paid", ticket: result };
        host.paid(workingOrderId, result, payment.invoiced, settlementForTicket("counter", result));
      }
    } catch (error) {
      if (
        (unanswered === undefined || paymentNotRecorded(error)) &&
        !isNetworkFailure(error) &&
        host.unanswered.get(workingOrderId) === payment
      )
        host.unanswered.delete(workingOrderId);
      if (!current()) return;
      if (isInvoiceChanged(error)) host.rereadInvoice(workingOrderId);
      if (host.copiedRefused(error, workingOrderId)) {
        if (payId !== undefined) host.closePay(payId);
        return;
      }
      if (payId !== undefined && machineRefused(error, payId, host)) return;
      const tender = payment?.tender;
      if (
        payId !== undefined &&
        tender?.owed !== undefined &&
        (error as { code?: unknown }).code === CHANGED.code
      ) {
        const said = changedRefusal(tender.method === "card");
        ended = { end: "reread", owed: tender.owed, said, notRecorded: tender };
        host.showRefusal(payId, said);
      } else
        refuse(
          unknownAfterRefusalBeforeRoute(error, unanswered !== undefined)
            ? "sale.unconfirmed"
            : (saleRefusalOf(error, { manualCard: payment?.tender.method === "card" }) ??
                profileRefusalOf(error) ??
                settlingErrorOf(error)),
        );
    } finally {
      host.setSubmitting(false);
      if (current()) host.setWindowBusy(false);
    }
    if (ended?.end === "reader_lost") await host.readerNotHeld(workingOrderId);
    if (ended?.end === "partial") host.offerSlip(workingOrderId, ended.slipPaymentId);
    if ((ended?.end === "partial" || ended?.end === "reread") && current())
      void this.#reread(workingOrderId, ended);
    if (ended?.end !== "paid" || !current()) return;
    await host.rendered();
    if (current()) host.refreshAfterWrite(session);
  }

  /** Reads the window's bill again. It may no longer be one the window collects, or may not be read:
   * the window and Pay then close, as they would show the old amount. */
  async #reread(billId: string, ended: FoundEnd): Promise<void> {
    const { host } = this;
    const before = host.collectionBill();
    const session = host.session();
    await host.reopen(billId);
    if (host.collectionBill() === before) {
      host.paidLate(billId);
      if (
        ended !== null &&
        "notRecorded" in ended &&
        ended.notRecorded &&
        session === host.session()
      )
        host.notRecorded(ended.notRecorded);
    }
    if (ended !== null && "owed" in ended && session === host.session())
      this.#sayChangedOnPart(billId, ended.owed, ended.said);
  }

  /** Pay's reader card for the window's bill, for `owed`, the amount Pay showed when pressed. */
  async #onReader(
    request: ReaderRequest,
    invoiced: boolean,
    { payId, owed, checkSubmissionId }: { payId: number; owed: string; checkSubmissionId?: string },
    current: () => boolean,
  ): Promise<FoundEnd> {
    const host = this.host;
    const billId = request.id;
    const reader = host.reader(request.readerId);
    const here = () => current() && host.payOpen(payId);
    const answers = host.readerAnswers(payId, here);
    let said: PayRefusal | null = null;
    const ended = await answerReader(
      { ...answers, showRefusal: (refusal) => answers.showRefusal((said = refusal)) },
      { billId, owed },
      reader.printsSlip,
      (onSubmission) =>
        host.payOnReader(request, here, payId, { owed, onSubmission, checkSubmissionId }),
    );
    if (ended?.end === "paid") {
      answers.setCaptureWarning(ended.warning ?? null);
      host.paid(
        billId,
        ended.ticket,
        invoiced,
        settlementForTicket("counter", ended.ticket, reader),
      );
    }
    return ended?.end === "reread" ? { ...ended, owed, said } : ended;
  }
}
