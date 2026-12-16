import type { LitElement, ReactiveController } from "lit";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";

type CheckListQuery =
  | "listStuckBillPayments"
  | "listStuckBillRefunds"
  | "listStuckTenderRefunds"
  | "listHeldPayments"
  | "listAbandonedRefunds";

type Rows<N extends CheckListQuery> = Awaited<ReturnType<DashboardApi[N]>>;

interface FailedRead {
  number: number;
  error: unknown;
}

/** The number of the last read sent. One count for every `CheckListRead`, so reads shared through
 * one `LiveData` compare. */
let lastSent = 0;

/** One list on Check card payments: its rows, why its last read failed, a live watch and reads on
 * request. Every read is numbered as it is sent, and its answer or failure is dropped if it was sent
 * before the read whose rows are shown, or before the host last left the page. */
export class CheckListRead<
  N extends CheckListQuery = CheckListQuery,
> implements ReactiveController {
  /** Null until the list's first answer. */
  rows: Rows<N> | null = null;
  failure: { error: unknown } | null = null;
  /** The earliest read whose answer still counts. */
  #oldest = 0;
  readonly #requested = new Set<Promise<unknown>>();
  readonly #query: DashboardQueries;

  constructor(
    private readonly host: LitElement,
    private readonly api: () => DashboardApi,
    readonly name: N,
  ) {
    this.#query = new DashboardQueries(host, api, (failed) => this.#fail(failed as FailedRead));
    host.addController(this);
  }

  get unreachable(): boolean {
    return isUnreachableReadError(this.failure?.error);
  }

  /** Whether a read asked for by `load` since the host last left the page is still out. */
  get loading(): boolean {
    return this.#requested.size > 0;
  }

  hostDisconnected(): void {
    this.#oldest = lastSent + 1;
    this.#requested.clear();
  }

  watch(options?: { passive: boolean }): void {
    void this.#query
      .watchSent(
        this.name,
        [] as unknown as Parameters<DashboardApi[N]>,
        (read) => this.#send(read),
        (answer) => this.#show(answer),
        options,
      )
      .catch(() => undefined);
  }

  /** Never rejects: a failed read is kept in `failure`. */
  async load(background: boolean): Promise<void> {
    const api = this.api();
    const client = background ? (api.background ?? api) : api;
    const answer = this.#send(() => client[this.name]() as Promise<Rows<N>>);
    this.#requested.add(answer);
    this.host.requestUpdate();
    try {
      this.#show(await answer);
    } catch (failed) {
      this.#fail(failed as FailedRead);
    }
    this.#requested.delete(answer);
    this.host.requestUpdate();
  }

  /** `load(false)`, settling only once `loading` is false: the shared Try again stops looking busy
   * when the promise it was given settles, even while `retrying` is true. */
  async retry(): Promise<void> {
    await this.load(false);
    while (this.loading) await Promise.allSettled(this.#requested);
  }

  async #send(read: () => Promise<Rows<N>>): Promise<{ number: number; rows: Rows<N> }> {
    const number = ++lastSent;
    try {
      return { number, rows: await read() };
    } catch (error) {
      throw { number, error } satisfies FailedRead;
    }
  }

  #show({ number, rows }: { number: number; rows: Rows<N> }): void {
    if (number < this.#oldest) return;
    this.#oldest = number;
    this.rows = rows;
    this.failure = null;
    this.host.requestUpdate();
  }

  #fail({ number, error }: FailedRead): void {
    if (number < this.#oldest) return;
    this.failure = { error };
    this.host.requestUpdate();
  }
}
