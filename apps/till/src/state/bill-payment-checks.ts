import { readerNotShown } from "./pay-equipment.js";
import type { PendingDiscountView } from "@waitron/shared";
import type { CounterPlacementOptions } from "../screens/till-counter-placement.js";
import type { BillPayDetail } from "../screens/till-table-order-screen.js";
import type { StringKey } from "../i18n/strings.js";
import type { PayLine, PayWay } from "../widgets/bill-pay-dialog.js";
import { opensOverPay } from "../till-history-steps.js";
import { NO_DISCOUNTS } from "../widgets/bill-discount-row.js";
import type { CopiedBillQuestion } from "./copied-bill-question.js";
import type { CounterSetMenuBill } from "./till-menu-offers.js";
import type { storedInvoiceOf } from "./bill-state.js";
import type { BillPaymentResults } from "./bill-payment-results.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { TillDeviceEquipment } from "../screens/till-device-equipment.js";
import { overLimitText, t } from "../i18n/t.js";
import { overLimitOf } from "./refusal-errors.js";
import type { WorkingOrderStore } from "./working-order.js";
import type { DraftSync } from "./draft-sync.js";
import type { FoundBillPayHost } from "./found-bill-pay.js";
import { TYPED_FIELDS } from "../till-app-helpers.js";
import type { CancelCreditHost } from "../screens/cancel-credit.js";
import type { PrintBillHost } from "../screens/print-bill.js";
import type { CloseWithoutPayingHost } from "../screens/close-without-paying.js";
import type { TillPresentedPayDialog } from "../widgets/presented-pay-dialog.js";
import { isReaderRefusal } from "./sale-refusals.js";
import { changedRefusal } from "./presented-tender.js";
import type { TillBillPayDialog, PayRequest } from "../widgets/bill-pay-dialog.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { payWindowRows, refusalOf, type PayChoice } from "./bill-payment.js";
import { otherBillRefused } from "./table-action-checks.js";
import {
  billPaymentsBannerOutstanding,
  counterItemsEditFor,
  itemsRefusal,
  previewEdit,
  previewPayment,
} from "./pay-for-items.js";
import {
  afterChangedBill,
  readCashQuote,
  readTablePayQuote,
  unreadQuote,
  replaceAllocation,
  sameAllocation,
  splitMoved,
  tablePayContext,
  quietPayOf,
  type BillPaying,
  type PayingOrder,
  type TablePayQuote,
  type TablePayQuoteRequest,
} from "./table-pay-quote.js";
import type { TableBillActionsHost } from "../screens/table-bill-actions.js";
import type { BillRevisions } from "../api/floor-api.js";
import type { AllocationPreview, BillBalance } from "../api/payments-api.js";
import type { BillPaymentInFlight, PendingBillPayment } from "./till-app-types.js";
import type { CardOutcomeMark } from "./presented-reader.js";
import { readWindowCards } from "./settled-cards.js";

type Actions = Pick<
  PrintBillHost & TableBillActionsHost & CancelCreditHost & CloseWithoutPayingHost,
  | "tabLines"
  | "hasLeftOrder"
  | "rereadAmounts"
  | "errorKey"
  | "wholePaymentUnanswered"
  | "api"
  | "activeTabId"
  | "partyBills"
  | "shadowRoot"
  | "operatorSession"
  | "orderVisit"
  | "billPayingNow"
  | "billChoiceCurrent"
  | "askStoredDeadEnds"
  | "billDiscounts"
  | "copiedBills"
>;
type Shared = Pick<
  FoundBillPayHost,
  "billPaying" | "showBillPaying" | "flushDraft" | "rereadSetup"
>;

