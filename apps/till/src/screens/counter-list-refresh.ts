import { html, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import type { ReadOptions } from "../api/till-request.js";
import type { StringKey } from "../i18n/strings.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import type { RefreshList, RefreshRetry } from "../state/till-app-types.js";
import { renderRefreshNotice } from "./counter-refresh-notice.js";

const NO_REFRESH_RETRIES: Partial<Record<RefreshList, RefreshRetry>> = Object.freeze({});

const REFRESH_RETRY_SECONDS = [5, 10, 30] as const;

export const AFTER_SALE_READS: readonly (readonly [RefreshList, StringKey])[] = [
  // A just-paid retrieved order must drop off the held list.
  ["held", "refresh.held_after_sale"],
  ["waiting", "refresh.waiting_after_sale"],
];

/** A list's after-write message, as the one notice that names both lists says it. */
const BOTH_AFTER: Partial<Record<StringKey, StringKey>> = {
  "refresh.held_after_park": "refresh.both_after_park",
  "refresh.held_after_sale": "refresh.both_after_sale",
  "refresh.held_after_move": "refresh.both_after_bill_move",
  "refresh.waiting_after_sale": "refresh.both_after_sale",
  "refresh.waiting_after_place": "refresh.both_after_place",
  "refresh.waiting_after_hand_over": "refresh.both_after_hand_over",
  "refresh.waiting_after_move": "refresh.both_after_dishes_move",
};

/** Both lists failed: one notice, naming the held list's write if it had one, else the waiting list's. */
function bothRetry(held: RefreshRetry, waiting: RefreshRetry): RefreshRetry {
  return {
    messageKey: BOTH_AFTER[held.messageKey] ?? BOTH_AFTER[waiting.messageKey] ?? "refresh.both",
    failures: Math.min(held.failures, waiting.failures),
    secondsLeft: Math.min(held.secondsLeft, waiting.secondsLeft),
    inFlight: held.inFlight || waiting.inFlight,
  };
}

interface CounterListRefreshCallbacks {
  api(): Pick<TillApi, "listCounterWaiting" | "listWorkingOrders">;
  operatorSession(): number;
  installWaiting(waiting: CounterWaitingOrder[]): void;
  installHeld(held: HeldOrderSummary[]): void;
  requestUpdate(): void;
}

export class CounterListRefresh {
  #refreshRetries: Partial<Record<RefreshList, RefreshRetry>> = NO_REFRESH_RETRIES;
  // Returning to the Counter can start a second read before the first one answers.
  #waitingWrite?: { messageKey: StringKey };
  #refreshTimers = new Map<RefreshList, ReturnType<typeof setTimeout>>();
  readonly #counterListsAnswered = new Set<RefreshList>();
  #refreshGeneration: Record<RefreshList, number> = {
    held: 0,
    waiting: 0,
  };

  constructor(private readonly callbacks: CounterListRefreshCallbacks) {}

  get heldGeneration(): number {
    return this.#refreshGeneration.held;
  }

  /** Both lists have answered since the last {@link abandonListRefreshes}. */
  get ordersRead(): boolean {
    return this.#counterListsAnswered.size === 2;
  }

  get parksRead(): boolean {
    return this.#counterListsAnswered.has("held");
  }

  get ordersReadFailed(): boolean {
    return this.#refreshRetries.held !== undefined || this.#refreshRetries.waiting !== undefined;
  }

  refreshInitialOrders(): Promise<void> {
    return this.#refreshOrders();
  }

  forFloor(counters: readonly unknown[] | undefined) {
    return counters?.length ? this.refreshOrders : this.#refreshParks;
  }

  readonly #refreshParks = () => this.refreshList("held", "refresh.held", TABLE_REQUEST_LIMIT_MS);

  readonly refreshOrders = (): Promise<void> => this.#refreshOrders(TABLE_REQUEST_LIMIT_MS);

  async #refreshOrders(limitMs?: number): Promise<void> {
    await Promise.all([
      this.refreshList("held", "refresh.held", limitMs),
      this.refreshList("waiting", "refresh.waiting", limitMs),
    ]);
  }

  async refreshAfterTransfer(replaced: () => boolean): Promise<void> {
    await this.refreshList("held", "refresh.held_after_move", TABLE_REQUEST_LIMIT_MS, replaced);
    if (!replaced())
      await this.refreshList("waiting", "refresh.waiting", TABLE_REQUEST_LIMIT_MS, replaced);
  }

  refreshHeldOrders(): Promise<void> {
    return this.refreshList("held");
  }

  /** Never throws: a failure is said in the list's own retry notice. */
  refreshWaiting(): Promise<void> {
    return this.refreshList("waiting", "refresh.waiting");
  }

  /** Never throws: a failure is said in the list's own retry notice. */
  refreshAfterWrite(list: RefreshList, messageKey: StringKey): Promise<void> {
    if (list === "waiting" && messageKey !== "refresh.waiting") this.#waitingWrite = { messageKey };
    return this.refreshList(list, messageKey, TABLE_REQUEST_LIMIT_MS);
  }

  /**
   * The held list's {@link refreshAfterWrite}, read again while a newer read started meanwhile
   * overtook it, so the rows installed when it returns come from a read made after the write,
   * unless the last of its reads failed or `stop` says to give up.
   */
  async refreshHeldUntilNewest(stop: () => boolean): Promise<void> {
    let request: number;
    do {
      request = this.#refreshGeneration.held + 1;
      await this.refreshAfterWrite("held", "refresh.held");
    } while (request !== this.#refreshGeneration.held && !stop());
  }

  /**
   * The lists a counter write changed, read in turn after its result is shown. The write's busy
   * flag is already cleared, so a read that never answers cannot hold the basket.
   */
  async refreshListsAfterWrite(
    session: number,
    reads: readonly (readonly [RefreshList, StringKey])[],
  ): Promise<void> {
    for (const [list, messageKey] of reads) {
      if (session !== this.callbacks.operatorSession()) return;
      await this.refreshAfterWrite(list, messageKey);
    }
  }

  /**
   * Only the newest refresh of a list may install the list's rows (`heldOrders`,
   * `counterWaiting`) or start, change or end its retry, and
   * {@link abandonListRefreshes} makes every earlier request stale. Without a `messageKey`
   * a failure is also thrown to the caller. A read still out after `limitMs` is cancelled and fails
   * like any other failed read.
   */
  async refreshList(
    list: RefreshList,
    messageKey?: StringKey,
    limitMs?: number,
    replaced: () => boolean = () => false,
  ): Promise<void> {
    const write = list === "waiting" ? this.#waitingWrite : undefined;
    if (write && messageKey === "refresh.waiting") messageKey = write.messageKey;
    const request = ++this.#refreshGeneration[list];
    const limit = limitMs === undefined ? undefined : limited(limitMs);
    const options: [] | [ReadOptions] = limit === undefined ? [] : [{ signal: limit.signal }];
    let install: () => void;
    try {
      install = await this.#loadList(list, ...options);
    } catch (error) {
      if (replaced()) return;
      // Polls can overtake every timeout while the box is silent. The first timeout
      // still belongs to this write until a newer write, a successful read or sign-out.
      const unansweredWrite =
        write &&
        write === this.#waitingWrite &&
        limit?.signal.aborted &&
        this.#refreshRetries[list]?.messageKey !== write.messageKey;
      if (request === this.#refreshGeneration[list] || unansweredWrite)
        this.#onRefreshFailed(list, messageKey);
      if (messageKey === undefined) throw error;
      return;
    } finally {
      limit?.done();
    }
    if (request !== this.#refreshGeneration[list] || replaced()) return;
    if (list === "waiting") this.#waitingWrite = undefined;
    this.#counterListsAnswered.add(list);
    install();
    this.#endRefreshRetry(list);
  }

  async #loadList(list: RefreshList, ...options: [] | [ReadOptions]): Promise<() => void> {
    const api = this.callbacks.api();
    if (list === "waiting") {
      const waiting = await api.listCounterWaiting(...options);
      return () => this.callbacks.installWaiting(waiting);
    }
    const rows = await api.listWorkingOrders(...options);
    return () => this.callbacks.installHeld(rows);
  }

  /**
   * One loop per list. A failure while it counts down at most updates what the message says
   * succeeded. A failure while its attempt is in flight counts as that attempt's failure, whether it
   * is the attempt's own or a newer request's, which supersedes the attempt.
   */
  #onRefreshFailed(list: RefreshList, messageKey: StringKey | undefined): void {
    const pending = this.#refreshRetries[list];
    if (pending === undefined) {
      if (messageKey === undefined) return;
      this.#setRefreshRetry(list, {
        messageKey,
        failures: 0,
        secondsLeft: REFRESH_RETRY_SECONDS[0],
        inFlight: false,
      });
    } else if (!pending.inFlight) {
      if (messageKey !== undefined) this.#setRefreshRetry(list, { ...pending, messageKey });
      return;
    } else {
      const failures = pending.failures + 1;
      this.#setRefreshRetry(list, {
        messageKey: messageKey ?? pending.messageKey,
        failures,
        inFlight: false,
        secondsLeft: REFRESH_RETRY_SECONDS[Math.min(failures, REFRESH_RETRY_SECONDS.length - 1)]!,
      });
    }
    this.#armRefreshTick(list);
  }

  #setRefreshRetry(list: RefreshList, retry: RefreshRetry | undefined): void {
    const next = { ...this.#refreshRetries };
    if (retry === undefined) delete next[list];
    else next[list] = retry;
    this.#refreshRetries = next;
    this.callbacks.requestUpdate();
  }

  #armRefreshTick(list: RefreshList): void {
    clearTimeout(this.#refreshTimers.get(list));
    this.#refreshTimers.set(
      list,
      setTimeout(() => this.#onRefreshTick(list), 1000),
    );
  }

  #onRefreshTick(list: RefreshList): void {
    const retry = this.#refreshRetries[list];
    if (retry === undefined) return;
    if (retry.secondsLeft > 1) {
      this.#setRefreshRetry(list, { ...retry, secondsLeft: retry.secondsLeft - 1 });
      this.#armRefreshTick(list);
      return;
    }
    void this.#retryRefresh(list);
  }

  /** Called by the countdown and by "Try again"; an attempt already in flight is not doubled. */
  async #retryRefresh(list: RefreshList): Promise<void> {
    const retry = this.#refreshRetries[list];
    if (retry === undefined || retry.inFlight) return;
    clearTimeout(this.#refreshTimers.get(list));
    this.#setRefreshRetry(list, { ...retry, inFlight: true });
    await this.refreshList(
      list,
      list === "waiting" ? "refresh.waiting" : retry.messageKey,
      TABLE_REQUEST_LIMIT_MS,
    );
  }

  #endRefreshRetry(list: RefreshList): void {
    clearTimeout(this.#refreshTimers.get(list));
    this.#refreshTimers.delete(list);
    if (this.#refreshRetries[list] !== undefined) this.#setRefreshRetry(list, undefined);
  }

  abandonListRefreshes(): void {
    this.#refreshGeneration.held++;
    this.#refreshGeneration.waiting++;
    this.#waitingWrite = undefined;
    this.#counterListsAnswered.clear();
    for (const timer of this.#refreshTimers.values()) clearTimeout(timer);
    this.#refreshTimers.clear();
    if (this.#refreshRetries === NO_REFRESH_RETRIES) return;
    this.#refreshRetries = NO_REFRESH_RETRIES;
    this.callbacks.requestUpdate();
  }

  /** Retries every list whose refresh is waiting to try again. */
  async retryPending(): Promise<void> {
    const lists = Object.keys(this.#refreshRetries) as RefreshList[];
    await Promise.all(lists.map((list) => this.#retryRefresh(list)));
  }

  /**
   * `hidden` keeps the retries running but says nothing, while a notice says no box answers. When
   * both lists are retrying, the first status region names both and the second stays empty.
   */
  renderRefreshNotices(hidden = false): TemplateResult {
    const held = hidden ? undefined : this.#refreshRetries.held;
    const waiting = hidden ? undefined : this.#refreshRetries.waiting;
    const both = held !== undefined && waiting !== undefined;
    return html`${renderRefreshNotice(
      both ? "both" : "held",
      both ? bothRetry(held, waiting) : held,
      () => (both ? this.retryPending() : this.#retryRefresh("held")),
    )}
    ${renderRefreshNotice("waiting", both ? undefined : waiting, () => this.#retryRefresh("waiting"))}`;
  }
}
