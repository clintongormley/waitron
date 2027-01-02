import { PayTip } from "./pay-tip.js";
import { focusPaymentError } from "./dish-pick-feedback.js";
import { owesNothing } from "../state/pay-for-items.js";
import { focusIn } from "./focus-in.js";
import { readerNotShown } from "../state/pay-equipment.js";
import { heldRemainder, watchReaderChoice } from "../state/pending-card-watch.js";
import type { BillBalance } from "../api/payments-api.js";
import type { GuestBillView } from "../state/guest-bill.js";
import type { GuestShare } from "./guest-share.js";
import { guestBillPanel, type GuestBillActions, type GuestPayState } from "./bill-pay-guest.js";
import { amountPay } from "./amount-pay.js";
import type { PayWay } from "./bill-pay-confirmation.js";
import type { BookingTakeOff } from "./booking-payments-pay.js";
import {
  itemsField,
  itemsReceiptWarning,
  itemsContinue,
  itemsTitle,
  pickedDishCount,
  reviewedPicks,
} from "./items-pay.js";
import { lateCardRefusal, runPendingCheck } from "./payment-taken.js";
import { outsideCardFields } from "./outside-card.js";
import type { PanelKeysFit, compactKeys } from "./compact-keys.js";
import {
  quietPay,
  secondCardPay,
  quietTenderActions,
  quietTipBreakdown,
  quietWays,
  quietZeroPay,
} from "./quiet-pay.js";
import { payDeviceSheet } from "./pay-device-sheet.js";
import { footLine, recoveryLink } from "./recovery-refusal.js";
import { renderPayInvoiceChoice } from "./pay-items-invoice-line.js";
import { html, nothing, type TemplateResult } from "lit";
import { submitOnEnter } from "@waitron/ui";
import { pressIfEnabled } from "../state/pad-keys.js";
import type { HowAsked, ShareGuests } from "./bill-pay-share-guest.js";
import { payTipEditor, shownCardTip } from "./bill-pay-tip.js";
import { deferredButton } from "./bill-pay-deferred.js";
import { billPayForm, payMethodChoices } from "./bill-pay-form.js";
import { payInput, payRadio, type PayAmountName } from "./bill-pay-input.js";
import { payNotice, payRefusal, type SheetView } from "./pay-equipment.js";
import {
  payCaptureWarning,
  cardInProgress,
  countedPaid,
  paymentsList,
  pendingRows,
  separateRow,
} from "./bill-payments-list.js";
import { holdsOtherPayments, shareList, shareTitle } from "./share-pay.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, fieldLoading } from "./first-read-notice.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { AllocationPreview, OutsideCardDetails } from "../api/payments-api.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { Field, Method } from "./bill-pay-refusal-field.js";
import type { BillPayCharge, ChargeOptions } from "./bill-pay-charge.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";

export interface EntryOptions extends ChargeOptions {
  askGuest(how?: HowAsked): void;
  chooseWay(way: PayWay): void;
  compactKeys(): ReturnType<typeof compactKeys>;
  dropTip(): void;
  guestPayState(): GuestPayState;
  setGuestPayState(guest: GuestPayState): void;
  tipByCard(): boolean;
  retireGuestTip(): void;
  guests(): ShareGuests;
  notices(between: TemplateResult | typeof nothing, notice?: boolean): TemplateResult;
  openSplit(): void;
  openParkedAmount(): void;
  payFit(): PanelKeysFit;
  quietMethod(method: "cash" | "manual"): void;
  requestClose(): void;
  sharePay(): boolean;
  takeOffAction(): BookingTakeOff;
  quietTip(): boolean;
  rowOpen(): boolean;
  selectedAmount(): PayAmountName | null;
  reviewAmount(): void;
  setCardTip(value: string): void;
  setItemsReview(value: boolean): void;
  setMethod(value: Method): void;
  setOutside(value: OutsideCardDetails): void;
  setPeople(value: string): void;
  setPicks(value: Map<number, number>): void;
  setQuietTip(value: boolean): void;
  setRowOpen(value: boolean): void;
  setSelectedAmount(value: PayAmountName | null): void;
  setTypedAmountValue(value: string): void;
}

export type ReplacePending = (id: string, done: (balance: BillBalance) => void) => Promise<void>;

export class BillPayEntry {
  readonly tip: PayTip;
  #explained?: string;
  #parkedReceipt: boolean | null = null;

