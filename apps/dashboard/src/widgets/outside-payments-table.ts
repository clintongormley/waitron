import { html, nothing } from "lit";
import type { DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import { formatVenueZone } from "@waitron/dashboard-kit";
import { formatMoney, formatRecentMinute } from "@waitron/shared";
import type { OutsidePaymentDto } from "../api/reporting-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function renderOutsidePayments(rows: OutsidePaymentDto[], timeZone: string) {
  if (rows.length === 0) return nothing;
  const locale = currentLocale();
  const title = t("sales.outside_title");
  const source = (row: OutsidePaymentDto) =>
    row.externalProvider === null ? null : t(`sales.outside_${row.externalProvider}`);
  const state = (row: OutsidePaymentDto) => t(`sales.outside_${row.state}`);
  const columns: DataTableColumn<OutsidePaymentDto>[] = [
    {
      key: "bill",
      label: t("sales.outside_bill"),
      rowHeader: true,
      cell: (row) =>
        html`<span title=${row.workingOrderId}
          >#${row.orderNumber}${row.invoiceNumber === null ? nothing : html`<br />${row.invoiceNumber}`}
        </span>`,
      sortValue: (row) => row.orderNumber,
    },
    {
      key: "time",
      label: fill("sales.outside_time", { zone: formatVenueZone(timeZone) }),
      choosable: "shown",
      cell: (row) => formatRecentMinute(row.settledAt, locale, { timeZone }),
      sortValue: (row) => Date.parse(row.settledAt),
    },
    {
      key: "source",
      label: t("sales.outside_source"),
      choosable: "shown",
      cell: (row) => source(row) ?? "—",
      sortValue: source,
    },
    {
      key: "machine",
      label: t("sales.outside_machine"),
      choosable: "shown",
      cell: (row) => row.externalMachine ?? "—",
      sortValue: (row) => row.externalMachine,
    },
    {
      key: "operation",
      label: t("sales.outside_operation"),
      choosable: "shown",
      cell: (row) => row.externalRef ?? "—",
      sortValue: (row) => row.externalRef,
    },
    {
      key: "amount",
      label: t("sales.amount"),
      numeric: true,
      cell: (row) => formatMoney(row.amount, locale),
      sortValue: (row) => Number(row.amount),
    },
    {
      key: "state",
      label: t("sales.outside_state"),
      choosable: "shown",
      cell: state,
      sortValue: state,
    },
    {
      key: "refunded",
      label: t("sales.outside_refund_total"),
      numeric: true,
      cell: (row) => formatMoney(row.refunded, locale),
      sortValue: (row) => Number(row.refunded),
    },
  ];
  return html`<h2>${title}</h2>
    <p class="muted">${t("sales.outside_current")}</p>
    <wt-data-table
      report
      data-test="outside-payments"
      aria-label=${title}
      viewKey="waitron.sales.outside-payments"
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
      .rows=${rows}
      .columns=${columns}
      .rowKey=${(row: OutsidePaymentDto) => row.id}
    ></wt-data-table>`;
}
