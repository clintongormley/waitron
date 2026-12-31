import { countedPaid } from "../widgets/bill-payments-list.js";
import type { CounterListRefresh } from "../screens/counter-list-refresh.js";
import type { TillBoxConnection } from "../till-box-connection.js";
import type { TillInfo, DeviceEquipment } from "../api/device-session-api.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { CounterPaidSettlement } from "./counter-paid-settlement.js";
import type { CounterHandOver } from "./counter-hand-over.js";
import type { TableActionChecks } from "./table-action-checks.js";
import type { BillPaymentChecks } from "./bill-payment-checks.js";
import { confirmedPayment } from "./bill-payment-confirmation.js";
import { answerPaymentAllergy } from "./payment-allergy.js";
import type { FixedReader } from "./pay-equipment.js";
import {
  reportCheckedCard,
  countedReceipt,
  settlementForPaidBill,
  checkedSettledBill,
  followOffer,
} from "./paid-settlement.js";
import * as cards from "./settled-cards.js";
import * as payInvoice from "./pay-invoice-choice.js";
import * as tillStorage from "./local-storage.js";
import { unansweredBillPayment } from "./unanswered-bill-payment.js";
import { cardRefusal, refusalOf, isLatestSend, moneyPlus } from "./bill-payment.js";
import { requestBillReaderStop, type BillReaderStop } from "./bill-reader-stop.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { TillDocumentDelivery } from "../screens/till-document-delivery.js";
import * as pending from "./pending-card-watch.js";
import { isBoxUnreachable, type TillApi } from "../api/client.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";
import * as reader from "./presented-reader.js";
import {
  NOT_CHARGED_OUTCOMES,
  READER_REFUSED_BEFORE_LOOKUP,
  stoppedOnReader,
} from "../till-app-helpers.js";
import {
  paymentTaken,
  readPendingTicket,
  receivedContribution,
  receivedPart,
  recoveredPayment,
  settledTaken,
} from "./items-paid.js";
import type { TableTip } from "./agreed-tip.js";
import type {
  BillPayConfirmDetail,
  TillBillPayDialog,
  PayTaken,
} from "../widgets/bill-pay-dialog.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import * as items from "./pay-for-items.js";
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
import type {
  BillPaymentInFlight,
  CounterPaymentPlacement,
  PendingBillPayment,
  PendingReread,
  PaidTicketContext,
} from "./till-app-types.js";

export interface PaymentHost {
  allergy(): import("../screens/table-allergy.js").TableAllergy;
  api(): TillApi;
  live(): TillLiveConnection | undefined;
  shadowRoot(): ShadowRoot | null;
  handheldMode(): boolean;
  activeTabId(): string | undefined;
  partyBills(): PartyBill[];
  billPaying: BillPaying | null;
  setBillGone(value: BillNotice | null): void;
  setBillBalance(value: BillBalance): void;
  setCaptureWarning(value: CaptureWarning | null): void;
  sayLateCard(payment: BillPaymentView, billId?: string): void;
  paymentsOut: Map<string, BillPaymentInFlight>;
  unansweredPayments: Map<string, PendingBillPayment>;
  unknownCardOutcome: Map<string, reader.CardOutcomeMark>;
  billPayingNow(id: number): BillPaying | null;
  seen: TableTip["seen"];
  printOwedReceipt: TillDocumentDelivery["printOwedReceipt"];
  switchToBill(id: string): Promise<boolean>;
  hasLeftOrder(id: string, visit: number): boolean;
  rereadPayingOrder(order: PayingOrder, balance?: BillBalance): Promise<void>;
  placement(): CounterPaymentPlacement;
  box: TillBoxConnection;
  paymentChecks(): BillPaymentChecks;
  billRevisions: TableActionChecks["billRevisions"];
  counterPaid: CounterPaidSettlement;
  handOver: CounterHandOver;
  taken: TableTip["taken"];
  closeBillPaying(): void;
  releaseCounterOrder(id: string): void;
  releasePaidBill(open: PayingOrder): void;
  refreshCollection(id: string): Promise<void>;
  refreshAfterWrite: CounterListRefresh["refreshAfterWrite"];
  rendered(): Promise<unknown>;
  requestUpdate(): void;
  counterWaiting(): CounterWaitingOrder[];
  deviceEquipment(): DeviceEquipment | null;
  fixedPayReader(): FixedReader | null;
  readerName(id?: string): string | undefined;
  readerMakesSlip(id?: string): boolean;
  canStopReaderPayment(): boolean;
  cardReader(): TillInfo["cardProvider"];
  otherCardMachines(): NonNullable<TillInfo["otherCardMachines"]>;
  issuerNif(): string | undefined;
  payInvoiceFacts(): Parameters<typeof payInvoice.payHeldInvoice>[1];
  started(): void;
  closeItems(): void;
  closeOwn(): void;
  withReaderPayment<T>(reader: boolean, run: () => Promise<T>): Promise<T>;
}

