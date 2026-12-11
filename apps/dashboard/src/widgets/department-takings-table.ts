import { html } from "lit";
import type { DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { formatMoney } from "@waitron/shared";
import type { DepartmentTakingsDto } from "../api/reporting-api.js";
import { guideHref } from "../help-guide.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function renderDepartmentTakings(rows: DepartmentTakingsDto[], viewKey: string) {
  const title = t("reports.by_department");
  if (rows.length === 0)
    return html`<h2>${title}</h2>
      <wt-card data-test="departments-empty"
        >${emptyReadMessage(t("reports.departments_empty"))}</wt-card
      >`;
  const locale = currentLocale();
  const money = (value: string) => formatMoney(value, locale);
  const name = (row: DepartmentTakingsDto) => row.departmentName ?? t("reports.unallocated");
  const sorted = [...rows].sort((a, b) => name(a).localeCompare(name(b), locale));
  const methods = [
    ["cash", t("reports.cash")],
    ["card", t("reports.card")],
    ["deferred", t("sales.deferred_payments")],
  ] as const;
  const columns: DataTableColumn<DepartmentTakingsDto>[] = [
    {
      key: "department",
      label: t("reports.department"),
      rowHeader: true,
      pinned: "start",
      cell: (row) =>
        html`<span part="pinned-label"
          >${row.active === false ? `${name(row)} · ${t("reports.inactive")}` : name(row)}</span
        >`,
      sortValue: name,
    },
    ...methods.map(([key, label]): DataTableColumn<DepartmentTakingsDto> => {
      const amount = (row: DepartmentTakingsDto) =>
        row.byMethod.find((line) => line.method === key)?.amount ?? "0.00";
      return {
        key,
        label,
        numeric: true,
        choosable: "shown",
        cell: (row) => money(amount(row)),
        sortValue: (row) => Number(amount(row)),
      };
    }),
    {
      key: "bills",
      label: t("sales.bills_closed"),
      numeric: true,
      choosable: "shown",
      cell: (row) => `${row.billsClosed.count} · ${money(row.billsClosed.total)}`,
      sortValue: (row) => row.billsClosed.count,
    },
  ];
  return html`<h2 aria-label=${title}>
      ${title}
      <wt-help-tooltip
        mode="help-mode"
        placement="inline"
        aria-label=${fill("help.badge_label", { part: title })}
        guide-href=${guideHref("sales.takings-by-department")}
        guide-label=${t("help.guide_link")}
        >${t("reports.department_note")}</wt-help-tooltip
      >
    </h2>
    <wt-data-table
      report
      data-test="department-table"
      aria-label=${title}
      viewKey=${viewKey}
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
      .rows=${sorted}
      .columns=${columns}
      .rowKey=${(row: DepartmentTakingsDto) => row.departmentId ?? "unallocated"}
      .rowGroup=${(row: DepartmentTakingsDto) => Number(row.departmentId === null)}
    ></wt-data-table>`;
}
