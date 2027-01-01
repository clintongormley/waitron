import {
  addDecimal,
  compareDecimal,
  decimal,
  subtractDecimal,
  type BillSetMenuState,
  type Decimal,
} from "@waitron/shared";
import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { billGross } from "../state/adjust-target.js";
import { cancelledRefundAmount, itemsPayLines } from "../state/bill-payment.js";
import {
  amountToPay,
  canCloseRefundedZeroBill,
  mayClosePaid,
  tipOrFullyRefunded,
  overpaidOf,
  owing,
  paidInPart,
  reservedOf,
} from "../state/bill-state.js";
import { linesOf } from "../state/bill-lines.js";
import { openBillTotal } from "../state/bill-total.js";
import { billHasUnsent } from "../state/bill-unsent.js";
import { lineKey, toDraftLineInput } from "../state/draft-lines.js";
import {
  footPayAmount,
  stillToPayShows,
  tableStillToPay,
  unsentAdds,
  unsentLines,
} from "../state/foot-amounts.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { NO_DISCOUNTS } from "../widgets/bill-discount-row.js";
import type { PayWay } from "../widgets/bill-pay-dialog.js";
import type { RefusalFoot } from "../widgets/refusal-box.js";
import "../widgets/tender-pay.js";
import type { ConfirmPaymentDetail } from "../widgets/tender-pay.js";
import {
  beingPaidNotice,
  bookingPaymentNotice,
  billOrderTotals,
  draftBillDue,
  retryBillBalance,
  TabPayStore,
} from "./bill-money-notice.js";
import type { ReopenedFoot } from "../widgets/order-foot.js";
import type { TableOrderBillDocuments } from "./till-table-order-bill-documents.js";
import type { BillPayDetail, TillTableOrderScreen } from "./till-table-order-screen.js";

interface TableOrderPayOptions {
  readonly draftStore: WorkingOrderStore | null;
  readonly shownBill: PartyBill | undefined;
  readonly setMenus: BillSetMenuState | undefined;
  readonly selecting: boolean;
  readonly payPending: boolean;
  readonly quotedTotal: string | undefined;
  readonly refusals: RefusalFoot;
  nameForLine(line: TabLine): string;
  money(amount: string): string;
  documents(): Pick<TableOrderBillDocuments, "outcome" | "reopenedFoot" | "reopenFoot">;
  discountFoot(): TemplateResult | typeof nothing;
  retryQuote(): void;
  dispatch(type: string, detail: unknown): void;
}

/** The pay section's controls by what a tap on one starts: the tender's Cash and Card, the
 * bill-payment ways and Pay the rest, or the handheld's Pay. */
type PayControl = "tender" | "bill-pay" | "sheet";

export class TableOrderPaySummary {
  #payStore?: TabPayStore;
  /** This person's New order, and whether it was being sent, when a quiet Pay was tapped. */
  #payQuietFor = "";
  /** The bill on screen, while its closing buttons are drawn. */
  #closing?: string | undefined;

  constructor(
    private readonly screen: TillTableOrderScreen,
    private readonly options: TableOrderPayOptions,
  ) {}

  get store(): TabPayStore | undefined {
    return this.#payStore;
  }

