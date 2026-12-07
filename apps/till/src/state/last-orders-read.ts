import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { LastOrdersState } from "@waitron/shared";
import type { ReadOptions } from "../api/till-request.js";
import { LastOrders, type MenuStatePolled } from "./last-orders.js";
import type { WorkingOrderStore } from "./working-order.js";

export interface LastOrdersApi {
  lastOrders(
    zoneId: string,
    billId: string | undefined,
    options?: ReadOptions,
  ): Promise<LastOrdersState>;
}

/** The order a screen shows; `store` is its New order or basket. */
export interface LastOrdersTarget {
  api?: LastOrdersApi;
  zoneId: string;
  billId?: string;
  store?: WorkingOrderStore | null;
  /** No period is running, none ended earlier today and no menu is held, so nothing is read. */
  closed?: boolean;
}

/**
 * Holds the last orders of the order a screen shows, and puts them on its store, whose stopped
 * dishes they mark. It reads them when the order opens or its service opens (never while the screen
 * says it is `closed`), after its first dish is added and after a send (an order the table has
 * begun may let it order from a period that has ended), and at a poll of its zone that says the
 * service, setup or last orders moved, or that follows a failed read, or once the tablet's clock
 * and its steady clock disagree by over a minute. One timer fires at the
 * next moment a dish's mark or countdown changes, telling the store (`"last-orders"`).
 */
export class LastOrdersRead implements ReactiveController {
  /** The latest answer, with the zone and bill it was read for. */
  #answer?: { zoneId: string; billId?: string; state: LastOrders };
  #key?: string;
  #store?: WorkingOrderStore;
  #stopPolls?: () => void;
  #read?: AbortController;
  #due = false;
  #timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly target: () => LastOrdersTarget,
  ) {
    host.addController(this);
  }

  /** The answer for the order shown; for another bill of its zone only while this one's is read. */
  get state(): LastOrders | undefined {
    const { zoneId, billId } = this.target();
    const answer = this.#answer;
    if (answer?.zoneId !== zoneId) return undefined;
    return answer.billId === billId || this.#read !== undefined ? answer.state : undefined;
  }

  hostConnected(): void {
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.#read?.abort();
    this.#read = undefined;
    this.#answer = undefined;
    this.#key = undefined;
    this.#follow(undefined);
    this.#schedule();
  }

  hostUpdated(): void {
    const { zoneId, billId, store, closed = false } = this.target();
    this.#follow(store ?? undefined);
    const sending = store?.sending === true;
    const key = [zoneId, billId ?? "", (store?.lineCount ?? 0) > 0, sending, closed].join("|");
    if (key === this.#key) return;
    this.#key = key;
    this.#bind();
    if (zoneId === "") {
      this.#read?.abort();
      this.#read = undefined;
    } else if (!sending && !closed) void this.#fetch();
    this.#schedule();
  }

  #follow(store: WorkingOrderStore | undefined): void {
    if (store === this.#store) return;
    this.#stopPolls?.();
    this.#give(undefined);
    this.#store = store;
    this.#stopPolls = store?.on("menu-state", (polled) => {
      const { zoneId, moved } = polled as MenuStatePolled;
      const due = moved || this.#due || this.#answer?.state.drifted() === true;
      if (zoneId === this.target().zoneId && due && store.sending !== true) void this.#fetch();
    });
    this.#bind();
  }

  /** Gives the store the answer only when it was read for the order's zone and bill. */
  #bind(): void {
    const { zoneId, billId } = this.target();
    const answer = this.#answer;
    this.#give(answer?.zoneId === zoneId && answer.billId === billId ? answer.state : undefined);
  }

  #give(state: LastOrders | undefined): void {
    const store = this.#store;
    if (store === undefined || store.lastOrders === state) return;
    store.lastOrders = state;
    store.emit("last-orders");
  }

  /** Waits for the next moment a mark or countdown of the shown answer changes. */
  #schedule(from?: number): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const state = this.state;
    if (state === undefined) return;
    const next = state.nextChange(from ?? state.boxNow());
    if (next === undefined) return;
    this.#timer = setTimeout(
      () => {
        // Read before telling the listeners: a timer can wake just before a stop that passes while
        // they run, and planning from after it would skip that stop and set no timer to tell them.
        const at = state.boxNow();
        this.#store?.emit("last-orders");
        this.#schedule(at);
      },
      Math.max(0, next - state.boxNow()),
    );
  }

  async #fetch(): Promise<void> {
    const { api, zoneId, billId } = this.target();
    if (api === undefined || zoneId === "") return;
    this.#read?.abort();
    const read = new AbortController();
    this.#read = read;
    let answer: LastOrdersState | undefined;
    try {
      answer = await api.lastOrders(zoneId, billId, { signal: read.signal });
    } catch {
      // Read again at the zone's next poll; a failed read of the same bill keeps its answer, whose
      // stops are instants, still right as time passes.
    }
    if (this.#read !== read) return;
    this.#read = undefined;
    this.#due = answer === undefined;
    if (answer !== undefined) this.#answer = { zoneId, billId, state: LastOrders.read(answer) };
    this.#bind();
    this.#schedule();
    this.host.requestUpdate();
  }
}
