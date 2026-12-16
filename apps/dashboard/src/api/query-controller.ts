import type { ReactiveControllerHost } from "lit";
import { QueryController } from "@waitron/dashboard-kit";
import type { DashboardApi } from "./client.js";
import { dashboardQuery, type DashboardQueryName } from "./live-queries.js";

/** Bind API query snapshots to a view's data fields. Editing drafts remain owned by the view. */
export class DashboardQueries {
  readonly #queries: QueryController;
  readonly #initialized = new Set<DashboardQueryName>();

  /** `passive` sends even the first read through the background client: a read no person asked for. */
  #client(name: DashboardQueryName, passive = false): DashboardApi {
    const api = this.api();
    const client = passive || this.#initialized.has(name) ? (api.background ?? api) : api;
    this.#initialized.add(name);
    return client;
  }

  constructor(
    host: ReactiveControllerHost,
    private readonly api: () => DashboardApi,
    error: (error: unknown) => void,
    recovered?: (error: unknown) => void,
  ) {
    this.#queries = new QueryController(host, () => this.api().liveData, error, recovered);
  }

  failing(name: DashboardQueryName): boolean {
    return this.#queries.failing(name);
  }

  failure(name: DashboardQueryName): { error: unknown } | undefined {
    return this.#queries.failure(name);
  }

  /** The failure of one of the queries watched here, while any is failing. */
  get anyFailure(): { error: unknown } | undefined {
    for (const name of this.#initialized) {
      const failure = this.failure(name);
      if (failure) return failure;
    }
    return undefined;
  }

  settled(name: DashboardQueryName): Promise<void> {
    return this.#queries.settled(name);
  }

  release(name: DashboardQueryName): void {
    this.#queries.release(name);
  }

  watch<N extends DashboardQueryName>(
    name: N,
    args: Parameters<DashboardApi[N]>,
    apply: (value: Awaited<ReturnType<DashboardApi[N]>>) => void | Promise<void>,
    options: { passive?: boolean } = {},
  ): Promise<void> {
    return this.#queries.watch(
      name,
      dashboardQuery(this.#client(name, options.passive), name, args),
      apply,
    );
  }

  /** `watch`, with each read sent through `send`, which may wrap its answer. */
  watchSent<N extends DashboardQueryName, T>(
    name: N,
    args: Parameters<DashboardApi[N]>,
    send: (read: () => Promise<Awaited<ReturnType<DashboardApi[N]>>>) => Promise<T>,
    apply: (value: T) => void,
    options: { passive?: boolean; scope?: string } = {},
  ): Promise<void> {
    const query = dashboardQuery(this.#client(name, options.passive), name, args);
    const key = options.scope === undefined ? query.key : `${options.scope}:${query.key}`;
    return this.#queries.watch(
      name,
      { ...query, key: `sent:${key}`, read: () => send(query.read) },
      apply,
    );
  }
}
