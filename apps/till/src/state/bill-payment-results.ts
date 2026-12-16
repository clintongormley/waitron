import type { PayNotice } from "../widgets/pay-equipment.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { TillDocumentDelivery } from "../screens/till-document-delivery.js";
import { watchPendingCard } from "./pending-card-watch.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import type { TillApi } from "../api/client.js";
import { partPaymentNotRecorded } from "./bill-payment.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";
import {
  dropWindowCard,
  markWindowCard,
  noteListedPayments,
  refusedCause,
  setMark,
  type CardOutcomeMark,
} from "./presented-reader.js";
import { NOT_CHARGED_OUTCOMES } from "../till-app-helpers.js";
import {
  paymentTaken,
  readPendingTicket,
  receivedContribution,
  settledTaken,
} from "./items-paid.js";
import type { TableTip } from "./agreed-tip.js";
import type { TillBillPayDialog, PayTaken } from "../widgets/bill-pay-dialog.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { withoutItemsInvoice, withoutPayInvoices } from "./pay-for-items.js";
import type { BillPaying, PayingOrder } from "./table-pay-quote.js";
import {
  billAfterItems,
  creditedNotice,
  keptOnOwnBill,
  movedToBill,
  reopenOf,
  type BillNotice,
} from "./reopened-bill.js";
import type { PartyBill } from "../api/floor-api.js";
import type {
  BillBalance,
  CaptureWarning,
  BillPaymentResult,
  BillPaymentView,
  TillSaleResult,
} from "../api/payments-api.js";
import { readRefundBalance } from "../screens/till-bill-refund.js";
import type { PendingBillPayment, PendingReread, PaidTicketContext } from "./till-app-types.js";

interface PaymentHost {
  api(): TillApi;
  live(): TillLiveConnection | undefined;
  shadowRoot(): ShadowRoot | null;
  handheldMode(): boolean;
  activeTabId(): string | undefined;
  operatorSession(): number;
  partyBills(): PartyBill[];
  billPaying: BillPaying | null;
  billGone: BillNotice | null;
  setBillBalance(value: BillBalance): void;
  setCaptureWarning(value: CaptureWarning | null): void;
  setNfcNotice(value: PayNotice): void;
  paymentsOut: Pick<Map<string, unknown>, "has">;
  unansweredPayments: Map<string, PendingBillPayment>;
  unknownCardOutcome: Map<string, CardOutcomeMark>;
  redraw(): void;
  billPayingNow(id: number): BillPaying | null;
  seen: TableTip["seen"];
  printOwedReceipt: TillDocumentDelivery["printOwedReceipt"];
  switchToBill(id: string): Promise<boolean>;
  hasLeftOrder(id: string, visit: number): boolean;
  rereadPayingOrder(order: PayingOrder, balance?: BillBalance): Promise<void>;
  rereadWaitingFor(open: PayingOrder): void;
  showCounterPaid(open: BillPaying, split: boolean): boolean;
  showPaidTicket(
    open: BillPaying,
    invoice: TillSaleResult,
    payment: BillPaymentView,
    context: PaidTicketContext,
  ): Promise<void>;
  showSettledTicket(
    id: string,
    open: BillPaying,
    payment: BillPaymentView,
    entry: PendingBillPayment,
  ): Promise<boolean>;
}

type WindowResult = BillPaymentResult & { paidOn?: string; sourceBalance?: BillBalance };

export class BillPaymentResults {
  constructor(private readonly app: PaymentHost) {}
  #reopenedByItems?: ReturnType<typeof reopenOf>;
  // Reads and finished sends need the same clock to reject stale replies.
  #payTicks = 0;
  #sendEndedAt = new Map<string, number>();
  #shownBalanceAt = 0;
  #pendingReread: PendingReread | null = null;

  get pendingReread() {
    return this.#pendingReread;
  }
  get reopenedByItems() {
    return this.#reopenedByItems;
  }
  nextTick(): number {
    return ++this.#payTicks;
  }
  sendEnded(key: string): void {
    this.#sendEndedAt.set(key, this.nextTick());
  }

