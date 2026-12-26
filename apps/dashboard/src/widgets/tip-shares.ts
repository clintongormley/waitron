import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { hoursDayAddress } from "../navigation.js";
import { css, html, nothing } from "lit";
import {
  centsToDecimal,
  formatAbsoluteDate,
  formatDateRange,
  formatDayLength,
  formatMoney,
} from "@waitron/shared";
import { pressLinkOnSpace, type DataTableColumn } from "@waitron/ui";
import type { TipShares } from "../api/reporting-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export const tipShareStyles = css`
  wt-data-table::part(tip-hours) {
    color: var(--wt-color-text-muted);
  }
`;

type Share = TipShares["rows"][number];

function warning(message: string, label: string, href: string | false) {
  return html`<wt-banner
    tone="warning"
    .actionLabel=${href ? label : ""}
    .actionHref=${href || undefined}
    @keydown=${pressLinkOnSpace}
  >
    <span slot="message">${message}</span></wt-banner
  >`;
}

export function renderTipShares(
  report: TipShares | "running" | undefined,
  access: { canViewHours: boolean; canConfigureTips: boolean },
) {
  if (report === "running")
    return html`<h2>${t("sales.tips_by_person")}</h2>
      <wt-card>${emptyReadMessage(t("sales.tip_running"))}</wt-card>`;
  if (!report?.rows.length) return nothing;
  const locale = currentLocale();
  const money = (rows: Share[]) =>
    formatMoney(centsToDecimal(rows.reduce((sum, row) => sum + row.cents, 0)), locale);
  const people = new Map<string | null, Share[]>();
  const departments = new Map<string | null, string>();
  for (const row of report.rows) {
    const shares = people.get(row.personId) ?? [];
    shares.push(row);
    people.set(row.personId, shares);
    departments.set(row.departmentId, row.department ?? t("reports.unallocated"));
  }
  const name = ([row]: Share[]) => row!.name ?? t("sales.unshared");
  const rows = [...people.values()].sort(
    (a, b) =>
      Number(a[0]!.personId === null) - Number(b[0]!.personId === null) ||
      name(a).localeCompare(name(b), locale),
  );
  const columns: DataTableColumn<Share[]>[] = [
    {
      key: "person",
      label: t("attendance_export.person"),
      rowHeader: true,
      pinned: "start",
      cell: (shares) => html`<span part="pinned-label">${name(shares)}</span>`,
    },
  ];
  const byDepartment = report.multipleDepartments || departments.size > 1;
  if (!byDepartment && report.rows.some((row) => row.minutes))
    columns.push({
      key: "hours",
      choosable: "shown",
      label: t("hours.tab"),
      numeric: true,
      cell: ([row]) => (row!.minutes ? formatDayLength(row!.minutes) : ""),
    });
  columns.push({ key: "tips", label: t("sales.tip"), numeric: true, cell: money });
  const cells: Record<string, string> = { tips: money(report.rows) };
  if (byDepartment) {
    for (const [id, label] of [...departments].sort((a, b) => a[1].localeCompare(b[1], locale))) {
      const key = `department-${id}`;
      cells[key] = money(report.rows.filter((row) => row.departmentId === id));
      columns.push({
        key,
        choosable: "shown",
        label,
        numeric: true,
        cell: (shares) => {
          const row = shares.find((share) => share.departmentId === id);
          if (!row) return nothing;
          return html`${money([row])}${
            !row.minutes
              ? nothing
              : html`<br /><small part="tip-hours">${formatDayLength(row.minutes)}</small>`
          }`;
        },
      });
    }
  }
  const unset = report.unchosen.some((item) => !item.from);
  const messages = report.unchosen.map(({ department, from }) => {
    if (!from)
      return report.multipleDepartments
        ? fill("sales.tip_department", { department })
        : t("sales.tip_unset");
    return fill(report.multipleDepartments ? "sales.tip_before_department" : "sales.tip_before", {
      department,
      date: formatAbsoluteDate(from, locale),
    });
  });
  const title = report.counted
    ? `${t("sales.tips_by_person")} · ${formatDateRange(report.counted.from, report.counted.to, locale)}`
    : t("sales.tips_by_person");
  return html`<h2>${title}</h2>
    ${
      report.missingTimes
        ? warning(
            fill(report.missingTimes === 1 ? "sales.tip_shift" : "sales.tip_shifts", {
              n: String(report.missingTimes),
            }),
            t("sales.tip_view"),
            access.canViewHours &&
              !!report.firstMissing &&
              hoursDayAddress("hours", report.firstMissing.personId, report.firstMissing.date),
          )
        : nothing
    }
    ${
      messages.length
        ? warning(
            messages.join(" "),
            t(unset ? "sales.tip_choose" : "action.change"),
            access.canConfigureTips &&
              (unset || report.unchosen.some((item) => item.editable)) &&
              "/venue-settings/view/venue",
          )
        : nothing
    }
    <wt-data-table
      report
      data-test="tips-table"
      aria-label=${title}
      viewKey="waitron.sales.tips"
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
      .rowKey=${([row]: Share[]) => row!.personId ?? "unshared"}
      .totalsRows=${[{ label: t("sales.total"), cells }]}
    ></wt-data-table>`;
}
