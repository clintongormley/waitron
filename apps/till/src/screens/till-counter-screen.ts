import { OrderTip } from "./till-use-tip.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { orderPreviewStyles } from "../widgets/order-preview.js";
import { counterAddition } from "../state/counter-round.js";
import { leaveCounterBasket, parksOnLeave, showsQueue } from "../till-tab-switch.js";
import { orderRefusals, type RefusalFoot } from "../widgets/refusal-box.js";
import { orderLabelFor } from "../state/counter-paid-settlement.js";
import { heldAsItLeaves, leavingSheet } from "../widgets/leaving-sheet.js";
import type { BillDiscountsView } from "../widgets/bill-discount-row.js";
import type { MenuState, TillApi } from "../api/client.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { billOrderTotals, draftBillDue, retryBillBalance } from "./bill-money-notice.js";
import { amountToPay, overpaidOf } from "../state/bill-state.js";
import type { CounterPaidBill } from "./counter-paid-bill.js";
import { counterSetMenuPrices, menuAmountOf } from "./counter-set-menu-prices.js";
import { LitElement, type TemplateResult, type PropertyValues, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { MediaQueryController, menuGrid } from "@waitron/ui";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { StoreChangeController } from "../state/store-controller.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { savedDishView } from "../widgets/basket-adjustment-actions.js";
import { adjustableListing, storedListing } from "../state/adjust-target.js";
import { DraftUndo, undoBar } from "./draft-undo.js";
import { menuSheetFoot, tableMenuSheet } from "./table-menu-sheet.js";
import { EMPTY_MENU_FILTERS, type MenuFilters } from "../menu-filter.js";
import { compareDecimal, decimal, type BillSetMenuState } from "@waitron/shared";
import {
  NO_ORDERING_COPIES,
  type OrderingCopy,
  type OwnSetMenuOffers,
} from "../state/set-menus.js";
import { newOrderItems } from "../state/new-order-count.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { notCheapestText } from "../widgets/set-menu-presentation.js";
import * as bill from "./counter-bill-actions.js";
import { OrderMenuBrowser } from "../widgets/order-menu-browser.js";
import { customItemTile } from "../widgets/menu-tiles.js";
import "../widgets/basket.js";
import type { StoredLines } from "../widgets/basket.js";
import { DraftDrag } from "./draft-drag.js";
import "../widgets/drag-bin.js";
import { draftGrip, type DraftPortionRow } from "../widgets/draft-row.js";
import { OpenDraftRow } from "../widgets/draft-row-open.js";
import { OrderFootPresses, orderBack, orderColumn } from "./order-column.js";
import { menuReason, menuReasonStyles } from "../widgets/service-period.js";
import { counterScreenStyles } from "./till-counter-screen-styles.js";
import { counterTicketHeadHeight, KeyboardBand, lastAddedRow, newRows } from "./order-columns.js";
import { POS_WIDE } from "../widgets/chooser-styles.js";
import "../widgets/total.js";
import { discountedTotalOut } from "../state/bill-total.js";
import { opensCounterPay, type TillTenderPay } from "../widgets/tender-pay.js";
import { menuSwitcher } from "../widgets/menu-switcher.js";
import { MenuCover } from "../widgets/menu-cover.js";
import "../widgets/custom-item-dialog.js";
import type { CustomItemDetail } from "../widgets/custom-item-dialog.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "../widgets/supervisor-override-dialog.js";
import type { CustomItemApproval } from "../api/order-types.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { DirectCounterBalance } from "../state/counter-owed.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import { CounterPaidOrder } from "./counter-paid-order.js";
import { counterPayRest } from "./counter-pay-rest.js";
import { counterFloorView } from "./counter-floor-view.js";
import { counterLastAddedView } from "./counter-last-added-view.js";
import type { CounterWaitingOrder, HeldOrderSummary, OrderFlow } from "../api/orders-api.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { Station } from "../api/kitchen-api.js";
import type { StaffMember, TillActiveReader } from "../api/device-session-api.js";
import type {
  DiningChoice,
  ServiceZoneSummary,
  TillProduct,
  TillZoneMenu,
} from "../api/menu-api.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import {
  counterPortionIndexes,
  draftFamilyHeader,
  draftSplitArrow,
  portionNeedsOwnRow,
  splitDraftLine,
} from "../widgets/draft-portions.js";
import { editRefusal } from "../state/held-refusal.js";
import { LastOrdersRead } from "../state/last-orders-read.js";
import { lastOrdersClosed, menusOffered } from "../state/ended-menus.js";
import type { ReaderStopControl } from "../widgets/card-waiting.js";
import { orderSheetInsets, placeOrderPanels } from "./table-action-panel-placement.js";

