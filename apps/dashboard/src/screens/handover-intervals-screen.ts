import {
  formatAbsoluteDate,
  formatMoney,
  formatRecentMinute,
  subscribeLocalDay,
} from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  ChangeObserver,
  pageTitleStyles,
  TableRequestController,
  belongsToComposition,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "../widgets/copied-bills-list.js";
import { DashboardQueries } from "../api/query-controller.js";
import { isUnreachableReadError, tableNoMatches } from "@waitron/dashboard-kit";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { guideHref } from "../help-guide.js";
import type { DashboardApi } from "../api/client.js";
import type {
  HandoverInterval,
  ReturnedInvoiceRecord,
  ReturnedInvoicesQuery,
} from "../api/reporting-api.js";

function kindKey(row: ReturnedInvoiceRecord): StringKey {
  if (row.receiptCredit) return "returned_invoices.kind_receipt_credit";
  if (row.category !== "correction") return `returned_invoices.kind_${row.category}`;
  const document = row.kind === "R5" ? "receipt" : "invoice";
  if (row.replacesOriginal) return `returned_invoices.kind_replacement_correction_${document}`;
  if (row.cancellation) return `returned_invoices.kind_cancellation_${document}`;
  return row.kind === "R5"
    ? "returned_invoices.kind_correction_receipt"
    : "returned_invoices.kind_correction";
}

const unreachable = { error: { code: "connection.failed" } };

