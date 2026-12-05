import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { orderFootStyles, renderOrderFoot } from "./order-foot.js";
import { readerStopControl, readerStopPending, type ReaderStopControl } from "./card-waiting.js";
import {
  outsideCardFields,
  outsideCardValues,
  outsideCardStyles,
  outsideCardSummary,
} from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { EMPTY_MENU_FILTERS, type MenuFilters } from "../menu-filter.js";
import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  FormFeedback,
  submitOnEnter,
  formMessage,
  formMessageStyles,
  baseStyles,
  leaveCoordinatorFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { live } from "lit/directives/live.js";
import {
  addDecimal,
  compareDecimal,
  decimal,
  formatMoney,
  MAX_MONEY_INTEGER_DIGITS,
  PARTY_NAME_MAX,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";
import { typedAmount } from "../state/bill-payment.js";
import {
  amountOf,
  owedFrom,
  readsOwed,
  type Owed,
  type OwedReader,
} from "../state/counter-owed.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { receiptLanguageLabel } from "./receipt-language.js";
import { amountEntry } from "./till-amount-entry.js";
import { padInputFor, pressIfEnabled } from "../state/pad-keys.js";
import "./reader-picker.js";
import "./modifier-picker.js";
import type { ModifierConfirmDetail } from "./modifier-picker.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { StoreChangeController } from "../state/store-controller.js";
import type { OrderFlow } from "../api/orders-api.js";
import type { PayOutcome, Tender } from "../api/payments-api.js";
import type { TillActiveReader } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { PropertyValues } from "lit";
import { lineProductName, productUnit, soldByTheUnit, unitName } from "./product-name.js";
import { refreshProductDeclarations } from "../state/menu-refresh.js";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import { needsModifierPicker } from "../state/order-line.js";
import { trackDialog } from "./track-dialog.js";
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
    } & OutsideCardDetails);

export interface RetainedTender {
  tender: Tender;
  outstanding: string;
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

const KEEP_CARD_REASONS = new Set(["lost_card", "stolen_card", "pickup_card"]);
const CARD_FAILURE_MESSAGES = new Map<string, StringKey>([
  ["insufficient_funds", "card.insufficient_funds"],
  ["expired_card", "card.expired"],
  ["incorrect_pin", "card.wrong_pin"],
  ["invalid_pin", "card.wrong_pin"],
  ["authentication_required", "card.authentication"],
  ["authentication_not_handled", "card.authentication"],
  ["card_velocity_exceeded", "card.limit"],
  ["withdrawal_count_limit_exceeded", "card.limit"],
  ["card_not_supported", "card.unsupported_purchase"],
  ["currency_not_supported", "card.unsupported_currency"],
  ["duplicate_transaction", "card.duplicate"],
  ["incorrect_address", "card.wrong_address"],
  ["incorrect_zip", "card.wrong_address"],
  ["incorrect_cvc", "card.wrong_cvc"],
  ["invalid_cvc", "card.wrong_cvc"],
  ["incorrect_number", "card.wrong_number"],
  ["invalid_number", "card.wrong_number"],
  ["invalid_account", "card.invalid_account"],
  ["new_account_information_available", "card.invalid_account"],
  ["invalid_amount", "card.invalid_amount"],
  ["invalid_expiry_month", "card.wrong_expiry"],
  ["invalid_expiry_year", "card.wrong_expiry"],
  ["issuer_not_available", "card.bank_no_answer"],
  ["offline_pin_required", "card.pin_required"],
  ["online_or_offline_pin_required", "card.pin_required"],
  ["pin_try_exceeded", "card.pin_limit"],
  ["processing_error", "card.processing_error"],
  ["reenter_transaction", "card.processing_error"],
  ["restricted_card", "card.not_permitted"],
  ["not_permitted", "card.not_permitted"],
  ["testmode_decline", "card.test_card"],
  ["mobile_device_authentication_required", "card.mobile_authentication"],
  ["customer_canceled", "card.cancelled"],
]);

type EntryDraft = {
  entry: string;
  label: string;
  ref: string;
  outside: OutsideCardDetails;
  tip: string;
};
type CardDraft = {
  tip: string;
  simulation: "captured" | "declined" | "attempting";
};

type View = "idle" | "paying" | "weighing" | "holding" | "card" | "collecting" | "card_outcome";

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
    orderFootStyles,
    baseStyles,
    outsideCardStyles,
    formMessageStyles,
    helpAnchorStyles,
    css`
      :host {
        display: block;
      }

      .summary {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin-bottom: var(--wt-space-3);
      }

      .tender-kind {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-weight: var(--wt-font-weight-bold);
      }

      .prompt {
        margin: 0 0 var(--wt-space-3);
        font-weight: var(--wt-font-weight-bold);
      }

      .pending-check {
        margin: 0;
        color: var(--wt-color-text-muted);
      }

      .row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--wt-space-3);
      }

      .label {
        color: var(--wt-color-text-muted);
      }

      .amount {
        font-variant-numeric: tabular-nums;
        font-weight: var(--wt-font-weight-bold);
      }

      wt-price-input {
        margin-block-end: var(--wt-space-3);
      }

      .change .amount {
        font-size: var(--wt-font-size-lg);
      }

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .actions:has(+ [data-counter-order-foot]) {
          margin-block-start: 0;
        }
        [data-counter-order-foot] {
          --wt-foot-padding-bottom: var(--wt-space-1);
        }
      }

      .actions:has(+ [data-counter-order-foot]):not(:has(> *)) {
        display: none;
      }

      .actions {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin-top: var(--wt-space-3);
      }

      .idle-actions {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .idle-actions .cash-at-till,
      .idle-actions .tenders,
      .idle-actions .place,
      .idle-actions .receipt-language {
        grid-column: 1 / -1;
      }

      /* Two equal columns, falling to one where the widget is too narrow for both. */
      .tenders {
        display: grid;
        grid-template-columns: repeat(
          auto-fit,
          minmax(min(100%, calc(var(--wt-tap-min) * 3)), 1fr)
        );
        gap: var(--wt-space-2);
      }

      .pay,
      .pay-card,
      .hold,
      .park,
      .confirm,
      .add,
      .cancel,
      .retry,
      .switch-tender,
      .wait,
      .receipt-language {
        width: 100%;
      }

      .label-input,
      .ref-input {
        margin-bottom: var(--wt-space-3);
      }

      .label-input {
        width: var(--wt-form-max-width);
        max-width: 100%;
      }

      .card-extras {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin-bottom: var(--wt-space-3);
      }

      .simulation-options p {
        margin: 0 0 var(--wt-space-2);
      }

      .reader-control {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }

      .reader-name,
      .cash-at-till {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
    `,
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
  @property({ attribute: false }) counterFoot?: {
    amount: string | null;
    sendCount: number | null;
    round?: boolean;
    busy: boolean;
    openMenu?: () => void;
  };
  /** Ignored when {@link mode} is `"prepay"`, which has no separate collect stage. */
  @property() stage: "order" | "collect" = "order";
  @property() cardProvider: CardProvider = "none";
  @property({ type: Boolean }) tipsEnabled = false;
  /** False on a device whose profile does not take cash: no Cash button, and a line saying where to
   * take it. */
  @property({ type: Boolean }) takesCash = true;
  @property({ type: Boolean }) takesManualCard = false;
  @property({ attribute: false }) cardOutcome?: CardOutcome;
  @property({ attribute: false }) readerStop?: ReaderStopControl;
  @property({ attribute: false }) cardRetryDetail?: CollectCardDetail;
  /** Bumped by the app when no card attempt is still running, after any retry and any
   * kitchen-station question an attempt asks, whether or not it produced a {@link cardOutcome}. */
  @property({ attribute: false }) cardAttemptsOver = 0;
  @property({ attribute: false }) activeReaders: TillActiveReader[] = [];
  /** Only NAMES the default on screen — never sent; an unset {@link chosenReaderId} already means
   * "use the device default". */
  @property() defaultReaderId?: string;
  /** The receipt languages staff may choose from; the button shows only when there are several. */
  @property({ attribute: false }) receiptLanguages: string[] = [];
  /** False at a table, whose orders are not parked: no Hold. */
  @property({ type: Boolean }) parks = true;
  /** Cash and Card are drawn quiet but stay enabled; a tap dispatches `pay-quiet-tap` and starts
   * nothing, so the screen can say why. */
  @property({ type: Boolean }) payQuiet = false;
  /** False while the order is paid more than it comes to: its excess is settled first. */
  @property({ type: Boolean }) payOffered = true;
  /** The language this order's receipt prints in. */
  @property() receiptLanguage = "";
  @property({ attribute: false }) confirmation?: RetainedTender;
  /** Read before Cash or a hand-keyed card collects a placed order, which may be part paid. */
  @property({ attribute: false }) readOwed?: OwedReader;
  /** The latest press's read, `owed` unset while unanswered. Each press makes a new object, so an
   * answer finding another one here belongs to an earlier press and is dropped. */
  @state() private owedAsk?: { orderId: string; tender: "cash" | "card"; owed?: Owed };

