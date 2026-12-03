import { billPayDialogStyles } from "./bill-pay-dialog-styles.js";
import {
  itemsField,
  itemsPayStyles,
  itemsContinue,
  itemsTitle,
  pickedDishCount,
  pickableUnits,
  shownPickQuantity,
} from "./items-pay.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import type { TablePayQuote, TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { PaymentSlipAction } from "./pay-equipment.js";
import { partPaidScreen, partPaidStyles } from "./part-paid.js";
import { paymentTaken, uncertainPayment } from "./payment-taken.js";
import {
  outsideCardFields,
  outsideCardValues,
  outsideCardStyles,
  outsideCardSummary,
} from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { choiceRowStyles } from "./choice-styles.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import {
  quietPay,
  quietPayStyles,
  quietTenderActions,
  quietTipBreakdown,
  quietWays,
} from "./quiet-pay.js";
import { payDeviceSheet, showPayDeviceSheet } from "./pay-device-sheet.js";
import type { SheetInvoicePrinter } from "./device-sheet.js";
import { helpAnchorStyles, helpBadge } from "./help-badge.js";
import { recoveryLink } from "./recovery-refusal.js";
import type { PayInvoice } from "./pay-invoice-line.js";
import { renderPayInvoiceChoice } from "./pay-items-invoice-line.js";
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { compareDecimal, decimal, equalShare, formatMoney, type Decimal } from "@waitron/shared";
import {
  baseStyles,
  FormFeedback,
  bottomMessage,
  submitOnEnter,
  leaveCoordinatorFor,
  type WtButton,
  type WtDialog,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtShareList,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import {
  payNotice,
  payNoticeStyles,
  payScanView,
  readerButtonLabel,
  type SheetView,
} from "./pay-equipment.js";
import {
  cardWaitingStyles,
  cardWaitingView,
  readerStopControl,
  readerStopPending,
  sentCard,
  type BillReaderStopStatus,
  type ReaderStopControl,
  type SentCard,
} from "./card-waiting.js";
import type { PayNotice } from "./pay-equipment.js";
import { trackDialog } from "./track-dialog.js";
import { nextShareLabel } from "./next-share-label.js";
import { PEOPLE, SplitOpening, focusPayWay, splitEquallyScreen } from "./split-equally-pay.js";
import type { TablePayHistory } from "./split-equally-pay.js";
import { paymentsList } from "./bill-payments-list.js";
import { holdsOtherPayments, shareGivenBack, shareList, shareTitle } from "./share-pay.js";
import { sharePaidScreen, sharePaidStyles, type PaidContinuation } from "./share-paid.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { CapabilityFlag } from "../layout.js";
import type { AllocationPreview, BillBalance } from "../api/payments-api.js";
import type { DeviceEquipment, EquipmentRole } from "../api/device-session-api.js";
import {
  BILL_PAY_WAYS,
  cashShort,
  moneyPlus,
  typedAmount,
  typedMoney,
  amountKey,
} from "../state/bill-payment.js";
import type { CardEntry, PayChoice, PayMethod } from "../state/bill-payment.js";
import type { DeferredOffer } from "../state/deferred-close.js";
import { portionGroups } from "../state/portion-groups.js";
import { overpaidOf } from "../state/bill-state.js";
import { ShareRun } from "../state/share-run.js";
import { itemsChoiceOf, paysOnNewBill, type PayItemsInvoice } from "../state/pay-for-items.js";
import {
  heldForEquipment,
  payPrinterOf,
  payRowWantsOpen,
  readyPayReader,
  type FixedReader,
  type PayPrinter,
} from "../state/pay-equipment.js";
import type { CardProvider } from "./tender-pay.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import {
  cashPay,
  cashPayStyles,
  cashRows,
  cashLeftOf,
  cashTipAsked,
  cashTipChoice,
  SidewaysTipReveal,
  cashTipFor,
  offersTipFromChange,
  tipOf,
  changeAndTip,
  tipDraftOwner,
  tipErrors,
  withCashTip,
  type Cash,
  type CashLeft,
  type CashPay,
  type TipDraft,
  type TipMode,
} from "./cash-pay.js";
import { refusalField, type Field, type Method } from "./bill-pay-refusal-field.js";
import { refundedText, type RefundNotice } from "./refund-notice.js";
export type { RefundNotice } from "./refund-notice.js";

export type { PayRefusal } from "./pay-refusal.js";

export type PayWay = PayChoice["kind"];
/** A dish of the bill as the dialog offers it. */
export interface PayLine {
  lineNo: number;
  lineId: string;
  name: string;
  /** Its quantity as shown. */
  quantity: string;
  /** The dish with its extras. */
  total: string;
  /** One unit's price when the dish can be paid for a unit at a time; null when only whole. */
  unitTotal: string | null;
  portionKey?: string;
}

/** What the operator asks the server to allocate: the choice, how it is paid, and for a card how it
 * is charged. */
export interface PayRequest {
  choice: PayChoice;
  pay: PayMethod;
  card?: CardEntry;
}

/** `bill-pay-confirm`'s detail: on a handheld, a reader card names the reader to charge. */
export type BillPayConfirmDetail = {
  readerId?: string;
  ownReceipt?: true;
  quote?: TablePayQuote;
};

/** The payment just taken: the change it handed back, null for a card; for a card still at the
 * reader, the amount it holds on the bill; on a handheld, for a card charged on a reader, the
 * reader it was sent to and what it charged. `settled` marks a card the payment form's balance
 * already includes. */
export interface PayTaken {
  change: string | null;
  /** The payment taken, when the answer names it. */
  paymentId?: string;
  slipPaymentId?: string;
  /** The bill holding `slipPaymentId` when it is not the dialog's: Pay for items' new bill. */
  slipBillId?: string;
  pending?: string;
  settled?: true;
  reader?: string;
  charged?: string;
}

interface PaymentDraft {
  way: PayWay;
  picks: [number, number][];
  amount: string;
  people: string;
  method: Method;
  tendered: string;
  cardTip: string;
  externalRef: string;
  outside: OutsideCardDetails;
  simulationOutcome: "captured" | "declined" | "attempting";
}
function quoteKeyOf(request: TablePayQuoteRequest | null): string {
  return request === null ? "" : JSON.stringify(request);
}

/**
 * Takes part of a bill: chosen items, an amount, or an equal share among the people still to pay,
 * in cash, or by card on the device's reader or keyed by hand. Each way shows what it covers
 * before it acts; the confirmation shows the server's allocation (what the bill takes, the change
 * or the card's charge, the tip) before anything is taken. It holds no request of its own: the app answers `bill-pay-preview`
 * with {@link asked} and {@link preview}, a refusal with {@link refusal}, and a payment taken with
 * {@link taken} and the bill's new {@link balance}.
 */
@customElement("till-bill-pay-dialog")
export class TillBillPayDialog extends LitElement {
  static override styles = [
    baseStyles,
    choiceRowStyles,
    quietPayStyles,
    itemsPayStyles,
    outsideCardStyles,
    helpAnchorStyles,
    payNoticeStyles,
    cardWaitingStyles,
    billPayDialogStyles,
    dockedPayPanelStyles,
    sharePaidStyles,
    partPaidStyles,
    cashPayStyles,
  ];

  @property({ attribute: false }) panelInset = 0;