@customElement("dashboard-handover-intervals-screen")
export class HandoverIntervalsScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    pageTitleStyles,
    dashboardReadNoticeStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      h1,
      h2 {
        margin: 0 0 var(--wt-space-4);
      }
      h2 {
        font-size: var(--wt-font-size-lg);
      }
      .returned-invoices,
      dashboard-copied-bills-list {
        margin-top: var(--wt-space-5);
      }
      p {
        margin: 0 0 var(--wt-space-3);
      }
      a {
        color: var(--wt-color-primary-text);
      }
      .controls {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-4);
      }
      .load-error {
        margin-block-end: var(--wt-space-3);
      }
      wt-data-table::part(value) {
        white-space: normal;
        overflow-wrap: anywhere;
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canExport = false;
  @state() private rows: HandoverInterval[] = [];
  @state() private timeZone = "";
  @state() private loading = true;
  @state() private error: { error: unknown } | null = null;

  @state() private invoiceRows: ReturnedInvoiceRecord[] = [];
  @state() private invoiceLoading = true;
  @state() private invoiceError: { error: unknown } | null = null;
  @state() private invoicePaging = { page: 0, pageSize: 50, total: 0 };
  @state() private invoiceSearch = "";
  #shownInvoiceQuery?: Omit<ReturnedInvoicesQuery, "page">;
  @state() private invoiceZone = "";
  @state() private connectionRetry = false;
  /** The panel that stays until every read its Try again repeats has settled, whatever its own list
   * answers first: the page's, above the intervals, or the one in Returned invoices. The second
   * gives way while the intervals cannot reach the box, so the page never shows two. */
  @state() private heldPanel: "page" | "invoices" | null = null;
  #retryRun = 0;

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.invoiceLoading = false;
      this.invoiceError = { error };
    },
  );
  readonly #pages = new TableRequestController<Omit<ReturnedInvoicesQuery, "page">>(
    this,
    async (query, page) => {
      try {
        await this.#queries.watch("listReturnedInvoices", [{ ...query, page }], (value) => {
          this.invoiceRows = value.rows;
          this.invoicePaging = { page: value.page, pageSize: value.pageSize, total: value.total };
          this.invoiceZone = value.timeZone;
          this.#shownInvoiceQuery = query;
          this.invoiceLoading = false;
          this.invoiceError = null;
          if (this.#pages.query === query) this.#pages.move(value.page);
        });
      } catch {
        if (this.#pages.query === query && this.#shownInvoiceQuery === query)
          this.#pages.page = this.invoicePaging.page;
      }
    },
  );
  #invoiceQuery(event: CustomEvent<Omit<ReturnedInvoicesQuery, "page">>): void {
    event.stopPropagation();
    const { search, sortKey, sortDirection } = event.detail;
    this.invoiceSearch = search;
    this.#pages.setQuery({
      search,
      sortKey: sortKey === "receivedAt" ? sortKey : "",
      sortDirection,
    });
  }
  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }
  async #load(keepFailure = false): Promise<void> {
    this.loading = true;
    if (!keepFailure) this.error = null;
    try {
      const result = await this.api.listHandoverIntervals();
      this.rows = result.intervals;
      this.timeZone = result.timeZone;
      this.error = null;
    } catch (error) {
      this.error = { error };
    } finally {
      this.loading = false;
    }
  }
  #invoiceColumns(): DataTableColumn<ReturnedInvoiceRecord>[] {
    return [
      {
        key: "source",
        label: t("handover_intervals.source"),
        cell: (row) => html`<span part="value">${row.sourceName}<br />${row.sourceNodeId}</span>`,
      },
      {
        key: "chain",
        choosable: "shown",
        label: t("returned_invoices.chain"),
        cell: (row) =>
          html`<span part="value"
            >${row.installation}<br />${row.generationId}<br />${fill("returned_invoices.position", { sequence: String(row.sequence) })}</span
          >`,
      },
      {
        key: "invoice",
        choosable: "shown",
        label: t("returned_invoices.invoice"),
        cell: (row) =>
          html`<span part="value"
            >${row.invoiceNumber}<br />${formatAbsoluteDate(row.issueDate, currentLocale())}<br />${t(kindKey(row))}${row.category === "cancellation" ? "" : html`<br />${row.kind}`}</span
          >`,
      },
      {
        key: "record",
        choosable: "shown",
        label: t("returned_invoices.record"),
        cell: (row) =>
          html`<span part="value"
            >${row.recordId}<br />${fill("returned_invoices.sale", { id: row.saleId })}${row.correctsRecordId ? html`<br />${fill("returned_invoices.corrects", { id: row.correctsRecordId })}` : ""}</span
          >`,
      },
      ...(["taxable", "gross", "tax"] as const).map((key) => ({
        key,
        choosable: "shown" as const,
        label: t(`returned_invoices.${key}`),
        numeric: true,
        cell: (row: ReturnedInvoiceRecord) => {
          const amount = row[key];
          return amount === null
            ? t("returned_invoices.not_recorded")
            : formatMoney(amount, currentLocale());
        },
      })),
      {
        key: "receivedAt",
        choosable: "shown",
        label: t("returned_invoices.received"),
        sortValue: (row) => row.receivedAt,
        cell: (row) => this.#time(row.receivedAt, this.invoiceZone),
      },
    ];
  }
  #time(value: number | string | null, timeZone = this.timeZone): string {
    if (value === null) return t("handover_intervals.unknown");
    return formatRecentMinute(value, currentLocale(), { timeZone });
  }
  #columns(): DataTableColumn<HandoverInterval>[] {
    return [
      {
        key: "source",
        label: t("handover_intervals.source"),
        cell: (row) => html`<span part="value">${row.sourceName}</span>`,
      },
      {
        key: "destination",
        choosable: "shown",
        label: t("handover_intervals.destination"),
        cell: (row) => html`<span part="value">${row.destinationName}</span>`,
      },
      {
        key: "copy",
        choosable: "shown",
        label: t("handover_intervals.copy"),
        cell: (row) => this.#time(row.lastChangeAtMs),
      },
      {
        key: "declared",
        choosable: "shown",
        label: t("handover_intervals.declared"),
        cell: (row) => this.#time(row.declaredAtMs),
      },
      {
        key: "activated",
        choosable: "shown",
        label: t("handover_intervals.activated"),
        cell: (row) => this.#time(row.activatedAt),
      },
      {
        key: "receipt",
        choosable: "shown",
        label: t("handover_intervals.receipt"),
        cell: (row) =>
          html`<span part="value"
            >${t(row.inventoryReceived ? "handover_intervals.received" : "handover_intervals.not_received")}</span
          >`,
      },
      {
        key: "reason",
        choosable: "shown",
        label: t("handover_intervals.reason"),
        cell: (row) => html`<span part="value">${row.reason}</span>`,
      },
    ];
  }
  #intervalsUnreachable(): boolean {
    return isUnreachableReadError(this.error?.error);
  }
  #invoicesUnreachable(): boolean {
    return isUnreachableReadError(this.invoiceError?.error);
  }
  /** While it runs, Returned invoices and Copied bills add no second panel for a box that cannot be
   * reached. */
  readonly #retryConnection = async () => {
    const run = ++this.#retryRun;
    this.connectionRetry = true;
    const invoices = this.#invoicesUnreachable();
    if (this.#intervalsUnreachable()) this.heldPanel = this.rows.length > 0 ? "page" : null;
    else this.heldPanel = this.invoiceRows.length > 0 ? "invoices" : null;
    if (invoices && this.invoiceRows.length === 0) this.invoiceLoading = true;
    try {
      await Promise.all([
        this.#intervalsUnreachable() && this.#load(true),
        invoices && this.#pages.reload(),
        this.renderRoot.querySelector("dashboard-copied-bills-list")?.retryConnectionRead(),
      ]);
    } finally {
      if (run === this.#retryRun) {
        this.connectionRetry = false;
        this.heldPanel = null;
      }
    }
  };
  override render() {
    const intervalsUnreachable = this.#intervalsUnreachable();
    const invoicesUnreachable = this.#invoicesUnreachable();
    const invoicesPanelHeld = this.heldPanel === "invoices" && !intervalsUnreachable;
    const invoiceError = invoicesPanelHeld ? unreachable : this.invoiceError;
    const invoicesHeld =
      invoicesUnreachable && !invoicesPanelHeld && (intervalsUnreachable || this.connectionRetry);
    const panelAboveRows =
      this.heldPanel === "page" || (intervalsUnreachable && this.rows.length > 0);
    return html` <h1>${t("handover_intervals.title")}</h1>
      <p>${t("handover_intervals.unconfirmed")}</p>
      <p>${this.timeZone ? fill("handover_intervals.zone", { zone: this.timeZone }) : ""}</p>
      <div class="controls">
        <wt-button .disabled=${this.loading} @click=${() => void this.#load()}
          >${t("handover_intervals.refresh")}</wt-button
        >
        <a href=${guideHref("servers.reconciliation")} target="_blank" rel="noopener"
          >${t("handover_intervals.guide")}</a
        >
      </div>
      ${
        panelAboveRows
          ? html`<div class="load-error" data-test="load-error">
              ${dashboardReadNotice(unreachable.error, this.#retryConnection)}
            </div>`
          : nothing
      }
      <wt-data-table
        aria-label=${t("handover_intervals.title")}
        viewKey="waitron.handover-intervals.table"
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
        .rows=${this.rows}
        .columns=${this.#columns()}
        .rowKey=${(row: HandoverInterval) => row.operationId}
        .loading=${this.loading && !panelAboveRows}
        .loadingMessage=${t("handover_intervals.loading")}
        .emptyMessage=${t("handover_intervals.empty")}
        .readError=${
          this.error && !panelAboveRows
            ? {
                ...dashboardReadError(this.error.error, t("handover_intervals.load_failed")),
                retry: intervalsUnreachable ? this.#retryConnection : () => this.#load(),
              }
            : undefined
        }
      ></wt-data-table>
      <section class="returned-invoices">
        <h2 id="returned-invoices-title">${t("returned_invoices.title")}</h2>
        <p>${t("returned_invoices.tracking")}</p>
        <p>
          ${this.invoiceZone ? fill("handover_intervals.zone", { zone: this.invoiceZone }) : ""}
        </p>
        <div class="controls">
          <wt-button
            data-invoices="refresh"
            .disabled=${this.invoiceLoading}
            @click=${() => (this.#pages.page === 0 ? void this.#pages.reload() : this.#pages.move(0))}
            >${t("returned_invoices.refresh")}</wt-button
          >
        </div>
        ${
          invoicesHeld && this.invoiceRows.length === 0 && !this.invoiceLoading
            ? nothing
            : html`<wt-data-table
                aria-label=${t("returned_invoices.title")}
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
                viewKey="waitron.returned-invoices.table"
                searchable
                searchLabel=${t("returned_invoices.search")}
                .searchTerm=${this.invoiceSearch}
                .serverPaging=${this.invoicePaging}
                .pageRangeLabel=${(from: number, to: number, total: number) => fill("table.page_range", { from: from.toLocaleString(currentLocale()), to: to.toLocaleString(currentLocale()), total: total.toLocaleString(currentLocale()) })}
                previousPageLabel=${t("table.previous_page")}
                nextPageLabel=${t("table.next_page")}
                noMatchesMessage=${tableNoMatches()}
                @wt-query-change=${this.#invoiceQuery}
                @wt-page-change=${(event: CustomEvent<{ page: number }>) => {
                  event.stopPropagation();
                  if (this.#pages.query !== this.#shownInvoiceQuery) void this.#pages.reload();
                  else this.#pages.move(event.detail.page);
                }}
                @keydown=${(event: KeyboardEvent) => {
                  if (
                    event.key === "Enter" &&
                    !belongsToComposition(event) &&
                    event.composedPath()[0] instanceof HTMLInputElement
                  )
                    void this.#pages.reload();
                }}
                .rows=${this.invoiceRows}
                .columns=${this.#invoiceColumns()}
                .rowKey=${(row: ReturnedInvoiceRecord) => row.recordId}
                .loading=${this.invoiceLoading}
                .loadingMessage=${t("returned_invoices.loading")}
                .emptyMessage=${t("returned_invoices.empty")}
                .readError=${
                  invoiceError && !invoicesHeld
                    ? {
                        ...dashboardReadError(
                          invoiceError.error,
                          t("returned_invoices.load_failed"),
                        ),
                        retry: isUnreachableReadError(invoiceError.error)
                          ? this.#retryConnection
                          : () => this.#pages.reload(),
                      }
                    : undefined
                }
              ></wt-data-table>`
        }
      </section>
      <dashboard-copied-bills-list
        .api=${this.api}
        .canExport=${this.canExport}
        .connectionShown=${intervalsUnreachable || invoicesUnreachable || this.connectionRetry}
      ></dashboard-copied-bills-list>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-handover-intervals-screen": HandoverIntervalsScreen;
  }
}
