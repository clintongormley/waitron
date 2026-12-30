import type { CounterError } from "../state/counter-error.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { HeldOrder, HeldOrderSummary, OrderFlow } from "../api/orders-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { StringKey } from "../i18n/strings.js";
import { adjustableListing } from "../state/adjust-target.js";
import { paidInPart, storedInvoiceOf } from "../state/bill-state.js";
import type { CounterHandOver } from "../state/counter-hand-over.js";
import { isOrderGone } from "../state/counter-copies-read.js";
import { foldRetrievedPortions } from "../state/counter-portion-rows.js";
import { counterOrderOffers, readCounterLines } from "../state/counter-round.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { basketLinesOf } from "../state/held-order.js";
import { discardError } from "../state/refusal-errors.js";
import type { Reread } from "../state/till-app-types.js";
import { heldOrderLoadRefusal } from "../till-app-helpers.js";
import type { StoredLines } from "../widgets/basket.js";
import type { PayWaitingOrderDetail } from "../widgets/counter-waiting.js";
import type { CounterListRefresh } from "./counter-list-refresh.js";
import type { TillReceiptLanguage } from "./till-receipt-language.js";
import type { CounterPlacementOptions, TillCounterPlacement } from "./till-counter-placement.js";

export interface CounterBillEdit {
  id: string;
  visit: number;
  expectedEdit: BillEditExpected | null;
  name?: string;
  fromCopy?: true;
  roundNumber?: number;
  orderNumber: number;
}

interface Options extends Pick<
  CounterPlacementOptions,
  | "store"
  | "menuOffers"
  | "navigation"
  | "counterBillBalance"
  | "counterRound"
  | "billDiscounts"
  | "stationChoices"
  | "api"
  | "operatorSession"
  | "stage"
  | "counterLines"
  | "products"
  | "say"
  | "setCounterLines"
  | "setStage"
  | "setCounterDiningChoice"
  | "setCounterSetMenuBill"
  | "setCounterStoredInvoice"
  | "setReloadUnlock"
  | "basketPayload"
  | "setSavedCounterFlow"
> {
  handOver: CounterHandOver;
  counterListRefresh: CounterListRefresh;
  receiptLanguage: TillReceiptLanguage;
  counterPlacement: TillCounterPlacement;
  counterSends(): number;
  clearBasket(): void;
  heldOrders(): HeldOrderSummary[];
  counterServiceZoneId(): string;
  errorKey(): CounterError | undefined;
  setCounterBillEdit(value: CounterBillEdit): void;
  setCollectFlow(value: OrderFlow): void;
  counterOrderInFlight(): boolean;
  paymentsPaused(): boolean;
  paymentSent(id: string): boolean;
  onCounterBillPay(event: Event): Promise<void>;
  clearUnlistedCounterStations(): void;
  replaceBasket(proceed: () => Promise<void>): void;
  refreshHeld(): Promise<void>;
}

export class TillCounterOrderLoading {
  constructor(private readonly options: Options) {}

  #counterRetrievals = new Map<object, string>();
  /** Each Pay pressed on a waiting order; only the latest one's answer may load the basket. */
  #payWaitingRequest = 0;

