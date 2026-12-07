import { orderLabelFor } from "../state/counter-paid-settlement.js";
import { receiptStatus, serviceStatus } from "../widgets/service-period.js";
import type { BillDiscountsView } from "../widgets/bill-discount-row.js";
import type { MenuState } from "../api/client.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { billOrderTotals, draftBillDue, retryBillBalance } from "./bill-money-notice.js";
import { amountToPay, overpaidOf } from "../state/bill-state.js";
import { counterSetMenuPrices } from "./counter-set-menu-prices.js";
import { LitElement, type TemplateResult, type PropertyValues, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { menuGrid } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { StoreChangeController } from "../state/store-controller.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { storedListing } from "../state/adjust-target.js";
import { DraftUndo, undoBar } from "./draft-undo.js";
import { menuSheetFoot, tableMenuSheet } from "./table-menu-sheet.js";
import {
  type MenuFilters,
  EMPTY_MENU_FILTERS,
  memoVisibleProducts,
  shownMenu,
} from "../menu-filter.js";
import {
  compareDecimal,
  decimal,
  formatMoney,
  sumDecimals,
  type BillSetMenuState,
} from "@waitron/shared";
import {
  NO_ORDERING_COPIES,
  type OrderingCopy,
  type OwnSetMenuOffers,
} from "../state/set-menus.js";
import { memoNewOrderByProduct, newOrderItems } from "../state/new-order-count.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { notCheapestText } from "../widgets/set-menu-presentation.js";
import "../widgets/menu-browser.js";
import { customItemTile } from "../widgets/menu-tiles.js";
import "../widgets/basket.js";
import { OpenDraftRow } from "../widgets/draft-row-open.js";
import { counterScreenStyles } from "./till-counter-screen-styles.js";
import { KeyboardBand, lastAddedRow, newRows } from "./order-columns.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import { POS_WIDE } from "../widgets/chooser-styles.js";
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
import { owedReader } from "../state/counter-owed.js";
import { diningControl, diningShown } from "../widgets/dining-choice.js";
import type { TillApi } from "../api/client.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import { counterFloorView } from "./counter-floor-view.js";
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
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import {
  draftFamilyHeader,
  draftSplitArrow,
  portionNeedsOwnRow,
  splitDraftLine,
} from "../widgets/draft-portions.js";
import { heldRefusal } from "../state/held-refusal.js";
import { LastOrdersRead } from "../state/last-orders-read.js";
import { lastOrdersClosed, menusOffered } from "../state/ended-menus.js";
import type { StoredLines } from "../widgets/basket.js";
import type { ReaderStopControl } from "../widgets/card-waiting.js";
import type { CollectCardDetail, CardOutcome, CardProvider } from "../widgets/tender-pay.js";
import { orderSheetInsets, placeOrderPanels } from "./table-action-panel-placement.js";

@customElement("till-counter-screen")
export class TillCounterScreen extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    new StoreChangeController(this, () => this.store);
    this.addEventListener("custom-item-open", () => this.#onCustomItemTap());
    new MenuCover(this);
    this.#band = new KeyboardBand(this, () => this.store, {
      grid: ".sale-grid",
      menu: ".menu-cell",
      pane: ".basket-cell",
      foot: ".payment-cell",
      // The head is the ticket's bar and the total. The bar sticks inside the pane, where the row
      // is placed a space above the pane's foot, so that space is taken from the rows' room too.
      head: {
        fixed: (grid) => {
          const bar = grid.querySelector("till-basket")?.shadowRoot?.querySelector("wt-top-bar");
          const total = grid.querySelector("[data-order-total]");
          if (!bar) return undefined;
          const height = (element: Element | null) => element?.getBoundingClientRect().height ?? 0;
          const space = parseFloat(getComputedStyle(grid).getPropertyValue("--wt-space-2"));
          return height(bar) + space + height(total);
        },
      },
      lastDish: (store) => lastAddedRow(newRows(this.renderRoot, "till-basket"), store),
      coversAbove: true,
    });
  }

  readonly #band: KeyboardBand;

  static override styles = counterScreenStyles;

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
  readonly #readOwed = owedReader({
    getBillBalance: (billId, options) => this.api.getBillBalance(billId, options),
  });
  /** The PIN the open window was approved with: it goes to the store with the line it adds. */
  #customItemPin?: CustomItemApproval["override"];
  /** Set while {@link askCustomItemApproval} waits: a right PIN goes to the store, not a window. */
  #basketAsk?: { prompt: StringKey; answer: (approved: boolean) => void };
  /** The area's takeaway VAT rates, which the custom item window offers on a takeaway order. */
  @property({ attribute: false }) takeawayVatRates: readonly string[] = [];
  @state() private customItemOpen = false;
  @state() private customItemRefusal = "";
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
  @state() private weigher: Element | null = null;
  /** Side by side from the table order's width of screen, so the two switch together. */
  @property({ type: Boolean, reflect: true }) wide = false;
  @property({ attribute: false }) heldOrders: HeldOrderSummary[] = [];
  @property({ attribute: false }) counterWaiting: CounterWaitingOrder[] = [];
  @property({ type: Boolean }) ordersAnswered = false;
  @property({ type: Boolean }) ordersUnreachable = false;
  /** The floor, which a held order's Move to table lists. */
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) zones: FloorZone[] = [];
  @property() orderFlow: OrderFlow = "prepay";
  @property({ type: Boolean }) paidPane = false;
  @property({ attribute: false }) roundNumber?: number;

  get #editsDraft(): boolean {
    return this.stage === "order" || this.roundNumber !== undefined;
  }
  @property() stage: "order" | "collect" = "order";
  /** The stored order's pending discounts, drawn in the basket. */
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;
  @property({ attribute: false }) cancellingLineId?: string;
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
  /** The retrieved order's bill balance, undefined while reading it. */
  @property({ attribute: false }) overpaidBalance: BillBalance | null | undefined = null;
  @property({ type: Boolean }) overpaidBusy = false;
  @property({ attribute: false }) refundOutcome?: string;
  /** Keep as tip needs `payment.take` and tips on. */
  @property({ type: Boolean }) keepsTips = false;
  @property() cardProvider: CardProvider = "none";
  /** See the tender card's `takesCash`. */
  @property({ type: Boolean }) takesCash = true;
  @property({ type: Boolean }) takesManualCard = false;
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
  readonly #lastOrders = new LastOrdersRead(this, () => ({
    api: this.api,
    zoneId: this.selectedServiceZoneId,
    billId: this.store?.id,
    store: this.store,
    closed: lastOrdersClosed(this.service, this.menus),
  }));
  readonly #openRow = new OpenDraftRow(
    this,
    () => !this.#editsDraft || this.busy || this.orderInFlight,
    () => this.store,
    () => this.renderRoot.querySelector(".basket-cell") ?? this,
  );

  #pickFilters(filters: MenuFilters): void {
    this.selectedFilters = filters;
  }

  #menusOn(): boolean {
    return menusOffered(this.service, this.menus);
  }

  #menu(): TemplateResult | typeof nothing {
    const hasMenuBox = this.#menusOn();
    const menu = !hasMenuBox
      ? undefined
      : this.menuSelectionRequired
        ? this.menus.find((menu) => menu.id === this.selectedMenuId && menu.orderable)
        : shownMenu(this.menus, this.selectedMenuId);
    const copies =
      this.stage === "order" && (this.service?.open === true || hasMenuBox)
        ? this.setMenuCopies
        : NO_ORDERING_COPIES;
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
      .locked=${!this.#editsDraft || (this.roundNumber !== undefined && (this.busy || this.orderInFlight || this.store.editsLocked))}
      .weighs=${!this.wide && this.#editsDraft}
      .inOrder=${this.#inOrder(this.store.lines)}
      .lastOrders=${this.#lastOrders.state}
      .readOrderSheetInsets=${this.#readOrderSheetInsets}
      countWords="items"
      .customItem=${this.#takesCustomItems()}
      mergeUnitDishes
      wrap-dish-names
      ?beside-order=${this.wide}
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
    const added = this.store.addCustomItem({ name, unitPriceGross, takeawayRateBp }, makeAt);
    if (added) {
      if (this.#customItemPin !== undefined) this.store.customItemApproval = this.#customItemPin;
      this.#closeCustomItem();
      return;
    }
    event.preventDefault();
    this.customItemRefusal = this.store.editsHeld
      ? t(heldRefusal(this.store))
      : this.store.sending
        ? t("custom_item.order_sending")
        : this.store.editsLocked
          ? t("basket.edits_paused")
          : "";
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("counterFloor") || changed.has("selectedServiceZoneId")) {
      this.floorBasket = false;
      this.#undo.end();
    }
    if (changed.has("counterFloor") || changed.has("selectedServiceZoneId") || changed.has("stage"))
      this.menuOpen = false;
    if (this.#undo.store !== undefined && !this.#undoAllowed()) this.#undo.end();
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
  readonly #readOrderSheetInsets = () => this.orderSheetInsets;
  #placeOrderPanels(): void {
    placeOrderPanels(this.renderRoot, this.#readOrderSheetInsets);
  }

  override updated(): void {
    this.toggleAttribute(
      "data-counter-floor",
      [...this.renderRoot.children].some((node) => node.localName === "till-counter-floor"),
    );
    this.#placeOrderPanels();
    void this.#dropRemovedWeigher();
  }

  async #dropRemovedWeigher(): Promise<void> {
    const weigher = this.weigher;
    if (weigher === null) return;
    await this.renderRoot.querySelector("till-menu-browser")?.updateComplete;
    if (this.weigher === weigher && this.isConnected && !weigher.isConnected) this.weigher = null;
  }

  #orderPane(): Element | null {
    return this.wide ? this.renderRoot.querySelector(".basket-cell") : null;
  }

  readonly #notifyPaneResize = () => {
    if (!this.isConnected) return;
    this.#placeOrderPanels();
    this.renderRoot.querySelector("till-basket")?.placeOrderPanels();
    this.dispatchEvent(new CustomEvent("order-pane-resized", { bubbles: true, composed: true }));
  };

  readonly #paneResize = new ResizeObserver(this.#notifyPaneResize);

  readonly #wideWindow = new MediaQueryController(this, POS_WIDE, (wide) => this.#measure(wide));

  override connectedCallback(): void {
    super.connectedCallback();
    this.#paneResize.observe(this);
    this.#measure(this.#wideWindow.matches);
  }

  #measure(wide: boolean): void {
    if (this.wide === wide) return;
    if (wide && !this.wide) this.menuOpen = false;
    const narrowed = this.wide && !wide;
    this.wide = wide;
    void this.updateComplete.then(this.#notifyPaneResize);
    if (narrowed) void this.#focusShown((this.renderRoot as ShadowRoot).activeElement);
  }

  /** Narrowing shuts the menu away, and with it a control that had focus there; focus then goes to
   * Menu, which opens it again. */
  async #focusShown(focused: Element | null): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector("till-tender-pay")?.updateComplete;
    if (focused !== null && !focused.checkVisibility())
      this.#menuButton()?.focus({ preventScroll: true });
  }

  #menuButton(): HTMLElement | null | undefined {
    return this.renderRoot
      .querySelector("till-tender-pay")
      ?.shadowRoot?.querySelector<HTMLElement>('[data-foot="menu"]');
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
      data-order-panel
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
    return this.customItem && this.#editsDraft;
  }

  #customItemWindow(): TemplateResult | typeof nothing {
    if (!this.customItemOpen) return nothing;
    // The order's own way decides, never its department's: a saved bill keeps its way.
    return html`<till-custom-item-dialog
      data-order-panel
      .takeaway=${this.store.dining === "takeaway"}
      .stations=${this.makeAtStations.filter((station) => station.active)}
      .rates=${this.takeawayVatRates}
      .refusal=${this.customItemRefusal}
      @custom-item-add=${(event: CustomEvent<CustomItemDetail>) => this.#addCustomItem(event)}
      @custom-item-edit=${() => (this.customItemRefusal = "")}
      @custom-item-cancel=${() => this.#closeCustomItem()}
    ></till-custom-item-dialog>`;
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
    else this.#menuButton()?.focus();
  }

  readonly #undo = new DraftUndo(this);
  #undoInMenu = false;

  #undoAllowed(): boolean {
    return (
      this.#undo.store === this.store &&
      (this.wide ? !this.#undoInMenu : this.#undoInMenu === this.menuOpen) &&
      this.#editsDraft &&
      !this.busy &&
      !this.orderInFlight
    );
  }

  async #removeLastAdded(line: OrderLine): Promise<void> {
    this.#undoInMenu = !this.wide;
    this.#undo.remove(this.store, [line]);
    await this.#showMenu(true);
  }

  async #removeFromBasket(line: OrderLine): Promise<void> {
    this.#undoInMenu = false;
    this.#undo.remove(this.store, [line]);
    await this.#focusAfterRemoval();
  }

  async #undoRemoval(): Promise<void> {
    if (!this.#undoAllowed()) return;
    this.#undo.undo();
    if (this.#undoInMenu) await this.#showMenu(true);
    else await this.#focusAfterRemoval();
  }

  async #focusAfterRemoval(): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector("till-basket")?.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("#counter-title")?.focus({ preventScroll: true });
  }

  #lastAdded() {
    return this.store.lastAdded === undefined
      ? nothing
      : html`<till-last-added
          .store=${this.store}
          .disabled=${this.busy || this.orderInFlight}
          .readOnly=${!this.#editsDraft || (this.roundNumber !== undefined && this.store.lastAdded.workingOrderLineId !== undefined)}
          @remove-last-added=${(event: CustomEvent<{ line: OrderLine }>) => void this.#removeLastAdded(event.detail.line)}
          @open-line-details=${(event: CustomEvent<{ line: OrderLine }>) => this.shadowRoot!.querySelector("till-basket")?.openLineDetails(event.detail.line)}
        ></till-last-added>`;
  }

  readonly #foldedPortions = new WeakSet<OrderLine>();

  #portionControls(
    line: OrderLine,
    index: number,
    sentIds: ReadonlySet<string>,
    portions: Map<number, "portion" | "folded">,
    hidden: Set<number>,
  ) {
    if (
      !this.#editsDraft ||
      line.custom !== undefined ||
      line.setMenuId !== undefined ||
      (line.workingOrderLineId !== undefined &&
        (this.roundNumber !== undefined || sentIds.has(line.workingOrderLineId)))
    )
      return nothing;
    const store = this.store;
    const generation = store.loadGeneration;
    const current = () =>
      this.isConnected &&
      this.store === store &&
      store.loadGeneration === generation &&
      this.#editsDraft &&
      !this.busy &&
      !this.orderInFlight &&
      !store.sending &&
      !store.editsLocked &&
      store.lines.includes(line);
    const canSplit =
      line.workingOrderLineId === undefined ||
      line.portionLineIds?.length === Number(line.quantity);
    const controls = canSplit
      ? draftSplitArrow(line, index, current, () => splitDraftLine(store, line))
      : nothing;
    const family = store.portionsOf(line);
    if (family?.[0] !== line || family.some((member) => Number(member.quantity) !== 1))
      return controls;
    const alike = store.splitFamily(line) !== undefined;
    const keepsOpen = family.some(
      (member) => member === this.#openRow.line(store) || portionNeedsOwnRow(member),
    );
    const expanded =
      keepsOpen || alike || family.some((member) => !this.#foldedPortions.has(member));
    const indexes = family.map((member) => store.lines.indexOf(member));
    if (expanded) for (const index of indexes) portions.set(index, "portion");
    else {
      portions.set(index, "folded");
      for (const hiddenIndex of indexes.slice(1)) hidden.add(hiddenIndex);
    }
    return draftFamilyHeader({
      family,
      indexes,
      expanded,
      keepsOpen,
      canToggle: current,
      toggle: () => {
        if (alike) store.foldSplitFamily(line);
        else {
          for (const member of family) {
            if (expanded) this.#foldedPortions.add(member);
            else this.#foldedPortions.delete(member);
          }
          this.requestUpdate();
        }
      },
      plain: true,
    });
  }

  #gridBody(): TemplateResult {
    const { hasSetMenus, placedPrice, ungroupedPrice, total } = counterSetMenuPrices(
      this.setMenuBill,
      this.store,
    );
    const notCheapest =
      this.setMenuBill === undefined ? undefined : notCheapestText(this.setMenuBill);
    const balance = this.overpaidBalance;
    const paymentTotal = total ?? this.store.total;
    const draftTotal = this.store.dirty ? (total ?? this.store.expectedTotal) : undefined;
    const draftDue = draftBillDue(balance, draftTotal);
    const heldOverpaid =
      this.payRest !== null && compareDecimal(decimal(this.payRest), decimal("0")) < 0;
    const payOffered =
      balance == null
        ? !heldOverpaid && (balance === null || this.payRest !== null)
        : draftDue === undefined
          ? overpaidOf(balance) === null
          : compareDecimal(draftDue, decimal("0")) > 0;
    const totals = billOrderTotals({
      balance: balance ?? null,
      draftTotal,
      closeLabel:
        !this.orderInFlight && !this.payHeld && this.stage === "order"
          ? t("bill_refund.counter_order")
          : undefined,
      refundOutcome: this.refundOutcome,
      tipsEnabled: this.keepsTips,
      busy: this.overpaidBusy,
      onGiveBack: (excess) => this.#emit("counter-give-back", { excess }),
      onKeepAsTip: (overpaid, tip) => this.#emit("counter-keep-as-tip", { overpaid, tip }),
    });
    const paymentWindow = this.stage === "order" || this.paymentWindow;
    const offerInvoice =
      this.fullInvoices &&
      (this.stage === "order" || this.orderFlow === "prepay") &&
      this.store.lineCount > 0 &&
      compareDecimal(paymentTotal, decimal("0")) > 0;
    const savedPayAmount = this.payRest === null ? paymentTotal : amountToPay(this.payRest);
    const roundLabel = this.roundNumber === undefined ? undefined : orderLabelFor(this.roundNumber);
    const payAmount =
      draftDue ?? (roundLabel !== undefined && this.store.dirty ? paymentTotal : savedPayAmount);
    const hasPayWindow = opensCounterPay(hasSetMenus, paymentWindow, paymentTotal);
    const listing = storedListing(this.store, this.nutritionLines ?? this.storedLines);
    const sentIds = new Set(
      listing?.lines
        .filter((line) => line.sentAt !== null || line.firedAt !== null)
        .map((line) => line.id),
    );
    const draftLines = this.store.lines.filter(
      (line) =>
        line.workingOrderLineId === undefined ||
        (roundLabel === undefined && !sentIds.has(line.workingOrderLineId)),
    );
    const portions = new Map<number, "portion" | "folded">();
    const hidden = new Set<number>();
    const portionControls = this.store.lines.map((line, index) =>
      this.#portionControls(line, index, sentIds, portions, hidden),
    );
    const draftItems = newOrderItems(draftLines);
    const sentUnread = roundLabel !== undefined && this.store.editsHeldFor === "unread";
    const sendCount =
      this.#editsDraft && this.orderFlow === "ticket_then_pay"
        ? sentUnread
          ? 0
          : draftItems
        : null;
    const narrow = !this.wide;
    const menuUp = narrow && this.menuOpen && this.#editsDraft;
    const menuAmount =
      menuUp && draftItems > 0
        ? formatMoney(
            draftLines.length === this.store.lines.length
              ? paymentTotal
              : sumDecimals(draftLines.map((line) => draftLinePrice(line, placedPrice))),
            currentLocale(),
          )
        : null;
    const showTotal =
      this.store.lineCount !== 0 &&
      (roundLabel !== undefined || (totals === nothing && !(payOffered && hasPayWindow)));
    const menusOn = this.#menusOn();
    const lastOrdersEnded = this.service?.open === true && !menusOn;
    const headScrolls = this.wide && this.#band.headScrolls;
    const totalCell = html`<div
      class="total-cell"
      data-order-total
      ?hidden=${!showTotal && notCheapest === undefined}
      ?inert=${menuUp}
    >
      ${showTotal ? html`<till-total .store=${this.store} .previewTotal=${total} .label=${roundLabel}></till-total>` : nothing}
      ${notCheapest === undefined ? nothing : html`<p class="not-cheapest" data-not-cheapest>${notCheapest}</p>`}
    </div>`;
    const menu = html`<div class="menu-cell" data-menu-scroll>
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
          ? html`${menuUp && this.#undoInMenu ? undoBar(this.#undo, () => void this.#undoRemoval()) : nothing}
            ${this.#lastAdded()}
            ${menuSheetFoot(draftItems, menuAmount, () => void this.#showMenu(false))}`
          : nothing,
        footerHidden: this.weigher !== null,
      })}
    </div>`;
    if (this.paidPane)
      return html`<div class="body grid-body">
        <div class="sale-grid">
          ${menu}
          <div class="basket-cell" data-counter-paid-pane><slot name="counter-paid"></slot></div>
        </div>
      </div>`;
    return html`<div class="body grid-body">
      <div class="sale-grid">
        ${menu}
        <div
          class="basket-cell"
          ?inert=${menuUp}
          ?data-head-scrolls=${headScrolls}
          ?data-counter-round=${roundLabel !== undefined}
        >
          <till-basket
            stacked
            counter-ticket
            .counterBack=${this.counterFloor ? this.#backToCounter : undefined}
            .counterInvoice=${
              offerInvoice
                ? { disabled: this.busy || this.payHeld || this.weigher !== null }
                : undefined
            }
            .store=${this.store}
            .readOrderSheetInsets=${this.#readOrderSheetInsets}
            .placedPrice=${placedPrice}
            .ungroupedSetMenuPrice=${ungroupedPrice}
            .lineDetails=${true}
            .compactRows=${this.#editsDraft}
            .draftPortionRows=${portions}
            .lineIndexes=${hidden.size === 0 ? undefined : this.store.lines.flatMap((_, index) => (hidden.has(index) ? [] : [index]))}
            .openedLine=${this.#openRow.line(this.store)}
            .revealAdded=${true}
            .allowPickRemoval=${true}
            .draftParent=${this}
            .readOnly=${!this.#editsDraft}
            .counterRound=${roundLabel !== undefined}
            .storedLines=${roundLabel === undefined ? this.storedLines : this.nutritionLines}
            .nutritionLines=${this.nutritionLines}
            .stationMoveLines=${this.stationMoveLines}
            .makeAtStations=${this.makeAtStations}
            .orderInFlight=${this.orderInFlight}
            .discounts=${this.discounts}
            .cancellingLineId=${this.cancellingLineId}
            @remove-draft-line=${(event: CustomEvent<{ line: OrderLine }>) => {
              event.preventDefault();
              void this.#removeFromBasket(event.detail.line);
            }}
          >
            <div slot="counter-title" class="counter-heading" id="counter-title" tabindex="-1">
              ${
                roundLabel === undefined
                  ? html`${t("tab.counter")}${this.zoneName === "" ? nothing : html` · <span data-service-zone>${this.zoneName}</span>`}
                    ${serviceStatus(this.service, this.departmentName, this.zoneName)}`
                  : html`<span class="round-title">${roundLabel}</span>
                      <p>
                        ${t("tab.counter")}${this.zoneName === "" ? nothing : html` · <span data-service-zone>${this.zoneName}</span>`}
                      </p>`
              }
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
                html`${portionControls[index]}
                ${this.#openRow.controls(
                  this.store,
                  line,
                  index,
                  {
                    allowed: true,
                    binWithoutStepper: true,
                    run: () => void this.#removeFromBasket(line),
                  },
                  portions.get(index) === "portion",
                )}`,
            )}
          </till-basket>
          ${this.wide || !this.#undoInMenu ? undoBar(this.#undo, () => void this.#undoRemoval()) : nothing}
          ${totals}
          ${
            heldOverpaid && balance === null
              ? retryBillBalance(() => this.#emit("counter-balance-retry", {}))
              : nothing
          }
          ${roundLabel !== undefined || headScrolls ? totalCell : nothing}
        </div>
        ${headScrolls || roundLabel !== undefined ? nothing : totalCell}
        <div class="payment-cell" ?inert=${menuUp}>
          ${
            this.payRest !== null && !heldOverpaid && totals === nothing
              ? this.#takeRest(this.payRest)
              : nothing
          }<till-tender-pay
            .payOffered=${payOffered}
            .filters=${this.selectedFilters}
            .paymentWindow=${paymentWindow}
            .readOwed=${this.#readOwed}
            .readOrderSheetInsets=${this.#readOrderSheetInsets}
            .counterFoot=${{
              amount: hasPayWindow || this.store.lineCount === 0 ? payAmount : null,
              sendCount,
              round: roundLabel !== undefined,
              busy: this.busy || this.orderInFlight,
              openMenu: narrow && this.#editsDraft ? () => void this.#showMenu(true) : undefined,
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
            .receiptLanguage=${this.receiptLanguage}
          ></till-tender-pay>
        </div>
      </div>
    </div>`;
  }

  returnToOverview(): void {
    this.floorBasket = false;
  }

  readonly #backToCounter = () =>
    this.#emit("new-sale", { returnToCounter: () => this.returnToOverview() });

  override render() {
    if (
      !this.paidPane &&
      this.counterFloor &&
      !this.floorBasket &&
      !this.orderInFlight &&
      this.stage === "order" &&
      !this.store.persisted &&
      this.store.lineCount === 0
    ) {
      return counterFloorView(this, () => {
        this.floorBasket = true;
      });
    }
    return html`<div
      class="screen"
      @weighing-change=${(event: CustomEvent<{ weighing: boolean }>) => {
        const sender = event.composedPath()[0] as Element;
        if (event.detail.weighing) this.weigher = sender;
        else if (this.weigher === sender) this.weigher = null;
      }}
    >
      ${this.#gridBody()} ${this.#customItemWindow()} ${this.#customItemPinDialog()}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-counter-screen": TillCounterScreen;
  }
}