interface Host {
  readonly paymentsOut: Pick<Map<string, BillPaymentInFlight>, "get" | "has">;
  readonly placement: Pick<
    CounterPlacementOptions,
    "counterLines" | "reloadCounterOrder" | "navigation"
  >;
  readonly copiedBills: Pick<CopiedBillQuestion, "goOn">;
  counterSetMenuBill(): CounterSetMenuBill | undefined;
  counterStoredInvoice(): ReturnType<typeof storedInvoiceOf> | undefined;
  discountsOn(id: string | undefined): readonly PendingDiscountView[];
  billBalance(): BillBalance | null;
  liveRefund(): boolean | undefined;
  paymentsPaused(): boolean;
  flushNote(): Promise<boolean>;
  splitOpen(): boolean;
  scheduleRefresh(): void;
  refreshCollection(billId: string, invoicePayId?: number): Promise<void>;
  sayBillPayments(amount: string): void;
  readonly handheldMode: boolean;
  readonly draftSync: Pick<DraftSync, "expectedEditFor"> | undefined;
  readonly store: Pick<WorkingOrderStore, "loadGeneration" | "revision">;
  readonly unansweredPayments: Pick<Map<string, PendingBillPayment>, "get" | "delete">;
  readonly unknownCardOutcome: Map<string, CardOutcomeMark>;
  readonly equipmentFlow: Pick<
    TillDeviceEquipment,
    "setPayEquipmentError" | "readForSheet" | "readEquipmentBounded"
  >;
  readonly payResults: Pick<BillPaymentResults, "rereadBillPaying">;
  counterExpectedEdit(id: string): BillEditExpected | null;
  billRevisions(): BillRevisions;
  unsentOnScreen(id: string): boolean;
  saidInDialog(): PayRefusal | null;
  hasLeftCounterOrder(id: string, session: number): boolean;
  closeBillPaying(): void;
  dropChangedChoice(id: string, error: unknown): boolean;
  paymentBillLabel(id: string): string | undefined;
}

/** The refusals of a payment that name a bill closed first or one a card waits on, never the new
 * bill Pay for items makes. */
const STANDING_BILL_REFUSALS: ReadonlySet<string> = new Set([
  "bill.dish_holds_goodwill",
  "bill.overpaid",
  "bill.refund_in_progress",
  "order.payment_in_flight",
  "sale.correction_exceeds_total",
]);

export class BillPaymentChecks {
  constructor(
    private readonly actions: Actions,
    private readonly shared: Shared,
    private readonly host: Host,
  ) {}
  get billPaying(): BillPaying | null {
    return this.shared.billPaying();
  }
  private set billPaying(open: BillPaying) {
    this.shared.showBillPaying(open);
  }
  refreshFoundInvoice(id: number, found?: NonNullable<PayingOrder["found"]>, failed = !found) {
    const open = this.actions.billPayingNow(id);
    if (
      open?.found &&
      (open.found.reopenedName !== undefined ||
        open.found.payInvoice ||
        open.refusal?.code === "invoice.choice_changed" ||
        open.refusal?.code === "held.reread_failed")
    )
      this.billPaying = {
        ...open,
        found: { ...open.found, ...found },
        refusal:
          open.refusal && open.refusal.code !== "held.reread_failed"
            ? open.refusal
            : failed
              ? { code: "held.reread_failed", text: t("held.reread_failed") }
              : null,
      };
  }
  /** True, after the dialog says why, when the bill on screen has an unsent dish: no new payment
   * starts from the dialog then, as none does from the screen's quiet Pay, however long the
   * dialog has been open. Answering a payment already sent is not new. */
  refusedUnsent(open: BillPaying): boolean {
    if (open.surface !== "table" || !this.host.unsentOnScreen(open.billId)) return false;
    const refusal = refusalOf({ code: "bill.unsent_dishes", billId: open.billId }, false);
    this.unsentSaid = refusal;
    this.billPaying = { ...open, refusal, busy: false };
    return true;
  }

  unsentSaid?: PayRefusal;

