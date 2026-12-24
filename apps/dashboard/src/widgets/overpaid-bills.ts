import { html, nothing } from "lit";
import { formatBusinessDate } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { DialogEntryHistory, UrlStateController, type DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import type { OverpaidReport } from "../api/reporting-api.js";
import { overpaidNotice } from "../i18n/alerts.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath, orderDetailPath } from "../navigation.js";
import "./order-detail-dialog.js";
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

export function renderOverpaidBills(links: OverpaidBills, report: OverpaidReport) {
  if (!report.rows.length) return nothing;
  const locale = currentLocale();
  const title = t("sales.overpaid_title");
  const bill = (row: Row) => {
    const label =
      row.billName ??
      (row.billNumber === null
        ? fill("orders.order_number", { number: String(row.orderNumber) })
        : t("sales.bill") + " " + row.billNumber);
    return (row.tableName ?? t("orders.counter")) + " · " + label;
  };
  const columns: DataTableColumn<Row>[] = [
    { key: "bill", label: t("sales.bill"), rowHeader: true, cell: bill, sortValue: bill },
    {
      key: "day",
      choosable: "shown",
      label: t("sales.day"),
      cell: (row) =>
        html`<span style="white-space: nowrap">${formatBusinessDate(row.day, locale)}</span>`,
      sortValue: (row) => row.day,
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
      .rowKey=${(row: Row) => row.billId}
      .rowHref=${links.href}
      .rowClickLabel=${(row: Row) => t("orders.view") + ": " + bill(row)}
      .rowClick=${links.open}
      .totalsRows=${[{ label: t("sales.total"), cells: { amount: formatMoney(report.total, locale) } }]}
    ></wt-data-table>`;
}
