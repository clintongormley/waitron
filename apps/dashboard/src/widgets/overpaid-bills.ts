import { html, nothing } from "lit";
import { formatBusinessDate } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import type { DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import type { OverpaidReport } from "../api/reporting-api.js";
import { overpaidNotice } from "../i18n/alerts.js";
import { currentLocale, fill, t } from "../i18n/t.js";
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
    <p class="muted">${fill("sales.cash_refunds_note", { amount: value })}</p>
  </div>`;
}

type Row = OverpaidReport["rows"][number];
export function renderOverpaidBills(report: OverpaidReport, daily: boolean) {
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
      .rowKey=${(row: Row) => String(row.orderNumber)}
      .totalsRows=${[{ label: t("sales.total"), cells: { amount: formatMoney(report.total, locale) } }]}
    ></wt-data-table>
    <p class="muted">
      ${daily ? t("sales.overpaid_paid") : nothing}
      ${daily ? t("sales.overpaid_refund") : t("sales.overpaid_range_refund")}
    </p>`;
}
