import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { panelReadFailure, tableNoMatches } from "@waitron/dashboard-kit";
import {
  baseStyles,
  pageTitleStyles,
  TableRequestController,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import { formatRecentMinute } from "@waitron/shared";
import type { DashboardApi } from "../api/client.js";
import type { ActivityPage, ActivityRow } from "../api/staff-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { currentLocale, pageRangeLabel, t } from "../i18n/t.js";
import { dashboardReadError } from "../widgets/dashboard-read-notice.js";
import { PanelRetry } from "./panel-retry.js";

@customElement("dashboard-activity-log-screen")
export class ActivityLogScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      p,
      wt-data-table::part(activity-detail) {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(activity-detail) {
        display: block;
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @state() private result?: ActivityPage;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => this.requestUpdate(),
  );
  readonly #pages = new TableRequestController<{ search: string }>(this, async (query, page) => {
    await this.#queries
      .watch(
        "listActivity",
        [{ ...query, locale: currentLocale(), page: String(page) }],
        (value) => {
          this.result = value;
          this.#pages.move(value.page);
        },
      )
      .catch(() => undefined);
  });
  readonly #retry = new PanelRetry(this, "wt-data-table", () => this.#pages.reload());
  override connectedCallback() {
    super.connectedCallback();
    this.#pages.setQuery({ search: "" });
  }
  override render() {
    const failure = this.#queries.failure("listActivity");
    const error = failure && panelReadFailure(dashboardReadError(failure.error));
    const time = (row: ActivityRow) => formatRecentMinute(row.at, currentLocale());
    const columns: DataTableColumn<ActivityRow>[] = [
      { key: "when", label: t("activity.when"), cell: time },
      { key: "who", label: t("activity.who"), cell: (row) => row.who },
      {
        key: "what",
        label: t("activity.what"),
        cell: (row) =>
          html`${row.sentence}${row.detail ? html`<span part="activity-detail">${row.detail}</span>` : nothing}`,
      },
    ];
    return html`<h1 tabindex="-1">${t("nav.activity_log")}</h1>
      <p>${t("activity.retention")}</p>
      <wt-data-table
        dense-rows
        aria-label=${t("nav.activity_log")}
        .columns=${columns}
        .rows=${this.result?.rows ?? []}
        .rowKey=${(row: ActivityRow) => row.id}
        .phoneRow=${(row: ActivityRow) => ({ title: row.sentence, detail: html`${row.detail ? html`<div>${row.detail}</div>` : nothing}${[row.who, time(row)].filter(Boolean).join(" · ")}` })}
        .serverPaging=${{ page: this.result?.page ?? 0, pageSize: 50, total: this.result?.total ?? 0 }}
        .pageRangeLabel=${pageRangeLabel}
        previousPageLabel=${t("table.previous_page")}
        nextPageLabel=${t("table.next_page")}
        @wt-page-change=${(event: CustomEvent<{ page: number }>) => this.#pages.move(event.detail.page)}
        .loading=${!this.result && !failure}
        .loadingMessage=${t("activity.loading")}
        .emptyMessage=${failure ? "" : tableNoMatches()}
        .readError=${error ? { ...error, retry: this.#retry.start } : undefined}
      ></wt-data-table>`;
  }
}
