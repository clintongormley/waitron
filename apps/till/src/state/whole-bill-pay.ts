import { listedMachineName } from "../widgets/outside-card.js";
import type { BillBalance, CaptureWarning } from "../api/payments-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { CounterError } from "./counter-error.js";
import { compareDecimal, decimal, type Dining } from "@waitron/shared";
import { t } from "../i18n/t.js";
import { wholeTabErrorOf } from "./sale-refusals.js";
import { isNetworkFailure } from "../api/client.js";
import type { FoundBillPayHost } from "./found-bill-pay.js";
import {
  answerReader,
  type CardOutcomeMark,
  noteCardOutcome,
  type PresentedReaderHost,
  type ReaderEnd,
} from "./presented-reader.js";
import { settlementForTicket } from "./paid-settlement.js";
import type { CancelCreditHost } from "../screens/cancel-credit.js";
import type { PrintBillHost } from "../screens/print-bill.js";
import type { PresentedPayDetail } from "../widgets/presented-pay-dialog.js";
import { CHANGED, PresentedTender } from "./presented-tender.js";
import * as payInvoice from "./pay-invoice-choice.js";
import { isInvoiceChanged } from "./held-invoice.js";
import { refusalText, type PayRefusal } from "../widgets/pay-refusal.js";
import { previewPayment } from "./pay-for-items.js";
import {
  refusalOf,
  isPaymentsReceived,
  paymentNotRecorded,
  cardMachineRefused,
} from "./bill-payment.js";
import { owedChangedRefusal } from "./counter-owed.js";
import type { BillPaying } from "./table-pay-quote.js";
import type { TableBillActionsHost } from "../screens/table-bill-actions.js";
import { canCloseRefundedZeroBill, paidInPart } from "./bill-state.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TillInfo, EquipmentRole } from "../api/device-session-api.js";
import type { ConfirmPaymentDetail } from "../widgets/tender-pay.js";
import type { PresentedPaying } from "./till-app-types.js";

type Actions = Pick<
  PrintBillHost & TableBillActionsHost & CancelCreditHost,
  | "api"
  | "operatorSession"
  | "orderVisit"
  | "activeTabId"
  | "partyBills"
  | "capabilities"
  | "copiedBills"
  | "holdRefusal"
  | "payInvoiceFacts"
  | "loadPartyBills"
  | "showTicket"
  | "errorKey"
  | "result"
>;

type Shared = Pick<
  FoundBillPayHost,
  | "submitting"
  | "setSubmitting"
  | "collectionBill"
  | "unanswered"
  | "flushDraft"
  | "send"
  | "paidLate"
  | "started"
  | "rereadSetup"
  | "reader"
  | "readerNotHeld"
  | "payOnReader"
>;

interface Host {
  presentedPaying: PresentedPaying | null;
  billBalance: BillBalance | null;
  setSendingTender(value: "cash" | "card" | "pay" | null): void;
  setCaptureWarning(value: CaptureWarning | null): void;
  setPayEquipmentErrors(value: Partial<Record<EquipmentRole, string>>): void;
  readonly handheldMode: boolean;
  readonly otherCardMachines: NonNullable<TillInfo["otherCardMachines"]>;
  readonly unknownCardOutcome: Map<string, CardOutcomeMark>;
  billPaymentHeld(id: string): boolean;
  paymentsPaused(): boolean;
  goOn(id: string, here: () => boolean): true | Promise<boolean>;
  openPay(id: string): void;
  opened(id: number, check?: boolean): void;
  readForSheet(idle: () => boolean): Promise<void>;
  sayBillPayments(amount: string): void;
  flushNote(): Promise<boolean>;
  expectedEditFor(id: string): BillEditExpected | null | undefined;
  tableBillDining(id: string): Dining;
  saleSendEnded(id: string, error?: unknown): boolean;
  counterRefusal(error: CounterError): PayRefusal;
  rereadPartyBills(): Promise<boolean>;
  offerShortCaptureSlip(open: BillPaying | null, id: string | undefined): void;
  openBillPaying(): Promise<BillPaying | null>;
}

