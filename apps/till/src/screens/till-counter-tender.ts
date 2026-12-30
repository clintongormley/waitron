import type { CaptureWarning } from "../api/payments-api.js";
import { counterError } from "../state/refusal-errors.js";
import { joinedAgreement, lateSendApprovalAsked, lateSendAsked } from "../state/late-send.js";
import { asksCustomItemPin, isCustomItemRefusal } from "../state/custom-item-refusal.js";
import * as customRates from "../state/custom-item-rates.js";
import { SENT_DISH_SAVE_REFUSALS, stationNameOf } from "../i18n/sent-item-refusal.js";
import { isPermanentSaleRefusal } from "../state/meal-end-refusals.js";
import { isReaderRefusal, saleRefusalOf, settlingErrorOf } from "../state/sale-refusals.js";
import { type TillApi, isNetworkFailure, wholeBillSendUnanswered } from "../api/client.js";
import type { OrderLine } from "../state/working-order.js";
import { heldRefusal } from "../state/held-refusal.js";
import { type ReaderAnswer } from "../state/presented-reader.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import type { CounterHandOver } from "../state/counter-hand-over.js";
import { counterSaleLines } from "../state/counter-round.js";
import { overpaidOf } from "../state/bill-state.js";
import { pendingReplacements } from "../state/pending-card-watch.js";
import { countedReceipt, settlementForTicket } from "../state/paid-settlement.js";
import type { TillReceiptLanguage } from "./till-receipt-language.js";
import * as payInvoice from "../state/pay-invoice-choice.js";
import * as nothingToPay from "../state/counter-nothing-to-pay.js";
import * as parkInvoice from "../state/park-invoice-choice.js";
import type { PayLine } from "../widgets/bill-pay-dialog.js";
import {
  isPaymentsReceived,
  isPaymentInFlight,
  isTakePaymentRefusal,
} from "../state/bill-payment.js";
import { owedChangedRefusal } from "../state/counter-owed.js";
import { type BillPaying, type PayingOrder } from "../state/table-pay-quote.js";
import { askCounterClosedZone } from "../widgets/late-send-prompts.js";
import type { StringKey } from "../i18n/strings.js";
import { AFTER_SALE_READS, type CounterListRefresh } from "./counter-list-refresh.js";
import type { storedInvoiceOf } from "../state/bill-state.js";
import { portionWireLines } from "../state/counter-portion-rows.js";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { LateSend } from "../api/drafts-api.js";
import type { CustomItemApproval, SaleLine } from "../api/order-types.js";
import { isVersionRefusal } from "../state/menu-refresh.js";
import {
  type TillTenderPay,
  type CardOutcome,
  type CollectCardDetail,
  type ConfirmPaymentDetail,
} from "../widgets/tender-pay.js";
import type { CounterPlacementOptions, TillCounterPlacement } from "./till-counter-placement.js";

interface TenderOptions {
  counterPlacement: TillCounterPlacement;
  receiptLanguage: TillReceiptLanguage;
  counterListRefresh: CounterListRefresh;
  copiedBills: CopiedBillQuestion;
  handOver: CounterHandOver;
  cardOutcomes: Map<string, { outcome: CardOutcome; detail: CollectCardDetail }>;
  counterStoredInvoice(): ReturnType<typeof storedInvoiceOf> | undefined;
  simplifiedInvoiceLimit(): string | null;
  permissions(): string[];
  renderRoot(): HTMLElement | DocumentFragment;
  setSubmitting(value: boolean): void;
  setSendingTender(value: "cash" | "card" | null): void;
  setCaptureWarning(value: CaptureWarning | null): void;
  startAttempt(): void;
  endAttempt(): void;
  requestUpdate(): void;
  dropCounterChoice(id: string): void;
  payInvoiceFacts(): Parameters<typeof payInvoice.shownInvoiceFor>[0];
  saleSendEnded(id: string, error?: unknown): boolean;
  dropChangedChoice(id: string, error: unknown): boolean;
  basketPaidInPart(): HeldOrderSummary | undefined;
  sayBillPayments(outstanding: string, reportOverpaid?: boolean): void;
  paymentsPaused(): boolean;
  clearCardOutcome(): void;
  counterPayLines(): PayLine[];
  offerShortCaptureSlip(open: BillPaying | null, slipPaymentId: string | undefined): void;
  openBillPaying(
    way: "contribution",
    lines: PayLine[],
    amount: string,
    order: PayingOrder,
  ): Promise<BillPaying | null>;
  payDirectReader(
    req: Parameters<TillApi["pay"]>[0],
    here: () => boolean,
    dialogId?: number,
    options?: Parameters<TillApi["pay"]>[1],
  ): Promise<ReaderAnswer>;
  readerMakesSlip(id?: string): boolean;
  readerName(id?: string): string | undefined;
  withReaderPayment<T>(reader: boolean, run: () => Promise<T>, orderId: string): Promise<T>;
}