  #billPayEdit(open: BillPaying) {
    return open.found !== undefined
      ? open.found.expectedEdit
      : open.surface === "counter"
        ? this.host.counterExpectedEdit(open.billId)
        : this.host.draftSync?.expectedEditFor(open.billId);
  }

  billPayQuoteContext(open: BillPaying): string {
    const edit = this.#billPayEdit(open);
    if (open.surface === "table")
      return tablePayContext(
        open,
        edit,
        this.host.billRevisions(),
        this.host.unsentOnScreen(open.billId),
        {
          invoiceType: this.actions.partyBills.find((bill) => bill.workingOrderId === open.billId)
            ?.invoiceType,
        },
      );
    if (!quietPayOf(open) || open.visit !== this.actions.operatorSession) return "";
    if (open.found !== undefined) return tablePayContext(open, edit, {}, false);
    if (this.host.hasLeftCounterOrder(open.billId, open.visit)) return "";
    return tablePayContext(open, edit, {}, false, {
      counterVisit: [open.visit, this.host.store.loadGeneration, this.host.store.revision],
    });
  }

  quoteRead?: TablePayQuoteRequest;
  async onBillPayQuote(request: TablePayQuoteRequest): Promise<void> {
    const open = this.billPaying;
    if (
      open === null ||
      open.busy ||
      request.context === "" ||
      request.context !== this.billPayQuoteContext(open) ||
      (open.refusal?.code === "draft_unsaved"
        ? open.surface === "table" && this.host.unsentOnScreen(open.billId)
        : this.refusedUnsent(open))
    )
      return;
    const api = this.actions.api;
    const session = this.actions.operatorSession;
    const visit = this.actions.orderVisit;
    this.quoteRead = request;
    const cash = request.asked.pay.method === "cash";
    if (cash && open.surface === "table" && !(await this.shared.flushDraft())) {
      const now = this.actions.billPayingNow(open.id);
      if (now !== null && this.quoteRead === request)
        this.billPaying = {
          ...now,
          quote: unreadQuote(request),
          refusal: this.host.saidInDialog(),
        };
      return;
    }
    const current = (now: BillPaying | null): now is BillPaying =>
      now !== null &&
      !now.busy &&
      this.actions.api === api &&
      this.actions.operatorSession === session &&
      this.actions.orderVisit === visit &&
      this.quoteRead === request &&
      this.billPayQuoteContext(now) === request.context;
    const args = [
      api,
      open.billId,
      request,
      this.#billPayEdit(open),
      this.host.billRevisions(),
      open.surface,
      () => current(this.actions.billPayingNow(open.id)),
    ] as const;
    const { quote, error } = cash
      ? await readCashQuote(...args)
      : { quote: await readTablePayQuote(...args), error: undefined };
    let now = this.actions.billPayingNow(open.id);
    if (!current(now)) return;
    if (splitMoved(now.balance, request.asked, quote.preview ?? quote.cash)) {
      await this.host.payResults.rereadBillPaying(now.id, now.billId);
      now = this.actions.billPayingNow(open.id);
      if (!current(now)) return;
    }
    if (error === undefined) {
      this.#nameOtherBill(quote.refusal, now.billId, request.asked.choice);
      if (!(await this.#checkDiscounts(now, quote.refusal))) this.billPaying = { ...now, quote };
      return;
    }
    this.billPaying = { ...now, quote };
    await this.onBillPayRefused(now.id, error, request.asked, "preview");
  }

  /** Labels `refusal` with the bill it names, when that is not `paying` ({@link otherBillRefused}):
   * its words say "this bill". Pay for items may also name the items' own new bill, which the
   * refusal undid, so there an unlisted bill counts only for {@link STANDING_BILL_REFUSALS}. */
  #nameOtherBill(refusal: PayRefusal | null, paying: string, choice: PayChoice): void {
    if (refusal === null || refusal.code === "network") return;
    const { partyBills } = this.actions;
    const listedOnly = choice.kind === "items" && !STANDING_BILL_REFUSALS.has(refusal.code);
    const label = otherBillRefused(refusal, paying, partyBills, {
      codes: new Set([refusal.code]),
      ...(listedOnly && { among: partyBills.map((bill) => bill.workingOrderId) }),
    });
    if (label !== undefined) refusal.billLabel = label;
  }

  /** A refusal because discounts on the bill no longer apply closes Pay for their question. */
  #checkDiscounts(open: BillPaying, refusal: unknown): Promise<true> | false {
    return this.actions.billDiscounts.ask(refusal, {
      counter: open.surface === "counter",
      close: () => this.host.closeBillPaying(),
      reread: () => this.rereadPayingOrder(open),
    });
  }

  async onBillPayPreview(asked: PayRequest, quote?: TablePayQuote): Promise<void> {
    const open = this.billPaying;
    if (open === null || open.busy) return;
    const pending = this.host.unansweredPayments.get(open.billId);
    if (pending?.unconfirmed === true) {
      this.billPaying = {
        ...open,
        ...pending.shown,
        refusal: pending.pendingRefusal ?? { code: "network" },
      };
      return;
    }
    if (this.refusedUnsent(open)) return;
    this.billPaying = { ...open, refusal: null, taken: null, refunded: null, busy: true };
    try {
      // A dialog reopened on a held payment was opened without saving the New order.
      if ((open.surface === "table" || open.found) && !(await this.shared.flushDraft())) {
        const now = this.actions.billPayingNow(open.id);
        if (now !== null)
          this.billPaying = { ...now, busy: false, refusal: this.host.saidInDialog() };
        return;
      }
      const { expectedEdit, readCounterEdit } = previewEdit(
        this.#billPayEdit(open),
        open,
        asked.choice,
      );
      const counterContext =
        open.surface === "counter" && quietPayOf(open) ? this.billPayQuoteContext(open) : undefined;
      const api = this.actions.api;
      const session = this.actions.operatorSession;
      const visit = this.actions.orderVisit;
      const sync = this.host.draftSync;
      const current = () =>
        this.actions.api === api &&
        this.actions.operatorSession === session &&
        this.actions.billPayingNow(open.id) !== null &&
        (open.surface === "counter"
          ? counterContext === undefined ||
            (counterContext !== "" && counterContext === this.billPayQuoteContext(open))
          : this.actions.orderVisit === visit &&
            this.host.draftSync === sync &&
            this.actions.billChoiceCurrent(expectedEdit!));
      if (!(await this.actions.askStoredDeadEnds(open.billId, { api, expectedEdit, current }))) {
        const now = this.actions.billPayingNow(open.id);
        if (now !== null) this.billPaying = { ...now, busy: false };
        return;
      }
      const paidEdit = readCounterEdit ? await counterItemsEditFor(api, open.billId) : expectedEdit;
      if ((readCounterEdit || counterContext !== undefined) && !current()) {
        const now = this.actions.billPayingNow(open.id);
        if (now !== null) this.billPaying = { ...now, busy: false };
        return;
      }
      const preview = await previewPayment(api, open.billId, asked, paidEdit);
      // Read after the price, so a phone that paid before or after it is seen.
      const split = quote && asked.choice.kind === "share" ? open.balance?.split : undefined;
      const read = split && (await this.host.payResults.rereadBillPaying(open.id, open.billId));
      const now = this.actions.billPayingNow(open.id);
      if (now === null) return;
      const moved = split && JSON.stringify(split) !== JSON.stringify(read && now.balance?.split);
      const refusal = moved ? changedRefusal(asked.card?.entry === "manual") : null;
      const busy = quote !== undefined;
      if (
        moved ||
        ((quote !== undefined || counterContext !== undefined) && !current()) ||
        (quote !== undefined && quote.request.context !== this.billPayQuoteContext(now))
      )
        this.billPaying = { ...now, refusal: now.refusal ?? refusal, busy: false };
      else if (quote !== undefined && !sameAllocation(quote, preview))
        this.billPaying = {
          ...now,
          quote: replaceAllocation(quote, preview),
          refusal: changedRefusal(asked.card?.entry === "manual"),
          busy: false,
        };
      else this.billPaying = { ...now, asked, preview, expectedEdit: paidEdit, busy };
    } catch (error) {
      await this.onBillPayRefused(open.id, error, asked, "preview");
    }
  }

  async onBillPayRefused(
    id: number,
    error: unknown,
    asked: PayRequest,
    stage: "preview" | "take",
  ): Promise<void> {
    const now = this.actions.billPayingNow(id);
    if (now === null) return;
    const changedInvoice = this.host.dropChangedChoice(now.billId, error);
    const retained = stage === "take" ? this.host.unansweredPayments.get(now.billId) : undefined;
    const unconfirmed = retained?.unconfirmed === true;
    if (!unconfirmed && (await this.#checkDiscounts(now, error))) return;
    const surface = now.found === undefined ? now.surface : "found";
    if (!unconfirmed && this.actions.copiedBills.refused(error, now.billId, surface))
      return this.host.closeBillPaying();
    const refusal =
      (unconfirmed ? retained.pendingRefusal : undefined) ?? refusalOf(error, stage === "take");
    if (
      unconfirmed &&
      refusal.code !== "storage.disk_full" &&
      refusal.code !== "sale.charged_not_recorded"
    )
      refusal.code = "network";
    if (now.found && refusal.code === "sale.total_exceeds_simplified_limit") {
      const limit = overLimitOf(error);
      refusal.text = limit ? overLimitText(limit.overLimit) : t("sale.error");
    }
    if (now.found && refusal.code === "bill.payments_received")
      refusal.text = t("bill.pay_with_bill_payments");
    if (asked.pay.method === "card" && asked.card?.entry === "manual") refusal.manualCard = true;
    this.#nameOtherBill(refusal, now.billId, asked.choice);
    if (refusal.unsent !== undefined && refusal.unsent.billId !== now.billId)
      refusal.billLabel = this.host.paymentBillLabel(refusal.unsent.billId);
    const { preview } = error as { preview?: unknown };
    // A send that may have been recorded arrives here as `not_checked`, so this is a first send.
    // The refusal shows in the device sheet, which a till's Pay draws only on its quiet view.
    const readerLost =
      stage === "take" &&
      (this.host.handheldMode || quietPayOf(now)) &&
      refusal.code === "reader.not_held";
    if (unconfirmed || refusal.code === "network") {
      this.billPaying = { ...now, refusal, busy: false };
    } else if (refusal.code === "bill.allocation_changed" && preview !== undefined) {
      this.billPaying = afterChangedBill(
        now,
        asked,
        preview as AllocationPreview,
        refusal.manualCard === true,
      );
    } else {
      this.billPaying = {
        ...now,
        asked: null,
        preview: null,
        refusal: readerLost ? null : itemsRefusal(refusal, asked.choice),
        busy: false,
      };
    }
    if (refusal.field === "otherCardMachineId" && !unconfirmed) this.shared.rereadSetup();
    const equipmentRead = readerLost
      ? this.onReaderNotHeld("till-bill-pay-dialog", now.billId)
      : undefined;
    if (
      stage === "preview" &&
      refusal.code === "management.request_invalid" &&
      TYPED_FIELDS.has(refusal.field ?? "")
    )
      return;
    const balance = await this.host.payResults.rereadBillPaying(id, now.billId);
    if (
      now.found &&
      (changedInvoice ||
        refusal.code === "working_order.not_open" ||
        refusal.code === "bill.nothing_outstanding") &&
      this.actions.billPayingNow(id)
    )
      await this.host.refreshCollection(now.billId, id);
    else if (!now.found || !isReaderRefusal(refusal)) await this.rereadPayingOrder(now, balance);
    await equipmentRead;
  }

  /** A card refused `reader.not_held` on its first send, or not sent for want of a ready reader:
   * that attempt charged no card, so the reader field can say so, unless an earlier card on the
   * bill has an unknown outcome. The row opens at once, and the equipment is read again, bounded,
   * for the reader the device now has (design default 19). */
  async onReaderNotHeld(
    sheet: "till-bill-pay-dialog" | "till-presented-pay-dialog",
    billId: string,
    unsent = false,
  ): Promise<void> {
    const unknown = this.host.unknownCardOutcome.has(billId);
    this.host.equipmentFlow.setPayEquipmentError(
      "card_terminal",
      unsent
        ? readerNotShown(unknown)
        : t(unknown ? "bill_pay.reader_not_held_unknown" : "bill_pay.reader_not_held"),
    );
    // Opened now, not on the re-read's answer, which may never come.
    this.actions
      .shadowRoot!.querySelector<TillBillPayDialog | TillPresentedPayDialog>(sheet)
      ?.openEquipmentRow();
    await this.host.equipmentFlow.readEquipmentBounded();
  }

  /** Pay with the sheet sent nothing, for want of a ready reader: it goes back to the view that
   * draws the sheet, as a send refused `reader.not_held` does. */
  onBillPayReaderMissing(open: BillPaying): void {
    const now = this.actions.billPayingNow(open.id);
    if (now === null || now.busy) return;
    this.billPaying = { ...now, asked: null, preview: null, refusal: null, taken: null };
    void this.onReaderNotHeld("till-bill-pay-dialog", now.billId, true);
  }

  onBillPayEdit(): void {
    const open = this.billPaying!;
    const pending = this.host.unansweredPayments.get(open.billId);
    if (pending?.unconfirmed === true) {
      this.billPaying = {
        ...open,
        ...pending.shown,
        refusal: pending.pendingRefusal ?? { code: "network" },
      };
      return;
    }
    this.billPaying = { ...this.billPaying!, asked: null, preview: null, refusal: null };
    if (open.billId === this.actions.activeTabId) this.refreshOpenPayLines(open.billId);
  }

  #billPays = 0;

  billPaymentSending(billId: string): boolean {
    return this.host.paymentsOut.has(billId);
  }

  /** Forgets the bill's unanswered payment once `balance` answers its key. A settled bill takes no
   * later payment, so there a missing key is one the box never recorded, returned to be said. */
  answeredBy(
    billId: string,
    balance?: BillBalance,
    readerKey?: string,
  ): "waiting" | "recorded" | StringKey {
    const held = this.host.unansweredPayments.get(billId);
    const key = held?.unconfirmed ? held.request.submissionId : readerKey;
    if (!key) return "recorded";
    const kept = balance?.payments.find((payment) => payment.submissionId === key);
    if (!balance || this.billPaymentSending(billId) || kept?.state === "pending") return "waiting";
    if (
      !kept &&
      (balance.status !== "settled" ||
        balance.outstanding !== "0.00" ||
        balance.reserved !== "0.00")
    )
      return "waiting";
    this.host.unansweredPayments.delete(billId);
    if (kept?.state === "declined") return "bill_pay.card_declined";
    if (kept?.state === "failed") return "bill_pay.payment_failed";
    if (kept) return "recorded";
    return held?.request.method === "cash"
      ? "tender.owed_changed"
      : "tender.owed_changed_manual_card";
  }

  unconfirmedTender(billId: string): boolean {
    const held = this.host.unansweredPayments.get(billId);
    return held?.unconfirmed === true && held.request.entry !== "reader";
  }

  billPaymentHeld(billId: string): boolean {
    return (
      this.host.unansweredPayments.get(billId)?.unconfirmed === true ||
      this.billPaymentSending(billId)
    );
  }

  holdRefusal(billId: string): StringKey | null {
    if (!this.billPaymentHeld(billId)) return null;
    if (this.billPaymentSending(billId)) return "bill_pay.sending";
    return this.host.handheldMode
      ? "bill_pay.unconfirmed_elsewhere_handheld"
      : "bill_pay.unconfirmed_elsewhere";
  }

  lockedMachineName(open: BillPaying): string | undefined {
    if (!this.billPayLocked(open)) return undefined;
    const sent =
      this.host.paymentsOut.get(open.billId) ?? this.host.unansweredPayments.get(open.billId);
    return sent?.shown.asked.machineName;
  }

  billPayLocked(open: BillPaying): boolean {
    return (
      this.host.unansweredPayments.get(open.billId)?.unconfirmed === true ||
      this.#paymentOutElsewhere(open.billId, open.id)
    );
  }

  #paymentOutElsewhere(billId: string, dialogId: number): boolean {
    const out = this.host.paymentsOut.get(billId);
    return out !== undefined && out.dialogId !== dialogId;
  }

  onOrderTip(event: Event, counterId: string | undefined) {
    const { id, balance, code } = (
      event as CustomEvent<{
        id: string;
        balance?: BillBalance;
        code?: string;
      }>
    ).detail;
    const { activeTabId, orderVisit, operatorSession } = this.actions;
    if (id !== activeTabId && id !== counterId) return;
    if (code) this.actions.errorKey = code === "use_tip.unconfirmed" ? code : { code };
    if (!balance) return;
    if (id === activeTabId) void this.actions.rereadAmounts(id, orderVisit, balance);
    else void this.host.placement.reloadCounterOrder(id, operatorSession);
  }

  async onBillPay(event: Event): Promise<void> {
    const { way, lines, amount } = (event as CustomEvent<BillPayDetail>).detail;
    const visit = this.actions.orderVisit;
    const session = this.actions.operatorSession;
    const api = this.actions.api;
    const id = this.actions.activeTabId;
    const unconfirmed = id !== undefined && this.billPaymentHeld(id);
    if (
      (!unconfirmed && !(await this.shared.flushDraft())) ||
      visit !== this.actions.orderVisit ||
      session !== this.actions.operatorSession ||
      api !== this.actions.api ||
      id !== this.actions.activeTabId ||
      (!unconfirmed && !(await this.host.flushNote())) ||
      visit !== this.actions.orderVisit ||
      session !== this.actions.operatorSession ||
      api !== this.actions.api ||
      id !== this.actions.activeTabId
    )
      return;
    await this.openBillPaying(way, lines, amount);
  }

  /** After an answer to a payment or a refund, the order the dialog pays is read again: the table's
   * bill with its party and what it owes, taking the bill's `balance` when one was just read or
   * answered, or the counter's order into the basket with the held orders. Nothing is read once the
   * waiter has left the order. */
  async rereadPayingOrder(open: PayingOrder, balance?: BillBalance): Promise<void> {
    if (open.found) {
      if (balance && open.visit === this.actions.operatorSession)
        await this.host.refreshCollection(open.billId);
      return;
    }
    if (open.surface === "counter") {
      if (!this.host.hasLeftCounterOrder(open.billId, open.visit)) {
        await this.host.placement.reloadCounterOrder(open.billId, open.visit);
        this.refreshOpenPayLines(open.billId);
        const outstanding = billPaymentsBannerOutstanding(
          this.actions.errorKey,
          balance,
          open.billId,
        );
        if (outstanding !== undefined && !this.host.hasLeftCounterOrder(open.billId, open.visit))
          this.host.sayBillPayments(outstanding);
      }
    } else if (!this.actions.hasLeftOrder(open.billId, open.visit)) {
      await this.actions.rereadAmounts(open.billId, open.visit, balance);
    }
  }

  payLinesOnScreen(refunding = false): PayLine[] {
    const bill = this.actions.partyBills.find(
      ({ workingOrderId }) => workingOrderId === this.actions.activeTabId,
    );
    return payWindowRows(
      refunding,
      this.actions.tabLines,
      bill?.setMenus,
      bill?.discounts ?? NO_DISCOUNTS,
    );
  }

  counterPayLines(refunding = false): PayLine[] {
    const lines = this.host.placement.counterLines();
    const bill = this.host.counterSetMenuBill();
    const setMenus = bill !== undefined && bill.id === lines?.orderId ? bill.setMenus : undefined;
    const held = this.host.discountsOn(lines?.orderId);
    return payWindowRows(refunding, lines?.lines ?? [], setMenus, held);
  }

  refreshOpenPayLines(billId: string): void {
    const open = this.billPaying;
    if (open === null || open.billId !== billId || open.asked !== null || open.busy) return;
    if (open.surface === "table")
      this.billPaying = { ...open, lines: this.payLinesOnScreen(open.refunding) };
    else if (this.host.placement.counterLines()?.orderId === billId)
      this.billPaying = { ...open, lines: this.counterPayLines(open.refunding) };
  }

  /** Dishes whose card was not taken may be back on the bill since it was read. */
  async #showCardSettled(id: number, order: PayingOrder): Promise<void> {
    const now = this.actions.billPayingNow(id);
    if (now === null || now.busy) return;
    const balance = await this.host.payResults.rereadBillPaying(id, order.billId);
    if (balance) await this.rereadPayingOrder(order, balance);
  }

  async openBillPaying(
    way: PayWay,
    lines: PayLine[],
    amount?: string,
    order: PayingOrder | undefined = this.actions.activeTabId === undefined
      ? undefined
      : { surface: "table", billId: this.actions.activeTabId, visit: this.actions.orderVisit },
    refunding = false,
    liveRefund?: () => boolean,
  ): Promise<BillPaying | null> {
    if (order === undefined || this.billPaying !== null || this.host.liveRefund()) return null;
    const { billId } = order;
    if (this.actions.wholePaymentUnanswered(billId)) {
      this.actions.errorKey = "sale.unconfirmed";
      return null;
    }
    const pending = this.host.unansweredPayments.get(billId);
    const out = this.host.paymentsOut.get(billId);
    if (
      !refunding &&
      pending?.unconfirmed !== true &&
      out === undefined &&
      this.host.paymentsPaused()
    )
      return null;
    // The box refuses to answer while a payment is under way, so that payment is shown instead.
    const here = () => order.surface !== "table" || this.actions.activeTabId === billId;
    const going =
      refunding || pending !== undefined || out !== undefined
        ? true
        : this.host.copiedBills.goOn(billId, order.surface, here);
    if (going !== true && !(await going)) return null;
    if (this.billPaying !== null) return null;
    // The amount keypad hides Check again. Only the balance tells us about a reserved share.
    const waitForBalance = order.found && order.startAtAmount && !pending && !out;
    const open: BillPaying = {
      id: ++this.#billPays,
      openingRefund: liveRefund,
      ...order,
      printed:
        order.printed ??
        (order.surface === "table"
          ? this.actions.partyBills.find((bill) => bill.workingOrderId === billId)
              ?.invoiceNumber !== undefined
          : this.host.counterStoredInvoice()?.orderId === billId &&
            this.host.counterStoredInvoice()?.invoiced === true),
      way: waitForBalance ? "whole" : way,
      amount: amount ?? "",
      lines,
      balance: this.host.billBalance()?.workingOrderId === billId ? this.host.billBalance() : null,
      asked: null,
      preview: null,
      expectedEdit: null,
      ...(pending?.unconfirmed === true ? pending.shown : {}),
      refusal:
        pending?.unconfirmed === true ? (pending.pendingRefusal ?? { code: "network" }) : null,
      taken: null,
      refunded: null,
      busy: false,
      ...(refunding ? { refunding: true } : {}),
      ...(out === undefined ? {} : { ...out.shown, busy: true, refusal: { code: "sending" } }),
    };
    this.billPaying = open;
    if (!refunding) this.host.placement.navigation.openPay(billId, open.surface);
    if (open.surface === "table" && this.host.draftSync === undefined && !this.host.splitOpen())
      this.host.scheduleRefresh();
    void this.host.equipmentFlow.readForSheet(() => {
      const now = this.actions.billPayingNow(open.id);
      return now !== null && !now.busy && !this.billPayLocked(now);
    });
    const { unknownCardOutcome: marks, payResults } = this.host;
    const cardReads = readWindowCards(marks, this.actions.api, billId, [billId]);
    const balance = await payResults.rereadBillPaying(open.id, billId, order, liveRefund);
    // One after another: an older read of the bill answering last would show an old amount.
    let shown = Promise.resolve();
    for (const read of cardReads)
      void read.then((changed) => {
        if (!changed) return;
        const now = this.actions.billPayingNow(open.id);
        if (now) this.billPaying = { ...now };
        shown = shown.then(() => this.#showCardSettled(open.id, order));
      });
    if (waitForBalance) this.#startAtAmount(open, balance, way);
    return open;
  }

  async retryBalance(open: BillPaying): Promise<void> {
    const now = this.actions.billPayingNow(open.id);
    if (!now || now.busy || now.refusal !== open.refusal) return;
    const balance = await this.host.payResults.rereadBillPaying(now.id, now.billId, now);
    const current = this.actions.billPayingNow(now.id);
    if (balance && current && current.refusal === now.refusal)
      this.billPaying = { ...current, refusal: null };
    if (!now.balance && now.found && now.startAtAmount)
      this.#startAtAmount(now, balance, "contribution");
  }

  #startAtAmount(open: BillPaying, balance: BillBalance | undefined, way: PayWay): void {
    if (balance?.reserved === "0.00") {
      const now = this.actions.billPayingNow(open.id);
      // The waiter may have opened a way to pay, and typed in it, while the balance was read.
      const chosen = opensOverPay(this.host.placement.navigation.read("till-payment"));
      if (now?.balance === balance && !now.busy && !now.asked && !chosen)
        this.billPaying = { ...now, way, amount: balance.outstanding };
    }
  }
}