export class WholeBillPay {
  constructor(
    private readonly actions: Actions,
    private readonly shared: Shared,
    private readonly host: Host,
  ) {}

  #presentedPays = 0;

  /** The presented sheet `open` shows the hold's refusal, answering whether one holds its bill. */
  presentedHeld(open: PresentedPaying): boolean {
    const held = this.actions.holdRefusal(open.billId);
    if (held === null) return false;
    this.showPresentedRefusal(open.id, { code: held, text: t(held) });
    return true;
  }

  /** Find a bill's Pay over its window, for what the found bill still owes. */
  openFoundPay(billId: string, check?: boolean): void {
    if (this.shared.collectionBill()?.workingOrderId !== billId) return;
    if (!this.shared.unanswered.has(billId) && this.host.paymentsPaused()) return;
    const session = this.actions.operatorSession;
    const id = ++this.#presentedPays;
    this.host.presentedPaying = { id, billId, visit: 0, session, refusal: null, found: true };
    this.host.opened(id, check);
    if (this.host.handheldMode)
      void this.host.readForSheet(() => {
        const now = this.presentedNow(id);
        return now !== null && !this.shared.submitting() && !this.shared.unanswered.has(billId);
      });
  }

  /**
   * A presented bill is charged through `collectOrder`; an open one through `recordSale`, which files
   * its stored lines and ignores the basket, so `[]` is sent. Neither saves the Counter basket, which
   * belongs to a different order.
   */
  async onPayTab(event: Event): Promise<void> {
    await this.#payWholeTab((event as CustomEvent<ConfirmPaymentDetail>).detail);
  }