export class BillPaymentResults {
  constructor(private readonly app: PaymentHost) {}
  #reopenedByItems?: ReturnType<typeof reopenOf>;
  // Reads and finished sends need the same clock to reject stale replies.
  #payTicks = 0;
  #sendEndedAt = new Map<string, number>();
  #shownBalanceAt = 0;
  countChangedAt = 0;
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
    } catch (error) {
      const now = this.app.billPayingNow(id);
      const unreachable = isBoxUnreachable(error);
      const refusal: PayRefusal = { code: "unread", balanceRead: true, unreachable };
      if (now && (!now.refusal || now.refusal.balanceRead))
        this.app.billPaying = { ...now, refusal };
      return undefined;
    }
    if (current?.() === false) return undefined;
    await this.showBillPayingBalance(id, billId, balance, sentAt, order);
    followOffer(this.app, id, balance);
    if (order) await this.#showCounted(id, balance);
    return balance;
  }

  async #showCounted(id: number, balance: BillBalance) {
    const open = this.app.billPayingNow(id);
    if (
      !balance.saleId ||
      !countedPaid(balance) ||
      open?.balance !== balance ||
      open.refunding ||
      open.busy
    )
      return;
    const payment = balance.payments.find(
      (p) => p.state === "pending" && p.readerChoice === "count-paid",
    )!;
    const ticket = await readPendingTicket(this.app.api(), open.billId);
    const current = this.app.billPayingNow(id);
    if (!ticket || current?.balance !== balance || current.busy) return;
    const taken = current.taken?.paymentId === payment.id ? current.taken : undefined;
    const receipt = countedReceipt(payment, {
      balance,
      api: this.app.api(),
      live: this.app.live(),
    });
    this.app.closeBillPaying();
    this.app.placement().setResult(ticket);
    this.app.placement().showTicket(current.billId, current.printed !== true, {
      ...receipt,
      paid: { ...receipt.paid, reader: taken?.reader },
      surface: current.surface,
      cashChange: null,
      slipPaymentId: taken?.slipPaymentId,
      ...(current.surface === "counter" ? { keepsBasket: true as const } : {}),
      ...(current.found ? { found: true as const } : {}),
    });
  }

  async showBillPayingBalance(
    id: number,
    billId: string,
    balance: BillBalance,
    sentAt: number,
    order?: PayingOrder,
  ): Promise<void> {
    if (sentAt < this.countChangedAt) return void (await this.rereadBillPaying(id, billId, order));
    if (this.app.activeTabId() === billId) this.app.setBillBalance(balance);
    const now = this.app.billPayingNow(id);
    const card = this.app.unknownCardOutcome.get(billId)?.windowCards?.[0]?.id;
    const late =
      now?.found?.finished && !now.busy && pending.moneyIn(balance)
        ? balance.payments.find((p) => p.submissionId === card && p.state === "received")
        : undefined;
    if (now && late) return void (await this.#showSettledTicket(billId, { ...now, balance }, late));
    // Pay just opened from Find a bill still needs the mark, to say that the amount changed.
    if (!now?.found) cards.settleWindowCards(this.app.unknownCardOutcome, balance.payments);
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
        if (payment) taken = receivedPart(payment, taken);
      }
      if (!now.busy && !now.refunding && pending.guestSettled(now.balance, balance)) {
        this.app.closeBillPaying();
        this.app.releasePaidBill(now);
      } else {
        this.app.billPaying = pending.refreshedBill(now, balance, taken);
      }
      this.#shownBalanceAt = Math.max(this.#shownBalanceAt, sentAt);
    }
    if (
      now?.cancellingOnline &&
      !balance.payments.some((p) => p.entry === "online" && p.state === "pending")
    ) {
      if (balance.status === "abandoned") await this.app.rereadPayingOrder(now, balance);
      else if (!balance.payments.some((p) => p.state === "received")) {
        const tab = await this.app
          .api()
          .getTabLines(billId)
          .catch(() => undefined);
        const open = this.app.billPayingNow(id);
        if (open && tab) {
          const removed = pending.removedNotice(now.cancellingOnline, tab.lines);
          this.app.billPaying = { ...open, removed, cancellingOnline: undefined };
          if (removed) await this.app.rereadPayingOrder(open, balance);
        }
      }
    }
    const freed =
      sentAt > (this.#sendEndedAt.get(billId) ?? 0) &&
      (await this.#freeShownPayment(billId, balance));
    if (freed && order !== undefined) await this.app.rereadPayingOrder(order, balance);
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
      stop: pending.watchPendingCard(this.app.live(), {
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
    cards.settleWindowCards(this.app.unknownCardOutcome, balance.payments);
    if (reread.billId === undefined)
      await this.showBillPayingBalance(reread.dialogId, billId, balance, sentAt);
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
    if (ended && reread.billId !== undefined)
      await this.#afterItemsCheck(reread.dialogId, reread.billId, balance, notCharged);
  }

  async checkPending(
    original: BillPaying,
    submissionId: string,
    choice?: BillPaymentView["readerChoice"],
    replaced?: (balance: BillBalance) => void,
  ) {
    const sentAt = this.nextTick();
    const { id, billId } = original;
    const api = this.app.api();
    const result = await this.#checkReader(billId, submissionId, choice);
    const open = this.app.billPayingNow(id);
    if (!open && original.found && api === this.app.api() && "payment" in result) {
      return reportCheckedCard(this.app, original, result);
    }
    if (
      !open ||
      open.billId !== billId ||
      sentAt < this.#shownBalanceAt ||
      sentAt <= (this.#sendEndedAt.get(billId) ?? 0)
    )
      return;
    if (!this.#checked(open, result)) return;
    const { balance, payment } = result;
    this.app.seen(balance.payments);
    const watch = this.#pendingReread;
    const taken = watch?.pending.get(payment.id) ?? open.taken;
    await this.showBillPayingBalance(id, billId, balance, sentAt);
    if (payment.state === "pending" && payment.readerChoice === "count-paid")
      return this.#showCounted(id, balance);
    if (
      payment.state === "pending" &&
      payment.readerChoice === "replace" &&
      this.app.billPayingNow(id)?.balance === balance
    )
      replaced?.(balance);
    const settled = checkedSettledBill(this.app.billPayingNow(id), balance, payment, taken);
    if (settled) return void (await this.#showSettledTicket(billId, settled, payment));
    if (payment.state === "pending" || taken?.paymentId !== payment.id) return;
    const owedWas =
      open.found && open.balance ? moneyPlus(open.balance.outstanding, payment.applied) : undefined;
    if (await this.#onPendingEnded({ dialogId: id }, taken, payment, balance, owedWas)) {
      if (watch?.pending.delete(payment.id) && !watch.pending.size && watch === this.#pendingReread)
        this.stopPendingReread();
    }
  }

  #checkRefusal?: PayRefusal;
  #checked(open: BillPaying, result: BillPaymentResult | PayRefusal): result is BillPaymentResult {
    const checked = "payment" in result;
    cards.noteCheckedCard(this.app.unknownCardOutcome, open.billId, result);
    if (!open.refusal || open.refusal.code === "unread" || open.refusal === this.#checkRefusal) {
      this.#checkRefusal = checked ? undefined : result;
      if (open.refusal || !checked)
        this.app.billPaying = { ...open, refusal: this.#checkRefusal ?? null };
    }
    return checked;
  }

  async #checkReader(
    billId: string,
    submissionId: string,
    choice?: BillPaymentView["readerChoice"],
  ): Promise<BillPaymentResult | PayRefusal> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const options = { signal: limit.signal, choice };
      const reply = await this.app.api().checkBillReaderPayment(billId, submissionId, options);
      return reply ?? { code: "network" };
    } catch (error) {
      const refusal = refusalOf(error);
      return refusal.code === "network" ? { code: "unread" } : refusal;
    } finally {
      limit.done();
    }
  }

  async #checkItems(dialogId: number, taken: PayTaken, billId: string, submissionId: string) {
    const result = await this.#checkReader(billId, submissionId);
    const open = this.app.billPayingNow(dialogId);
    if (!open || open.taken !== taken) return;
    if (!this.#checked(open, result)) return;
    const { payment, balance } = result;
    if (payment.state === "pending") return;
    const watch = this.#pendingReread;
    if (watch?.pending.get(payment.id) === taken) {
      watch.pending.delete(payment.id);
      if (!watch.pending.size) this.stopPendingReread();
    }
    this.app.seen(balance.payments);
    await this.#onPendingEnded({ dialogId, billId }, taken, payment, balance);
    await this.#afterItemsCheck(dialogId, billId, balance, payment.state === "failed");
  }

  async #afterItemsCheck(
    dialogId: number,
    billId: string,
    balance: BillBalance,
    notCharged: boolean,
  ) {
    const open = this.app.billPayingNow(dialogId);
    if (open === null) return;
    const reopen = this.#reopenedByItems;
    if (reopen?.to === open.billId && keptOnOwnBill(balance, billId, notCharged)) {
      this.#reopenedByItems = { ...reopen, to: balance.workingOrderId };
      await this.#moveToReopened(open, balance);
    } else await this.#rereadAfterPaid(open);
    this.#rereadWaitingFor(open);
  }
  async #onPendingEnded(
    { dialogId, billId: paidOn }: Pick<PendingReread, "dialogId" | "billId">,
    taken: PayTaken,
    payment: BillPaymentView,
    balance: BillBalance,
    owedWas?: string,
  ): Promise<boolean> {
    const dialog = () =>
      this.app.shadowRoot()!.querySelector<TillBillPayDialog>("till-bill-pay-dialog");
    const own = () => {
      const now = this.app.billPayingNow(dialogId);
      return now?.taken === taken && dialog()?.showsTaken !== false ? now : null;
    };
    const before = own();
    const settled = payment.state === "received" && pending.moneyIn(balance);
    if (
      settled &&
      before !== null &&
      (paidOn === undefined ||
        before.surface === "table" ||
        this.#showCounterPaid(before, paidOn !== undefined))
    ) {
      const ticket = await readPendingTicket(this.app.api(), paidOn ?? before.billId);
      if (ticket === null && paidOn === undefined) return false;
      const now = own();
      if (ticket !== null && now !== null) {
        dialog()?.paymentAccepted();
        await this.showPaidTicket(now, ticket, payment, {
          ...settledTaken(payment, taken),
          balance,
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
              taken: receivedPart(payment, taken),
              refusal: null,
            }
          : {
              taken: null,
              refusal: {
                code: payment.state === "declined" ? "declined" : "payment_failed",
                ...(owedWas && { owedWas }),
              },
            }),
      };
      return true;
    }
    const shown = this.app.billPayingNow(dialogId);
    if (shown === null) return true;
    if (shown.taken === taken) this.app.billPaying = { ...shown, taken: null };
    if (payment.state === "received" && payment.saleId) taken.onReceipt?.(payment, undefined, true);
    this.app.sayLateCard(payment);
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
    if (payment.state === "received" && pending.moneyIn(balance)) {
      this.app.unansweredPayments.delete(billId);
      const open = this.app.billPaying;
      if (open === null || open.billId !== billId) return true;
      return this.#showSettledTicket(billId, open, payment, entry);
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
    const taken = recoveredPayment(payment, entry);
    if (taken?.pending !== undefined) this.#startPendingReread(open.id, payment.id, taken);
    this.app.billPaying = {
      ...open,
      asked: null,
      preview: null,
      taken,
      refusal: taken
        ? null
        : { code: payment.state === "declined" ? "declined" : "payment_failed" },
    };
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
    result: BillPaymentResult & { paidOn?: string; sourceBalance?: BillBalance },
    { readerName, readerMakesSlip, dishes, onReceipt }: PendingBillPayment,
    cancelled: boolean,
  ): Promise<void> {
    const now = this.app.billPayingNow(open.id);
    if (now === null) return;
    const own = result.paidOn === undefined ? result.balance : undefined;
    const shown = own === undefined ? {} : { balance: own };
    const notCharged = NOT_CHARGED_OUTCOMES.has(result.outcome);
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
      const owedWas = open.found ? open.balance?.outstanding : undefined;
      this.app.billPaying = {
        ...items.withoutItemsInvoice(now),
        ...shown,
        ...(own === undefined || now.quote?.request.asked === now.asked
          ? { asked: null, preview: null }
          : {}),
        refusal: cardRefusal(result.outcome, cancelled, owedWas),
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
    const paidOn = result.paidOn;
    if (result.payment.state === "pending") taken.onReceipt = onReceipt;
    if (paidOn !== undefined && result.payment.state === "pending") {
      taken.separatePayment = result.payment;
      taken.check = () => this.#checkItems(open.id, taken, paidOn, result.payment.submissionId);
    }
    if (result.invoice !== undefined)
      this.app.setCaptureWarning(result.balance.captureWarning ?? null);
    if (
      result.invoice !== undefined &&
      (own !== undefined ||
        open.surface === "table" ||
        this.#showCounterPaid(open, result.paidOn !== undefined))
    ) {
      await this.showPaidTicket(open, result.invoice, result.payment, {
        balance: result.balance,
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
      ...items.withoutPayInvoices(now),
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
    this.#rereadWaitingFor(open);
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
    const mark = this.app.unknownCardOutcome.get(open.billId);
    if (mark !== undefined) this.app.unknownCardOutcome.set(reopened.workingOrderId, mark);
    if (this.app.hasLeftOrder(open.billId, open.visit)) return;
    if (!(await this.app.switchToBill(reopened.workingOrderId))) return;
    this.app.setBillBalance(reopened);
    await this.app.rereadPayingOrder(movedToBill(open, reopened), reopened);
    this.showCredited(reopened.workingOrderId, open.id);
  }

  showCredited(to: string, id?: number): void {
    const reopen = this.#reopenedByItems;
    if (reopen?.to !== to || this.app.activeTabId() !== to) return;
    const credited = creditedNotice(this.app.partyBills(), reopen);
    this.app.setBillGone(credited);
    const now = id === undefined ? null : this.app.billPayingNow(id);
    if (now?.billId === to && credited !== null) this.app.billPaying = { ...now, credited };
  }
  #paymentSends = new Map<string, number>();
  async #showSettledTicket(
    billId: string,
    open: BillPaying,
    payment: BillPaymentView,
    entry?: PendingBillPayment,
  ): Promise<boolean> {
    const api = this.app.api();
    const session = this.app.placement().operatorSession();
    this.app.billPaying = { ...open, busy: true };
    // The native dialog's queued open must run while its host is still connected.
    await this.app.rendered();
    const dialog = this.app.shadowRoot()!.querySelector<TillBillPayDialog>("till-bill-pay-dialog");
    await dialog?.updateComplete;
    await dialog?.shadowRoot?.querySelector<HTMLElement & { updateComplete: Promise<boolean> }>(
      "wt-dialog",
    )?.updateComplete;
    if (
      this.app.api() !== api ||
      this.app.placement().operatorSession() !== session ||
      this.app.billPayingNow(open.id) === null
    )
      return true;
    dialog?.paymentAccepted();
    entry?.onReceipt?.();
    this.app.closeBillPaying();
    const current = () =>
      this.app.api() === api &&
      this.app.placement().operatorSession() === session &&
      this.app.billPaying === null &&
      (open.found !== undefined ||
        (open.surface === "counter"
          ? !this.app.placement().hasLeftCounterOrder(billId, open.visit)
          : !this.app.hasLeftOrder(billId, open.visit)));
    try {
      const ticket = await api.getFiledTicket(billId);
      if (current())
        await this.showPaidTicket(open, ticket, payment, {
          slipPaymentId: entry?.readerMakesSlip ? undefined : payment.id,
          reader: entry?.readerName,
        });
    } catch {
      if (!current()) return true;
      this.app.placement().say("bill_pay.ticket_unread");
      if (open.found) {
        void this.app.printOwedReceipt(billId);
        this.app.releasePaidBill(open);
      }
      if (open.surface === "counter") {
        this.app.releaseCounterOrder(billId);
        await this.app.refreshAfterWrite("held", "refresh.held_after_sale");
      }
    }
    return true;
  }
  onBillPayStop(): void {
    const open = this.app.billPaying;
    if (open === null) return;
    const send = this.app.paymentsOut.get(open.billId);
    if (send?.dialogId !== open.id || send.readerStop === undefined) return;
    void requestBillReaderStop(this.app.api(), open.billId, send.readerStop, () =>
      this.app.requestUpdate(),
    );
  }

  async onBillPayConfirm(event: Event, onReceipt: NonNullable<PendingBillPayment["onReceipt"]>) {
    let open = this.app.billPaying!;
    if (open.busy) return;
    const confirmation: BillPayConfirmDetail =
      (event as CustomEvent<BillPayConfirmDetail | null>).detail ?? {};
    const { quote } = confirmation;
    if (quote !== undefined) {
      if (
        open.quote !== quote ||
        quote.request.context !== this.app.paymentChecks().billPayQuoteContext(open)
      )
        return;
      await this.app.paymentChecks().onBillPayPreview(quote.request.asked, quote);
      const checked = this.app.billPayingNow(open.id);
      if (checked?.asked !== quote.request.asked || checked.preview === null) return;
      open = checked;
    }
    const { asked: original, preview } = open;
    if (!original || !preview) return;
    const submission = confirmedPayment(this.app, open, original, confirmation, onReceipt);
    return this.#sendPayment(open, submission, true);
  }

  async #sendPayment(open: BillPaying, submission: PendingBillPayment, canAsk: boolean) {
    const key = open.billId;
    const asked = submission.shown.asked;
    const previous = this.app.unansweredPayments.get(key);
    if (previous?.unconfirmed !== true && this.app.paymentChecks().refusedUnsent(open)) return;
    this.app.started();
    this.app.closeItems();
    this.app.closeOwn();
    const turn = (this.#paymentSends.get(key) ?? 0) + 1;
    this.#paymentSends.set(key, turn);
    this.app.billPaying = { ...open, refusal: null, taken: null, refunded: null, busy: true };
    const session = this.app.placement().operatorSession();
    const api = this.app.api();
    const replaced = () => !!open.found && api !== this.app.api();
    const disconnected = new DOMException("Connection changed", "AbortError");
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    // Refreshes can wait indefinitely, so release the hold before starting them.
    const release = () => {
      if (!isLatestSend(this.#paymentSends, key, turn) || !this.app.paymentsOut.delete(key)) return;
      if (open.found && !this.app.billPayingNow(open.id)) this.app.requestUpdate();
      void this.afterPaymentOut(open.id, key);
    };
    const { request, shown } = submission;
    const readerPayment = request.entry === "reader";
    const checking = readerPayment && submission.unconfirmed === true;
    let noAnswer = false;
    const settle = (error?: unknown, pending = false) => {
      if (!isLatestSend(this.#paymentSends, key, turn)) return;
      this.sendEnded(key);
      const unanswered = unansweredBillPayment(submission, asked, error, {
        pending,
        noAnswer,
        checking: out.checking,
      });
      if (unanswered === null) this.app.unansweredPayments.delete(key);
      else this.app.unansweredPayments.set(key, unanswered);
      release();
    };
    const card = asked.pay.method === "card";
    const marks = this.app.unknownCardOutcome;
    const markUnknown = (cause?: "reader" | "pending", held?: BillBalance) => {
      marks.set(key, reader.markWindow(marks.get(key), request.submissionId, cause, held));
      this.app.requestUpdate();
    };
    const stripeReader = this.app.cardReader() === "stripe_terminal";
    const readerStop: BillReaderStop | undefined =
      !checking && asked.card?.entry === "reader" && this.app.canStopReaderPayment()
        ? { submissionId: request.submissionId, signal: limit.signal, status: "ready" }
        : undefined;
    const out = { dialogId: open.id, shown, readerStop, checking };
    this.app.paymentsOut.set(key, out);
    let question: unknown;
    await this.app.box.holdingReload(async () => {
      try {
        const result = await this.app.withReaderPayment(asked.card?.entry === "reader", () =>
          this.app.box.resend(
            (signal) =>
              items.takePayment(api, key, shown.asked.choice, request, {
                signal,
                checking: out.checking,
              }),
            limit.signal,
            () => !replaced() && session === this.app.placement().operatorSession(),
            () => {
              noAnswer = true;
              if (out.checking || !readerPayment) return;
              out.checking = true;
              out.readerStop = undefined;
              this.app.requestUpdate();
            },
          ),
        );
        const stopOutcome =
          result.payment.state === "failed" && NOT_CHARGED_OUTCOMES.has(result.outcome)
            ? await readerStop?.answer
            : undefined;
        if (replaced()) throw disconnected;
        if (card && result.outcome === "timeout") markUnknown("reader", result.balance);
        if (card && result.outcome === "pending") markUnknown("pending", result.balance);
        const cancelled = stoppedOnReader(stopOutcome, stripeReader, result);
        settle(undefined, result.payment.state === "pending");
        if (result.payment.state === "received" && (result.invoice || result.payment.hasTicket))
          submission.onReceipt?.(result.payment, result.paidOn);
        this.app.taken(open.billId, asked.choice.kind === "items", result);
        if (result.payment.state === "received" && asked.card?.entry === "manual")
          tillStorage.rememberOtherCardMachine(this.app.issuerNif(), asked.card.otherCardMachineId);
        if (!this.app.billPayingNow(open.id) && api === this.app.api()) {
          if (result.invoice) void this.app.printOwedReceipt(result.paidOn ?? open.billId);
          if (open.found && !result.paidOn && result.invoice) this.app.releasePaidBill(open);
          else if (open.found && !result.paidOn) await this.app.refreshCollection(open.billId);
          if (cards.settleAnsweredCard(marks, result)) this.app.requestUpdate();
          return;
        }
        cards.settleAnsweredCard(marks, result);
        await this.onBillPaid(open, result, submission, cancelled);
      } catch (cause) {
        const error = replaced() ? disconnected : cause;
        const code = (error as { code?: unknown } | null)?.code;
        const notChecked =
          (request.submissionId === previous?.request.submissionId || noAnswer) &&
          READER_REFUSED_BEFORE_LOOKUP.has(code);
        if (canAsk && code === "allergy.unanswered" && !checking) {
          settle();
          question = error;
          return;
        }
        const missing = reader.missingCharge(out.checking, code, submission.pendingRefusal);
        if (missing) reader.clearMissing(marks, key, request.submissionId);
        else if (card && (noAnswer || previous?.unconfirmed === true))
          markUnknown(reader.refusedCause(error));
        settle(missing ? undefined : error);
        const refusal = notChecked ? { code: "not_checked" } : error;
        await this.app.paymentChecks().onBillPayRefused(open.id, refusal, open.asked!, "take");
      } finally {
        limit.done();
        release();
      }
    });
    if (
      question &&
      (await answerPaymentAllergy(
        this.app,
        open,
        submission,
        question,
        () => api === this.app.api() && session === this.app.placement().operatorSession(),
      ))
    )
      await this.#sendPayment(open, submission, false);
  }

  // Counter's visit is the operator session. A found bill can settle before it appears on the list.
  #rereadWaitingFor(open: PayingOrder, settled = false): void {
    if (
      open.surface === "counter" &&
      ((settled && open.found) || this.app.counterWaiting().some((row) => row.id === open.billId))
    )
      void this.app
        .placement()
        .refreshListsAfterWrite(open.visit, [["waiting", "refresh.waiting_after_sale"]]);
  }

  #showCounterPaid(open: BillPaying, split: boolean): boolean {
    return (
      open.surface === "counter" &&
      open.found === undefined &&
      this.app.placement().store.id === open.billId &&
      this.app.placement().stage() === "collect" &&
      (split ||
        open.asked?.choice.kind === "items" ||
        this.app.counterPaid.follows(open.billId, open.visit))
    );
  }

  async showPaidTicket(
    open: BillPaying,
    invoice: TillSaleResult,
    payment: BillPaymentView | null,
    context: PaidTicketContext,
  ): Promise<void> {
    const { paidOn } = context;
    if (payment && open.taken?.paymentId === payment.id) open.taken.onReceipt?.(payment, paidOn);
    const atCounter = payment !== null && this.#showCounterPaid(open, paidOn !== undefined);
    const split = atCounter && paidOn !== undefined;
    if (open.surface === "counter" && open.found === undefined && paidOn === undefined)
      void this.app.handOver.afterPayment(open.billId);
    this.app.closeBillPaying();
    if (payment === null) this.app.releaseCounterOrder(open.billId);
    else this.app.releasePaidBill(open);
    this.app.placement().setResult(invoice);
    const id = paidOn ?? open.billId;
    // The stand-in for a card reader is no reader to name.
    const reader = context.reader === this.app.fixedPayReader()?.name ? undefined : context.reader;
    const document = settlementForPaidBill(open, payment, { ...context, reader }, atCounter);
    const balance = context.balance ?? open.balance;
    if (balance?.workingOrderId === id && pending.pendingReplacements(balance).length)
      document.earlierCards = { balance, api: this.app.api(), live: this.app.live() };
    if (split) void this.app.printOwedReceipt(id);
    this.app.placement().showTicket(id, open.printed !== true, document);
    if (atCounter) this.app.counterPaid.open(document, id, invoice.orderNumber, open.visit);
    if (split) await this.app.rereadPayingOrder(open);
    if (open.surface === "counter")
      await this.app.refreshAfterWrite("held", "refresh.held_after_sale");
    this.#rereadWaitingFor(open, true);
  }
}
