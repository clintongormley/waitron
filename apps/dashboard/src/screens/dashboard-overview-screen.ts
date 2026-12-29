import { focusAsHeading } from "@waitron/ui-core/heading-focus";
import { FirstListRead } from "../widgets/first-list-read.js";
import { panelReadFailure } from "@waitron/dashboard-kit";
import { renderDepartmentTakings } from "../widgets/department-takings-table.js";
import { ContentLanguageController } from "@waitron/ui";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, pageTitleStyles, type DataTableColumn } from "@waitron/ui";
import { BAND_RANK, formatMoney, formatRelativeDay } from "@waitron/shared";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { currentLocale, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
  dashboardReadError,
} from "../widgets/dashboard-read-notice.js";
import { codeOf } from "../i18n/codes.js";
import { countOf } from "../widgets/count-text.js";
import { metricStyles, renderMetric } from "../widgets/metric-row.js";
import {
  renderTopSellers,
  topSellersStyles,
  type TopSellersLabels,
} from "../widgets/top-sellers-table.js";
import type { DashboardApi } from "../api/client.js";
import type { OverdueOrder, SalesOverview } from "../api/reporting-api.js";

/** Sales and overdue orders have independent snapshots and error states: recovery of one read must
 * not hide a failure in the other. Server values refresh through their own query dependencies. */