  cancelRetrievals(sourceId: string): void {
    for (const [read, tabId] of this.#counterRetrievals)
      if (tabId === sourceId) this.#counterRetrievals.delete(read);
  }

  openFromFloor(event: Event): Promise<void> {
    return (event as CustomEvent<{ placed?: true }>).detail.placed
      ? this.onPayWaitingOrder(event)
      : this.onRetrieveOrder(event);
  }

  async onPayWaitingOrder(
    event: Event,
    left: () => boolean = () => false,
    signal?: AbortSignal,
  ): Promise<void> {
    const { id, ready } = (event as CustomEvent<PayWaitingOrderDetail>).detail;
    if (this.options.counterOrderInFlight()) return;
    const request = ++this.#payWaitingRequest;
    const session = this.options.operatorSession();
    const load = this.options.store.loadGeneration;
    const sends = this.options.counterSends();
    const movedOn = () =>
      left() ||
      request !== this.#payWaitingRequest ||
      session !== this.options.operatorSession() ||
      load !== this.options.store.loadGeneration ||
      sends !== this.options.counterSends();
    const limit = limited(TABLE_REQUEST_LIMIT_MS, signal);
    const unlock = this.options.store.lockEdits();
    this.options.setReloadUnlock(unlock);
    limit.signal.addEventListener("abort", unlock, { once: true });
    this.options.say(undefined);
    try {
      const loaded = await this.loadPlacedCounterOrder(id, movedOn, limit.signal);
      if (loaded === undefined) return;
      if (signal === undefined) {
        this.options.handOver.opened(id, loaded && ready === true);
        this.options.navigation.openCounterCollect(id);
      }
    } catch (error) {
      if (movedOn()) return;
      this.options.say(isOrderGone(error) ? "held.stale" : "waiting.pay_error");
    } finally {
      limit.done();
      unlock();
      this.options.counterPlacement.restorePlaceEditLock();
    }
    await this.options.counterListRefresh.refreshWaiting();
  }

  async onRetrieveOrder(event: Event): Promise<void> {
    const { id, ready, pay, handOver } = (
      event as CustomEvent<{ id: string; ready?: true; pay?: true; handOver?: true }>
    ).detail;
    if (pay && !this.options.paymentSent(id) && this.options.paymentsPaused()) return;
    const session = this.options.operatorSession();
    const generation = this.options.store.loadGeneration;
    const payload = this.options.basketPayload();
    const read = {};
    this.#counterRetrievals.set(read, id);
    this.options.say(undefined);
    let loaded = false;
    try {
      const retrieved = await this.loadHeldOrder(
        id,
        () =>
          !this.#counterRetrievals.has(read) ||
          session !== this.options.operatorSession() ||
          generation !== this.options.store.loadGeneration ||
          payload !== this.options.basketPayload(),
      );
      if (!this.#counterRetrievals.has(read) || session !== this.options.operatorSession()) return;
      loaded = retrieved === true;
      if (retrieved !== undefined)
        this.options.handOver.opened(id, loaded && ready === true, handOver);
    } catch (error) {
      if (!this.#counterRetrievals.has(read) || session !== this.options.operatorSession()) return;
      this.options.say(heldOrderLoadRefusal(error));
    } finally {
      this.#counterRetrievals.delete(read);
    }
    if (session !== this.options.operatorSession()) return;
    if (pay && loaded) await this.options.onCounterBillPay(event);
    await this.options.refreshHeld();
  }

  /** Loads the order again after a save was refused for an out-of-date copy, or (`sentDish`) for a
   * dish already sent, whose sentence names Cancel and so is said only once Cancel is on screen.
   * A failed read of the held list keeps the sentence. */
  async reloadChangedOrder(id: string, sentDish?: StringKey, stationName = ""): Promise<void> {
    const session = this.options.operatorSession();
    try {
      await this.loadHeldOrder(id, () => session !== this.options.operatorSession());
      if (session !== this.options.operatorSession()) return;
      this.options.say(
        sentDish === undefined
          ? "held.changed_elsewhere"
          : adjustableListing(this.options.store, this.options.counterLines(), false) === null
            ? "held.reread_failed"
            : { sentDishRefused: { key: sentDish, stationName } },
      );
    } catch (error) {
      if (session !== this.options.operatorSession()) return;
      this.options.say(isOrderGone(error) ? "held.stale" : "held.reread_failed");
    }
    await this.options.counterListRefresh.refreshHeldOrders().catch(() => undefined);
  }

  loadCollectedOrder(id: string, left: () => boolean) {
    return this.loadHeldOrder(id, left, undefined, null, "collection");
  }

  async loadHeldOrder(
    id: string,
    left?: () => boolean,
    signal?: AbortSignal,
    stationChoiceOwner: object | null = null,
    mode: "collection" | "retrieval" = "retrieval",
  ): Promise<boolean | undefined> {
    const offerOf = this.counterOffers(signal, id);
    const [order, listed] = await Promise.all([
      signal === undefined
        ? this.options.api().retrieveWorkingOrder(id)
        : this.options.api().retrieveWorkingOrder(id, { signal }),
      readCounterLines(this.options.api(), id, signal),
    ]);
    const offered = await offerOf(order.zoneId);
    if (left?.() === true) return undefined;
    this.#loadIntoBasket(order, listed, stationChoiceOwner, offered, mode);
    this.options.setStage("order");
    return listed !== null;
  }

  #loadIntoBasket(
    order: HeldOrder,
    listed: StoredLines | null,
    stationChoiceOwner: object | null = null,
    offered: readonly TillProduct[] = this.options.products(),
    mode: "collection" | "retrieval" = "retrieval",
  ): void {
    this.options.stationChoices.basketLoaded(stationChoiceOwner);
    this.options.handOver.loaded(order.id);
    this.options.setCounterSetMenuBill(
      order.setMenus === undefined
        ? undefined
        : { id: order.id, setMenus: order.setMenus, setMenuCopies: order.setMenuCopies },
    );
    const { lines, banner } = basketLinesOf(
      order,
      listed,
      offered,
      this.options.menuOffers.counterOffers.setMenuLookup(order),
    );
    if (order.canAddRound && listed) {
      const unsent = new Set(
        listed.lines
          .filter((row) => row.sentAt === null && row.firedAt === null && row.state === null)
          .map((row) => row.id),
      );
      for (const line of lines)
        if (line.workingOrderLineId && unsent.has(line.workingOrderLineId))
          line.counterAddition = true;
    }
    if (banner !== undefined) this.options.say(banner);
    const { id, revision } = this.options.store;
    if (order.id === id && order.revision > revision) this.options.counterBillBalance.refresh();
    this.options.store.loadFrom(
      order.id,
      foldRetrievedPortions(
        lines,
        listed,
        this.holdsMoney(order.id),
        order.discounts,
        order.setMenus,
        mode === "collection" ? this.options.store.lines : undefined,
      ),
      order.label ?? undefined,
      order.revision,
      {
        ...order.kitchenNote,
        scopeKey:
          "partyId" in order.kitchenNote.scope
            ? `party:${order.kitchenNote.scope.partyId}`
            : `order:${order.kitchenNote.scope.workingOrderId}`,
      },
      order.dining,
      order.unplaced,
    );
    this.options.store.holdBoxTotal(order.total);
    this.options.billDiscounts.noteCounter(order);
    this.options.setCounterBillEdit({
      id: order.id,
      visit: this.options.store.loadGeneration,
      expectedEdit: structuredClone(order.expectedEdit),
      name: order.billName,
      fromCopy: order.fromCopy,
      roundNumber: listed !== null && order.canAddRound ? order.orderNumber : undefined,
      orderNumber: order.orderNumber,
    });
    this.options.setCounterStoredInvoice(storedInvoiceOf(order.id, order));
    this.options.setCounterDiningChoice({ orderId: order.id, choice: order.diningChoice });
    this.options.receiptLanguage.restore(order.id, order.receiptLanguage);
    this.options.clearUnlistedCounterStations();
    this.options.setCounterLines(listed);
    this.options.setSavedCounterFlow(order.serviceMode);
  }

  holdsMoney(orderId: string): boolean {
    return this.options.heldOrders().some((held) => held.id === orderId && paidInPart(held));
  }

  counterOffers(signal?: AbortSignal, id?: string) {
    const listed = this.options.heldOrders().find((held) => held.id === id)?.zoneId;
    return counterOrderOffers(
      this.options.menuOffers,
      () => this.options.counterServiceZoneId(),
      signal,
      listed,
    );
  }

  async loadPlacedCounterOrder(
    id: string,
    left: () => boolean,
    signal: AbortSignal,
    stationChoiceOwner: object | null = null,
    keepAdditions = false,
  ): Promise<boolean | undefined> {
    const api = this.options.api();
    const { order, listed, offered } = await this.options.counterRound.read(
      api,
      id,
      signal,
      this.counterOffers(signal),
    );
    if (api !== this.options.api() || left() || signal.aborted) return undefined;
    if (keepAdditions && (listed === null || !order.canAddRound)) return false;
    this.#loadIntoBasket(order, listed, stationChoiceOwner, offered);
    this.options.setStage("collect");
    this.options.setCollectFlow("ticket_then_pay");
    return listed !== null;
  }

  /** A new visit can be to the same order, so compare the load generation even under the edit lock.
   * Return "gone" only after passing "held.stale" to say, or after an `onGone` that replaced the
   * basket. A dropped read is "unread". */
  async reloadCounterOrder(
    orderId: string,
    session: number,
    stationChoiceOwner: object | null = null,
    onGone?: () => void,
  ): Promise<Reread> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const unlock = this.options.store.lockEdits();
    this.options.setReloadUnlock(unlock);
    limit.signal.addEventListener("abort", unlock, { once: true });
    let load = this.options.store.loadGeneration;
    const movedOn = () =>
      load !== this.options.store.loadGeneration || session !== this.options.operatorSession();
    let failure: StringKey | undefined;
    try {
      const read = await (
        this.options.stage() === "collect"
          ? this.loadPlacedCounterOrder.bind(this)
          : this.loadHeldOrder.bind(this)
      )(orderId, () => limit.signal.aborted || movedOn(), limit.signal, stationChoiceOwner);
      if (read !== undefined) load = this.options.store.loadGeneration;
      if (read !== true) failure = "held.reread_failed";
    } catch (error) {
      failure = isOrderGone(error) ? "held.stale" : "held.reread_failed";
    } finally {
      limit.done();
      unlock();
      this.options.counterPlacement.restorePlaceEditLock();
    }
    const current = failure !== undefined && !movedOn();
    if (current && failure === "held.stale") onGone?.();
    if (current && !movedOn()) this.options.say(failure);
    if (session !== this.options.operatorSession()) return "unread";
    await this.options.refreshHeld();
    if (failure === undefined) return "read";
    return current && failure === "held.stale" ? "gone" : "unread";
  }

  /** A refusal for an order the held list no longer holds after the refresh is shown as the order
   * gone, `held.stale` — for example, another till closed it after the server answered. */
  async onDiscardOrder(event: Event): Promise<void> {
    const { id, discarded } = (event as CustomEvent<{ id: string; discarded?: () => void }>).detail;
    const { store } = this.options;
    const visit = store.loadGeneration;
    const clear = () => {
      if (!discarded || store.id !== id || visit !== store.loadGeneration) return;
      this.options.clearBasket();
      discarded();
    };
    if (discarded && !store.persisted) return clear();
    const session = this.options.operatorSession();
    const api = this.options.api();
    const current = () => session === this.options.operatorSession() && api === this.options.api();
    const held = this.options.heldOrders().find((order) => order.id === id);
    this.options.say(undefined);
    let refused = false;
    try {
      // The list carries no editing observation; this read does not compare its dishes.
      const expectedEdit =
        held?.partyId == null ? null : (await api.retrieveWorkingOrder(id)).expectedEdit;
      if (!current()) return;
      await api.abandonWorkingOrder(id, expectedEdit);
      if (current()) clear();
    } catch (error) {
      if (!current()) return;
      if ((error as { code?: string })?.code === "ticket.already_fired") {
        this.options.replaceBasket(() => this.onRetrieveOrder(event));
        return;
      }
      refused = true;
      this.options.say(discardError(error));
    }
    if (!current()) return;
    const refresh = this.options.counterListRefresh.heldGeneration + 1;
    try {
      await this.options.counterListRefresh.refreshHeldOrders();
    } catch {
      if (
        current() &&
        refresh === this.options.counterListRefresh.heldGeneration &&
        this.options.errorKey() === undefined
      )
        this.options.say("refresh.held");
      return;
    }
    if (!current()) return;
    if (refused && !this.options.heldOrders().some((order) => order.id === id))
      this.options.say("held.stale");
  }
}
