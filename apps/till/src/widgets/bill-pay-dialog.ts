import type { PartyBill } from "../api/floor-api.js";
import { billPayDialogStyleSheets } from "./bill-pay-dialog-styles.js";
import { amountPayStyles } from "./amount-pay.js";
import { otherCardPayStyles, openingMachine } from "./other-card-pay.js";
import { type PayRequest, type PayWay } from "./bill-pay-confirmation.js";
import { BookingTakeOff, type KeepContext, type TakeOff } from "./booking-payments-pay.js";
import { pickedDishCount, reconcileItemPicks, type PayLine } from "./items-pay.js";
import { type TablePayQuote } from "../state/table-pay-quote.js";
import type { PaymentSlipAction, PayNotice } from "./pay-equipment.js";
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
import { SidewaysFoot } from "./sideways-foot.js";
import { PanelKeysFit, compactKeys } from "./compact-keys.js";
import { quietPayFit } from "./quiet-pay.js";
import { showPayDeviceSheet } from "./pay-device-sheet.js";
import type { SheetInvoicePrinter } from "./device-sheet.js";
import { recoveryLink } from "./recovery-refusal.js";
import { PayMessages } from "./bill-pay-messages.js";
import { showPayingGuest } from "./pay-paying-row.js";
import type { PayInvoice } from "./pay-invoice-line.js";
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
  leaveCoordinatorFor,
  type WtDialog,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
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
import { type PayAmountName } from "./bill-pay-input.js";
import { payHeading } from "./bill-pay-scope.js";
import {
  payEquipmentRow,
  payNotice,
  payRefusal,
  payScanView,
  type SheetView,
} from "./pay-equipment.js";
import { DemoReaderStep, readerStopControl, type BillReaderStopStatus } from "./card-waiting.js";
import { trackDialog } from "./track-dialog.js";
import { nextShareLabel } from "./next-share-label.js";
import { PEOPLE, SplitOpening, focusPayWay, splitEquallyScreen } from "./split-equally-pay.js";
import type { PayChild } from "../till-history-steps.js";
import type { PayHistory } from "./split-equally-pay.js";
import {
  paymentResult,
  payCaptureWarning,
  payCreditNotice,
  cardInProgress,
  pendingRows,
  separateRow,
  paymentsOnlyView,
} from "./bill-payments-list.js";
import { holdsOtherPayments, shareGivenBack } from "./share-pay.js";
import { paidFeedback, sharePaidScreen } from "./share-paid.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { CapabilityFlag } from "../layout.js";
import type { AllocationPreview, BillBalance, OutsideCardDetails } from "../api/payments-api.js";
import type {
  DeviceEquipment,
  EquipmentRole,
  TillCourse,
  TillOtherCardMachine,
} from "../api/device-session-api.js";
import { cashShort, typedMoney } from "../state/bill-payment.js";
import type { DeferredOffer } from "../state/deferred-close.js";
import type { ReopenedPaymentWay } from "../state/till-app-types.js";
import { overpaidOf } from "../state/bill-state.js";
import { ShareRun } from "../state/share-run.js";
import { type PayItemsInvoice } from "../state/pay-for-items.js";
import { payPrinterOf, type FixedReader, type PayPrinter } from "../state/pay-equipment.js";
import type { CardProvider } from "./tender-pay.js";
import { cardNotTaken, chargedOldAmount, type PayRefusal } from "./pay-refusal.js";
import { CASH_PANEL, cashDraft } from "./cash-pay.js";
import {
  comparablePayment,
  leavePaymentDraft,
  paymentDraftScope,
  type PaymentDraft,
} from "./bill-pay-draft.js";
import { PayFeedback } from "./bill-pay-field-errors.js";
import type { Field, Method } from "./bill-pay-refusal-field.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { BillPayCharge } from "./bill-pay-charge.js";
import { BillPayEntry, type EntryOptions } from "./bill-pay-entry.js";

export type { PayRefusal } from "./pay-refusal.js";
export type { PayLine } from "./items-pay.js";
export type { PayTaken, RefundNotice } from "./payment-taken.js";
export type { BillPayConfirmDetail, PayRequest, PayWay } from "./bill-pay-confirmation.js";