  /** {@link onPayTab}'s send, answering true once the ticket shows. Given `refused`, a refusal is
   * offered to it first, and goes to the screen only when it answers false. */
  async #payWholeTab(
    detail: ConfirmPaymentDetail,
    refused?: (error: unknown, earlierUnanswered: boolean) => boolean,
  ): Promise<boolean> {
    if (this.shared.submitting() || this.actions.activeTabId === undefined) return false;
    const id = this.actions.activeTabId;
    const held = this.actions.holdRefusal(id);
    if (held !== null) {
      this.actions.errorKey = held;
      return false;
    }
    const bill = this.actions.partyBills.find((row) => row.workingOrderId === id);
    const key = id;
    const unanswered = this.shared.unanswered.get(key);
    const closingRefundedBill =
      bill !== undefined &&
      canCloseRefundedZeroBill(bill, this.host.billBalance) &&
      compareDecimal(decimal(detail.amount), decimal("0")) === 0;
    if (
      unanswered === undefined &&
      bill !== undefined &&
      paidInPart(bill) &&
      !closingRefundedBill
    ) {
      this.host.sayBillPayments(bill.outstanding);
      return false;
    }
    this.shared.setSubmitting(true);
    this.host.setSendingTender(detail.method);
    const tender = detail;
    const presented = bill?.status === "placed";
    this.actions.errorKey = undefined;
    let paidMeanwhile = false;
    const visit = this.actions.orderVisit;
    const session = this.actions.operatorSession;
    const api = this.actions.api;
    let payment = unanswered;
    let paid = false;
    try {
      if (
        (unanswered === undefined && !(await this.shared.flushDraft())) ||
        visit !== this.actions.orderVisit ||
        session !== this.actions.operatorSession ||
        api !== this.actions.api ||
        id !== this.actions.activeTabId ||
        (unanswered === undefined && !(await this.host.flushNote())) ||
        visit !== this.actions.orderVisit ||
        session !== this.actions.operatorSession ||
        api !== this.actions.api ||
        id !== this.actions.activeTabId
      )
        return false;
      if (payment === undefined) {
        const expectedEdit = this.host.expectedEditFor(id);
        if (expectedEdit == null) throw { code: "draft.out_of_date" };
        const closeZeroOnReader =
          closingRefundedBill &&
          tender.method === "card" &&
          this.host.handheldMode &&
          !this.actions.capabilities.includes("hand-keyed-card-payment") &&
          this.actions.capabilities.includes("integrated-card-payment");
        payment = structuredClone({
          presented,
          dining: this.host.tableBillDining(id),
          tender,
          expectedEdit,
          ...(closeZeroOnReader ? { closeZeroOnReader: true as const } : {}),
          shownInvoice: payInvoice.shownInvoiceFor(this.actions.payInvoiceFacts(), id),
          invoiced: bill?.receiptAvailable === true,
          outstanding: bill?.outstanding ?? tender.amount,
          bill: null,
          machineName: listedMachineName(tender, this.host.otherCardMachines),
        });
      }
      this.shared.unanswered.set(key, payment);
      const result = await this.shared.send(
        api,
        id,
        payment,
        () =>
          session === this.actions.operatorSession &&
          visit === this.actions.orderVisit &&
          api === this.actions.api &&
          id === this.actions.activeTabId,
      );
      if (this.shared.unanswered.get(key) === payment) this.shared.unanswered.delete(key);
      if (!result) return false;
      if (
        session !== this.actions.operatorSession ||
        visit !== this.actions.orderVisit ||
        api !== this.actions.api ||
        id !== this.actions.activeTabId
      ) {
        this.shared.paidLate(id);
        return false;
      }
      this.actions.result = result;
      this.actions.showTicket(id, !payment.invoiced, settlementForTicket("table", result));
      paid = true;
    } catch (error) {
      if (
        (unanswered === undefined || paymentNotRecorded(error)) &&
        !isNetworkFailure(error) &&
        this.shared.unanswered.get(key) === payment
      )
        this.shared.unanswered.delete(key);
      if (
        session !== this.actions.operatorSession ||
        visit !== this.actions.orderVisit ||
        api !== this.actions.api ||
        id !== this.actions.activeTabId
      )
        return false;
      paidMeanwhile = isPaymentsReceived(error) || isInvoiceChanged(error);
      if (refused?.(error, unanswered !== undefined) !== true) {
        const manualCard = detail.method === "card";
        const changed = owedChangedRefusal(error, detail);
        paidMeanwhile ||= changed !== undefined;
        this.actions.errorKey =
          changed ?? wholeTabErrorOf(error, { manualCard }, unanswered !== undefined);
        if (cardMachineRefused(error)) this.shared.rereadSetup();
      }
    } finally {
      this.shared.setSubmitting(false);
      this.host.setSendingTender(null);
    }
    // Another device took a payment on the bill first, or changed its invoice: read again. The bill
    // then offers to take the rest as a bill payment, or shows its invoice as the box holds it.
    if (paidMeanwhile && this.actions.activeTabId === id) await this.actions.loadPartyBills();
    return paid;
  }

  /** The presented bill's sheet, while it is still on the bill, visit and sign-in it opened on. */
  presentedNow(id?: number): PresentedPaying | null {
    const open = this.host.presentedPaying;
    return open !== null &&
      (id === undefined || open.id === id) &&
      open.session === this.actions.operatorSession &&
      (open.found
        ? this.shared.collectionBill()?.workingOrderId === open.billId
        : open.billId === this.actions.activeTabId && open.visit === this.actions.orderVisit)
      ? open
      : null;
  }

  /** The order screen's Pay (`action.pay`) on a presented bill: its sheet opens, unless a bill
   * payment holds the bill, and the phone's equipment is read again. */
  onPayPresented(event: Event): void {
    const { workingOrderId } = (event as CustomEvent<{ workingOrderId: string }>).detail;
    if (workingOrderId !== this.actions.activeTabId) return;
    // The presented sheet cannot check an unanswered part payment.
    if (this.host.billPaymentHeld(workingOrderId)) {
      void this.host.openBillPaying();
      return;
    }
    void this.openPresented(workingOrderId);
  }

  async openPresented(workingOrderId: string): Promise<void> {
    const sent = this.shared.unanswered.has(workingOrderId);
    if (!sent && this.host.paymentsPaused()) return;
    const here = () => this.actions.activeTabId === workingOrderId;
    const going = sent || this.host.goOn(workingOrderId, here);
    if (going !== true && !(await going)) return;
    if (!here()) return;
    this.host.presentedPaying = {
      id: ++this.#presentedPays,
      billId: workingOrderId,
      visit: this.actions.orderVisit,
      session: this.actions.operatorSession,
      refusal: null,
    };
    this.host.openPay(workingOrderId);
    const id = this.host.presentedPaying.id;
    this.presentedTender.opened(this.host.unknownCardOutcome, this.actions.api);
    if (this.host.handheldMode)
      void this.host.readForSheet(() => {
        const now = this.presentedNow(id);
        return now !== null && !this.shared.submitting() && !this.shared.unanswered.has(now.billId);
      });
  }

  async checkPresented(id: number): Promise<boolean> {
    const open = this.presentedNow(id);
    if (!open || this.shared.submitting()) return false;
    try {
      const expected = this.host.expectedEditFor(open.billId);
      if (expected == null) throw { code: "draft.out_of_date" };
      const ask = { choice: { kind: "whole" }, pay: { method: "card" } } as const;
      const preview = await previewPayment(this.actions.api, open.billId, ask, expected);
      if (!this.presentedNow(id)) return false;
      const bill = this.actions.partyBills.find((row) => row.workingOrderId === open.billId);
      if (!bill || compareDecimal(decimal(preview.applied), decimal(bill.outstanding)) !== 0) {
        this.showPresentedRefusal(id, { ...CHANGED, manualCard: open.refusal?.manualCard });
        await this.presentedTender.rereadChanged(open, "tender.owed_changed");
        return false;
      }
      if (!open.refusal?.manualCard) this.showPresentedRefusal(id, null);
      return this.presentedNow(id) !== null;
    } catch (error) {
      if (!this.presentedNow(id)) return false;
      if (this.actions.copiedBills.refused(error, open.billId)) this.closePresented(id);
      else {
        const refusal = refusalOf(error, false);
        if (open.refusal?.manualCard) {
          refusal.manualCard = true;
          if (refusal.code !== "fiscal.taxpayer_domicile_missing")
            refusal.text = `${refusalText({ ...refusal, manualCard: undefined })} ${t("recovery.manual_card")}`;
        }
        this.showPresentedRefusal(id, refusal);
      }
      return false;
    }
  }

  closePresented(id?: number): void {
    if (id !== undefined && this.host.presentedPaying?.id !== id) return;
    this.host.presentedPaying = null;
    this.host.setPayEquipmentErrors({});
  }

  showPresentedRefusal(id: number, refusal: PayRefusal | null): void {
    const now = this.presentedNow(id);
    if (now !== null) this.host.presentedPaying = { ...now, refusal };
  }

  readonly presentedTender = new PresentedTender({
    current: (id) => this.presentedNow(id),
    submitting: () => this.shared.submitting(),
    bill: (id) => this.actions.partyBills.find((row) => row.workingOrderId === id),
    held: (open) => this.presentedHeld(open),
    show: (open) => (this.host.presentedPaying = open),
    start: () => {
      this.shared.started();
    },
    payOnReader: (...args) => this.#payPresentedOnReader(...args),
    payWhole: (...args) => this.#payWholeTab(...args),
    copiedRefusal: (...args) => this.actions.copiedBills.refused(...args),
    refuse: (id, error, manualCard) => {
      const refusal = this.host.counterRefusal(error);
      if (manualCard) refusal.manualCard = true;
      this.showPresentedRefusal(id, refusal);
    },
    unanswered: (billId) => this.shared.unanswered.get(billId)?.tender,
    close: (id) => this.closePresented(id),
    showRefusal: (id, refusal) => this.showPresentedRefusal(id, refusal),
    rereadSetup: () => this.shared.rereadSetup(),
    rereadBills: () => this.host.rereadPartyBills(),
    notRecorded: ({ session, visit }, words) => {
      if (session === this.actions.operatorSession && visit === this.actions.orderVisit)
        this.actions.errorKey = words;
    },
  });

  /** Pay's reader card answered on the presented sheet `id`, while `here` holds. */
  readerAnswers(id: number, here: () => boolean): PresentedReaderHost {
    return {
      here,
      sendEnded: (billId, error) => this.host.saleSendEnded(billId, error),
      cardOutcome: (...args) => noteCardOutcome(this.host.unknownCardOutcome, ...args),
      copiedRefused: (error, billId) => this.actions.copiedBills.refused(error, billId),
      closePay: () => this.closePresented(id),
      showRefusal: (refusal) => this.showPresentedRefusal(id, refusal),
      refuse: (error) => this.showPresentedRefusal(id, this.host.counterRefusal(error)),
      setCaptureWarning: (warning) => this.host.setCaptureWarning(warning),
    };
  }

  async #payPresentedOnReader(
    id: number,
    bill: PartyBill,
    { readerId, simulationOutcome }: Extract<PresentedPayDetail, { method: "card" }>,
  ): Promise<boolean> {
    if (this.shared.submitting()) return false;
    this.shared.setSubmitting(true);
    this.host.setSendingTender("card");
    this.actions.errorKey = undefined;
    const billId = bill.workingOrderId;
    const readerMakesSlip = this.shared.reader(readerId).printsSlip;
    const visit = this.actions.orderVisit;
    const session = this.actions.operatorSession;
    const api = this.actions.api;
    const left = () =>
      visit !== this.actions.orderVisit ||
      session !== this.actions.operatorSession ||
      api !== this.actions.api ||
      billId !== this.actions.activeTabId;
    let ended: ReaderEnd = null;
    let uncharged = false;
    try {
      if (!(await this.shared.flushDraft()) || left() || !(await this.host.flushNote()) || left())
        return false;
      const expectedEdit = this.host.expectedEditFor(billId);
      if (expectedEdit == null) throw { code: "draft.out_of_date" };
      const request = {
        expectedEdit,
        id: billId,
        lines: [],
        dining: this.host.tableBillDining(billId),
        shownInvoice: payInvoice.shownInvoiceFor(this.actions.payInvoiceFacts(), billId),
        ...(readerId === undefined ? {} : { readerId }),
        ...(simulationOutcome === undefined ? {} : { simulationOutcome }),
      };
      const here = () => !left() && this.presentedNow(id) !== null;
      ended = await answerReader(
        this.readerAnswers(id, () => !left()),
        { billId, owed: bill.outstanding },
        readerMakesSlip,
        (onSubmission) =>
          this.shared.payOnReader(request, here, id, { owed: bill.outstanding, onSubmission }),
      );
      if (ended?.end === "partial") {
        this.host.billBalance = ended.balance;
        await this.actions.loadPartyBills();
        if (!left()) {
          const open = await this.host.openBillPaying();
          this.host.offerShortCaptureSlip(open, ended.slipPaymentId);
        }
      } else if (ended?.end === "reread") {
        // An earlier card on the bill may still have been charged.
        uncharged = ended.uncharged === true && !this.host.unknownCardOutcome.has(billId);
        if (!uncharged) await this.actions.loadPartyBills();
      } else if (ended?.end === "paid") {
        this.host.setCaptureWarning(ended.warning ?? null);
        this.actions.result = ended.ticket;
        this.actions.showTicket(
          billId,
          bill.receiptAvailable !== true,
          settlementForTicket("table", ended.ticket, {
            name: this.shared.reader(readerId).name,
            printsSlip: readerMakesSlip,
          }),
        );
      }
    } catch (error) {
      if (!left())
        this.showPresentedRefusal(
          id,
          this.host.counterRefusal(wholeTabErrorOf(error, { manualCard: false })),
        );
    } finally {
      this.shared.setSubmitting(false);
      this.host.setSendingTender(null);
    }
    if (ended?.end === "reader_lost" && this.presentedNow(id) !== null) {
      await this.shared.readerNotHeld(billId);
    }
    return uncharged;
  }
}