  refreshStore(
    changed: PropertyValues<TillTableOrderScreen>,
    lineGross: (line: TabLine) => Decimal,
  ): void {
    if (
      (["lines", "bills", "revision", "orderId"] as const).some((key) => changed.has(key)) ||
      this.#payStore === undefined
    ) {
      const total = openBillTotal(billGross(this.screen.lines, lineGross), this.options.shownBill);
      // The tender starts its tip and guests again for a new store, so a bills read that leaves
      // the charge as it was keeps the one it has.
      if (
        this.#payStore === undefined ||
        changed.has("lines") ||
        changed.has("orderId") ||
        compareDecimal(total, this.#payStore.total) !== 0
      )
        this.#payStore = new TabPayStore(total, this.screen.lines.length);
    }
  }

  clearPayUnsent(changed: PropertyValues<TillTableOrderScreen>): void {
    if (
      this.options.refusals.unsent &&
      (changed.has("orderId") ||
        this.options.selecting ||
        !this.billHasUnsent() ||
        this.#payQuietFor !== this.#unsentNow())
    )
      this.options.refusals.sayUnsent(false);
  }

  footControls(store: WorkingOrderStore | null) {
    return {
      pays: this.footPays(),
      reopened: this.reopenedFoot(store),
      reopen: this.reopenFoot(store),
      payOffered: () => this.payAndSendOffered(),
      payAmount: () => this.#draftBillDue(store) ?? this.#payEstimate(store),
      payAmountPending: () => this.payQuoteOut(store) || this.#cardsTakeAll(store),
      payPrimary: () => !this.billHasUnsent(),
      payUnavailable: () => this.#payQuiet("sheet"),
      onPay: () => {
        if (this.payQuoteOut(store)) this.options.retryQuote();
        this.openPay();
      },
    };
  }

  /** `stopPropagation` keeps the inner `confirm-payment` from reaching the app's counter
   * `TillCounterTender.onConfirmPayment`, which would save and pay the counter basket instead of the tab. */
  #onTenderConfirm(event: Event): void {
    event.stopPropagation();
    const detail = (event as CustomEvent<ConfirmPaymentDetail>).detail;
    this.screen.dispatchEvent(
      new CustomEvent("pay-tab", { detail, bubbles: true, composed: true }),
    );
  }

  orderSummary(draft: WorkingOrderStore | null): TemplateResult {
    const docked = draft !== null || this.footPays();
    const totals = this.#billTotals(draft);
    const actions = this.options.selecting ? nothing : this.#paySection(totals !== nothing);
    return html`${this.options.documents().outcome()} ${beingPaidNotice(this.balanceShown())}
      ${bookingPaymentNotice(this.balanceShown())} ${this.options.discountFoot()}
      ${this.#billAmount(draft, totals !== nothing)} ${docked ? nothing : this.stillToPay(draft)}
      ${totals}
      <div data-bill-actions ?hidden=${totals !== nothing && actions === nothing}>${actions}</div>`;
  }

  footPays(): boolean {
    return this.payOffered() && this.#paysOnSheet(this.options.shownBill);
  }

  closesBill(draft: WorkingOrderStore | null): boolean {
    const id = this.options.shownBill?.workingOrderId;
    // Reading back this till's own save can show the dishes' new revision before the bill's.
    if (
      id === undefined ||
      this.#closing !== id ||
      this.billHasUnsent() ||
      !this.screen.paidBill?.changing(id)
    )
      this.#closing = this.#nothingLeft(draft) ? id : undefined;
    return id !== undefined && this.#closing === id;
  }

  #nothingLeft(draft: WorkingOrderStore | null): boolean {
    const { screen } = this;
    const bill = this.options.shownBill;
    const pay = this.payAmount(draft);
    return (
      screen.paidBill !== undefined &&
      (screen.canSettle || screen.takesOrders) &&
      bill !== undefined &&
      mayClosePaid(bill, this.balanceShown()) &&
      screen.billLinesState === "ready" &&
      (screen.lines.length > 0 ||
        bill.reopened === true ||
        tipOrFullyRefunded(this.balanceShown())) &&
      screen.billDraftReady &&
      screen.retainedDraft === null &&
      !this.billHasUnsent() &&
      !screen.billPaymentHeld &&
      screen.paymentConfirmation === undefined &&
      this.#overpaidHere() === null &&
      pay !== null &&
      compareDecimal(decimal(pay), decimal("0")) === 0
    );
  }

  /** What stands in Send's place on a reopened bill still to be settled. */
  reopenedFoot(draft: WorkingOrderStore | null): ReopenedFoot | undefined {
    const bill = this.#billWithoutSend(draft);
    return bill && this.options.documents().reopenedFoot(bill);
  }

