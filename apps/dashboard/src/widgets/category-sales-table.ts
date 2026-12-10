import { type TemplateResult, css, html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import { type DataTableColumn, visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { CategorySalesDto, CategoryTotalDto } from "../api/reporting-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { PATH_SEPARATOR } from "./category-form.js";

interface CategoryRow {
  key: string;
  parent: string | null;
  kind: CategoryTotalDto["kind"] | "direct";
  label: string;
  path: string[];
  gross: string;
  net: string;
}

function categoryName(node: CategoryTotalDto): string {
  if (node.kind === "uncategorised") return t("sales.uncategorised");
  if (node.kind === "not_recorded") return t("sales.not_recorded");
  if (node.kind === "payments_on_account") return t("sales.payments_on_account");
  if (node.kind === "set_menus") return t("sales.set_menus");
  if (node.kind === "custom_items") return t("sales.custom_items");
  return node.name;
}

function categoryRows(
  node: CategoryTotalDto,
  parent: string | null,
  path: string[],
): CategoryRow[] {
  const key = `${parent ?? ""}/${JSON.stringify([node.kind, node.id])}`;
  const label = categoryName(node);
  const rows: CategoryRow[] = [
    { key, parent, kind: node.kind, label, path, gross: node.gross, net: node.net },
  ];
  const inside = [...path, label];
  if (node.children.length > 0 && node.direct.lines > 0) {
    const recorded = node.kind !== "not_recorded";
    rows.push({
      key: `${key}/direct`,
      parent: key,
      kind: "direct",
      label: recorded
        ? fill("sales.directly_in", { name: inside.join(PATH_SEPARATOR) })
        : t("sales.no_category_recorded"),
      path: recorded ? [] : inside,
      gross: node.direct.gross,
      net: node.direct.net,
    });
  }
  for (const child of node.children) rows.push(...categoryRows(child, key, inside));
  return rows;
}

export function renderCategorySales(report: CategorySalesDto): TemplateResult {
  if (report.tree.length === 0) {
    return html`<wt-card data-test="categories-empty"
      >${emptyReadMessage(t("sales.empty_sellers"))}</wt-card
    >`;
  }
  const money = (value: string) => formatMoney(value, currentLocale());
  const warning = report.grossComplete
    ? ""
    : report.linesWithoutGross === 1
      ? t("sales.gross_incomplete_one")
      : fill("sales.gross_incomplete", { count: String(report.linesWithoutGross) });
  const columns: DataTableColumn<CategoryRow>[] = [
    {
      key: "name",
      label: t("sales.category"),
      rowHeader: true,
      cell: ({ path, kind, label }) =>
        html`<span part=${kind === "direct" ? "category-direct" : nothing}>
          ${
            path.length > 0
              ? html`<span part=${kind === "category" ? "category-path" : "category-context"}
                  >${path.join(PATH_SEPARATOR)}${PATH_SEPARATOR}</span
                >`
              : nothing
          }<span data-test="category-label" data-kind=${kind}>${label}</span>
        </span>`,
      sortValue: (row) => row.label,
    },
    {
      key: "gross",
      label: t("sales.gross"),
      numeric: true,
      cell: (row) => money(row.gross),
      sortValue: (row) => Number(row.gross),
    },
    {
      key: "net",
      label: t("sales.net"),
      numeric: true,
      cell: (row) => money(row.net),
      sortValue: (row) => Number(row.net),
    },
  ];
  return html`
    ${warning ? html`<p class="warning" data-test="gross-incomplete">${warning}</p>` : nothing}
    <wt-data-table
      report
      wrap-to-fit
      hide-tree-spacer
      data-test="category-table"
      aria-label=${t("sales.category_report")}
      .rows=${report.tree.flatMap((node) => categoryRows(node, null, []))}
      .columns=${columns}
      .rowKey=${(row: CategoryRow) => row.key}
      .rowParent=${(row: CategoryRow) => row.parent}
      .rowCollapsible=${() => false}
      .rowGroup=${(row: CategoryRow) => (row.kind === "direct" ? 0 : 1)}
      .totalsRows=${[
        {
          label: t("sales.total"),
          cells: {
            gross: html`<span data-test="category-total-gross">${money(report.gross)}</span>
              ${warning ? html`<span part="category-context">${warning}</span>` : nothing}`,
            net: money(report.net),
          },
        },
      ]}
    ></wt-data-table>
  `;
}

export const categorySalesStyles = css`
  wt-data-table[data-test="category-table"]::part(tree-cell) {
    overflow-wrap: anywhere;
  }
  wt-data-table::part(category-direct),
  wt-data-table::part(category-path) {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(category-context) {
    ${visuallyHiddenStyles}
  }
`;
