import { receiptStatus, serviceStatus } from "../widgets/service-period.js";
import type { BillDiscountsView } from "../widgets/bill-discount-row.js";
import type { MenuState } from "../api/client.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { billMoneyNoticeStyles, overpaidNotice } from "./bill-money-notice.js";
import { amountToPay, overpaidOf } from "../state/bill-state.js";
import { savedOrderTotal } from "../state/bill-total.js";
import {
  LitElement,
  type TemplateResult,
  type PropertyValues,
  css,
  html,
  nothing,
  unsafeCSS,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, floorChipStyles, menuGrid, menuTileStyles } from "@waitron/ui";
import { currentLocale, overLimitText, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { StoreChangeController } from "../state/store-controller.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import { storedListing } from "../state/adjust-target.js";
import { menuSheetFoot, tableMenuSheet, tableMenuSheetStyles } from "./table-menu-sheet.js";
import {
  type MenuFilters,
  EMPTY_MENU_FILTERS,
  memoVisibleProducts,
  shownMenu,
} from "../menu-filter.js";
import { centsToDecimal, formatMoney, sumDecimals, type BillSetMenuState } from "@waitron/shared";
import {
  NO_ORDERING_COPIES,
  menusWithCopies,
  sentMenuDishes,
  type OrderingCopy,
  type OwnSetMenuOffers,
} from "../state/set-menus.js";
import { lineGross } from "../state/order-line.js";
import { memoNewOrderByProduct, newOrderItems } from "../state/new-order-count.js";
import { draftLinePrice, draftSetMenuUnitPrice } from "../state/draft-layout.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { notCheapestText } from "../widgets/set-menu-presentation.js";
import "../widgets/menu-browser.js";
import { customItemTile, customItemTileStyles } from "../widgets/menu-tiles.js";
import "../widgets/basket.js";
import { OpenDraftRow, draftSlotStyles } from "../widgets/draft-row-open.js";
import "../widgets/last-added.js";
import "../widgets/total.js";
import { opensCounterPay } from "../widgets/tender-pay.js";
import { menuSwitcher } from "../widgets/menu-switcher.js";
import { MenuCover } from "../widgets/menu-cover.js";
import "../widgets/diet-filter.js";
import "../widgets/custom-item-dialog.js";
import type { CustomItemDetail } from "../widgets/custom-item-dialog.js";
import "../widgets/supervisor-override-dialog.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "../widgets/supervisor-override-dialog.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { CustomItemApproval } from "../api/order-types.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { diningControl, diningShown } from "../widgets/dining-choice.js";
import type { TillApi } from "../api/client.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import "./till-counter-floor.js";
import type { CounterWaitingOrder, HeldOrderSummary, OrderFlow } from "../api/orders-api.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { Station } from "../api/kitchen-api.js";
import type { TillActiveReader } from "../api/device-session-api.js";
import type {
  DiningChoice,
  ServiceZoneSummary,
  TillProduct,
  TillZoneMenu,
} from "../api/menu-api.js";
import type { BasketRefusal, OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { draftFamilyHeader, draftSplitArrow, splitDraftLine } from "../widgets/draft-portions.js";
import { heldRefusal } from "../state/held-refusal.js";
import { overLimitError } from "../state/park-invoice-choice.js";
import type { StoredLines } from "../widgets/basket.js";
import type { ReaderStopControl } from "../widgets/card-waiting.js";
import type { CollectCardDetail, CardOutcome, CardProvider } from "../widgets/tender-pay.js";
import { DRAFT_SIDE_BY_SIDE_MIN_WIDTH, orderSheetInsets } from "./table-action-panel-placement.js";

@customElement("till-counter-screen")
export class TillCounterScreen extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    new StoreChangeController(this, () => this.store);
    this.addEventListener("custom-item-open", () => this.#onCustomItemTap());
    new MenuCover(this);
    // On a phone the open menu covers the till's refusal and the Full invoice button it carries.
    new StoreChangeController(
      this,
      () => this.store,
      "refused",
      (payload) => {
        const refusal = payload as BasketRefusal;
        if (
          this.menuOpen &&
          refusal.code === "sale.total_exceeds_simplified_limit" &&
          refusal.customItem !== true &&
          overLimitError(refusal.limit, this.store, this.fullInvoices).fullInvoice === true
        )
          void this.#showMenu(false);
      },
    );
  }

  static override styles = [
    baseStyles,
    floorChipStyles,
    billMoneyNoticeStyles,
    draftSlotStyles,
    tableMenuSheetStyles,
    menuTileStyles,
    customItemTileStyles,
    css`
      :host {
        display: block;
        height: 100%;
      }

      .screen {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
      }

      .body.grid-body {
        display: flex;
        flex-direction: column;
        padding: var(--wt-space-4);
        flex: 1;
        min-height: 0;
      }

      .dining,
      [data-dining-label] {
        margin: var(--wt-space-2);
      }

      .sale-grid {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(calc(7 * var(--wt-tap-min)), 1fr);
        grid-template-rows: minmax(0, 1fr) auto auto;
        column-gap: var(--wt-space-3);
        flex: 1;
        min-height: 0;
      }
      .sale-grid > div {
        min-width: 0;
        min-height: 0;
      }
      .menu-cell {
        grid-column: 1;
        grid-row: 1 / span 3;
        overflow: auto;
        /* Room inside the scrolling box for a help badge hung over its first part's top corner. */
        padding-block-start: calc(var(--wt-help-badge-target) / 2);
      }
      .basket-cell {
        overscroll-behavior: contain;
        background: var(--wt-color-surface);
        border-inline-start: var(--wt-field-line-width) solid var(--wt-color-border);
        grid-column: 2;
        grid-row: 1;
        overflow: auto;
        scroll-padding-block-start: calc(var(--wt-tap-min) + var(--wt-space-3));
      }
      till-basket::part(sent-entry) {
        color: var(--wt-color-text-muted);
      }
      .draft-family-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        width: 100%;
        min-height: var(--wt-tap-min);
        color: var(--wt-color-text-muted);
        background: var(--wt-color-surface);
        border: 0;
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
        padding-inline: var(--wt-space-3);
        font: inherit;
        text-align: start;
      }
      .counter-heading {
        font-size: clamp(var(--wt-font-size-sm), 3.5cqi, var(--wt-font-size-lg));
        white-space: normal;
        overflow-wrap: anywhere;
      }
      .counter-heading p,
      [data-receipt-status] {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
      }
      [data-receipt-status] {
        display: block;
        padding: var(--wt-space-1) var(--wt-space-3);
      }
      .total-cell,
      .payment-cell {
        background: var(--wt-color-surface);
      }
      .total-cell {
        grid-column: 2;
        grid-row: 2;
      }
      .not-cheapest {
        margin: 0;
        padding: 0 var(--wt-space-4) var(--wt-space-3);
        font-family: var(--wt-font-family);
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text-muted);
      }
      .payment-cell {
        container: counter-payment / inline-size;
        grid-column: 2;
        grid-row: 3;
      }
      .pay-rest {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-3);
        font-family: var(--wt-font-family);
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text);
      }
      .pay-rest p {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
      }

      @media (orientation: portrait) {
        .sale-grid {
          grid-template-columns: minmax(0, 47fr) minmax(0, 53fr);
        }
      }

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .body.grid-body {
          padding-block: 0;
        }
        .sale-grid {
          grid-template-columns: minmax(0, 7fr) minmax(0, 6fr);
          column-gap: var(--wt-space-2);
          row-gap: 0;
        }
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        .body.grid-body {
          padding-inline: 0;
        }
        .sale-grid {
          display: flex;
          flex-direction: column;
        }
        .menu-cell {
          overflow: visible;
          padding-block-start: 0;
        }
        .menu-sheet,
        .menu-sheet-scrim {
          position: fixed;
        }
        .menu-sheet::part(body) {
          padding-block-start: calc(var(--wt-help-badge-target) / 2);
        }
        .basket-cell {
          flex: 1;
          border-inline-start: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: TillApi;
  /** Set before the element connects. */
  @property({ attribute: false }) store!: WorkingOrderStore;
  /** The stored order in {@link store}, as the server lists its lines; see the basket's own. */
  @property({ attribute: false }) storedLines: StoredLines | null = null;
  /** Collection withholds the adjustment listing; declaration display still needs these rows. */
  @property({ attribute: false }) nutritionLines: StoredLines | null = null;
  @property({ attribute: false }) stationMoveLines: StoredLines | null = null;
  @property({ attribute: false }) makeAtStations: Station[] = [];
  /** Whether this till may add an item not on the menu here. */
  @property({ type: Boolean }) customItem = false;
  /** Whether the person lacks `order.custom_item`, so a tap asks for the PIN of someone who holds
   * it; every tap asks again. */
  @property({ type: Boolean }) customItemAsks = false;
  /** Set, the PIN dialog is open with these approvers. */
  @state() private customItemApprovers?: StaffMember[];
  @state() private customItemApproverError: ApproverRefusal | null = null;
  /** Each ask, so an answer for one closed since changes nothing. */
  #customItemAsk = 0;
  /** The PIN the open window was approved with: it goes to the store with the line it adds. */
  #customItemPin?: CustomItemApproval["override"];
  /** Set while {@link askCustomItemApproval} waits: a right PIN goes to the store, not a window. */
  #basketAsk?: { prompt: StringKey; answer: (approved: boolean) => void };
  /** The area's takeaway VAT rates, which the custom item window offers on a takeaway order. */
  @property({ attribute: false }) takeawayVatRates: readonly string[] = [];
  @state() private customItemOpen = false;
  @state() private customItemRefusal = "";
  @state() private customItemFullInvoice = false;
  /** A pay, place or hold of {@link store}'s order is out; see the basket's own. */
  @property({ type: Boolean }) orderInFlight = false;
  @property({ attribute: false }) products: TillProduct[] = [];
  @property({ attribute: false }) menus: TillZoneMenu[] = [];
  @property({ attribute: false }) service: MenuState["service"] | null = {
    open: true,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    closedZoneName: null,
    keepOpen: null,
  };
  @property() departmentName = "";
  @property({ attribute: false })
  receiptEquipment?: import("../api/device-session-api.js").RoleEquipment["resolved"];
  @property() zoneName = "";
  /** Owned by the app; a switcher pick bubbles up as `menu-selected` for it to update. */
  @property() selectedMenuId = "";
  @property({ type: Boolean }) menuSelectionRequired = false;
  @property({ attribute: false }) serviceZones: ServiceZoneSummary[] = [];
  @property() selectedServiceZoneId = "";
  @property({ type: Boolean }) counterFloor = false;
  @property({ attribute: false }) incomingTransfers: readonly DepartmentTransfer[] = [];
  @property({ attribute: false }) live?: TillLiveConnection;
  @property({ attribute: false }) refreshFloorOrders?: () => void;
  @state() private floorBasket = false;
  @state() private menuOpen = false;
  @state() private weighing = false;
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
  @property({ attribute: false }) heldOrders: HeldOrderSummary[] = [];
  @property({ attribute: false }) counterWaiting: CounterWaitingOrder[] = [];
  @property({ type: Boolean }) ordersAnswered = false;
  /** The floor, which a held order's Move to table lists. */
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) zones: FloorZone[] = [];
  @property() orderFlow: OrderFlow = "prepay";
  @property() stage: "order" | "collect" = "order";
  /** The stored order's pending discounts, drawn in the basket. */
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;
  @property({ type: Boolean }) paymentWindow = false;
  @property() invoiceLocale = "es-ES";

  @property({ attribute: false }) selectedFilters: MenuFilters = EMPTY_MENU_FILTERS;
  /** A sale or order is being sent: the visible half of the app's guard against a second send. */
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) sendingTender: "cash" | "card" | "pay" | null = null;
  /** Holds payment: a basket line must be resolved first, or the retrieved order has a payment on it. */
  @property({ type: Boolean }) payHeld = false;
  /** Outstanding amount offered through the bill-payment flow. */
  @property() payRest: string | null = null;
  /** The order's bill balance while it may be paid over its total: undefined until it is read,
   * with Pay held back meanwhile. */
  @property({ attribute: false }) overpaidBalance:
    Pick<BillBalance, "overpaid" | "total"> | null | undefined = null;
  @property({ type: Boolean }) overpaidBusy = false;
  /** Keep as tip needs `payment.take` and tips on. */
  @property({ type: Boolean }) keepsTips = false;
  @property() cardProvider: CardProvider = "none";
  /** See the tender card's `takesCash`. */
  @property({ type: Boolean }) takesCash = true;
  @property({ type: Boolean }) takesManualCard = false;
  /** See the waiting list's `canMoveStation`. */
  @property({ type: Boolean }) canMoveStation = false;
  @property({ type: Boolean }) canEditKitchenNote = false;
  @property({ type: Boolean }) tipsEnabled = false;
  @property() cardOutcome?: CardOutcome;
  @property({ attribute: false }) readerStop?: ReaderStopControl;
  @property({ attribute: false }) cardRetryDetail?: CollectCardDetail;
  @property({ attribute: false }) cardAttemptsOver = 0;
  @property({ type: Boolean }) sumUpConnected = false;

  @property({ attribute: false }) activeReaders: TillActiveReader[] = [];
  @property() defaultReaderId?: string;
  @property({ attribute: false }) receiptLanguages: string[] = [];
  @property({ type: Boolean }) fullInvoices = false;
  @property() receiptLanguage = "";
  /** Whether the server still lets {@link store}'s saved order switch its way; ignored while the
   * order is an unsaved draft, and read as `"none"` when not known. */
  @property({ attribute: false }) diningChoice: DiningChoice | null = null;
  @property({ attribute: false }) setMenuBill?: BillSetMenuState;
  @property({ attribute: false }) setMenuCopies: readonly OrderingCopy[] = NO_ORDERING_COPIES;
  @property({ attribute: false }) ownSetMenuOffer?: OwnSetMenuOffers;
  @property({ attribute: false }) setMenuCourses: Readonly<Record<string, string>> = {};
  readonly #browserProducts = memoVisibleProducts();
  readonly #searchProducts = memoVisibleProducts();
  readonly #unfilteredProducts = memoVisibleProducts();
  readonly #unfilteredSearchProducts = memoVisibleProducts();

  readonly #inOrder = memoNewOrderByProduct();
  readonly #openRow = new OpenDraftRow(
    this,
    () => this.stage === "collect" || this.busy || this.orderInFlight,
    () => this.store,
    () => this.renderRoot.querySelector(".basket-cell") ?? this,
  );

  #pickFilters(filters: MenuFilters): void {
    this.selectedFilters = filters;
  }

  #menusOn(): boolean {
    return this.service?.open === true && this.menus.some((menu) => menu.orderable);
  }

  #menu(): TemplateResult | typeof nothing {
    const open = this.service?.open === true;
    const menu = !open
      ? undefined
      : this.menuSelectionRequired
        ? this.menus.find((menu) => menu.id === this.selectedMenuId && menu.orderable)
        : shownMenu(this.menus, this.selectedMenuId);
    const copies =
      this.stage === "order" && this.store.dining === "takeaway" && open
        ? this.setMenuCopies
        : NO_ORDERING_COPIES;
    const hasMenuBox = this.#menusOn();
    if (menu === undefined && copies.length === 0 && !hasMenuBox) return nothing;
    const served = this.products.filter((product) =>
      this.menus.some((each) => each.id === product.menuId && each.orderable),
    );
    return html`<till-menu-browser
      .hasMenuBox=${hasMenuBox}
      .menu=${menu}
      .setMenuBill=${copies.length === 0 ? undefined : this.setMenuBill}
      .setMenuCopies=${copies}
      .ownSetMenuOffer=${this.ownSetMenuOffer}
      .setMenuCourses=${this.setMenuCourses}
      .filters=${this.selectedFilters}
      .products=${this.#browserProducts(this.products, menu?.id ?? "", this.selectedFilters)}
      .unfilteredProducts=${this.#unfilteredProducts(this.products, menu?.id ?? "", EMPTY_MENU_FILTERS)}
      .menus=${this.menus}
      .servedProducts=${this.#searchProducts(served, "", this.selectedFilters)}
      .unfilteredServedProducts=${this.#unfilteredSearchProducts(served, "", EMPTY_MENU_FILTERS)}
      .store=${this.store}
      .locked=${this.stage === "collect"}
      .weighs=${this.#phone.matches && this.stage === "order"}
      .inOrder=${this.#inOrder(this.store.lines)}
      countWords="items"
      .customItem=${this.#takesCustomItems()}
      mergeUnitDishes
      wrap-dish-names
      @weighing-change=${(event: CustomEvent<{ weighing: boolean }>) => {
        this.weighing = event.detail.weighing;
      }}
    >
      ${hasMenuBox ? menuSwitcher(this.menus, menu?.id ?? "", this.service, true) : nothing}
      ${
        menu === undefined
          ? nothing
          : html`<till-diet-filter
              slot="filters"
              .selected=${this.selectedFilters}
              @menu-filters-selected=${(e: CustomEvent<{ filters: MenuFilters }>) => this.#pickFilters(e.detail.filters)}
            ></till-diet-filter>`
      }
    </till-menu-browser>`;
  }

  /** Closed as soon as the line is added, so a second Add in the same moment finds it shut. A
   * refused item cancels the event, which keeps the window and what was typed. */
  #addCustomItem(event: CustomEvent<CustomItemDetail>): void {
    if (!this.customItemOpen) return event.preventDefault();
    const { name, unitPriceGross, takeawayRateBp, makeAt } = event.detail;
    let refusal: BasketRefusal | undefined;
    const stopListening = this.store.on("refused", (payload) => {
      refusal = payload as BasketRefusal;
    });
    const added = this.store.addCustomItem({ name, unitPriceGross, takeawayRateBp }, makeAt);
    stopListening();
    if (added) {
      if (this.#customItemPin !== undefined) this.store.customItemApproval = this.#customItemPin;
      this.#closeCustomItem();
      return;
    }
    event.preventDefault();
    const overLimit =
      refusal?.code === "sale.total_exceeds_simplified_limit"
        ? overLimitError(refusal.limit, this.store, this.fullInvoices)
        : undefined;
    this.customItemFullInvoice = overLimit?.fullInvoice === true;
    this.customItemRefusal =
      overLimit !== undefined
        ? overLimitText(
            overLimit.overLimit,
            overLimit.fullInvoice ? "sale.over_simplified_limit_empty" : undefined,
          )
        : this.store.editsHeld
          ? t(heldRefusal(this.store))
          : this.store.sending
            ? t("custom_item.order_sending")
            : this.store.editsLocked
              ? t("basket.edits_paused")
              : "";
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("counterFloor") || changed.has("selectedServiceZoneId"))
      this.floorBasket = false;
    if (changed.has("counterFloor") || changed.has("selectedServiceZoneId") || changed.has("stage"))
      this.menuOpen = false;
    if (!this.#takesCustomItems()) {
      if (this.customItemOpen) this.#closeCustomItem();
      if (this.customItemApprovers !== undefined) this.#closeCustomItemPin();
    }
  }

  get orderPaneInset(): number {
    return Math.max(0, this.#orderPane()?.getBoundingClientRect().left ?? 0);
  }
  get orderSheetInsets() {
    return orderSheetInsets(this.#orderPane());
  }
  #orderPane(): Element | null {
    return this.clientWidth < DRAFT_SIDE_BY_SIDE_MIN_WIDTH
      ? null
      : this.renderRoot.querySelector(".basket-cell");
  }

  readonly #paneResize = new ResizeObserver(() => {
    this.dispatchEvent(new CustomEvent("order-pane-resized", { bubbles: true, composed: true }));
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.#paneResize.observe(this);
  }

  override disconnectedCallback(): void {
    this.#paneResize.disconnect();
    this.#closeCustomItem();
    this.#closeCustomItemPin();
    super.disconnectedCallback();
  }

  #closeCustomItem(): void {
    this.customItemOpen = false;
    this.customItemRefusal = "";
    this.customItemFullInvoice = false;
    this.#customItemPin = undefined;
  }

  #onCustomItemTap(): void {
    if (this.customItemAsks) void this.#askCustomItemPin();
    else this.customItemOpen = true;
  }

  /** Asks for the PIN of someone who holds `order.custom_item` for the basket's unsaved custom
   * lines; true once a right PIN is the store's approval. Closed or cancelled, false. */
  askCustomItemApproval(prompt: StringKey): Promise<boolean> {
    this.#closeCustomItemPin();
    return new Promise((answer) => {
      this.#basketAsk = { prompt, answer };
      void this.#askCustomItemPin();
    });
  }

  async #askCustomItemPin(): Promise<void> {
    const ask = ++this.#customItemAsk;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const approvers = await this.api.listApprovers("order.custom_item", { signal: limit.signal });
      if (ask !== this.#customItemAsk) return;
      if (!this.#takesCustomItems()) return this.#closeCustomItemPin();
      this.customItemApproverError = null;
      this.customItemApprovers = approvers;
    } catch {
      if (ask !== this.#customItemAsk) return;
      this.#closeCustomItemPin();
      this.dispatchEvent(
        new CustomEvent("custom-item-error", {
          detail: "custom_item.approvers_failed",
          bubbles: true,
          composed: true,
        }),
      );
    } finally {
      limit.done();
    }
  }

  async #onCustomItemPin(event: CustomEvent<OverrideConfirmDetail>): Promise<void> {
    event.stopPropagation();
    const ask = this.#customItemAsk;
    const { personId, pin } = event.detail;
    this.customItemApproverError = null;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      await this.api.approveCustomItem(personId, pin, { signal: limit.signal });
      if (ask !== this.#customItemAsk) return;
      const basketAsk = this.#basketAsk;
      this.#basketAsk = undefined;
      this.#closeCustomItemPin();
      if (basketAsk === undefined) {
        this.#customItemPin = { personId, pin };
        this.customItemOpen = true;
        return;
      }
      this.store.customItemApproval = { personId, pin };
      basketAsk.answer(this.store.customItemApproval !== undefined);
    } catch (error) {
      if (ask === this.#customItemAsk)
        this.customItemApproverError = approverRefusal(error, personId);
    } finally {
      limit.done();
    }
  }

  #closeCustomItemPin(): void {
    this.#basketAsk?.answer(false);
    this.#basketAsk = undefined;
    this.#customItemAsk++;
    this.customItemApprovers = undefined;
    this.customItemApproverError = null;
  }

  #customItemPinDialog(): TemplateResult | typeof nothing {
    if (this.customItemApprovers === undefined) return nothing;
    return html`<till-supervisor-override-dialog
      .authorizers=${this.customItemApprovers}
      .error=${this.customItemApproverError}
      .sheet=${{
        heading: t("override.title"),
        prompt: t(this.#basketAsk?.prompt ?? "custom_item.approval_prompt"),
      }}
      @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) =>
        void this.#onCustomItemPin(event)}
      @override-cancel=${(event: Event) => {
        event.stopPropagation();
        this.#closeCustomItemPin();
      }}
    ></till-supervisor-override-dialog>`;
  }

  #diningShown() {
    return diningShown(
      this.store.dining,
      this.store.persisted ? (this.diningChoice ?? "none") : null,
      this.store.diningStart,
    );
  }

  #takesCustomItems(): boolean {
    return this.customItem && this.stage === "order";
  }

  #customItemWindow(): TemplateResult | typeof nothing {
    if (!this.customItemOpen) return nothing;
    // The order's own way decides, never its department's: a saved bill keeps its way.
    return html`<till-custom-item-dialog
      .takeaway=${this.store.dining === "takeaway"}
      .stations=${this.makeAtStations.filter((station) => station.active)}
      .rates=${this.takeawayVatRates}
      .refusal=${this.customItemRefusal}
      .fullInvoice=${this.customItemFullInvoice}
      .eatHereSwitch=${this.#diningShown()?.switchable === true}
      @custom-item-add=${(event: CustomEvent<CustomItemDetail>) => this.#addCustomItem(event)}
      @custom-item-edit=${() => {
        this.customItemRefusal = "";
        this.customItemFullInvoice = false;
      }}
      @custom-item-cancel=${() => this.#closeCustomItem()}
      @choose-invoice=${() => this.#closeCustomItem()}
    ></till-custom-item-dialog>`;
  }

  #setMenuPrices() {
    const bill = this.setMenuBill;
    const lines = this.store.lines;
    const hasSetMenus =
      (bill?.setMenus.length ?? 0) > 0 || lines.some((line) => line.setMenuId !== undefined);
    if (!hasSetMenus) return { hasSetMenus };

    const saved = sentMenuDishes(bill);
    const placedPrice = (line: (typeof lines)[number]) =>
      line.workingOrderLineId === undefined ? undefined : saved.get(line.workingOrderLineId)?.price;
    const ungroupedPrice = (line: (typeof lines)[number]) =>
      line.workingOrderLineId === undefined
        ? draftSetMenuUnitPrice(line.product)
        : line.product.unitPrice;
    const menuPrices = (bill === undefined ? [] : menusWithCopies(bill)).map(({ copy }) =>
      centsToDecimal(copy.priceCents),
    );
    const linePrices = lines.map((line) => {
      if (line.setMenuId === undefined) return lineGross(line);
      const unitPrice = placedPrice(line) ?? ungroupedPrice(line);
      return lineGross({ ...line, product: { ...line.product, unitPrice } });
    });
    return {
      hasSetMenus,
      placedPrice,
      ungroupedPrice,
      total: savedOrderTotal(
        sumDecimals([...menuPrices, ...linePrices]),
        this.store.boxTotal,
        this.store,
      ),
    };
  }

  #emit(name: string, detail: object): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  #takeRest(outstanding: string): TemplateResult {
    return html`<section class="pay-rest" data-counter-bill-payments>
      <p>
        ${t("table.bill_to_pay").replace("{amount}", () => formatMoney(amountToPay(outstanding), currentLocale()))}
      </p>
    </section>`;
  }

  async #showMenu(open: boolean): Promise<void> {
    this.menuOpen = open;
    await this.updateComplete;
    if (open) this.renderRoot.querySelector<HTMLElement>("[data-menu-sheet]")?.focus();
    else
      this.renderRoot
        .querySelector("till-tender-pay")
        ?.shadowRoot?.querySelector<HTMLElement>('[data-foot="menu"]')
        ?.focus();
  }

  #lastAdded() {
    return this.store.lastAdded === undefined
      ? nothing
      : html`<till-last-added
          .store=${this.store}
          .disabled=${this.busy || this.orderInFlight}
          .readOnly=${this.stage === "collect"}
          @open-line-details=${(event: CustomEvent<{ line: import("../state/working-order.js").OrderLine }>) => this.shadowRoot!.querySelector("till-basket")?.openLineDetails(event.detail.line)}
        ></till-last-added>`;
  }

  #portionControls(line: OrderLine, index: number, sentIds: ReadonlySet<string>) {
    if (
      this.stage === "collect" ||
      line.custom !== undefined ||
      line.setMenuId !== undefined ||
      (line.workingOrderLineId !== undefined && sentIds.has(line.workingOrderLineId))
    )
      return nothing;
    const store = this.store;
    const generation = store.loadGeneration;
    const current = () =>
      this.isConnected &&
      this.store === store &&
      store.loadGeneration === generation &&
      this.stage === "order" &&
      !this.busy &&
      !this.orderInFlight &&
      !store.sending &&
      !store.editsLocked &&
      store.lines.includes(line);
    const canSplit =
      line.workingOrderLineId === undefined ||
      line.portionLineIds?.length === Number(line.quantity);
    return html`${draftFamilyHeader(store, line, index, current, () => store.foldSplitFamily(line))}
    ${canSplit ? draftSplitArrow(line, index, current, () => splitDraftLine(store, line)) : nothing}`;
  }

  #gridBody(): TemplateResult {
    const { hasSetMenus, placedPrice, ungroupedPrice, total } = this.#setMenuPrices();
    const notCheapest =
      this.setMenuBill === undefined ? undefined : notCheapestText(this.setMenuBill);
    const balance = this.overpaidBalance;
    const overpaid = balance != null && overpaidOf(balance) !== null ? balance : null;
    const payOffered = overpaid === null && balance !== undefined;
    const paymentWindow = this.stage === "order" || this.paymentWindow;
    const paymentTotal = total ?? this.store.total;
    const payAmount = this.payRest === null ? paymentTotal : amountToPay(this.payRest);
    const hasPayWindow = opensCounterPay(hasSetMenus, paymentWindow, paymentTotal);
    const listing = storedListing(this.store, this.nutritionLines ?? this.storedLines);
    const sentIds = new Set(
      listing?.lines
        .filter((line) => line.sentAt !== null || line.firedAt !== null)
        .map((line) => line.id),
    );
    const draftLines = this.store.lines.filter(
      (line) => line.workingOrderLineId === undefined || !sentIds.has(line.workingOrderLineId),
    );
    const draftItems = newOrderItems(draftLines);
    const sendCount =
      this.stage === "order" && this.orderFlow === "ticket_then_pay" ? draftItems : null;
    const narrow = this.#phone.matches;
    const menuUp = narrow && this.menuOpen && this.stage === "order";
    const menuAmount =
      menuUp && draftItems > 0
        ? formatMoney(
            draftLines.length === this.store.lines.length
              ? paymentTotal
              : sumDecimals(draftLines.map((line) => draftLinePrice(line, placedPrice))),
            currentLocale(),
          )
        : null;
    const showTotal = this.store.lineCount !== 0 && !(payOffered && hasPayWindow);
    const menusOn = this.#menusOn();
    const lastOrdersEnded = this.service?.open === true && !menusOn;
    return html`<div class="body grid-body">
      <div class="sale-grid">
        <div class="menu-cell" data-menu-scroll>
          ${tableMenuSheet({
            wide: !narrow,
            hidden: narrow && !menuUp,
            embedded: false,
            header: nothing,
            body: html`${this.service === null || menusOn ? nothing : menuSwitcher(this.menus, "", this.service, false)}
            ${
              lastOrdersEnded
                ? html`<p role="status" data-last-orders-ended>${t("menu.last_orders_ended")}</p>
                    ${this.service?.zoneOpen && this.#takesCustomItems() ? menuGrid(customItemTile(this)) : nothing}`
                : nothing
            }
            ${this.#menu()}`,
            footer: narrow
              ? html`${this.#lastAdded()}
                ${menuSheetFoot(draftItems, menuAmount, () => void this.#showMenu(false))}`
              : nothing,
            footerHidden: this.weighing,
          })}
        </div>
        <div class="basket-cell" ?inert=${menuUp}>
          <till-basket
            stacked
            counterTicket
            .counterBack=${this.counterFloor ? this.#backToCounter : undefined}
            .store=${this.store}
            .readOrderSheetInsets=${() => this.orderSheetInsets}
            .placedPrice=${placedPrice}
            .ungroupedSetMenuPrice=${ungroupedPrice}
            .lineDetails=${true}
            .compactRows=${this.stage === "order"}
            .openedLine=${this.#openRow.line(this.store)}
            .revealAdded=${true}
            .allowPickRemoval=${true}
            .draftParent=${this}
            .readOnly=${this.stage === "collect"}
            .storedLines=${this.storedLines}
            .nutritionLines=${this.nutritionLines}
            .stationMoveLines=${this.stationMoveLines}
            .makeAtStations=${this.makeAtStations}
            .orderInFlight=${this.orderInFlight}
            .discounts=${this.discounts}
          >
            <div slot="counter-title" class="counter-heading">
              ${t("tab.counter")}${this.zoneName === "" ? nothing : html` · <span data-service-zone>${this.zoneName}</span>`}
              ${serviceStatus(this.service, this.departmentName, this.zoneName)}
            </div>
            <div slot="counter-status">
              ${this.service === null ? nothing : receiptStatus(this.receiptEquipment)}
              ${diningControl(
                this.#diningShown(),
                this,
                this.stage === "collect" || this.busy || this.orderInFlight,
              )}
            </div>
            ${this.store.lines.map(
              (line, index) =>
                html`${this.#portionControls(line, index, sentIds)}
                ${this.#openRow.controls(this.store, line, index, {
                  allowed: true,
                  binWithoutStepper: true,
                  run: () => this.store.removeLine(this.store.lines.indexOf(line)),
                })}`,
            )}
          </till-basket>
        </div>
        <div class="total-cell" ?hidden=${!showTotal && notCheapest === undefined} ?inert=${menuUp}>
          ${showTotal ? html`<till-total .store=${this.store} .previewTotal=${total}></till-total>` : nothing}
          ${notCheapest === undefined ? nothing : html`<p class="not-cheapest" data-not-cheapest>${notCheapest}</p>`}
        </div>
        <div class="payment-cell" ?inert=${menuUp}>
          ${
            overpaid !== null
              ? overpaidNotice({
                  balance: overpaid,
                  tipsEnabled: this.keepsTips,
                  busy: this.overpaidBusy,
                  onGiveBack: (excess) => this.#emit("counter-give-back", { excess }),
                  onKeepAsTip: (overpaid) => this.#emit("counter-keep-as-tip", { overpaid }),
                })
              : this.payRest === null || balance === undefined
                ? nothing
                : this.#takeRest(this.payRest)
          }<till-tender-pay
            .payOffered=${payOffered}
            .filters=${this.selectedFilters}
            .paymentWindow=${paymentWindow}
            .counterFoot=${{
              amount: hasPayWindow || this.store.lineCount === 0 ? payAmount : null,
              sendCount,
              busy: this.busy || this.orderInFlight,
              openMenu:
                narrow && this.stage === "order" ? () => void this.#showMenu(true) : undefined,
            }}
            .store=${this.store}
            .products=${this.products}
            .hasSetMenus=${hasSetMenus}
            .sendingTender=${this.sendingTender}
            .busy=${this.busy || this.payHeld}
            .held=${this.payHeld && !this.busy}
            .mode=${this.orderFlow}
            .stage=${this.stage}
            .cardProvider=${this.cardProvider}
            .takesCash=${this.takesCash}
            .takesManualCard=${this.takesManualCard}
            .tipsEnabled=${this.tipsEnabled}
            .cardOutcome=${this.cardOutcome}
            .readerStop=${this.readerStop}
            .cardRetryDetail=${this.cardRetryDetail}
            .cardAttemptsOver=${this.cardAttemptsOver}
            .sumUpConnected=${this.sumUpConnected}
            .activeReaders=${this.activeReaders}
            .defaultReaderId=${this.defaultReaderId}
            .receiptLanguages=${this.receiptLanguages}
            .fullInvoices=${this.fullInvoices}
            .billTotal=${paymentTotal}
            .receiptLanguage=${this.receiptLanguage}
          ></till-tender-pay>
        </div>
      </div>
    </div>`;
  }

  readonly #backToCounter = () =>
    this.#emit("new-sale", {
      returnToCounter: () => {
        this.floorBasket = false;
      },
    });

  override render() {
    if (
      this.counterFloor &&
      !this.floorBasket &&
      !this.orderInFlight &&
      this.stage === "order" &&
      !this.store.persisted &&
      this.store.lineCount === 0
    ) {
      return html`<till-counter-floor
        .zoneId=${this.selectedServiceZoneId}
        .live=${this.live}
        .refresh=${this.refreshFloorOrders}
        .parked=${this.heldOrders.filter((order) => order.id !== this.store.id)}
        .tables=${this.tables}
        .zones=${this.zones}
        .waiting=${this.counterWaiting}
        .incomingTransfers=${this.incomingTransfers}
        .ordersAnswered=${this.ordersAnswered}
        .canEditKitchenNote=${this.canEditKitchenNote}
        .canMoveStation=${this.canMoveStation}
        @counter-new-order=${() => {
          this.floorBasket = true;
        }}
      ></till-counter-floor>`;
    }
    return html`<div class="screen">
      ${this.#gridBody()} ${this.#customItemWindow()} ${this.#customItemPinDialog()}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-counter-screen": TillCounterScreen;
  }
}
