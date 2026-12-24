import { html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import { formatBusinessDate, tableNoMatches } from "@waitron/dashboard-kit";
import { centsToDecimal, stringToCents, formatDateRange, formatMoney } from "@waitron/shared";
import { DialogEntryHistory, UrlStateController, type DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import type { OverpaidReport } from "../api/reporting-api.js";
import { overpaidNotice } from "../i18n/alerts.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath, orderDetailPath } from "../navigation.js";
import "./order-detail-dialog.js";
import { billLabel } from "./order-money.js";
import type { SalesScreen } from "../screens/dashboard-sales-screen.js";
import { renderMetric } from "./metric-row.js";

export function renderOverpaidWarning(report?: Pick<OverpaidReport, "count" | "allIssued">) {
  if (!report?.count) return nothing;
  const { count, allIssued } = report;
  const { message, instruction } = overpaidNotice({ count, allIssued }, currentLocale());
  return html`<wt-banner tone="warning"
    ><span slot="message">${message} <strong>${instruction}</strong></span></wt-banner
  >`;
}

export function renderCashRefunds(amount?: string) {
  if (!amount) return nothing;
  const value = formatMoney(amount, currentLocale());
  return html`<div class="cash-refunds">
    ${renderMetric(t("sales.cash_refunds"), value, "cash-refunds")}
  </div>`;
}

type Row = OverpaidReport["rows"][number];
export class OverpaidBills {
  readonly #url: UrlStateController;
  readonly #history: DialogEntryHistory;
  #opener?: HTMLElement;

  constructor(private readonly host: SalesScreen) {
    this.#url = new UrlStateController(host, () => host.requestUpdate(), dashboardPath);
    this.#history = new DialogEntryHistory(this.#url, "order");
  }

  #opened = false;
  status = "waiting";
  readonly start = (node?: Element) => {
    if (!node) return;
    const table = node as HTMLElementTagNameMap["wt-data-table"];
    void table.updateComplete.then(() => {
      if (this.#opened) table.chooseFilter("status", this.status ? [this.status] : []);
      else table.resetColumnView("status", "day");
      this.#opened = true;
    });
  };
  readonly changed = (event: CustomEvent<{ filters: Record<string, string> }>) => {
    this.status = event.detail.filters.status ?? "waiting";
    this.host.requestUpdate();
  };

  dialog() {
    const id = this.#url.read("dashboard") === "sales" ? this.#url.read("order") : null;
    return html`<dashboard-order-detail-dialog
      .api=${this.host.api}
      .orderId=${id}
      .permissionContinuation=${this.host.permissionContinuation}
      .mayExport=${this.host.canExport}
      .canInspectInvoices=${this.host.canInspectInvoices}
      .opener=${() => this.#opener}
      @wt-close=${(event: Event) => {
        const detail = event.currentTarget as HTMLElement;
        if (!id || event.composedPath()[0] !== detail.shadowRoot?.querySelector("wt-dialog"))
          return;
        void this.#history.close(id);
        this.host.requestUpdate();
      }}
    ></dashboard-order-detail-dialog>`;
  }

  readonly href = (row: Row) => orderDetailPath(this.#url, "sales", row.billId);
  readonly open = (row: Row, opener: HTMLElement) => {
    this.#opener = opener;
    void this.#history.push(row.billId);
    this.host.requestUpdate();
  };
}

export function renderOverpaidBills(
  links: OverpaidBills,
  report: OverpaidReport | undefined,
  from: string,
  to: string,
) {
  if (!report?.rows.length) return nothing;
  const locale = currentLocale();
  const title = t("sales.overpaid_title");
  const waitingLabel = t("sales.waiting");
  const keptLabel = t("sales.kept") + " · ";
  const dates = formatDateRange(from, to, locale);
  const stateOf = (row: Row) => (row.keptBy === undefined ? "waiting" : "kept");
  const kept = report.rows.filter((row) => stateOf(row) === "kept");
  const keptTotal = centsToDecimal(kept.reduce((sum, row) => sum + stringToCents(row.amount), 0));
  const total = (label: string | TemplateResult, amount: string) => ({
    label,
    spanEmptyColumns: true,
    cells: { amount: formatMoney(amount, locale) },
  });
  const totals =
    links.status === ""
      ? [
          total(waitingLabel, report.total),
          total(
            html`${keptLabel}<span style="display:inline-block;max-width:100%">${dates}</span>`,
            keptTotal,
          ),
        ]
      : links.status === "kept"
        ? kept.length
          ? [total(t("sales.total"), keptTotal)]
          : []
        : report.count
          ? [total(t("sales.total"), report.total)]
          : [];
  const bill = (row: Row) => {
    const label = billLabel(row.billName, row.billNumber, row.orderNumber);
    return (row.tableName ?? t("orders.counter")) + " · " + label;
  };
  const columns: DataTableColumn<Row>[] = [
    {
      key: "bill",
      label: t("sales.bill"),
      rowHeader: true,
      cell: (row) => html`<span part="table-text-link">${bill(row)}</span>`,
      sortValue: bill,
    },
    {
      key: "day",
      choosable: "shown",
      label: t("sales.day"),
      cell: (row) =>
        html`<span style="white-space: nowrap">${formatBusinessDate(row.day, locale)}</span>`,
      sortValue: (row) => row.day,
    },
    {
      key: "status",
      choosable: "shown",
      label: t("orders.status"),
      cell: (row) =>
        row.keptBy === undefined
          ? waitingLabel
          : html`<span part="overpaid-status"
              >${fill("sales.kept_by", { name: row.keptBy })}</span
            >`,
      filter: {
        label: t("orders.status"),
        allLabel: t("orders.status.all"),
        initial: "waiting",
        preserveOrder: true,
        value: stateOf,
        options: [
          { value: "waiting", label: waitingLabel },
          { value: "kept", label: keptLabel + dates },
        ],
      },
    },
    {
      key: "amount",
      label: t("sales.overpaid"),
      numeric: true,
      cell: (row) => formatMoney(row.amount, locale),
      sortValue: (row) => Number(row.amount),
    },
  ];
  return html`<h2>${title}</h2>
    <wt-data-table
      report
      ${ref(links.start)}
      @wt-filter-change=${links.changed}
      noMatchesMessage=${tableNoMatches()}
      filtersLabel=${t("table.filters")}
      filteredColumnLabel=${t("table.filtered_column")}
      filtersClearAllLabel=${t("table.filters_clear_all")}
      filtersCloseLabel=${t("table.filters_close")}
      data-test="overpaid-table"
      aria-label=${title}
      wrap-to-fit
      viewKey="waitron.sales.overpaid"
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
      .rows=${report.rows}
      .columns=${columns}
      .rowKey=${(row: Row) => stateOf(row) + ":" + row.billId}
      .rowHref=${links.href}
      .rowClickLabel=${(row: Row) => t("orders.view") + ": " + bill(row)}
      .rowClick=${links.open}
      .totalsRows=${totals}
    ></wt-data-table>`;
}
