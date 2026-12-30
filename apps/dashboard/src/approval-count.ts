import { html, nothing, type ReactiveControllerHost } from "lit";
import type { DashboardApi } from "./api/client.js";
import { DashboardQueries } from "./api/query-controller.js";
import { diag } from "./diagnostics.js";
import { codeOf } from "./i18n/codes.js";
import { fill } from "./i18n/t.js";

export class ApprovalCount {
  readonly #queries: DashboardQueries;
  #count = 0;

  constructor(
    private readonly host: ReactiveControllerHost,
    api: () => DashboardApi,
  ) {
    this.#queries = new DashboardQueries(host, api, (error) => {
      this.#show(0);
      diag.record("warn", "approvals.count_failed", { code: codeOf(error) });
    });
  }

  #show(count: number): void {
    if (count === this.#count) return;
    this.#count = count;
    this.host.requestUpdate();
  }

  watch(permitted: boolean): void {
    this.#queries.release("getApprovalCount");
    this.#show(0);
    if (!permitted) return;
    void this.#queries
      .watch("getApprovalCount", [], ({ count }) => this.#show(count), { passive: true })
      .catch(() => undefined);
  }

  label(show: boolean, label: string, fallback: string | typeof nothing = nothing) {
    return show && this.#count > 0
      ? fill("nav.approval_count", { label, n: String(this.#count) })
      : fallback;
  }

  badge(show: boolean) {
    return show && this.#count > 0
      ? html`<wt-count-badge tone="warning" .count=${this.#count}></wt-count-badge>`
      : nothing;
  }
}