  async rereadBillPaying(
    id: number,
    billId: string,
    order?: PayingOrder,
    current?: () => boolean,
  ): Promise<BillBalance | undefined> {
    const sentAt = this.nextTick();
    let balance: BillBalance;
    try {
      balance =
        current === undefined
          ? await this.app.api().getBillBalance(billId)
          : (await readRefundBalance(this.app.api(), billId))!;
      if (balance === undefined) throw new Error("Unread bill balance");
    } catch {
      const now = this.app.billPayingNow(id);
      if (now !== null && now.refusal === null)
        this.app.billPaying = { ...now, refusal: { code: "unread" } };
      return undefined;
    }
    if (current?.() === false) return undefined;
    await this.showBillPayingBalance(id, billId, balance, sentAt, order);
    return balance;
  }
  async showBillPayingBalance(
    id: number,
    billId: string,
    balance: BillBalance,
    sentAt: number,
    order?: PayingOrder,
  ): Promise<void> {
    if (this.app.activeTabId() === billId) this.app.setBillBalance(balance);
    this.noteListed(billId, balance.payments);
    const now = this.app.billPayingNow(id);
    if (now !== null) {
      let taken = now.taken;
      if (
        !this.app.handheldMode() &&
        now.surface === "table" &&
        taken?.pending !== undefined &&
        balance.status !== "settled" &&
        sentAt >= this.#shownBalanceAt &&
        sentAt > (this.#sendEndedAt.get(billId) ?? 0)
      ) {
        // A timeout ends the equal split, so Pay shows a received share from its row without opening An amount’s Paid screen.
        const payment = receivedContribution(balance, taken);
        if (payment) taken = settledTaken(payment, taken);
      }
      this.app.billPaying = { ...now, balance, taken };
      this.#shownBalanceAt = Math.max(this.#shownBalanceAt, sentAt);
    }
    const freed =
      sentAt > (this.#sendEndedAt.get(billId) ?? 0) &&
      (await this.#freeShownPayment(billId, balance));
    if (freed && order !== undefined) await this.app.rereadPayingOrder(order, balance);
  }

  /** {@link noteListedPayments} for `billId`'s mark, drawn when it changes. */
  noteListed(billId: string, payments: Parameters<typeof noteListedPayments>[3] = []): void {
    if (noteListedPayments(this.app.unknownCardOutcome, this.app.api(), billId, payments))
      this.app.redraw();
  }

  /** The box answered the window's payment `sent` on `billId`. A card for chosen dishes is marked on
   * the bill the box made for them (`paidOn`), as that bill alone lists it. The bill's other cards
   * follow it to the one the box reopened it as, but not those of the window that the box had listed:
   * it reopens no bill with a card pending, so they have ended. */
  noteAnswer(
    billId: string,
    { submissionId, card, reader }: { submissionId: string; card: boolean; reader: boolean },
    { outcome, payment, balance, paidOn = billId, sourceBalance }: WindowResult,
  ): void {
    const marks = this.app.unknownCardOutcome;
    const moved = paidOn !== billId && dropWindowCard(marks, billId, submissionId);
    const others = marks.get(billId);
    const reopened = sourceBalance?.workingOrderId ?? billId;
    if (reopened !== billId && others !== undefined) {
      marks.delete(billId);
      setMark(marks, reopened, {
        ...others,
        window: others.window?.filter((sent) => !sent.listed),
      });
    }
    const unanswered = card && (outcome === "timeout" || outcome === "pending");
    if (unanswered) {
      const cause = outcome === "timeout" ? "reader" : "pending";
      markWindowCard(marks, paidOn, { submissionId, reader, cause });
    }
    this.noteListed(paidOn, [{ submissionId, state: payment.state }, ...balance.payments]);
    this.noteListed(reopened, sourceBalance?.payments);
    if (moved || unanswered) this.app.redraw();
  }

  /** The window's card `sent` on `billId` was refused, or got no answer. `unanswered`: one of its
   * sends got none. The mark goes only on a refusal that means nothing was recorded under its id:
   * others also release the held payment without the box having looked for the earlier send
   * (`READER_REFUSED_BEFORE_LOOKUP`). */
  noteRefusal(
    billId: string,
    { submissionId, reader }: { submissionId: string; reader: boolean },
    error: unknown,
    unanswered: boolean,
  ): void {
    const marks = this.app.unknownCardOutcome;
    const held = this.app.unansweredPayments.get(billId)?.request.submissionId === submissionId;
    if (!held && partPaymentNotRecorded(error)) {
      if (!dropWindowCard(marks, billId, submissionId)) return;
    } else if (unanswered)
      markWindowCard(marks, billId, { submissionId, reader, cause: refusedCause(error) });
    else return;
    this.app.redraw();
  }

  #startPendingReread(dialogId: number, paymentId: string, taken: PayTaken, billId?: string): void {
    if (!this.app.handheldMode()) return;
    const running = this.#pendingReread;
    if (running?.dialogId === dialogId && running.billId === billId) {
      running.pending.set(paymentId, taken);
      return;
    }
    this.stopPendingReread();
    const reread: PendingReread = {
      dialogId,
      ...(billId === undefined ? {} : { billId }),
      pending: new Map([[paymentId, taken]]),
      out: false,
      retry: false,
      stop: watchPendingCard(this.app.live(), {
        retry: () => reread.retry,
        run: () => this.#refreshPendingPayment(reread),
      }),
    };
    this.#pendingReread = reread;
  }

  stopPendingReread(): void {
    this.#pendingReread?.stop();
    this.#pendingReread = null;
  }

  async #refreshPendingPayment(reread: PendingReread): Promise<void> {
    if (this.#pendingReread !== reread) return;
    const open = this.app.billPayingNow(reread.dialogId);
    if (open === null) {
      this.stopPendingReread();
      return;
    }
    reread.out = true;
    try {
      await this.#pendingRead(reread, reread.billId ?? open.billId);
    } finally {
      reread.out = false;
    }
    if (this.#pendingReread === reread && reread.pending.size === 0) this.stopPendingReread();
  }

  async #pendingRead(reread: PendingReread, billId: string): Promise<void> {
    // A reply that cannot be used leaves the timer armed even while the feed is ready.
    reread.retry = true;
    const sentAt = this.nextTick();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let balance: BillBalance;
    try {
      balance = await this.app.api().getBillBalance(billId, { signal: limit.signal });
    } catch {
      return;
    } finally {
      limit.done();
    }
    if (
      this.#pendingReread !== reread ||
      sentAt < this.#shownBalanceAt ||
      sentAt <= (this.#sendEndedAt.get(billId) ?? 0)
    )
      return;
    this.app.seen(balance.payments);
    reread.retry = false;
    if (reread.billId === undefined)
      await this.showBillPayingBalance(reread.dialogId, billId, balance, sentAt);
    else this.noteListed(billId, balance.payments);
    let ended = false;
    let notCharged = false;
    for (const [id, taken] of [...reread.pending]) {
      const payment = balance.payments.find((shown) => shown.id === id);
      if (payment?.state === "pending") continue;
      if (payment === undefined || (await this.#onPendingEnded(reread, taken, payment, balance))) {
        reread.pending.delete(id);
        ended = true;
        notCharged ||= payment?.state === "failed";
      } else reread.retry = true;
    }
    const open = this.app.billPayingNow(reread.dialogId);
    if (!ended || reread.billId === undefined || open === null) return;
    const reopen = this.#reopenedByItems;
    if (reopen?.to === open.billId && keptOnOwnBill(balance, reread.billId, notCharged)) {
      this.#reopenedByItems = { ...reopen, to: balance.workingOrderId };
      await this.#moveToReopened(open, balance);
    } else await this.#rereadAfterPaid(open);
    this.app.rereadWaitingFor(open);
  }

  // A late answer must leave the next guest’s form alone.
  async #onPendingEnded(
    reread: PendingReread,
    taken: PayTaken,
    payment: BillPaymentView,
    balance: BillBalance,
  ): Promise<boolean> {
    const dialog = () =>
      this.app.shadowRoot()!.querySelector<TillBillPayDialog>("till-bill-pay-dialog");
    const own = () => {
      const now = this.app.billPayingNow(reread.dialogId);
      return now?.taken === taken && dialog()?.showsTaken !== false ? now : null;
    };
    const before = own();
    const paidOn = reread.billId;
    const settled = payment.state === "received" && balance.status === "settled";
    if (
      settled &&
      before !== null &&
      (paidOn === undefined ||
        before.surface === "table" ||
        this.app.showCounterPaid(before, paidOn !== undefined))
    ) {
      const ticket = await readPendingTicket(this.app.api(), paidOn ?? before.billId);
      if (ticket === null && paidOn === undefined) return false;
      const now = own();
      if (ticket !== null && now !== null) {
        dialog()?.paymentAccepted();
        await this.app.showPaidTicket(now, ticket, payment, {
          ...settledTaken(payment, taken),
          paidOn,
          reader: taken.reader,
        });
        return true;
      }
    }
    if (settled && paidOn !== undefined) void this.app.printOwedReceipt(paidOn);
    const now = own();
    if (now !== null) {
      this.app.billPaying = {
        ...now,
        asked: null,
        preview: null,
        ...(payment.state === "received"
          ? {
              taken: settledTaken(payment, taken),
              refusal: null,
            }
          : {
              taken: null,
              refusal: { code: payment.state === "declined" ? "declined" : "payment_failed" },
            }),
      };
      return true;
    }
    const shown = this.app.billPayingNow(reread.dialogId);
    if (shown === null) return true;
    if (shown.taken === taken) this.app.billPaying = { ...shown, taken: null };
    const amount = formatMoney(payment.applied, currentLocale());
    this.app.setNfcNotice(
      payment.state === "received"
        ? { message: t("bill_pay.late_received").replace("{amount}", () => amount), tone: "info" }
        : {
            lateDecline: true,
            message: t("bill_pay.late_not_charged").replace("{amount}", () => amount),
            tone: "error",
          },
    );
    dialog()?.cardEnded(taken, payment.state === "received");
    return true;
  }

  async #freeShownPayment(billId: string, balance: BillBalance): Promise<boolean> {
    const entry = this.app.unansweredPayments.get(billId);
    if (entry === undefined || this.app.paymentsOut.has(billId)) return false;
    const payment = balance.payments.find(
      (shown) => shown.submissionId === entry.request.submissionId,
    );
    if (payment === undefined) return false;
    if (payment.state === "received" && balance.status === "settled") {
      this.app.unansweredPayments.delete(billId);
      const open = this.app.billPaying;
      if (open === null || open.billId !== billId) return true;
      return this.app.showSettledTicket(billId, open, payment, entry);
    }
    if (
      payment.state === "pending" &&
      (entry.pendingRefusal !== undefined || entry.unconfirmed !== true)
    ) {
      const refusal: PayRefusal = entry.pendingRefusal ?? { code: "network" };
      const held = { ...entry, unconfirmed: true, pendingRefusal: refusal };
      this.app.unansweredPayments.set(billId, held);
      const open = this.app.billPaying;
      if (open?.billId === billId)
        this.app.billPaying = {
          ...open,
          ...held.shown,
          taken: null,
          refusal: held.pendingRefusal,
        };
      return false;
    }
    this.app.unansweredPayments.delete(billId);
    const open = this.app.billPaying;
    if (open === null || open.billId !== billId) return true;
    const pending = { change: null, paymentId: payment.id, pending: payment.applied };
    if (payment.state === "pending") this.#startPendingReread(open.id, payment.id, pending);
    const outcome: Pick<BillPaying, "taken" | "refusal"> =
      payment.state === "received"
        ? { taken: { change: payment.change, paymentId: payment.id }, refusal: null }
        : payment.state === "pending"
          ? { taken: pending, refusal: null }
          : {
              taken: null,
              refusal: { code: payment.state === "declined" ? "declined" : "payment_failed" },
            };
    this.app.billPaying = { ...open, asked: null, preview: null, ...outcome };
    return true;
  }

  async afterPaymentOut(senderId: number, billId: string): Promise<void> {
    const that = this.app.billPaying;
    if (that === null || that.id === senderId || that.billId !== billId) return;
    const entry = this.app.unansweredPayments.get(billId);
    if (entry?.unconfirmed === true) {
      this.app.billPaying = {
        ...that,
        ...entry.shown,
        busy: false,
        refusal: entry.pendingRefusal ?? { code: "network" },
      };
      return;
    }
    this.app.billPaying = { ...that, busy: false, asked: null, preview: null, refusal: null };
    await this.rereadBillPaying(that.id, billId);
  }

  async onBillPaid(
    open: BillPaying,
    result: WindowResult,
    { readerName, readerMakesSlip, dishes }: PendingBillPayment,
    cancelled: boolean,
  ): Promise<void> {
    if (open.found && open.visit === this.app.operatorSession())
      this.app.shadowRoot()!.querySelector("till-find-bill-screen")?.readAgain();
    const now = this.app.billPayingNow(open.id);
    if (now === null) return;
    const notCharged = NOT_CHARGED_OUTCOMES.has(result.outcome);
    // Pay for items answers the new bill's balance, never the table's.
    const own = result.paidOn === undefined ? result.balance : undefined;
    const shown = own === undefined ? {} : { balance: own };
    const to = own === undefined ? billAfterItems(open.billId, result, notCharged) : undefined;
    this.#reopenedByItems = to && reopenOf(this.app.partyBills(), open.billId, to.workingOrderId);
    const reread = () =>
      to === undefined
        ? this.#rereadAfterPaid(open, own, result.sourceBalance)
        : this.#moveToReopened(open, to);
    if (this.app.activeTabId() === open.billId && own !== undefined) this.app.setBillBalance(own);
    const held = this.app.unansweredPayments.get(open.billId);
    if (result.payment.state === "pending" && held?.pendingRefusal !== undefined) {
      this.app.billPaying = {
        ...now,
        ...held.shown,
        ...shown,
        refusal: held.pendingRefusal,
        taken: null,
        busy: false,
      };
      await reread();
      return;
    }
    if (notCharged) {
      // The put-back moved the table's bill's revisions, so its confirmation could only be refused.
      this.app.billPaying = {
        ...withoutItemsInvoice(now),
        ...shown,
        ...(own === undefined || now.quote?.request.asked === now.asked
          ? { asked: null, preview: null }
          : {}),
        refusal: cancelled
          ? { code: "payment_failed", text: t("bill_pay.no_payment_taken") }
          : {
              code:
                result.outcome === "network_unavailable"
                  ? "card_network"
                  : result.outcome === "failed"
                    ? "payment_failed"
                    : "declined",
            },
        busy: false,
      };
      if (own === undefined) await reread();
      return;
    }
    this.app
      .shadowRoot()!
      .querySelector<TillBillPayDialog>("till-bill-pay-dialog")
      ?.paymentAccepted();
    const taken = paymentTaken(result.payment, result.paidOn, readerName, readerMakesSlip, dishes);
    if (result.invoice !== undefined)
      this.app.setCaptureWarning(result.balance.captureWarning ?? null);
    if (
      result.invoice !== undefined &&
      (own !== undefined ||
        open.surface === "table" ||
        this.app.showCounterPaid(open, result.paidOn !== undefined))
    ) {
      await this.app.showPaidTicket(open, result.invoice, result.payment, {
        slipPaymentId: taken.slipPaymentId,
        paidOn: result.paidOn,
        returnTo: result.sourceBalance?.workingOrderId,
        reader: readerName,
        items: result.payment.state === "received" ? taken.items : undefined,
      });
      return;
    }
    if (result.invoice !== undefined && result.paidOn !== undefined)
      void this.app.printOwedReceipt(result.paidOn);
    this.app.billPaying = {
      ...withoutPayInvoices(now),
      ...shown,
      asked: null,
      preview: null,
      refusal: null,
      taken,
      busy: false,
    };
    if (result.payment.state === "pending")
      this.#startPendingReread(open.id, result.payment.id, taken, result.paidOn);
    await reread();
    this.app.rereadWaitingFor(open);
  }

  async #rereadAfterPaid(
    open: BillPaying,
    balance?: BillBalance,
    answered?: BillBalance,
  ): Promise<void> {
    if (balance === undefined && answered !== undefined)
      await this.showBillPayingBalance(open.id, open.billId, answered, this.nextTick());
    await this.app.rereadPayingOrder(
      open,
      balance ?? answered ?? (await this.rereadBillPaying(open.id, open.billId)),
    );
  }

  async #moveToReopened(open: BillPaying, reopened: BillBalance): Promise<void> {
    const now = this.app.billPayingNow(open.id);
    if (now !== null) this.app.billPaying = movedToBill(now, reopened);
    if (this.app.hasLeftOrder(open.billId, open.visit)) return;
    if (!(await this.app.switchToBill(reopened.workingOrderId))) return;
    this.app.setBillBalance(reopened);
    await this.app.rereadPayingOrder(movedToBill(open, reopened), reopened);
    this.showCredited(reopened.workingOrderId, open.id);
  }

  showCredited(to: string, id?: number): void {
    const reopen = this.#reopenedByItems;
    if (reopen?.to !== to || this.app.activeTabId() !== to) return;
    this.app.billGone = creditedNotice(this.app.partyBills(), reopen);
    const now = id === undefined ? null : this.app.billPayingNow(id);
    if (now?.billId === to && this.app.billGone !== null)
      this.app.billPaying = { ...now, credited: this.app.billGone };
  }
}
