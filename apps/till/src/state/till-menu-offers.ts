import { ClosedOrder } from "./closed-order.js";
import type { TillApi } from "../api/client.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type {
  MenuStateAnswer,
  TillProduct,
  TillZoneMenu,
  ZoneDining,
  ZoneOffers,
} from "../api/menu-api.js";
import type { HeldOrder } from "../api/orders-api.js";
import type { ReadOptions } from "../api/till-request.js";
import type { DeviceZoneSelection } from "@waitron/venue-service";
import type { StoredLines } from "../widgets/basket.js";
import { dialogOpenUnder } from "../widgets/track-dialog.js";
import { CounterCopiesRead } from "./counter-copies-read.js";
import { endedChoice, EndedMenuOffers } from "./ended-menus.js";
import type { CounterError } from "./counter-error.js";
import { rebuildReturned } from "./draft-lines.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import type { DraftSync } from "./draft-sync.js";
import { heldRefusal } from "./held-refusal.js";
import { localStorageOrNull } from "./local-storage.js";
import { isStale, refreshBasket, repriceRebuilt, type BasketRefresh } from "./menu-refresh.js";
import { menuServiceChanged } from "./menu-state-poll.js";
import type { MenuStatePolled } from "./last-orders.js";
import {
  NO_ORDERING_COPIES,
  withCopiesRead,
  type OrderingCopy,
  type OwnSetMenuOffers,
  type SetMenuOfferLookup,
} from "./set-menus.js";
import type { OrderLine, WorkingOrderStore } from "./working-order.js";
import { ZoneMenuMemory, type ZoneMenuIdentity } from "./zone-menu-memory.js";
import { defaultZoneMenu, menusMoved, ZoneOfferIndex } from "./zone-offer-index.js";

export type CounterSetMenuBill = Pick<HeldOrder, "id" | "setMenus" | "setMenuCopies">;

export type BasketRefreshDialogState = BasketRefresh & {
  store: WorkingOrderStore;
  lines: readonly OrderLine[];
};

export interface TillMenuOffersHost {
  api(): TillApi;
  operatorSession(): number;
  counterOfferRequest(): number;
  tableOfferRequest(): number;
  heldOpenCheck(): number | undefined;
  counterServiceZoneId(): string;
  stage(): "order" | "collect";
  isConnected(): boolean;
  renderRoot(): Node;
  store(): WorkingOrderStore;
  partylessDraft(): WorkingOrderStore;
  draftSync(): DraftSync | undefined;
  draftReady(): boolean;
  counterLines(): StoredLines | null;
  partyBills(): readonly PartyBill[];
  orderParty(): TableParty | null;
  activeTabId(): string | undefined;
  serverOrigin(): string;
  deviceId(): string | undefined;
  deviceZoneSelection(): DeviceZoneSelection | null;
  activeProfileId(): string;
  tableMenuActive(): boolean;
  tableOpenUnclaimed(): boolean;
  deviceZoneAllows(zoneId: string): boolean;
  heldPlaceEditLocked(): boolean;
  requestsOut(): boolean;
  noteSetupRevision(revision: string | undefined): void;
  refreshTableLines(): Promise<void>;
  requestUpdate(): void;
  menus(): TillZoneMenu[];
  setMenus(value: TillZoneMenu[]): void;
  tableMenus(): TillZoneMenu[];
  setTableMenus(value: TillZoneMenu[]): void;
  counterService(): MenuStateAnswer["service"] | null;
  setCounterDepartmentName(value: string): void;
  setCounterService(value: MenuStateAnswer["service"] | null): void;
  tableService(): MenuStateAnswer["service"] | null;
  setTableService(value: MenuStateAnswer["service"] | null): void;
  selectedMenuId(): string;
  setSelectedMenuId(value: string): void;
  tableSelectedMenuId(): string;
  setTableSelectedMenuId(value: string): void;
  tableZoneId(): string | undefined;
  setTableZoneId(value: string | undefined): void;
  counterSetMenuBill(): CounterSetMenuBill | undefined;
  setCounterSetMenuBill(value: CounterSetMenuBill | undefined): void;
  basketRefresh(): BasketRefreshDialogState | undefined;
  setBasketRefresh(value: BasketRefreshDialogState | undefined): void;
  setProducts(value: TillProduct[]): void;
  setTableProducts(value: TillProduct[]): void;
  setTableDepartmentName(value: string): void;
  setBasketHeld(value: boolean): void;
  setBasketStale(value: boolean): void;
  setErrorKey(value: CounterError | undefined): void;
  setTableDining(value: ZoneDining | null): void;
}