  leaveParkedAmount(amount = this.pay.amount): void {
    this.opts.setTypedAmountValue(amount);
    this.opts.setOwnReceipt(this.#parkedReceipt);
    void focusIn(this.pay, 'input[value="contribution"]');
  }

  readonly #balanceRead: FirstListRead;

  #readingBalance = () =>
    this.pay.balance === null &&
    this.pay.refusal?.code !== "unread" &&
    this.opts.shownRefusal()?.code !== "zero_close.unread";

  messageRefusal() {
    return this.pay.retryBalance &&
      !this.opts.cashScreen() &&
      !this.opts.beforeManual() &&
      (this.pay.quiet || !this.pay.balance || this.opts.opening())
      ? null
      : this.opts.shownRefusal();
  }

  boxNotice(splitting: boolean) {
    if (splitting || (this.opts.cashScreen() && !this.pay.balance)) return this.pay.boxNotice;
    if (this.pay.boxNotice === nothing || this.pay.retryBalance) return nothing;
    return this.charge.failedQuotePanel(this.charge.openingQuote()) ? nothing : this.pay.boxNotice;
  }

  balanceLoading(): TemplateResult | typeof nothing {
    if (this.pay.retryBalance)
      return firstReadNotice(
        this.pay.refusal?.unreachable
          ? "box-unreachable"
          : { failed: this.pay.balance ? "bill_pay.read_failed" : "bill_pay.balance_unavailable" },
        this.pay.retryBalance,
        true,
      );
    return this.#readingBalance()
      ? html`<div data-pay-balance>${fieldLoading(this.#balanceRead.view)}</div>`
      : nothing;
  }

  constructor(
    private readonly pay: TillBillPayDialog,
    private readonly opts: EntryOptions,
    private readonly charge: BillPayCharge,
  ) {
    this.tip = new PayTip(pay, opts, charge);
    this.#balanceRead = new FirstListRead(pay, this.#readingBalance, { locale: currentLocale });
    watchReaderChoice(
      pay,
      () => pay.refreshChoice && pay.balance,
      () => pay.refreshChoice?.(),
    );
  }

  retireChoices() {
    if (this.tip.step) {
      this.tip.step = undefined;
      this.pay.payHistory?.retirePayChild("use-tip", "pay");
    }
    this.pay.payHistory?.retirePayChild("items", "pay");
    this.pay.payHistory?.retirePayChild("amount", "pay");
  }

  get offerReplacement() {
    return (
      this.pay.handheld &&
      this.opts.chosenWay() !== "whole" &&
      !this.opts.owing() &&
      this.pendingOnPay &&
      this.pay.showsTaken
    );
  }

  get pendingOnPay(): boolean {
    const { quiet, foundBill, counter, handheld, taken, balance } = this.pay;
    if (!quiet || taken?.pending === undefined) return false;
    if (foundBill) return true;
    if (counter || !handheld) return !counter;
    const card = balance?.payments.find((payment) => payment.id === taken.paymentId);
    return card?.readerChoice === "replace" || (card?.canChoose === true && !this.opts.owing());
  }

  countedPaid() {
    const pay = this.pay;
    if (!countedPaid(pay.balance) || !pay.checkPending) return null;
    return html`<till-paid-screen
      data-counted-paid
      .heading=${t("paid.title")}
      .subtitle=${pay.billName}
      .backLabel=${pay.paidBack || pay.openingBack || pay.tableName || t("action.back")}
      .refusal=${this.opts.messages().bottom()}
      @paid-back=${() => this.opts.requestClose()}
      ><div slot="result">${pendingRows(pay)}</div></till-paid-screen
    >`;
  }

  guestPanel(view: GuestBillView, share: GuestShare | null): TemplateResult {
    const actions: GuestBillActions = {
      history: this.pay.payHistory,
      change: (guest) => {
        this.opts.setGuestPayState(guest);
        this.pay.tableTip.picked(guest.picked);
      },
      back: (step) => this.opts.backFromChild(step),
      done: (tip, percent) => {
        this.opts.retireGuestTip();
        if (share === null)
          this.opts.guests().agree(tip, percent, this.pay.balance?.payments ?? []);
        else this.opts.guests().handedBack(tip, percent, share.amount);
        if (tip !== null) {
          this.opts.setCardTip(tip);
          this.opts.changedDraft();
        }
        if (share === null) return this.opts.emit("bill-pay-guest-done");
        this.pay.requestUpdate();
        const first = share.changes ? "[data-share-tip-change]" : "wt-top-bar";
        void focusIn(this.pay, [first, "wt-top-bar"]);
      },
    };
    return guestBillPanel(
      view,
      this.guestState(share),
      this.opts.tipByCard(),
      actions,
      share,
      this.pay.tipRates,
      this.pay.showTipsImmediately,
      this.pay.panelInset > 0,
    );
  }

  /** A guest's share opens in the language last picked on its bill, which outlasts this Pay. */
  guestState(share: GuestShare | null) {
    if (share === null) return this.opts.guestPayState();
    return {
      ...this.opts.guestPayState(),
      picked: this.opts.guestPayState().picked ?? this.pay.tableTip.language,
    };
  }

  quietPay(): TemplateResult {
    const busy = this.pay.busy || this.opts.takeOffAction().sending;
    const devices = () =>
      payDeviceSheet(this.pay, busy || this.pay.confirmationLocked, (open) =>
        this.opts.setRowOpen(open),
      );
    if (this.opts.askingSecondCard())
      return secondCardPay(
        this.pay,
        this.charge.openingQuote()?.preview?.charged,
        devices(),
        this.payments(),
        this.charge.secondCard(),
        () => this.opts.requestClose(),
        () => {
          this.charge.retireSecondCard();
          this.opts.quietMethod("cash");
        },
      );
    if (this.pay.zeroClose)
      return quietZeroPay(this.pay, this.pay.zeroClose, this.opts.money("0.00"), () =>
        this.opts.requestClose(),
      );
    if (this.tip.step) return this.tip.screen(this.#footLine(this.opts.messages().bottom()));
    if (this.opts.cashScreen()) return this.charge.cashPay();
    if (this.opts.beforeManual()) return this.charge.otherCardPay();
    if (this.opts.amountStep() === "amount") return this.#amountPay();
    const reviewingAmount = this.opts.amountStep() === "amount-review";
    const request = this.charge.quoteRequest();
    const quote = this.charge.openingQuote(request);
    const { preview: checked, cash: cashChecked } = quote ?? {};
    const items = this.opts.chosenWay() === "items";
    const emptyItems = items && this.opts.picks().size === 0;
    const reviewItems = this.opts.itemsOnScreen() && this.opts.itemsReview() && !emptyItems;
    const partItems = reviewItems && this.charge.choice().kind === "items";
    const itemsUnpriced = items && checked == null && cashChecked == null;
    const receipt = this.charge.receiptQuote();
    const ownReceipt = receipt !== null && this.charge.ownReceiptAsked(receipt);
    // A previous price is display only. Charge and Cash still need the current quote.
    const previous =
      (!partItems || quote?.refusal == null) &&
      itemsUnpriced &&
      request !== null &&
      this.charge.lastItemsQuote?.request.context === request.context
        ? this.charge.lastItemsQuote
        : null;
    const shownCard = checked ?? previous?.preview;
    const shownCash = cashChecked ?? previous?.cash;
    const base = shownCard?.applied ?? shownCash?.applied ?? this.opts.quietAmount();
    const card = this.charge.readerCard;
    const tip = shownCardTip(this.charge.tipsOnCard, shownCard?.tip, this.opts.cardTip());
    const includingTip = (value: string) => (tip === null ? value : moneyPlus(value, tip));
    const replacement =
      this.pay.replacePending && !this.opts.owing() && this.opts.chosenWay() === "whole"
        ? this.pay.balance?.payments.find((p) => p.canChoose)
        : undefined;
    const replace = (method: "cash" | "manual" | "card") => {
      void this.pay.replacePending!(replacement!.submissionId, (balance) => {
        void this.pay.updateComplete.then(() => {
          if (
            !this.pay.isConnected ||
            this.pay.balance !== balance ||
            !this.opts.owing() ||
            !this.opts.active() ||
            busy
          )
            return;
          if (method !== "card") return this.opts.quietMethod(method);
          this.opts.setMethod("card");
          this.charge.chargeReplacement(includingTip(replacement!.applied));
        });
      });
    };
    const amount = replacement
      ? this.opts.money(includingTip(replacement.applied))
      : shownCard?.charged != null
        ? this.opts.money(shownCard.charged)
        : base === null
          ? ""
          : this.opts.money(includingTip(base));
    const checks = this.charge.ownErrors("card");
    if (!this.opts.quietTip()) checks.delete("cardTip");
    const checkEntry =
      !this.opts.feedback().attempted &&
      this.opts.owing() &&
      (checks.has("amount") || checks.has("cardTip"));
    const checkCash = checkEntry && checks.has("amount");
    const own = this.opts.feedback().visible(checks);
    const errors = this.opts.messages().fieldErrors(own);
    const manual = this.charge.canKeyCard;
    const sharePay = this.opts.sharePay();
    const pendingFirst = !sharePay && cardInProgress(this.pay.balance);
    const reviewQuote = partItems ? (checked ?? cashChecked ?? undefined) : undefined;
    const reviewUnpriced = partItems && reviewQuote?.itemsBill === undefined;
    const pickedCount = pickedDishCount(reviewedPicks(this.pay.lines, this.opts.picks()));
    const removeTip = tip !== null && (partItems || !this.opts.quietTip());
    const quoted = checked != null || cashChecked != null;
    const stillToPay = Number(this.opts.people().trim());
    const failedQuote = this.charge.failedQuotePanel(quote);
    const reading = failedQuote ?? this.balanceLoading();
    const feedback = failedQuote
      ? this.#late
      : this.opts.messages().fullScreenFeedback(this.#late, {
          way: !reviewingAmount,
          tip: this.opts.quietTip() && (!this.opts.itemsOnScreen() || reviewItems),
        });
    const warning = replacement
      ? fill(t("bill_pay.unanswered_card"), {
          amount: this.opts.money(moneyPlus(replacement.applied, replacement.tip)),
        })
      : "";
    const waiting = replacement ? undefined : heldRemainder(this.pay.balance);
    if (this.pay.foundBill && this.pay.taken?.pending && !waiting && !replacement)
      return quietPay({
        title: t("action.pay"),
        subtitle: this.pay.billName,
        back: this.pay.openingBack || t("action.back"),
        wrapBack: true,
        close: () => this.opts.requestClose(),
        amount: this.opts.money(this.pay.taken.pending),
        body: html`${this.payments()}`,
        actions: this.#footLine(feedback || t("deferred_close.payment_unconfirmed")),
      });
    const useTip = this.tip.action(
      !!waiting || !!replacement || (this.pay.takesCash && cashChecked == null),
    );
    const online = waiting?.entry === "online" ? waiting : undefined;
    if (!online || busy) this.#explained = undefined;
    const chargeLabel = online ? this.opts.money(online.applied) : amount;
    const unavailable = online
      ? t("bill_pay.online_held")
      : waiting
        ? t("deferred_close.payment_unconfirmed")
        : "";
    const barred = waiting
      ? {
          unavailable,
          disabled: false,
          run: () => {
            this.#explained = online?.submissionId;
            this.opts.feedback().dismiss("refusal");
            this.pay.requestUpdate();
          },
        }
      : {};
    const held = this.charge.heldForEquipment(this.charge.cardOnReader("card"));
    const missing =
      card &&
      held &&
      this.pay.equipment !== null &&
      !this.pay.equipmentBusy &&
      !busy &&
      !waiting &&
      !replacement &&
      checked != null
        ? readerNotShown(this.pay.cardUnanswered || cardInProgress(this.pay.balance))
        : undefined;
    const line = html`${this.opts.warnings("message")}${this.#footLine((this.pay.readerMissing && missing) || feedback || warning || (online && this.#explained !== online.submissionId ? "" : unavailable))}`;
    const checkItems =
      emptyItems &&
      !this.opts.feedback().attempted &&
      this.pay.lines.some((line) => !owesNothing(line));
    const review = () => {
      if (busy) return;
      if (checkItems) {
        this.opts.feedback().press();
        void focusPaymentError(this.opts.feedback(), this.pay.shadowRoot!);
        return;
      }
      if (this.charge.openingQuote() !== quote || !quoted) return;
      this.opts.feedback().attempted = false;
      this.opts.setItemsReview(true);
      this.pay.payHistory?.enterPayChild("items-review");
      this.opts.setQuietTip(false);
      this.opts.askGuest();
      void this.opts.focusButton("wt-top-bar");
    };
    if (this.opts.itemsOnScreen() && !reviewItems)
      return quietPay({
        title: t("bill_pay.way_items"),
        subtitle: [
          this.pay.billName,
          this.pay.balance === null ? "" : this.opts.money(this.pay.balance.outstanding),
        ]
          .filter(Boolean)
          .join(" · "),
        back: t("action.pay"),
        wrapBack: true,
        close: () => this.opts.backFromChild("items"),
        body: html`<p class="items-question" ?data-invalid=${errors.has("lines")}>
            ${t("bill_pay.items_question")}<span class="required" aria-hidden="true">*</span>
          </p>
          ${reading} ${this.opts.notices(this.opts.held())}
          ${this.#wayFields(errors, itemsUnpriced)}`,
        actions: itemsContinue(
          pickedCount,
          base,
          busy || (emptyItems ? !checkItems : !quoted),
          review,
          line,
        ),
      });
    const choice = ownReceipt
      ? this.charge.ownReceiptChoice(receipt.applied, this.pay.receiptLanguage)
      : nothing;
    const loadingAmount =
      reading !== nothing &&
      !amount &&
      !failedQuote &&
      this.#readingBalance() &&
      !reviewItems &&
      !emptyItems;
    const showTip = !waiting && this.charge.tipsOnCard && (base !== null || items || loadingAmount);
    const tipBusy = loadingAmount || busy || itemsUnpriced || own.has("cardTip");
    // Where guests are asked, their tip stands on their own row of the list.
    const guestAsked = sharePay && this.opts.tipByCard();
    const change = () => this.opts.askGuest("change");
    const shareTip =
      showTip && guestAsked && tip !== null ? { amount: tip, busy: tipBusy, change } : undefined;
    const besideGuests = sharePay && ownReceipt && this.opts.landscape().matches;
    const beside =
      this.opts.landscape().matches && this.pay.delivery.visible && !this.pay.delivery.separate();
    return quietPay({
      belowAmount: besideGuests ? choice : beside ? this.#invoiceLine(null) : nothing,
      crowded: this.opts.payFit().crowded,
      title: partItems
        ? itemsTitle(pickedCount)
        : reviewItems
          ? t("bill_pay.way_whole")
          : sharePay
            ? shareTitle(this.opts.run(), stillToPay)
            : t("action.pay"),
      subtitle: this.pay.billName,
      back: reviewingAmount
        ? t("bill_pay.way_contribution")
        : reviewItems
          ? t("bill_pay.way_items")
          : sharePay
            ? t("bill_pay.share_back")
            : this.pay.openingBack || this.pay.tableName || t("action.back"),
      wrapBack: reviewingAmount || reviewItems || sharePay || this.pay.openingBack !== "",
      close: () => {
        if (reviewingAmount) this.opts.backFromChild("amount-review");
        else if (reviewItems) this.opts.backFromChild("items-review");
        else if (sharePay) this.opts.openSplit();
        else this.opts.requestClose();
      },
      equipment: devices(),
      above:
        sharePay || reviewItems || reviewingAmount
          ? nothing
          : this.opts.takeOffAction().list(this.pay.balance, busy),
      amount:
        waiting && this.pay.balance
          ? this.opts.money(this.pay.balance.reserved)
          : emptyItems
            ? this.opts.money("0.00")
            : reviewItems
              ? amount || undefined
              : loadingAmount
                ? reading
                : amount,
      amountMuted: emptyItems || previous !== null,
      breakdown: quietTipBreakdown({
        showTip: showTip && !guestAsked,
        amount: base === null ? "" : this.opts.money(base),
        wording: partItems
          ? "bill_pay.items_breakdown"
          : sharePay
            ? "bill_pay.quiet_breakdown_share"
            : "bill_pay.quiet_breakdown",
        tip: tip === null || base === null ? undefined : this.opts.money(tip),
        busy: tipBusy,
        expanded: this.opts.quietTip(),
        edit: () => {
          if (!removeTip) {
            this.opts.setQuietTip(!this.opts.quietTip());
            if (this.opts.quietTip()) this.opts.setSelectedAmount("cardTip");
          } else this.opts.dropTip();
        },
        remove: removeTip,
      }),
      shares:
        sharePay && base !== null && this.pay.balance !== null
          ? shareList(this.opts.run(), stillToPay, base, this.pay.balance.outstanding, shareTip)
          : undefined,
      body: html`${this.opts.notices(this.pay.checkPending && cardInProgress(this.pay.balance) ? (separateRow(this.pay) ?? nothing) : this.opts.held(), !this.opts.rowOpen())}
      ${
        this.opts.quietTip()
          ? partItems
            ? this.#cardTipField(errors)
            : this.#quietTipEditor(errors)
          : nothing
      }
      ${loadingAmount ? nothing : reading}
      ${pendingFirst ? this.payments(waiting?.submissionId) : nothing}
      ${
        waiting || sharePay || reviewItems || reviewingAmount
          ? nothing
          : quietWays(
              this.opts.chosenWay(),
              this.pay.itemsBarred,
              busy,
              replacement
                ? amount
                : this.pay.balance === null
                  ? undefined
                  : this.opts.money(includingTip(this.pay.balance.outstanding)),
              (way) => {
                if (way !== this.opts.chosenWay()) this.opts.run().end();
                if (way === "contribution" || (way === "share" && this.opts.splitsOnScreen())) {
                  const agreed = this.pay.tableTip.on(this.pay.balance?.workingOrderId);
                  if (this.pay.printedTableBill) this.opts.emit("pay-reopen", { way, agreed });
                  else this.pay.openPartPayment({ way });
                  return;
                }
                this.opts.chooseWay(way);
                if (way === "items") this.opts.feedback().attempted = false;
                this.opts.setItemsReview(false);
                if (way === "items" && this.opts.itemsOnScreen())
                  void this.opts.focusButton("wt-top-bar");
                this.opts.setOwnReceipt(null);
                this.opts.changedDraft();
              },
            )
      }
      ${reviewItems ? this.#wayFields(errors, reviewUnpriced, true, reviewQuote) : nothing}
      ${beside || (ownReceipt && this.opts.ownReceipt() && this.pay.ownInvoice) ? nothing : this.#invoiceLine(partItems ? receipt : null)}
      ${reviewItems || reviewingAmount ? nothing : this.#wayFields(errors, itemsUnpriced)}
      ${receipt === null || (partItems && !beside) ? nothing : itemsReceiptWarning(receipt, this.pay)}
      ${besideGuests ? nothing : choice}
      ${this.pay.deferredOffered.state === "off" ? this.#deferred() : nothing}
      ${pendingFirst ? nothing : sharePay && !holdsOtherPayments(this.pay.balance, this.opts.run()) ? pendingRows(this.pay, waiting?.submissionId) : this.payments(waiting?.submissionId)}
      ${!this.pay.takesCash && (card || manual) ? html`<p class="muted cash-at-till">${t("tender.cash_at_till")}</p>` : nothing}
      ${card || manual || this.pay.takesCash || useTip ? nothing : html`<p role="status">${t("bill_pay.no_method")}</p>`}`,
      actions: quietTenderActions(chargeLabel, busy, this.opts.landscape().matches, {
        offline:
          this.pay.boxOffline || (failedQuote !== null && quote?.refusal?.unreachable === true),
        message: line,
        tip: useTip,
        defer: this.pay.deferredOffered.state === "offered" ? this.#deferred(true) : nothing,
        card:
          waiting?.entry === "reader" && this.pay.checkPending
            ? {
                checkAgain: true,
                retry: false,
                run: runPendingCheck(() => this.pay.checkPending!(waiting.submissionId)),
              }
            : !card
              ? undefined
              : {
                  retry: this.opts.shownRefusal()?.code === "declined",
                  disabled:
                    this.pay.delivery.blocked ||
                    (!replacement && !checkEntry && checked == null) ||
                    (held && !missing),
                  unavailable: missing,
                  run: () => {
                    if (missing) {
                      this.pay.readerMissing = true;
                      return;
                    }
                    this.pay.delivery.proceed(this.charge, (saved) => {
                      if (replacement) return replace("card");
                      if (checkEntry) return this.opts.feedback().refuse(this.pay.renderRoot);
                      this.opts.setMethod("card");
                      if (saved && checked?.charged != null)
                        this.charge.chargeReplacement(checked.charged);
                      else void this.charge.continue();
                    });
                  },
                  ...barred,
                },
        cash: !this.pay.takesCash
          ? undefined
          : {
              primary: !waiting && !card && !this.pay.takesManualCard,
              disabled:
                this.pay.delivery.blocked || (!replacement && !checkCash && cashChecked == null),
              run: () =>
                this.pay.delivery.proceed(this.charge, () =>
                  replacement
                    ? replace("cash")
                    : checkCash
                      ? this.opts.feedback().refuse(this.pay.renderRoot)
                      : this.opts.quietMethod("cash"),
                ),
              ...barred,
            },
        manual: !manual
          ? undefined
          : {
              primary: !waiting && !card && this.pay.takesManualCard,
              disabled:
                this.pay.delivery.blocked ||
                own.size > 0 ||
                (!replacement && !this.charge.canAsk()) ||
                (reviewItems && !quoted) ||
                (this.pay.ownReceiptOffered &&
                  this.opts.chosenWay() !== "whole" &&
                  receipt === null),
              run: () =>
                this.pay.delivery.proceed(this.charge, () =>
                  replacement
                    ? replace("manual")
                    : checkEntry
                      ? this.opts.feedback().refuse(this.pay.renderRoot)
                      : this.opts.quietMethod("manual"),
                ),
              ...barred,
            },
      }),
    });
  }

  get #earlierCard() {
    return this.pay.notice?.tone === "refusal" || this.#late ? "" : this.pay.failedCardWarning;
  }

