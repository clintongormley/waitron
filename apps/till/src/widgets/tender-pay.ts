import type { AllergyPatch } from "@waitron/module";
import type { LateSend } from "../api/drafts-api.js";
import { tenderPayStyles } from "./tender-pay-styles.js";
import { TenderCash, tenderCashStyles } from "./tender-cash.js";
import { focusIn } from "./focus-in.js";
import {
  drawsCounterFoot,
  orderFootStyles,
  refusalLineStyles,
  renderOrderFoot,
  type CounterFoot,
} from "./order-foot.js";
import { cardWaitingStyles, type ReaderStopControl } from "./card-waiting.js";
import { outsideCardValues, outsideCardStyles } from "./outside-card.js";
import { renderTenderConfirmation } from "./tender-confirmation.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { EMPTY_MENU_FILTERS, type MenuFilters } from "../menu-filter.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  submitOnEnter,
  formMessage,
  baseStyles,
  leaveCoordinatorFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { compareDecimal, decimal, formatMoney, type Decimal } from "@waitron/shared";
import {
  amountOf,
  owedFrom,
  readsOwed,
  type Owed,
  type OwedReader,
} from "../state/counter-owed.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { receiptLanguageButton } from "./receipt-language.js";
import { TenderPayCard, typedAmountEntryStyles } from "./tender-pay-card.js";
import { tipEntryStyles } from "./tender-pay-tip.js";
import { TenderPayHold } from "./tender-pay-hold.js";
import { padInputFor, pressIfEnabled } from "../state/pad-keys.js";
import { StoreChangeController } from "../state/store-controller.js";
import type { OrderFlow } from "../api/orders-api.js";
import type { PayOutcome, Tender } from "../api/payments-api.js";
import type { TillActiveReader } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { PropertyValues } from "lit";
import {
  refreshWeighedDish,
  renderWeighedDishOptions,
  renderWeighing,
  selectWeighedDish,
  type WeighedDishDraft,
  type WeighedDishOptions,
} from "./tender-pay-weighed-dish.js";
import { helpAnchorStyles, helpBadge } from "./help-badge.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";

/**
 * For `cash`, `amount` is the FULL operator-entered tendered amount. `card` is a manual
 * bank-terminal charge: `amount` is what is still owed, and `externalRef` is the terminal's optional
 * operation number. `owed`, set only when the form read it, is as on {@link Tender}.
 */
export type ConfirmPaymentDetail =
  | { method: "cash"; amount: string; owed?: string }
  | ({
      method: "card";
      amount: string;
      owed?: string;
      addedTip?: string;
      externalRef?: string;
      otherCardMachineId?: string;
    } & OutsideCardDetails);

export interface RetainedTender {
  tender: Tender;
  outstanding: string;
  /** The listed machine's name when the card was sent, kept for staff to match its slip after
   * setup drops it. Never sent: the request names the machine by id. */
  machineName?: string;
}

export interface ParkOrderDetail {
  label?: string;
}

export interface CollectCardDetail {
  tip?: string;
  simulationOutcome?: "captured" | "declined" | "attempting";
  /** Absent when the operator never picked one — the server then falls back to the paying
   * device's chosen reader, else its profile's default. */
  readerId?: string;
}

/** `"none"` keeps the Card button on the manual path; every other value emits
 * `collect-card`. */
export type CardProvider =
  "none" | "stripe_terminal" | "stripe_on_device" | "sumup_cloud" | "simulator";

export type CardOutcome = Exclude<PayOutcome, { outcome: "captured" | "partial" }> & {
  noPaymentTaken?: true;
};

type EntryDraft = {
  entry: string;
  label: string;
  ref: string;
  outside: OutsideCardDetails;
  tip: string;
};
type CardDraft = {
  tip: string;
};

export type View =
  "idle" | "paying" | "weighing" | "holding" | "card" | "collecting" | "card_outcome";

export function opensCounterPay(
  hasSetMenus: boolean,
  paymentWindow: boolean,
  total: Decimal,
): boolean {
  return hasSetMenus || (paymentWindow && compareDecimal(total, decimal("0")) > 0);
}

/**
 * The pay flow and unit-quantity entry. It coordinates only through the store and never
 * references a sibling widget.
 */
@customElement("till-tender-pay")
export class TillTenderPay extends LitElement {
  static override styles = [
    typedAmountEntryStyles,
    tipEntryStyles,
    orderFootStyles,
    baseStyles,
    outsideCardStyles,
    refusalLineStyles,
    helpAnchorStyles,
    tenderPayStyles,
    tenderCashStyles,
    cardWaitingStyles,
  ];