  @state() private view: View = "idle";
  @state() private entry = "";
  @state() private labelEntry = "";
  readonly #labelFeedback = new FormFeedback(this);
  @state() private refEntry = "";
  @state() private outside: OutsideCardDetails = {};
  /** The dishes offered now: one being weighed shows their allergens and diets. */
  @property({ attribute: false }) products: readonly TillProduct[] = [];

  @state() private selected?: TillProduct;
  @state() private tipEntry = "";
  readonly #tipFeedback = new FormFeedback(this);
  #tipOrderId?: string;
  @property({ type: Boolean }) sumUpConnected = false;

  @state() private simulationOutcome: CardDraft["simulation"] = "captured";
  /** Replayed by `#retryCard`: the idle screen's tip field is gone by the time
   * Retry is tapped. */
  #lastCollectDetail: CollectCardDetail = {};
  #cardOutcomeOrderId?: string;
  /** Stays chosen for later sales on this widget instance, until the operator picks again. */
  @state() private chosenReaderId?: string;
  @state() private pickingReader = false;
  #checkingTender = false;
  readonly #entryOwner = {};
  readonly #extrasOwner = {};
  #entryScope?: DraftScope<EntryDraft>;
  #extrasScope?: DraftScope<CardDraft>;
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
    return { tip: this.tipEntry, simulation: this.simulationOutcome };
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
    const editable = ["paying", "weighing", "holding", "card"].includes(this.view);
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
          equal: (a, b) =>
            (!this.tipsEnabled || this.#sameNumber(a.tip, b.tip)) &&
            (this.cardProvider !== "simulator" ||
              this.chosenReaderId !== undefined ||
              a.simulation === b.simulation),
          restore: (value) => {
            this.tipEntry = value.tip;
            this.simulationOutcome = value.simulation;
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

  #quantityBlocked(): boolean {
    return (this.busy && !this.held) || this.store.sending || this.store.editsLocked;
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
    new StoreChangeController(this, () => this.store);
    new StoreChangeController(
      this,
      () => this.store,
      "product-selected",
      (product) => this.#onProductSelected(product as TillProduct),
    );
  }

  #onProductSelected(product: TillProduct): void {
    const canOpen = () =>
      this.isConnected &&
      this.counterFoot?.openMenu === undefined &&
      !this.#quantityBlocked() &&
      this.view !== "card_outcome" &&
      this.view !== "collecting";
    if (soldByTheUnit(product) || !canOpen()) return;
    const select = () => {
      if (!canOpen()) return;
      this.#finishEntry();
      this.selected = product;
      this.entry = "";
      this.view = "weighing";
      if (!this.weighOnly)
        requestAnimationFrame(() => {
          if (this.isConnected && this.view === "weighing" && this.selected === product)
            this.scrollIntoView({ block: "nearest" });
        });
    };
    if (this.#entryScope && this.#leave)
      void this.#leave.request({
        scopes: [this.#entryOwner],
        reason: "navigation",
        proceed: select,
      });
    else select();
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
    if (this.view === "card_outcome" && this.#cardOutcomeOrderId !== this.store.id)
      this.view = "idle";
    if (changed.has("cardOutcome") && this.cardOutcome !== undefined) {
      this.#cardOutcomeOrderId = this.store.id;
      this.view = "card_outcome";
    }
    if (changed.has("cardAttemptsOver") && this.view === "collecting") {
      this.view = "idle";
    }
    if (this.#tipOrderId !== this.store.id) {
      this.#resetTip();
      this.#tipOrderId = this.store.id;
    }
    if (changed.has("products")) {
      if (this.selected) this.selected = this.#withDeclarationsNow(this.selected);
      if (this.modifierDraft)
        this.modifierDraft = {
          ...this.modifierDraft,
          product: this.#withDeclarationsNow(this.modifierDraft.product),
        };
    }
    this.#syncScopes();
  }

  #withDeclarationsNow(product: TillProduct): TillProduct {
    const { menuItemId } = product;
    return refreshProductDeclarations(
      product,
      this.products.find((offered) => offered.menuItemId === menuItemId),
    );
  }