  /** Reopen bill, in Send's place on a closed bill that still owes. */
  reopenFoot(draft: WorkingOrderStore | null): ReopenedFoot | undefined {
    const bill = this.#billWithoutSend(draft);
    return bill && this.options.documents().reopenFoot(bill);
  }

  /** The shown bill, or undefined where Send goes first: a dish is unsent, or its send is still being
   * read back. */
  #billWithoutSend(draft: WorkingOrderStore | null): PartyBill | undefined {
    const { screen } = this;
    return !screen.billDraftReady ||
      screen.retainedDraft !== null ||
      screen.ordersBeforeLastSend ||
      this.billHasUnsent() ||
      this.payQuoteOut(draft)
      ? undefined
      : this.options.shownBill;
  }

  billDraftLines(draft: WorkingOrderStore | null): readonly OrderLine[] {
    return unsentLines(draft?.lines ?? null, this.screen.otherDrafts);
  }

  /** Pay is waiting for the box's price: of the bill ({@link #priceBehind}), or of its unsent
   * dishes (`options.payPending`). */
  payQuoteOut(draft: WorkingOrderStore | null): boolean {
    return (
      this.#priceBehind() || (this.options.payPending && this.billDraftLines(draft).length > 0)
    );
  }

  /** The shown bill's total was read before the dishes shown, or has not been read. */
  #priceBehind(): boolean {
    const { shownBill: bill } = this.options;
    if (bill === undefined) return this.screen.linesRead !== undefined;
    return owing(bill) && linesOf(bill, this.screen) && this.screen.revision > bill.revision;
  }

  /** Pay's amount, or `null` while {@link payQuoteOut} or {@link cardsTakePay}. */
  payAmount(draft: WorkingOrderStore | null): string | null {
    return this.payQuoteOut(draft) || this.cardsTakePay(draft) ? null : this.#payEstimate(draft);
  }

  /** Waiting cards take all of Pay's amount. A bill whose overpayment Bill actions words keeps its
   * amount, as it is worded only beside one; a balance's `overpaid` alone, which counts the waiting
   * cards, is not worded there. */
  cardsTakePay(draft: WorkingOrderStore | null): boolean {
    const overpaid =
      cancelledRefundAmount(this.balanceShown()) ?? this.options.shownBill?.overpaid ?? "0";
    return this.#cardsTakeAll(draft) && overpaidOf({ overpaid }) === null;
  }

  /** What the unsent dishes of the bill on screen add, as Pay counts them; undefined while Pay could
   * not say, with the draft unread or the box's price still to come. */
  unsentAdds(): string | undefined {
    const draft = this.options.draftStore;
    if (draft === null || this.payQuoteOut(draft)) return undefined;
    return unsentAdds(
      this.options.shownBill,
      this.#payStore!.total,
      this.billDraftLines(draft),
      this.options.quotedTotal,
    );
  }

  #payEstimate(draft: WorkingOrderStore | null): string {
    return this.#besideCards(draft) ?? this.#billOwes(draft);
  }

  /** What the bill on screen leaves to pay beside the money its waiting cards hold, never below
   * zero; undefined with no card waiting, or while the box's price is still to come. The bill's own
   * row says what they hold until its balance is read. */
  #besideCards(draft: WorkingOrderStore | null): string | undefined {
    const balance = this.balanceShown();
    const reserved = reservedOf(balance ?? this.options.shownBill ?? null);
    if (reserved === null || this.payQuoteOut(draft)) return undefined;
    if (balance === null)
      return amountToPay(subtractDecimal(decimal(this.#billOwes(draft)), decimal(reserved)));
    const total = this.#draftBillTotal(draft, balance);
    const due = draftBillDue(balance, total === undefined ? balance.total : total);
    return due && amountToPay(due);
  }

  #cardsTakeAll(draft: WorkingOrderStore | null): boolean {
    const due = this.#besideCards(draft);
    return due !== undefined && compareDecimal(decimal(due), decimal("0")) === 0;
  }

  /** The bill's own figure, waiting cards not counted. */
  #billOwes(draft: WorkingOrderStore | null): string {
    return footPayAmount(
      this.options.shownBill,
      this.#payStore!.total,
      this.billDraftLines(draft),
      this.options.quotedTotal,
    );
  }

  #billAmount(
    draft: WorkingOrderStore | null,
    totalsShown: boolean,
  ): TemplateResult | typeof nothing {
    if (this.screen.canSettle || !this.chargeable() || this.#overpaidHere() !== null)
      return nothing;
    if (this.screen.paymentConfirmation !== undefined) return nothing;
    if (totalsShown && this.billHasUnsent()) return nothing;
    if (this.#cardsTakeAll(draft)) return nothing;
    const pay = this.payAmount(draft);
    if (
      pay !== null &&
      compareDecimal(decimal(pay), decimal("0")) === 0 &&
      this.screen.lines.length === 0 &&
      !this.billHasUnsent()
    )
      return nothing;
    const outstanding = totalsShown ? this.balanceShown()?.outstanding : undefined;
    if (
      pay !== null &&
      outstanding !== undefined &&
      compareDecimal(decimal(outstanding), decimal("0")) > 0 &&
      compareDecimal(decimal(pay), decimal(outstanding)) === 0
    )
      return nothing;
    return html`<div class="total-row" data-order-summary>
      <span class="label">${t("bill_pay.quiet_amount")}</span>
      <span class="amount" data-order-amount
        >${pay === null ? nothing : this.options.money(pay)}</span
      >
    </div>`;
  }

  stillToPay(draft: WorkingOrderStore | null): TemplateResult | typeof nothing {
    if (
      this.screen.party === null ||
      !stillToPayShows(this.screen.bills, this.screen.orderId, this.#payEstimate(draft))
    )
      return nothing;
    const owed = this.tableOwes(draft);
    return html`<div class="total-row" data-order-summary data-party-outstanding-row>
      <span class="label">${t("table.still_to_pay")}</span>
      <span class="amount" data-party-outstanding
        >${owed === null ? nothing : this.options.money(owed)}</span
      >
    </div>`;
  }

  tableOwes(draft: WorkingOrderStore | null): string | null {
    return this.payQuoteOut(draft)
      ? null
      : tableStillToPay(this.screen.bills, this.screen.orderId, this.#payEstimate(draft));
  }

  chargeable(): boolean {
    if (this.screen.paymentConfirmation !== undefined) return true;
    if (this.options.shownBill !== undefined) return owing(this.options.shownBill);
    return !this.screen.linesRead?.settled || this.screen.linesRead.billId !== this.screen.orderId;
  }

  payOffered(): boolean {
    if (this.screen.billGone !== null && this.screen.orderId === undefined) return false;
    if (!this.screen.canSettle || !this.chargeable()) return false;
    const draftDue = this.#draftBillDue(this.options.draftStore);
    if (draftDue !== undefined) return compareDecimal(draftDue, decimal("0")) > 0;
    const balance = this.balanceShown();
    // Before the first dish the booking counts as paid without being overpaid.
    if (
      balance?.total === "0.00" &&
      balance.received !== "0.00" &&
      balance.payments.some((payment) => payment.method === "booking_advance")
    )
      return false;
    return (
      this.#overpaidHere() === null ||
      ((balance?.status === "open" || balance?.status === "placed") &&
        compareDecimal(decimal(balance.outstanding), decimal("0")) > 0)
    );
  }

  /** Also when new dishes leave a paid bill paid. */
  payAndSendOffered(): boolean {
    if (this.payOffered()) return true;
    const due = this.#draftBillDue(this.options.draftStore);
    const paid = due !== undefined && compareDecimal(due, decimal("0")) === 0;
    return paid && this.screen.canSettle && this.chargeable();
  }

  #overpaidHere(): string | null {
    const balance = this.balanceShown();
    const refund = cancelledRefundAmount(balance);
    if (refund !== undefined && compareDecimal(refund, decimal("0")) > 0) return refund;
    return overpaidOf(balance ?? this.options.shownBill ?? null);
  }

  #draftBillTotal(
    draft: WorkingOrderStore | null,
    balance: BillBalance | null,
  ): string | null | undefined {
    const unsent = this.billDraftLines(draft);
    if (balance === null || unsent.length === 0) return undefined;
    if (this.options.payPending) return null;
    return addDecimal(
      decimal(balance.total),
      decimal(
        unsentAdds(this.options.shownBill, this.#payStore!.total, unsent, this.options.quotedTotal),
      ),
    );
  }

  #draftBillDue(draft: WorkingOrderStore | null): Decimal | undefined {
    const balance = this.balanceShown();
    if (reservedOf(balance) !== null) return;
    return draftBillDue(balance, this.#draftBillTotal(draft, balance));
  }

  #billTotals(draft: WorkingOrderStore | null): TemplateResult | typeof nothing {
    const balance = this.balanceShown();
    if (balance === null && this.#overpaidHere() !== null) {
      return this.screen.billBalanceFailed
        ? retryBillBalance(() => this.options.dispatch("bill-balance-retry", {}))
        : html`<div class="bill-order-totals"><p>${t("bill_pay.reading")}</p></div>`;
    }
    return billOrderTotals({
      balance,
      draftTotal: this.#draftBillTotal(draft, balance),
      refundChecks: this.screen.refundChecks,
      refundOutcome: this.screen.refundOutcome,
      // The server's keep-as-tip route needs `payment.take` (bill-payments-api.ts).
      takesPayment: this.screen.takesPayment,
      busy: this.screen.overpaidBusy,
      onGiveBack: (excess) => this.options.dispatch("table-give-back", { excess }),
      onKeepAsTip: (overpaid) => this.options.dispatch("keep-as-tip", { overpaid }),
    });
  }

  billHasUnsent(): boolean {
    return billHasUnsent(this.options.draftStore, this.screen.otherDrafts);
  }

  /** Whether a tap on `control` reopens a payment already sent on the bill on screen. The tender's
   * confirmation view, drawn for an unanswered whole payment, has no Cash or Card and reads no
   * quiet; while one is unanswered the handheld's Pay is drawn only on a presented bill
   * (`#paysOnSheet`), whose locked sheet it reopens. */
  #recovers(control: PayControl): boolean {
    if (control === "tender") return false;
    return (
      this.screen.billPaymentHeld ||
      (control === "sheet" && this.screen.paymentConfirmation !== undefined)
    );
  }

  #payQuiet(control: PayControl): boolean {
    return this.billHasUnsent() && !this.#recovers(control);
  }

  /** True, after saying why, when `control` is quiet and the tap must start nothing; a tap that
   * goes ahead takes down the sentence an earlier quiet tap showed. */
  #payQuietTap(control: PayControl): boolean {
    if (!this.#payQuiet(control)) {
      this.options.refusals.sayUnsent(false);
      return false;
    }
    this.#payQuietFor = this.#unsentNow();
    this.options.refusals.sayUnsent(true);
    return true;
  }

  /** Leaves out the ids the box gives the dishes when it saves them. */
  #unsentNow(): string {
    const draft = this.options.draftStore!;
    const lines = draft.lines.map(toDraftLineInput);
    return [draft.sending, ...lines.map((line) => lineKey(line) + Number(line.quantity))].join();
  }

  /** What the pay section holds besides the foot's Pay. */
  #paySection(totalsShown: boolean): TemplateResult | typeof nothing {
    if (this.closesBill(this.options.draftStore)) return nothing;
    if (
      !this.payOffered() &&
      (this.screen.canSettle || this.screen.paymentConfirmation === undefined)
    )
      return nothing;
    const shown = this.options.shownBill;
    const partlyPaid =
      this.screen.paymentConfirmation === undefined &&
      shown !== undefined &&
      paidInPart(shown) &&
      !canCloseRefundedZeroBill(shown, this.balanceShown())
        ? shown
        : undefined;
    const sheet = this.screen.canSettle && this.#paysOnSheet(shown);
    if (
      this.screen.currentOrders?.waitingForPayment?.length &&
      !this.screen.lines.length &&
      !this.options.draftStore?.lineCount &&
      !this.screen.paymentConfirmation &&
      partlyPaid === undefined
    )
      return nothing;
    if (partlyPaid === undefined && !sheet)
      return html`<section
        class="pay"
        @confirm-payment=${(event: Event) => this.#onTenderConfirm(event)}
        @pay-quiet-tap=${(event: Event) => {
          event.stopPropagation();
          this.#payQuietTap("tender");
        }}
      >
        <till-tender-pay
          .store=${this.#payStore}
          .sendingTender=${this.screen.sendingTender}
          .busy=${this.screen.busy}
          .takesCash=${this.screen.takesCash}
          .payQuiet=${this.#payQuiet("tender")}
          .confirmation=${this.screen.paymentConfirmation}
          .resends=${this.screen.canSettle}
          .unconfirmedSaid=${this.options.refusals.says("sale.unconfirmed")}
        ></till-tender-pay>
      </section>`;
    if (partlyPaid === undefined || (totalsShown && sheet)) return nothing;
    return html`<section class="pay" data-bill-payments>
      ${
        totalsShown
          ? nothing
          : html`<p class="amount">
              ${t("table.bill_to_pay").replace("{amount}", () => this.options.money(partlyPaid.outstanding))}
            </p>`
      }
      ${
        sheet
          ? nothing
          : html`<wt-button
              variant=${this.#payQuiet("bill-pay") ? "secondary" : "primary"}
              .unavailable=${this.#payQuiet("bill-pay")}
              data-pay-rest
              .disabled=${this.screen.busy}
              @click=${() => {
                if (!this.#payQuietTap("bill-pay"))
                  this.#payPart("contribution", partlyPaid.outstanding);
              }}
            >
              ${t("bill.take_rest")}
            </wt-button>`
      }
    </section>`;
  }

  /** A retained whole payment keeps its existing confirmation. Zero-total completion uses the
   * whole-sale path rather than creating a bill payment with no money, and only while the tender
   * would charge that zero too. */
  #paysOnSheet(shown: PartyBill | undefined): boolean {
    const zero = decimal("0");
    if (
      shown !== undefined &&
      ((!this.screen.handheld &&
        !this.options.draftStore?.lines.some((line) => line.placementReview) &&
        compareDecimal(decimal(shown.total), zero) === 0 &&
        compareDecimal(this.#payStore!.total, zero) === 0 &&
        !this.#priceBehind()) ||
        canCloseRefundedZeroBill(shown, this.balanceShown()))
    )
      return false;
    if (this.screen.paymentConfirmation !== undefined)
      return this.screen.handheld && shown?.status === "placed";
    return shown === undefined || shown.status === "open" || shown.status === "placed";
  }

  openPay(way: "items" | "whole" = "whole"): void {
    const shown = this.options.shownBill;
    if (
      this.screen.busy ||
      !this.payOffered() ||
      !this.#paysOnSheet(shown) ||
      this.#payQuietTap("sheet")
    )
      return;
    // The presented sheet takes the whole amount only; a printed bill also takes part payments.
    if (shown?.status === "placed" && shown.invoiceNumber === undefined)
      this.options.dispatch("pay-presented", { workingOrderId: shown.workingOrderId });
    else this.#payPart(way);
  }

  /** The balance read, when it is the bill on screen's. */
  balanceShown(): BillBalance | null {
    const balance = this.screen.billBalance;
    return balance !== null && balance.workingOrderId === this.screen.orderId ? balance : null;
  }

  #payPart(way: PayWay, amount?: string): void {
    const detail: BillPayDetail = {
      way,
      lines: itemsPayLines(
        this.screen.lines,
        (line) => this.options.nameForLine(line),
        this.options.setMenus,
        this.options.shownBill?.discounts ?? NO_DISCOUNTS,
      ),
      ...(amount === undefined ? {} : { amount }),
    };
    this.options.dispatch("bill-pay", detail);
  }
}