export class TillCounterTender {
  constructor(
    private readonly placement: Pick<
      CounterPlacementOptions,
      | "afterVersionRefusal"
      | "api"
      | "askChangedDish"
      | "askLateSendApproval"
      | "askLateSendAtCounter"
      | "basketPayload"
      | "canAddCounterRound"
      | "changedDish"
      | "commitBasket"
      | "counterExpectedEdit"
      | "counterKitchenNote"
      | "counterService"
      | "fullInvoices"
      | "hasLeftCounterOrder"
      | "holdUnreadCustomLine"
      | "invoiceChoice"
      | "menuOffers"
      | "noteSend"
      | "openCounterLateSend"
      | "operatorSession"
      | "presentLateSend"
      | "rates"
      | "readCustomLineIds"
      | "recoverSettlingEdit"
      | "refreshListsAfterWrite"
      | "reloadChangedOrder"
      | "reloadCounterOrder"
      | "say"
      | "setCounterDiningChoice"
      | "setCounterStoredInvoice"
      | "setResult"
      | "showTicket"
      | "stage"
      | "store"
      | "submitting"
    >,
    private readonly host: TenderOptions,
  ) {}
  private get invoiceChoice() {
    return this.placement.invoiceChoice();
  }
  private set errorKey(value: Parameters<CounterPlacementOptions["say"]>[0]) {
    this.placement.say(value);
  }
  nothingToPay(): nothingToPay.CounterNothingToPay {
    const id = this.placement.store.id;
    const session = this.placement.operatorSession();
    return {
      api: this.placement.api(),
      placed: this.placement.stage() === "collect",
      store: this.placement.store,
      choice: this.invoiceChoice,
      dropChoice: () => this.host.dropCounterChoice(id),
      storedFullInvoice: () => this.storedFullInvoice(id) !== undefined,
      stored: () => this.host.counterStoredInvoice(),
      setStored: (stored) => this.placement.setCounterStoredInvoice(stored),
      hasLeft: () => this.placement.hasLeftCounterOrder(id, session),
      expectedEdit: () => this.placement.counterExpectedEdit(id),
      failed: () => (this.errorKey = "sale.error"),
      reloadChangedOrder: () => this.placement.reloadChangedOrder(id),
    };
  }

  /** Refuses Pay, Send or Hold of a basket over the limit with no full invoice chosen or held by
   * the box. For Send and Hold, `saving`, also none for a save of a saved order the box takes. */
  refuseOverLimit(saving = false): boolean {
    const id = this.placement.store.id;
    const refusal = parkInvoice.overLimitRefusal(
      this.host.simplifiedInvoiceLimit(),
      this.placement.store.expectedTotal,
      this.placement.fullInvoices(),
      this.invoiceChoice?.orderId === id ||
        this.storedFullInvoice(id) !== undefined ||
        (saving && parkInvoice.savesWithoutRaise(this.placement.store)),
    );
    if (refusal !== undefined) this.errorKey = refusal;
    return refusal !== undefined;
  }

  storedFullInvoice(orderId: string) {
    const stored = this.host.counterStoredInvoice();
    if (stored?.orderId !== orderId || stored.invoiceType !== "F1") return undefined;
    return { delivery: stored.invoiceDelivery, recipient: stored.recipient ?? null };
  }