export class TillMenuOffers {
  constructor(private readonly host: TillMenuOffersHost) {
    this.closedCounter = new ClosedOrder(host, false, this.#counterShown, this.counterOffers);
    this.closedTable = new ClosedOrder(host, true, this.#tableShown, this.tableOffers);
  }
  readonly closedTable: ClosedOrder;
  readonly closedCounter: ClosedOrder;
  /** Live offers drive refusal and refresh checks; a boundary's grid waits for an empty order. */
  readonly counterOffers = new ZoneOfferIndex();
  readonly #counterCopiesRead = new CounterCopiesRead();

  get currentCounterSetMenuBill() {
    const bill = this.host.counterSetMenuBill();
    return bill?.id === this.host.store().id ? bill : undefined;
  }

  #counterSetMenuLookup(): SetMenuOfferLookup {
    return this.counterOffers.setMenuLookup(this.currentCounterSetMenuBill);
  }
  readonly ownCounterSetMenuOffer: OwnSetMenuOffers = (line) =>
    this.counterOffers.ownSetMenuLookup(this.currentCounterSetMenuBill)(line);
  readonly #counterGridOffers = new ZoneOfferIndex();
  readonly tableOffers = new ZoneOfferIndex();
  readonly #counterShown = new EndedMenuOffers(
    (menus) => {
      this.host.setMenus(menus);
      this.host.setSelectedMenuId(endedChoice(this.host.selectedMenuId(), menus));
    },
    (products) => this.host.setProducts(products),
  );
  readonly #tableShown = new EndedMenuOffers(
    (menus) => {
      this.host.setTableMenus(menus);
      this.host.setTableSelectedMenuId(endedChoice(this.host.tableSelectedMenuId(), menus));
    },
    (products) => this.host.setTableProducts(products),
  );
  readonly #tableGridOffers = new ZoneOfferIndex();
  /** Each zone's latest offers, numbered when the read was sent. */
  readonly #zoneOffers = new Map<string, { read: number; zoneOffers: ZoneOffers }>();
  #zoneOfferReads = 0;
  /** Moved on by each clear of {@link #zoneOffers}, so a read sent before it keeps nothing. */
  #zoneOffersGeneration = 0;
  /** The refresh flow in flight, which a second trigger joins rather than repeats. */
  #basketRefreshing?: Promise<"adopted" | "confirming" | "failed">;
  #basketRefreshAutomatic = false;
  /** Identify the latest poll-started reload of each zone's offers. Kept apart from the staff
   * actions' counters, so a reload never discards a zone switch's or a table open's answer. */
  #counterRefreshRequest = 0;
  #tableRefreshRequest = 0;
  /** Rounds whose lines carry a mark from a refused send, marked again whenever their table's offers
   * change, so a dish that can be sold again is not left marked. */
  #markedRounds = new Set<WorkingOrderStore>();
  /** The draft may hold lines priced against a menu version that is not the live one, and has not
   * been compared with the live version since (D9). */
  #draftRefreshDue = false;
  #draftRereading = false;
  #zoneMenuMemory?: ZoneMenuMemory;
  #counterDefaultMenuId: string | null = null;
  get counterDefaultMenuId(): string | null {
    return this.#counterDefaultMenuId;
  }
  #tableDefaultMenuId: string | null = null;
  get tableDefaultMenuId(): string | null {
    return this.#tableDefaultMenuId;
  }
  #counterMenuPending = false;
  get counterMenuPending(): boolean {
    return this.#counterMenuPending || this.closedCounter.expired;
  }
  #pendingCounterMenus?: TillZoneMenu[];
  #counterOffersDue = false;
  #tableMenuPending = false;
  get tableMenuPending(): boolean {
    return this.#tableMenuPending;
  }
  #pendingTableMenus?: TillZoneMenu[];
  readonly #polledOccurrences = new Map<string, string | null>();
  readonly #polledDefaults = new Map<string, string | null>();

  onMenuSelected(event: CustomEvent<{ id: string }>): void {
    if (this.host.tableMenuActive()) {
      this.#selectTableMenu(event.detail.id);
      return;
    }
    this.selectMenu(event.detail.id);
    if (this.host.selectedMenuId() === event.detail.id)
      this.#rememberZoneMenu(
        this.host.counterServiceZoneId(),
        this.host.counterService(),
        event.detail.id,
      );
  }

  #selectTableMenu(id: string): void {
    if (!this.host.isConnected()) return;
    const released = this.#tableShown.release();
    if (id !== "" && !this.host.tableMenus().some((menu) => menu.id === id && menu.orderable)) {
      if (released) this.followTableMenu();
      return;
    }
    this.host.setTableSelectedMenuId(id);
    this.#rememberZoneMenu(this.host.tableZoneId(), this.host.tableService(), id);
  }

  selectMenu(id: string): void {
    if (!this.host.isConnected()) return;
    if (id !== "" && !this.host.menus().some((menu) => menu.id === id && menu.orderable)) return;
    this.host.setSelectedMenuId(id);
  }

  loadCounterOffers(
    zoneOffers: Pick<ZoneOffers, "offers" | "menus" | "service" | "liveFields" | "setMenus"> &
      Partial<Pick<ZoneOffers, "context" | "defaultMenuId">>,
    loaded = true,
    collectionZoneId?: string,
  ): void {
    if (this.host.heldPlaceEditLocked()) {
      // Keep the pending Send's menu versions until its answer or a replacement basket.
      this.#counterOffersDue = true;
      return;
    }
    zoneOffers = this.closedCounter.load(zoneOffers, loaded);
    const { menus, service } = zoneOffers;
    const changeMenu =
      collectionZoneId !== undefined &&
      !menus.some((menu) => menu.id === this.host.selectedMenuId());
    const deferGrid =
      !changeMenu &&
      loaded &&
      (this.#pendingCounterMenus !== undefined ||
        (this.counterOffers.loaded &&
          this.host.counterService()?.periodOccurrenceKey !==
            zoneOffers.service.periodOccurrenceKey)) &&
      (this.host.store().lines.length > 0 || this.host.requestsOut());
    this.counterOffers.load(zoneOffers, loaded);
    this.host.store().canAddCustomItem = () =>
      this.host.deviceZoneAllows(this.host.counterServiceZoneId());
    this.host.store().canSelectProduct = (product, setMenuId) => {
      if (!this.host.deviceZoneAllows(this.host.counterServiceZoneId())) return false;
      if (setMenuId !== undefined) {
        return this.counterOffers
          .ordering(this.currentCounterSetMenuBill)
          .some(
            ({ copy, versionId }) =>
              copy.menuId === setMenuId &&
              versionId === product.menuVersionId &&
              copy.offers.some(
                ({ id, available, variants }) =>
                  id === product.menuItemId &&
                  available &&
                  (product.variantId === undefined ||
                    variants.some(
                      (variant) => variant.id === product.variantId && variant.available,
                    )),
              ),
          );
      }
      return (
        (this.counterOffers.selectable.has(product.menuId ?? "") ||
          this.#counterShown.offersEnded(product)) &&
        (this.#pendingCounterMenus === undefined ||
          (this.counterOffers.byId.has(product.menuItemId ?? "") &&
            this.counterOffers.versions.get(product.menuId ?? "") === product.menuVersionId))
      );
    };
    if (deferGrid) {
      this.#counterShown.holdAtEnd(
        this.host.counterService(),
        zoneOffers.service,
        this.host.selectedMenuId(),
        this.host.store().lastOrders,
      );
      this.#pendingCounterMenus = zoneOffers.menus;
      this.#counterShown.setMenus(
        this.#counterShown.menus.map((menu) => {
          const live = zoneOffers.menus.find((entry) => entry.id === menu.id);
          return {
            ...menu,
            orderable: live?.orderable ?? false,
            endedPeriodName: live?.endedPeriodName ?? null,
          };
        }),
      );
      this.#counterMenuPending = true;
    } else {
      this.#pendingCounterMenus = undefined;
      this.#counterGridOffers.load(zoneOffers, loaded);
      this.#counterShown.setMenus(zoneOffers.menus);
    }
    this.#counterDefaultMenuId = defaultZoneMenu(zoneOffers);
    if (changeMenu)
      this.selectMenu(
        this.resolveZoneMenu(
          collectionZoneId,
          service.periodOccurrenceKey,
          menus,
          this.#counterDefaultMenuId,
        ),
      );
    this.host.setCounterDepartmentName(loaded ? (zoneOffers.context?.departmentName ?? "") : "");
    this.host.setCounterService(loaded ? zoneOffers.service : null);
    if (loaded && zoneOffers.context !== undefined)
      this.host.store().setDiningStart(zoneOffers.context.dining ?? null);
    if (loaded) this.#refreshCounterDeclarations();
    this.#showCounterOffers();
  }

  #refreshCounterDeclarations(): void {
    const counterLines = this.host.counterLines();
    const known = counterLines?.orderId === this.host.store().id ? counterLines.lines : null;
    const keep = new Set(
      this.host.store().lines.flatMap((line) => {
        const id = line.workingOrderLineId;
        return id === undefined || known?.some((row) => row.id === id && row.sentAt === null)
          ? []
          : [id];
      }),
    );
    this.host
      .store()
      .refreshDeclarations(
        this.counterOffers.products(),
        this.counterOffers.ownSetMenuLookup(this.currentCounterSetMenuBill),
        keep,
      );
  }

  #rereadCounterSetMenuCopies(): void {
    const id = this.currentCounterSetMenuBill?.id;
    if (id === undefined || this.host.stage() === "collect") return;
    const visit = this.host.store().loadGeneration;
    const session = this.host.operatorSession();
    const api = this.host.api();
    void this.#counterCopiesRead.read(
      () =>
        visit === this.host.store().loadGeneration &&
        session === this.host.operatorSession() &&
        api === this.host.api() &&
        this.host.stage() !== "collect",
      (signal) => api.retrieveWorkingOrder(id, { signal }),
      (read) => {
        const bill = this.currentCounterSetMenuBill;
        if (bill === undefined) return;
        this.host.setCounterSetMenuBill(withCopiesRead(bill, read));
        this.#refreshCounterDeclarations();
        this.host.requestUpdate();
      },
    );
  }

  #showCounterOffers(): void {
    this.#counterShown.setProducts(this.#counterGridOffers.products());
    this.evaluateBasket();
  }

  /**
   * With `loaded` false (a failed load, or a table with no zone) no remembered round is marked.
   * Offers of another version make the draft's comparison due, whichever read loaded them: a read
   * that overtakes a poll's own read discards the poll's answer.
   */
  loadTableOffers(
    zoneId: string | undefined,
    zoneOffers: Pick<ZoneOffers, "offers" | "menus" | "service" | "liveFields" | "setMenus"> &
      Partial<Pick<ZoneOffers, "context" | "defaultMenuId">>,
    loaded = true,
  ): void {
    const deferGrid =
      loaded &&
      zoneId === this.host.tableZoneId() &&
      (this.#pendingTableMenus !== undefined ||
        (this.tableOffers.loaded &&
          this.host.tableService()?.periodOccurrenceKey !==
            zoneOffers.service.periodOccurrenceKey)) &&
      this.#tableMenuBusy();
    this.#tableShown.releaseUnless(this.host.tableOfferRequest());
    if (loaded && zoneId === this.host.tableZoneId() && this.tableOffers.loaded)
      this.#tableShown.holdAtEnd(
        this.host.tableService(),
        zoneOffers.service,
        this.host.tableSelectedMenuId(),
        this.host.draftSync()?.store.lastOrders,
        this.host.tableOfferRequest(),
      );
    if (zoneId !== this.host.tableZoneId()) this.host.setTableDining(null);
    this.host.setTableZoneId(zoneId);
    zoneOffers = this.closedTable.load(zoneOffers, loaded);
    const pricesMoved = this.tableOffers.load(zoneOffers, loaded);
    if (deferGrid) {
      this.#pendingTableMenus = zoneOffers.menus;
      this.#tableShown.setMenus(
        this.#tableShown.menus.map((menu) => {
          const live = zoneOffers.menus.find((entry) => entry.id === menu.id);
          return {
            ...menu,
            orderable: live?.orderable ?? false,
            endedPeriodName: live?.endedPeriodName ?? null,
          };
        }),
      );
      this.#tableMenuPending = true;
    } else {
      this.#pendingTableMenus = undefined;
      this.#tableGridOffers.load(zoneOffers, loaded);
      this.#tableShown.setMenus(zoneOffers.menus);
    }
    this.#tableDefaultMenuId = defaultZoneMenu(zoneOffers);
    this.host.setTableService(loaded ? zoneOffers.service : null);
    this.host.setTableDepartmentName(loaded ? (zoneOffers.context?.departmentName ?? "") : "");
    if (loaded && zoneOffers.context !== undefined)
      this.host.setTableDining(zoneOffers.context.dining ?? null);
    this.#tableShown.setProducts(this.#tableGridOffers.products());
    if (!loaded) return;
    if (pricesMoved) this.#draftRefreshDue = true;
    this.reshowDraftOffers();
    const products = this.tableOffers.products();
    this.refreshDraftDeclarations(products);
    this.host.partylessDraft().refreshDeclarations(products);
    this.#markRounds(true);
    this.markDraft("zone");
  }

  refreshDraftDeclarations(products?: readonly TillProduct[]): void {
    const sync = this.host.draftSync();
    const bill = this.host.partyBills().find((row) => row.workingOrderId === sync?.billId);
    sync?.store.refreshDeclarations(products, this.tableOffers.ownSetMenuLookup(bill));
  }

  /** A round refused because a dish in it cannot be sold as it stands is marked against the table's
   * offers from now on, and the offers are read again. */
  async markUnsellable(round: WorkingOrderStore): Promise<void> {
    const zoneId = this.host.tableZoneId();
    if (zoneId === undefined) return;
    round.canSelectProduct = (product) => this.tableOffers.selectable.has(product.menuId ?? "");
    this.#markedRounds.add(round);
    await this.reloadTableOffers(zoneId);
  }

  /** Each zone's latest poll, to tell whether its service, setup or last orders moved. */
  readonly #polled = new Map<string, MenuStateAnswer>();
  /** The orders whose lines are marked again when their last orders move. */
  readonly #remarked = new WeakSet<WorkingOrderStore>();

  #remarkOn(store: WorkingOrderStore, remark: () => void): void {
    if (this.#remarked.has(store)) return;
    this.#remarked.add(store);
    store.on("last-orders", remark);
  }

  /** Marks each marked round's lines again against the table's offers; with `forget`, a round left
   * with no mark is dropped. */
  #markRounds(forget = false): void {
    for (const round of this.#markedRounds) {
      round.setBlocked(this.tableOffers.blocks(round.lines, this.tableSetMenuLookup()));
      round.setEndedPeriods(this.tableOffers.endedPeriods(round.lines));
      if (forget && round.lines.every((line) => line.blocked === undefined))
        this.#markedRounds.delete(round);
    }
  }

  /** A fresh read clears the server's unavailable flag only for the offers it refreshed. */
  markDraft(source?: "zone" | "bill", notify = true): void {
    const sync = this.host.draftSync();
    if (this.#tableShown.follow(sync?.store.lastOrders, !this.#tableMenuBusy()))
      this.followTableMenu();
    if (sync === undefined) return;
    const { store } = sync;
    this.#remarkOn(store, () => this.markDraft());
    if (!this.tableOffers.loaded) return;
    const bill = this.host.partyBills().find((row) => row.workingOrderId === sync.billId);
    const reasons = this.tableOffers.blocks(store.lines, this.tableOffers.setMenuLookup(bill));
    store.setBlocked(reasons, notify);
    store.setEndedPeriods(this.tableOffers.endedPeriods(store.lines, store.lastOrders), notify);
    if (source === undefined) return;
    const versions = bill?.setMenus?.recorded ?? {};
    store.setUnavailableOnServer(
      store.lines.map((line, index) => {
        if (line.unavailableOnServer !== true) return false;
        const recorded = line.setMenuId !== undefined && Object.hasOwn(versions, line.setMenuId);
        return recorded !== (source === "bill") || reasons[index] !== undefined;
      }),
    );
  }

  /**
   * D9 on the table: the person's draft is compared with the table's live offers, as the counter's
   * basket is, when it is due — offers of another version were loaded, or the server's draft
   * replaced what the screen held. With `reread`, a line rebuilt under a version the till does not
   * hold as live has the offers read once more first, and only a version still not live after that
   * is asked about. Nothing relevant changed: the lines take the live version silently. Otherwise
   * the refresh dialog asks. Either way the adopted lines are saved as any edit is. It waits while
   * a send or take-over holds the draft, a save is out, or any dialog is open; the next poll asks
   * again. Another person's draft is never compared.
   */
  reconcileDraft(reread = true): void {
    const sync = this.host.draftSync();
    if (!this.#draftRefreshDue || sync === undefined || !this.host.draftReady()) return;
    if (sync.store.editsLocked || sync.candidate !== null) return;
    const edit = sync.edit;
    if (edit === null || (edit.editorId !== null && edit.editorId !== sync.personId)) return;
    if (!this.tableOffers.loaded || sync.store.sending || sync.saving) return;
    if (this.host.basketRefresh() !== undefined || dialogOpenUnder(this.host.renderRoot())) return;
    const zoneId = this.host.tableZoneId();
    if (reread && zoneId !== undefined && this.#rebuiltUnknown(sync.store)) {
      if (this.#draftRereading) return;
      this.#draftRereading = true;
      void this.reloadTableOffers(zoneId).then((read) => {
        this.#draftRereading = false;
        if (read) this.reconcileDraft(false);
      });
      return;
    }
    this.#draftRefreshDue = false;
    if (sync.store.lineCount > 0) this.reconcileBasket(sync.store, this.tableOffers);
  }

  /** Whether a line rebuilt from the server names a version the till does not hold as live. It may
   * be a version newer than the till's offers (another device of the person's saved it first), which
   * only a fresh read of the offers tells apart from an older one. */
  #rebuiltUnknown(store: WorkingOrderStore): boolean {
    const setMenuOffer = this.tableSetMenuLookup();
    return store.lines.some(
      (line) =>
        line.earlierPriceUnknown === true && isStale(line, this.tableOffers.versions, setMenuOffer),
    );
  }

  /** Marks each unsaved basket line that cannot be sold as it stands against the counter's offers,
   * and works out whether Pay is held. */
  evaluateBasket(notify = true): void {
    const stale = (line: OrderLine) =>
      isStale(line, this.counterOffers.versions, lookup, this.counterOffers.basketOffer(line));
    const lookup = this.#counterSetMenuLookup();
    const store = this.host.store();
    this.#remarkOn(store, () => this.evaluateBasket());
    this.#counterShown.follow(store.lastOrders);
    store.setBlocked(this.counterOffers.blocks(store.lines, lookup), notify);
    store.setEndedPeriods(this.counterOffers.endedPeriods(store.lines, store.lastOrders), notify);
    const unsaved = this.host.store().lines.filter((line) => line.workingOrderLineId === undefined);
    this.host.setBasketStale(unsaved.some((line) => line.blocked === undefined && stale(line)));
    this.host.setBasketHeld(
      this.host.store().editsHeldFor !== "card_unanswered" &&
        unsaved.some((line) => line.blocked !== undefined || stale(line)),
    );
  }

  onMenuState(zoneId: string, state: MenuStateAnswer): void {
    this.host.noteSetupRevision(state.setupRevision);
    this.#tellOrders(zoneId, state);
    if (zoneId === this.host.counterServiceZoneId()) {
      if (state.dining !== undefined) this.host.store().setDiningStart(state.dining);
      const unavailableMoved = this.counterOffers.setUnavailable(state.unavailable);
      if (this.#counterGridOffers.setUnavailable(state.unavailable) || unavailableMoved)
        this.#showCounterOffers();
      if (state.defaultMenuId !== undefined) this.#polledDefaults.set(zoneId, state.defaultMenuId);
      const serviceMoved = menuServiceChanged(state.service, this.host.counterService());
      this.#polledOccurrences.set(zoneId, state.service.periodOccurrenceKey);
      const busy = this.#counterMenuBusy();
      const counterMoved =
        menusMoved(this.closedCounter.original ?? this.#counterShown.menus, state.menus) ||
        state.liveFields !== this.counterOffers.liveFields;
      if ((counterMoved || serviceMoved) && busy) {
        this.#counterOffersDue = true;
        this.#counterMenuPending = true;
      }
      if ((counterMoved || serviceMoved) && !busy && this.host.basketRefresh() === undefined)
        void this.refreshBasket("automatic").then(() => this.followDefault());
      else {
        this.followDefault();
        if (this.#counterCopiesRead.due) this.#rereadCounterSetMenuCopies();
      }
    }
    if (zoneId === this.host.tableZoneId() && !this.host.tableOpenUnclaimed()) {
      if (state.dining !== undefined) this.host.setTableDining(state.dining);
      const unavailableMoved = this.tableOffers.setUnavailable(state.unavailable);
      if (this.#tableGridOffers.setUnavailable(state.unavailable) || unavailableMoved) {
        this.#tableShown.setProducts(this.#tableGridOffers.products());
        this.#markRounds();
        this.markDraft("zone");
      }
      const serviceMoved = menuServiceChanged(state.service, this.host.tableService());
      if (
        !menusMoved(this.closedTable.original ?? this.#tableShown.menus, state.menus) &&
        state.liveFields === this.tableOffers.liveFields &&
        !serviceMoved
      ) {
        if (
          this.host.heldOpenCheck() === this.host.tableOfferRequest() &&
          state.defaultMenuId !== undefined &&
          state.defaultMenuId !== this.#tableDefaultMenuId
        ) {
          this.#tableDefaultMenuId = state.defaultMenuId;
          this.followTableMenu();
        }
        this.reconcileDraft();
      } else
        void this.reloadTableOffers(zoneId).then((read) => {
          if (read) {
            this.reconcileDraft(false);
            void this.host.refreshTableLines();
          }
        });
    }
  }

  /** Tells each order the till holds of a poll of `zoneId`, so a screen showing an order of that
   * zone reads its last orders again when they may have moved. */
  #tellOrders(zoneId: string, state: MenuStateAnswer): void {
    const before = this.#polled.get(zoneId);
    this.#polled.set(zoneId, state);
    const moved =
      before !== undefined &&
      (menuServiceChanged(state.service, before.service) ||
        state.setupRevision !== before.setupRevision ||
        state.lastOrdersRevision !== before.lastOrdersRevision);
    const polled: MenuStatePolled = { zoneId, moved };
    const orders = [this.host.store(), this.host.draftSync()?.store, this.host.partylessDraft()];
    for (const store of new Set(orders)) store?.emit("menu-state", polled);
  }

  #menuMemory(): ZoneMenuMemory {
    if (this.#zoneMenuMemory === undefined) {
      this.#zoneMenuMemory = new ZoneMenuMemory(localStorageOrNull());
    }
    return this.#zoneMenuMemory;
  }

  #zoneMenuIdentity(zoneId: string | undefined): ZoneMenuIdentity | undefined {
    const deviceId = this.host.deviceId();
    if (zoneId === undefined || zoneId === "" || deviceId === undefined) return undefined;
    return {
      origin: this.host.serverOrigin(),
      deviceId,
      profileId: this.host.deviceZoneSelection()?.profileId ?? this.host.activeProfileId(),
      zoneId,
    };
  }

  resolveZoneMenu(
    zoneId: string | undefined,
    occurrenceKey: string | null,
    menus: readonly TillZoneMenu[],
    defaultMenuId: string | null,
  ): string {
    const identity = this.#zoneMenuIdentity(zoneId);
    return endedChoice(
      identity !== undefined
        ? this.#menuMemory().resolve(identity, occurrenceKey, menus, defaultMenuId)
        : (menus.find((menu) => menu.id === defaultMenuId && menu.orderable)?.id ?? ""),
      menus,
    );
  }

  #rememberZoneMenu(
    zoneId: string | undefined,
    service: MenuStateAnswer["service"] | null,
    menuId: string,
  ): void {
    const identity = this.#zoneMenuIdentity(zoneId);
    if (identity !== undefined && service?.periodOccurrenceKey != null && menuId !== "")
      this.#menuMemory().remember(identity, service.periodOccurrenceKey, menuId);
  }

  #counterMenuBusy(): boolean {
    return this.host.requestsOut() || this.host.store().editsLocked;
  }

  followDefault(): void {
    if (this.closedCounter.expired) this.closedCounter.clear();
    if (this.host.store().lines.length === 0 && !this.#counterMenuBusy()) {
      if (this.#basketRefreshing !== undefined) return;
      if (this.#counterOffersDue) {
        this.#counterOffersDue = false;
        void this.refreshBasket("automatic").then((result) => {
          if (result === "failed") this.#counterOffersDue = true;
          else this.followDefault();
        });
        return;
      }
      if (this.#pendingCounterMenus !== undefined) {
        this.#counterShown.release();
        this.#counterShown.setMenus(this.#pendingCounterMenus);
        this.#pendingCounterMenus = undefined;
        this.#counterGridOffers.load({
          offers: this.counterOffers.live,
          menus: this.#counterShown.menus,
          setMenus: this.counterOffers.setMenus,
        });
        this.#showCounterOffers();
      }
    }
    const zoneId = this.host.counterServiceZoneId();
    const menuId =
      this.closedCounter.selection ??
      this.resolveZoneMenu(
        zoneId,
        this.#polledOccurrences.has(zoneId)
          ? this.#polledOccurrences.get(zoneId)!
          : (this.host.counterService()?.periodOccurrenceKey ?? null),
        this.host.menus(),
        this.#polledDefaults.has(zoneId)
          ? this.#polledDefaults.get(zoneId)!
          : this.#counterDefaultMenuId,
      );
    this.#counterMenuPending =
      this.#counterOffersDue ||
      this.#pendingCounterMenus !== undefined ||
      menuId !== this.host.selectedMenuId();
    if (this.host.store().lines.length > 0 || this.host.requestsOut()) return;
    this.#counterMenuPending = false;
    this.selectMenu(menuId);
  }

  followTableMenu(): void {
    if (this.closedTable.expired) this.closedTable.clear();
    if (!this.#tableMenuBusy() && this.#pendingTableMenus !== undefined) {
      this.#tableShown.setMenus(this.#pendingTableMenus);
      this.#pendingTableMenus = undefined;
      this.#tableGridOffers.load({
        offers: this.tableOffers.live,
        menus: this.#tableShown.menus,
        setMenus: this.tableOffers.setMenus,
      });
      this.#tableShown.setProducts(this.#tableGridOffers.products());
    }
    const menuId =
      this.#tableShown.heldMenuId ??
      this.closedTable.selection ??
      this.resolveZoneMenu(
        this.host.tableZoneId(),
        this.host.tableService()?.periodOccurrenceKey ?? null,
        this.host.tableMenus(),
        this.#tableDefaultMenuId,
      );
    this.#tableMenuPending =
      this.#pendingTableMenus !== undefined || menuId !== this.host.tableSelectedMenuId();
    if (this.#tableMenuBusy()) return;
    this.#tableMenuPending = false;
    this.host.setTableSelectedMenuId(menuId);
  }

  #tableMenuBusy(): boolean {
    return (
      (this.host.draftSync()?.store.lines.length ?? 0) > 0 ||
      this.host.partylessDraft().lines.length > 0 ||
      this.host.draftSync()?.saving === true ||
      this.host.draftSync()?.store.sending === true ||
      this.host.requestsOut()
    );
  }

  readonly tableProductSelectable = (product: TillProduct): boolean =>
    this.#pendingTableMenus === undefined ||
    (this.tableOffers.byId.has(product.menuItemId ?? "") &&
      this.tableOffers.versions.get(product.menuId ?? "") === product.menuVersionId);

  async readZoneOffers(
    zoneId: string,
    options?: ReadOptions,
    api: TillApi = this.host.api(),
  ): Promise<ZoneOffers> {
    return this.keepZoneRead(
      api,
      (sent) =>
        options === undefined ? sent.listZoneOffers(zoneId) : sent.listZoneOffers(zoneId, options),
      zoneId,
      options?.signal,
    );
  }

  async keepZoneRead(
    api: TillApi,
    send: (api: TillApi) => Promise<ZoneOffers>,
    zoneId?: string,
    signal?: AbortSignal,
  ): Promise<ZoneOffers> {
    const read = ++this.#zoneOfferReads;
    const generation = this.#zoneOffersGeneration;
    const zoneOffers = await send(api);
    if (!signal?.aborted && api === this.host.api() && generation === this.#zoneOffersGeneration)
      this.#rememberZoneOffers(read, zoneOffers, zoneId);
    return zoneOffers;
  }

  forgetZoneOffers(): void {
    this.#zoneOffers.clear();
    this.#zoneOffersGeneration++;
  }

  #rememberZoneOffers(
    read: number,
    zoneOffers: ZoneOffers,
    zoneId = zoneOffers.context.zoneId,
  ): void {
    if ((this.#zoneOffers.get(zoneId)?.read ?? 0) > read) return;
    this.#zoneOffers.set(zoneId, { read, zoneOffers });
  }

  /** Reloads the open table's offers; false when they could not be read or a table open overtook
   * the read. */
  async reloadTableOffers(zoneId: string): Promise<boolean> {
    const action = this.host.tableOfferRequest();
    const request = ++this.#tableRefreshRequest;
    const read = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const zoneOffers = await this.readZoneOffers(zoneId, { signal: read.signal });
      if (
        request !== this.#tableRefreshRequest ||
        action !== this.host.tableOfferRequest() ||
        zoneId !== this.host.tableZoneId()
      )
        return false;
      this.loadTableOffers(zoneId, zoneOffers);
      this.followTableMenu();
      return true;
    } catch {
      return false;
    } finally {
      read.done();
    }
  }

  refreshBasket(
    source: "automatic" | "explicit" = "explicit",
  ): Promise<"adopted" | "confirming" | "failed"> {
    if (this.#basketRefreshing !== undefined) {
      if (source === "explicit") this.#basketRefreshAutomatic = false;
      return this.#basketRefreshing;
    }
    this.#basketRefreshAutomatic = source === "automatic";
    const session = this.host.operatorSession();
    const api = this.host.api();
    const pending = (async () => {
      const zoneId = this.host.counterServiceZoneId();
      const action = this.host.counterOfferRequest();
      const request = ++this.#counterRefreshRequest;
      try {
        const zoneOffers = await this.readZoneOffers(zoneId, undefined, api);
        if (
          !this.host.isConnected() ||
          session !== this.host.operatorSession() ||
          api !== this.host.api() ||
          request !== this.#counterRefreshRequest ||
          action !== this.host.counterOfferRequest() ||
          zoneId !== this.host.counterServiceZoneId()
        )
          return "failed";
        if (this.#basketRefreshAutomatic && this.#counterMenuBusy()) {
          this.#counterOffersDue = true;
          return "failed";
        }
        // A held basket changes only by loading it again: a card retry is matched on what it sent.
        if (this.host.store().editsHeld) {
          this.#counterOffersDue = true;
          this.host.setErrorKey(heldRefusal(this.host.store()));
          return "failed";
        }
        this.#counterOffersDue = false;
        this.loadCounterOffers(zoneOffers);
        this.#rereadCounterSetMenuCopies();
      } catch {
        return "failed";
      }
      return this.reconcileBasket();
    })().finally(() => {
      if (this.#basketRefreshing === pending) this.#basketRefreshing = undefined;
    });
    this.#basketRefreshing = pending;
    return pending;
  }

  /** Nothing relevant changed: the lines take the live version silently. Otherwise the dialog. */
  reconcileBasket(
    store: WorkingOrderStore = this.host.store(),
    offers: ZoneOfferIndex = this.counterOffers,
  ): "adopted" | "confirming" {
    const setMenuOffer =
      offers === this.tableOffers ? this.tableSetMenuLookup() : this.#counterSetMenuLookup();
    const outcome = refreshBasket(store.lines, offers.live, offers.versions, setMenuOffer, offers);
    if (outcome.changed.length === 0 && outcome.blocked.length === 0) {
      if (outcome.adopted.size > 0) store.adoptLines(outcome.adopted);
      return "adopted";
    }
    this.host.setBasketRefresh({ ...outcome, store, lines: store.lines });
    return "confirming";
  }

  /** Each adopted line is found by the line it was compared as: a draft's lines can move, or be
   * replaced by the server's, while the dialog is open, and a line no longer there is not adopted. */
  onBasketRefreshConfirmed(): void {
    const refresh = this.host.basketRefresh();
    this.host.setBasketRefresh(undefined);
    if (refresh === undefined) return;
    const lines = refresh.store.lines;
    const adopted = new Map(
      [...refresh.adopted].flatMap(([index, line]) => {
        const now = lines.indexOf(refresh.lines[index]!);
        return now < 0 ? [] : [[now, line] as const];
      }),
    );
    if (adopted.size > 0) refresh.store.adoptLines(adopted);
    // The counter's basket is marked again on every change; a round is marked here.
    if (refresh.store !== this.host.store()) this.#markRounds();
  }

  /**
   * A round refused `menu.version_changed` gets the counter basket's treatment (D9): the table's
   * offers are reloaded and the round compared with them. It is never lost: the table screen keeps
   * it until the app takes out the lines the server added.
   */
  async refreshRound(round: WorkingOrderStore): Promise<"adopted" | "confirming" | "failed"> {
    const zoneId = this.host.tableZoneId();
    if (zoneId === undefined || !(await this.reloadTableOffers(zoneId))) return "failed";
    if (round === this.host.draftSync()?.store) this.#draftRefreshDue = false;
    const outcome = this.reconcileBasket(round, this.tableOffers);
    round.canSelectProduct = (product) => this.tableOffers.selectable.has(product.menuId ?? "");
    this.#markedRounds.add(round);
    this.#markRounds(true);
    return outcome;
  }

  tableSetMenuCopies(): readonly OrderingCopy[] {
    const bill = this.host
      .partyBills()
      .find(({ workingOrderId }) => workingOrderId === this.host.activeTabId());
    return this.host.orderParty() !== null && bill?.status === "open"
      ? this.tableOffers.ordering(bill)
      : NO_ORDERING_COPIES;
  }

  readonly nextRoundMenu = (id: string | undefined) => {
    const bill = this.host.partyBills().find(({ workingOrderId }) => workingOrderId === id);
    return {
      state: bill?.setMenus,
      copies: this.tableOffers.ordering(bill),
      ownOffer: this.tableOffers.ownSetMenuLookup(bill),
    };
  };

  tableSetMenuLookup(billId = this.host.activeTabId()): SetMenuOfferLookup {
    return this.tableOffers.setMenuLookup(
      this.host.partyBills().find((bill) => bill.workingOrderId === billId),
    );
  }

  readonly ownTableSetMenuOffer: OwnSetMenuOffers = (line) =>
    this.tableOffers.ownSetMenuLookup(
      this.host.partyBills().find((bill) => bill.workingOrderId === this.host.activeTabId()),
    )(line);

  reshowDraftOffers(): void {
    const sync = this.host.draftSync();
    if (sync === undefined || !this.tableOffers.loaded) return;
    const { versions, byId } = this.tableOffers;
    const lookup = this.tableSetMenuLookup(sync.billId);
    sync.reshow(
      new Map([
        ...repriceRebuilt(sync.store.lines, byId, versions, lookup),
        ...rebuildReturned(sync.store.lines, byId, versions, lookup),
      ]),
    );
  }

  heldZoneOffers(zoneId: string): ZoneOffers | undefined {
    return this.#zoneOffers.get(zoneId)?.zoneOffers;
  }

  forgetPolledMenu(zoneId: string): void {
    this.#polledDefaults.delete(zoneId);
    this.#polledOccurrences.delete(zoneId);
  }

  resetPolledMenus(): void {
    this.closedCounter.clear();
    this.closedTable.clear();
    this.#polledDefaults.clear();
    this.#polledOccurrences.clear();
    this.#counterMenuPending = false;
    this.#tableMenuPending = false;
  }

  invalidateCounterRefresh(): void {
    this.#counterRefreshRequest++;
    this.#basketRefreshing = undefined;
  }

  clearMarkedRounds(): void {
    this.#markedRounds.clear();
  }

  markDraftRefreshDue(): void {
    this.#draftRefreshDue = true;
  }

  forgetTableLiveFields(): void {
    this.tableOffers.liveFields = undefined;
  }
}