@customElement("till-counter-screen")
export class TillCounterScreen extends LitElement {
  readonly #tip = new OrderTip();
  constructor() {
    super();
    new LocaleChangeController(this);
    new OrderFootPresses(this);
    new StoreChangeController(this, () => this.store);
    this.addEventListener("custom-item-open", () => this.#onCustomItemTap());
    new MenuCover(this);
    this.#refusals = orderRefusals(this);
    this.#band = new KeyboardBand(this, () => this.store, {
      grid: ".sale-grid",
      menu: ".menu-cell",
      pane: ".basket-cell",
      foot: ".payment-cell",
      head: { fixed: counterTicketHeadHeight },
      lastDish: (store) => lastAddedRow(newRows(this.renderRoot, "till-basket"), store),
      coversAbove: true,
    });
  }
  readonly #paidOrder = new CounterPaidOrder(this);
  readonly #band: KeyboardBand;
  readonly #refusals: RefusalFoot;
  static override styles = [counterScreenStyles, menuReasonStyles, orderPreviewStyles];
  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) store!: WorkingOrderStore;
  @property({ attribute: false }) storedLines: StoredLines | null = null;
  /** Collection withholds the adjustment listing; declaration display still needs these rows. */
  @property({ attribute: false }) nutritionLines: StoredLines | null = null;
  @property({ attribute: false }) stationMoveLines: StoredLines | null = null;
  @property({ attribute: false }) makeAtStations: Station[] = [];
  @property({ type: Boolean }) customItem = false;
  /** Each tap requires fresh approval for `order.custom_item`. */
  @property({ type: Boolean }) customItemAsks = false;
  @state() private customItemApprovers?: StaffMember[] | FailedReadView;
  @state() private customItemApproverError: ApproverRefusal | null = null;
  #customItemAsk = 0;
  readonly #direct = new DirectCounterBalance(this);
  #customItemPin?: CustomItemApproval["override"];
  #basketAsk?: { prompt: StringKey; answer: (approved: boolean) => void };
  @property({ attribute: false }) takeawayVatRates: readonly string[] = [];
  @state() private customItemOpen = false;
  @state() private customItemRefusal = "";
  @property({ type: Boolean }) orderInFlight = false;
  @property({ attribute: false }) products: TillProduct[] = [];
  @property({ attribute: false }) continueOrder?: () => void;
  @property({ attribute: false }) menus: TillZoneMenu[] = [];
  @property({ attribute: false }) service: MenuState["service"] | null = {
    open: true,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    closedZoneName: null,
    keepOpen: null,
  };
  @property({ attribute: false }) menuEditor?: import("../widgets/service-period.js").MenuEditor;
  @property() departmentName = "";
  @property() zoneName = "";
  @property() selectedMenuId = "";
  @property({ type: Boolean }) menuSelectionRequired = false;
  @property({ attribute: false }) serviceZones: ServiceZoneSummary[] = [];
  @property() selectedServiceZoneId = "";
  @property({ type: Boolean }) canDefer = false;
  @property({ type: Boolean }) paymentUnconfirmed = false;
  @property({ attribute: false }) sentTransfers?: DepartmentTransfer[];
  @property({ attribute: false }) transferLabel?: string;
  @property({ type: Boolean }) counterFloor = false;
  @property({ attribute: false }) incomingTransfers: readonly DepartmentTransfer[] = [];
  @property({ attribute: false }) live?: TillLiveConnection;
  @property({ attribute: false }) refreshFloorOrders?: () => void;
  @state() private floorBasket = false;
  @state() private menuOpen = false;
  @state() private weigher: Element | null = null;
  @property({ type: Boolean, reflect: true }) wide = false;
  @property({ attribute: false }) heldOrders: HeldOrderSummary[] = [];
  @property({ attribute: false }) counterWaiting: CounterWaitingOrder[] = [];
  @property({ type: Boolean }) ordersUnreachable = false;
  @property({ type: Boolean }) ordersUnread = false;
  @property({ type: Boolean }) ordersReadFailed = false;
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) zones: FloorZone[] = [];
  @property() orderFlow: OrderFlow = "prepay";
  @property({ type: Boolean }) paidPane = false;
  @property({ attribute: false }) paidBill?: CounterPaidBill;
  @property({ attribute: false }) roundNumber?: number;
  @property({ attribute: false }) heldOrderNumber?: number;
  @property({ attribute: false }) heldOrderName?: string | null;

  get #editsDraft(): boolean {
    return this.stage === "order" || this.roundNumber !== undefined;
  }
  @property() stage: "order" | "collect" = "order";
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;
  @property({ attribute: false }) cancellingLineId?: string;
  @property({ type: Boolean }) payOpen = false;
  @property({ type: Boolean }) paymentWindow = false;
  @property() invoiceLocale = "es-ES";
  @property({ attribute: false }) selectedFilters: MenuFilters = EMPTY_MENU_FILTERS;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) placing = false;
  @property({ attribute: false }) sendingTender: "cash" | "card" | "pay" | null = null;
  @property({ type: Boolean }) payHeld = false;
  @property({ attribute: false }) sentBalance?: BillBalance | null;
  /** What a part-paid order owes as listed; undefined while not read since the order changed. */
  @property() payRest: string | null | undefined = null;
  @property({ attribute: false }) paymentHistory?: BillBalance;
  @property({ attribute: false }) overpaidBalance: BillBalance | null | undefined = null;
  @property({ type: Boolean }) overpaidBusy = false;
  @property({ attribute: false }) refundChecks?: import("./bill-money-notice.js").RefundChecks;
  @property({ attribute: false }) refundOutcome?: string;
  @property({ type: Boolean }) keepsTips = false;
  @property() cardProvider: TillTenderPay["cardProvider"] = "none";
  @property({ type: Boolean }) takesCash = true;
  @property({ type: Boolean }) takesManualCard = false;
  @property({ type: Boolean }) canMoveStation = false;
  @property({ type: Boolean }) canEditKitchenNote = false;
  @property({ type: Boolean }) tipsEnabled = false;
  @property({ attribute: false }) directPayment?: TillTenderPay["directPayment"];
  @property() cardOutcome?: TillTenderPay["cardOutcome"];
  @property({ attribute: false }) readerStop?: ReaderStopControl;
  @property({ attribute: false }) cardRetryDetail?: TillTenderPay["cardRetryDetail"];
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
  readonly #menuBrowser = new OrderMenuBrowser();
  readonly #lastOrders = new LastOrdersRead(this, () => ({
    api: this.api,
    zoneId: this.selectedServiceZoneId,
    billId: this.store?.id,
    store: this.store,
    closed: lastOrdersClosed(this.service, this.menus),
  }));
  readonly #drag = new DraftDrag(this, {
    store: () => this.store,
    api: () => this.api,
    scope: () => this.selectedServiceZoneId,
    canDrag: (store) =>
      this.store === store &&
      this.#editsDraft &&
      !this.busy &&
      !this.orderInFlight &&
      !store.sending &&
      !store.editsLocked,
    layout: () => [],
    groups: () => "",
    heldGroup: () => false,
    selected: () => false,
    remove: (_store, lines) => void this.#removeFromBasket(lines),
  });
  readonly #openRow = new OpenDraftRow(
    this,
    () => !this.#editsDraft || this.busy || this.orderInFlight,
    () => this.store,
    () => this.renderRoot.querySelector(".basket-cell") ?? this,
    true,
  );

  #menusOn(): boolean {
    return menusOffered(this.service, this.menus);
  }

  #menu(mergeableIds: ReadonlySet<string>, back?: ReturnType<typeof orderBack>) {
    const hasMenuBox = this.#menusOn();
    const copies =
      this.stage === "order" && (this.service?.open === true || hasMenuBox)
        ? this.setMenuCopies
        : NO_ORDERING_COPIES;
    if (!hasMenuBox && copies.length === 0) return nothing;
    return this.#menuBrowser.render({
      back,
      hasMenuBox,
      menus: this.menus,
      service: this.service,
      selectedMenuId: this.selectedMenuId,
      menuSelectionRequired: this.menuSelectionRequired,
      products: this.products,
      filters: this.selectedFilters,
      selectFilters: (filters) => {
        this.selectedFilters = filters;
      },
      setMenuBill: copies.length === 0 ? undefined : this.setMenuBill,
      setMenuCopies: copies,
      ownSetMenuOffer: this.ownSetMenuOffer,
      setMenuCourses: this.setMenuCourses,
      store: this.store,
      locked:
        !this.#editsDraft ||
        (this.roundNumber !== undefined &&
          (this.busy || this.orderInFlight || this.store.editsLocked)),
      weighMessage: this.#refusals.lines,
      weighs: !this.wide && this.#editsDraft,
      lastOrders: this.#lastOrders.state,
      readOrderSheetInsets: this.#readOrderSheetInsets,
      countWords: "items",
      customItem: this.#takesCustomItems(),
      mergeUnitDishes: true,
      mergeableIds,
      wrapDishNames: true,
    });
  }

  /** Close immediately to prevent a second Add. Cancelling a refused Add preserves the input. */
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
    const { editsHeld, editsLocked, sending } = this.store;
    this.customItemRefusal =
      sending && !editsHeld
        ? t("custom_item.order_sending")
        : editsLocked
          ? t(editRefusal(this.store))
          : "";
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("overpaidBalance") && this.overpaidBalance)
      this.#direct.accept(this.overpaidBalance, false);
    if (changed.has("counterFloor") || changed.has("selectedServiceZoneId")) {
      if (this.#paidOrder.order) this.#paidOrder.back();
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
    const reopen = this.counterFloor && !this.floorBasket && this.store.persisted;
    if (reopen && !this.orderInFlight && parksOnLeave(this)) this.openBasket("basket");
    this.#paidOrder.sync();
    const list = showsQueue(this, this.floorBasket) && !this.#paidOrder.order;
    const live = !this.paidPane && !list;
    const listChanged = list !== this.hasAttribute("data-counter-floor");
    const liveChanged = live !== this.hasAttribute("data-live-ticket");
    if (listChanged) this.toggleAttribute("data-counter-floor", list);
    if (liveChanged) this.toggleAttribute("data-live-ticket", live);
    if (listChanged || liveChanged || changed.has("counterFloor"))
      this.dispatchEvent(new Event("counter-ticket-change", { bubbles: true }));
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
    if (wide && this.menuOpen) void this.#showMenu(false);
    const narrowed = this.wide && !wide;
    this.wide = wide;
    void this.updateComplete.then(this.#notifyPaneResize);
    if (narrowed) void this.#focusShown((this.renderRoot as ShadowRoot).activeElement);
  }

  async #focusShown(focused: Element | null): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector("till-tender-pay")?.updateComplete;
    if (focused !== null && !focused.checkVisibility()) await this.#focusOrderTitle();
  }

  override disconnectedCallback(): void {
    this.#direct.clear();
    this.paidBill?.leave();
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
    } catch (error) {
      if (ask !== this.#customItemAsk) return;
      if (!this.#takesCustomItems()) return this.#closeCustomItemPin();
      this.customItemApprovers = failedTillRead(error, "custom_item.approvers_failed");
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

  #customItemPinDialog() {
    const list = this.customItemApprovers;
    if (list === undefined) return leavingSheet(nothing);
    return leavingSheet(
      html`<till-supervisor-override-dialog
        data-order-panel
        .authorizers=${Array.isArray(list) ? list : []}
        .error=${this.customItemApproverError}
        .sheet=${{
          heading: t("override.title"),
          failure: Array.isArray(list)
            ? undefined
            : { view: list, retry: () => this.#askCustomItemPin() },
          prompt: t(this.#basketAsk?.prompt ?? "custom_item.approval_prompt"),
        }}
        @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) =>
          void this.#onCustomItemPin(event)}
        @override-cancel=${(event: Event) => {
          event.stopPropagation();
          this.#closeCustomItemPin();
        }}
      ></till-supervisor-override-dialog>`,
    );
  }

  #takesCustomItems(): boolean {
    return this.customItem && !this.store.unplaced && this.#editsDraft;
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
  openOrderMenu(): void {
    if (!this.#editsDraft || this.busy || this.orderInFlight || this.wide) return;
    if (!this.menuOpen) this.#refusals.clearForMenu();
    void this.#showMenu(true);
  }

  async #showMenu(open: boolean, restoring = false): Promise<void> {
    if (!restoring && !this.wide && open !== this.menuOpen)
      this.#emit("counter-pane", { pane: open ? "menu" : null });
    this.menuOpen = open;
    await this.updateComplete;
    if (open) this.renderRoot.querySelector<HTMLElement>("[data-menu-sheet]")?.focus();
    else if (!this.wide) await this.#focusOrderTitle();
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

  async #removeFromBasket(lines: readonly OrderLine[]): Promise<void> {
    this.#undoInMenu = false;
    this.#undo.remove(this.store, lines);
    await this.#focusOrderTitle();
  }

  async #undoRemoval(): Promise<void> {
    if (!this.#undoAllowed()) return;
    this.#undo.undo();
    if (this.#undoInMenu) await this.#showMenu(true);
    else await this.#focusOrderTitle();
  }

  async #focusOrderTitle(): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector("till-basket")?.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("#counter-title")?.focus({ preventScroll: true });
  }

  #portionControls(
    line: OrderLine,
    index: number,
    sentIds: ReadonlySet<string>,
    portionKeys: Map<number, string>,
    portions: Map<number, DraftPortionRow>,
    coursePrices: ReturnType<typeof counterSetMenuPrices>["coursePrices"],
  ) {
    if (
      !this.#editsDraft ||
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
    if (controls !== nothing) portions.set(index, "splittable");
    const family = store.splitFamily(line);
    if (family?.[0] !== line) return html`${draftGrip(index)}${controls}`;
    const keepsOpen = family.some(
      (member) => member === this.#openRow.line(store) || portionNeedsOwnRow(member),
    );
    const indexes = family.map((member) => store.lines.indexOf(member));
    for (const memberIndex of indexes) {
      portionKeys.set(memberIndex, String(index));
      portions.set(memberIndex, "portion");
    }
    return html`${draftGrip(index)}${draftFamilyHeader({
      family,
      coursePrices,
      indexes,
      expanded: true,
      keepsOpen,
      canToggle: current,
      toggle: () => store.foldSplitFamily(line),
      plain: true,
    })}`;
  }

  #gridBody(): TemplateResult {
    const { hasSetMenus, placedPrice, coursePrices, ungroupedPrice, total } = counterSetMenuPrices(
      this.setMenuBill,
      this.store,
    );
    const notCheapest =
      this.setMenuBill === undefined ? undefined : notCheapestText(this.setMenuBill);
    const balance = this.#direct.forOrder(hasSetMenus) ?? this.overpaidBalance;
    const paymentTotal = total ?? this.store.total;
    const { dirty, persisted } = this.store;
    const unpriced = discountedTotalOut(this.store, this.discounts?.discounts);
    const draftTotal = unpriced ? null : dirty ? (total ?? this.store.expectedTotal) : undefined;
    const draftDue = draftBillDue(balance, draftTotal);
    const rest = this.payRest && (this.overpaidBalance?.outstanding ?? this.payRest);
    const dueOut = unpriced || rest === undefined || (!!rest && persisted && dirty && !balance);
    const heldOverpaid = !!rest && compareDecimal(decimal(rest), decimal("0")) < 0;
    const over = !(dueOut && dirty) && (balance ? overpaidOf(balance) !== null : heldOverpaid);
    const mayPay =
      draftDue === undefined
        ? !over && (balance !== undefined || rest !== null)
        : compareDecimal(draftDue, decimal("0")) > 0;
    const sent = this.sentBalance;
    const paymentWindow = this.stage === "order" || this.paymentWindow;
    const offerInvoice =
      this.fullInvoices &&
      (this.stage === "order" || this.orderFlow === "prepay") &&
      this.store.lineCount > 0 &&
      compareDecimal(paymentTotal, decimal("0")) > 0;
    const roundLabel = this.roundNumber === undefined ? undefined : orderLabelFor(this.roundNumber);
    const round = roundLabel !== undefined;
    const payAmount = draftDue ?? (dueOut || rest == null ? paymentTotal : amountToPay(rest));
    const due = draftBillDue(sent, draftTotal) ?? draftTotal ?? sent?.outstanding;
    const displayed = sent && !dueOut && due !== undefined ? amountToPay(due) : payAmount;
    const figure = this.store.lineCount && sent !== null && !dueOut ? displayed : null;
    const { title, heading, label, orderLabel } = bill.counterTitles(this, figure);
    const listing = storedListing(this.store, this.nutritionLines ?? this.storedLines);
    const opened = this.#openRow.line(this.store);
    const adjustable = !round
      ? adjustableListing(this.store, this.storedLines, this.orderInFlight)
      : null;
    const saved =
      opened && adjustable
        ? savedDishView(this, opened, adjustable, draftLinePrice(opened, placedPrice))
        : undefined;
    const sentIds = new Set<string>();
    const mergeableIds = new Set<string>();
    for (const line of listing?.lines ?? []) {
      if (line.sentAt !== null || line.firedAt !== null) sentIds.add(line.id);
      else if (!round || line.state === null) mergeableIds.add(line.id);
      else sentIds.add(line.id);
    }
    const draftLines = this.store.lines.filter((line) =>
      round ? counterAddition(line) : !sentIds.has(line.workingOrderLineId ?? ""),
    );
    const portionKeys = new Map<number, string>();
    const portions = new Map<number, DraftPortionRow>();
    const portionControls = this.store.lines.map((line, index) =>
      this.#portionControls(line, index, sentIds, portionKeys, portions, coursePrices),
    );
    const lineIndexes = counterPortionIndexes(this.store.lines, portionKeys);
    const draftItems = newOrderItems(draftLines);
    const sentUnread = round && this.store.editsHeldFor === "unread";
    const closes = this.paidBill?.closes(this, {
      due: dueOut ? null : (draftDue ?? decimal(sent?.outstanding ?? rest ?? paymentTotal)),
      total: paymentTotal,
      unsent: draftItems > 0 || sentUnread,
      known: sent ?? balance,
    });
    const hasPayWindow =
      !closes &&
      ((dueOut && paymentWindow) || opensCounterPay(hasSetMenus, paymentWindow, paymentTotal));
    const canSend = this.#editsDraft && (this.orderFlow !== "prepay" || rest === null);
    const sendCount = canSend ? (sentUnread ? 0 : draftItems) : null;
    const sendsAlone = this.paidBill?.sendsAlone(this, sendCount, displayed);
    const payOffered = mayPay && !sendsAlone;
    const history = !balance && !sent && !closes?.balance ? this.paymentHistory : undefined;
    const totals = billOrderTotals({
      sentBalance: sent,
      balance: balance ?? closes?.balance ?? history ?? (sendsAlone && sent ? sent : null),
      draftTotal: history ? null : draftTotal,
      refundChecks: this.refundChecks,
      refundOutcome: this.refundOutcome,
      takesPayment: this.keepsTips,
      busy: this.overpaidBusy,
      onGiveBack: (excess) => this.#emit("counter-give-back", { excess }),
      useTip: (bill, busy) => this.#tip.render(this, bill, busy),
      onKeepAsTip: (overpaid) => this.#emit("counter-keep-as-tip", { overpaid }),
    });
    const narrow = !this.wide;
    const place =
      this.serviceZones.find((zone) => zone.id === this.selectedServiceZoneId)?.name ?? "";
    const fromMenu = this.menuOpen && this.floorBasket;
    const back = orderBack(place, this.busy || this.orderInFlight, () =>
      this.#emit("order-to-counter", { counter: this, placed: !!place, menu: fromMenu }),
    );
    const menuUp = narrow && this.menuOpen && this.#editsDraft;
    const menuBack = menuUp && !this.store.lineCount ? back : undefined;
    const menuAmount =
      menuUp && draftItems > 0 && !unpriced
        ? menuAmountOf(draftLines, placedPrice, this.store.lines.length, paymentTotal)
        : null;
    const showTotal =
      this.store.lineCount !== 0 &&
      !unpriced &&
      (round ? !sent || totals === nothing : totals === nothing && !(payOffered && hasPayWindow));
    const menusOn = this.#menusOn();
    const proceed =
      this.#editsDraft && this.continueOrder
        ? () => {
            this.continueOrder?.();
            this.openOrderMenu();
          }
        : undefined;
    const reason = menusOn
      ? nothing
      : menuReason(this.service, this.departmentName, this.zoneName, this.menuEditor, proceed);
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
        body: html`${this.service === null || menusOn ? nothing : menuSwitcher(this.menus, "", this.service, false, menuBack)}
        ${reason}
        ${lastOrdersEnded && this.service?.zoneOpen && this.#takesCustomItems() ? menuGrid(customItemTile(this)) : nothing}
        ${this.#menu(mergeableIds, menuBack)}`,
        footer: narrow
          ? html`${menuUp && this.#undoInMenu ? undoBar(this.#undo, () => void this.#undoRemoval()) : nothing}
            ${counterLastAddedView(this, this.#editsDraft, (line) => void this.#removeLastAdded(line))}
            ${menuSheetFoot(draftItems, menuAmount, () => void this.#showMenu(false), undefined, this.weigher ? nothing : this.#refusals.lines)}`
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
      ${orderColumn({
        wide: this.wide,
        menuOpen: menuUp,
        counter: { headScrolls, round },
        label: this.zoneName || nothing,
        top: nothing,
        menu: () => menu,
        rows: html`
          <till-basket
            stacked
            counter-ticket
            @counter-move=${() => bill.moveDisplayed(this)}
            @counter-discard=${() => bill.discardDisplayed(this)}
            .counterClose=${this.stage === "collect" && !sent?.cancelled && !balance?.cancelled && !this.store.dirty && !draftItems && !sentUnread && !this.payHeld && !this.weigher ? label : undefined}
            .counterUnsent=${bill.counterUnsent(this)}
            .counterBack=${back}
            .counterHeading=${heading}
            .paymentUnconfirmed=${this.paymentUnconfirmed}
            .canDefer=${this.canDefer && !this.payHeld && this.weigher === null && this.store.lineCount > 0 && compareDecimal(decimal(payAmount), decimal("0")) > 0}
            .transfer=${this.transferLabel && { source: { tabId: this.store.id, label: orderLabel }, label: this.transferLabel }}
            .counterInvoice=${
              offerInvoice
                ? { disabled: this.busy || this.payHeld || this.weigher !== null }
                : undefined
            }
            .store=${this.store}
            .readOrderSheetInsets=${this.#readOrderSheetInsets}
            .placedPrice=${placedPrice}
            .coursePrices=${coursePrices}
            .ungroupedSetMenuPrice=${ungroupedPrice}
            .zone=${this}
            .lineDetails=${true}
            .compactRows=${this.#editsDraft}
            .draftPortionRows=${portions}
            .lineIndexes=${lineIndexes}
            .gripBoxes=${true}
            .draftDishSheets=${true}
            .draggedLines=${this.#drag.dragging ? this.#drag.press?.chosen : undefined}
            .openedLine=${opened}
            .revealAdded=${true}
            .allowPickRemoval=${true}
            .draftParent=${this}
            .readOnly=${!this.#editsDraft}
            .counterRound=${round}
            .storedLines=${!round ? this.storedLines : this.nutritionLines}
            .nutritionLines=${this.nutritionLines}
            .stationMoveLines=${this.stationMoveLines}
            .makeAtStations=${this.makeAtStations}
            .orderInFlight=${this.orderInFlight}
            .draftRemoval=${{
              allows: () => !this.busy,
              run: (lines: readonly OrderLine[]) => void this.#removeFromBasket(lines),
            }}
            .discounts=${unpriced ? { ...this.discounts!, unpriced } : this.discounts}
            .cancellingLineId=${this.cancellingLineId}
            @remove-draft-line=${(event: CustomEvent<{ line: OrderLine }>) => {
              event.preventDefault();
              void this.#removeFromBasket([event.detail.line]);
            }}
          >
            ${bill.counterTicketTitle(this, title)}
            ${this.store.lines.map(
              (line, index) =>
                html`${portionControls[index]}
                ${heldAsItLeaves(
                  this.#openRow.controls(
                    this.store,
                    line,
                    index,
                    {
                      allowed: true,
                      binWithoutStepper: true,
                      run: () => void this.#removeFromBasket([line]),
                    },
                    portions.get(index) === "portion",
                    undefined,
                    saved,
                    coursePrices,
                  ),
                  true,
                )}`,
            )}
          </till-basket>
          ${narrow && !menuUp && !round && !sent && !this.store.lineCount ? reason : nothing}
          ${totals}
          ${
            (heldOverpaid || (rest === undefined && !sent)) && balance === null
              ? retryBillBalance(() => this.#emit("counter-balance-retry", {}))
              : nothing
          }
          ${round || headScrolls ? totalCell : nothing}
        `,
        foot: html` ${headScrolls || round ? nothing : totalCell}
          ${this.#drag.dragging ? html`<till-drag-bin data-draft-bin></till-drag-bin>` : nothing}
          <div class="payment-cell" ?inert=${menuUp} ?hidden=${this.#drag.dragging}>
            ${this.wide || !this.#undoInMenu ? undoBar(this.#undo, () => void this.#undoRemoval()) : nothing}
            ${rest && !heldOverpaid && !dueOut && totals === nothing ? counterPayRest(rest) : nothing}<till-tender-pay
              .payOffered=${payOffered}
              .filters=${this.selectedFilters}
              .paymentWindow=${paymentWindow}
              .readOwed=${this.#direct.read}
              .directPayment=${this.directPayment}
              .readerApi=${this.api}
              .onBalance=${this.#direct.accept}
              .directBalance=${this.#direct.balance}
              .readOrderSheetInsets=${this.#readOrderSheetInsets}
              .counterFoot=${{
                payOpen: this.payOpen,
                closes,
                amount: closes || hasPayWindow || this.store.lineCount === 0 ? displayed : null,
                payAmountPending: sent === null || dueOut,
                sendCount,
                round,
                busy: this.busy || this.orderInFlight,
                sendLoading: this.placing,
                menuInSheet: narrow && this.#editsDraft,
                message: this.#refusals.lines,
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
          </div>`,
      })}
    </div>`;
  }

  openBasket(view: "basket" | "menu"): void {
    if (!this.store.persisted && view === "basket") this.store.unplaced = false;
    this.floorBasket = true;
    this.#emit("counter-pane", { pane: "basket" });
    if (view === "menu" && !this.wide) void this.#showMenu(true);
  }

  afterMenu: (() => void) | undefined;

  returnToOverview(): void {
    if (this.floorBasket || this.afterMenu) this.#emit("counter-pane", { pane: null });
    this.floorBasket = false;
  }

  restorePane(pane: string | null) {
    if (pane === "basket" && this.menuOpen && this.store.unplaced && !this.store.lineCount)
      return this.returnToOverview();
    const menu = pane === "menu" && !this.wide;
    if (this.menuOpen !== menu) void this.#showMenu(menu, true);
    this.floorBasket = pane === "basket" || menu;
    return this.#paidOrder.restore(pane);
  }

  readonly backToCounter = () => leaveCounterBasket(this);

  override render() {
    if (showsQueue(this, this.floorBasket)) {
      const paid = this.#paidOrder.render(this.#refusals.lines);
      return paid ?? counterFloorView(this, () => this.openBasket("basket"));
    }
    return html`<div
      class="screen"
      @weighing-change=${(event: CustomEvent<{ weighing: boolean }>) => {
        const sender = event.composedPath()[0] as Element;
        if (event.detail.weighing) this.weigher = sender;
        else if (this.weigher === sender) this.weigher = null;
      }}
    >
      ${this.#gridBody()} ${bill.counterMovePicker(this)} ${this.#customItemWindow()}
      ${this.#customItemPinDialog()}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-counter-screen": TillCounterScreen;
  }
}
