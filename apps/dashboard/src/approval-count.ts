import { html, nothing, type ReactiveControllerHost } from "lit";
import type { DashboardApi } from "./api/client.js";
import { QueryController, type ResourceQuery } from "@waitron/dashboard-kit";
import { dashboardQuery } from "./api/live-queries.js";
import { diag } from "./diagnostics.js";
import { codeOf } from "./i18n/codes.js";
import { fill } from "./i18n/t.js";

export class MenuCount {
  readonly #queries: QueryController;
  readonly #approvalQuery: () => ResourceQuery<{ count: number }>;
  #count = 0;
  #permitted = false;
  readonly #offline = () => this.#observe(false);
  readonly #online = () => this.#observe(this.#permitted);

  constructor(
    private readonly host: ReactiveControllerHost,
    api: () => DashboardApi,
    private readonly bookings?: () => ResourceQuery<{ count: number }> | undefined,
  ) {
    this.#approvalQuery = () => dashboardQuery(api().background ?? api(), "getApprovalCount", []);
    host.addController(this);
    this.#queries = new QueryController(
      host,
      () => api().liveData,
      (error) => {
        this.#show(0);
        diag.record("warn", this.bookings ? "bookings.count_failed" : "approvals.count_failed", {
          code: codeOf(error),
        });
      },
    );
  }

  hostConnected(): void {
    window.addEventListener("offline", this.#offline);
    window.addEventListener("online", this.#online);
  }

  hostDisconnected(): void {
    window.removeEventListener("offline", this.#offline);
    window.removeEventListener("online", this.#online);
  }

  #show(count: number): void {
    if (count === this.#count) return;
    this.#count = count;
    this.host.requestUpdate();
  }

  watch(permitted: boolean, changedIdentity = false): void {
    if (permitted && this.#permitted && !changedIdentity && !this.#queries.failing("count")) return;
    this.#permitted = permitted;
    this.#observe(permitted && navigator.onLine);
  }

  #observe(enabled: boolean): void {
    this.#queries.release("count");
    this.#show(0);
    if (!enabled) return;
    const query = this.bookings ? this.bookings() : this.#approvalQuery();
    if (!query) return;
    void this.#queries
      .watch("count", query, ({ count }) => this.#show(count))
      .catch(() => undefined);
  }

  label(show: boolean, label: string, fallback: string | typeof nothing = nothing) {
    return show && this.#count > 0
      ? this.bookings
        ? label + " " + this.#count
        : fill("nav.approval_count", { label, n: String(this.#count) })
      : fallback;
  }

  badge(show: boolean) {
    return show && this.#count > 0
      ? html`<wt-count-badge tone="warning" .count=${this.#count}></wt-count-badge>`
      : nothing;
  }
}
