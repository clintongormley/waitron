import { billPayDialogStyleSheets } from "./bill-pay-dialog-styles.js";
import { amountPay, amountPayStyles } from "./amount-pay.js";
import {
  otherCardEntry,
  otherCardPay,
  otherCardPayStyles,
  openingMachine,
} from "./other-card-pay.js";
import {
  billPayConfirmation,
  type BillPayConfirmDetail,
  type PayRequest,
  type PayWay,
} from "./bill-pay-confirmation.js";
import { BookingTakeOff, type KeepContext, type TakeOff } from "./booking-payments-pay.js";
import { offersOwnReceipt } from "./pay-own-receipt.js";
import {
  itemsField,
  itemsReceiptWarning,
  itemsContinue,
  itemsTitle,
  pickedDishCount,
  reviewedPicks,
  reconcileItemPicks,
  type PayLine,
} from "./items-pay.js";
import {
  quoteKeyOf,
  type TablePayQuote,
  type TablePayQuoteRequest,
} from "../state/table-pay-quote.js";
import type { PaymentSlipAction } from "./pay-equipment.js";
import { paidContribution, partPaidScreen } from "./part-paid.js";
import {
  lateCardRefusal,
  nextPaymentActions,
  payHeldNotices,
  refundNotice,
  uncertainPayment,
  type PayTaken,
  type RefundNotice,
} from "./payment-taken.js";
import { outsideCardFields, outsideCardValues } from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { SidewaysFoot } from "./sideways-foot.js";
import { PanelKeysFit, compactKeys } from "./compact-keys.js";
import {
  quietPay,
  quietPayFit,
  secondCardPay,
  quietTenderActions,
  quietTipBreakdown,
  quietWays,
  quietZeroPay,
} from "./quiet-pay.js";
import { payDeviceSheet, showPayDeviceSheet } from "./pay-device-sheet.js";
import type { SheetInvoicePrinter } from "./device-sheet.js";
import { footLine, recoveryLink } from "./recovery-refusal.js";
import { PayMessages } from "./bill-pay-messages.js";
import { showPayingGuest } from "./pay-paying-row.js";
import type { PayInvoice } from "./pay-invoice-line.js";
import { renderPayInvoiceChoice } from "./pay-items-invoice-line.js";
import { ownInvoiceAt, renderOwnReceiptChoice } from "./pay-own-invoice.js";
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  DEFAULT_TIP_RATES,
  compareDecimal,
  decimal,
  equalShare,
  formatMoney,
  type Decimal,
} from "@waitron/shared";
import {
  submitOnEnter,
  leaveCoordinatorFor,
  type WtDialog,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { guestShareView, type GuestBillFacts, type GuestBillView } from "../state/guest-bill.js";
import {
  GUEST_START,
  guestBillHeading,
  guestBillPanel,
  type GuestBillActions,
} from "./bill-pay-guest.js";
import { ShareGuests, type AskedOn } from "./bill-pay-share-guest.js";
import { TableTip } from "../state/agreed-tip.js";
import type { GuestShare } from "./guest-share.js";
import { guestTipLeavable, guestTipShown } from "../state/guest-tip.js";
import { payTipEditor, shownCardTip } from "./bill-pay-tip.js";
import { deferredButton } from "./bill-pay-deferred.js";
import * as ways from "./bill-pay-form.js";
import { barredLine, unavailableWhile } from "./unconfirmed-ways.js";
import { payInput, payRadio, type PayAmountName } from "./bill-pay-input.js";
import { payHeading, payScope } from "./bill-pay-scope.js";
import { payEquipmentRow, payNotice, payScanView, type SheetView } from "./pay-equipment.js";
import {
  cardWaitingView,
  DemoReaderStep,
  readerStopControl,
  readerStopPending,
  secondCardQuestion,
  sentCard,
  type BillReaderStopStatus,
  type ReaderStopControl,
  type SentCard,
  type SimulationOutcome,
} from "./card-waiting.js";
import type { PayNotice } from "./pay-equipment.js";
import { trackDialog } from "./track-dialog.js";
import { nextShareLabel } from "./next-share-label.js";
import { PEOPLE, SplitOpening, focusPayWay, splitEquallyScreen } from "./split-equally-pay.js";
import type { PayChild } from "../till-history-steps.js";
import type { PayHistory } from "./split-equally-pay.js";
import {
  paymentResult,
  payCaptureWarning,
  payCreditNotice,
  paymentsList,
  paymentsOnlyView,
} from "./bill-payments-list.js";
import { holdsOtherPayments, shareGivenBack, shareList, shareTitle } from "./share-pay.js";
import { paidFeedback, sharePaidScreen } from "./share-paid.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import type { CapabilityFlag } from "../layout.js";
import type { AllocationPreview, BillBalance } from "../api/payments-api.js";
import type {
  DeviceEquipment,
  EquipmentRole,
  TillCourse,
  TillOtherCardMachine,
} from "../api/device-session-api.js";
import { cashShort, moneyPlus, typedAmount, typedMoney } from "../state/bill-payment.js";
import type { CardEntry, PayChoice, PayMethod } from "../state/bill-payment.js";
import type { DeferredOffer } from "../state/deferred-close.js";
import type { ReopenedPaymentWay } from "../state/till-app-types.js";
import { overpaidOf } from "../state/bill-state.js";
import { ShareRun } from "../state/share-run.js";
import { itemsChoiceOf, paysOnNewBill, type PayItemsInvoice } from "../state/pay-for-items.js";
import {
  heldForEquipment,
  payNeedsReader,
  payPrinterOf,
  payRowWantsOpen,
  readyPayReader,
  type FixedReader,
  type PayPrinter,
} from "../state/pay-equipment.js";
import type { CardProvider } from "./tender-pay.js";
import { cardNotTaken, chargedOldAmount, type PayRefusal } from "./pay-refusal.js";
import { CASH_PANEL, cashDraft, cashPay } from "./cash-pay.js";
import {
  comparablePayment,
  leavePaymentDraft,
  paymentDraftScope,
  type PaymentDraft,
} from "./bill-pay-draft.js";
import { PayFeedback, payFieldErrors } from "./bill-pay-field-errors.js";
import type { Field, Method } from "./bill-pay-refusal-field.js";

export type { PayRefusal } from "./pay-refusal.js";
export type { PayLine } from "./items-pay.js";
export type { PayTaken, RefundNotice } from "./payment-taken.js";
export type { BillPayConfirmDetail, PayRequest, PayWay } from "./bill-pay-confirmation.js";

@customElement("till-bill-pay-dialog")
export class TillBillPayDialog extends LitElement {
  static override styles = [...billPayDialogStyleSheets, amountPayStyles, otherCardPayStyles];

  @property({ attribute: false }) panelInset = 0;

  @property({ attribute: false }) balance: BillBalance | null = null;
  @property({ attribute: false }) checkTimeOffered = false;
  @property({ attribute: false }) lines: PayLine[] = [];
  @property() way?: PayWay;
  @property() amount = "";
  /** What the last `bill-pay-preview` asked; with {@link preview}, the dialog asks for
   * confirmation. */
  @property({ attribute: false }) asked: PayRequest | null = null;
  @property({ attribute: false }) preview: AllocationPreview | null = null;
  @property() quoteContext = "";
  @property({ attribute: false }) checkedQuote: TablePayQuote | null = null;
  @property({ attribute: false }) refusal: PayRefusal | null = null;
  @property({ attribute: false }) taken: PayTaken | null = null;
  @property({ attribute: false }) guestBill: GuestBillView | null = null;
  /** What a guest's own share shows around it; null asks no guest on their share. */
  @property({ attribute: false }) guestFacts: GuestBillFacts | null = null;
  @property({ attribute: false }) refunded: RefundNotice | null = null;
  @property({ type: Boolean }) showsRefundAcknowledgment = false;
  @property({ type: Boolean }) paymentsOnly = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) readerPaymentInFlight = false;
  @property({ type: Boolean }) sumUpConnected = false;
  @property({ attribute: false }) otherCardMachines: readonly TillOtherCardMachine[] = [];
  @property({ attribute: false }) otherCardMachineVenue?: string;
  @state() private otherCardMachineId?: string;
  @property({ attribute: false }) readerStop: BillReaderStopStatus | null = null;
  @property({ attribute: false }) readerStopRefusal: PayRefusal | null = null;
  @property({ attribute: false }) paymentSlip?: PaymentSlipAction;
  @property({ type: Boolean }) ownReceiptOffered = false;
  @property({ type: Boolean }) invoiceChoiceOffered = false;
  @property({ type: Boolean }) invoiceReadOnly = false;
  @property({ attribute: false }) invoice: PayInvoice | null = null;
  /** The full invoice the bill holds, offered or not: what a payer's own one is and how it goes. */
  @property({ attribute: false }) savedInvoice: PayInvoice | null = null;
  /** Pay for items' choice where the box says the items start as a full invoice; null elsewhere. */
  @property({ attribute: false }) itemsInvoice: PayItemsInvoice | null = null;
  /** A part payer's own receipt, the bill's until they choose otherwise; null leaves it the bill's. */
  @property({ attribute: false }) ownInvoice: PayItemsInvoice | null = null;
  @property({ attribute: false }) simplifiedLimit: string | null = null;
  /** The customer a printed bill's full invoice names; null for a receipt or a bill not printed. */
  @property({ attribute: false }) printedCustomer: string | null = null;
  @property({ attribute: false }) receiptLanguage: string | null = null;
  // Null sends a newly needed receipt choice to cash confirmation or holds a separate-machine payment.
  @state() private ownReceipt: boolean | null = null;
  @property({ type: Boolean }) confirmationLocked = false;
  @property({ attribute: false }) sentMachineName?: string;
  @property({ attribute: false }) itemsBarred: StringKey | null = null;
  /** A Counter bill with no receipt; read with a `placed` balance. */
  @property({ type: Boolean }) sentWithoutReceipt = false;
  /** A Counter order: an equal share asks for the people still to pay, where a table's Pay opens
   * Split equally. */
  @property({ type: Boolean }) counter = false;
  /** The printed bill this window paid from was credited, as the till words it; null if not. */
  @property({ attribute: false }) credited: string | null = null;
  @property({ type: Boolean }) tipsEnabled = true;
  @property({ attribute: false }) tipRates: readonly string[] = DEFAULT_TIP_RATES;
  /** The provider of this device's card reader, which a card is charged on; `none` takes a card on
   * a separate terminal, keyed by hand. */
  @property() cardReader: CardProvider = "none";
  @property({ type: Boolean }) takesCash = true;
  /** A reader card on this bill has no answer: Cash and Other card machine are greyed out. */
  @property({ type: Boolean }) readerUnanswered = false;
  @state() private tappedOver: PayRefusal | null = null;
  @property({ attribute: false }) receiptGuests: number | null = null;
  @property({ type: Boolean }) handheld = false;
  @property({ attribute: false }) notice: PayNotice | null = null;
  /** On a handheld, whether the profile takes a card on a reader, whether or not one is held. */
  @property({ type: Boolean }) takesReaderCard = false;
  @property({ type: Boolean }) takesManualCard = false;
  @property() tableName = "";
  @property({ attribute: false }) openingBack = "";
  @property({ attribute: false }) paidBack = "";
  @property({ attribute: false }) courses: readonly TillCourse[] = [];
  @property({ attribute: false }) counterZoneName = "";
  @property({ attribute: false }) zeroClose?: () => Promise<void>;
  @property({ attribute: false }) takeOff?: TakeOff;
  @property({ attribute: false }) keep?: KeepContext;
  @property({ type: Boolean }) quiet = false;
  @property({ type: Boolean }) printedTableBill = false;
  @property() billName = "";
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
  @state() private chosenMethod: Method = "cash";
  @state() private tendered = "";
  @state() private cashTyped = false;
  #cashDue: string | null = null;
  #cashPressed = false;
  #methodBeforeCash: Method = "cash";
  #keyRead = false;
  @state() private cardTip = "";
  @state() private externalRef = "";
  @state() private outside: OutsideCardDetails = {};
  readonly #feedback = new PayFeedback(this);
  readonly #messages = new PayMessages(() => ({
    refusal: this.#shownRefusal,
    method: this.method,
    cardSent: this.asked?.pay.method === "card",
    way: this.chosenWay,
    amountStep: this.amountStep !== null,
    splitsOnScreen: this.#splitsOnScreen,
    checkTime: this.checkTimeOffered,
  }));
  readonly #takeOff = new BookingTakeOff(this);
  @state() private selectedAmount: PayAmountName | null = null;
  readonly #landscape = new SidewaysFoot(this, "data-quiet-pay-");
  readonly #compactKeys = compactKeys(this);
  readonly #cashFit = new PanelKeysFit(this, this.#compactKeys, CASH_PANEL);
  readonly #payFit = quietPayFit(this);
  readonly #demoReader = new DemoReaderStep(this);
  get #shownRefusal(): PayRefusal | null {
    if (!this.#feedback.shows("refusal")) return null;
    if (this.refusal !== null || !this.#opening || (this.quietEntry && !this.#beforeManual))
      return this.refusal;
    return this.#openingQuote()?.refusal ?? null;
  }
  @state() private askingSecondCard = false;
  @state() private rowOpen = false;
  @state() private guest = GUEST_START;
  @state() private quietEntry = false;
  @state() private quietTip = false;
  @state() private amountStep: "amount" | "amount-review" | null = null;
  #quoteKey = "";
  #quotedRequest: TablePayQuoteRequest | null = null;
  #lastItemsQuote: TablePayQuote | null = null;
  #quoteTimer?: ReturnType<typeof setTimeout>;
  @state() private scanning: false | "untracked" | "qr" = false;
  /** After a payment that leaves money owing: a handheld's sheet offers the next guest in place of
   * the form, and on a phone or a till a guest's equal share shows Paid. */
  @state() private nextOffered = false;
  @state() private splitShown: SplitOpening | null = null;
  @property({ attribute: false }) payHistory?: PayHistory;
  @property({ attribute: false }) qrHistory?: Pick<
    PayHistory,
    "enterPayChild" | "backFromPayChild" | "retirePayChild"
  >;
  @state() private shareWays = false;
  #rowWanted = false;
  #run = new ShareRun();
  /** The app's own, so a tip agreed on a bill, and the language its guests last picked, outlast Pay
   * closing. */
  @property({ attribute: false }) tableTip = new TableTip();
  readonly #guests = new ShareGuests(() => this.tableTip);
  /** The bill this Pay last showed: one the box has since replaced it with may already hold the
   * table's tip while this still shows the bill replaced. */
  #shownBill: string | undefined;
  #guestUp = false;
  /** The paying guest's row last brought into view, so a waiter's own scrolling is left alone. */
  #shownPaying = -1;
  #afterTaken: "next" | "editing" | null = null;
  /** Pay returns to Whole bill while a card is pending. Paid still belongs to the original choice. */
  #takenWay?: PayWay;
  #paidStep = false;
  #receiptPrinterForTaken?: PayPrinter;
  #invoiceForTaken?: PayInvoice;
  /** The full invoice sent with the last own receipt, null for a receipt; unset when none was sent. */
  #sentOwnInvoice?: PayInvoice | null;

  #leave?: LeaveCoordinator;
  #entry?: DraftScope<PaymentDraft>;
  #entryBaseline?: PaymentDraft;
  #cash?: DraftScope<string>;
  #manual?: DraftScope<PaymentDraft>;
  #beforeManual?: PaymentDraft;
  #active = true;
  #sent: SentCard | null = null;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || !this.#active || this.busy) return false;
    if (reason === "escape" && this.#demoReader.open) {
      this.#demoReader.cancel();
      return false;
    }
    const step = this.scanning === "qr" ? "qr" : this.guest.step;
    if (reason === "escape" && step) {
      this.#backFromChild(step);
      return false;
    }
    if (
      reason === "escape" &&
      this.showsRefundAcknowledgment &&
      this.#backFromChild("refund-acknowledgment")
    )
      return false;
    if (reason === "escape" && this.#paidStep && this.#backFromChild("paid")) return false;
    const child = this.askingSecondCard
      ? "second-card"
      : (this.#tenderChild() ??
        (this.#opening ? (this.amountStep ?? this.#itemsChild()) : undefined));
    if (reason === "escape" && child) {
      this.#backFromChild(this.preview === null ? child : "confirm");
      return false;
    }
    return (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#demoReader.clear();
    clearTimeout(this.#quoteTimer);
    this.#quoteKey = "";
    this.#lastItemsQuote = null;
    this.#disposeDrafts();
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #disposeDrafts(): void {
    this.#entry?.dispose();
    this.#cash?.dispose();
    this.#manual?.dispose();
    this.#entry = this.#cash = this.#manual = undefined;
  }

  #draft(beforeManual = true): PaymentDraft {
    if (beforeManual && this.#beforeManual) return this.#beforeManual;
    return {
      way: this.chosenWay,
      picks: [...this.picks],
      amount: this.typedAmountValue,
      people: this.people,
      method: this.#cashScreen ? this.#methodBeforeCash : this.chosenMethod,
      tendered: this.#cashScreen ? "" : this.tendered,
      cardTip: this.cardTip,
      externalRef: this.externalRef,
      otherCardMachineId: this.otherCardMachineId,
      outside: this.outside,
    };
  }

  #comparable(value: PaymentDraft): string {
    return comparablePayment(
      value,
      this.tipsEnabled,
      ways.keyed(this, value.method),
      this.sumUpConnected,
      this.quiet && this.#tipsOnCard,
    );
  }

  #restore(value: PaymentDraft): void {
    this.chosenWay = value.way;
    this.picks = new Map(value.picks);
    this.typedAmountValue = value.amount;
    this.people = value.people;
    this.chosenMethod = value.method;
    this.tendered = value.tendered;
    this.cardTip = value.cardTip;
    this.externalRef = value.externalRef;
    this.otherCardMachineId = value.otherCardMachineId;
    this.outside = value.outside;
    this.#feedback.attempted = false;
    this.#feedback.editedTendered = false;
  }

  #syncDrafts(): void {
    if (!this.isConnected || !this.#active) return;
    this.#leave ??= leaveCoordinatorFor(this);
    if (!this.#entry) {
      this.#entryBaseline ??= this.#draft();
      this.#entry = paymentDraftScope(
        this.#leave,
        this,
        () => this.#draft(),
        (value) => this.#comparable(value),
        (value) => this.#restore(value),
      );
      this.#entry?.commit(this.#entryBaseline);
    }
    if (this.#cashScreen)
      this.#cash ??= cashDraft(
        this.#leave,
        this,
        () => this.tendered,
        (value) => {
          this.tendered = value;
          this.cashTyped = false;
        },
      );
    if (this.#beforeManual && !this.#manual)
      this.#manual = paymentDraftScope(
        this.#leave,
        this.#beforeManual,
        () => this.#draft(false),
        (value) => this.#comparable(value),
        (value) => this.#restore(value),
        this,
      );
  }

  #dropTip(onWhole = this.chosenWay === "whole"): void {
    this.#guests.waiterTip(onWhole);
    this.cardTip = "";
    this.quietTip = false;
    this.#changedDraft();
  }

  /** Only a tip the waiter typed survives a change of way, and only to Whole bill, where it replaces
   * the agreed one. */
  #chooseWay(way: PayWay): void {
    if (way !== this.chosenWay && (way !== "whole" || this.#guests.tippedOn !== null))
      [this.cardTip, this.quietTip] = ["", false];
    if (way === "whole" && way !== this.chosenWay && this.cardTip !== "")
      this.#guests.waiterTip(true);
    this.chosenWay = way;
  }

  #changedDraft(): void {
    if (lateCardRefusal(this)) this.#feedback.dismiss("late");
    this.#retireSecondCard();
    this.#entry?.changed();
    this.#manual?.changed();
  }

  #close(event?: Event): void {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.#active || this.busy) return;
    this.#active = false;
    this.#disposeDrafts();
    this.#emit("bill-pay-close");
  }

  #requestClose(): void {
    if (!this.isConnected || !this.#active || this.busy) return;
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation");
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (this.cardReader !== "simulator" || this.busy || this.confirmationLocked)
      this.#demoReader.clear();
    if (changed.has("preview") || changed.has("checkedQuote")) this.#demoReader.cancel();
    if (changed.has("guestBill") && changed.get("guestBill") == null) this.guest = GUEST_START;
    const bill = this.balance?.workingOrderId;
    if (bill !== undefined && bill !== this.#shownBill) {
      this.#shownBill = bill;
      this.tableTip.showing(bill);
    }
    this.#askAgain();
    if (this.#guests.asking) {
      if (
        !this.#paysOn(this.#guests.asking) ||
        !this.#tipByCard ||
        !guestTipLeavable(this.#shareAmount())
      )
        this.#stopAsking();
    } else if (this.guest.step && !guestTipShown(this.guestBill, this.#tipByCard))
      this.#retireGuestTip();
    if (
      this.#cash &&
      !this.busy &&
      !this.confirmationLocked &&
      (!this.takesCash || this.readerUnanswered)
    ) {
      if (this.preview !== null) this.leavePayChild("confirm");
      this.#retireTender();
      if (this.#entryBaseline?.method === "cash") {
        this.#entryBaseline = { ...this.#entryBaseline, method: ways.methodsOf(this)[0] ?? "card" };
        this.#entry?.commit(this.#entryBaseline);
      }
    }
    if (this.#beforeManual && !this.busy && !this.confirmationLocked && !ways.canKeyCard(this))
      this.#retireTender();
    if (changed.has("confirmationLocked") && this.confirmationLocked && this.#tenderChild())
      this.payHistory?.retirePayChild("refund-acknowledgment");
    if (
      changed.has("preview") &&
      this.preview !== null &&
      changed.get("preview") == null &&
      this.#tenderChild() &&
      !this.confirmationLocked &&
      !this.busy
    )
      this.payHistory?.enterPayChild("confirm");
    if (
      !this.busy &&
      !this.confirmationLocked &&
      this.method === "card" &&
      changed.get("takesReaderCard") === true &&
      !this.takesReaderCard
    )
      this.#retireSecondCard();
    if (changed.has("way") || changed.has("handheld")) this.chosenWay = this.way ?? "whole";
    if (this.handheld) {
      const offered = ways.methodsOf(this);
      if (changed.has("handheld") || !offered.includes(this.chosenMethod))
        this.chosenMethod = offered[0] ?? "card";
    } else if (changed.has("takesCash")) this.chosenMethod = this.takesCash ? "cash" : "card";
    if (changed.has("amount")) this.typedAmountValue = this.amount;
    if (
      changed.has("way") &&
      this.quiet &&
      this.counter &&
      this.way === "contribution" &&
      this.asked === null &&
      !this.busy
    )
      this.#openAmount(this.amount);
    if (!this.quiet && changed.has("asked") && this.asked === null) this.ownReceipt = null;
    const reviewingItems = this.itemsReview && (this.#opening || this.showsRefundAcknowledgment);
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
      this.ownReceipt = this.amountStep === null ? null : false;
      this.#feedback.reset();
      this.#feedback.editedTendered = false;
      this.selectedAmount = null;
    }
    if (!this.busy && this.asked === null && !this.confirmationLocked) {
      const before = (changed.get("lines") as PayLine[] | undefined) ?? this.lines;
      const picks = reconcileItemPicks(before, this.lines, this.picks);
      this.itemsReview &&= pickedDishCount(picks) >= pickedDishCount(this.picks);
      this.picks = picks;
    }
    if (
      !this.busy &&
      !this.confirmationLocked &&
      this.quiet &&
      (this.#opening || reviewingItems || this.preview !== null) &&
      this.chosenWay === "items" &&
      this.itemsBarred !== null
    ) {
      if (this.preview !== null) this.leavePayChild("confirm");
      else {
        this.#retireTender();
        this.leavePayChild("items");
        this.payHistory?.retirePayChild("items", "pay");
      }
    }
    if (reviewingItems && !this.itemsReview && !this.busy) {
      this.#feedback.attempted = false;
      if (this.#tenderChild()) this.#retireTender();
      else this.quietEntry = false;
      this.payHistory?.retirePayChild("items-review", "items");
    }
    if (this.#opening && this.#itemsChild() === "items" && !this.quietEntry)
      this.payHistory?.enterPayChild("items");
    const cashQuote = this.#cashScreen ? this.#openingQuote() : null;
    const cashFigure = cashQuote?.preview ?? cashQuote?.cash;
    if (cashFigure != null) this.#cashDue = cashFigure.applied;
    const wasPending = (changed.get("taken") as PayTaken | null | undefined)?.pending !== undefined;
    if (changed.has("refusal")) {
      if (chargedOldAmount(this.refusal)) this.#retireTender();
      this.#feedback.newRefusal();
      if (this.refusal?.field === "otherCardMachineId") this.otherCardMachineId = undefined;
      // Quote again if Continue finds the cash short despite the screen's checked price.
      if (this.#cashScreen && cashShort(this.refusal) && cashQuote?.preview != null)
        this.#quoteKey = "";
      if ((this.#run.cardInProgress || wasPending) && cardNotTaken(this.refusal)) this.#endRun();
    }
    if (changed.has("taken") && this.taken?.settled === true)
      this.#run.received(changed.get("taken") as PayTaken, this.#printer());
    if (changed.has("taken") && this.taken !== null) {
      const asked = (changed.has("asked") ? changed.get("asked") : this.asked) as PayRequest | null;
      if (!this.taken.settled)
        this.#takenWay = this.chosenWay === "items" ? asked?.choice.kind : this.chosenWay;
      this.#receiptPrinterForTaken = this.#printer() ?? undefined;
      const sent = this.#sentOwnInvoice;
      this.#invoiceForTaken = (sent === undefined ? this.savedInvoice : sent) ?? undefined;
      if (!this.handheld && wasPending && this.taken.settled && !this.showsTaken)
        this.#afterTaken = "editing";
      else this.#accept(this.taken);
    }
    if (changed.has("preview") && this.preview === null) {
      this.payHistory?.retirePayChild("confirm");
      if (this.scanning === "qr") this.#finishScan();
    }
    if (changed.has("refunded") && this.refunded !== null) {
      if (this.refunded.state === "completed") this.#endRun();
    }
    if (changed.has("balance") || changed.has("taken"))
      this.#run.recorded(this.balance?.payments ?? []);
    if (changed.has("balance") && shareGivenBack(this.balance, this.#run)) this.#shareLost();
    if (changed.has("balance") && !this.#owing()) this.nextOffered = false;
    const wanted = this.#rowWantsOpen();
    // The sheet asked for under a guest's screen was not drawn: it opens as Pay shows.
    const guestLeft = this.#guestUp;
    this.#guestUp = this.guestBill !== null || this.#guestShare() !== null;
    if ((wanted && !this.#rowWanted) || (guestLeft && !this.#guestUp && this.rowOpen))
      this.openEquipmentRow();
    this.#rowWanted = wanted;
    if (changed.has("busy") && !this.busy) [this.#sent, this.#cashPressed] = [null, false];
    if (changed.has("readerPaymentInFlight") && this.readerPaymentInFlight && this.#sent !== null)
      this.#sent.at = Date.now();
    if (changed.has("busy") && this.busy) {
      if (this.#entryBaseline) this.#entry?.commit(this.#entryBaseline);
    }
    const before = changed as Map<PropertyKey, unknown>;
    if (before.get("ownReceipt") === true && !this.ownReceipt)
      this.#emit("pay-own-receipt-cleared");
    if (before.get("amountStep") === "amount-review") this.#emit("pay-own-review-left");
    this.#syncDrafts();
    this.#syncPaidStep();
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

  get showsTaken(): boolean {
    return (
      this.taken !== null &&
      this.#afterTaken === null &&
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
    this.#stopAsking("split");
    this.#retireTender("split");
    this.quietEntry = false;
    this.#openSplit();
  }

  /** Only the `taken` that arrives counts toward the run of shares, so the app's own earlier call
   * counts nothing. */
  #accept(taken: PayTaken | null): void {
    if (taken !== null) {
      if (this.payHistory || this.#beforeManual) this.#retireTender();
      this.itemsReview = false;
      this.payHistory?.retirePayChild("items", "pay");
      this.payHistory?.retirePayChild("amount", "pay");
      this.amountStep = null;
    }
    this.#afterTaken = null;
    this.#startAgain();
    if (taken?.pending !== undefined && this.#widePending) this.chosenWay = "whole";
    if (taken !== null && (this.handheld || (this.#splitsOnScreen && taken.pending === undefined)))
      this.#offerNext(taken);
    else if (taken !== null) this.#run.end();
    this.#entryBaseline = this.#draft();
    this.#entry?.commit(this.#entryBaseline);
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
    this.#feedback.editedTendered = false;
    this.selectedAmount = null;
    if (refusalDismissed) this.#feedback.dismiss("refusal");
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
    if (method === "cash")
      return { choice, pay: { method: "cash", tendered: typedAmount(this.tendered)! } };
    const tip = this.tipsEnabled ? typedAmount(this.cardTip) : null;
    const pay: PayMethod = tip === null ? { method: "card" } : { method: "card", addedTip: tip };
    if (!ways.keyed(this, method)) return { choice, pay, card: { entry: "reader" } };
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

  get #tipsOnCard(): boolean {
    return this.tipsEnabled && (ways.readerCard(this) || ways.canKeyCard(this));
  }

  #canAsk(): boolean {
    if (
      (this.chosenWay === "whole" || (this.quiet && this.chosenWay === "contribution")) &&
      !this.#owing()
    )
      return false;
    if (this.chosenWay === "share" && this.#splitsOnScreen && !PEOPLE.test(this.people.trim()))
      return false;
    return ways.takesAny(this);
  }

  /** Pay with the device sheet names, when the payment is taken, the reader the sheet shows, and
   * sends no card on the reader while it shows none ready; a till's other Pay names no reader, so
   * the box charges the reader the till holds. */
  get #namesShownReader(): boolean {
    return this.handheld || this.quiet;
  }

  #cardOnReader(method: Method): boolean {
    return method === "card" && !ways.keyed(this, method);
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
    if (this.#opening) return payNeedsReader(this);
    return payRowWantsOpen(this.equipment, this.fixedReader);
  }

  #ownErrors(method = this.method): Map<Field, string> {
    return payFieldErrors(method, {
      way: this.chosenWay,
      picked: this.picks.size,
      amount: this.typedAmountValue,
      people: this.people,
      tendered: this.tendered,
      cardTip: this.tipsEnabled ? this.cardTip : "",
    });
  }

  #changed(field: Field): void {
    if (this.amountStep === null && (field === "amount" || field === "people" || field === "lines"))
      this.ownReceipt = null;
    if (this.#messages.field() === field) this.#feedback.dismiss("refusal");
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  async #continue(): Promise<void> {
    if (!this.isConnected || !this.#active || this.busy || !this.#canAsk()) return;
    const onReader = this.#cardOnReader(this.method);
    if (this.#beforeManual && !this.#manualCard()) return;
    if (this.#heldForEquipment(onReader) || this.#lacksShownReader(onReader)) return;
    this.#feedback.press("refusal", "late");
    if (this.#ownErrors().size > 0) {
      await this.#feedback.focus(this.shadowRoot!);
      return;
    }
    if (this.method !== "cash" && !this.confirmationLocked && this.#cardInProgress()) {
      this.askingSecondCard = true;
      this.payHistory?.enterPayChild("second-card");
      await this.#focusButton("[data-pay-card-ask-take]");
      return;
    }
    this.#send();
  }

  async #focusButton(selector: string, child = "wt-button"): Promise<void> {
    await this.updateComplete;
    const host = this.shadowRoot!.querySelector<LitElement>(selector);
    await host?.updateComplete;
    const button = host?.shadowRoot?.querySelector<LitElement>(child) ?? host;
    await button?.updateComplete;
    button?.shadowRoot?.querySelector("button")?.focus();
  }

  #retireSecondCard(): void {
    if (!this.askingSecondCard) return;
    this.shadowRoot?.querySelector("till-device-sheet")?.hide();
    this.askingSecondCard = false;
    this.payHistory?.retirePayChild("second-card");
    if (this.scanning === "qr") this.#finishScan();
  }

  #cardInProgress(): boolean {
    return (this.balance?.payments ?? []).some(
      (payment) => payment.method === "card" && payment.state === "pending",
    );
  }

  #send(): void {
    const secondReader = this.askingSecondCard && this.#splitsOnScreen && this.method === "card";
    this.#retireSecondCard();
    if (!this.confirmationLocked && ways.barred(this, this.method))
      return void (this.tappedOver = this.#shownRefusal);
    if (secondReader && this.#lacksShownReader(true)) return;
    this.#cashPressed = this.#opening && this.#cashTakes();
    if (this.#opening && (!this.quietEntry || this.#cashPressed || this.#beforeManual)) {
      const quote = this.#openingQuote();
      const manualCard = this.#beforeManual ? this.#manualCard() : undefined;
      if (quote?.preview != null && (!this.#beforeManual || manualCard))
        void this.#take(quote.request.asked, quote.preview, quote, manualCard);
      return;
    }
    this.#emit("bill-pay-preview", this.#request());
  }

  get #widePending(): boolean {
    return this.#splitsOnScreen && !this.handheld && this.taken?.pending !== undefined;
  }

  get #opening(): boolean {
    return (
      this.quiet &&
      !this.paymentsOnly &&
      overpaidOf(this.balance) === null &&
      !this.showsRefundAcknowledgment &&
      !this.scanning &&
      !this.nextOffered &&
      !this.confirmationLocked &&
      (this.taken === null ||
        this.#widePending ||
        this.#afterTaken === "editing" ||
        (this.#afterTaken === "next" &&
          (this.#splitsOnScreen || paidContribution(this.balance, this.taken) !== undefined))) &&
      this.preview === null &&
      (!this.askingSecondCard || this.#splitsOnScreen)
    );
  }

  get #cashScreen(): boolean {
    return this.quietEntry && this.chosenMethod === "cash";
  }

  /** One press checks and takes the cash shown, unless a newly needed own-receipt question needs
   * the window first. */
  #cashTakes(): boolean {
    const shown = this.#cashScreen ? this.#openingQuote()?.preview : null;
    if (shown == null) return false;
    return !(this.#ownReceiptAsked(shown) && this.ownReceipt === null);
  }

  #quoteRequest(): TablePayQuoteRequest | null {
    if (this.amountStep === "amount") return null;
    const standalone = this.#beforeManual !== undefined;
    const reader = ways.readerCard(this);
    const manualTip =
      ways.canKeyCard(this) && this.tipsEnabled && typedAmount(this.cardTip) !== null;
    const itemsWithoutReader = this.#itemsOnScreen && !reader && !standalone && !manualTip;
    const manual =
      standalone || (!reader && ways.canKeyCard(this) && (!itemsWithoutReader || !this.takesCash));
    const method = this.#cashScreen ? "cash" : "card";
    const errors = this.#ownErrors(method);
    const invalidTip = errors.delete("cardTip");
    const card = method === "card" && (manual || reader) && !invalidTip;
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
        : standalone || (manual && method === "card")
          ? { ...this.#request("manual"), card: { entry: "manual" } as const }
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
    return this.preview ?? (this.quietEntry ? null : this.#quoteForChoice());
  }

  #quoteForChoice(): AllocationPreview | null {
    const quote = this.checkedQuote;
    return quote?.request.context === this.quoteContext &&
      JSON.stringify(quote.request.asked.choice) === JSON.stringify(this.#choice())
      ? (quote.preview ?? quote.cash)
      : null;
  }

  override updated(): void {
    this.#shownPaying = showPayingGuest(
      this.shadowRoot!,
      this.#shownPaying,
      this.#landscape.matches,
    );
    const picking = this.chosenWay === "items" && this.picks.size > 0;
    if (!picking || this.#lastItemsQuote?.request.context !== this.quoteContext)
      this.#lastItemsQuote = null;
    if (this.busy || !this.#opening) return;
    const request = this.#quoteRequest();
    const quote = this.#openingQuote(request);
    if (picking && quote !== null) {
      if (quote.preview !== null || quote.cash !== null) this.#lastItemsQuote = quote;
      else if (this.itemsReview && quote.refusal !== null) this.#lastItemsQuote = null;
    }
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

  override render() {
    const moving = this.paymentsOnly
      ? null
      : (this.#demoReader.render() ??
        this.#splitScreen() ??
        this.#paidScreen() ??
        this.#cardWaiting());
    const share = moving === null ? this.#guestShare() : null;
    const whole = moving === null && !this.paymentsOnly ? this.guestBill : null;
    const guest = share ? guestShareView(this.guestFacts!, this.balance) : whole;
    const panel = moving ?? (guest && this.#guestPanel(guest, share));
    const opening =
      this.#opening ||
      panel !== null ||
      (this.busy && (this.#cashPressed || (this.#beforeManual && !this.confirmationLocked)));
    const view = opening
      ? undefined
      : this.showsRefundAcknowledgment
        ? { body: html`<slot name="refund-acknowledgment"></slot>`, actions: nothing }
        : this.paymentsOnly
          ? paymentsOnlyView(this.#payments(), this.#messages.bottom(), () => this.#requestClose())
          : this.scanning
            ? payScanView(
                this,
                () => this.#backFromScan(),
                this.handheld ? this.notice : null,
                () => this.#finishScan(),
              )
            : this.#body();
    return html`<wt-dialog
      ${trackDialog()}
      .panelInset=${this.panelInset}
      ?data-pay-docked=${this.panelInset > 0}
      .open=${this.#active}
      .fullScreen=${opening}
      .heading=${opening ? "" : payHeading(this)}
      .ariaLabel=${opening ? (guest === null ? t("action.pay") : guestBillHeading(guest, this.#guestState(share), share)) : ""}
      .dismissible=${!this.busy}
      .beforeClose=${this.#entry ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => this.#close(event)}
    >
      ${
        panel ??
        (view === undefined
          ? this.#quietPay()
          : html` <div class="body">
                ${payCreditNotice(this.credited)} ${view.body}
                ${readerStopControl(this.#stopControl())}
              </div>
              ${view.actions}`)
      }
    </wt-dialog>`;
  }

  get #tipByCard(): boolean {
    // The box refuses a hand-keyed card from a device whose profile does not take one.
    return this.tipsEnabled && (ways.readerCard(this) || this.takesManualCard);
  }

  #guestPanel(view: GuestBillView, share: GuestShare | null): TemplateResult {
    const actions: GuestBillActions = {
      history: this.payHistory,
      change: (guest) => {
        this.guest = guest;
        this.tableTip.picked(guest.picked);
      },
      back: (step) => this.#backFromChild(step),
      done: (tip, percent) => {
        this.#retireGuestTip();
        if (share === null) this.#guests.agree(tip, percent, this.balance?.payments ?? []);
        else this.#guests.handedBack(tip, share.amount);
        if (tip !== null) {
          this.cardTip = tip;
          this.#changedDraft();
        }
        if (share === null) return this.#emit("bill-pay-guest-done");
        this.requestUpdate();
        void this.#focusButton("wt-top-bar");
      },
    };
    return guestBillPanel(
      view,
      this.#guestState(share),
      this.#tipByCard,
      actions,
      share,
      this.tipRates,
    );
  }

  /** A guest's share opens in the language last picked on its bill, which outlasts this Pay. */
  #guestState(share: GuestShare | null) {
    if (share === null) return this.guest;
    return { ...this.guest, picked: this.guest.picked ?? this.tableTip.language };
  }

  /** Asks the guest whose share it now is, starting from no tip: one chosen at an earlier price, or
   * by an earlier guest, is not theirs. */
  #askGuest(): void {
    const on = this.#itemsChild() === "items-review" ? "items" : "share";
    if (!this.#splitsOnScreen || (on === "share" && this.chosenWay !== "share")) return;
    if (this.guestFacts === null || !this.#tipByCard) return;
    [this.cardTip, this.quietTip] = ["", false];
    this.#guests.ask(on);
  }

  /** A tip a guest chose on their share goes once the box prices that share otherwise, and the guest
   * is asked again. Cash takes no tip, so the waiter is left there until they go back. */
  #askAgain(): void {
    const on = this.#guests.tippedOn;
    if (on === null || !this.#paysOn(on) || this.#cashScreen) return;
    if (!this.#opening || this.splitShown !== null || this.busy) return;
    if (!this.#guests.repriced(this.#quoteForChoice()?.applied)) return;
    this.#retireTender();
    this.#dropTip(false);
    this.#askGuest();
  }

  #paysOn(on: AskedOn): boolean {
    return on === "share" ? this.#sharePay : this.#itemsChild() === "items-review";
  }

  #stopAsking(next?: "split"): void {
    if (this.guest.step) this.#retireGuestTip(next);
    this.#guests.stop();
  }

  #guestShare(): GuestShare | null {
    if (!this.#guests.asking || !this.#opening || this.splitShown) return null;
    if (this.#guests.asking !== "share")
      return this.#guests.items(this.#shareAmount(), this.balance);
    if (!this.#sharePay) return null;
    return this.#guests.share(this.#shareAmount(), this.#run, this.people, this.balance);
  }

  #shareAmount(): string | null {
    return this.#quoteForChoice()?.applied ?? this.#quietAmount();
  }

  #secondCard() {
    return secondCardQuestion(
      this.busy,
      () => this.#backFromChild("second-card"),
      () => {
        if (this.isConnected && this.#active && !this.busy && this.askingSecondCard) this.#send();
      },
    );
  }

  #quietPay(): TemplateResult {
    const devices = () =>
      payDeviceSheet(this, this.busy || this.confirmationLocked, (open) => (this.rowOpen = open));
    if (this.askingSecondCard)
      return secondCardPay(
        this,
        this.#openingQuote()?.preview?.charged,
        devices(),
        this.#payments(),
        this.#secondCard(),
        this.#footLine(this.#bottom(this.#messages.bottom() || this.#late)),
        () => this.#requestClose(),
        { run: () => this.#quietMethod("cash"), ...unavailableWhile(this.readerUnanswered) },
      );
    if (this.zeroClose)
      return quietZeroPay(this, this.zeroClose, this.#money("0.00"), () => this.#requestClose());
    if (this.#takeOff.shown)
      return this.#takeOff.step({
        balance: this.balance,
        billName: this.billName,
        take: this.takeOff,
        keep: this.keep,
      });
    if (this.#cashScreen) return this.#cashPay();
    if (this.#beforeManual) return this.#otherCardPay();
    if (this.amountStep === "amount") return this.#amountPay();
    const reviewingAmount = this.amountStep === "amount-review";
    const request = this.#quoteRequest();
    const quote = this.#openingQuote(request);
    const { preview: checked, cash: cashChecked } = quote ?? {};
    const items = this.chosenWay === "items";
    const emptyItems = items && this.picks.size === 0;
    const reviewItems = this.#itemsOnScreen && this.itemsReview && !emptyItems;
    const partItems = reviewItems && this.#choice().kind === "items";
    const itemsUnpriced = items && checked == null && cashChecked == null;
    const receipt = this.#receiptQuote();
    const ownReceipt = receipt !== null && this.#ownReceiptAsked(receipt);
    // A previous price is display only. Charge and Cash still need the current quote.
    const previous =
      (!partItems || quote?.refusal == null) &&
      itemsUnpriced &&
      request !== null &&
      this.#lastItemsQuote?.request.context === request.context
        ? this.#lastItemsQuote
        : null;
    const shownCard = checked ?? previous?.preview;
    const shownCash = cashChecked ?? previous?.cash;
    const base = shownCard?.applied ?? shownCash?.applied ?? this.#quietAmount();
    const card = ways.readerCard(this);
    const tip = shownCardTip(this.#tipsOnCard, shownCard?.tip, this.cardTip);
    const includingTip = (value: string) =>
      this.#money(tip === null ? value : moneyPlus(value, tip));
    const amount =
      shownCard?.charged != null
        ? this.#money(shownCard.charged)
        : base === null
          ? ""
          : includingTip(base);
    const checks = this.#ownErrors("card");
    if (!this.quietTip) checks.delete("cardTip");
    const checkEntry =
      !this.#feedback.attempted && this.#owing() && (checks.has("amount") || checks.has("cardTip"));
    const checkCash = checkEntry && checks.has("amount");
    const own = this.#feedback.visible(checks);
    const errors = this.#messages.fieldErrors(own);
    const manual = ways.otherMachineShown(this);
    const sharePay = this.#sharePay;
    const reviewQuote = partItems ? (checked ?? cashChecked ?? undefined) : undefined;
    const reviewUnpriced = partItems && reviewQuote?.itemsBill === undefined;
    const pickedCount = pickedDishCount(reviewedPicks(this.lines, this.picks));
    const removeTip = tip !== null && (partItems || !this.quietTip);
    const quoted = checked != null || cashChecked != null;
    const stillToPay = Number(this.people.trim());
    const reading =
      this.balance === null && this.#shownRefusal?.code !== "zero_close.unread"
        ? html`<p role="status" data-pay-balance>${t("bill_pay.reading")}</p>`
        : nothing;
    const feedback = this.#messages.fullScreenFeedback(this.#late, {
      way: !reviewingAmount,
      tip: this.quietTip && (!this.#itemsOnScreen || reviewItems),
    });
    const line = this.#footLine(this.#bottom(feedback));
    const review = () => {
      if (this.busy || this.#openingQuote() !== quote || !quoted) return;
      this.itemsReview = true;
      this.payHistory?.enterPayChild("items-review");
      this.quietTip = false;
      this.#askGuest();
      void this.#focusButton("wt-top-bar");
    };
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
        close: () => this.#backFromChild("items"),
        body: html`<p class="items-question">${t("bill_pay.items_question")}</p>
          ${reading} ${this.#notices(this.#held())} ${this.#wayFields(errors, itemsUnpriced)}`,
        actions: itemsContinue(pickedCount, base, this.busy || !quoted, review, line),
      });
    return quietPay({
      crowded: this.#payFit.crowded,
      title: partItems
        ? itemsTitle(pickedCount)
        : reviewItems
          ? t("bill_pay.way_whole")
          : sharePay
            ? shareTitle(this.#run, stillToPay)
            : t("action.pay"),
      subtitle: this.billName,
      back: reviewingAmount
        ? t("bill_pay.way_contribution")
        : reviewItems
          ? t("bill_pay.way_items")
          : sharePay
            ? t("bill_pay.share_back")
            : this.openingBack || this.tableName || t("action.back"),
      wrapBack: reviewingAmount || reviewItems || sharePay || this.openingBack !== "",
      close: () => {
        if (reviewingAmount) this.#backFromChild("amount-review");
        else if (reviewItems) this.#backFromChild("items-review");
        else if (sharePay) this.#openSplit();
        else this.#requestClose();
      },
      equipment: devices(),
      above:
        sharePay || reviewItems || reviewingAmount
          ? nothing
          : this.#takeOff.list(this.balance, this.busy),
      amount: emptyItems ? this.#money("0.00") : reviewItems ? amount || undefined : amount,
      amountMuted: emptyItems || previous !== null,
      breakdown: quietTipBreakdown({
        showTip: this.#tipsOnCard && (base !== null || items),
        amount: base === null ? "" : this.#money(base),
        wording: partItems
          ? "bill_pay.items_breakdown"
          : sharePay
            ? "bill_pay.quiet_breakdown_share"
            : "bill_pay.quiet_breakdown",
        tip: tip === null || base === null ? undefined : this.#money(tip),
        busy: this.busy || itemsUnpriced || own.has("cardTip"),
        expanded: this.quietTip,
        initialLabel: reviewingAmount ? "bill_pay.amount_add_tip" : undefined,
        edit: () => {
          if (!removeTip) {
            this.quietTip = !this.quietTip;
            if (this.quietTip) this.selectedAmount = "cardTip";
          } else this.#dropTip();
        },
        remove: removeTip,
      }),
      shares:
        sharePay && base !== null && this.balance !== null
          ? shareList(this.#run, stillToPay, base, this.balance.outstanding)
          : undefined,
      body: html`${this.#notices(this.#held(), !this.rowOpen, true)}
      ${
        this.quietTip
          ? partItems
            ? this.#cardTipField(errors)
            : this.#quietTipEditor(errors)
          : nothing
      }
      ${reading}
      ${
        sharePay || reviewItems || reviewingAmount
          ? nothing
          : quietWays(
              this.chosenWay,
              this.itemsBarred,
              this.busy,
              this.balance === null ? undefined : includingTip(this.balance.outstanding),
              (way) => {
                if (way !== this.chosenWay) this.#run.end();
                if (way === "contribution" || (way === "share" && this.#splitsOnScreen)) {
                  const agreed = this.tableTip.on(this.balance?.workingOrderId);
                  if (this.printedTableBill) this.#emit("pay-reopen", { way, agreed });
                  else this.openPartPayment({ way });
                  return;
                }
                this.#chooseWay(way);
                this.itemsReview = false;
                if (way === "items" && this.#itemsOnScreen) void this.#focusButton("wt-top-bar");
                this.ownReceipt = null;
                this.#changedDraft();
              },
            )
      }
      ${reviewItems ? this.#wayFields(errors, reviewUnpriced, true, reviewQuote) : nothing}
      ${sharePay || (ownReceipt && this.ownReceipt && this.ownInvoice) ? nothing : this.#invoiceLine(partItems ? receipt : null)}
      ${reviewItems || reviewingAmount ? nothing : this.#wayFields(errors, itemsUnpriced)}
      ${receipt === null || partItems ? nothing : itemsReceiptWarning(receipt, this)}
      ${ownReceipt ? this.#ownReceiptChoice(receipt.applied, this.receiptLanguage) : nothing}
      ${this.#deferred()}
      ${sharePay && !holdsOtherPayments(this.balance, this.#run) ? nothing : this.#payments()}
      ${!this.takesCash && (card || manual) ? html`<p class="muted cash-at-till">${t("tender.cash_at_till")}</p>` : nothing}
      ${card || manual || this.takesCash ? nothing : html`<p role="status">${t("bill_pay.no_method")}</p>`}`,
      actions: quietTenderActions(amount, this.busy, this.#landscape.matches, {
        message: line,
        card: !card
          ? undefined
          : {
              retry: this.#shownRefusal?.code === "declined",
              disabled:
                (!checkEntry && checked == null) ||
                this.#heldForEquipment(this.#cardOnReader("card")),
              run: () => {
                if (checkEntry) return this.#feedback.refuse(this.renderRoot);
                this.chosenMethod = "card";
                void this.#continue();
              },
            },
        cash: !this.takesCash
          ? undefined
          : {
              primary: !card && !this.takesManualCard,
              disabled: !checkCash && cashChecked == null,
              run: () => this.#quietMethod("cash", checkCash),
              ...unavailableWhile(this.readerUnanswered),
            },
        manual: !manual
          ? undefined
          : {
              primary: !card && this.takesManualCard,
              disabled:
                own.size > 0 ||
                !this.#canAsk() ||
                (reviewItems && !quoted) ||
                (this.ownReceiptOffered && this.chosenWay !== "whole" && receipt === null),
              run: () => this.#quietMethod("manual", checkEntry),
              ...unavailableWhile(this.readerUnanswered),
            },
      }),
    });
  }

  /** What the form takes: the reader's card in place of a greyed-out choice, which comes back. */
  private get method(): Method {
    return !this.#tenderChild() && ways.barred(this, this.chosenMethod)
      ? "card"
      : this.chosenMethod;
  }

  #bottom(line: string): string {
    return this.readerUnanswered ? barredLine(line, this.#shownRefusal, this.tappedOver) : line;
  }

  get #itemsOnScreen(): boolean {
    return this.quiet && this.chosenWay === "items" && this.itemsBarred === null;
  }

  #itemsChild(): "items" | "items-review" | undefined {
    return this.#itemsOnScreen ? (this.itemsReview ? "items-review" : "items") : undefined;
  }

  openPartPayment({ way }: Pick<ReopenedPaymentWay, "way">): void {
    // A printed bill reopened to take a part payment goes past the whole bill's guest screen.
    if (this.guestBill !== null) this.#emit("bill-pay-guest-done");
    if (way === "share") this.#openSplit();
    else this.#openAmount();
  }

  #openAmount(value = ""): void {
    if (this.#widePending) this.#afterTaken = "editing";
    this.#chooseWay("contribution");
    this.#feedback.attempted = false;
    this.typedAmountValue = value;
    this.ownReceipt = false;
    this.amountStep = "amount";
    this.quietTip = false;
    this.payHistory?.enterPayChild("amount");
    this.#entry?.commit((this.#entryBaseline = this.#draft()));
    this.#changedDraft();
    void this.#focusButton("wt-top-bar");
  }

  #footLine(message: string): TemplateResult {
    return footLine(message, recoveryLink(this.#shownRefusal));
  }

  #amountPay(): TemplateResult {
    return amountPay(this, this.#feedback, {
      value: this.typedAmountValue,
      ownReceipt: this.ownReceipt,
      decline: this.notice?.lateDecline ? this.notice.message : this.#late,
      notices: this.#notices(this.#held(), !this.notice?.lateDecline),
      feedback: this.#footLine(this.#messages.bottom()),
      back: () => this.#backFromChild("amount"),
      type: (value) => {
        this.typedAmountValue = value;
        this.#changedDraft();
        this.#changed("amount");
      },
      receipt: (own) => (this.ownReceipt = own),
      review: () => {
        this.#feedback.attempted = false;
        this.amountStep = "amount-review";
        this.payHistory?.enterPayChild("amount-review");
        void this.#focusButton("wt-top-bar");
      },
    });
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

  get #onSharePay(): boolean {
    return this.#opening && this.#sharePay && this.splitShown === null && !this.busy;
  }

  get #sharePay(): boolean {
    return this.#splitsOnScreen && this.chosenWay === "share" && !this.shareWays && this.#canAsk();
  }

  #openSplit(): void {
    void (this.payHistory?.enterSplit(() => this.showSplit(true)) ?? this.showSplit(true));
  }

  showSplit(open: boolean): void {
    this.#stopAsking();
    if (this.#guests.tippedOn !== null) this.#dropTip(false);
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
    this.#chooseWay("share");
    this.splitShown = null;
    this.shareWays = false;
    this.ownReceipt = null;
    this.#askGuest();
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
      this.scanning !== false ||
      this.askingSecondCard
    );
  }

  #paidScreen(): TemplateResult | null {
    const balance = this.balance;
    const shareLeft = this.#splitsOnScreen && this.chosenWay === "share" && this.#run.left > 0;
    if (balance === null || this.#screensHidden) return null;
    const taken = this.taken;
    const part = this.#paidContribution;
    if (part === undefined && !(this.nextOffered && shareLeft)) return null;
    const paid = {
      ...paidFeedback(this.paymentSlip, this.#shownRefusal, () => this.#messages.bottom()),
      balance,
      billName: this.billName,
      place: this.paidBack || this.openingBack || this.tableName || t("action.back"),
      back: this.#paidStep ? () => this.#backFromChild("paid") : undefined,
      fullInvoice: this.savedInvoice !== null,
      notices: this.#notices(),
      close: () => this.#requestClose(),
    };
    if (part !== undefined)
      return partPaidScreen({
        ...paid,
        payment: part,
        printer: this.#receiptPrinterForTaken,
        invoice: this.#invoiceForTaken,
        reader: this.handheld ? taken?.reader : undefined,
        next: () => this.#takeNext(),
        another: () => {
          this.#takeNext();
          this.#openAmount();
        },
      });
    return sharePaidScreen({
      ...paid,
      run: this.#run,
      change: taken?.change ?? null,
      result: taken?.pending === undefined ? nothing : uncertainPayment(taken.pending, false),
      payments: this.#payments(),
      next: () => this.#takeNext(),
      changeCount: () => this.#takeNext({ split: true }),
    });
  }

  get #paidContribution() {
    return this.quiet && this.#takenWay === "contribution" && this.showsTaken && this.#owing()
      ? paidContribution(this.balance, this.taken)
      : undefined;
  }

  #syncPaidStep(): void {
    const history = this.#separatePayHistory;
    if (!history || this.busy) return;
    if (this.nextOffered || this.#paidContribution !== undefined) {
      this.#paidStep ||= history.enterPayChild("paid", () => (this.#paidStep = false));
    } else if (this.#paidStep) {
      history.retirePayChild("paid");
      this.#paidStep = false;
    }
  }

  #quietMethod(method: "cash" | "manual", checkEntry: boolean): void {
    if (this.readerUnanswered) return void (this.tappedOver = this.#shownRefusal);
    if (checkEntry) return this.#feedback.refuse(this.renderRoot);
    this.#retireSecondCard();
    const receipt = this.#receiptQuote();
    if (this.ownReceipt === null && receipt !== null && this.#ownReceiptAsked(receipt))
      this.ownReceipt = false;
    if (method === "cash") {
      // Before cash is chosen, To pay is the card's figure without its tip.
      const quote = this.#openingQuote();
      this.#cashDue = (quote?.preview ?? quote?.cash)?.applied ?? null;
      this.tendered = "";
      this.cashTyped = false;
      this.#methodBeforeCash = this.chosenMethod;
    } else {
      this.#beforeManual = this.#draft();
      this.otherCardMachineId = openingMachine(this.otherCardMachines, this.otherCardMachineVenue);
    }
    this.chosenMethod = method;
    this.quietEntry = true;
    this.payHistory?.enterPayChild(method === "cash" ? "cash" : "other-card");
    this.#changedDraft();
  }

  get canTrackRefundAcknowledgment(): boolean {
    if (this.paymentsOnly) return true;
    if (this.confirmationLocked) return false;
    if (this.nextOffered) return this.#paidStep;
    return !this.preview || !!this.qrHistory || !!this.#tenderChild();
  }

  #tenderChild(): "cash" | "other-card" | undefined {
    return this.#cashScreen ? "cash" : this.#beforeManual ? "other-card" : undefined;
  }

  /** Cash typed or chosen is forgotten on Back without asking: nothing is taken until "Took" is
   * pressed. It still counts when the whole sheet is left. */
  #childDraft(phase: PayChild) {
    if (phase === "amount") return this.#entry;
    return phase === "other-card" ? this.#manual : undefined;
  }

  #previewBlocksBack(phase: PayChild): boolean {
    return (
      this.preview !== null &&
      phase !== "confirm" &&
      phase !== "qr" &&
      phase !== "refund-acknowledgment"
    );
  }

  payChildNeedsLeave(phase: PayChild): boolean {
    return this.#previewBlocksBack(phase) || (this.#childDraft(phase)?.isDirty() ?? false);
  }

  async requestPayChildBack(
    phase: PayChild,
    proceed: () => void | Promise<void>,
    signal?: AbortSignal,
  ) {
    if (!this.isConnected || !this.#active || this.busy || this.confirmationLocked)
      return "kept" as const;
    if (this.#previewBlocksBack(phase)) {
      this.#backFromChild("confirm");
      return "kept" as const;
    }
    return leavePaymentDraft(this.#leave, this.#childDraft(phase), proceed, signal);
  }

  #backFromChild(phase: PayChild): boolean {
    if (!this.isConnected || !this.#active || this.busy) return false;
    if (this.confirmationLocked && !(this.paymentsOnly && phase === "refund-acknowledgment"))
      return false;
    const history =
      phase === "qr" || phase === "refund-acknowledgment" || phase === "paid"
        ? this.#separatePayHistory
        : this.payHistory;
    const otherwise = () =>
      phase !== "refund-acknowledgment" &&
      void this.requestPayChildBack(phase, () => this.leavePayChild(phase));
    return history ? history.backFromPayChild(phase, otherwise) : !!otherwise();
  }

  #retireTender(next?: "split"): void {
    const phase = this.#tenderChild();
    if (!phase) return;
    this.leavePayChild(phase);
    this.payHistory?.retirePayChild(phase, next);
  }

  #retireGuestTip(next?: "split"): void {
    this.leavePayChild("guest-tip");
    this.payHistory?.retirePayChild(this.#guests.asking ? "guest-custom" : "guest-tip", next);
  }

  leavePayChild(phase: PayChild): void {
    if (phase === "guest-tip" || phase === "guest-custom")
      return void (this.guest = {
        ...this.guest,
        // A share's tips are on its own screen, so its custom amount opens straight from that.
        step: phase === "guest-tip" || this.#guests.asking ? null : "guest-tip",
      });
    if (phase === "paid") return void this.#takeNext({ traversed: true });
    if (phase === "refund-acknowledgment")
      return void this.#emit("bill-refund-acknowledgment-close");
    if (phase === "qr") {
      this.scanning = false;
      void this.#focusButton("till-pay-equipment", "[data-pay-qr]");
      return;
    }
    if (phase === "second-card") {
      this.askingSecondCard = false;
      void this.#focusButton("[data-quiet-pay-card], [data-pay-continue]");
      return;
    }
    if (phase === "items" || phase === "items-review") {
      this.itemsReview = false;
      if (phase === "items-review") {
        void this.#focusButton("wt-top-bar");
        return;
      }
      this.#chooseWay("whole");
      if (this.#entryBaseline?.way === "items")
        this.#entry?.commit((this.#entryBaseline = { ...this.#entryBaseline, way: "whole" }));
      this.ownReceipt = null;
      this.#changedDraft();
      void this.#focusButton('[data-quiet-pay-way="items"]');
      return;
    }
    if (phase === "amount" || phase === "amount-review") {
      this.#feedback.attempted = false;
      this.quietTip = false;
      if (phase === "amount-review") {
        this.amountStep = "amount";
        void this.#focusButton("wt-top-bar");
        return;
      }
      this.amountStep = null;
      if (this.#afterTaken === "editing") this.#afterTaken = null;
      this.chosenWay = "whole";
      this.typedAmountValue = this.cardTip = "";
      this.ownReceipt = null;
      this.#entry?.commit((this.#entryBaseline = this.#draft()));
      this.#changedDraft();
      void this.#focusButton('[data-quiet-pay-way="contribution"]');
      return;
    }
    if (phase === "confirm") {
      if (this.amountStep === null) this.ownReceipt = null;
      this.#feedback.dismiss("refusal");
      this.#emit("bill-pay-edit");
      return;
    }
    if (phase === "cash") {
      this.#cash?.dispose();
      this.#cash = undefined;
      this.tendered = "";
      this.cashTyped = false;
      this.chosenMethod = this.#methodBeforeCash;
    } else if (this.#beforeManual) {
      this.#manual?.dispose();
      this.#manual = undefined;
      this.#restore(this.#beforeManual);
      this.#beforeManual = undefined;
      this.#feedback.dismiss("refusal");
      void this.#focusButton("[data-quiet-pay-manual]");
    }
    this.quietEntry = false;
    this.#emit("bill-pay-quote-stale");
    this.#changedDraft();
  }

  #held() {
    return payHeldNotices(this, this.#afterTaken === "editing");
  }

  #notices(
    between: TemplateResult | typeof nothing = nothing,
    notice = true,
    withList = false,
  ): TemplateResult {
    return html`${this.#noticeList([between], notice, withList)}`;
  }

  #noticeList(
    between: (TemplateResult | typeof nothing)[],
    notice = true,
    withList = false,
  ): (TemplateResult | typeof nothing)[] {
    return [
      payCreditNotice(this.credited),
      payCaptureWarning(this.balance?.captureWarning),
      refundNotice(this.refunded),
      ...between,
      notice ? this.#notice(withList) : nothing,
    ];
  }

  /** Every figure is the box's. A read refused for anything but short cash, or one that failed
   * without an answer, leaves Continue to ask again: a request's refusal never disables the action
   * by itself. */
  #cashPay(): TemplateResult {
    const quote = this.#openingQuote();
    const short = cashShort(quote?.refusal);
    const failed = quote !== null && quote.preview === null && !short;
    const ready = quote !== null && !short && !this.#heldForEquipment(false);
    const errors = this.#messages.fieldErrors(new Map());
    const error = short ? t("bill_pay.tendered_short") : (errors.get("tendered") ?? "");
    const read = (value: string, typed: boolean) => {
      if (
        !this.isConnected ||
        !this.#active ||
        this.busy ||
        (value === this.tendered && typed === this.cashTyped && !failed)
      )
        return;
      if (failed) this.#quoteKey = "";
      this.tendered = value;
      this.cashTyped = typed;
      this.#cash?.changed();
      this.#keyRead = typed;
      // A changed request drops the read still out; the same request keeps it.
      if (this.#quoteKey !== quoteKeyOf(this.#quoteRequest())) this.#emit("bill-pay-quote-stale");
      this.#feedback.dismiss("refusal");
      this.#changedDraft();
      this.#changed("tendered");
    };
    const shown = {
      refusal: this.#messages.cash(),
      notices: this.#noticeList([
        this.#held(),
        quote?.preview ? itemsReceiptWarning(quote.preview, this) : nothing,
      ]),
    };
    return cashPay({
      billName: this.billName,
      due: this.#cashDue ?? this.#quietAmount(),
      tendered: this.tendered,
      typed: this.cashTyped,
      change: quote?.preview?.change ?? null,
      error,
      ...shown,
      compactKeys: this.#cashFit.compactKeys,
      crowded: this.#cashFit.crowded,
      recovery: recoveryLink(this.#shownRefusal),
      busy: this.busy,
      ready,
      back: () => this.#backFromChild("cash"),
      choose: (amount) => read(amount, false),
      type: (value) => read(value, true),
      proceed: () => {
        if (ready) void this.#continue();
      },
    });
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
    const step = this.nextOffered
      ? this.#nextActions()
      : this.asked === null || this.preview === null
        ? this.#form()
        : this.#confirmStep(this.asked, this.preview);
    return paymentResult(this, this.#takenWay, this.#payments(), step, this.nextOffered);
  }

  #nextActions(): SheetView {
    const left = this.taken?.pending === undefined ? this.#sharesLeft() : 0;
    return nextPaymentActions({
      body: this.#notice(),
      label: left > 0 ? nextShareLabel(this.#run.paidCount + 1, this.#run.of!) : t("bill_pay.next"),
      error: this.#messages.bottom(),
      recovery: recoveryLink(this.#shownRefusal),
      busy: this.busy,
      close: () => this.#requestClose(),
      proceed: () => this.#takeNext(),
    });
  }

  #takeNext({ split = false, traversed = false } = {}): void {
    if (!this.isConnected || !this.#active || this.busy) return;
    if (this.#paidStep && !traversed)
      this.#separatePayHistory?.retirePayChild("paid", split ? "split" : undefined);
    this.#paidStep = false;
    if (this.#paidContribution !== undefined) {
      this.chosenWay = "whole";
      this.#entryBaseline = this.#draft();
      this.#entry?.commit(this.#entryBaseline);
    }
    this.nextOffered = false;
    this.quietEntry = false;
    this.#afterTaken = "next";
    if (split) this.#openSplit();
    else this.#askGuest();
  }

  #payments(): TemplateResult | typeof nothing {
    return paymentsList({
      balance: this.balance,
      showHeading: !this.paymentsOnly,
      busy: this.busy,
      emit: (type, detail) => this.#emit(type, detail),
    });
  }

  #scope(): string {
    return payScope({
      way: this.chosenWay,
      balance: this.balance,
      asked: this.asked,
      preview: this.preview,
      lines: this.lines,
      picks: this.picks,
      amount: this.typedAmountValue,
      people: this.people,
      money: (value) => this.#money(value),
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
      if (!this.isConnected || !this.#active || this.busy) return;
      pick();
      this.#changedDraft();
    };
    return payRadio({ name, value, label, checked, disabled, describedBy, pick: picked });
  }

  #enter(selector: string, event?: KeyboardEvent): void {
    if (selector === "[data-pay-continue]" && this.#opening && !this.quietEntry) return;
    const button = this.renderRoot.querySelector<HTMLElement>(selector);
    if (event) submitOnEnter(event, button);
    else pressIfEnabled(button);
  }

  #padAmount(): PayAmountName | null {
    const tender = this.#tenderAmount();
    return this.chosenWay === "contribution" && (this.selectedAmount ?? "amount") !== tender
      ? "amount"
      : tender;
  }

  #tenderAmount(): PayAmountName | null {
    if (this.#opening && !this.quietEntry) return this.quietTip ? "cardTip" : null;
    if (!ways.takesAny(this)) return null;
    if (this.method === "cash") return "tendered";
    return this.tipsEnabled ? "cardTip" : null;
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
      disabled: this.busy || this.confirmationLocked,
      selected: name === this.#padAmount(),
      compact: this.#compactKeys.matches,
      select: (name) => (this.selectedAmount = name),
      change: (value) => {
        if (!this.isConnected || !this.#active || this.busy || this.confirmationLocked) return;
        if (name === "tendered") this.#feedback.editedTendered = true;
        set(value);
        this.#changedDraft();
        if (name !== "externalRef") this.#changed(name);
      },
      keydown: (event) => this.#enter(opts.submit, event),
      enter: () => this.#enter(opts.submit),
    });
  }

  get #late(): string {
    return this.#feedback.shows("late") ? lateCardRefusal(this) : "";
  }

  #form(): SheetView {
    const own = this.#feedback.visible(this.#ownErrors());
    const errors = this.#messages.fieldErrors(own);
    const offered = ways.takesAny(this);
    return ways.billPayForm({
      busy: this.busy,
      balanceUnread: this.balance === null,
      itemsBarred: this.itemsBarred,
      scope: this.#scope(),
      deferred: this.#deferred(),
      wayFields: this.#wayFields(errors),
      methodFields: this.#methodFields(errors, offered),
      secondCard: this.askingSecondCard ? this.#secondCard() : nothing,
      notice: offered ? nothing : this.#notice(),
      recovery: recoveryLink(this.#shownRefusal),
      bottom: this.#bottom(this.#messages.entryFeedback(offered, this.tipsEnabled) || this.#late),
      disabled:
        this.busy ||
        own.size > 0 ||
        this.askingSecondCard ||
        !this.#canAsk() ||
        this.#heldForEquipment(this.#cardOnReader(this.method)),
      wayRadio: (way, label, disabled, reason) => {
        const pick = () => {
          if (way !== this.chosenWay) this.#run.end();
          if (way === "share" && this.#splitsOnScreen) return this.#openSplit();
          this.#chooseWay(way);
        };
        return this.#radio("way", way, label, this.chosenWay === way, pick, disabled, reason);
      },
      shareClicked: () => {
        if (this.#splitsOnScreen && this.chosenWay === "share") this.#openSplit();
      },
      close: () => this.#requestClose(),
      proceed: () => void this.#continue(),
    });
  }

  #deferred(): TemplateResult | typeof nothing {
    return deferredButton(this.deferredOffered, this.chosenWay, this.busy, () => {
      if (this.isConnected && this.#active && !this.busy) this.#emit("bill-pay-deferred");
    });
  }

  #wayFields(
    errors: ReadonlyMap<Field, string>,
    itemsUnpriced = false,
    review = false,
    quote?: AllocationPreview,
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
          quote,
          courseNames: review
            ? Object.fromEntries(this.courses.map(({ id, name }) => [id, name]))
            : {},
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

  #methodFields(errors: ReadonlyMap<Field, string>, offered: boolean) {
    return html`${ways.payMethodChoices(this, this.method, (method) => {
      if (!this.isConnected || !this.#active || this.busy) return;
      if (ways.barred(this, method)) return void (this.tappedOver = this.#shownRefusal);
      this.chosenMethod = method;
      this.#changedDraft();
    })}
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
        ${ways.keyed(this, this.method) ? this.#manualCardFields() : nothing}`;
  }

  #quietTipEditor(errors: ReadonlyMap<Field, string>): TemplateResult {
    return payTipEditor(this.#cardTipField(errors), this.busy || this.cardTip === "", () => {
      this.#dropTip();
      this.renderRoot.querySelector<HTMLElement>("[data-quiet-pay-tip]")?.focus();
    });
  }

  #cardTipField(errors: ReadonlyMap<Field, string>): TemplateResult {
    return this.#input(
      "cardTip",
      t("bill_pay.card_tip"),
      this.cardTip,
      (value) => {
        this.#guests.waiterTip(this.chosenWay === "whole");
        this.cardTip = value;
      },
      { error: errors.get("cardTip"), submit: "[data-pay-continue]" },
    );
  }

  get #separatePayHistory() {
    return this.payHistory ?? this.qrHistory;
  }

  #equipmentRow(cardRequired: boolean): TemplateResult | typeof nothing {
    if (!this.handheld) return this.#notice();
    return html`${this.#notice(true)}${payEquipmentRow(
      this,
      cardRequired,
      this.rowOpen,
      (open) => (this.rowOpen = open),
      () => (this.scanning = this.#separatePayHistory?.enterPayChild("qr") ? "qr" : "untracked"),
    )}`;
  }

  #backFromScan(): void {
    if (this.scanning === "qr") this.#backFromChild("qr");
    else this.scanning = false;
  }

  #finishScan(): void {
    if (this.scanning === "qr") {
      this.#separatePayHistory?.retirePayChild("qr");
      this.leavePayChild("qr");
    } else this.scanning = false;
  }

  /** `withList` where the list it links to is drawn: the opening Pay's device sheet, or the
   * handheld's equipment row. */
  #notice(withList = false): TemplateResult | typeof nothing {
    return payNotice(this.notice, withList ? () => this.openEquipmentRow() : undefined);
  }

  #manualCard(): Extract<CardEntry, { entry: "manual" }> | undefined {
    const entry = otherCardEntry(
      this.otherCardMachines,
      this.otherCardMachineId,
      this.externalRef,
      this.sumUpConnected,
    );
    return entry && { entry: "manual", ...entry };
  }

  #otherCardPay(): TemplateResult {
    const quote = this.#openingQuote();
    const preview = quote?.preview ?? this.preview;
    const shown = preview ?? this.#quoteForChoice();
    const refused = this.#shownRefusal?.field === "otherCardMachineId";
    const receiptIncomplete =
      preview !== null && this.#ownReceiptAsked(preview) && this.ownReceipt === null;
    return otherCardPay({
      billName: this.billName,
      amount: shown?.charged == null ? "" : this.#money(shown.charged),
      breakdown:
        shown && shown.tip !== "0.00"
          ? fill(t("bill_pay.quiet_breakdown"), {
              amount: this.#money(shown.applied),
              tip: this.#money(shown.tip),
            })
          : "",
      machines: this.otherCardMachines,
      machineId: this.otherCardMachineId,
      sumUpConnected: this.sumUpConnected,
      reference: this.externalRef,
      refused,
      feedback: refused
        ? ""
        : this.#messages.bottom() ||
          (receiptIncomplete ? codeMessage("bill.allocation_changed") : ""),
      recovery: recoveryLink(this.#shownRefusal),
      notice: this.notice,
      busy: this.busy,
      ready: preview !== null && this.#manualCard() !== undefined && !receiptIncomplete,
      row: this.#landscape.matches,
      back: () => this.#backFromChild("other-card"),
      decline: () => {
        if (this.busy) return;
        this.#manual?.commit(this.#draft(false));
        this.#backFromChild("other-card");
      },
      record: () => void this.#continue(),
      choose: (id) => {
        this.otherCardMachineId = id;
        this.#feedback.dismiss("refusal");
        this.#changedDraft();
      },
      type: (reference) => {
        this.externalRef = reference;
        this.#changedDraft();
      },
    });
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

  async #take(
    asked: PayRequest,
    preview: AllocationPreview,
    quote?: TablePayQuote,
    manualCard?: BillPayConfirmDetail["manualCard"],
    simulationOutcome?: SimulationOutcome,
  ): Promise<void> {
    if (!this.isConnected || !this.#active || this.busy) return;
    const onReader = asked.card?.entry === "reader";
    if (this.readerUnanswered && !onReader && !this.confirmationLocked)
      return void (this.preview && this.#backFromChild("confirm"));
    if (this.#heldForEquipment(onReader) || this.#lacksShownReader(onReader)) return;
    if (this.#beforeManual && this.#ownReceiptAsked(preview) && this.ownReceipt === null) return;
    if (
      onReader &&
      this.cardReader === "simulator" &&
      !this.confirmationLocked &&
      simulationOutcome === undefined
    ) {
      const guest = this.chosenWay === "share" ? shareTitle(this.#run, Number(this.people)) : "";
      this.#demoReader.show({
        heading: t(`bill_pay.way_${this.chosenWay}`),
        subtitle: [this.billName, guest].filter(Boolean).join(" · "),
        amount: preview.charged!,
        returnFocus: "[data-quiet-pay-card], [data-pay-confirm]",
        choose: (outcome) => {
          if (this.cardReader === "simulator" && !this.confirmationLocked)
            void this.#take(asked, preview, quote, manualCard, outcome);
        },
      });
      return;
    }
    this.#feedback.dismiss("refusal");
    const reader =
      this.#namesShownReader && onReader && !this.confirmationLocked ? this.#readyReader() : null;
    this.#sent =
      reader && simulationOutcome === undefined ? sentCard(reader, preview.charged!) : null;
    const ownReceipt = this.#ownReceiptAsked(preview) && this.ownReceipt === true;
    const own = ownInvoiceAt(this, preview.applied);
    const ownLine = own === null ? this.savedInvoice : own.line;
    if (!this.confirmationLocked) this.#sentOwnInvoice = ownReceipt ? ownLine : undefined;
    this.#run.sending(
      asked.choice.kind === "share" ? asked.choice.shareOf : null,
      preview.applied,
      asked.pay.method,
      preview.tip,
      this.confirmationLocked ? null : ownReceipt,
      this.#sentOwnInvoice ?? null,
    );
    this.#emit("bill-pay-confirm", {
      ...(simulationOutcome === undefined ? {} : { simulationOutcome }),
      ...(quote === undefined ? {} : { quote }),
      ...(manualCard === undefined ? {} : { manualCard }),
      ...(reader?.id === undefined ? {} : { readerId: reader.id }),
      ...(ownReceipt ? { ownReceipt: true as const } : {}),
      ...(ownReceipt && own?.invoice ? { invoice: own.invoice } : {}),
    } satisfies BillPayConfirmDetail);
  }

  #ownReceiptAsked(preview: AllocationPreview): boolean {
    return (
      offersOwnReceipt(this, preview.applied) &&
      !paysOnNewBill(preview) &&
      (this.asked?.choice.kind ?? this.#choice().kind) !== "whole"
    );
  }

  #ownReceiptChoice(applied: string, receiptLanguage: string | null) {
    return renderOwnReceiptChoice(
      this,
      { answer: this.ownReceipt, applied, receiptLanguage, switched: this.amountStep !== null },
      (separate) => {
        if (!this.isConnected || !this.#active || this.busy) return false;
        this.ownReceipt = separate;
        this.#changedDraft();
        return true;
      },
      (name, receiptAllowed) => this.#emit(name, { receiptAllowed }),
    );
  }

  #invoiceLine(receipt: AllocationPreview | null) {
    const items = this.chosenWay === "items" && this.#choice().kind !== "whole";
    const warning = receipt === null ? nothing : itemsReceiptWarning(receipt, this);
    return renderPayInvoiceChoice(items, this, warning, (name) => this.#emit(name));
  }

  #confirmStep(asked: PayRequest, preview: AllocationPreview): SheetView {
    const cash = asked.pay.method === "cash" ? asked.pay : null;
    const ownReceiptAsked = this.#ownReceiptAsked(preview);
    const onReader = asked.card?.entry === "reader";
    const reader = this.handheld && onReader ? this.#readyReader() : null;
    const waitsForCard = onReader && this.cardReader !== "simulator";
    return billPayConfirmation({ ...asked, machineName: this.sentMachineName }, preview, cash, {
      scope: this.#scope(),
      warning: itemsReceiptWarning(preview, this),
      equipment: this.#equipmentRow(onReader),
      receipt: ownReceiptAsked ? this.#ownReceiptChoice(preview.applied, null) : nothing,
      recovery: recoveryLink(this.#shownRefusal),
      bottom: this.#messages.confirmation(),
      readerName: reader?.name,
      collecting: this.busy && waitsForCard && !readerStopPending(this.readerStop),
      showTip: this.tipsEnabled && cash === null,
      busy: this.busy,
      disabled: this.busy || this.#heldForEquipment(onReader),
      confirmationLocked: this.confirmationLocked,
      declined: this.#shownRefusal?.code === "declined",
      back: () => this.#backFromChild("confirm"),
      take: () => void this.#take(asked, preview),
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-bill-pay-dialog": TillBillPayDialog;
  }
}