  /** The order this widget settles. Set before the widget connects (its lifecycle subscribes). */
  @property({ attribute: false }) store!: WorkingOrderStore;
  @property({ attribute: false }) filters: MenuFilters = EMPTY_MENU_FILTERS;
  /**
   * A sale or order is being sent (card-grid also ORs its held basket into it). Disabling the
   * controls is only the VISIBLE half of the guard against a second send; the real safety is the
   * app's own single-flight flags (`till-app`'s `submitting` and `placing`).
   */
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) sendingTender: "cash" | "card" | "pay" | null = null;
  /** The pay controls are held while nothing is being sent, so amount entry can stay available. */
  @property({ type: Boolean }) held = false;
  @property() mode: OrderFlow = "prepay";
  /** Only amount entry, for a screen that takes payment elsewhere. */
  @property({ type: Boolean }) weighOnly = false;
  @property({ attribute: false }) readOrderSheetInsets?: () => OrderSheetInsets;
  @property({ type: Boolean }) paymentWindow = false;
  @property({ attribute: false }) counterFoot?: CounterFoot;
  /** Ignored when {@link mode} is `"prepay"`, which has no separate collect stage. */
  @property() stage: "order" | "collect" = "order";
  @property() cardProvider: CardProvider = "none";
  @property({ type: Boolean }) tipsEnabled = false;
  /** False on a device whose profile does not take cash: no Cash button. */
  @property({ type: Boolean }) takesCash = true;
  @property({ type: Boolean }) takesManualCard = false;
  @property({ attribute: false }) cardOutcome?: CardOutcome;
  @property({ attribute: false }) readerStop?: ReaderStopControl;
  @property({ attribute: false }) cardRetryDetail?: CollectCardDetail;
  /** Bumped by the app when no card attempt is still running, after any retry and any
   * kitchen-station question an attempt asks, whether or not it produced a {@link cardOutcome}. */
  @property({ attribute: false }) cardAttemptsOver = 0;
  @property({ attribute: false }) activeReaders: TillActiveReader[] = [];
  /** Only names the default on screen — never sent; no chosen reader already means
   * "use the device default". */
  @property() defaultReaderId?: string;
  /** The receipt languages staff may choose from; the button shows only when there are several. */
  @property({ attribute: false }) receiptLanguages: string[] = [];
  /** False at a table, whose orders are not parked: no Hold. */
  @property({ type: Boolean }) parks = true;
  /** Cash, Card, Other card machine, Confirm payment, a declined card's Retry and the Cash screen's
   * take-cash button are greyed out but stay tappable; a tap dispatches `pay-quiet-tap` and starts nothing, so the
   * screen can say why. */
  @property({ type: Boolean }) payQuiet = false;
  /** False while the order is paid more than it comes to: its excess is settled first. */
  @property({ type: Boolean }) payOffered = true;
  /** The language this order's receipt prints in. */
  @property() receiptLanguage = "";
  @property({ attribute: false }) confirmation?: RetainedTender;
  /** False draws {@link confirmation} without Confirm payment, which sends it again. */
  @property({ type: Boolean }) resends = true;
  /** The app's refusal says {@link confirmation}'s warning, so it is not drawn again here. */
  @property({ type: Boolean }) unconfirmedSaid = false;
  /** Read before Cash or a hand-keyed card collects a placed order, which may be part paid. */
  @property({ attribute: false }) readOwed?: OwedReader;
  /** The latest press's read, `owed` unset while unanswered. Each press makes a new object, so an
   * answer finding another one here belongs to an earlier press and is dropped. */
  @state() private owedAsk?: { orderId: string; tender: "cash" | "card"; owed?: Owed };

  @state() private view: View = "idle";
  @state() private entry = "";
  @state() private labelEntry = "";
  @state() private refEntry = "";
  @state() private outside: OutsideCardDetails = {};
  /** The dishes offered now: one being weighed shows their allergens and diets. */
  @property({ attribute: false }) products: readonly TillProduct[] = [];

  @state() private selected?: TillProduct;
  @state() private modifierDraft?: WeighedDishDraft;
  readonly #weighing: WeighedDishOptions;
  readonly #card: TenderPayCard;
  readonly #hold: TenderPayHold;
  @state() private tipEntry = "";
  /** Until the tip is typed on after the card entry opens, the keypad's Enter confirms nothing. */
  #tipTyped = false;
  #tipOrderId?: string;
  @property({ type: Boolean }) sumUpConnected = false;

  @state() private chosenReaderId?: string;
  @state() private pickingReader = false;
  #checkingTender = false;
  readonly #entryOwner = {};
  readonly #extrasOwner = {};
  #entryScope?: DraftScope<EntryDraft>;
  #extrasScope?: DraftScope<CardDraft>;
  #cash?: TenderCash;
  #entryBaseline?: EntryDraft;
  #extrasBaseline?: CardDraft;
  #entryView?: View;
  #leave?: LeaveCoordinator;
  readonly #beforeParkClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (!this.#leave ||
      (await this.#leave.request({ scopes: [this.#entryOwner], reason, proceed() {} })) ===
        "proceeded");

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("resize", this.#placeOrderPanels);
    this.requestUpdate();
  }

  readonly #placeOrderPanels = () => {
    const dish = this.renderRoot.querySelector("till-modifier-picker");
    if (dish === null) return;
    const insets = this.readOrderSheetInsets?.();
    if (insets) dish.orderSheetInsets = insets;
  };

  /** The table's menu sheet gives its footer's room to the weighing keypad while it is up. */
  override updated(changed: PropertyValues<this>): void {
    if ((changed as PropertyValues).has("view"))
      this.dispatchEvent(
        new CustomEvent("weighing-change", {
          detail: { weighing: this.view === "weighing" },
          bubbles: true,
          composed: true,
        }),
      );
  }

  override disconnectedCallback(): void {
    window.removeEventListener("resize", this.#placeOrderPanels);
    this.#entryScope?.dispose();
    this.#extrasScope?.dispose();
    this.#entryScope = undefined;
    this.#extrasScope = undefined;
    this.#cash?.release();
    this.#leave = undefined;
    if (this.owedAsk?.owed === undefined) this.owedAsk = undefined;
    super.disconnectedCallback();
  }

  #entryDraft(): EntryDraft {
    return {
      entry: this.entry,
      label: this.labelEntry,
      ref: this.refEntry,
      outside: this.outside,
      tip: this.tipEntry,
    };
  }

  #cardDraft(): CardDraft {
    return { tip: this.tipEntry };
  }

  #sameNumber(a: string, b: string): boolean {
    const amount = (value: string) => {
      const trimmed = value.trim().replace(/\.$/, "");
      return decimal(trimmed === "" ? "0" : trimmed);
    };
    try {
      return compareDecimal(amount(a), amount(b)) === 0;
    } catch {
      return a === b;
    }
  }

  #syncScopes(): void {
    if (!this.isConnected) return;
    this.#leave ??= leaveCoordinatorFor(this);
    const editable = ["weighing", "holding", "card"].includes(this.view);
    if (this.#entryView !== this.view || !editable) {
      this.#entryScope?.dispose();
      this.#entryScope = undefined;
      this.#entryBaseline = undefined;
      this.#entryView = this.view;
    }
    if (editable && !this.#entryScope) {
      const view = this.view;
      this.#entryBaseline ??= this.#entryDraft();
      this.#entryScope = this.#leave?.register<EntryDraft>({
        id: this.#entryOwner,
        parent: this,
        current: () => this.#entryDraft(),
        snapshot: (value) => ({ ...value }),
        equal: (a, b) =>
          view === "holding"
            ? a.label.trim() === b.label.trim()
            : view === "card"
              ? this.#sameNumber(a.tip, b.tip) &&
                a.ref.trim() === b.ref.trim() &&
                outsideCardValues(a.outside, this.sumUpConnected).externalProvider ===
                  outsideCardValues(b.outside, this.sumUpConnected).externalProvider &&
                (a.outside.externalMachine ?? "").trim() ===
                  (b.outside.externalMachine ?? "").trim()
              : this.#sameNumber(a.entry, b.entry),
        restore: (value) => {
          this.entry = value.entry;
          this.labelEntry = value.label;
          this.refEntry = value.ref;
          this.outside = value.outside;
          this.tipEntry = value.tip;
          this.#tipTyped = false;
        },
      });
      this.#entryScope?.commit(this.#entryBaseline);
    }
    if (
      this.cardProvider !== "none" &&
      this.view !== "collecting" &&
      this.view !== "card_outcome"
    ) {
      if (!this.#extrasScope) {
        this.#extrasBaseline ??= this.#cardDraft();
        this.#extrasScope = this.#leave?.register<CardDraft>({
          id: this.#extrasOwner,
          parent: this,
          current: () => this.#cardDraft(),
          snapshot: (value) => ({ ...value }),
          equal: (a, b) => !this.tipsEnabled || this.#sameNumber(a.tip, b.tip),
          restore: (value) => {
            this.tipEntry = value.tip;
            this.#tipTyped = false;
          },
        });
        this.#extrasScope?.commit(this.#extrasBaseline);
      }
    } else {
      this.#extrasScope?.dispose();
      this.#extrasScope = undefined;
      this.#extrasBaseline = undefined;
    }
  }

  #finishEntry(): void {
    this.#entryScope?.dispose();
    this.#entryScope = undefined;
    this.#entryBaseline = undefined;
  }

  #cancelBlocked(): boolean {
    return this.busy && (this.view !== "weighing" || !this.held);
  }

  #requestCancel(): void {
    if (!this.isConnected) return;
    if (this.view === "collecting" || this.view === "card_outcome") {
      this.#cancel();
      return;
    }
    if (this.#cancelBlocked()) return;
    if (this.#entryScope && this.#leave) {
      void this.#leave.request({
        scopes: [this.#entryOwner],
        reason: "cancel",
        proceed: () => {
          if (this.isConnected && !this.#cancelBlocked()) this.#cancel();
        },
      });
    } else this.#cancel();
  }

  constructor() {
    super();
    this.#weighing = {
      host: this,
      getView: () => this.view,
      setView: (value) => (this.view = value),
      getEntry: () => this.entry,
      setEntry: (value) => (this.entry = value),
      getSelected: () => this.selected,
      setSelected: (value) => (this.selected = value),
      getModifierDraft: () => this.modifierDraft,
      setModifierDraft: (value) => (this.modifierDraft = value),
      requestNavigation: (proceed) => {
        if (this.#entryScope && this.#leave)
          void this.#leave.request({ scopes: [this.#entryOwner], reason: "navigation", proceed });
        else proceed();
      },
      finishEntry: () => this.#finishEntry(),
      entryChanged: () => this.#entryScope?.changed(),
      requestCancel: () => this.#requestCancel(),
      cancelBlocked: () => this.#cancelBlocked(),
      onFormKey: (event) => this.#onFormKey(event),
      button: (selector) => this.#button(selector),
    };
    this.#card = new TenderPayCard({
      host: this,
      get view() {
        return this.host.view;
      },
      set view(value) {
        this.host.view = value;
      },
      get refEntry() {
        return this.host.refEntry;
      },
      set refEntry(value) {
        this.host.refEntry = value;
      },
      get outside() {
        return this.host.outside;
      },
      set outside(value) {
        this.host.outside = value;
      },
      get tipEntry() {
        return this.host.tipEntry;
      },
      set tipEntry(value) {
        this.host.tipEntry = value;
      },
      getTipTyped: () => this.#tipTyped,
      setTipTyped: (value) => (this.#tipTyped = value),
      getChosenReaderId: () => this.chosenReaderId,
      setChosenReaderId: (value) => (this.chosenReaderId = value),
      getPickingReader: () => this.pickingReader,
      setPickingReader: (value) => (this.pickingReader = value),
      get reading() {
        return this.host.#reading;
      },
      get due() {
        return this.host.#due;
      },
      get dueLabel() {
        return this.host.#dueLabel;
      },
      get owed() {
        return amountOf(this.host.#owed?.owed);
      },
      readOwedThen: (open) => this.#readOwedThen("card", open),
      checkBeforeTender: (onProceed) => this.#checkBeforeTender(onProceed),
      finishEntry: () => this.#finishEntry(),
      entryChanged: () => this.#entryScope?.changed(),
      finishExtras: () => this.#finishExtras(),
      extrasChanged: () => this.#extrasScope?.changed(),
      resetTip: () => this.#resetTip(),
      requestCancel: () => this.#requestCancel(),
      tenderEventName: () => this.#tenderEventName(),
      cardVariant: () => this.#tenderVariant("card"),
      quietTap: () => this.#quietTap(),
    });
    this.#hold = new TenderPayHold({
      host: this,
      get view() {
        return this.host.view;
      },
      set view(value) {
        this.host.view = value;
      },
      get labelEntry() {
        return this.host.labelEntry;
      },
      set labelEntry(value) {
        this.host.labelEntry = value;
      },
      get parkDisabled() {
        return this.host.#parkDisabled;
      },
      beforeParkClose: this.#beforeParkClose,
      finishEntry: () => this.#finishEntry(),
      entryChanged: () => this.#entryScope?.changed(),
      cancel: () => this.#cancel(),
      requestCancel: () => this.#requestCancel(),
    });
    new StoreChangeController(this, () => this.store);
    new StoreChangeController(
      this,
      () => this.store,
      "product-selected",
      (product) => selectWeighedDish(this.#weighing, product as TillProduct),
    );
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (
      this.owedAsk !== undefined &&
      (this.owedAsk.orderId !== this.store.id ||
        (["mode", "stage", "paymentWindow", "readOwed"] as const).some((key) => changed.has(key)))
    ) {
      if (this.view === "paying" || this.view === "card") this.#cancel();
      this.owedAsk = undefined;
    }
    if ((changed as PropertyValues).has("view") || changed.has("paymentWindow"))
      this.#card.feedback.reset();
    this.#card.syncOutcome(changed.has("cardOutcome"));
    if (changed.has("cardAttemptsOver") && this.view === "collecting") {
      this.view = "idle";
    }
    if (this.#tipOrderId !== this.store.id) {
      this.#resetTip();
      this.#tipOrderId = this.store.id;
    }
    if (changed.has("products")) refreshWeighedDish(this.#weighing);
    this.#syncScopes();
    this.#syncCash();
  }

  /** Cash is up while the form pays cash on something owed, guarding its cash while connected. */
  #syncCash(): void {
    if (this.view === "paying" && this.#owesCash) {
      if (this.isConnected) (this.#cash ??= new TenderCash(this)).open(this.#leave, ".pay");
    } else if (this.#cash?.shown) this.#cash.close();
  }

  #agreement?: { visit: number; answer: LateSend };
  takeAgreement(): LateSend | undefined {
    const held = this.#agreement;
    this.#agreement = undefined;
    return held?.visit === this.store.loadGeneration ? held?.answer : undefined;
  }

  #checkBeforeTender(onProceed: (allergy?: AllergyPatch) => void): void {
    if (!this.isConnected || this.busy || this.#checkingTender || this.#reading) return;
    this.#checkingTender = true;
    this.#agreement = undefined;
    const resolve = (proceed: boolean, answer?: LateSend, allergy?: AllergyPatch) => {
      this.#checkingTender = false;
      if (proceed && this.isConnected && !this.busy) {
        if (answer) this.#agreement = { visit: this.store.loadGeneration, answer };
        onProceed(allergy);
      }
    };
    const event = new CustomEvent("check-before-tender", {
      detail: { resolve, direct: !this.#opensPaymentWindow() },
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    this.dispatchEvent(event);
    if (!event.defaultPrevented) resolve(true);
  }

  #startPaying(): void {
    this.#checkBeforeTender(() =>
      this.#readOwedThen("cash", () => {
        this.view = "paying";
        if (!this.#owesCash) void focusIn(this, ".confirm", { preventScroll: true });
      }),
    );
  }

  /** This order's latest press's read: an order changed since has none. */
  get #owed() {
    return this.owedAsk?.orderId === this.store.id ? this.owedAsk : undefined;
  }

  get #reading(): "cash" | "card" | undefined {
    return this.#owed?.owed === undefined ? this.#owed?.tender : undefined;
  }

  get #due(): Decimal {
    return amountOf(this.#owed?.owed) ?? this.store.total;
  }

  get #owesCash(): boolean {
    return compareDecimal(this.#due, decimal("0")) > 0;
  }

  get #dueLabel(): StringKey {
    return compareDecimal(this.#due, this.store.total) < 0 ? "bill_pay.outstanding" : "label.total";
  }

  #readOwedThen(tender: "cash" | "card", open: () => void): void {
    this.owedAsk = undefined;
    if (!readsOwed(this)) return open();
    const ask = { orderId: this.store.id, tender };
    this.owedAsk = ask;
    void owedFrom(this.readOwed!, ask.orderId).then((owed) => {
      if (this.owedAsk !== ask) return;
      const current =
        ask.orderId === this.store.id &&
        this.isConnected &&
        !this.busy &&
        this.view === "idle" &&
        readsOwed(this);
      this.owedAsk = current ? { ...ask, owed } : undefined;
      if (current && "amount" in owed) open();
    });
  }

  @property({ type: Boolean }) hasSetMenus = false;

  get #parkDisabled(): boolean {
    return this.busy || (this.store.lineCount === 0 && !this.hasSetMenus);
  }

  #finishExtras(): void {
    this.#extrasScope?.dispose();
    this.#extrasScope = undefined;
    this.#extrasBaseline = undefined;
  }

  #resetTip(): void {
    this.#card.clearDemoReader();
    this.#finishExtras();
    this.#card.feedback.reset();
    this.tipEntry = "";
    this.#tipTyped = false;
  }

  #place(): void {
    this.dispatchEvent(new CustomEvent("place-order", { bubbles: true, composed: true }));
  }

  #cancel(): void {
    if (this.view === "card_outcome") {
      this.dispatchEvent(
        new CustomEvent("card-outcome-dismissed", { bubbles: true, composed: true }),
      );
    }
    this.#finishEntry();
    // The idle screen may draw no tip field to correct it in.
    if (this.view === "card" && this.#card.tipInvalid()) this.tipEntry = "";
    this.selected = undefined;
    this.entry = "";
    this.labelEntry = "";
    this.refEntry = "";
    this.view = "idle";
  }

  /** At the order stage the tender pays an open order; only a placed one is collected. */
  #tenderEventName(): "confirm-payment" | "collect-order" {
    return this.#collects ? "collect-order" : "confirm-payment";
  }

  /** Guarded so a short tender can never be emitted, even if Confirm is force-clicked past its
   * disabled state. */
  #confirm(): void {
    if (!this.isConnected || this.busy || this.view !== "paying") return;
    const amount = this.#owesCash ? (this.#cash?.toSend(this.#due) ?? null) : "0";
    if (amount === null) return;
    const owed = amountOf(this.#owed?.owed);
    this.#finishEntry();
    this.#cash?.close();
    this.#resetTip();
    const detail: ConfirmPaymentDetail = {
      method: "cash",
      amount,
      ...(owed === undefined ? {} : { owed }),
    };
    this.dispatchEvent(
      new CustomEvent<ConfirmPaymentDetail>(this.#tenderEventName(), {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
    this.view = "idle";
  }

  restoreManualCard(tender: Extract<Tender, { method: "card" }>): void {
    this.#finishEntry();
    this.#entryView = "card";
    this.#entryBaseline = { entry: "", label: "", ref: "", outside: {}, tip: "" };
    this.tipEntry = tender.addedTip ?? "";
    this.#tipTyped = false;
    this.refEntry = tender.externalRef ?? "";
    this.outside = outsideCardValues(tender);
    this.view = "card";
  }

  /** Escape presses Cancel; Enter in the weight field presses Add. */
  #onFormKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.repeat) return;
    if (padInputFor(event, "decimal")?.kind === "escape") {
      event.preventDefault();
      event.stopPropagation();
      pressIfEnabled(this.#button(".cancel"));
    } else {
      submitOnEnter(event, this.#button(".add"));
    }
  }

  override render() {
    const message = this.counterFoot?.message ?? nothing;
    const at = this.#messagePlace;
    return html`${at === "top" ? message : nothing}${this.#renderView(at === "actions" ? message : nothing)}${this.#hold.renderHolding()}${this.#card.renderReaderPicker()}${this.#card.renderDemoReader()}${renderWeighedDishOptions(this.#weighing)}`;
  }

  /** Where {@link counterFoot}'s message goes: in the foot bar, above the idle screen's or the card
   * form's actions when there is no foot bar, or above whatever else is drawn. */
  get #messagePlace(): "foot" | "actions" | "top" {
    if (this.confirmation !== undefined || this.weighOnly) return "top";
    const footBar = drawsCounterFoot(this.counterFoot, this.payOffered);
    if (this.view === "card") return footBar ? "top" : "actions";
    if (this.view !== "idle" || this.readerStop !== undefined) return "top";
    if (footBar) return "foot";
    return this.#collects || this.store.lineCount > 0 ? "actions" : "top";
  }

  /** A placed order is collected rather than paid or placed. */
  get #collects(): boolean {
    return this.mode !== "prepay" && this.stage === "collect";
  }

  #renderView(message: TemplateResult | typeof nothing) {
    const aboveActions = html`${this.#renderOwedRefusal()}${message}`;
    if (this.confirmation !== undefined) return this.#renderConfirmation(this.confirmation);
    if (this.view === "weighing") return renderWeighing(this.#weighing);
    if (this.weighOnly) return nothing;
    if (this.view === "paying") return this.#renderPaying();
    if (this.view === "holding") return nothing;
    if (this.view === "card") return this.#card.renderCard(aboveActions);
    if (this.view === "collecting" || this.readerStop !== undefined)
      return this.#card.renderCollecting();
    if (this.view === "card_outcome") return this.#card.renderCardOutcome();
    return this.#renderIdle(aboveActions);
  }

  #renderIdle(aboveActions: TemplateResult) {
    const disabled = this.store.lineCount === 0 || this.busy;
    if (this.#collects) return this.#renderIdleCollect(disabled, aboveActions);
    return this.#renderIdlePay(disabled, this.mode !== "prepay", aboveActions);
  }

  #tenderVariant(action: "cash" | "card" | "pay"): "primary" | "secondary" {
    if (this.busy && this.sendingTender !== action) return "secondary";
    return (this.payQuiet && action === "pay") ||
      this.held ||
      (!this.busy && this.store.lineCount === 0)
      ? "secondary"
      : "primary";
  }

  /** True, after telling the screen, when the tap must start nothing. */
  #quietTap(): boolean {
    if (!this.payQuiet) return false;
    this.dispatchEvent(
      new CustomEvent("pay-quiet-tap", { detail: {}, bubbles: true, composed: true }),
    );
    return true;
  }

  #opensPaymentWindow(): boolean {
    if (this.counterFoot) return this.counterFoot.amount !== null;
    return opensCounterPay(this.hasSetMenus, this.paymentWindow, this.store.total);
  }

  #openPaymentWindow(): void {
    this.#checkBeforeTender((allergy) => {
      this.dispatchEvent(
        new CustomEvent("counter-bill-pay", {
          detail: allergy ? { allergy } : {},
          bubbles: true,
          composed: true,
        }),
      );
    });
  }

  #renderCounterFoot(extraAction?: TemplateResult | typeof nothing) {
    const foot = this.counterFoot;
    if (foot === undefined || !drawsCounterFoot(foot, this.payOffered)) return nothing;
    const empty = this.store.lineCount === 0;
    const pay = this.payOffered ? foot.amount : null;
    return renderOrderFoot({
      counter: true,
      message: foot.message,
      extraAction,
      menu: foot.openMenu !== undefined,
      payAmount: pay,
      payPrimary: !foot.sendCount && !this.held,
      payLoading: this.busy && this.sendingTender === "pay",
      payDisabled: empty || this.busy,
      sendDisabled: this.busy,
      sendCount: foot.sendCount,
      counterRound: foot.round,
      busy: foot.busy,
      onPay: () => this.#openPaymentWindow(),
      onSend: () => this.#place(),
      onMenu: () => foot.openMenu?.(),
    });
  }

  #renderTenderButtons(idleDisabled: boolean) {
    if (!this.payOffered || (this.counterFoot && this.store.lineCount === 0)) return nothing;
    if (this.#opensPaymentWindow() && this.counterFoot) return nothing;
    if (this.#opensPaymentWindow())
      return html`<wt-button
        data-counter-pay
        variant=${this.#tenderVariant("pay")}
        .loading=${this.busy && this.sendingTender === "pay"}
        size="md"
        ?disabled=${idleDisabled}
        @click=${() => this.#openPaymentWindow()}
        >${t("action.pay")}</wt-button
      >`;
    // A quiet tap must reach `#quietTap` to say why, even before the store holds a line.
    const disabled = this.payQuiet ? this.busy : idleDisabled;
    if (!this.takesCash)
      return html`
        <p class="cash-at-till">${t("tender.cash_at_till")}</p>
        <div class="tenders">${this.#card.renderCardButton(disabled)}</div>
      `;
    return html`
      <div class="tenders">
        <wt-button
          class="pay"
          variant=${this.#tenderVariant("cash")}
          .unavailable=${this.payQuiet}
          .loading=${(this.busy && this.sendingTender === "cash") || this.#reading === "cash"}
          size="md"
          ?disabled=${disabled}
          @click=${() => {
            if (!this.#quietTap()) this.#startPaying();
          }}
        >
          ${t("tender.cash")}
        </wt-button>
        ${this.#card.renderCardButton(disabled)}
      </div>
    `;
  }

  #renderReceiptLanguageButton(disabled: boolean) {
    return receiptLanguageButton(this, this.receiptLanguages, this.receiptLanguage, disabled);
  }

  #renderOwedRefusal() {
    const owed = this.#owed?.owed;
    return formMessage(owed !== undefined && "refusal" in owed ? t(owed.refusal) : "");
  }

  /** No Hold: a placed order is not parked again. */
  #renderIdleCollect(disabled: boolean, aboveActions: TemplateResult) {
    return html`
      ${this.#opensPaymentWindow() ? nothing : html`${this.#card.renderCardExtras()}`}
      ${aboveActions}
      <div class="actions">
        ${this.#renderTenderButtons(disabled)} ${this.#renderReceiptLanguageButton(disabled)}
      </div>
      ${this.#renderCounterFoot()}
    `;
  }

  /** `withPlace`: a zone that sends to the kitchen without payment can still send it unpaid. */
  #renderIdlePay(disabled: boolean, withPlace: boolean, aboveActions: TemplateResult) {
    if (this.counterFoot && this.store.lineCount === 0) return this.#renderCounterFoot();
    const parkInFoot = drawsCounterFoot(this.counterFoot, this.payOffered);
    return html`
      ${this.#opensPaymentWindow() ? nothing : html`${this.#card.renderCardExtras()}`}
      ${aboveActions}
      <div class="actions idle-actions">
        ${this.#renderTenderButtons(disabled)}
        ${
          withPlace && !this.counterFoot
            ? html`<wt-button
                class="place"
                variant="secondary"
                size="lg"
                ?disabled=${disabled}
                @click=${() => this.#place()}
              >
                ${t("action.place")}
              </wt-button>`
            : nothing
        }
        ${parkInFoot ? nothing : this.#renderPark()} ${this.#renderReceiptLanguageButton(disabled)}
      </div>
      ${this.#renderCounterFoot(parkInFoot ? this.#renderPark() : nothing)}
    `;
  }

  #renderPark() {
    return this.parks
      ? html`<span class="help-anchor"
          ><wt-button
            class="hold"
            variant="secondary"
            size="md"
            ?disabled=${this.#parkDisabled}
            @click=${() => this.#hold.startHolding()}
          >
            ${t("action.hold")} </wt-button
          >${helpBadge("help.counter.park", t("action.hold"))}</span
        >`
      : nothing;
  }

  #retryConfirmation(confirmation: RetainedTender): void {
    if (!this.isConnected || this.busy || this.confirmation !== confirmation) return;
    this.dispatchEvent(
      new CustomEvent<ConfirmPaymentDetail>(this.#tenderEventName(), {
        detail: confirmation.tender,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #renderConfirmation(confirmation: RetainedTender) {
    return renderTenderConfirmation(confirmation, {
      busy: this.busy,
      held: this.held,
      said: this.unconfirmedSaid,
      ...(this.resends ? { onConfirm: () => this.#retryConfirmation(confirmation) } : {}),
    });
  }

  #button(selector: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(selector);
  }

  #renderPaying() {
    if (this.#cash?.shown)
      return this.#cash.dialog({
        billName: this.store.label || t("floor.unsent_bill_unnumbered"),
        due: this.#due,
        busy: this.busy,
        unavailable: this.payQuiet,
        insets: this.readOrderSheetInsets,
        back: () => this.#cancel(),
        proceed: () => {
          if (!this.#quietTap()) this.#confirm();
        },
      });
    return html`
      <div class="summary" data-zero-due>
        <p class="tender-kind">${t("tender.cash")}</p>
        <div class="row">
          <span class="label">${t(this.#dueLabel)}</span>
          <span class="amount total">${formatMoney(this.#due, currentLocale())}</span>
        </div>
      </div>
      <div class="actions" @keydown=${(event: KeyboardEvent) => this.#onFormKey(event)}>
        <wt-button
          class="confirm"
          variant="primary"
          .unavailable=${this.payQuiet}
          size="lg"
          ?disabled=${this.busy}
          @click=${() => {
            if (!this.#quietTap()) this.#confirm();
          }}
        >
          ${t("action.confirm_payment")}
        </wt-button>
        <wt-button class="cancel" variant="secondary" @click=${() => this.#requestCancel()}>
          ${t("action.cancel")}
        </wt-button>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-tender-pay": TillTenderPay;
  }
}

export function tenderAgreement(event: Event) {
  return event
    .composedPath()
    .find((node): node is TillTenderPay => node instanceof TillTenderPay)
    ?.takeAgreement();
}
