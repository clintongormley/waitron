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

/** One list on Check card payments: its rows, why its last read failed, a live watch and reads on
 * request. A requested read's answer is dropped once a newer answer has been asked for or shown. */
export class CheckListRead<
  N extends CheckListQuery = CheckListQuery,
> implements ReactiveController {
  /** Null until the list's first answer. */
  rows: Awaited<ReturnType<DashboardApi[N]>> | null = null;
  failure: { error: unknown } | null = null;
  #read = 0;
  readonly #query: DashboardQueries;

  constructor(
    private readonly host: LitElement,
    private readonly api: () => DashboardApi,
    readonly name: N,
  ) {
    this.#query = new DashboardQueries(host, api, (error) => this.#fail(error));
    host.addController(this);
  }

  get unreachable(): boolean {
    return isUnreachableReadError(this.failure?.error);
  }

  hostDisconnected(): void {
    this.#read++;
  }

  watch(options?: { passive: boolean }): void {
    void this.#query
      .watch(
        this.name,
        [] as unknown as Parameters<DashboardApi[N]>,
        (rows) => {
          this.#read++;
          this.#show(rows);
        },
        options,
      )
      .catch(() => undefined);
  }

  /** Never rejects: a failed read is kept in `failure`. */
  async load(background: boolean): Promise<void> {
    const read = ++this.#read;
    const current = () => read === this.#read && this.host.isConnected;
    const api = this.api();
    const client = background ? (api.background ?? api) : api;
    try {
      const rows = (await client[this.name]()) as Awaited<ReturnType<DashboardApi[N]>>;
      if (current()) this.#show(rows);
    } catch (error) {
      if (current()) this.#fail(error);
    }
  }

  #show(rows: Awaited<ReturnType<DashboardApi[N]>>): void {
    this.rows = rows;
    this.failure = null;
    this.host.requestUpdate();
  }

  #fail(error: unknown): void {
    this.failure = { error };
    this.host.requestUpdate();
  }
}
