import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { LastOrdersState } from "@waitron/shared";
import type { MenuStateAnswer } from "../api/menu-api.js";
import type { ReadOptions } from "../api/till-request.js";
import { LastOrders } from "./last-orders.js";
import { menuServiceChanged } from "./menu-state-poll.js";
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
}

const polled = new Map<
  string,
  { service: MenuStateAnswer["service"]; setupRevision: string | undefined }
>();
const pollListeners = new Set<(zoneId: string) => void>();
const heldFor = new WeakMap<WorkingOrderStore, LastOrders>();
const remarkFor = new WeakMap<WorkingOrderStore, () => void>();

/** The last orders a shown screen holds for this New order or basket, which mark its stopped
 * dishes; `remark` marks them again when a later read arrives, since nothing else changes then. */
export function lastOrdersOf(
  store: WorkingOrderStore,
  remark?: () => void,
): LastOrders | undefined {
  if (remark !== undefined) remarkFor.set(store, remark);
  return heldFor.get(store);
}

/** Called with each menu-state poll's answer: a zone whose service or setup moved since its last
 * poll has every screen showing it read its last orders again. */
export function noteLastOrdersPoll(
  zoneId: string,
  service: MenuStateAnswer["service"],
  setupRevision: string | undefined,
): void {
  const before = polled.get(zoneId);
  polled.set(zoneId, { service, setupRevision });
  if (
    before !== undefined &&
    (menuServiceChanged(service, before.service) || setupRevision !== before.setupRevision)
  )
    for (const listener of pollListeners) listener(zoneId);
}

/**
 * Holds the last orders of the order a screen shows. It reads them when the order opens, when its
 * zone's poll reports a moved service or setup, after its first dish is added and after a send:
 * an order the table has begun may let it order from a period that has ended.
 */
export class LastOrdersRead implements ReactiveController {
  state?: LastOrders;
  #key?: string;
  #zoneId?: string;
  #store?: WorkingOrderStore;
  #read?: AbortController;
  readonly #onPoll = (zoneId: string) => {
    if (zoneId === this.#zoneId && this.target().store?.sending !== true) void this.#fetch();
  };

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly target: () => LastOrdersTarget,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    pollListeners.add(this.#onPoll);
  }

  hostDisconnected(): void {
    pollListeners.delete(this.#onPoll);
    this.#hold(undefined);
    this.#read?.abort();
    this.#read = undefined;
    this.#key = undefined;
  }

  hostUpdated(): void {
    const { zoneId, billId, store } = this.target();
    if ((store ?? undefined) !== this.#store) this.#hold(this.state, store ?? undefined);
    const sending = store?.sending === true;
    const key = [zoneId, billId ?? "", (store?.lineCount ?? 0) > 0, sending].join("|");
    if (key === this.#key) return;
    this.#key = key;
    if (zoneId !== this.#zoneId) {
      this.#zoneId = zoneId;
      this.#read?.abort();
      this.#read = undefined;
      if (this.state !== undefined) {
        this.#hold(undefined);
        this.host.requestUpdate();
      }
    }
    if (zoneId !== "" && !sending) void this.#fetch();
  }

  #hold(state: LastOrders | undefined, store = this.#store): void {
    if (this.#store !== undefined && heldFor.get(this.#store) === this.state)
      heldFor.delete(this.#store);
    this.#store = store;
    this.state = state;
    if (store !== undefined && state !== undefined) heldFor.set(store, state);
  }

  async #fetch(): Promise<void> {
    const { api, zoneId, billId } = this.target();
    if (api === undefined || zoneId === "") return;
    this.#read?.abort();
    const read = new AbortController();
    this.#read = read;
    try {
      const answer = await api.lastOrders(zoneId, billId, { signal: read.signal });
      if (this.#read !== read) return;
      this.#hold(LastOrders.read(answer));
      if (this.#store !== undefined) remarkFor.get(this.#store)?.();
      this.host.requestUpdate();
    } catch {
      // A failed read keeps the last answer: its stops are instants, still right as time passes.
    } finally {
      if (this.#read === read) this.#read = undefined;
    }
  }
}
