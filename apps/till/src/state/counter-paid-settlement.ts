import type { LitElement, ReactiveController } from "lit";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import { fill, t } from "../i18n/t.js";
import type { CounterPaidCard } from "../widgets/items-paid.js";
import { watchCounterOrders } from "./counter-ready.js";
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
  scope(): unknown;
  refreshWaiting(): Promise<void>;
  readSource(id: string): Promise<Remaining>;
  live(): TillLiveConnection | undefined;
  handOver(id: string): Promise<boolean | undefined>;
}

interface Visit {
  document: SettlementDocument;
  id: string;
  number: number;
  sourceNumber?: number;
  collected: boolean;
  sawWaiting: boolean;
  scope?: unknown;
  refusing: boolean;
  read: number;
  remaining?: Remaining;
}

export class CounterPaidSettlement implements ReactiveController {
  #visit?: Visit;
  #live?: TillLiveConnection;
  #watch?: { stop(): void };
  #source?: { id: string; visit: number; number: number; dishes: PaidDishes };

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
    const source = this.actions.waiting().find((row) => row.id === (document.returnTo ?? id));
    if (document.returnTo !== undefined && document.items !== undefined)
      this.#source = { id: document.returnTo, visit, number, dishes: document.items.dishes };
    this.#visit = {
      document,
      id,
      number,
      read: 0,
      refusing: false,
      sawWaiting: false,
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
    this.#visit = undefined;
  }

  async #refresh(visit: Visit): Promise<void> {
    const read = ++visit.read;
    const source = visit.document.returnTo;
    const previous = this.actions.waiting();
    const scope = this.actions.scope();
    const [remaining] = await Promise.all([
      source === undefined ? { due: null, lines: [] } : this.actions.readSource(source),
      this.actions.refreshWaiting(),
    ]);
    if (visit !== this.#visit || visit.document !== this.actions.document() || read !== visit.read)
      return;
    visit.remaining = remaining;
    const waiting = this.actions.waiting();
    visit.sourceNumber ??= waiting.find((row) => row.id === source)?.orderNumber;
    const paid = waiting.find((row) => row.id === visit.id);
    visit.collected ||=
      paid?.collectedAt != null ||
      (paid === undefined &&
        visit.sawWaiting &&
        scope === visit.scope &&
        scope === this.actions.scope() &&
        waiting !== previous);
    visit.sawWaiting = paid?.status === "settled";
    visit.scope = scope;
    this.host.requestUpdate();
  }

  async #handOver(visit: Visit) {
    const collected = await this.actions.handOver(visit.id);
    if (
      collected === undefined ||
      visit !== this.#visit ||
      visit.document !== this.actions.document()
    )
      return;
    visit.collected ||= collected;
    visit.refusing = !visit.collected;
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
      refuseHandOver: visit.refusing,
      handOver: waiting?.canHandOver === true ? () => void this.#handOver(visit) : undefined,
      remaining: visit.remaining,
      retry: () => void this.#refresh(visit),
    };
  }
}