@customElement("dashboard-overview-screen")
export class OverviewScreen extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
  }

  static override styles = [
    baseStyles,
    FirstListRead.styles,
    pageTitleStyles,
    metricStyles,
    topSellersStyles,
    emptyReadMessageStyles,
    dashboardReadNoticeStyles,
    css`
      .read-failure {
        margin-block-end: var(--wt-space-3);
      }
      :host {
        display: block;
      }
      h1 {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text);
      }
      h2 {
        margin: 0;
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text-muted);
      }
      h2:not([slot]) {
        margin-block: var(--wt-space-4) var(--wt-space-2);
      }
      .business-day {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .first-content-read + .first-content-read {
        margin-top: var(--wt-space-4);
      }
      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(var(--wt-overview-card-min-width), 1fr));
        gap: var(--wt-space-4);
      }
      .cards > wt-card {
        display: grid;
      }
      .top-sellers,
      .top-sellers + wt-card {
        margin-block-start: var(--wt-space-4);
      }
      .metric {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-4);
        padding: var(--wt-space-1) 0;
        color: var(--wt-color-text);
      }
      table {
        width: 100%;
        border-collapse: collapse;
        color: var(--wt-color-text);
      }
      th,
      td {
        padding: var(--wt-space-1) var(--wt-space-2);
        text-align: left;
        border-bottom: 1px solid var(--wt-color-border);
      }
      th.num,
      td.num {
        text-align: right;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => this.requestUpdate(),
  );
  @state() private overview: SalesOverview | null = null;
  @state() private overdueOrders: OverdueOrder[] | null = null;

  get #salesPending() {
    return this.overview === null && this.overviewErrorKey === null;
  }

  get #overduePending() {
    return this.overdueOrders === null && this.overdueErrorKey === null;
  }

  readonly #salesRead = new FirstListRead(this, () => this.#salesPending);
  readonly #overdueRead = new FirstListRead(this, () => this.#overduePending);

  private get overviewErrorKey() {
    const failure = this.#queries.failure("getSalesOverview");
    return failure ? codeOf(failure.error) : null;
  }

  private get overdueErrorKey() {
    const failure = this.#queries.failure("getOverdueOrders");
    return failure ? codeOf(failure.error) : null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  #load(retry = false) {
    return Promise.allSettled([
      (!retry || this.overviewErrorKey !== null) &&
        this.#queries.watch("getSalesOverview", [], (value) => {
          this.overview = value;
        }),
      (!retry || this.overdueErrorKey !== null) &&
        this.#queries.watch("getOverdueOrders", [], ({ orders }) => {
          this.overdueOrders = orders;
        }),
    ]);
  }

  #failure() {
    const sales = this.#queries.failure("getSalesOverview");
    const overdue = this.#queries.failure("getOverdueOrders");
    if (!sales && !overdue) return nothing;
    const salesError = sales && dashboardReadError(sales.error, t("overview.sales_failed"));
    const ordersError = overdue && dashboardReadError(overdue.error, t("overview.overdue_failed"));
    const showSales = panelReadFailure(salesError, ordersError) === salesError;
    return html`<div class="read-failure" data-test=${showSales ? "error" : "overdue-error"}>
      ${dashboardReadNotice(showSales ? sales?.error : overdue?.error, () => this.#load(true), t(showSales ? "overview.sales_failed" : "overview.overdue_failed"))}
    </div>`;
  }

  focusTitle(): void {
    const title = this.renderRoot.querySelector("h1");
    if (title) focusAsHeading(title);
  }

  override render(): TemplateResult {
    const hasReadError = this.overviewErrorKey !== null || this.overdueErrorKey !== null;
    const overdueOrders =
      hasReadError && this.overdueOrders?.length === 0 ? null : this.overdueOrders;
    return html`
      <h1>${t("overview.title")}</h1>
      ${
        this.overview
          ? html`<p class="business-day" data-test="business-day">
              <time datetime=${this.overview.businessDay}
                >${formatRelativeDay(0, currentLocale())}</time
              >
            </p>`
          : nothing
      }
      <slot></slot>
      ${this.#failure()} ${this.#salesPending ? this.#salesRead.render("sales-loading") : nothing}
      ${this.overview ? this.#renderOverview(this.overview) : nothing}
      ${this.#overduePending ? this.#overdueRead.render("overdue-loading", !this.#salesPending) : nothing}
      ${overdueOrders !== null ? this.#renderOverdue(overdueOrders) : nothing}
    `;
  }

  #renderOverview(overview: SalesOverview): TemplateResult {
    const { takings, closureSummary, counts, openTables } = overview;
    const money = (value: string) => formatMoney(value, currentLocale());
    return html`
      <div class="cards">
        <wt-card data-test="takings">
          <h2 slot="header">${t("overview.takings_title")}</h2>
          ${renderMetric(
            t("overview.bills_closed"),
            `${closureSummary.billsClosed.count} · ${money(closureSummary.billsClosed.total)}`,
            "bills-closed",
          )}
          ${renderMetric(t("overview.tender_total"), money(closureSummary.received), "tender-total")}
          ${renderMetric(
            t("overview.deferred_payments"),
            money(closureSummary.deferredPayments),
            "deferred-total",
          )}
          ${renderMetric(t("overview.tips"), money(takings.tipTotal), "tip-total")}
          ${renderMetric(t("overview.gross_total"), money(takings.grossTotal), "gross-total")}
        </wt-card>

        <wt-card data-test="counts">
          <h2 slot="header">${t("overview.counts_title")}</h2>
          ${renderMetric(t("overview.sales"), String(counts.sales), "count-sales")}
          ${renderMetric(t("overview.corrections"), String(counts.corrections), "count-corrections")}
          ${renderMetric(t("overview.voids"), String(counts.voids), "count-voids")}
        </wt-card>

        <wt-card data-test="tables">
          <h2 slot="header">${t("overview.tables_title")}</h2>
          ${renderMetric(
            t("overview.open_tables"),
            `${openTables.open} / ${openTables.total}`,
            "open-tables",
          )}
        </wt-card>
      </div>
      ${renderDepartmentTakings(overview.departmentTakings, "waitron.overview.departments")}
      <wt-card class="top-sellers" data-test="top-sellers">
        <h2 slot="header">${t("overview.top_sellers_title")}</h2>
        ${renderTopSellers(overview.topSellers, this.#topSellerLabels(), true)}
      </wt-card>
    `;
  }

  #topSellerLabels(): TopSellersLabels {
    return {
      product: t("overview.top_sellers_product"),
      quantity: t("overview.quantity"),
      total: t("sales.net"),
      empty: t("overview.empty_sellers"),
      heading: t("overview.top_sellers_title"),
      viewKey: "waitron.overview.top-sellers",
    };
  }

  // Keep the server’s worst-first order until the user sorts.
  #renderOverdue(orders: OverdueOrder[]): TemplateResult {
    return html`
      <wt-card data-test="overdue">
        <h2 slot="header">${t("overview.overdue_title")}</h2>
        ${this.#renderOverdueBody(orders)}
      </wt-card>
    `;
  }

  #renderOverdueBody(orders: OverdueOrder[]): TemplateResult {
    if (orders.length === 0) {
      return emptyReadMessage(t("overview.overdue_none"));
    }
    const tableLabel = (order: OverdueOrder) =>
      order.counter
        ? [t("orders.counter"), order.tableLabel].filter(Boolean).join(" · ")
        : order.tableLabel;
    const columns: DataTableColumn<OverdueOrder>[] = [
      {
        key: "table",
        label: t("overview.overdue_col_table"),
        rowHeader: true,
        cell: (order) => tableLabel(order) ?? "—",
        sortValue: tableLabel,
      },
      {
        key: "station",
        label: t("overview.overdue_col_station"),
        choosable: "shown",
        cell: (order) => order.stationName,
        sortValue: (order) => order.stationName,
      },
      {
        key: "age",
        label: t("overview.overdue_col_minutes"),
        numeric: true,
        cell: (order) => order.ageMinutes,
        sortValue: (order) => order.ageMinutes,
      },
      {
        key: "band",
        label: t("overview.overdue_col_band"),
        choosable: "shown",
        cell: (order) =>
          order.band === "forgotten" ? t("overview.band_forgotten") : t("overview.band_overdue"),
        sortValue: (order) => -BAND_RANK[order.band],
      },
    ];
    return html`
      <p data-test="overdue-count">${countOf("overview.overdue_count", orders.length)}</p>
      <wt-data-table
        report
        data-test="overdue-table"
        aria-label=${t("overview.overdue_title")}
        viewKey="waitron.overview.overdue-orders"
        customiseColumnsLabel=${t("table.customise_columns")}
        customiseLabel=${t("table.customise")}
        restoreColumnsLabel=${t("table.restore_columns")}
        doneLabel=${t("table.done")}
        moveColumnLabel=${t("table.move_column")}
        showColumnLabel=${t("table.show_column")}
        hideColumnLabel=${t("table.hide_column")}
        alwaysShownColumnLabel=${t("table.column_always_shown")}
        lastShownColumnLabel=${t("table.column_last_shown")}
        columnPositionLabel=${t("table.column_position")}
        .rows=${orders}
        .columns=${columns}
        .rowKey=${(order: OverdueOrder) => order.orderId}
      ></wt-data-table>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-overview-screen": OverviewScreen;
  }
}
