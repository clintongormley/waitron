import type { TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import type { ReadOptions } from "../api/till-request.js";
import type { StringKey } from "../i18n/strings.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import type { RefreshList, RefreshRetry } from "../state/till-app-types.js";
import { renderRefreshNotice } from "./counter-refresh-notice.js";

const NO_REFRESH_RETRIES: Partial<Record<RefreshList, RefreshRetry>> = Object.freeze({});

const REFRESH_RETRY_SECONDS = [5, 10, 30] as const;

interface CounterListRefreshCallbacks {
  api(): Pick<TillApi, "listCounterWaiting" | "listWorkingOrders">;
  operatorSession(): number;
  installWaiting(waiting: CounterWaitingOrder[]): void;
  installHeld(held: HeldOrderSummary[]): void;
  requestUpdate(): void;
}

export class CounterListRefresh {
  #refreshRetries: Partial<Record<RefreshList, RefreshRetry>> = NO_REFRESH_RETRIES;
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

  get ordersAnswered(): boolean {
    return (
      this.#counterListsAnswered.size === 2 &&
      this.#refreshRetries.held === undefined &&
      this.#refreshRetries.waiting === undefined
    );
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
    return this.refreshList(list, messageKey, TABLE_REQUEST_LIMIT_MS);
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
    const request = ++this.#refreshGeneration[list];
    const limit = limitMs === undefined ? undefined : limited(limitMs);
    const options: [] | [ReadOptions] = limit === undefined ? [] : [{ signal: limit.signal }];
    let install: () => void;
    try {
      install = await this.#loadList(list, ...options);
    } catch (error) {
      if (replaced()) return;
      if (request === this.#refreshGeneration[list]) this.#onRefreshFailed(list, messageKey);
      if (messageKey === undefined) throw error;
      return;
    } finally {
      limit?.done();
    }
    if (request !== this.#refreshGeneration[list] || replaced()) return;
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

  /** Called by the countdown and by "Try now"; an attempt already in flight is not doubled. */
  async #retryRefresh(list: RefreshList): Promise<void> {
    const retry = this.#refreshRetries[list];
    if (retry === undefined || retry.inFlight) return;
    clearTimeout(this.#refreshTimers.get(list));
    this.#setRefreshRetry(list, { ...retry, inFlight: true });
    await this.refreshAfterWrite(list, retry.messageKey);
  }

  #endRefreshRetry(list: RefreshList): void {
    clearTimeout(this.#refreshTimers.get(list));
    this.#refreshTimers.delete(list);
    if (this.#refreshRetries[list] !== undefined) this.#setRefreshRetry(list, undefined);
  }

  abandonListRefreshes(): void {
    this.#refreshGeneration.held++;
    this.#refreshGeneration.waiting++;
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

  /** `hidden` keeps the list's retry running but says nothing, while a notice says no box answers. */
  renderRefreshNotice(list: RefreshList, hidden = false): TemplateResult {
    const retry = hidden ? undefined : this.#refreshRetries[list];
    return renderRefreshNotice(list, retry, () => this.#retryRefresh(list));
  }
}
