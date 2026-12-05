import type { LitElement, ReactiveController } from "lit";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import type { CounterPaidCard } from "../widgets/items-paid.js";
import type { HandOverRefusal } from "./counter-hand-over.js";
import { COUNTER_REFRESH_INTERVAL_MS, watchCounterOrders } from "./counter-ready.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import type { PaidDishes, PaidItems, readItemsSource } from "./items-paid.js";
import type { SettlementDocument } from "./till-app-types.js";

type Remaining = Awaited<ReturnType<typeof readItemsSource>>;

export const orderLabelFor = (number: number): string =>
  fill(t("find_page.order_number"), { number: String(number) });

export interface CounterPaidView extends CounterPaidCard {
  items: PaidItems;
  remaining: Remaining | undefined;
  retry: () => void;
}

interface CounterPaidActions {
  document(): SettlementDocument | null;
  waiting(): CounterWaitingOrder[];
  refreshWaiting(): Promise<void>;
  readSource(id: string): Promise<Remaining>;
  readPaidBalance(id: string, signal: AbortSignal): Promise<BillBalance>;
  live(): TillLiveConnection | undefined;
  handOver(id: string): Promise<true | HandOverRefusal | undefined>;
}

interface Visit {
  document: SettlementDocument;
  id: string;
  number: number;
  sourceNumber?: number;
  collected: boolean;
  handOverError?: HandOverRefusal;
  read: number;
  remaining?: Remaining;
  addedLines?: ReadonlySet<string>;
  paidRead?: AbortController;
  paidListed?: boolean;
  paidRetryAt?: number;
}

export class CounterPaidSettlement implements ReactiveController {
  #visit?: Visit;
  #live?: TillLiveConnection;
  #watch?: { stop(): void };
  #source?: { id: string; visit: number; number: number; dishes: PaidDishes };
  #paidRetry?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly host: LitElement,
    private readonly actions: CounterPaidActions,
  ) {
    host.addController(this);
  }

  follows(id: string, visit: number): boolean {
    return this.#source?.id === id && this.#source.visit === visit;
  }

  split(id: string, visit: number) {
    return this.follows(id, visit) ? this.#source : undefined;
  }

  open(document: SettlementDocument, id: string, number: number, visit: number): void {
    this.#stopPaidCheck();
    const source = this.actions.waiting().find((row) => row.id === (document.returnTo ?? id));
    if (document.returnTo !== undefined && document.items !== undefined)
      this.#source = { id: document.returnTo, visit, number, dishes: document.items.dishes };
    this.#visit = {
      document,
      id,
      number,
      read: 0,
      sourceNumber: source?.orderNumber,
      collected: source?.collectedAt != null,
    };
    void this.#refresh(this.#visit);
  }

  hostUpdated(): void {
    const visit = this.#visit;
    if (visit === undefined) return;
    if (visit.document !== this.actions.document()) return this.hostDisconnected();
    const live = this.actions.live();
    if (this.#watch !== undefined && this.#live === live) return;
    this.#watch?.stop();
    this.#live = live;
    this.#watch = watchCounterOrders(live, () => void this.#refresh(visit));
  }

  hostDisconnected(): void {
    this.#watch?.stop();
    this.#watch = undefined;
    this.#stopPaidCheck();
    this.#visit = undefined;
  }

  async #refresh(visit: Visit): Promise<void> {
    const read = ++visit.read;
    const source = visit.document.returnTo;
    const [remaining] = await Promise.all([
      source === undefined ? { due: null, lines: [] } : this.actions.readSource(source),
      this.actions.refreshWaiting(),
    ]);
    if (visit !== this.#visit || visit.document !== this.actions.document() || read !== visit.read)
      return;
    if (visit.remaining && remaining) {
      const previous = new Set(visit.remaining.lines.map(({ id }) => id));
      const added = remaining.lines.filter(({ id }) => !previous.has(id));
      if (added.length > 0) visit.addedLines = new Set(added.map(({ id }) => id));
    }
    visit.remaining = remaining;
    const waiting = this.actions.waiting();
    visit.sourceNumber ??= waiting.find((row) => row.id === source)?.orderNumber;
    const paid = waiting.find((row) => row.id === visit.id);
    visit.collected ||= paid?.collectedAt != null;
    this.host.requestUpdate();
    const disappeared = visit.paidListed === true && paid === undefined;
    visit.paidListed = paid !== undefined;
    // Waiting omits settled orders already collected or without a kitchen ticket.
    this.#checkIfMissing(visit, disappeared);
  }

  #stopPaidCheck(): void {
    clearTimeout(this.#paidRetry);
    this.#paidRetry = undefined;
    this.#visit?.paidRead?.abort();
  }

  #checkIfMissing(visit: Visit, immediate = false): void {
    if (visit.paidListed || visit.collected || visit.paidRead !== undefined) return;
    const delay = (visit.paidRetryAt ?? 0) - performance.now();
    if (!immediate && delay > 0) {
      this.#paidRetry ??= setTimeout(() => {
        this.#paidRetry = undefined;
        if (visit === this.#visit && visit.document === this.actions.document())
          this.#checkIfMissing(visit);
      }, delay);
      return;
    }
    this.#stopPaidCheck();
    void this.#checkPaidHandOver(visit);
  }

  async #checkPaidHandOver(visit: Visit): Promise<void> {
    const stop = new AbortController();
    visit.paidRead = stop;
    const limit = limited(TABLE_REQUEST_LIMIT_MS, stop.signal);
    try {
      const balance = await this.actions.readPaidBalance(visit.id, limit.signal);
      if (
        limit.signal.aborted ||
        visit !== this.#visit ||
        visit.document !== this.actions.document() ||
        balance.workingOrderId !== visit.id ||
        !balance.collectedAt
      )
        return;
      visit.collected = true;
      this.host.requestUpdate();
    } catch {
      // The next Counter refresh can check again while Paid stays usable.
    } finally {
      limit.done();
      visit.paidRetryAt = performance.now() + COUNTER_REFRESH_INTERVAL_MS;
      visit.paidRead = undefined;
    }
  }

  async #handOver(visit: Visit) {
    const collected = await this.actions.handOver(visit.id);
    if (
      collected === undefined ||
      visit !== this.#visit ||
      visit.document !== this.actions.document()
    )
      return;
    visit.collected ||= collected === true;
    visit.handOverError = collected === true ? undefined : collected;
    this.host.requestUpdate();
  }

  view(): CounterPaidView | undefined {
    const visit = this.#visit;
    if (visit === undefined || visit.document !== this.actions.document()) return;
    const items = visit.document.items;
    if (items === undefined) return;
    const waiting = this.actions.waiting().find((row) => row.id === visit.id);
    return {
      items,
      number: visit.number,
      sourceNumber: visit.sourceNumber,
      collected: visit.collected,
      handOverError: visit.handOverError,
      waitingForHandOver: waiting !== undefined,
      handOver: waiting?.canHandOver === true ? () => void this.#handOver(visit) : undefined,
      remaining: visit.remaining,
      addedLines: visit.addedLines,
      retry: () => void this.#refresh(visit),
    };
  }
}