  /** The bill's total, received, reserved and outstanding; null while it is being read. */
  @property({ attribute: false }) balance: BillBalance | null = null;
  /** The box offers this till "Check the time": a clock refusal points at it. */
  @property({ attribute: false }) checkTimeOffered = false;
  /** The bill's dishes. */
  @property({ attribute: false }) lines: PayLine[] = [];
  /** The way the dialog opens on; unset, Whole bill. */
  @property() way?: PayWay;
  /** A contribution's starting amount. */
  @property() amount = "";
  /** What the last `bill-pay-preview` asked; with {@link preview}, the dialog asks for
   * confirmation. */
  @property({ attribute: false }) asked: PayRequest | null = null;
  @property({ attribute: false }) preview: AllocationPreview | null = null;
  @property() quoteContext = "";
  @property({ attribute: false }) checkedQuote: TablePayQuote | null = null;
  @property({ attribute: false }) refusal: PayRefusal | null = null;
  /** Set after each payment taken: the dialog says so and starts its form again. */
  @property({ attribute: false }) taken: PayTaken | null = null;
  /** Set after each refund made from the bill's payments list. */
  @property({ attribute: false }) refunded: RefundNotice | null = null;
  @property({ type: Boolean }) showsRefundAcknowledgment = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) readerPaymentInFlight = false;
  @property({ type: Boolean }) sumUpConnected = false;
  @property({ attribute: false }) readerStop: BillReaderStopStatus | null = null;
  @property({ attribute: false }) readerStopRefusal: PayRefusal | null = null;
  @property({ attribute: false }) paymentSlip?: PaymentSlipAction;
  /** The bill has no invoice and is set for a simplified one, so a part payment may have its own. */
  @property({ type: Boolean }) ownReceiptOffered = false;
  /** Pay offers Full invoice instead, or shows {@link invoice} once one is saved. */
  @property({ type: Boolean }) invoiceChoiceOffered = false;
  @property({ attribute: false }) invoice: PayInvoice | null = null;
  /** Pay for items' choice where the box says the items start as a full invoice; null elsewhere. */
  @property({ attribute: false }) itemsInvoice: PayItemsInvoice | null = null;
  /** The customer a printed bill's full invoice names; null for a receipt or a bill not printed. */
  @property({ attribute: false }) printedCustomer: string | null = null;
  /** The language the bill prints in, while the venue offers more than one. */
  @property({ attribute: false }) receiptLanguage: string | null = null;
  /** The answer to the own-receipt question; null while unanswered. */
  @state() private ownReceipt: boolean | null = null;
  @property({ type: Boolean }) confirmationLocked = false;
  /** Why Items is shown disabled, under the choices; null while it is offered. */
  @property({ attribute: false }) itemsBarred: StringKey | null = null;
  /** A Counter bill with no receipt; read with a `placed` balance. */
  @property({ type: Boolean }) sentWithoutReceipt = false;
  /** A Counter order: an equal share asks for the people still to pay as a typed count, where a
   * table's Pay opens Split equally. */
  @property({ type: Boolean }) counter = false;
  /** The printed bill this window paid from was credited, as the till words it; null if not. */
  @property({ attribute: false }) credited: string | null = null;
  /** Whether the venue takes tips; without them the dialog asks for and offers none. The app sets
   * it from the till's setup. */
  @property({ type: Boolean }) tipsEnabled = true;
  /** The provider of this device's card reader, which a card is charged on; `none` takes a card on
   * a separate terminal, keyed by hand. */
  @property() cardReader: CardProvider = "none";
  /** False on a device whose profile does not take cash: card is the only method, with a line
   * saying where to take cash. */
  @property({ type: Boolean }) takesCash = true;
  /** The party's count, which Split equally starts from; null when there is none. */
  @property({ attribute: false }) receiptGuests: number | null = null;
  /** A handheld offers Whole bill, and a card on a separate terminal as a method of its own. */
  @property({ type: Boolean }) handheld = false;
  /** What a sticker's tap or scan did, shown in Pay or its device sheet. */
  @property({ attribute: false }) notice: PayNotice | null = null;
  /** On a handheld, whether the profile takes a card on a reader, whether or not one is held. */
  @property({ type: Boolean }) takesReaderCard = false;
  /** On a handheld, whether the profile takes a card keyed on a separate terminal. */
  @property({ type: Boolean }) takesManualCard = false;
  /** On a handheld, the table the title names. */
  @property() tableName = "";
  @property({ attribute: false }) openingBack = "";
  @property({ type: Boolean }) quiet = false;
  @property() billName = "";
  /** The inputs of the device sheet, or of a handheld's reader and printer row. */
  @property({ attribute: false }) equipment: DeviceEquipment | null = null;
  @property({ attribute: false }) equipmentSaving: { role: EquipmentRole; id: string } | null =
    null;
  @property({ attribute: false }) equipmentErrors: Partial<Record<EquipmentRole, string>> = {};
  @property({ attribute: false }) invoicePrinter: SheetInvoicePrinter | null = null;
  @property({ attribute: false }) readerReason: string | null = null;
  @property({ attribute: false }) readerHint: string | null = null;
  @property({ type: Boolean }) canScan = false;
  @property({ attribute: false }) nfcPermission: PermissionState | null = null;
  @property({ type: Boolean }) nfcUnavailable = false;
  @property({ attribute: false }) capabilities: readonly CapabilityFlag[] = [];
  /** An equipment change is out: nothing is taken until it is answered. */
  @property({ type: Boolean }) equipmentBusy = false;
  @property({ attribute: false }) fixedReader: FixedReader | null = null;
  /** The phone is picking up a reader by itself; the row does not open for the missing reader
   * until that pick has answered. */
  @property({ type: Boolean }) autoPicking = false;
  @property({ attribute: false }) deferredOffered: DeferredOffer = { state: "hidden" };

  @state() private chosenWay: PayWay = "whole";
  @state() private itemsReview = false;
  @state() private picks = new Map<number, number>();
  @state() private typedAmountValue = "";
  @state() private people = "";
  @state() private method: Method = "cash";
  @state() private tendered = "";
  @state() private cashTyped = false;
  #cashDue: string | null = null;
  #cashLeft: CashLeft | null = null;
  #cashPressed = false;
  #methodBeforeCash: Method = "cash";
  #keyRead = false;
  @state() private cardTip = "";
  @state() private externalRef = "";
  @state() private outside: OutsideCardDetails = {};
  @state() private tipMode: TipMode = "none";
  @state() private tipAmount = "";
  readonly #feedback = new FormFeedback(this);
  readonly #landscape = new MediaQueryController(this, LANDSCAPE_PHONE);
  readonly #tipReveal = new SidewaysTipReveal();
  @state() private tipAttempted = false;
  @state() private tipKeyed = false;
  @state() private simulationOutcome: "captured" | "declined" | "attempting" = "captured";
  get #shownRefusal(): PayRefusal | null {
    return this.#feedback.shows("refusal")
      ? (this.refusal ??
          (this.#opening && !this.quietEntry ? (this.#openingQuote()?.refusal ?? null) : null))
      : null;
  }
  @state() private askingSecondCard = false;
  @state() private rowOpen = false;
  @state() private quietEntry = false;
  @state() private quietTip = false;
  #quoteKey = "";
  #quotedRequest: TablePayQuoteRequest | null = null;
  #lastItemsQuote: TablePayQuote | null = null;
  #quoteTimer?: ReturnType<typeof setTimeout>;
  /** The row's QR has put the camera in place of the body. */
  @state() private scanning = false;
  /** After a payment that leaves money owing: a handheld's sheet offers the next guest in place of
   * the form, and on a phone or a till a guest's equal share shows Paid. */
  @state() private nextOffered = false;
  @state() private splitShown: SplitOpening | null = null;
  @property({ attribute: false }) payHistory?: TablePayHistory;
  /** Back from Split equally shows the ways, the share still chosen. */
  @state() private shareWays = false;
  #rowWanted = false;
  #run = new ShareRun();
  /** The paying guest's row last brought into view, so a waiter's own scrolling is left alone. */
  #shownPaying = -1;
  /** The next guest's Pay was opened (`#takeNext`) since the payment last taken. */
  #leftTaken = false;
  /** The payment last taken paid for items, which wait for its card on a bill of their own. */
  #takenForItems = false;
  #receiptPrinterForTaken?: PayPrinter;

  #leave?: LeaveCoordinator;
  #entry?: DraftScope<PaymentDraft>;
  #entryBaseline?: PaymentDraft;
  readonly #tipId = {};
  #tip?: DraftScope<TipDraft>;
  #tipBaseline?: TipDraft;
  #active = true;
  /** On a handheld, the card payment out on a reader. */
  #sent: SentCard | null = null;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    this.isConnected &&
    this.#active &&
    !this.busy &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    clearTimeout(this.#quoteTimer);
    this.#quoteKey = "";
    this.#lastItemsQuote = null;
    this.#entry?.dispose();
    this.#tip?.dispose();
    this.#entry = undefined;
    this.#tip = undefined;
    this.#leave = undefined;
    this.#tipReveal.stop();
    super.disconnectedCallback();
  }

  #draft(): PaymentDraft {
    return {
      way: this.chosenWay,
      picks: [...this.picks],
      amount: this.typedAmountValue,
      people: this.people,
      method: this.method,
      tendered: this.tendered,
      cardTip: this.cardTip,
      externalRef: this.externalRef,
      outside: this.outside,
      simulationOutcome: this.simulationOutcome,
    };
  }

  #comparable(value: PaymentDraft): string {
    const choice =
      value.way === "whole"
        ? null
        : value.way === "items"
          ? [...value.picks].sort((a, b) => a[0] - b[0])
          : value.way === "contribution"
            ? amountKey(value.amount)
            : PEOPLE.test(value.people.trim())
              ? Number(value.people.trim())
              : { invalid: value.people };
    const pay =
      value.method === "cash"
        ? { tendered: amountKey(value.tendered) }
        : {
            tip: this.tipsEnabled ? amountKey(value.cardTip) : null,
            card: this.#keyed(value.method)
              ? {
                  reference: value.externalRef.trim(),
                  ...outsideCardValues(value.outside, this.sumUpConnected),
                }
              : { simulation: this.cardReader === "simulator" ? value.simulationOutcome : null },
          };
    return JSON.stringify({ way: value.way, choice, method: value.method, pay });
  }

  #restore(value: PaymentDraft): void {
    this.chosenWay = value.way;
    this.picks = new Map(value.picks);
    this.typedAmountValue = value.amount;
    this.people = value.people;
    this.method = value.method;
    this.tendered = value.tendered;
    this.cardTip = value.cardTip;
    this.externalRef = value.externalRef;
    this.outside = value.outside;
    this.simulationOutcome = value.simulationOutcome;
    this.#feedback.attempted = false;
  }

  #syncDrafts(): void {
    if (!this.isConnected || !this.#active) return;
    this.#leave ??= leaveCoordinatorFor(this);
    if (!this.#entry) {
      this.#entryBaseline ??= this.#draft();
      this.#entry = this.#leave?.register<PaymentDraft>({
        id: this,
        current: () => this.#draft(),
        snapshot: (value) => ({
          ...value,
          picks: value.picks.map(([line, units]) => [line, units]),
        }),
        equal: (a, b) => this.#comparable(a) === this.#comparable(b),
        restore: (value) => this.#restore(value),
      });
      this.#entry?.commit(this.#entryBaseline);
    }
    if (this.asked && this.preview && this.asked.pay.method === "cash") {
      if (!this.#tip) {
        this.#tipBaseline ??= { mode: this.tipMode, amount: this.tipAmount };
        this.#tip = this.#leave?.register(
          tipDraftOwner(
            this.#tipId,
            this,
            () => ({ mode: this.tipMode, amount: this.tipAmount }),
            (value) => {
              [this.tipMode, this.tipAmount, this.tipAttempted] = [value.mode, value.amount, false];
            },
          ),
        );
        this.#tip?.commit(this.#tipBaseline);
      }
    } else {
      this.#tip?.dispose();
      this.#tip = undefined;
      this.#tipBaseline = undefined;
    }
  }

  #changedDraft(): void {
    this.askingSecondCard = false;
    this.#entry?.changed();
    this.#tip?.changed();
  }

  #close(event?: Event): void {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.#active || this.busy) return;
    this.#active = false;
    this.#entry?.dispose();
    this.#tip?.dispose();
    this.#entry = undefined;
    this.#tip = undefined;
    this.#emit("bill-pay-close");
  }

  #requestClose(): void {
    if (!this.isConnected || !this.#active || this.busy) return;
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation");
  }

  #back(): void {
    if (!this.isConnected || !this.#active || this.busy || this.confirmationLocked) return;
    const proceed = () => {
      this.#tip?.dispose();
      this.#tip = undefined;
      this.#tipBaseline = undefined;
      this.#noTip();
      this.ownReceipt = null;
      this.#feedback.dismiss("refusal");
      this.#emit("bill-pay-edit");
    };
    if (this.#tip)
      void this.#leave!.request({ scopes: [this.#tipId], reason: "navigation", proceed });
    else proceed();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("way") || changed.has("handheld")) this.chosenWay = this.way ?? "whole";
    if (this.handheld) {
      const offered = this.#methods();
      if (changed.has("handheld") || !offered.includes(this.method))
        this.method = offered[0] ?? "card";
    } else if (changed.has("takesCash")) this.method = this.takesCash ? "cash" : "card";
    if (changed.has("amount")) this.typedAmountValue = this.amount;
    if (!this.quiet && changed.has("asked") && this.asked === null) this.ownReceipt = null;
    const reviewingItems = this.itemsReview;
    const billBefore = (changed.get("balance") as BillBalance | null | undefined)?.workingOrderId;
    if (
      billBefore !== undefined &&
      this.balance !== null &&
      billBefore !== this.balance.workingOrderId
    ) {
      // Another bill's dishes carry other ids and numbers, so a choice from the bill left is not
      // carried across, and nothing chosen there is marked missing here.
      this.picks = new Map();
      this.itemsReview = false;
      this.ownReceipt = null;
      this.#feedback.reset();
    }
    if (!this.busy && this.asked === null && !this.confirmationLocked) {
      // A line moved back from a failed Pay for items keeps its id but takes a new line number.
      const before = (changed.get("lines") as PayLine[] | undefined) ?? this.lines;
      const known = new Set(before.map((line) => line.lineNo));
      const unitsById = new Map(
        before.flatMap((line) => {
          const units = this.picks.get(line.lineNo);
          return units === undefined ? [] : [[line.lineId, units] as const];
        }),
      );
      const picks = new Map<number, number>();
      for (const line of this.lines) {
        const units = known.has(line.lineNo)
          ? this.picks.get(line.lineNo)
          : unitsById.get(line.lineId);
        if (units !== undefined) picks.set(line.lineNo, Math.min(units, pickableUnits(line)));
      }
      if (this.itemsReview && pickedDishCount(picks) < pickedDishCount(this.picks))
        this.itemsReview = false;
      this.picks = picks;
    }
    if (reviewingItems && !this.itemsReview && this.#opening && !this.busy) {
      this.#feedback.attempted = false;
      if (this.#cashScreen) this.#leaveCash();
      else this.quietEntry = false;
    }
    const cashQuote = this.#cashScreen ? this.#openingQuote() : null;
    const cashFigure = cashQuote?.preview ?? cashQuote?.cash;
    if (cashFigure != null) this.#cashDue = cashFigure.applied;
    this.#cashLeft = cashLeftOf(cashQuote, this.#cashLeft);
    if (changed.has("refusal")) {
      this.#feedback.newRefusal();
      // Quote again if Continue finds the cash short despite the screen's checked price.
      if (this.#cashScreen && cashShort(this.refusal) && cashQuote?.preview != null)
        this.#quoteKey = "";
      const shownPending = (changed.get("taken") as PayTaken | null | undefined)?.pending;
      if (
        (this.#run.cardInProgress || shownPending !== undefined) &&
        (this.refusal?.code === "declined" || this.refusal?.code === "payment_failed")
      )
        this.#endRun();
    }
    if (changed.has("taken") && this.taken?.settled === true)
      this.#run.received(changed.get("taken") as PayTaken, this.#printer());
    if (changed.has("taken") && this.taken !== null) {
      const asked = (changed.has("asked") ? changed.get("asked") : this.asked) as PayRequest | null;
      this.#takenForItems = asked?.choice.kind === "items";
      this.#receiptPrinterForTaken = this.#printer() ?? undefined;
      this.#accept(this.taken);
    }
    if (changed.has("refunded") && this.refunded !== null) {
      if (this.refunded.state === "completed") this.#endRun();
    }
    if (changed.has("balance") || changed.has("taken"))
      this.#run.recorded(this.balance?.payments ?? []);
    if (changed.has("balance") && shareGivenBack(this.balance, this.#run)) this.#shareLost();
    if (changed.has("balance") && !this.#owing()) this.nextOffered = false;
    const wanted = this.#rowWantsOpen();
    if (wanted && !this.#rowWanted) this.openEquipmentRow();
    this.#rowWanted = wanted;
    if (changed.has("busy") && !this.busy) [this.#sent, this.#cashPressed] = [null, false];
    if (changed.has("readerPaymentInFlight") && this.readerPaymentInFlight && this.#sent !== null)
      this.#sent.at = Date.now();
    if (changed.has("busy") && this.busy) {
      if (this.#entryBaseline) this.#entry?.commit(this.#entryBaseline);
      if (this.#tipBaseline) this.#tip?.commit(this.#tipBaseline);
    }
    this.#syncDrafts();
  }

  /** The app has put a refusal under one of the row's fields: the row, or on Pay the device
   * sheet, opens so it shows. */
  openEquipmentRow(): void {
    this.rowOpen = true;
    void this.updateComplete.then(() => showPayDeviceSheet(this.renderRoot));
  }

  paymentAccepted(): void {
    this.ownReceipt = null;
    this.#accept(null);
  }

  /** Whether the sheet still shows the payment last taken as it was answered: nothing has moved on
   * from it (`#takeNext`), and nothing changed in the form since. */
  get showsTaken(): boolean {
    return (
      this.taken !== null &&
      !this.#leftTaken &&
      (this.#entryBaseline === undefined ||
        this.#comparable(this.#draft()) === this.#comparable(this.#entryBaseline))
    );
  }

  /** A card in progress, shown as `taken`, ended after the sheet moved on. Charged, the run no
   * longer waits on it; not charged, the run loses that guest. */
  cardEnded(taken: PayTaken, charged: boolean): void {
    if (!this.#run.counts(taken)) return;
    this.requestUpdate();
    if (charged) return this.#run.received(taken, this.#printer());
    this.#shareLost();
  }

  /** A guest the run counted has not paid after all, so the run ends, and the count it lowered
   * goes only while no count field is on screen: under the next-guest sheet, on Split equally, or
   * on the share's Pay, which then opens Split equally to choose the guests again. */
  #shareLost(): void {
    const onSharePay = this.#onSharePay;
    if ((this.nextOffered || this.splitShown !== null || onSharePay) && this.#dropLoweredCount()) {
      this.#entryBaseline = { ...(this.#entryBaseline ?? this.#draft()), people: "" };
      this.#entry?.commit(this.#entryBaseline);
    }
    this.#run.end();
    if (!this.handheld) this.nextOffered = false;
    if (!onSharePay) return;
    this.quietEntry = false;
    this.#openSplit();
  }

  /** Only the `taken` that arrives counts toward the run of shares, so the app's own earlier call
   * counts nothing. */
  #accept(taken: PayTaken | null): void {
    this.#leftTaken = false;
    this.#startAgain();
    // A till follows no card left at the reader, so it could never uncount one later declined.
    if (taken !== null && (this.handheld || (this.#splitsOnScreen && taken.pending === undefined)))
      this.#offerNext(taken);
    else if (taken !== null) this.#run.end();
    this.#entryBaseline = this.#draft();
    this.#entry?.commit(this.#entryBaseline);
    this.#tip?.dispose();
    this.#tip = undefined;
    this.#tipBaseline = undefined;
  }

  /** The run of shares counts the one just paid, a card still in progress included, the form
   * holds one fewer, and the next guest is offered while money is owing (on a till, only while the
   * split has guests left). A card in progress that is then received was counted already. */
  #offerNext(taken: PayTaken): void {
    this.#run.taken(taken, this.#printer());
    if (!this.handheld && !(this.#owing() && this.#run.left > 0)) return this.#run.end();
    const left = this.#sharesLeft();
    if (left > 0) this.people = String(left);
    this.nextOffered = this.#owing();
  }

  #printer() {
    return this.equipment === null ? null : payPrinterOf(this.equipment);
  }

  #owing(): boolean {
    return (
      this.balance !== null && compareDecimal(decimal(this.balance.outstanding), decimal("0")) > 0
    );
  }

  /** A completed refund, or a card the run counted that was declined or failed, leaves a share
   * owing again, so the count the run lowered no longer holds. */
  #endRun(): void {
    this.#dropLoweredCount();
    this.#run.end();
    this.nextOffered = false;
  }

  /** Clears the count the run lowered, if the form still holds it. */
  #dropLoweredCount(): boolean {
    const left = this.#sharesLeft();
    if (left === 0 || this.people !== String(left)) return false;
    this.people = "";
    return true;
  }

  #sharesLeft(): number {
    return this.chosenWay === "share" ? this.#run.left : 0;
  }

  #startAgain(): void {
    this.splitShown = null;
    this.shareWays = false;
    this.ownReceipt = null;
    this.picks = new Map();
    this.typedAmountValue = "";
    this.people = "";
    this.tendered = "";
    this.cashTyped = false;
    this.cardTip = "";
    this.externalRef = "";
    this.outside = {};
    const refusalDismissed = this.#shownRefusal === null;
    this.#feedback.reset();
    if (refusalDismissed) this.#feedback.dismiss("refusal");
    this.#noTip();
  }

  /** No tip from the change: all of it is given back. */
  #noTip(): void {
    this.tipMode = "none";
    this.tipAmount = "";
    this.tipAttempted = false;
  }

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  #choice(): PayChoice {
    switch (this.chosenWay) {
      case "whole":
        return { kind: "whole" };
      case "items":
        return itemsChoiceOf(this.lines, this.picks, this.itemsInvoice?.invoice);
      case "contribution":
        return { kind: "contribution", amount: typedAmount(this.typedAmountValue)! };
      case "share":
        return { kind: "share", shareOf: Number(this.people.trim()) };
    }
  }

  #request(method = this.method): PayRequest {
    const choice = this.#choice();
    if (method === "cash") {
      const pay: CashPay = { method: "cash", tendered: typedAmount(this.tendered)! };
      return withCashTip({ choice, pay }, pay, this.#cashTip()?.addedTip);
    }
    const tip = this.tipsEnabled ? typedAmount(this.cardTip) : null;
    const pay: PayMethod = tip === null ? { method: "card" } : { method: "card", addedTip: tip };
    if (!this.#keyed(method)) return { choice, pay, card: this.#readerEntry() };
    const ref = this.externalRef.trim();
    return {
      choice,
      pay,
      card: {
        entry: "manual",
        ...(ref === "" ? {} : { externalRef: ref }),
        ...outsideCardValues(this.outside, this.sumUpConnected),
      },
    };
  }

  /** Whether a card method is keyed on a separate terminal: Other card machine on a handheld, and
   * a till's card when the till has no reader. */
  #keyed(method: Method): boolean {
    return method === "manual" || (!this.handheld && this.cardReader === "none");
  }

  /** The methods a handheld offers, in the order shown. */
  #methods(): Method[] {
    return [
      ...(this.takesReaderCard ? (["card"] as const) : []),
      ...(this.takesCash ? (["cash"] as const) : []),
      ...(this.takesManualCard ? (["manual"] as const) : []),
    ];
  }

  #canAsk(): boolean {
    if (this.chosenWay === "whole" && !this.#owing()) return false;
    if (this.chosenWay === "share" && this.#splitsOnScreen && !PEOPLE.test(this.people.trim()))
      return false;
    return !this.handheld || this.#methods().length > 0;
  }

  /** Pay with the device sheet names, when the payment is taken, the reader the sheet shows, and
   * sends no card on the reader while it shows none ready; a till's other Pay names no reader, so
   * the box charges the reader the till holds. */
  get #namesShownReader(): boolean {
    return this.handheld || this.quiet;
  }

  #cardOnReader(method: Method): boolean {
    return method === "card" && !this.#keyed(method);
  }

  #readyReader(): FixedReader | null {
    return readyPayReader(this.equipment, this.fixedReader);
  }

  /** A locked confirmation resends the original request, its reader included, so no equipment
   * holds it. */
  #heldForEquipment(onReader: boolean): boolean {
    if (this.confirmationLocked) return false;
    // A till's card on the reader stays pressable without a ready reader, so that pressing it can
    // open the sheet and say why (`#lacksShownReader`).
    return this.handheld ? heldForEquipment(onReader, this) : this.equipmentBusy;
  }

  /** A till's Pay with the sheet asked for a card on the reader while the sheet shows none ready:
   * nothing is sent, and the app shows why in the sheet, as it does for `reader.not_held`. */
  #lacksShownReader(onReader: boolean): boolean {
    if (!this.quiet || this.handheld || this.confirmationLocked) return false;
    if (!heldForEquipment(onReader, this)) return false;
    this.#emit("bill-pay-reader-missing");
    return true;
  }

  /** Pay's device sheet opens by itself only while Charge waits for a reader; a printer problem
   * marks its button instead. */
  #rowWantsOpen(): boolean {
    if (!this.handheld || this.autoPicking) return false;
    if (this.#opening)
      return this.takesReaderCard && this.equipment !== null && this.#readyReader() === null;
    return payRowWantsOpen(this.equipment, this.fixedReader);
  }

  #readerEntry(): CardEntry {
    if (this.cardReader === "simulator")
      return { entry: "reader", simulationOutcome: this.simulationOutcome };
    // Pay with the device sheet names its reader when the payment is taken (`bill-pay-confirm`).
    return { entry: "reader" };
  }

  #ownErrors(method = this.method): Map<Field, string> {
    const errors = new Map<Field, string>();
    if (this.chosenWay === "items" && this.picks.size === 0)
      errors.set("lines", t("bill_pay.items_required"));
    if (this.chosenWay === "contribution") {
      const amount = typedAmount(this.typedAmountValue);
      if (amount === null || compareDecimal(decimal(amount), decimal("0")) <= 0)
        errors.set("amount", t("bill_pay.amount_invalid"));
    }
    if (this.chosenWay === "share" && !PEOPLE.test(this.people.trim()))
      errors.set("people", t("bill_pay.people_invalid"));
    if (method === "cash") {
      const tendered = typedAmount(this.tendered);
      if (tendered === null || compareDecimal(decimal(tendered), decimal("0")) <= 0)
        errors.set("tendered", t("bill_pay.tendered_invalid"));
    } else if (
      this.tipsEnabled &&
      this.cardTip.trim() !== "" &&
      typedAmount(this.cardTip) === null
    ) {
      errors.set("cardTip", t("bill_pay.tip_invalid"));
    }
    return errors;
  }

  #refusalField(): Field | null {
    const field =
      this.#shownRefusal === null
        ? null
        : refusalField(this.#shownRefusal, this.method, this.chosenWay);
    return field === "people" && this.#splitsOnScreen ? null : field;
  }

  #refusalMessage(field: Field): string {
    return field === "tendered"
      ? t("bill_pay.tendered_short")
      : refusalText(this.#shownRefusal!, { checkTime: this.checkTimeOffered, billPayment: true });
  }

  #fieldErrors(own: ReadonlyMap<Field, string>): Map<Field, string> {
    const errors = new Map(own);
    const field = this.#refusalField();
    if (field !== null) errors.set(field, this.#refusalMessage(field));
    return errors;
  }

  /** The one message above the action: the generic one while a field is marked, then a refusal
   * that names no field, in its own words, or on the Cash screen (`onCash`) in that screen's. */
  #bottomMessage(fieldErrors: ReadonlyMap<Field, string>, onCash = false): string {
    const refusal = this.#shownRefusal;
    return bottomMessage(
      this.#feedback.message({}, new Set(fieldErrors.keys()), t("form.fix_fields")),
      this.#feedback.message(
        {
          refusal:
            refusal === null || this.#refusalField() !== null
              ? undefined
              : onCash && refusal.code === "bill.allocation_changed"
                ? t("bill_pay.cash_bill_changed")
                : refusalText(refusal, { checkTime: this.checkTimeOffered, billPayment: true }),
        },
        new Set(),
        t("form.fix_fields"),
      ),
    );
  }

  #changed(field: Field): void {
    if (field === "amount" || field === "people" || field === "lines") this.ownReceipt = null;
    if (this.#refusalField() === field) this.#feedback.dismiss("refusal");
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  async #continue(): Promise<void> {
    if (!this.isConnected || !this.#active || this.busy || !this.#canAsk()) return;
    const onReader = this.#cardOnReader(this.method);
    if (this.#heldForEquipment(onReader) || this.#lacksShownReader(onReader)) return;
    this.#feedback.press("refusal");
    if (this.#ownErrors().size > 0) {
      await this.#feedback.focus(this.shadowRoot!);
      return;
    }
    if (this.method !== "cash" && !this.confirmationLocked && this.#cardInProgress()) {
      this.askingSecondCard = true;
      await this.#focusButton("[data-pay-card-ask-take]");
      return;
    }
    this.#send();
  }

  async #focusButton(selector: string): Promise<void> {
    await this.updateComplete;
    const host = this.shadowRoot!.querySelector<WtButton>(selector);
    await host?.updateComplete;
    const button = host?.shadowRoot?.querySelector("wt-button") ?? host;
    await button?.updateComplete;
    button?.shadowRoot?.querySelector("button")?.focus();
  }

  async #backFromSecondCard(): Promise<void> {
    this.askingSecondCard = false;
    await this.#focusButton("[data-quiet-pay-card], [data-pay-continue]");
  }

  #cardInProgress(): boolean {
    return (this.balance?.payments ?? []).some(
      (payment) => payment.method === "card" && payment.state === "pending",
    );
  }

  #send(): void {
    this.askingSecondCard = false;
    if (!this.#cashScreen || this.#cashTip() === null) this.#noTip();
    this.#cashPressed = this.#opening && this.#cashTakes();
    if (this.#opening && (!this.quietEntry || this.#cashPressed)) {
      const quote = this.#openingQuote();
      if (quote?.preview != null) void this.#take(quote.request.asked, quote.preview, null, quote);
      return;
    }
    this.#emit("bill-pay-preview", this.#request());
  }

  #takeSecondCard(): void {
    if (!this.isConnected || !this.#active || this.busy || !this.askingSecondCard) return;
    this.#send();
  }

  #secondCardAsk(): TemplateResult {
    return html`<div class="tone" role="alert" data-pay-card-ask>
      <p class="tone-body">${t("bill_pay.card_in_progress_ask")}</p>
      <div class="ask-actions">
        <wt-button
          variant="secondary"
          data-pay-card-ask-back
          .disabled=${this.busy}
          @click=${() => void this.#backFromSecondCard()}
        >
          ${t("action.back")}
        </wt-button>
        <wt-button
          variant="primary"
          data-pay-card-ask-take
          .disabled=${this.busy}
          @click=${() => this.#takeSecondCard()}
        >
          ${t("bill_pay.card_in_progress_take")}
        </wt-button>
      </div>
    </div>`;
  }

  get #opening(): boolean {
    return (
      this.quiet &&
      overpaidOf(this.balance) === null &&
      !this.showsRefundAcknowledgment &&
      !this.scanning &&
      !this.nextOffered &&
      !this.confirmationLocked &&
      (this.taken === null || (this.#leftTaken && this.#splitsOnScreen)) &&
      this.preview === null &&
      !this.askingSecondCard
    );
  }

  get #cashScreen(): boolean {
    return this.quietEntry && this.method === "cash";
  }

  /** One press checks and takes the cash shown, unless a newly needed own-receipt question needs
   * the window first. */
  #cashTakes(): boolean {
    const shown = this.#cashScreen ? this.#openingQuote()?.preview : null;
    return shown != null && !(this.#ownReceiptAsked(shown) && this.ownReceipt === null);
  }

  #cashTip(waiting = false): ReturnType<typeof cashTipAsked> {
    const left = this.#cashScreen && this.tipsEnabled ? this.#cashLeft : null;
    return cashTipFor(this.tipMode, this.tipAmount, left, typedAmount(this.tendered), waiting);
  }

  #quoteRequest(): TablePayQuoteRequest | null {
    const reader = this.handheld ? this.takesReaderCard : this.cardReader !== "none";
    const itemsWithoutReader = this.#itemsOnScreen && !reader;
    const manual =
      itemsWithoutReader && !this.takesCash && (this.takesManualCard || !this.handheld);
    const method = this.#cashScreen ? "cash" : "card";
    const errors = this.#ownErrors(method);
    const invalidTip = errors.delete("cardTip");
    const card = method === "card" && (manual || (reader && !invalidTip));
    if (
      !this.quoteContext ||
      // The Cash screen's press waits on its read, so a balance not yet read does not hold it back.
      (method === "cash" ? this.balance !== null && !this.#owing() : !this.#owing()) ||
      errors.size > 0 ||
      (!card && !this.takesCash) ||
      (this.chosenWay === "items" && this.itemsBarred !== null)
    )
      return null;
    const asked: PayRequest =
      itemsWithoutReader && method === "card"
        ? { choice: this.#choice(), pay: { method: "card" } }
        : this.#request(method);
    return { context: this.quoteContext, asked, card, cash: this.takesCash };
  }

  #openingQuote(request = this.#quoteRequest()): TablePayQuote | null {
    const quote = this.checkedQuote;
    return quote !== null &&
      request !== null &&
      quote.request === this.#quotedRequest &&
      this.#quoteKey === JSON.stringify(request)
      ? quote
      : null;
  }

  #receiptQuote(): AllocationPreview | null {
    if (this.preview !== null || this.quietEntry) return this.preview;
    const quote = this.checkedQuote;
    return quote?.request.context === this.quoteContext &&
      JSON.stringify(quote.request.asked.choice) === JSON.stringify(this.#choice())
      ? (quote.preview ?? quote.cash)
      : null;
  }

  override updated(): void {
    this.#showPaying();
    this.#tipReveal.check(this.shadowRoot!, this.#landscape.matches);
    const picking = this.chosenWay === "items" && this.picks.size > 0;
    if (!picking || this.#lastItemsQuote?.request.context !== this.quoteContext)
      this.#lastItemsQuote = null;
    if (this.busy || !this.#opening || (this.quietEntry && !this.#cashScreen)) return;
    const request = this.#quoteRequest();
    const quote = this.#openingQuote(request);
    if (picking && quote !== null && (quote.preview !== null || quote.cash !== null))
      this.#lastItemsQuote = quote;
    const key = quoteKeyOf(request);
    if (this.#quoteKey === key) return;
    clearTimeout(this.#quoteTimer);
    const wait = (this.#cashScreen ? this.#keyRead : this.#quoteKey !== "") ? 150 : 0;
    this.#keyRead = false;
    this.#quoteKey = key;
    this.#quotedRequest = request;
    if (request !== null)
      this.#quoteTimer = setTimeout(() => {
        if (this.busy) this.#quoteKey = "";
        else this.#emit("bill-pay-quote", request);
      }, wait);
  }

  /** On a phone on its side the guests sit beside the amount with little room above the foot. */
  #showPaying(): void {
    const list = this.shadowRoot!.querySelector<WtShareList>("[data-quiet-pay] wt-share-list");
    const paying = list?.shares.findIndex(({ state }) => state === "current") ?? -1;
    if (paying === this.#shownPaying) return;
    this.#shownPaying = paying;
    if (paying < 0 || !this.#landscape.matches) return;
    void list!.updateComplete.then(() =>
      list!.shadowRoot!.querySelector('li[aria-current="step"]')?.scrollIntoView({
        block: "nearest",
      }),
    );
  }

  override render() {
    const panel = this.#splitScreen() ?? this.#paidScreen() ?? this.#cardWaiting();
    const opening = this.#opening || panel !== null || (this.#cashPressed && this.busy);
    const view = opening
      ? undefined
      : this.showsRefundAcknowledgment
        ? { body: html`<slot name="refund-acknowledgment"></slot>`, actions: nothing }
        : this.scanning
          ? payScanView(this, () => (this.scanning = false), this.handheld ? this.notice : null)
          : this.#body();
    return html`<wt-dialog
      ${trackDialog()}
      .panelInset=${this.panelInset}
      ?data-pay-docked=${this.panelInset > 0}
      .open=${this.#active}
      .fullScreen=${opening}
      .heading=${opening ? "" : this.#heading()}
      .ariaLabel=${opening ? t("action.pay") : ""}
      .dismissible=${!this.busy}
      .beforeClose=${this.#entry ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => this.#close(event)}
    >
      ${
        panel ??
        (view === undefined
          ? this.#quietPay()
          : html` <div class="body">
                ${this.#credited()} ${view.body} ${readerStopControl(this.#stopControl())}
              </div>
              ${view.actions}`)
      }
    </wt-dialog>`;
  }

  #quietPay(): TemplateResult {
    if (this.#cashScreen) return this.#cashPay();
    const request = this.quietEntry ? null : this.#quoteRequest();
    const quote = this.#openingQuote(request);
    const checked = quote?.preview;
    const cashChecked = quote?.cash;
    const items = this.chosenWay === "items";
    const itemsUnpriced = items && checked == null && cashChecked == null;
    const receipt = this.#receiptQuote();
    const ownReceipt = receipt !== null && this.#ownReceiptAsked(receipt);
    const receiptIncomplete = ownReceipt && this.ownReceipt === null;
    // A previous price is display only. Charge and Cash still need the current quote.
    const previous =
      itemsUnpriced && request !== null && this.#lastItemsQuote?.request.context === request.context
        ? this.#lastItemsQuote
        : null;
    const shownCard = checked ?? previous?.preview;
    const shownCash = cashChecked ?? previous?.cash;
    const base = shownCard?.applied ?? shownCash?.applied ?? this.#quietAmount();
    const card = this.handheld ? this.takesReaderCard : this.cardReader !== "none";
    const acceptsTip = this.quietEntry || card;
    const tip =
      this.tipsEnabled && acceptsTip
        ? shownCard && compareDecimal(decimal(shownCard.tip), decimal("0")) > 0
          ? shownCard.tip
          : typedMoney(this.cardTip)
        : null;
    const includingTip = (value: string) =>
      this.#money(tip === null ? value : moneyPlus(value, tip));
    const emptyItems = items && this.picks.size === 0;
    const amount =
      shownCard?.charged != null
        ? this.#money(shownCard.charged)
        : base === null
          ? ""
          : includingTip(base);
    const own = this.#feedback.attempted ? this.#ownErrors() : new Map<Field, string>();
    const errors = this.#fieldErrors(own);
    const manual = this.takesManualCard || (!this.handheld && this.cardReader === "none");
    const sharePay = this.#sharePay;
    const reviewItems = this.#itemsOnScreen && this.itemsReview && !emptyItems;
    const partItems = reviewItems && this.#choice().kind === "items";
    const pickedCount = pickedDishCount(this.picks);
    const removeItemsTip = partItems && tip !== null;
    const quoted = checked != null || cashChecked != null;
    const stillToPay = Number(this.people.trim());
    const reading =
      this.balance === null
        ? html`<p role="status" data-pay-balance>${t("bill_pay.reading")}</p>`
        : nothing;
    if (this.#itemsOnScreen && !reviewItems)
      return quietPay({
        title: t("bill_pay.way_items"),
        subtitle: [
          this.billName,
          this.balance === null ? "" : this.#money(this.balance.outstanding),
        ]
          .filter(Boolean)
          .join(" · "),
        back: t("action.pay"),
        wrapBack: true,
        close: () => this.#backFromItems(),
        body: html`<p class="items-question">${t("bill_pay.items_question")}</p>
          ${reading} ${this.#notices(this.#heldNotices())} ${this.#wayFields(errors, itemsUnpriced)}`,
        actions: html`<wt-form-actions .error=${this.#bottomMessage(errors)}
            >${recoveryLink(this.#shownRefusal)}</wt-form-actions
          >${itemsContinue(pickedCount, base, this.busy || !quoted, () => {
            if (this.busy || this.#openingQuote() !== quote || !quoted) return;
            this.itemsReview = true;
            this.quietTip = false;
            void this.#focusButton("wt-top-bar");
          })}`,
      });
    return quietPay({
      title: partItems
        ? itemsTitle(pickedCount)
        : reviewItems
          ? t("bill_pay.way_whole")
          : sharePay
            ? shareTitle(this.#run, stillToPay)
            : t("action.pay"),
      subtitle: this.billName,
      back: reviewItems
        ? t("bill_pay.way_items")
        : sharePay
          ? t("bill_pay.share_back")
          : this.openingBack || this.tableName || t("action.back"),
      wrapBack: reviewItems || sharePay || this.openingBack !== "",
      close: () => {
        if (reviewItems && this.quietEntry && !this.busy) this.quietEntry = false;
        else if (reviewItems) this.#backFromItems();
        else if (sharePay) this.#openSplit();
        else this.#requestClose();
      },
      equipment: payDeviceSheet(this, this.busy || this.confirmationLocked, (open) => {
        this.rowOpen = open;
      }),
      amount: emptyItems ? this.#money("0.00") : amount,
      amountMuted: emptyItems || previous !== null,
      breakdown:
        this.quietEntry || !this.tipsEnabled || !card || (base === null && !items)
          ? undefined
          : quietTipBreakdown({
              amount: base === null ? "" : this.#money(base),
              wording: partItems
                ? "bill_pay.items_breakdown"
                : sharePay
                  ? "bill_pay.quiet_breakdown_share"
                  : "bill_pay.quiet_breakdown",
              tip: tip === null || base === null ? undefined : this.#money(tip),
              busy: this.busy || itemsUnpriced,
              expanded: this.quietTip,
              edit: () => {
                if (!removeItemsTip) this.quietTip = !this.quietTip;
                else {
                  this.cardTip = "";
                  this.quietTip = false;
                  this.#changedDraft();
                }
              },
              remove: removeItemsTip,
            }),
      shares:
        sharePay && base !== null && this.balance !== null
          ? shareList(this.#run, stillToPay, base, this.balance.outstanding)
          : undefined,
      body: html`${this.#notices(
        html`${this.#heldNotices()}
        ${!this.handheld && this.cardReader === "simulator" ? this.#simulationFields() : nothing}`,
        !this.rowOpen,
        true,
      )}
      ${
        this.quietEntry
          ? html`${this.#wayFields(errors, false, reviewItems)} ${this.#entryFields(errors)}`
          : html` ${
              this.quietTip
                ? partItems
                  ? this.#cardTipField(errors)
                  : this.#quietTipEditor(errors)
                : nothing
            }
            ${reading}
            ${
              sharePay || reviewItems
                ? nothing
                : quietWays(
                    this.chosenWay,
                    this.itemsBarred,
                    this.busy,
                    this.balance === null ? undefined : includingTip(this.balance.outstanding),
                    (way) => {
                      if (way !== this.chosenWay) this.#run.end();
                      if (way === "share" && this.#splitsOnScreen) return this.#openSplit();
                      this.chosenWay = way;
                      this.itemsReview = false;
                      if (way === "items" && this.#itemsOnScreen)
                        void this.#focusButton("wt-top-bar");
                      this.ownReceipt = null;
                      this.#changedDraft();
                    },
                  )
            }
            ${reviewItems ? this.#wayFields(errors, itemsUnpriced, true) : nothing}
            ${sharePay ? nothing : this.#invoiceLine(partItems ? receipt : null)}
            ${reviewItems ? nothing : this.#wayFields(errors, itemsUnpriced)}
            ${receipt === null || partItems ? nothing : this.#itemsReceiptWarning(receipt)}
            ${ownReceipt ? this.#ownReceiptChoice() : nothing} ${this.#deferred()}
            ${sharePay && !holdsOtherPayments(this.balance, this.#run) ? nothing : this.#payments()}
            ${!this.takesCash && (card || manual) ? html`<p class="muted cash-at-till">${t("tender.cash_at_till")}</p>` : nothing}
            ${card || manual || this.takesCash ? nothing : html`<p role="status">${t("bill_pay.no_method")}</p>`}`
      }`,
      actions: this.quietEntry
        ? html`<wt-form-actions .error=${this.#bottomMessage(errors)}>
            ${recoveryLink(this.#shownRefusal)}
            <wt-button
              slot="cancel"
              variant="secondary"
              .disabled=${this.busy}
              @click=${() => (this.quietEntry = false)}
              >${t("action.back")}</wt-button
            >
            <wt-button
              variant="primary"
              data-pay-continue
              .loading=${this.busy}
              .disabled=${
                this.busy ||
                own.size > 0 ||
                !this.#canAsk() ||
                this.#heldForEquipment(this.#cardOnReader(this.method))
              }
              @click=${() => void this.#continue()}
              >${t("bill_pay.continue")}</wt-button
            >
          </wt-form-actions>`
        : html`<wt-form-actions .error=${this.#bottomMessage(errors)}
              >${recoveryLink(this.#shownRefusal)}</wt-form-actions
            >
            ${quietTenderActions(amount, this.busy, this.#landscape.matches, {
              card: !card
                ? undefined
                : {
                    retry: this.#shownRefusal?.code === "declined",
                    disabled:
                      checked == null ||
                      receiptIncomplete ||
                      this.#heldForEquipment(this.#cardOnReader("card")),
                    run: () => {
                      this.method = "card";
                      void this.#continue();
                    },
                  },
              cash: !this.takesCash
                ? undefined
                : {
                    primary: !card && !this.takesManualCard,
                    disabled: cashChecked == null || receiptIncomplete,
                    run: () => this.#quietMethod("cash"),
                  },
              manual: !manual
                ? undefined
                : {
                    primary: !card && this.takesManualCard,
                    disabled: !this.#canAsk() || (reviewItems && !quoted),
                    run: () => this.#quietMethod("manual"),
                  },
            })}`,
    });
  }

  get #itemsOnScreen(): boolean {
    return this.quiet && this.chosenWay === "items" && this.itemsBarred === null;
  }

  #backFromItems(): void {
    if (this.busy) return;
    if (this.itemsReview && this.picks.size > 0) {
      this.itemsReview = false;
      void this.#focusButton("wt-top-bar");
      return;
    }
    this.itemsReview = false;
    this.chosenWay = "whole";
    this.ownReceipt = null;
    this.#changedDraft();
    void this.#focusButton('[data-quiet-pay-way="items"]');
  }

  #quietAmount(): Decimal | null {
    const outstanding = this.balance?.outstanding;
    if (this.chosenWay === "contribution") return typedMoney(this.typedAmountValue);
    if (this.chosenWay === "items") return null;
    if (outstanding === undefined) return null;
    const available = decimal(outstanding);
    if (this.chosenWay !== "share" || !PEOPLE.test(this.people.trim())) return available;
    return equalShare(available, Number(this.people.trim()));
  }

  get #splitsOnScreen(): boolean {
    return this.quiet && !this.counter;
  }

  /** The share's Pay is what is on screen, with nothing being sent. */
  get #onSharePay(): boolean {
    return this.#opening && this.#sharePay && this.splitShown === null && !this.busy;
  }

  /** Pay is one guest's share of Split equally. */
  get #sharePay(): boolean {
    return this.#splitsOnScreen && this.chosenWay === "share" && !this.shareWays && this.#canAsk();
  }

  #openSplit(): void {
    if (!this.payHistory?.enterSplit()) this.showSplit(true);
  }

  showSplit(open: boolean): void {
    if (!open) this.shareWays = this.chosenWay === "share";
    this.splitShown = open
      ? new SplitOpening(
          () => ({ balance: this.balance, receiptGuests: this.receiptGuests, run: this.#run }),
          this.chosenWay === "share" ? this.people.trim() : "",
        )
      : null;
    if (!open) focusPayWay(this);
  }

  /** `guests` counts the guests the record has paid, so the share is among the rest. */
  #startSplit(guests: number): void {
    this.#run.regroup(guests);
    this.people = String(guests - this.#run.paidCount);
    this.chosenWay = "share";
    this.splitShown = null;
    this.shareWays = false;
    this.ownReceipt = null;
    if (this.#shownRefusal?.field === "shareOf") this.#feedback.dismiss("refusal");
    this.#changedDraft();
  }

  #splitScreen(): TemplateResult | null {
    const opening = this.splitShown;
    if (opening === null || this.nextOffered || this.#screensHidden) return null;
    return splitEquallyScreen(
      this,
      opening,
      this.billName,
      () => this.showSplit(false),
      ({ guests }) => this.#startSplit(guests),
      this.payHistory,
    );
  }

  get #screensHidden(): boolean {
    return (
      this.busy ||
      this.preview !== null ||
      this.confirmationLocked ||
      this.showsRefundAcknowledgment ||
      this.scanning ||
      this.askingSecondCard
    );
  }

  #paidScreen(): TemplateResult | null {
    const balance = this.balance;
    const shareLeft = this.#splitsOnScreen && this.chosenWay === "share" && this.#run.left > 0;
    if (balance === null || this.#screensHidden) return null;
    const taken = this.taken;
    const part =
      this.#splitsOnScreen &&
      this.chosenWay === "contribution" &&
      this.showsTaken &&
      taken?.paymentId !== undefined &&
      taken.pending === undefined &&
      taken.slipBillId === undefined &&
      this.#owing()
        ? balance.payments.find(
            ({ id, kind, state }) =>
              id === taken.paymentId && kind === "contribution" && state === "received",
          )
        : undefined;
    if (part === undefined && !(this.nextOffered && shareLeft)) return null;
    // A slip that failed to print is said once, under Print payment slip when it is offered.
    const slip = this.paymentSlip ?? null;
    const slipFailed = slip !== null && this.#shownRefusal?.code === "payment_slip.capture_failed";
    const message = slipFailed ? "" : this.#bottomMessage(new Map());
    const paid: Omit<PaidContinuation, "next"> = {
      balance,
      billName: this.billName,
      place: this.openingBack || this.tableName || t("action.back"),
      slip: slipFailed ? { ...slip, state: slip.state ?? "failed" } : slip,
      fullInvoice: this.invoice !== null,
      notices: this.#notices(),
      refusal: message === "" ? nothing : html`${message} ${recoveryLink(this.#shownRefusal)}`,
      close: () => this.#requestClose(),
    };
    if (part !== undefined)
      return partPaidScreen({
        ...paid,
        payment: part,
        printer: this.#receiptPrinterForTaken,
        reader: this.handheld ? taken?.reader : undefined,
        next: () => this.#takeNext("whole"),
      });
    return sharePaidScreen({
      ...paid,
      run: this.#run,
      change: taken?.change ?? null,
      result: taken?.pending === undefined ? nothing : uncertainPayment(taken.pending, false),
      payments: this.#payments(),
      next: () => this.#takeNext(),
      changeCount: () => {
        this.#takeNext();
        this.#openSplit();
      },
    });
  }

  #quietMethod(method: "cash" | "manual"): void {
    if (method === "cash") {
      // Before cash is chosen, To pay is the card's figure without its tip.
      const quote = this.#openingQuote();
      this.#cashDue = (quote?.preview ?? quote?.cash)?.applied ?? null;
      [this.tendered, this.cashTyped, this.#cashLeft] = ["", false, null];
      this.#methodBeforeCash = this.method;
    }
    this.method = method;
    this.quietEntry = true;
    this.#changedDraft();
  }

  /** Back to Pay drops the cash chosen and the read of it still out, and puts back the method Pay
   * had, so Pay does not count as changed. */
  #leaveCash(): void {
    [this.tendered, this.cashTyped, this.#cashLeft] = ["", false, null];
    this.#noTip();
    this.method = this.#methodBeforeCash;
    this.quietEntry = false;
    this.#emit("bill-pay-quote-stale");
    this.#changedDraft();
  }

  #credited(): TemplateResult | typeof nothing {
    return this.credited === null
      ? nothing
      : html`<p class="credited" role="status" data-pay-credited>${this.credited}</p>`;
  }

  /** What Pay's screens say over their own content; `between` goes before a sticker's notice. */
  #notices(
    between: TemplateResult | typeof nothing = nothing,
    notice = true,
    withList = false,
  ): TemplateResult {
    return html`${this.#credited()} ${this.#captureWarning()} ${this.#refundNotice()} ${between}
    ${notice ? this.#notice(withList) : nothing}`;
  }

  /** A handheld's card still in progress, and money the bill holds for cards in progress. */
  #heldNotices(): TemplateResult {
    const reserved = this.balance?.reserved;
    return html`${this.handheld && this.taken?.pending !== undefined ? uncertainPayment(this.taken.pending) : nothing}
    ${
      reserved === undefined || compareDecimal(decimal(reserved), decimal("0")) === 0
        ? nothing
        : html`<p class="muted" data-pay-reserved>
            ${t("bill_pay.reserved")} · ${this.#money(reserved)}
          </p>`
    }`;
  }

  /** Every figure is the box's. A read refused for anything but short cash, or one that failed
   * without an answer, leaves Continue to ask again: a request's refusal never disables the action
   * by itself. */
  #cashPay(): TemplateResult {
    const quote = this.#openingQuote();
    const short = cashShort(quote?.refusal);
    const failed = quote !== null && quote.preview === null && !short;
    const tip = this.#cashTip(quote === null);
    const ready = quote !== null && !short && !tip?.error && !this.#heldForEquipment(false);
    const tipError = this.tipAmount.trim() === "" ? null : (tip?.error ?? null);
    const errors = this.#fieldErrors(new Map(tipError === null ? [] : [["tipAmount", tipError]]));
    const error = short ? t("bill_pay.tendered_short") : (errors.get("tendered") ?? "");
    const read = (value: string, typed: boolean) => {
      if (!this.isConnected || !this.#active || this.busy) return;
      if (value === this.tendered && typed === this.cashTyped && !failed) return;
      if (failed) this.#quoteKey = "";
      this.tipKeyed = false;
      this.tendered = value;
      this.cashTyped = typed;
      this.#cashReread(typed);
      this.#feedback.dismiss("refusal");
      this.#changedDraft();
      this.#changed("tendered");
    };
    return cashPay({
      billName: this.billName,
      due: this.#cashDue ?? this.#quietAmount(),
      tendered: this.tendered,
      typed: this.cashTyped,
      change: quote?.preview?.change ?? null,
      tip: tipOf(quote?.preview),
      tipsOffered: this.tipsEnabled,
      tipChoice: tip === null ? undefined : this.#tipChoice(errors.get("tipAmount")),
      keypadTip: tip !== null && this.tipMode === "part" && this.tipKeyed ? this.tipAmount : null,
      typeTip: (value) => {
        if (!this.isConnected || !this.#active || this.busy) return;
        this.tipAmount = value;
        this.#cashReread(true);
        this.#changedDraft();
        this.#changed("tipAmount");
      },
      tipFocused: (focused) => (this.tipKeyed = focused),
      error,
      bottom: this.#bottomMessage(short ? new Map([...errors, ["tendered", error]]) : errors, true),
      recovery: recoveryLink(this.#shownRefusal),
      notices: this.#notices(
        html`${this.#heldNotices()}
        ${quote?.preview ? this.#itemsReceiptWarning(quote.preview) : nothing}`,
      ),
      busy: this.busy,
      ready,
      back: () => this.#leaveCash(),
      choose: (amount) => read(amount, false),
      type: (value) => read(value, true),
      proceed: () => {
        if (ready) void this.#continue();
      },
    });
  }

  /** A changed request drops the read still out; the same request keeps it. */
  #cashReread(typed: boolean): void {
    this.#keyRead = typed;
    if (this.#quoteKey !== quoteKeyOf(this.#quoteRequest())) this.#emit("bill-pay-quote-stale");
  }

  #stopControl(): ReaderStopControl | undefined {
    return this.readerStop === null
      ? undefined
      : {
          status: this.readerStop,
          refusal: this.readerStopRefusal ?? undefined,
          request: () => this.dispatchEvent(new CustomEvent("bill-pay-stop")),
        };
  }

  #heading(): string {
    if (!this.handheld) return t("bill_pay.title");
    return this.tableName === ""
      ? t("action.pay")
      : t("bill_pay.title_table").replace("{table}", () => this.tableName);
  }

  #cardWaiting(): TemplateResult | null {
    if (
      !this.busy ||
      !this.readerPaymentInFlight ||
      this.confirmationLocked ||
      this.#sent === null ||
      this.showsRefundAcknowledgment ||
      this.scanning
    )
      return null;
    const guest = this.chosenWay === "share" ? shareTitle(this.#run, Number(this.people)) : "";
    return cardWaitingView(this.#sent, {
      heading: t(`bill_pay.way_${this.chosenWay}`),
      subtitle: [this.billName, guest].filter(Boolean).join(" · "),
      notice: this.notice,
      stop: this.#stopControl(),
      credited: this.credited,
    });
  }

  #body(): SheetView {
    const step = this.nextOffered ? this.#nextActions() : this.#step();
    const taken = paymentTaken(
      this.taken,
      this.handheld,
      this.showsTaken ? this.paymentSlip : undefined,
      this.#takenForItems && this.balance?.beingPaidOn !== undefined,
    );
    const body = html`${this.#balance()} ${this.#captureWarning()} ${taken} ${this.#refundNotice()}
    ${this.#payments()} ${step.body}`;
    return { body, actions: step.actions };
  }

  #captureWarning(): TemplateResult | typeof nothing {
    const warning = this.balance?.captureWarning;
    return warning === undefined
      ? nothing
      : html`<p role="alert" data-capture-warning>
          ${t("card.capture_warning")
            .replace("{requested}", () => this.#money(warning.requestedAmount))
            .replace("{actual}", () => this.#money(warning.reportedAmount))}
        </p>`;
  }

  #refundNotice(): TemplateResult | typeof nothing {
    return this.refunded === null
      ? nothing
      : html`<p class="taken" role="status" data-pay-refunded>${refundedText(this.refunded)}</p>`;
  }

  #nextActions(): SheetView {
    const left = this.taken?.pending === undefined ? this.#sharesLeft() : 0;
    const label =
      left > 0 ? nextShareLabel(this.#run.paidCount + 1, this.#run.of!) : t("bill_pay.next");
    const actions = html`<wt-form-actions slot="footer" .error=${this.#bottomMessage(new Map())}
      >${recoveryLink(this.#shownRefusal)}
      <wt-button
        slot="cancel"
        variant="secondary"
        data-pay-close
        .disabled=${this.busy}
        @click=${() => this.#requestClose()}
      >
        ${t("bill_pay.close")}
      </wt-button>
      <wt-button
        variant="primary"
        data-pay-next
        .disabled=${this.busy}
        @click=${() => this.#takeNext()}
      >
        ${label}
      </wt-button>
    </wt-form-actions>`;
    return { body: this.#notice(), actions };
  }

  #takeNext(way?: PayWay): void {
    if (!this.isConnected || !this.#active || this.busy) return;
    if (way !== undefined) {
      this.chosenWay = way;
      this.#entryBaseline = this.#draft();
      this.#entry?.commit(this.#entryBaseline);
    }
    this.nextOffered = false;
    this.quietEntry = false;
    this.#leftTaken = true;
    if (this.refusal?.code === "payment_slip.capture_failed") this.#feedback.dismiss("refusal");
  }

  async #focusInvalid(): Promise<void> {
    await this.#feedback.focus(this.shadowRoot!);
  }

  #payments(): TemplateResult | typeof nothing {
    return paymentsList({
      balance: this.balance,
      busy: this.busy,
      pendingShown: this.handheld && this.taken?.pending !== undefined,
      emit: (type, detail) => this.#emit(type, detail),
    });
  }

  /** The form, or the confirmation of what the server allocated. */
  #step(): SheetView {
    const step =
      this.asked === null || this.preview === null
        ? this.#form()
        : this.#confirmStep(this.asked, this.preview);
    return { body: html`${this.#unanswered()}${step.body}`, actions: step.actions };
  }

  /** A locked confirmation's title; its message is the step's own, under the form. */
  #unanswered(): TemplateResult | typeof nothing {
    if (!this.confirmationLocked) return nothing;
    const title =
      this.refusal?.code === "sending"
        ? t("bill_pay.sending_title")
        : t("bill_pay.unanswered_title");
    return html`<div class="tone" role="status" data-pay-unanswered>
      <p class="tone-title" data-pay-unanswered-title>${title}</p>
    </div>`;
  }

  #balance(): TemplateResult {
    const balance = this.balance;
    if (balance === null)
      return html`<p class="muted" data-pay-balance>${t("bill_pay.reading")}</p>`;
    const amount = (value: string) => html`<dd>${this.#money(value)}</dd>`;
    const over = overpaidOf(balance);
    return html`<dl class="balance" data-pay-balance aria-label=${t("bill_pay.balance")}>
      <div data-pay-total>
        <dt>${t("bill_pay.total")}</dt>
        ${amount(balance.total)}
      </div>
      <div data-pay-received>
        <dt>${t("bill_pay.received")}</dt>
        ${amount(balance.received)}
      </div>
      <div data-pay-reserved>
        <dt>${t("bill_pay.reserved")}</dt>
        ${amount(balance.reserved)}
      </div>
      ${
        over === null
          ? html`<div data-pay-outstanding>
              <dt>${t("bill_pay.outstanding")}</dt>
              ${amount(balance.outstanding)}
            </div>`
          : html`<div data-pay-overpaid>
              <dt>${t("bill_pay.overpaid")}</dt>
              ${amount(over)}
            </div>`
      }
    </dl>`;
  }

  #picked(): PayLine[] {
    return this.lines.filter((line) => this.picks.has(line.lineNo));
  }

  #ownBill(): this is { preview: AllocationPreview & { total: string } } {
    return paysOnNewBill(this.preview);
  }

  /** What the way covers, as far as the dialog knows before the server allocates it. */
  #scope(): string {
    switch (this.chosenWay) {
      case "whole":
        return this.balance === null
          ? ""
          : t("table.bill_to_pay").replace("{amount}", () =>
              this.#money(
                this.asked?.choice.kind === "whole" && this.preview !== null
                  ? this.preview.applied
                  : this.balance!.outstanding,
              ),
            );
      case "items": {
        const picked = this.#picked();
        if (picked.length === 0) return t("bill_pay.scope_items_none");
        const names = portionGroups(
          picked,
          (line) => line.portionKey ?? null,
          (line) => line.lineNo,
        )
          .map((group) => {
            const line = group[0]!;
            const shown =
              group.length > 1
                ? String(group.length)
                : shownPickQuantity(line, this.picks.get(line.lineNo)!);
            return shown === "1" ? line.name : `${line.name} ×${shown}`;
          })
          .join(", ");
        return this.#ownBill()
          ? fill(t("bill_pay.scope_items"), {
              items: names,
              amount: this.#money(this.preview.total),
            })
          : fill(t("bill_pay.scope_items_unpriced"), { items: names });
      }
      case "contribution": {
        const amount = typedAmount(this.typedAmountValue);
        return amount === null
          ? t("bill_pay.scope_contribution_empty")
          : t("bill_pay.scope_contribution").replace("{amount}", () => this.#money(amount));
      }
      case "share": {
        const outstanding = this.#money(this.balance?.outstanding ?? "0");
        const people = this.people.trim();
        return PEOPLE.test(people)
          ? t("bill_pay.scope_share")
              .replace("{amount}", () => outstanding)
              .replace("{n}", people)
          : t("bill_pay.scope_share_empty").replace("{amount}", () => outstanding);
      }
    }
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
    return html`<label class="option">
      <input
        type="radio"
        name=${name}
        .value=${value}
        .checked=${checked}
        ?disabled=${disabled}
        aria-describedby=${describedBy ?? nothing}
        @change=${(event: Event) => {
          event.stopPropagation();
          if (!this.isConnected || !this.#active || this.busy) return;
          pick();
          this.#changedDraft();
        }}
      />
      <span>${label}</span>
    </label>`;
  }

  #enter(event: KeyboardEvent, selector: string): void {
    if (selector === "[data-pay-continue]" && this.#opening && !this.quietEntry) return;
    submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>(selector));
  }

  #input(
    name: Field | "externalRef",
    label: string,
    value: string,
    set: (value: string) => void,
    opts: { required?: boolean; error?: string; submit: string },
  ): TemplateResult {
    return html`<wt-input
      name=${name}
      decimal-locale=${name !== "externalRef" && name !== "people" ? currentLocale() : nothing}
      autocomplete="off"
      .disabled=${this.busy || this.confirmationLocked}
      .label=${label}
      .value=${value}
      .required=${opts.required === true}
      .error=${opts.error ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (!this.isConnected || !this.#active || this.busy || this.confirmationLocked) return;
        set(event.detail.value);
        this.#changedDraft();
        if (name !== "externalRef") this.#changed(name);
      }}
      @keydown=${(event: KeyboardEvent) => this.#enter(event, opts.submit)}
    ></wt-input>`;
  }

  #form(): SheetView {
    const own = this.#feedback.attempted ? this.#ownErrors() : new Map<Field, string>();
    const errors = this.#fieldErrors(own);
    const bottom = this.#bottomMessage(errors);
    const body = html`<fieldset
        class="choice"
        data-pay-way
        ?disabled=${this.busy}
        @click=${(event: Event) => {
          if (
            this.#splitsOnScreen &&
            this.chosenWay === "share" &&
            (event.target as Element).matches('input[name="way"][value="share"]')
          )
            this.#openSplit();
        }}
      >
        <legend class="help-anchor">
          ${t("bill_pay.way")}${helpBadge("help.payment", t("action.pay"), { guide: "table-service.pay-window" })}
        </legend>
        <div class="options">
          ${BILL_PAY_WAYS.map(({ way, label }) =>
            this.#radio(
              "way",
              way,
              t(label),
              this.chosenWay === way,
              () => {
                if (way !== this.chosenWay) this.#run.end();
                if (way === "share" && this.#splitsOnScreen) return this.#openSplit();
                this.chosenWay = way;
              },
              (way === "whole" && this.balance === null) ||
                (way === "items" && this.itemsBarred !== null),
              way === "items" && this.itemsBarred !== null ? "items-reason" : undefined,
            ),
          )}
        </div>
        ${this.itemsBarred === null ? nothing : html`<p class="way-reason" id="items-reason" data-pay-items-reason>${t(this.itemsBarred)}</p>`}
      </fieldset>
      <p class="scope" data-pay-scope>${this.#scope()}</p>
      ${this.#deferred()} ${this.#wayFields(errors)} ${this.#methodFields(errors)}
      ${this.askingSecondCard ? this.#secondCardAsk() : nothing}
      ${this.#methods().length === 0 ? this.#notice() : nothing}`;
    const actions = html`<wt-form-actions slot="footer" .error=${bottom}
      >${recoveryLink(this.#shownRefusal)}
      <wt-button
        slot="cancel"
        variant="secondary"
        data-pay-close
        .disabled=${this.busy}
        @click=${() => this.#requestClose()}
      >
        ${t("bill_pay.close")}
      </wt-button>
      <wt-button
        variant="primary"
        data-pay-continue
        .loading=${this.busy}
        .disabled=${
          this.busy ||
          own.size > 0 ||
          this.askingSecondCard ||
          !this.#canAsk() ||
          this.#heldForEquipment(this.#cardOnReader(this.method))
        }
        @click=${() => void this.#continue()}
      >
        ${t("bill_pay.continue")}
      </wt-button>
    </wt-form-actions>`;
    return { body, actions };
  }

  #deferred(): TemplateResult | typeof nothing {
    const offer = this.deferredOffered;
    if (this.chosenWay !== "whole" || offer.state === "hidden") return nothing;
    const reason = offer.state === "off" ? t(offer.reason) : null;
    return html`<div class="deferred">
      <wt-button
        variant="secondary"
        data-pay-deferred
        aria-description=${reason ?? nothing}
        .disabled=${this.busy || reason !== null}
        @click=${() => {
          if (this.isConnected && this.#active && !this.busy && reason === null)
            this.#emit("bill-pay-deferred");
        }}
      >
        ${t("deferred_close.title")}
      </wt-button>
      ${reason === null ? nothing : html`<p data-pay-deferred-reason>${reason}</p>`}
    </div>`;
  }

  #wayFields(
    errors: ReadonlyMap<Field, string>,
    itemsUnpriced = false,
    review = false,
  ): TemplateResult | typeof nothing {
    switch (this.chosenWay) {
      case "whole":
        return nothing;
      case "items":
        return itemsField({
          lines: this.lines,
          picks: this.picks,
          error: errors.get("lines"),
          busy: this.busy,
          unpriced: itemsUnpriced,
          wholeFirst: this.#itemsOnScreen,
          review,
          change: (picks) => {
            if (!this.isConnected || !this.#active || this.busy) return;
            this.picks = picks;
            this.#changedDraft();
            this.#changed("lines");
          },
        });
      case "contribution":
        return this.#input(
          "amount",
          t("bill_pay.amount"),
          this.typedAmountValue,
          (value) => (this.typedAmountValue = value),
          { required: true, error: errors.get("amount"), submit: "[data-pay-continue]" },
        );
      case "share":
        if (this.#splitsOnScreen) return nothing;
        return this.#input(
          "people",
          t("bill_pay.people"),
          this.people,
          (value) => {
            this.people = value;
            this.#run.end();
          },
          { required: true, error: errors.get("people"), submit: "[data-pay-continue]" },
        );
    }
  }

  #methodRadio(method: Method): TemplateResult {
    const label = {
      cash: "tender.cash",
      card: "tender.card",
      manual: "bill_pay.method_other_terminal",
    } as const;
    return this.#radio("method", method, t(label[method]), this.method === method, () => {
      this.method = method;
    });
  }

  #methodChoices(): TemplateResult {
    if (this.handheld) {
      const methods = this.#methods();
      return methods.length === 0
        ? html`<p class="muted" data-pay-no-method>${t("bill_pay.no_method")}</p>`
        : html`<div class="options">${methods.map((method) => this.#methodRadio(method))}</div>`;
    }
    return html`<div class="options">
        ${this.takesCash ? this.#methodRadio("cash") : nothing} ${this.#methodRadio("card")}
        ${this.takesManualCard && this.cardReader !== "none" ? this.#methodRadio("manual") : nothing}
      </div>
      ${this.takesCash ? nothing : html`<p class="muted cash-at-till">${t("tender.cash_at_till")}</p>`}`;
  }

  #methodFields(errors: ReadonlyMap<Field, string>): TemplateResult {
    const offered = !this.handheld || this.#methods().length > 0;
    return html`<fieldset class="choice" data-pay-method ?disabled=${this.busy}>
        <legend>${t("bill_pay.method")}</legend>
        ${this.#methodChoices()}
      </fieldset>
      ${offered ? this.#entryFields(errors) : nothing}
      ${offered ? this.#equipmentRow(this.method === "card") : nothing}`;
  }

  #entryFields(errors: ReadonlyMap<Field, string>): TemplateResult {
    return this.method === "cash"
      ? this.#input(
          "tendered",
          t("bill_pay.tendered"),
          this.tendered,
          (value) => (this.tendered = value),
          {
            required: true,
            error: errors.get("tendered"),
            submit: "[data-pay-continue]",
          },
        )
      : html`${this.tipsEnabled ? this.#cardTipField(errors) : nothing}
        ${
          this.#keyed(this.method)
            ? this.#manualCardFields()
            : this.cardReader === "simulator"
              ? this.#simulationFields()
              : nothing
        }`;
  }

  #quietTipEditor(errors: ReadonlyMap<Field, string>): TemplateResult {
    return html`${this.#cardTipField(errors)}
      <wt-button
        size="sm"
        variant="secondary"
        data-clear-card-tip
        .disabled=${this.busy || this.cardTip === ""}
        @click=${() => {
          this.cardTip = "";
          this.quietTip = false;
          this.#changedDraft();
          this.renderRoot.querySelector<HTMLElement>("[data-quiet-pay-tip]")?.focus();
        }}
        >${t("bill_pay.remove_tip")}</wt-button
      >`;
  }

  #cardTipField(errors: ReadonlyMap<Field, string>): TemplateResult {
    return this.#input(
      "cardTip",
      t("bill_pay.card_tip"),
      this.cardTip,
      (value) => (this.cardTip = value),
      {
        error: errors.get("cardTip"),
        submit: "[data-pay-continue]",
      },
    );
  }

  /** A handheld's reader and printer row; its events bubble out to the app unchanged. A till
   * shows only a sticker's notice there. */
  #equipmentRow(cardRequired: boolean): TemplateResult | typeof nothing {
    if (!this.handheld) return this.#notice();
    return html`${this.#notice(true)}<till-pay-equipment
        .equipment=${this.equipment}
        .cardRequired=${cardRequired}
        .open=${this.rowOpen}
        .saving=${this.equipmentSaving}
        .fieldErrors=${this.equipmentErrors}
        .readerReason=${this.readerReason}
        .readerHint=${this.readerHint}
        .canScan=${this.canScan}
        .askNfc=${this.nfcPermission === "prompt"}
        .disabled=${this.busy || this.confirmationLocked}
        .fixedReader=${this.fixedReader}
        @pay-equipment-toggle=${(event: CustomEvent<{ open: boolean }>) =>
          (this.rowOpen = event.detail.open)}
        @pay-equipment-qr=${() => (this.scanning = true)}
      ></till-pay-equipment>`;
  }

  /** `withList` where the list it links to is drawn: the opening Pay's device sheet, or the
   * handheld's equipment row. */
  #notice(withList = false): TemplateResult | typeof nothing {
    return payNotice(this.notice, withList ? () => this.openEquipmentRow() : undefined);
  }

  #manualCardFields(): TemplateResult {
    return html`${this.#input(
      "externalRef",
      t("tender.card_ref"),
      this.externalRef,
      (value) => (this.externalRef = value),
      { submit: "[data-pay-continue]" },
    )}${outsideCardFields(
      this.outside,
      (value) => {
        this.outside = value;
        this.#changedDraft();
      },
      this.sumUpConnected,
      this.busy || this.confirmationLocked,
    )}`;
  }

  #simulationFields(): TemplateResult {
    return html`<fieldset class="choice" data-pay-simulation ?disabled=${this.busy}>
      <legend>${t("card.simulation_result")}</legend>
      <p class="muted">${t("card.simulation_help")}</p>
      <div class="options">
        ${(["captured", "declined", "attempting"] as const).map((outcome) =>
          this.#radio(
            "simulation",
            outcome,
            t(`card.simulation_${outcome}`),
            this.simulationOutcome === outcome,
            () => (this.simulationOutcome = outcome),
          ),
        )}
      </div>
    </fieldset>`;
  }

  /** Asks the server again with `addedTip` as the tip left from the change. */
  #askWithTip(asked: PayRequest, cash: CashPay, addedTip: string | undefined): void {
    this.#feedback.dismiss("refusal");
    this.#emit("bill-pay-preview", withCashTip(asked, cash, addedTip));
  }

  #pickTip(mode: TipMode, asked?: PayRequest, cash?: Cash): void {
    if (this.confirmationLocked) return;
    this.tipMode = mode;
    this.tipAttempted = false;
    if (asked === undefined || cash === undefined) return this.#cashReread(false);
    if (mode === "none") this.#askWithTip(asked, cash.pay, undefined);
    if (mode === "all") this.#askWithTip(asked, cash.pay, changeAndTip(cash.preview));
  }

  /** Takes the payment shown; with part or all of the change as a tip, first checks it and, when
   * it is not the tip shown, asks the server for the allocation with it. */
  async #take(
    asked: PayRequest,
    preview: AllocationPreview,
    cash: Cash | null,
    quote?: TablePayQuote,
  ): Promise<void> {
    if (!this.isConnected || !this.#active || this.busy) return;
    const onReader = asked.card?.entry === "reader";
    if (this.#heldForEquipment(onReader) || this.#lacksShownReader(onReader)) return;
    if (this.#ownReceiptAsked(preview) && this.ownReceipt === null) return;
    const tipChecked = cash !== null && this.tipMode === "part";
    if (tipChecked) this.tipAttempted = true;
    if (tipChecked && tipErrors(this.tipAmount, cash).size > 0) {
      await this.#focusInvalid();
      return;
    }
    const tip = tipChecked
      ? typedAmount(this.tipAmount)!
      : cash !== null && this.tipMode === "all" && !this.confirmationLocked
        ? changeAndTip(cash.preview)
        : null;
    if (tip !== null && compareDecimal(decimal(tip), decimal(cash!.preview.tip)) !== 0)
      return this.#askWithTip(asked, cash!.pay, tip);
    this.#feedback.dismiss("refusal");
    const reader =
      this.#namesShownReader && onReader && !this.confirmationLocked ? this.#readyReader() : null;
    this.#sent = reader === null ? null : sentCard(reader, preview.charged!);
    const ownReceipt = this.#ownReceiptAsked(preview) && this.ownReceipt === true;
    this.#run.sending(
      asked.choice.kind === "share" ? asked.choice.shareOf : null,
      preview.applied,
      asked.pay.method,
      preview.tip,
      this.confirmationLocked ? null : ownReceipt,
    );
    this.#emit("bill-pay-confirm", {
      ...(quote === undefined ? {} : { quote }),
      ...(reader?.id === undefined ? {} : { readerId: reader.id }),
      ...(ownReceipt ? { ownReceipt: true as const } : {}),
    } satisfies BillPayConfirmDetail);
  }

  /** Asked of a part payment that leaves something owed; a resend keeps what was sent. */
  #ownReceiptAsked(preview: AllocationPreview): boolean {
    return (
      this.ownReceiptOffered &&
      !paysOnNewBill(preview) &&
      !this.confirmationLocked &&
      this.balance !== null &&
      (this.asked?.choice.kind ?? this.#choice().kind) !== "whole" &&
      compareDecimal(decimal(preview.applied), decimal(this.balance.outstanding)) < 0
    );
  }

  #ownReceiptChoice(): TemplateResult {
    const answers = [
      { value: "yes", answer: true, label: t("bill_pay.own_receipt_yes") },
      { value: "no", answer: false, label: t("bill_pay.own_receipt_no") },
    ];
    return html`<fieldset class="choice" data-pay-own-receipt ?disabled=${this.busy}>
      <legend>
        ${t("bill_pay.own_receipt")}<span class="required" aria-hidden="true">&#8288;*</span>
      </legend>
      <div class="options">
        ${answers.map(({ value, answer, label }) =>
          this.#radio("ownReceipt", value, label, this.ownReceipt === answer, () => {
            this.ownReceipt = answer;
          }),
        )}
      </div>
    </fieldset>`;
  }

  #invoiceLine(receipt: AllocationPreview | null) {
    const items = this.chosenWay === "items" && this.#choice().kind !== "whole";
    const warning = receipt === null ? nothing : this.#itemsReceiptWarning(receipt);
    return renderPayInvoiceChoice(items, this, warning, (name) => this.#emit(name));
  }

  #itemsReceiptWarning(preview: AllocationPreview): TemplateResult | typeof nothing {
    if (!paysOnNewBill(preview) || this.balance?.status !== "placed" || this.sentWithoutReceipt)
      return nothing;
    const said =
      this.printedCustomer === null
        ? t("bill_pay.items_own_bill_printed")
        : fill(t("bill_pay.items_own_bill_printed_full"), { customer: this.printedCustomer });
    return html`<p class="own-bill" data-pay-own-bill>${said}</p>`;
  }

  #confirmStep(asked: PayRequest, preview: AllocationPreview): SheetView {
    // A cash preview always carries its change, and a card's its charge.
    const cash: Cash | null =
      asked.pay.method === "cash"
        ? { pay: asked.pay, preview: { ...preview, change: preview.change! } }
        : null;
    const stepErrors =
      cash !== null && this.tipAttempted && this.tipMode === "part"
        ? tipErrors(this.tipAmount, cash)
        : new Map<Field, string>();
    const ownReceiptAsked = this.#ownReceiptAsked(preview);
    const unanswered = ownReceiptAsked && this.ownReceipt === null;
    const errors = this.#fieldErrors(stepErrors);
    const bottom = this.#bottomMessage(errors);
    const onReader = asked.card?.entry === "reader";
    const reader = this.handheld && onReader ? this.#readyReader() : null;
    const amount = (value: string) => html`<dd>${this.#money(value)}</dd>`;
    const body = html`${outsideCardSummary(asked.card?.entry === "manual" ? asked.card : {})}
      <p class="scope" data-pay-scope>${this.#scope()}</p>
      ${this.#itemsReceiptWarning(preview)}
      <dl class="allocation">
        <div class=${cash === null ? "headline" : ""} data-pay-applied>
          <dt>${t("bill_pay.applied")}</dt>
          ${amount(preview.applied)}
        </div>
        ${cash === null ? nothing : cashRows(cash)}
        ${
          this.tipsEnabled
            ? html`<div data-pay-tip>
                <dt>${t("bill_pay.tip")}</dt>
                ${amount(preview.tip)}
              </div>`
            : nothing
        }
        ${
          cash === null
            ? html`<div class="headline" data-pay-charged>
                <dt>${t("bill_pay.charged")}</dt>
                ${amount(preview.charged!)}
              </div>`
            : nothing
        }
      </dl>
      ${this.#equipmentRow(onReader)}
      ${
        cash !== null && offersTipFromChange(preview, this.tipsEnabled)
          ? this.#tipChoice(errors.get("tipAmount"), asked, cash)
          : nothing
      }
      ${ownReceiptAsked ? this.#ownReceiptChoice() : nothing}
      ${
        this.busy && asked.card?.entry === "reader" && !readerStopPending(this.readerStop)
          ? html`<p class="muted" role="status" data-pay-collecting>${t("card.collecting")}</p>`
          : nothing
      }`;
    const actions = html`<wt-form-actions slot="footer" .error=${bottom}
      >${recoveryLink(this.#shownRefusal)} ${this.#backButton()}
      <wt-button
        variant=${unanswered ? "secondary" : "primary"}
        data-pay-confirm
        .loading=${this.busy}
        .disabled=${
          this.busy || unanswered || stepErrors.size > 0 || this.#heldForEquipment(onReader)
        }
        @click=${() => void this.#take(asked, preview, cash)}
      >
        ${
          this.confirmationLocked
            ? t("bill_pay.recheck")
            : reader === null
              ? t("bill_pay.take")
              : this.#shownRefusal?.code === "declined"
                ? t("bill_pay.retry")
                : readerButtonLabel(reader.name, this.#money(preview.charged!))
        }
      </wt-button>
    </wt-form-actions>`;
    return { body, actions };
  }

  #backButton(): TemplateResult {
    return html`<wt-button
      slot="cancel"
      variant="secondary"
      data-pay-back
      .disabled=${this.busy || this.confirmationLocked}
      @click=${() => this.#back()}
    >
      ${t("action.back")}
    </wt-button>`;
  }

  /** The window's tip choices for `cash`, or with none the Cash screen's, which read it again. */
  #tipChoice(error: string | undefined, asked?: PayRequest, cash?: Cash): TemplateResult {
    return cashTipChoice({
      mode: this.tipMode,
      disabled: this.busy || this.confirmationLocked,
      sideways: cash === undefined && this.#landscape.matches,
      pick: (mode) => {
        if (!this.isConnected || !this.#active || this.busy) return;
        this.#pickTip(mode, asked, cash);
        this.#changedDraft();
      },
      amountField: () =>
        this.#input(
          "tipAmount",
          t("bill_pay.tip_amount"),
          this.tipAmount,
          (value) => {
            this.tipAmount = value;
            if (cash === undefined) this.#cashReread(true);
          },
          { required: true, error, submit: cash ? "[data-pay-confirm]" : "[data-pay-continue]" },
        ),
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-bill-pay-dialog": TillBillPayDialog;
  }
}