  #footLine(message: string): TemplateResult {
    return footLine(message || this.#earlierCard || "", recoveryLink(this.opts.shownRefusal()));
  }

  #amountPay(): TemplateResult {
    return amountPay(this.pay, this.opts.feedback(), {
      value: this.opts.typedAmountValue(),
      ownReceipt: this.opts.ownReceipt(),
      decline: this.pay.notice?.lateDecline ? this.pay.notice.message : this.#late,
      notices: html`${this.balanceLoading()}${this.opts.notices(this.opts.held())}${payCaptureWarning(this.pay.itemCapture ?? this.pay.balance?.captureWarning)}${this.pay.notice?.lateDecline ? nothing : payRefusal(this.pay.notice)}`,
      feedback: this.#footLine(this.opts.messages().bottom()),
      back: () => this.opts.backFromChild("amount"),
      type: (value) => {
        this.pay.delivery.clear();
        this.opts.setTypedAmountValue(value);
        this.opts.changedDraft();
        this.opts.changed("amount");
      },
      receipt: (own) => this.opts.setOwnReceipt(own),
      review: () => {
        this.opts.feedback().attempted = false;
        if (this.pay.unpaidPark) {
          this.#parkedReceipt = this.opts.ownReceipt();
          this.opts.chooseWay("contribution");
        }
        this.opts.reviewAmount();
        if (this.pay.unpaidPark) {
          // Going Back takes time, and a second press meanwhile would go back again and close Pay.
          this.pay.leavePayChild("amount");
          (this.pay.payHistory ?? this.pay.qrHistory)?.retirePayChild("amount", "pay");
          return;
        }
        this.pay.payHistory?.enterPayChild("amount-review");
        void this.opts.focusButton("wt-top-bar");
      },
    });
  }

  payments(checkedElsewhere?: string): TemplateResult | typeof nothing {
    return paymentsList({
      refundActions: this.pay.refundActions,
      checkedElsewhere,
      cancelOnline: this.pay.cancelOnline,
      checkPending: this.pay.checkPending,
      countPending: this.pay.countPending,
      balance: this.pay.balance,
      showHeading: !this.pay.paymentsOnly,
      refunded: this.pay.paymentsOnly ? this.pay.refunded : null,
      busy: this.pay.busy,
      emit: (type, detail) => this.opts.emit(type, detail),
    });
  }

  #radio(
    name: string,
    value: string,
    label: string,
    checked: boolean,
    pick: () => void,
    disabled = false,
    describedBy?: string,
  ): TemplateResult {
    const picked = () => {
      if (!this.pay.isConnected || !this.opts.active() || this.pay.busy) return;
      pick();
      this.opts.changedDraft();
    };
    return payRadio({ name, value, label, checked, disabled, describedBy, pick: picked });
  }

  #enter(selector: string, event?: KeyboardEvent): void {
    if (selector === "[data-pay-continue]" && this.opts.opening() && !this.opts.quietEntry())
      return;
    const button = this.pay.renderRoot.querySelector<HTMLElement>(selector);
    if (event) submitOnEnter(event, button);
    else pressIfEnabled(button);
  }

  #padAmount(): PayAmountName | null {
    const tender = this.#tenderAmount();
    return this.opts.chosenWay() === "contribution" &&
      (this.opts.selectedAmount() ?? "amount") !== tender
      ? "amount"
      : tender;
  }

  #tenderAmount(): PayAmountName | null {
    if (this.opts.opening() && !this.opts.quietEntry())
      return this.opts.quietTip() ? "cardTip" : null;
    if (this.pay.handheld && this.charge.methods().length === 0) return null;
    if (this.opts.method() === "cash") return "tendered";
    return this.pay.tipsEnabled ? "cardTip" : null;
  }

  #input(
    name: PayAmountName | "people" | "externalRef",
    label: string,
    value: string,
    set: (value: string) => void,
    opts: { required?: boolean; error?: string; submit: string },
  ): TemplateResult {
    return payInput({
      name,
      label,
      value,
      ...opts,
      disabled: this.pay.busy || this.pay.confirmationLocked,
      selected: name === this.#padAmount(),
      compact: this.opts.compactKeys().matches,
      select: (name) => this.opts.setSelectedAmount(name),
      change: (value) => {
        if (
          !this.pay.isConnected ||
          !this.opts.active() ||
          this.pay.busy ||
          this.pay.confirmationLocked
        )
          return;
        set(value);
        this.opts.changedDraft();
        if (name !== "externalRef") this.opts.changed(name);
      },
      keydown: (event) => this.#enter(opts.submit, event),
      enter: () => this.#enter(opts.submit),
    });
  }

  get #late(): string {
    return this.opts.feedback().shows("late") ? lateCardRefusal(this.pay) : "";
  }

  form(): SheetView {
    const own = this.opts.feedback().visible(this.charge.ownErrors());
    const errors = this.opts.messages().fieldErrors(own);
    const methods = this.charge.methods();
    const offered = !this.pay.handheld || methods.length > 0;
    return billPayForm({
      busy: this.pay.busy,
      balanceUnread: this.pay.balance === null,
      itemsBarred: this.pay.itemsBarred,
      scope: this.charge.scope(),
      deferred: this.#deferred(),
      wayFields: this.#wayFields(errors),
      methodFields: this.#methodFields(errors, methods, offered),
      secondCard: this.opts.askingSecondCard() ? this.charge.secondCard() : nothing,
      notice: methods.length === 0 ? payNotice(this.pay.notice) : nothing,
      recovery: recoveryLink(this.opts.shownRefusal()),
      bottom:
        this.opts.messages().entryFeedback(offered, this.pay.tipsEnabled) ||
        this.#late ||
        this.#earlierCard ||
        "",
      disabled:
        this.pay.busy ||
        this.pay.boxOffline ||
        own.size > 0 ||
        this.opts.askingSecondCard() ||
        !this.charge.canAsk() ||
        this.charge.heldForEquipment(this.charge.cardOnReader(this.opts.method())),
      wayRadio: (way, label, disabled, reason) => {
        const pick = () => {
          if (way === "contribution" && this.pay.unpaidPark) return;
          if (way !== this.opts.chosenWay()) this.opts.run().end();
          if (way === "share" && this.opts.splitsOnScreen()) return this.opts.openSplit();
          this.opts.chooseWay(way);
        };
        return this.#radio(
          "way",
          way,
          label,
          this.opts.chosenWay() === way,
          pick,
          disabled,
          reason,
        );
      },
      amountClicked: () => {
        if (this.pay.unpaidPark && !this.pay.busy) {
          this.#parkedReceipt = this.opts.ownReceipt();
          this.opts.openParkedAmount();
        }
      },
      shareClicked: () => {
        if (this.opts.splitsOnScreen() && this.opts.chosenWay() === "share") this.opts.openSplit();
      },
      close: () => this.opts.requestClose(),
      proceed: () => void this.charge.continue(),
    });
  }

  #deferred(link = false): TemplateResult | typeof nothing {
    return deferredButton(
      this.pay,
      this.opts.chosenWay(),
      () => {
        if (this.pay.isConnected && this.opts.active() && !this.pay.busy)
          this.pay.delivery.proceed(this.charge, () => this.opts.emit("bill-pay-deferred"));
      },
      link,
    );
  }

  #wayFields(
    errors: ReadonlyMap<Field, string>,
    itemsUnpriced = false,
    review = false,
    quote?: AllocationPreview,
  ): TemplateResult | typeof nothing {
    switch (this.opts.chosenWay()) {
      case "whole":
        return nothing;
      case "items":
        return itemsField({
          lines: this.pay.lines,
          picks: this.opts.picks(),
          error: errors.get("lines"),
          busy: this.pay.busy,
          unpriced: itemsUnpriced,
          wholeFirst: this.opts.itemsOnScreen(),
          review,
          quote,
          courseNames: review
            ? Object.fromEntries(this.pay.courses.map(({ id, name }) => [id, name]))
            : {},
          change: (picks) => {
            if (!this.pay.isConnected || !this.opts.active() || this.pay.busy) return;
            this.opts.setPicks(picks);
            this.opts.changedDraft();
            this.opts.changed("lines");
          },
        });
      case "contribution":
        if (this.pay.unpaidPark) return nothing;
        return this.#input(
          "amount",
          t("bill_pay.amount"),
          this.opts.typedAmountValue(),
          (value) => this.opts.setTypedAmountValue(value),
          { required: true, error: errors.get("amount"), submit: "[data-pay-continue]" },
        );
      case "share":
        if (this.opts.splitsOnScreen()) return nothing;
        return this.#input(
          "people",
          t("bill_pay.people"),
          this.opts.people(),
          (value) => {
            this.opts.setPeople(value);
            this.opts.run().end();
          },
          { required: true, error: errors.get("people"), submit: "[data-pay-continue]" },
        );
    }
  }

  #methodFields(errors: ReadonlyMap<Field, string>, methods: Method[], offered: boolean) {
    return html`<fieldset class="choice" data-pay-method ?disabled=${this.pay.busy}>
        <legend>${t("bill_pay.method")}</legend>
        ${payMethodChoices(this.pay, methods, (method, label) =>
          this.#radio("method", method, label, this.opts.method() === method, () => {
            this.opts.setMethod(method);
          }),
        )}
      </fieldset>
      ${offered ? this.#entryFields(errors) : nothing}
      ${offered ? this.opts.equipmentRow(this.opts.method() === "card") : nothing}`;
  }

  #entryFields(errors: ReadonlyMap<Field, string>): TemplateResult {
    return this.opts.method() === "cash"
      ? this.#input(
          "tendered",
          t("bill_pay.tendered"),
          this.opts.tendered(),
          (value) => this.opts.setTendered(value),
          {
            required: true,
            error: errors.get("tendered"),
            submit: "[data-pay-continue]",
          },
        )
      : html`${this.pay.tipsEnabled ? this.#cardTipField(errors) : nothing}
        ${this.charge.keyed(this.opts.method()) ? this.#manualCardFields() : nothing}`;
  }

  #quietTipEditor(errors: ReadonlyMap<Field, string>): TemplateResult {
    return payTipEditor(
      this.#cardTipField(errors),
      this.pay.busy || this.opts.cardTip() === "",
      () => {
        this.opts.dropTip();
        this.pay.renderRoot.querySelector<HTMLElement>("[data-quiet-pay-tip]")?.focus();
      },
    );
  }

  #cardTipField(errors: ReadonlyMap<Field, string>): TemplateResult {
    return this.#input(
      "cardTip",
      t("bill_pay.card_tip"),
      this.opts.cardTip(),
      (value) => {
        this.opts.guests().waiterTip(this.opts.chosenWay() === "whole");
        this.opts.setCardTip(value);
      },
      { error: errors.get("cardTip"), submit: "[data-pay-continue]" },
    );
  }

  #manualCardFields(): TemplateResult {
    return html`${this.#input(
      "externalRef",
      t("tender.card_ref"),
      this.opts.externalRef(),
      (value) => this.opts.setExternalRef(value),
      { submit: "[data-pay-continue]" },
    )}${outsideCardFields(
      this.opts.outside(),
      (value) => {
        this.opts.setOutside(value);
        this.opts.changedDraft();
      },
      this.pay.sumUpConnected,
      this.pay.busy || this.pay.confirmationLocked,
    )}`;
  }

  #invoiceLine(receipt: AllocationPreview | null) {
    if (this.opts.sharePay())
      return this.pay.delivery.separate()
        ? nothing
        : html`${this.pay.delivery.render()}${this.pay.delivery.invoiceChoice()}`;
    const items = this.opts.chosenWay() === "items" && this.charge.choice().kind !== "whole";
    const warning = receipt === null ? nothing : itemsReceiptWarning(receipt, this.pay);
    return html`${this.pay.delivery.separate() ? nothing : this.pay.delivery.render()}${renderPayInvoiceChoice(items, this.pay, warning, (name) => this.opts.emit(name))}`;
  }
}