  /**
   * Pays the basket: a prepay basket, or an open order at the order stage of a zone that sends to the
   * kitchen without payment. The ticket's lines come from the server result, so a rejection leaves
   * the basket untouched on the counter.
   */
  async onConfirmPayment(
    event: Event,
    retried = false,
    lateSend?: LateSend,
    sourceForm?: HTMLElementTagNameMap["till-tender-pay"],
    closedZoneId?: string,
  ): Promise<void> {
    // Single-flight (see `submitting`): set before the first await.
    if (this.placement.submitting() || this.#refusePaidInPart()) return;
    if (
      this.refuseUnreadBasket(this.placement.stage() === "collect" && !this.placement.store.dirty)
    )
      return;
    if (this.placement.store.lines.some((line) => line.blocked === "period_ended")) {
      this.errorKey = "menu.last_orders_ended";
      return;
    }
    const toF2 = nothingToPay.dropChoiceOnNothingToPay(this.nothingToPay());
    if (this.refuseOverLimit()) return;
    const form = sourceForm ?? tenderForm(event);
    const retry = (confirmed: LateSend | undefined, zoneId = closedZoneId) =>
      this.onConfirmPayment(event, false, joinedAgreement(lateSend, confirmed), form, zoneId);
    if (customRates.askBasketRates(this.placement.store, this.placement.rates.ask, retry)) return;
    if (
      this.placement.counterService()?.zoneOpen !== false &&
      this.placement.askLateSendAtCounter(lateSend, retry)
    )
      return;
    this.host.setSubmitting(true);
    this.host.setSendingTender((event as CustomEvent<ConfirmPaymentDetail>).detail.method);
    this.placement.noteSend();
    const session = this.placement.operatorSession();
    const tender = (event as CustomEvent<ConfirmPaymentDetail>).detail;
    // The store's stable working-order id is the pay-idempotency key: a re-tap after a lost response
    // replays against the same row rather than filing a second record.
    const id = this.placement.store.id;
    const basketVisit = this.placement.store.loadGeneration;
    const lines = counterSaleLines(this.placement.store);
    const basketLines = [...this.placement.store.lines];
    const payload = this.placement.basketPayload();
    this.errorKey = undefined;
    let reachedFiscal = false;
    let paidMeanwhile = false;
    let refreshed: "adopted" | "confirming" | "failed" | undefined;
    let recheck = false;
    let inactiveChoice = false;
    let paid = false;
    const answers = this.placement.changedDish.taken();
    const edit =
      this.placement.store.persisted && this.placement.store.dirty
        ? { revision: this.placement.store.revision, label: this.placement.store.label, ...answers }
        : undefined;
    try {
      if (
        !this.placement.store.persisted &&
        this.placement.store.label &&
        !(await this.host.counterPlacement.parkForPayment(
          session,
          basketVisit,
          lateSend,
          closedZoneId,
        ))
      )
        return;
      const basket = await this.#counterPaymentLines(lines, basketLines, edit !== undefined, toF2);
      if (basket === undefined || basketVisit !== this.placement.store.loadGeneration) return;
      if (session !== this.placement.operatorSession()) return;
      if (edit !== undefined) edit.revision = this.placement.store.revision;
      reachedFiscal = true;
      const invoice = this.invoiceChoice?.orderId === id ? this.invoiceChoice.invoice : undefined;
      const language = this.host.receiptLanguage.chosen(id);
      const { customItemApproval } = this.customItemApproval();
      const { closedOrder } = this.placement.menuOffers.closedCounter.confirmation;
      const trailing: [
        closedZoneId?: string,
        approval?: CustomItemApproval,
        choice?: typeof closedOrder,
      ] = closedOrder
        ? [closedZoneId, customItemApproval, closedOrder]
        : customItemApproval !== undefined
          ? [closedZoneId, customItemApproval]
          : closedZoneId === undefined
            ? []
            : [closedZoneId];
      const result = await this.placement
        .api()
        .recordSale(
          basket,
          tender,
          id,
          undefined,
          invoice,
          language,
          this.placement.store.kitchenNote ?? undefined,
          this.placement.counterExpectedEdit(id),
          this.placement.store.dining,
          payInvoice.shownInvoiceFor(this.host.payInvoiceFacts(), id),
          lateSend,
          edit,
          ...trailing,
        );
      this.host.saleSendEnded(id);
      if (session !== this.placement.operatorSession()) return;
      this.placement.setResult(result);
      if (this.placement.store.id === id && basketVisit === this.placement.store.loadGeneration) {
        this.placement.commitBasket(payload);
        this.placement.menuOffers.closedCounter.clear();
      }
      this.placement.showTicket(id, true, settlementForTicket("counter", result));
      paid = true;
    } catch (error) {
      const unknown = reachedFiscal && this.host.saleSendEnded(id, error);
      if (
        session !== this.placement.operatorSession() ||
        basketVisit !== this.placement.store.loadGeneration
      )
        return;
      if (this.placement.askChangedDish(error, "pay", () => retry(lateSend))) return;
      if (
        tender.method === "card" &&
        (error as { code?: string }).code === "bill.tip_not_allowed"
      ) {
        form?.restoreManualCard(tender);
      }

      if (
        askCounterClosedZone(
          error,
          this.placement.presentLateSend,
          basketLines,
          retry,
          () =>
            !this.placement.hasLeftCounterOrder(id, session) &&
            basketVisit === this.placement.store.loadGeneration,
        )
      )
        return;
      const asked = lateSendAsked(error, basketLines);
      const approval = asked === undefined ? lateSendApprovalAsked(error, lateSend) : undefined;
      if (asked !== undefined) this.placement.openCounterLateSend(asked, retry);
      else if (approval !== undefined)
        await this.placement.askLateSendApproval(approval.lateSend, approval.pinError, retry);
      else if (isCustomItemRefusal(error)) void this.customItemPinAgain(() => retry(lateSend));
      else if (
        !retried &&
        ["station.no_replacement", "route.station_inactive"].includes(
          (error as { code?: string }).code ?? "",
        )
      ) {
        recheck = true;
        inactiveChoice = (error as { code?: string }).code === "route.station_inactive";
      } else if (
        edit !== undefined &&
        (await this.#reloadRefusedCounterPaymentEdit(id, error, basketVisit))
      ) {
        return;
      } else if (isVersionRefusal(error))
        refreshed = await this.placement.menuOffers.refreshBasket();
      else if (unknown) this.errorKey = "sale.unconfirmed";
      else if (this.host.dropChangedChoice(id, error)) {
        this.errorKey = saleRefusalOf(error, { manualCard: tender.method === "card" }) ?? {
          code: "invoice.choice_changed",
        };
        await this.placement.reloadCounterOrder(id, session);
      } else
        this.errorKey =
          saleRefusalOf(error, { manualCard: tender.method === "card" }) ??
          (isPermanentSaleRefusal(error)
            ? "sale.refused"
            : reachedFiscal && isNetworkFailure(error)
              ? "sale.unconfirmed"
              : isTakePaymentRefusal(error)
                ? "take_payment.not_permitted"
                : counterError(error, "sale.error"));
      paidMeanwhile = isPaymentsReceived(error);
    } finally {
      this.host.setSubmitting(false);
      this.host.setSendingTender(null);
    }
    if (session !== this.placement.operatorSession()) return;
    if (paid) void this.placement.refreshListsAfterWrite(session, AFTER_SALE_READS);
    if (paidMeanwhile) await this.#readHeldAfterPaidMeanwhile();
    if (refreshed !== undefined)
      await this.placement.afterVersionRefusal(refreshed, retried, () =>
        this.onConfirmPayment(event, true, lateSend, form, closedZoneId),
      );
    if (
      recheck &&
      (await this.host.counterPlacement.askCounterDeadEnds("pay", true, inactiveChoice)) &&
      session === this.placement.operatorSession()
    )
      await this.onConfirmPayment(event, true, lateSend, form, closedZoneId);
  }

  /** Another till took a payment on the basket's order first: the held orders are read again, so
   * its pay card offers to take the rest as a bill payment. A failed read leaves the list. */
  async #readHeldAfterPaidMeanwhile(): Promise<void> {
    await this.host.counterListRefresh.refreshHeldOrders().catch(() => undefined);
  }
  #showResult(
    id: string,
    document: ReturnType<typeof settlementForTicket>,
    balance?: import("../api/payments-api.js").BillBalance,
  ) {
    if (document.paid && balance?.workingOrderId === id) document.paid.balance = balance;
    if (balance && (pendingReplacements(balance).length || overpaidOf(balance)))
      document.earlierCards = { balance, api: this.placement.api(), live: undefined };
    this.placement.showTicket(id, true, document);
  }
  readonly checked: NonNullable<TillTenderPay["directPayment"]>["settled"] = (
    ticket,
    reader,
    counted,
    settledBalance,
  ) => {
    const { id } = this.placement.store;
    this.placement.setResult(ticket);
    if (counted) {
      this.placement.showTicket(id, true, {
        surface: "counter",
        cashChange: null,
        keepsBasket: true,
        ...countedReceipt(counted.payment, {
          balance: counted.balance,
          api: this.placement.api(),
          live: undefined,
          onBalance: counted.update,
        }),
      });
      return;
    }
    void this.host.handOver.afterPayment(id);
    this.#showResult(
      id,
      settlementForTicket("counter", ticket, {
        name: reader?.name,
        printsSlip: reader?.printsOwnSlipAutomatically ?? false,
      }),
      settledBalance,
    );
    void this.placement.refreshListsAfterWrite(this.placement.operatorSession(), AFTER_SALE_READS);
  };

  async onCollectCard(event: Event, lateSend?: LateSend, closedZoneId?: string): Promise<void> {
    if (this.placement.submitting()) return;
    this.host.startAttempt();
    try {
      await this.#collectCard(event, false, lateSend, closedZoneId);
    } finally {
      this.host.endAttempt();
    }
  }

  /**
   * Like {@link TillCounterTender.onConfirmPayment}, sharing its `submitting` guard, but a decline, timeout or
   * `network_unavailable` comes back as data, not a throw: nothing was filed, so it is recorded in
   * the app’s card outcome and the basket stays, with no error banner.
   */
  async #collectCard(
    event: Event,
    retried: boolean,
    lateSend?: LateSend,
    closedZoneId?: string,
  ): Promise<void> {
    if (this.placement.submitting() || this.#refusePaidInPart()) return;
    if (
      this.refuseUnreadBasket(this.placement.stage() === "collect" || this.#retriesUnansweredCard())
    )
      return;
    const toF2 = nothingToPay.dropChoiceOnNothingToPay(this.nothingToPay());
    const newOrder = !this.placement.store.persisted;
    const placed = this.placement.stage() === "collect";
    if (this.refuseOverLimit()) return;
    const choice =
      !toF2 && this.invoiceChoice?.orderId === this.placement.store.id
        ? this.invoiceChoice
        : undefined;
    if (placed && choice !== undefined && choice.saved !== true) {
      this.errorKey = { code: "sale.full_invoice_unavailable" };
      return;
    }
    const retry = (confirmed: LateSend | undefined, zoneId = closedZoneId) =>
      this.onCollectCard(event, joinedAgreement(lateSend, confirmed), zoneId);
    if (customRates.askBasketRates(this.placement.store, this.placement.rates.ask, retry)) return;
    if (
      this.placement.counterService()?.zoneOpen !== false &&
      this.placement.askLateSendAtCounter(lateSend, retry)
    )
      return;
    this.host.setSubmitting(true);
    this.host.setSendingTender("card");
    this.placement.noteSend();
    const session = this.placement.operatorSession();
    const detail = { ...(event as CustomEvent<CollectCardDetail>).detail };
    delete detail.submissionId;
    let checking = false;
    const form = tenderForm(event);
    const readerMakesSlip = this.host.readerMakesSlip(detail.readerId);
    const readerName = this.host.readerName(detail.readerId);
    const id = this.placement.store.id;
    const basketVisit = this.placement.store.loadGeneration;
    const lines = counterSaleLines(this.placement.store);
    const basketLines = [...this.placement.store.lines];
    const payload = this.placement.basketPayload();
    this.errorKey = undefined;
    this.host.clearCardOutcome();
    let reachedFiscal = false;
    let paidMeanwhile = false;
    let refreshed: "adopted" | "confirming" | "failed" | undefined;
    let recheck = false;
    let inactiveChoice = false;
    let paid = false;
    const answers = this.placement.changedDish.taken();
    const edit =
      this.placement.store.persisted && this.placement.store.dirty
        ? { revision: this.placement.store.revision, label: this.placement.store.label, ...answers }
        : undefined;
    try {
      if (
        newOrder &&
        this.placement.store.label &&
        !(await this.host.counterPlacement.parkForPayment(
          session,
          basketVisit,
          lateSend,
          closedZoneId,
        ))
      )
        return;
      const basket = await this.#counterPaymentLines(lines, basketLines, edit !== undefined, toF2);
      if (basket === undefined || basketVisit !== this.placement.store.loadGeneration) return;
      if (session !== this.placement.operatorSession()) return;
      if (edit !== undefined) edit.revision = this.placement.store.revision;
      reachedFiscal = true;
      const language = this.host.receiptLanguage.chosen(id);
      const out = await this.host.withReaderPayment(
        true,
        () =>
          this.host.payDirectReader(
            {
              expectedEdit: this.placement.counterExpectedEdit(id),
              id,
              shownInvoice: payInvoice.shownInvoiceFor(this.host.payInvoiceFacts(), id),
              lines: placed ? [] : basket,
              ...(placed || edit === undefined ? {} : { edit }),
              dining: this.placement.store.dining,
              ...(this.placement.store.kitchenNote === null
                ? {}
                : { kitchenNote: this.placement.store.kitchenNote }),
              ...(placed ? {} : choice?.invoice),
              ...(language === undefined ? {} : { receiptLanguage: language }),
              ...(detail.tip ? { tip: detail.tip } : {}),
              ...(detail.simulationOutcome === undefined
                ? {}
                : { simulationOutcome: detail.simulationOutcome }),
              // Omitted, the server uses the paying device's chosen reader, else its profile's default.
              ...(detail.readerId === undefined ? {} : { readerId: detail.readerId }),
              ...(lateSend === undefined ? {} : { lateSend }),
              ...(closedZoneId === undefined ? {} : { closedZoneId }),
              ...this.placement.menuOffers.closedCounter.confirmation,
              ...this.customItemApproval(),
            },
            () => id === this.placement.store.id,
            undefined,
            detail.owed === undefined
              ? undefined
              : {
                  directCounter: true,
                  owed: detail.owed,
                  onSubmission: (submission, check) => {
                    checking = !!check;
                    detail.submissionId = submission;
                  },
                },
          ),
        id,
      );
      this.host.saleSendEnded(id);
      this.#heldForCardAnswer = undefined;
      if (session !== this.placement.operatorSession()) return;
      if (out.outcome !== "captured" && out.outcome !== "partial") {
        this.host.cardOutcomes.set(id, { outcome: { ...out }, detail });
        this.host.requestUpdate();
      }
      if (out.outcome !== "captured" && basketVisit !== this.placement.store.loadGeneration) return;
      if (out.outcome === "partial") {
        if (
          detail.owed !== undefined &&
          (out.balance.outstanding === "0.00" || (checking && !out.captureWarning))
        ) {
          form?.pending.showCollection(
            null,
            out.balance,
            readerMakesSlip ? undefined : out.slipPaymentId,
          );
          void this.placement.refreshListsAfterWrite(session, AFTER_SALE_READS);
          return;
        }
        await this.placement.reloadCounterOrder(id, session);
        if (this.placement.hasLeftCounterOrder(id, session)) return;
        const open = await this.host.openBillPaying(
          "contribution",
          this.host.counterPayLines(),
          out.balance.outstanding,
          { surface: "counter", billId: id, visit: session, startAtAmount: true },
        );
        if (!readerMakesSlip) this.host.offerShortCaptureSlip(open, out.slipPaymentId);
        return;
      }
      this.host.setCaptureWarning(out.captureWarning ?? null);
      if (out.outcome === "captured") {
        this.placement.setResult(out.ticket);
        void this.host.handOver.afterPayment(id);
        if (this.placement.store.id === id && basketVisit === this.placement.store.loadGeneration) {
          this.placement.commitBasket(payload);
          this.placement.menuOffers.closedCounter.clear();
        }
        const document = settlementForTicket("counter", out.ticket, {
          name: readerName,
          printsSlip: readerMakesSlip,
        });
        this.#showResult(id, document, out.settledBalance);
        paid = true;
      } else {
        if (
          edit !== undefined &&
          !placed &&
          out.outcome !== "timeout" &&
          basketVisit === this.placement.store.loadGeneration
        )
          await this.placement.reloadCounterOrder(id, session);
        if (
          newOrder &&
          (await this.placement.counterKitchenNote.adoptCreated(id, basketVisit, session, "reader"))
        ) {
          this.placement.commitBasket(payload);
          // As the server answers (`readOrderDinings`, `apps/server/src/order-dining.ts`): only a
          // till-choice department switches, and a timeout leaves the payment attempt standing,
          // which locks the way.
          this.placement.setCounterDiningChoice({
            orderId: id,
            choice:
              this.placement.store.diningStart?.policy !== "till_choice"
                ? "none"
                : out.outcome === "timeout"
                  ? "locked"
                  : "open",
          });
        }
        // A timeout's resend is matched on the basket it sent, so its lines keep no ids until then.
        if (out.outcome === "timeout") this.#holdForCardAnswer(id, session, basketVisit, payload);
        else if (this.placement.store.persisted)
          await this.placement.readCustomLineIds(id, session);
      }
    } catch (error) {
      if (detail.owed !== undefined && reachedFiscal && wholeBillSendUnanswered(error)) {
        if (!detail.submissionId) {
          if (!this.placement.hasLeftCounterOrder(id, session))
            this.errorKey = "tender.owed_read_failed";
          return;
        }
        if (session === this.placement.operatorSession()) {
          this.host.cardOutcomes.set(id, {
            outcome: { outcome: "timeout", pending: true },
            detail,
          });
          this.host.requestUpdate();
        }
        return;
      }
      const unknown = reachedFiscal && this.host.saleSendEnded(id, error);
      if (
        session !== this.placement.operatorSession() ||
        basketVisit !== this.placement.store.loadGeneration
      )
        return;
      if (
        detail.owed !== undefined &&
        (error as { code?: string })?.code === "bill.allocation_changed"
      ) {
        this.errorKey = "tender.owed_changed";
        void form?.readOwed?.(id).catch(() => undefined);
        return;
      }
      if (this.placement.askChangedDish(error, "pay", () => retry(lateSend))) return;
      const heldByCard = this.placement.store.editsHeldFor === "card_unanswered";
      if (
        askCounterClosedZone(
          error,
          this.placement.presentLateSend,
          basketLines,
          retry,
          () =>
            !this.placement.hasLeftCounterOrder(id, session) &&
            basketVisit === this.placement.store.loadGeneration,
        )
      )
        return;
      const asked = lateSendAsked(error, basketLines);
      const approval = asked === undefined ? lateSendApprovalAsked(error, lateSend) : undefined;
      if (asked !== undefined) this.placement.openCounterLateSend(asked, retry);
      else if (approval !== undefined)
        await this.placement.askLateSendApproval(approval.lateSend, approval.pinError, retry);
      else if (isCustomItemRefusal(error)) void this.customItemPinAgain(() => retry(lateSend));
      else if (
        !retried &&
        ["station.no_replacement", "route.station_inactive"].includes(
          (error as { code?: string }).code ?? "",
        )
      ) {
        recheck = true;
        inactiveChoice = (error as { code?: string }).code === "route.station_inactive";
      } else if (
        edit !== undefined &&
        (await this.#reloadRefusedCounterPaymentEdit(id, error, basketVisit))
      ) {
        return;
      } else if (isVersionRefusal(error) && !heldByCard)
        refreshed = await this.placement.menuOffers.refreshBasket();
      else if (unknown) this.errorKey = "sale.unconfirmed";
      else if (this.host.dropChangedChoice(id, error)) {
        this.errorKey = { code: "invoice.choice_changed" };
        await this.placement.reloadCounterOrder(id, session);
      } else
        this.errorKey =
          saleRefusalOf(error, { manualCard: false }) ??
          (isPermanentSaleRefusal(error)
            ? "sale.refused"
            : reachedFiscal && isNetworkFailure(error)
              ? "sale.unconfirmed"
              : isReaderRefusal(error)
                ? "card_reader.not_set_up"
                : isTakePaymentRefusal(error)
                  ? "take_payment.not_permitted"
                  : isPaymentInFlight(error)
                    ? "sale.payment_in_flight"
                    : counterError(error, "sale.error"));
      if (reachedFiscal && isNetworkFailure(error) && newOrder)
        await this.placement.counterKitchenNote.adoptCreated(
          id,
          basketVisit,
          session,
          "reader-unconfirmed",
        );
      if (unknown) this.#holdForCardAnswer(id, session, basketVisit, payload);
      // The first attempt is still pending at the box, so the hold waits for its answer.
      else if (!(heldByCard && isPaymentInFlight(error))) {
        this.#heldForCardAnswer = undefined;
        if (heldByCard && reachedFiscal)
          await this.#afterRefusedCardResend(id, session, edit?.revision);
      }
      paidMeanwhile = isPaymentsReceived(error);
    } finally {
      this.host.setSubmitting(false);
      this.host.setSendingTender(null);
    }
    if (session !== this.placement.operatorSession()) return;
    if (paid) void this.placement.refreshListsAfterWrite(session, AFTER_SALE_READS);
    if (paidMeanwhile) await this.#readHeldAfterPaidMeanwhile();
    if (refreshed !== undefined)
      await this.placement.afterVersionRefusal(refreshed, retried, () =>
        this.#collectCard(event, true, lateSend, closedZoneId),
      );
    if (
      recheck &&
      (await this.host.counterPlacement.askCounterDeadEnds("pay", true, inactiveChoice)) &&
      session === this.placement.operatorSession()
    )
      await this.#collectCard(event, true, lateSend, closedZoneId);
  }
  /** A held basket sends nothing until it is loaded again or cleared, or a refused retry finds its
   * order's revision unchanged, except a placed order's payment and the identical retry of an
   * unanswered card payment. */
  refuseUnreadBasket(collecting: boolean): boolean {
    if (!this.placement.store.editsHeld || collecting) return false;
    this.errorKey =
      this.placement.canAddCounterRound() && this.placement.store.editsHeldFor === "unread"
        ? "counter.round_reread_failed"
        : heldRefusal(this.placement.store);
    return true;
  }

  #refusePaidInPart(): boolean {
    const held = this.host.basketPaidInPart();
    if (held !== undefined) this.host.sayBillPayments(held.outstanding, true);
    return held !== undefined;
  }

  /** For a park, save or payment of the basket; see `WorkingOrderStore.customItemApproval`. */
  customItemApproval(): { customItemApproval?: CustomItemApproval } {
    const override = this.placement.store.customItemApproval;
    return override === undefined ? {} : { customItemApproval: { override } };
  }
  onCheckBeforeTender(event: Event): void {
    this.host.counterPlacement.checkBeforeTender(
      event,
      () => this.host.paymentsPaused(),
      () =>
        asksCustomItemPin(this.placement.store, this.host.permissions())
          ? this.#askCustomItemApproval("custom_item.approval_at_pay")
          : Promise.resolve(true),
    );
  }

  /** Asks through the Counter's PIN dialog; false when the Counter is not on screen. */
  #askCustomItemApproval(prompt: StringKey): Promise<boolean> {
    const counter = this.host.renderRoot().querySelector("till-counter-screen");
    if (counter !== null) return counter.askCustomItemApproval(prompt);
    this.errorKey = "custom_item.approval_off_screen";
    return Promise.resolve(false);
  }

  /** A refused resend of a card-held basket. An edit it carried from `edited` was saved only if the
   * order's revision moved; otherwise the box never held its lines, which stay as new. */
  async #afterRefusedCardResend(
    id: string,
    session: number,
    edited: number | undefined,
  ): Promise<void> {
    if (edited !== undefined) {
      const visit = this.placement.store.loadGeneration;
      let revision: number;
      try {
        revision = (await this.placement.api().retrieveWorkingOrder(id)).revision;
      } catch {
        return this.placement.holdUnreadCustomLine(id, session, visit);
      }
      if (
        this.placement.hasLeftCounterOrder(id, session) ||
        visit !== this.placement.store.loadGeneration
      )
        return;
      if (revision === edited) return this.placement.store.endEditsHold();
    }
    await this.placement.readCustomLineIds(id, session);
  }

  /** A basket held while a reader payment of it has no answer, whose retry alone goes on as sent. */
  #heldForCardAnswer?: { id: string; visit: number; payload: string };

  /** While a reader payment of the basket has no answer its lines keep no ids, so a custom line
   * holds the basket until it is loaded again or cleared, or a refused retry finds its order's
   * revision unchanged (`#afterRefusedCardResend`); that payment's retry still goes. */
  #holdForCardAnswer(id: string, session: number, visit: number, payload: string): void {
    if (
      this.placement.hasLeftCounterOrder(id, session) ||
      visit !== this.placement.store.loadGeneration
    )
      return;
    if (!this.placement.store.persisted || !this.placement.store.holdsNewCustomLine) return;
    this.placement.store.holdEditsUntilLoad("card_unanswered");
    this.#heldForCardAnswer = { id, visit, payload };
  }

  #retriesUnansweredCard(): boolean {
    const held = this.#heldForCardAnswer;
    return (
      held?.id === this.placement.store.id &&
      held.visit === this.placement.store.loadGeneration &&
      held.payload === this.placement.basketPayload()
    );
  }
  /** The approval held for the refused send is dropped; a right PIN sends it again. */
  async customItemPinAgain(retry: () => Promise<void>): Promise<void> {
    const session = this.placement.operatorSession();
    this.placement.store.customItemApproval = undefined;
    if (!(await this.#askCustomItemApproval("custom_item.approval_refused"))) return;
    if (session === this.placement.operatorSession()) await retry();
  }
  async #counterPaymentLines(
    lines: SaleLine[],
    rows: readonly OrderLine[],
    edited: boolean,
    toF2: boolean,
  ): Promise<SaleLine[] | undefined> {
    if (!(await this.placement.counterKitchenNote.flush())) return undefined;
    if (toF2 && !(await nothingToPay.saveReceiptForNothing(this.nothingToPay()))) return undefined;
    return edited ? lines.flatMap((wire, index) => portionWireLines(rows[index]!, wire)) : lines;
  }

  async #reloadRefusedCounterPaymentEdit(
    id: string,
    error: unknown,
    visit: number,
  ): Promise<boolean> {
    const code = (error as { code?: string }).code;
    if (code === "working_order.not_open") {
      const session = this.placement.operatorSession();
      const current = () =>
        session === this.placement.operatorSession() &&
        visit === this.placement.store.loadGeneration;
      return (
        (await this.placement.recoverSettlingEdit(id, error, "counter", current)) || !current()
      );
    }
    const sentDish = code === undefined ? undefined : SENT_DISH_SAVE_REFUSALS.get(code);
    if (code !== "working_order.out_of_date" && sentDish === undefined) return false;
    await this.placement.reloadChangedOrder(id, sentDish, stationNameOf(error));
    return true;
  }

  /**
   * Shares `submitting` with {@link TillCounterTender.onConfirmPayment}. Collect files the order's placed
   * composition, never the local basket, so an edit made after placing does not reach the receipt.
   */
  async onCollectOrder(event: Event): Promise<void> {
    if (this.placement.submitting()) return;
    const form = tenderForm(event);
    const id = this.placement.store.id;
    const ours = () => this.placement.store.id === id;
    const going = this.host.copiedBills.goOn(id, "counter", ours);
    if (going !== true && (!(await going) || this.placement.submitting())) return;
    this.host.setSubmitting(true);
    this.placement.noteSend();
    const session = this.placement.operatorSession();
    const tender = (event as CustomEvent<ConfirmPaymentDetail>).detail;
    this.host.setSendingTender(tender.method);
    this.errorKey = undefined;
    let collected = false;
    try {
      const language = this.host.receiptLanguage.chosen(id);
      const shown = payInvoice.shownInvoiceFor(this.host.payInvoiceFacts(), id);
      const visit = this.placement.store.loadGeneration;
      const result = await this.placement
        .api()
        .collectOrder(
          id,
          tender,
          language,
          null,
          shown,
          ...(tender.owed === undefined ? ([] as const) : ([{ directCounter: true }] as const)),
        );
      this.host.saleSendEnded(id);
      if (session !== this.placement.operatorSession()) return;
      if ("balance" in result) {
        if (ours() && visit === this.placement.store.loadGeneration)
          form?.pending.showCollection(result.payment.change, result.balance);
        void this.placement.refreshListsAfterWrite(session, AFTER_SALE_READS);
        return;
      }
      this.placement.setResult(result);
      void this.host.handOver.afterPayment(id);
      const document = settlementForTicket("counter", result);
      this.#showResult(id, document, result.settledBalance);
      collected = true;
    } catch (error) {
      // No preliminary save, so any network failure may have filed. Collect carries a tender, so a
      // permanent refusal takes `sale.refused`.
      const unknown = this.host.saleSendEnded(id, error);
      if (session !== this.placement.operatorSession()) return;
      if (!unknown && this.host.copiedBills.refused(error, id, "counter")) return;
      if (
        tender.method === "card" &&
        (error as { code?: string }).code === "bill.tip_not_allowed"
      ) {
        form?.restoreManualCard(tender);
      }

      this.errorKey = unknown
        ? "sale.unconfirmed"
        : (owedChangedRefusal(error, tender) ??
          saleRefusalOf(error, { manualCard: tender.method === "card" }) ??
          settlingErrorOf(error));
      if (this.host.dropChangedChoice(id, error))
        await this.placement.reloadCounterOrder(id, session);
    } finally {
      this.host.setSubmitting(false);
      this.host.setSendingTender(null);
    }
    if (!collected || session !== this.placement.operatorSession()) return;
    void this.placement.refreshListsAfterWrite(session, [
      ["waiting", "refresh.waiting_after_sale"],
    ]);
  }
}

function tenderForm(event: Event) {
  return event
    .composedPath()
    .find((node) => node instanceof HTMLElement && node.localName === "till-tender-pay") as
    HTMLElementTagNameMap["till-tender-pay"] | undefined;
}