@customElement("till-bill-pay-dialog")
export class TillBillPayDialog extends LitElement {
  static override styles = [...billPayDialogStyleSheets, amountPayStyles, otherCardPayStyles];

  @property({ attribute: false }) panelInset = 0;
  @property({ attribute: false }) checkPending?: (submissionId: string) => Promise<void>;
  @property({ attribute: false }) balance: BillBalance | null = null;
  @property({ attribute: false }) checkTimeOffered = false;
  @property({ attribute: false }) lines: PayLine[] = [];
  @property() way?: PayWay;
  @property() amount = "";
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
  @property({ type: Boolean }) checkingReader = false;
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
  /** Counter asks how many people still owe a share. A table opens Split equally. */
  @property({ type: Boolean }) counter = false;
  @property({ attribute: false }) credited: string | null = null;
  @property({ type: Boolean }) tipsEnabled = true;
  @property({ attribute: false }) tipRates: readonly string[] = DEFAULT_TIP_RATES;
  /** With `none`, staff key in payments taken on a separate terminal. */
  @property() cardReader: CardProvider = "none";
  @property({ type: Boolean }) takesCash = true;
  @property({ attribute: false }) receiptGuests: number | null = null;
  @property({ attribute: false }) partyBills: readonly PartyBill[] = [];
  @property({ type: Boolean }) handheld = false;
  @property({ attribute: false }) itemCapture: BillBalance["captureWarning"] | null = null;
  @property({ attribute: false }) notice: PayNotice | null = null;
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
  @state() private method: Method = "cash";
  @state() private tendered = "";
  @state() private cashTyped = false;
  #cashDue: string | null = null;
  #methodBeforeCash: Method = "cash";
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
    return this.#charge.openingQuote()?.refusal ?? null;
  }
  @state() private askingSecondCard = false;
  @state() private rowOpen = false;
  @state() private guest = GUEST_START;
  @state() private quietEntry = false;
  @state() private quietTip = false;
  @state() private amountStep: "amount" | "amount-review" | null = null;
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

  #leave?: LeaveCoordinator;
  #entry?: DraftScope<PaymentDraft>;
  #entryBaseline?: PaymentDraft;
  #cash?: DraftScope<string>;
  #manual?: DraftScope<PaymentDraft>;
  #beforeManual?: PaymentDraft;
  #active = true;
  readonly #options: EntryOptions = {
    active: () => this.#active,
    backFromChild: (phase) => this.#backFromChild(phase),
    beforeManual: () => this.#beforeManual,
    cash: () => this.#cash,
    cashDue: () => this.#cashDue,
    cashFit: () => this.#cashFit,
    cashScreen: () => this.#cashScreen,
    changed: (field) => this.#changed(field),
    changedDraft: () => this.#changedDraft(),
    demoReader: () => this.#demoReader,
    draft: (beforeManual) => this.#draft(beforeManual),
    emit: (type, detail) => this.#emit(type, detail),
    equipmentRow: (cardRequired) => this.#equipmentRow(cardRequired),
    feedback: () => this.#feedback,
    finishScan: () => this.#finishScan(),
    focusButton: (selector) => this.#focusButton(selector),
    held: () => this.#held(),
    itemsOnScreen: () => this.#itemsOnScreen,
    landscape: () => this.#landscape,
    manual: () => this.#manual,
    messages: () => this.#messages,
    money: (amount) => this.#money(amount),
    noticeList: (between) => this.#noticeList(between),
    opening: () => this.#opening,
    owing: () => this.#owing(),
    quietAmount: () => this.#quietAmount(),
    run: () => this.#run,
    shownRefusal: () => this.#shownRefusal,
    splitsOnScreen: () => this.#splitsOnScreen,
    warnings: (slot) => this.#warnings(slot),
    amountStep: () => this.amountStep,
    askingSecondCard: () => this.askingSecondCard,
    setAskingSecondCard: (value) => {
      this.askingSecondCard = value;
    },
    cardTip: () => this.cardTip,
    cashTyped: () => this.cashTyped,
    setCashTyped: (value) => {
      this.cashTyped = value;
    },
    chosenWay: () => this.chosenWay,
    externalRef: () => this.externalRef,
    setExternalRef: (value) => {
      this.externalRef = value;
    },
    itemsReview: () => this.itemsReview,
    method: () => this.method,
    otherCardMachineId: () => this.otherCardMachineId,
    setOtherCardMachineId: (value) => {
      this.otherCardMachineId = value;
    },
    outside: () => this.outside,
    ownReceipt: () => this.ownReceipt,
    setOwnReceipt: (value) => {
      this.ownReceipt = value;
    },
    people: () => this.people,
    picks: () => this.picks,
    quietEntry: () => this.quietEntry,
    scanning: () => this.scanning,
    tendered: () => this.tendered,
    setTendered: (value) => {
      this.tendered = value;
    },
    typedAmountValue: () => this.typedAmountValue,
    askGuest: () => this.#askGuest(),
    chooseWay: (way) => this.#chooseWay(way),
    compactKeys: () => this.#compactKeys,
    dropTip: () => this.#dropTip(),
    guests: () => this.#guests,
    notices: (between, notice) => this.#notices(between, notice),
    openSplit: () => this.#openSplit(),
    payFit: () => this.#payFit,
    quietMethod: (method) => this.#quietMethod(method),
    requestClose: () => this.#requestClose(),
    sharePay: () => this.#sharePay,
    takeOffAction: () => this.#takeOff,
    quietTip: () => this.quietTip,
    rowOpen: () => this.rowOpen,
    selectedAmount: () => this.selectedAmount,
    setAmountStep: (value) => {
      this.amountStep = value;
    },
    setCardTip: (value) => {
      this.cardTip = value;
    },
    setItemsReview: (value) => {
      this.itemsReview = value;
    },
    setMethod: (value) => {
      this.method = value;
    },
    setOutside: (value) => {
      this.outside = value;
    },
    setPeople: (value) => {
      this.people = value;
    },
    setPicks: (value) => {
      this.picks = value;
    },
    setQuietTip: (value) => {
      this.quietTip = value;
    },
    setRowOpen: (value) => {
      this.rowOpen = value;
    },
    setSelectedAmount: (value) => {
      this.selectedAmount = value;
    },
    setTypedAmountValue: (value) => {
      this.typedAmountValue = value;
    },
  };
  readonly #charge = new BillPayCharge(this, this.#options);
  readonly #payEntry = new BillPayEntry(this, this.#options, this.#charge);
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
    this.#charge.stopQuotes();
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
      method: this.#cashScreen ? this.#methodBeforeCash : this.method,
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
      this.#charge.keyed(value.method),
      this.sumUpConnected,
      this.quiet && this.#charge.tipsOnCard,
    );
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
    this.otherCardMachineId = value.otherCardMachineId;
    this.outside = value.outside;
    this.#feedback.attempted = false;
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
    this.#charge.retireSecondCard();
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
    if (this.#cash && !this.busy && !this.confirmationLocked && !this.takesCash) {
      if (this.preview !== null) this.leavePayChild("confirm");
      this.#retireTender();
      if (this.#entryBaseline?.method === "cash") {
        this.#entryBaseline = {
          ...this.#entryBaseline,
          method: this.#charge.methods()[0] ?? "card",
        };
        this.#entry?.commit(this.#entryBaseline);
      }
    }
    if (this.#beforeManual && !this.busy && !this.confirmationLocked && !this.#charge.canKeyCard)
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
      this.#charge.retireSecondCard();
    if (changed.has("way") || changed.has("handheld")) this.chosenWay = this.way ?? "whole";
    if (this.handheld) {
      const offered = this.#charge.methods();
      if (changed.has("handheld") || !offered.includes(this.method))
        this.method = offered[0] ?? "card";
    } else if (changed.has("takesCash")) this.method = this.takesCash ? "cash" : "card";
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
    const cashQuote = this.#cashScreen ? this.#charge.openingQuote() : null;
    const cashFigure = cashQuote?.preview ?? cashQuote?.cash;
    if (cashFigure != null) this.#cashDue = cashFigure.applied;
    const wasPending = (changed.get("taken") as PayTaken | null | undefined)?.pending !== undefined;
    if (changed.has("refusal")) {
      if (chargedOldAmount(this.refusal)) this.#retireTender();
      this.#feedback.newRefusal();
      if (this.refusal?.field === "otherCardMachineId") this.otherCardMachineId = undefined;
      // Quote again if Continue finds the cash short despite the screen's checked price.
      if (this.#cashScreen && cashShort(this.refusal) && cashQuote?.preview != null)
        this.#charge.quoteKey = "";
      if ((this.#run.cardInProgress || wasPending) && cardNotTaken(this.refusal)) this.#endRun();
    }
    if (changed.has("taken") && this.taken?.settled === true)
      this.#run.received(changed.get("taken") as PayTaken, this.#printer());
    if (changed.has("taken") && this.taken !== null) {
      const asked = (changed.has("asked") ? changed.get("asked") : this.asked) as PayRequest | null;
      if (!this.taken.settled)
        this.#takenWay = this.chosenWay === "items" ? asked?.choice.kind : this.chosenWay;
      this.#receiptPrinterForTaken = this.#printer() ?? undefined;
      const sent = this.#charge.sentOwnInvoice;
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
    const wanted = this.#charge.rowWantsOpen();
    // The sheet asked for under a guest's screen was not drawn: it opens as Pay shows.
    const guestLeft = this.#guestUp;
    this.#guestUp = this.guestBill !== null || this.#guestShare() !== null;
    if ((wanted && !this.#rowWanted) || (guestLeft && !this.#guestUp && this.rowOpen))
      this.openEquipmentRow();
    this.#rowWanted = wanted;
    if (changed.has("busy") && !this.busy)
      [this.#charge.sent, this.#charge.cashPressed] = [null, false];
    if (
      changed.has("readerPaymentInFlight") &&
      this.readerPaymentInFlight &&
      this.#charge.sent !== null
    )
      this.#charge.sent.at = Date.now();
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
    this.selectedAmount = null;
    if (refusalDismissed) this.#feedback.dismiss("refusal");
  }

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  #changed(field: Field): void {
    if (this.amountStep === null && (field === "amount" || field === "people" || field === "lines"))
      this.ownReceipt = null;
    if (this.#messages.field() === field) this.#feedback.dismiss("refusal");
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  async #focusButton(selector: string, child = "wt-button"): Promise<void> {
    await this.updateComplete;
    const host = this.shadowRoot!.querySelector<LitElement>(selector);
    await host?.updateComplete;
    const button = host?.shadowRoot?.querySelector<LitElement>(child) ?? host;
    await button?.updateComplete;
    button?.shadowRoot?.querySelector("button")?.focus();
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
    return this.quietEntry && this.method === "cash";
  }

  override updated(): void {
    this.#shownPaying = showPayingGuest(
      this.shadowRoot!,
      this.#shownPaying,
      this.#landscape.matches,
    );
    this.#charge.updateQuote();
  }

  override render() {
    const moving = this.paymentsOnly
      ? null
      : (this.#demoReader.render() ??
        this.#splitScreen() ??
        this.#paidScreen() ??
        this.#charge.cardWaiting());
    const share = moving === null ? this.#guestShare() : null;
    const whole = moving === null && !this.paymentsOnly ? this.guestBill : null;
    const guest = share ? guestShareView(this.guestFacts!, this.balance) : whole;
    const panel = moving ?? (guest && this.#guestPanel(guest, share));
    const opening =
      this.#opening ||
      panel !== null ||
      (this.busy && (this.#charge.cashPressed || (this.#beforeManual && !this.confirmationLocked)));
    const view = opening
      ? undefined
      : this.showsRefundAcknowledgment
        ? { body: html`<slot name="refund-acknowledgment"></slot>`, actions: nothing }
        : this.paymentsOnly
          ? paymentsOnlyView(this.#payEntry.payments(), this.#messages.bottom(), () =>
              this.#requestClose(),
            )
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
          ? this.#payEntry.quietPay()
          : html` <div class="body">
                ${payCreditNotice(this.credited)} ${view.body}
                ${readerStopControl(this.#charge.stopControl())}
              </div>
              ${view.actions} ${this.#warnings("footer")}`)
      }
    </wt-dialog>`;
  }

  get #tipByCard(): boolean {
    // The box refuses a hand-keyed card from a device whose profile does not take one.
    return this.tipsEnabled && (this.#charge.readerCard || this.takesManualCard);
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
    if (!this.#guests.repriced(this.#charge.quoteForChoice()?.applied)) return;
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
    return this.#charge.quoteForChoice()?.applied ?? this.#quietAmount();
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

  #warnings(slot?: string) {
    return html`${payCaptureWarning(this.itemCapture ?? this.balance?.captureWarning, slot)}${payRefusal(this.rowOpen ? null : this.notice, slot)}`;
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
    return (
      this.#splitsOnScreen && this.chosenWay === "share" && !this.shareWays && this.#charge.canAsk()
    );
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
      warnings: this.#warnings("message"),
      close: () => this.#requestClose(),
    };
    if (part !== undefined)
      return partPaidScreen({
        ...paid,
        payment: part,
        checkPending: this.checkPending,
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
      result:
        taken?.pending === undefined || (this.checkPending && cardInProgress(balance))
          ? nothing
          : uncertainPayment(taken.pending, false),
      payments: holdsOtherPayments(balance, this.#run)
        ? this.#payEntry.payments()
        : pendingRows(this),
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

  #quietMethod(method: "cash" | "manual"): void {
    const receipt = this.#charge.receiptQuote();
    if (this.ownReceipt === null && receipt !== null && this.#charge.ownReceiptAsked(receipt))
      this.ownReceipt = false;
    if (method === "cash") {
      // Before cash is chosen, To pay is the card's figure without its tip.
      const quote = this.#charge.openingQuote();
      this.#cashDue = (quote?.preview ?? quote?.cash)?.applied ?? null;
      this.tendered = "";
      this.cashTyped = false;
      this.#feedback.attempted = false;
      this.#methodBeforeCash = this.method;
    } else {
      this.#beforeManual = this.#draft();
      this.otherCardMachineId = openingMachine(this.otherCardMachines, this.otherCardMachineVenue);
    }
    this.method = method;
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
      this.#feedback.attempted = false;
      this.#cash?.dispose();
      this.#cash = undefined;
      this.tendered = "";
      this.cashTyped = false;
      this.method = this.#methodBeforeCash;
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
    return separateRow(this) ?? payHeldNotices(this, this.#afterTaken === "editing");
  }

  #notices(between: TemplateResult | typeof nothing = nothing, notice = true): TemplateResult {
    return html`${this.#noticeList([between], notice)}`;
  }

  #noticeList(
    between: (TemplateResult | typeof nothing)[],
    notice = true,
  ): (TemplateResult | typeof nothing)[] {
    return [
      payCreditNotice(this.credited),
      refundNotice(this.refunded),
      ...between,
      notice ? payNotice(this.notice) : nothing,
    ];
  }

  #body(): SheetView {
    const step = this.nextOffered
      ? this.#nextActions()
      : this.asked === null || this.preview === null
        ? this.#payEntry.form()
        : this.#charge.confirmStep(this.asked, this.preview);
    return paymentResult(this, this.#takenWay, this.#payEntry.payments(), step, this.nextOffered);
  }

  #nextActions(): SheetView {
    const left = this.taken?.pending === undefined ? this.#sharesLeft() : 0;
    return nextPaymentActions({
      body: payNotice(this.notice),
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

  get #separatePayHistory() {
    return this.payHistory ?? this.qrHistory;
  }

  #equipmentRow(cardRequired: boolean): TemplateResult | typeof nothing {
    if (!this.handheld) return payNotice(this.notice);
    return html`${payNotice(this.notice)}${payEquipmentRow(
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
}

declare global {
  interface HTMLElementTagNameMap {
    "till-bill-pay-dialog": TillBillPayDialog;
  }
}