  #enteredDecimal(): Decimal | null {
    const trimmed = this.entry
      .trim()
      .replace(/^(\d+)[.,]$/, "$1")
      .replace(",", ".");
    if (this.entry === "") return decimal("0");
    if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
    const whole = trimmed.split(".")[0]!;
    if (whole.length > MAX_MONEY_INTEGER_DIGITS) return null;
    return decimal(trimmed.replace(/^0+(?=\d)/, ""));
  }

  #onPadChange(event: Event): void {
    event.stopPropagation();
    const blocked = this.view === "weighing" ? this.#quantityBlocked() : this.busy;
    if (!this.isConnected || !(event.currentTarget as HTMLElement).isConnected || blocked) return;
    const { value } = (event as CustomEvent<{ value: string }>).detail;
    this.entry = this.view === "weighing" && /^\d+,$/.test(value) ? value.replace(",", ".") : value;
    this.#entryScope?.changed();
  }

  #checkBeforeTender(onProceed: () => void): void {
    if (!this.isConnected || this.busy || this.#checkingTender || this.#reading) return;
    this.#checkingTender = true;
    const resolve = (proceed: boolean) => {
      this.#checkingTender = false;
      if (proceed && this.isConnected && !this.busy) onProceed();
    };
    const event = new CustomEvent("check-before-tender", {
      detail: { resolve },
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
        this.entry = "";
        this.view = "paying";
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

  #startHolding(): void {
    if (!this.isConnected || this.#parkDisabled || this.view !== "idle") return;
    this.labelEntry = "";
    this.#labelFeedback.reset();
    this.view = "holding";
    void this.updateComplete.then(async () => {
      const dialog = this.shadowRoot!.querySelector("wt-dialog")!;
      const field =
        this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(".label-input");
      if (!field) return;
      await Promise.all([dialog.updateComplete, field.updateComplete]);
      if (this.isConnected && field.isConnected && !this.busy && this.view === "holding")
        field.focus();
    });
  }

  #startCard(): void {
    this.#readOwedThen("card", () => {
      this.refEntry = "";
      this.outside = {};
      this.view = "card";
    });
  }

  #resetTip(): void {
    this.#extrasScope?.dispose();
    this.#extrasScope = undefined;
    this.#extrasBaseline = undefined;
    this.tipEntry = "";
    this.#tipFeedback.reset();
  }

  #tipInvalid(): boolean {
    return this.tipsEnabled && this.tipEntry.trim() !== "" && typedAmount(this.tipEntry) === null;
  }

  /** Asked again after the check before payment, which can wait while the field stays open. */
  #tipRefused(): boolean {
    this.#tipFeedback.press();
    if (!this.#tipInvalid()) return false;
    this.shadowRoot!.querySelector<HTMLElement>(".tip-input")?.focus();
    return true;
  }

  #onCardTap(): void {
    if (this.#tipRefused()) return;
    this.#checkBeforeTender(() => {
      if (this.#tipRefused()) return;
      if (this.cardProvider === "none") {
        this.#startCard();
        return;
      }
      const tip = typedAmount(this.tipEntry);
      this.#collectCard({
        ...(this.tipsEnabled && tip !== null ? { tip } : {}),
        ...(this.cardProvider === "simulator" && this.chosenReaderId === undefined
          ? { simulationOutcome: this.simulationOutcome }
          : {}),
        ...(this.chosenReaderId === undefined ? {} : { readerId: this.chosenReaderId }),
      });
    });
  }

  #onOtherCardTap(): void {
    if (this.#tipRefused()) return;
    this.#checkBeforeTender(() => {
      if (this.#tipRefused()) return;
      this.#startCard();
    });
  }

  #collectCard(detail: CollectCardDetail): void {
    if (!this.isConnected) return;
    this.#extrasScope?.dispose();
    this.#extrasScope = undefined;
    this.#extrasBaseline = undefined;
    this.#lastCollectDetail = detail;
    this.view = "collecting";
    this.dispatchEvent(
      new CustomEvent<CollectCardDetail>("collect-card", { detail, bubbles: true, composed: true }),
    );
  }

  #retryCard(orderId: string): void {
    if (orderId !== this.store.id) return;
    if (
      this.cardOutcome?.outcome === "declined" &&
      KEEP_CARD_REASONS.has(this.cardOutcome.failureReason ?? "")
    )
      return;
    const retry = () => this.#collectCard(this.cardRetryDetail ?? this.#lastCollectDetail);
    // A timeout is still pending (`BillPaymentResult`, apps/server/src/bill-payment-types.ts), so its
    // retry stays as it was; after any other outcome nothing was charged and a retry is a fresh
    // payment.
    if (this.cardOutcome?.outcome === "timeout") {
      retry();
      return;
    }
    this.#checkBeforeTender(() => {
      if (this.view === "card_outcome" && orderId === this.store.id) retry();
    });
  }

  #onTipChange(event: Event): void {
    event.stopPropagation();
    if (!this.isConnected || !(event.currentTarget as HTMLElement).isConnected || this.busy) return;
    this.tipEntry = (event as CustomEvent<{ value: string }>).detail.value;
    if (this.view === "card") this.#entryScope?.changed();
    this.#extrasScope?.changed();
  }

  /** The manual path has no connected reader to pick. */
  get #readerPickerAvailable(): boolean {
    return this.cardProvider !== "none" && this.#pickableReaders.length > 0;
  }

  get #pickableReaders(): TillActiveReader[] {
    return this.cardProvider === "simulator" ? [] : this.activeReaders;
  }

  get #displayedReader(): TillActiveReader | undefined {
    const id = this.chosenReaderId ?? this.defaultReaderId;
    return id === undefined ? undefined : this.activeReaders.find((reader) => reader.id === id);
  }

  #openReaderPicker(): void {
    this.pickingReader = true;
  }

  #onReaderChosen(event: Event): void {
    this.chosenReaderId = (event as CustomEvent<{ readerId: string }>).detail.readerId;
    this.pickingReader = false;
    this.#extrasScope?.changed();
  }

  #onReaderPickerCancel(): void {
    this.pickingReader = false;
  }

  #place(): void {
    this.dispatchEvent(new CustomEvent("place-order", { bubbles: true, composed: true }));
  }

  #onLabelChange(event: Event): void {
    event.stopPropagation();
    if (!this.isConnected || !(event.currentTarget as HTMLElement).isConnected || this.busy) return;
    this.labelEntry = (event as CustomEvent<{ value: string }>).detail.value;
    this.#entryScope?.changed();
  }

  #onRefChange(event: Event): void {
    event.stopPropagation();
    if (!this.isConnected || !(event.currentTarget as HTMLElement).isConnected || this.busy) return;
    this.refEntry = (event as CustomEvent<{ value: string }>).detail.value;
    this.#entryScope?.changed();
  }

  /** Reset BEFORE the dispatch, so even a synchronous listener that throws leaves the widget
   * idle. */
  #park(): void {
    if (!this.isConnected || this.#parkDisabled || this.view !== "holding") return;
    const label = this.labelEntry.trim();
    this.#labelFeedback.press();
    if (label.length > PARTY_NAME_MAX) return;
    this.#finishEntry();
    this.view = "idle";
    this.labelEntry = "";
    this.dispatchEvent(
      new CustomEvent<ParkOrderDetail>("park-order", {
        detail: { label: label === "" ? undefined : label },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #cancel(): void {
    if (this.view === "card_outcome") {
      this.dispatchEvent(
        new CustomEvent("card-outcome-dismissed", { bubbles: true, composed: true }),
      );
    }
    this.#finishEntry();
    this.selected = undefined;
    this.entry = "";
    this.labelEntry = "";
    this.refEntry = "";
    this.view = "idle";
  }

  /** At the order stage the tender pays an open order; only a placed one is collected. */
  #tenderEventName(): "confirm-payment" | "collect-order" {
    return this.mode !== "prepay" && this.stage === "collect" ? "collect-order" : "confirm-payment";
  }

  /** Guarded so a short tender can never be emitted, even if Confirm is force-clicked past its
   * disabled state. */
  #confirm(): void {
    if (!this.isConnected || this.busy || this.view !== "paying") return;
    const amount = this.#enteredDecimal();
    if (amount === null || compareDecimal(amount, this.#due) < 0) return;
    const owed = amountOf(this.#owed?.owed);
    this.#finishEntry();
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
    this.entry = "";
  }

  restoreManualCard(tender: Extract<Tender, { method: "card" }>): void {
    this.#finishEntry();
    this.#entryView = "card";
    this.#entryBaseline = { entry: "", label: "", ref: "", outside: {}, tip: "" };
    this.tipEntry = tender.addedTip ?? "";
    this.refEntry = tender.externalRef ?? "";
    this.outside = outsideCardValues(tender);
    this.#tipFeedback.reset();
    this.view = "card";
  }

  #confirmCard(): void {
    if (!this.isConnected || this.busy || this.view !== "card" || this.#tipRefused()) return;
    this.#finishEntry();
    const ref = this.refEntry.trim();
    const owed = amountOf(this.#owed?.owed);
    const detail: ConfirmPaymentDetail = {
      method: "card",
      amount: this.#due,
      ...(owed === undefined ? {} : { owed }),
      ...(this.tipsEnabled && typedAmount(this.tipEntry) !== null
        ? { addedTip: typedAmount(this.tipEntry)! }
        : {}),
      ...(ref === "" ? {} : { externalRef: ref }),
      ...outsideCardValues(this.outside, this.sumUpConnected),
    };
    this.#resetTip();
    this.view = "idle";
    this.refEntry = "";
    this.dispatchEvent(
      new CustomEvent<ConfirmPaymentDetail>(this.#tenderEventName(), {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  @state() private modifierDraft?: { product: TillProduct; quantity: string };

  /**
   * Single-flight, so two rapid clicks before Lit re-renders ring the line ONCE: the view is
   * flipped to `"idle"` first, so the second synchronous call sees `view !== "weighing"` and
   * returns.
   */
  #addWeight(product: TillProduct): void {
    if (!this.isConnected || this.#quantityBlocked() || this.view !== "weighing") return;
    const quantity = this.#quantityEntry();
    if (!this.#quantityFitsUnit(product, quantity)) return;
    this.#finishEntry();
    this.selected = undefined;
    this.entry = "";
    this.view = "idle";
    if (needsModifierPicker(product)) {
      this.modifierDraft = { product, quantity };
    } else {
      this.store.addProduct(product, quantity);
    }
  }

  #quantityFitsUnit(product: TillProduct, quantity: string): boolean {
    const { precision } = productUnit(product);
    if (precision === 0 && !/^\d+$/.test(this.entry)) return false;
    try {
      assertQuantityPrecision(quantity, precision, { positive: true });
      return true;
    } catch {
      return false;
    }
  }

  #onAmountKey(event: KeyboardEvent, action: ".add" | ".confirm"): void {
    if (event.defaultPrevented || event.repeat) return;
    if (padInputFor(event, "decimal")?.kind === "escape") {
      event.preventDefault();
      event.stopPropagation();
      pressIfEnabled(this.#button(".cancel"));
    } else {
      submitOnEnter(event, this.#button(action));
    }
  }

  #quantityEntry(): string {
    return this.entry.replace(/^(\d+)\.$/, "$1");
  }

  override render() {
    return html`${this.#renderView()}${this.#renderHolding()}${this.#renderReaderPicker()}${
      this.modifierDraft
        ? html`<till-modifier-picker
            .product=${this.modifierDraft.product}
            .filters=${this.filters}
            .quantity=${this.modifierDraft.quantity}
            .orderSheetInsets=${this.readOrderSheetInsets?.()}
            @wt-modifier-confirm=${(event: CustomEvent<ModifierConfirmDetail>) => {
              event.stopPropagation();
              if (!this.modifierDraft) return;
              const quantity = this.modifierDraft.quantity;
              this.modifierDraft = undefined;
              // The detail IS the selection: it extends `LineSelection`, note included.
              this.store.addProduct(event.detail.product, quantity, event.detail);
            }}
            @wt-modifier-cancel=${(event: Event) => {
              event.stopPropagation();
              this.modifierDraft = undefined;
            }}
          ></till-modifier-picker>`
        : nothing
    }`;
  }

  #renderView() {
    if (this.confirmation !== undefined) return this.#renderConfirmation(this.confirmation);
    if (this.view === "weighing") return this.#renderWeighing();
    if (this.weighOnly) return nothing;
    if (this.view === "paying") return this.#renderPaying();
    if (this.view === "holding") return nothing;
    if (this.view === "card") return this.#renderCard();
    if (this.view === "collecting" || this.readerStop !== undefined)
      return this.#renderCollecting();
    if (this.view === "card_outcome") return this.#renderCardOutcome();
    return this.#renderIdle();
  }

  /** Rendered outside `#renderIdle` so a view switch cannot tear the open dialog down. */
  #renderReaderPicker() {
    if (!this.pickingReader) return nothing;
    return html`<till-reader-picker
      .readers=${this.#pickableReaders}
      .selectedReaderId=${this.chosenReaderId ?? this.defaultReaderId}
      @reader-chosen=${(event: Event) => this.#onReaderChosen(event)}
      @reader-picker-cancel=${() => this.#onReaderPickerCancel()}
    ></till-reader-picker>`;
  }

  #renderIdle() {
    const disabled = this.store.lineCount === 0 || this.busy;
    if (this.mode !== "prepay" && this.stage === "collect")
      return this.#renderIdleCollect(disabled);
    return this.#renderIdlePay(disabled, this.mode !== "prepay");
  }

  #tenderVariant(action: "cash" | "card" | "pay"): "primary" | "secondary" {
    if (this.busy && this.sendingTender !== action) return "secondary";
    return this.payQuiet || this.held || (!this.busy && this.store.lineCount === 0)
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

  #renderCardButton(disabled: boolean) {
    return html`
      <wt-button
        class="pay-card"
        variant=${this.#tenderVariant("card")}
        .loading=${(this.busy && this.sendingTender === "card") || (this.#reading === "card" && this.cardProvider === "none")}
        size="md"
        ?disabled=${disabled || (this.#tipFeedback.attempted && this.#tipInvalid())}
        @click=${() => {
          if (!this.#quietTap()) this.#onCardTap();
        }}
      >
        ${t("tender.card")}
      </wt-button>
      ${
        this.takesManualCard && this.cardProvider !== "none"
          ? html`<wt-button
              class="pay-manual-card"
              variant="secondary"
              size="md"
              .loading=${this.#reading === "card"}
              ?disabled=${disabled || (this.#tipFeedback.attempted && this.#tipInvalid())}
              @click=${() => {
                if (!this.#quietTap()) this.#onOtherCardTap();
              }}
              >${t("bill_pay.method_other_terminal")}</wt-button
            >`
          : nothing
      }
    `;
  }

  #opensPaymentWindow(): boolean {
    if (this.counterFoot) return this.counterFoot.amount !== null;
    return opensCounterPay(this.hasSetMenus, this.paymentWindow, this.store.total);
  }

  #openPaymentWindow(): void {
    this.#checkBeforeTender(() => {
      this.dispatchEvent(
        new CustomEvent("counter-bill-pay", { detail: {}, bubbles: true, composed: true }),
      );
    });
  }

  #renderCounterFoot(extraAction?: TemplateResult | typeof nothing) {
    const foot = this.counterFoot;
    if (foot === undefined) return nothing;
    const empty = this.store.lineCount === 0;
    const pay = this.payOffered ? foot.amount : null;
    if (pay === null && !foot.openMenu && foot.sendCount === null) return nothing;
    return renderOrderFoot({
      counter: true,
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

  #renderTenderButtons(disabled: boolean) {
    if (!this.payOffered || (this.counterFoot && this.store.lineCount === 0)) return nothing;
    if (this.#opensPaymentWindow() && this.counterFoot) return nothing;
    if (this.#opensPaymentWindow())
      return html`<wt-button
        data-counter-pay
        variant=${this.#tenderVariant("pay")}
        .loading=${this.busy && this.sendingTender === "pay"}
        size="md"
        ?disabled=${disabled}
        @click=${() => this.#openPaymentWindow()}
        >${t("action.pay")}</wt-button
      >`;
    if (!this.takesCash)
      return html`
        <p class="cash-at-till">${t("tender.cash_at_till")}</p>
        <div class="tenders">${this.#renderCardButton(disabled)}</div>
      `;
    return html`
      <div class="tenders">
        <wt-button
          class="pay"
          variant=${this.#tenderVariant("cash")}
          .loading=${(this.busy && this.sendingTender === "cash") || this.#reading === "cash"}
          size="md"
          ?disabled=${disabled}
          @click=${() => {
            if (!this.#quietTap()) this.#startPaying();
          }}
        >
          ${t("tender.cash")}
        </wt-button>
        ${this.#renderCardButton(disabled)}
      </div>
    `;
  }

  #renderReceiptLanguageButton(disabled: boolean) {
    if (this.receiptLanguages.length < 2) return nothing;
    return html`<wt-button
      class="receipt-language"
      data-receipt-language
      variant="secondary"
      ?disabled=${disabled}
      @click=${(event: Event) => {
        event.stopPropagation();
        this.dispatchEvent(
          new CustomEvent("choose-receipt-language", { bubbles: true, composed: true }),
        );
      }}
      >${receiptLanguageLabel(this.receiptLanguage)}</wt-button
    >`;
  }

  #renderFormMessage() {
    const fields = new Set<string>();
    if (this.#tipFeedback.attempted && this.#tipInvalid()) fields.add("tip");
    const owed = this.#owed?.owed;
    if (owed !== undefined && "refusal" in owed && fields.size === 0)
      return formMessage(t(owed.refusal));
    return formMessage(this.#tipFeedback.message({}, fields, t("form.fix_fields")));
  }

  /** No Hold: a placed order is not parked again. */
  #renderIdleCollect(disabled: boolean) {
    return html`
      ${this.#opensPaymentWindow() ? nothing : html`${this.#renderCardExtras()}`}
      ${this.#renderFormMessage()}
      <div class="actions">
        ${this.#renderTenderButtons(disabled)} ${this.#renderReceiptLanguageButton(disabled)}
      </div>
      ${this.#renderCounterFoot()}
    `;
  }

  /** `withPlace`: a zone that sends to the kitchen without payment can still send it unpaid. */
  #renderIdlePay(disabled: boolean, withPlace: boolean) {
    if (this.counterFoot && this.store.lineCount === 0) return this.#renderCounterFoot();
    const foot = this.counterFoot;
    const parkInFoot =
      foot !== undefined &&
      ((this.payOffered && foot.amount !== null) ||
        foot.sendCount !== null ||
        foot.openMenu !== undefined);
    return html`
      ${this.#opensPaymentWindow() ? nothing : html`${this.#renderCardExtras()}`}
      ${this.#renderFormMessage()}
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
            @click=${() => this.#startHolding()}
          >
            ${t("action.hold")} </wt-button
          >${helpBadge("help.counter.park", t("action.hold"))}</span
        >`
      : nothing;
  }

  #renderReaderControl() {
    if (!this.#readerPickerAvailable) return nothing;
    const reader = this.#displayedReader;
    return html`
      <div class="reader-control">
        ${
          reader === undefined && this.cardProvider !== "simulator"
            ? nothing
            : html`<p class="reader-name">${reader?.name ?? t("card.instant_simulator")}</p>`
        }
        <wt-button
          class="change-reader"
          variant="secondary"
          size="sm"
          @click=${() => this.#openReaderPicker()}
        >
          ${t("action.use_different_reader")}
        </wt-button>
      </div>
    `;
  }

  #renderCardExtras() {
    if (this.cardProvider === "none") return nothing;
    return html`
      <div class="card-extras">
        ${this.#renderReaderControl()}
        ${
          this.cardProvider === "simulator" && this.chosenReaderId === undefined
            ? html`<div class="simulation-options">
                <p>${t("card.simulation_help")}</p>
                <wt-segmented-control
                  name="simulationOutcome"
                  hide-label
                  equal-width
                  .label=${t("card.simulation_result")}
                  .options=${[
                    { value: "captured", label: t("card.simulation_captured") },
                    { value: "declined", label: t("card.simulation_declined") },
                    { value: "attempting", label: t("card.simulation_attempting") },
                  ]}
                  .value=${this.simulationOutcome}
                  @wt-change=${(event: CustomEvent<{ value: CardDraft["simulation"] }>) => {
                    event.stopPropagation();
                    this.simulationOutcome = event.detail.value;
                    this.#extrasScope?.changed();
                  }}
                ></wt-segmented-control>
              </div>`
            : nothing
        }
        ${this.#renderTip(".pay-card")}
      </div>
    `;
  }

  #renderTip(action: string) {
    return !this.tipsEnabled
      ? nothing
      : html`<wt-input
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(action))}
          name="tip"
          class="tip-input"
          decimal-locale=${currentLocale()}
          .error=${this.#tipFeedback.attempted && this.#tipInvalid() ? t("bill_pay.tip_invalid") : ""}
          .value=${live(this.tipEntry)}
          .label=${t("card.tip")}
          @wt-change=${(event: Event) => this.#onTipChange(event)}
        ></wt-input>`;
  }

  #cardTotal(amount: string, addedTip?: string): Decimal {
    return addDecimal(decimal(amount), decimal(addedTip === undefined ? "0" : addedTip));
  }

  #renderCollecting() {
    return html`
      <div class="summary collecting">
        ${readerStopPending(this.readerStop?.status) ? nothing : html`<p class="prompt">${t("card.collecting")}</p>`}
      </div>
      <div class="actions">
        ${
          this.readerStop !== undefined
            ? readerStopControl(this.readerStop)
            : html`<wt-button
                class="cancel"
                variant="secondary"
                @click=${() => this.#requestCancel()}
              >
                ${t("card.cancel")}
              </wt-button>`
        }
      </div>
    `;
  }

  #renderCardOutcome() {
    const orderId = this.store.id;
    const reason =
      this.cardOutcome?.outcome === "declined" ? this.cardOutcome.failureReason : undefined;
    const keepCard = KEEP_CARD_REASONS.has(reason ?? "");
    const message = this.cardOutcome?.noPaymentTaken
      ? t("bill_pay.no_payment_taken")
      : this.cardOutcome?.outcome === "timeout" ||
          this.cardOutcome?.outcome === "network_unavailable" ||
          reason === "reader_unavailable"
        ? t("card.no_answer")
        : keepCard
          ? t("card.keep_card")
          : t(CARD_FAILURE_MESSAGES.get(reason ?? "") ?? "card.declined");
    return html`
      <div class="summary card-outcome">
        <p class="prompt" role="status">${message}</p>
        ${
          this.cardOutcome?.outcome === "timeout"
            ? html`<p class="pending-check" role="status">${t("card.pending_check")}</p>`
            : nothing
        }
      </div>
      <div class="actions">
        ${
          keepCard
            ? nothing
            : html`<wt-button
                class="retry"
                variant="primary"
                size="lg"
                @click=${() => this.#retryCard(orderId)}
              >
                ${t("card.retry")}
              </wt-button>`
        }
        <wt-button class="switch-tender" variant="secondary" @click=${() => this.#requestCancel()}>
          ${t("card.cancel")}
        </wt-button>
      </div>
    `;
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
    const { tender, outstanding } = confirmation;
    return html`
      <div class="summary">
        ${outsideCardSummary(tender.method === "card" ? tender : {})}
        <p class="tender-kind">${t(tender.method === "cash" ? "tender.cash" : "tender.card")}</p>
        <div class="row">
          <span class="label">${t("label.total")}</span>
          <span class="amount total"
            >${formatMoney(tender.method === "card" ? this.#cardTotal(outstanding, tender.addedTip) : outstanding, currentLocale())}</span
          >
        </div>
        ${
          tender.method === "cash"
            ? html`<div class="row">
                  <span class="label">${t("label.tendered")}</span>
                  <span class="amount tendered"
                    >${formatMoney(tender.amount, currentLocale())}</span
                  >
                </div>
                <div class="row change">
                  <span class="label">${t("label.change")}</span>
                  <span class="amount"
                    >${formatMoney(subtractDecimal(decimal(tender.amount), decimal(outstanding)), currentLocale())}</span
                  >
                </div>`
            : html`<wt-input
                name="externalRef"
                .value=${tender.externalRef ?? ""}
                .label=${t("tender.card_ref")}
                disabled
              ></wt-input>`
        }
      </div>
      ${this.busy ? nothing : html`<p role="status">${t("sale.unconfirmed")}</p>`}
      <div class="actions">
        <wt-button
          class="confirm"
          variant="primary"
          size="lg"
          .loading=${this.busy && !this.held}
          ?disabled=${this.busy}
          @click=${() => this.#retryConfirmation(confirmation)}
          >${t("action.confirm_payment")}</wt-button
        >
      </div>
    `;
  }

  #renderHolding() {
    const invalidName =
      this.#labelFeedback.attempted && this.labelEntry.trim().length > PARTY_NAME_MAX;
    return html`
      <wt-dialog
        ${trackDialog()}
        .open=${this.view === "holding"}
        .heading=${t("action.hold")}
        .dismissible=${!this.busy}
        .beforeClose=${this.#beforeParkClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (this.view === "holding") this.#cancel();
          void this.updateComplete.then(() => {
            if (this.view === "idle") this.shadowRoot!.querySelector<HTMLElement>(".hold")?.focus();
          });
        }}
      >
        ${
          this.view === "holding"
            ? html`
                <wt-input
                  @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(".park"))}
                  name="label"
                  class="label-input"
                  .value=${live(this.labelEntry)}
                  .label=${t("held.label_prompt")}
                  .error=${invalidName ? t("table.name_too_long") : ""}
                  ?disabled=${this.busy}
                  @wt-change=${(event: Event) => this.#onLabelChange(event)}
                ></wt-input>
                ${invalidName ? formMessage(t("form.fix_fields")) : nothing}
                <div slot="footer" class="actions">
                  <wt-button
                    class="park"
                    variant="primary"
                    size="lg"
                    ?disabled=${this.#parkDisabled || invalidName}
                    @click=${() => this.#park()}
                  >
                    ${t("action.hold")}
                  </wt-button>
                  <wt-button
                    class="cancel"
                    variant="secondary"
                    ?disabled=${this.busy}
                    @click=${() => this.#requestCancel()}
                  >
                    ${t("action.cancel")}
                  </wt-button>
                </div>
              `
            : nothing
        }
      </wt-dialog>
    `;
  }

  #renderCard() {
    const tip = this.tipsEnabled ? (typedAmount(this.tipEntry) ?? undefined) : undefined;
    const label =
      tip !== undefined && this.#dueLabel === "bill_pay.outstanding"
        ? "bill_pay.quiet_amount"
        : this.#dueLabel;
    return html`
      <div class="summary">
        <p class="tender-kind">${t("tender.card")}</p>
        <div class="row">
          <span class="label">${t(label)}</span>
          <span class="amount total"
            >${formatMoney(this.#cardTotal(this.#due, tip), currentLocale())}</span
          >
        </div>
      </div>
      ${this.#renderTip(".confirm")}
      <wt-input
        @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(".confirm"))}
        name="externalRef"
        class="ref-input"
        .value=${live(this.refEntry)}
        .label=${t("tender.card_ref")}
        @wt-change=${(event: Event) => this.#onRefChange(event)}
      ></wt-input>
      ${outsideCardFields(
        this.outside,
        (value) => {
          this.outside = value;
          this.#entryScope?.changed();
        },
        this.sumUpConnected,
        this.busy,
      )}
      ${this.#renderFormMessage()}
      <div class="actions">
        <wt-button
          class="confirm"
          variant=${this.payQuiet ? "secondary" : "primary"}
          size="lg"
          ?disabled=${this.busy || (this.#tipFeedback.attempted && this.#tipInvalid())}
          @click=${() => {
            if (!this.#quietTap()) this.#confirmCard();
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

  #button(selector: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(selector);
  }

  #renderPaying() {
    const total = this.#due;
    const entered = this.#enteredDecimal();
    const canConfirm = entered !== null && compareDecimal(entered, total) >= 0 && !this.busy;
    const cash = amountEntry({
      name: "tendered",
      label: t("label.tendered"),
      value: this.entry,
      error: entered === null ? t("bill_pay.tendered_invalid") : "",
      disabled: this.busy,
      change: (event) => this.#onPadChange(event),
      keydown: (event) => this.#onAmountKey(event, ".confirm"),
      enter: () => pressIfEnabled(this.#button(".confirm")),
      escape: () => pressIfEnabled(this.#button(".cancel")),
    });
    return html`
      <div class="summary">
        <p class="tender-kind">${t("tender.cash")}</p>
        <div class="row">
          <span class="label">${t(this.#dueLabel)}</span>
          <span class="amount total">${formatMoney(total, currentLocale())}</span>
        </div>
        ${cash.field}
        ${
          entered === null || compareDecimal(entered, total) < 0
            ? nothing
            : html`
                <div class="row change">
                  <span class="label">${t("label.change")}</span>
                  <span class="amount"
                    >${formatMoney(subtractDecimal(entered, total), currentLocale())}</span
                  >
                </div>
              `
        }
      </div>
      ${cash.pad}
      <div class="actions">
        <wt-button
          class="confirm"
          variant=${this.payQuiet ? "secondary" : "primary"}
          size="lg"
          ?disabled=${!canConfirm}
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

  #renderWeighing() {
    // `view === "weighing"` is only ever entered with a product set (see #onProductSelected).
    const product = this.selected as TillProduct;
    const quantity = this.#quantityEntry();
    const invalid = !this.#quantityFitsUnit(product, quantity);
    const blocked = this.#quantityBlocked();
    const canAdd = !invalid && !blocked;
    const showError = invalid && quantity !== "" && quantity !== "0";
    const weight = amountEntry({
      name: "quantity",
      label: lineProductName(product),
      unit: unitName(product),
      value: this.entry,
      placeholder: " ",
      required: true,
      error: showError ? t("line.quantity_invalid") : "",
      disabled: blocked,
      change: (event) => this.#onPadChange(event),
      keydown: (event) => this.#onAmountKey(event, ".add"),
      enter: () => pressIfEnabled(this.#button(".add")),
      escape: () => pressIfEnabled(this.#button(".cancel")),
    });
    return html`
      ${weight.field} ${weight.pad}
      <div class="actions">
        <wt-button
          class="add"
          variant=${canAdd ? "primary" : "secondary"}
          size="lg"
          ?disabled=${!canAdd}
          @click=${() => this.#addWeight(product)}
        >
          ${t("action.add")}
        </wt-button>
        <wt-button
          class="cancel"
          variant="secondary"
          ?disabled=${this.#cancelBlocked()}
          @click=${() => this.#requestCancel()}
        >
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
