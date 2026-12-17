import { html } from "lit";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { rowLinkColumn, type DataTableColumn } from "@waitron/ui";
import { productAddress, requestProductEdit } from "../navigation.js";
import { t } from "../i18n/t.js";

type Product = { id: string; name: string };
type UsageDependant = Product & { type: "product" };

export function modifierUsageTable(
  target: EventTarget,
  products: Product[] | null,
  kind: "extras" | "options",
  heading: string,
  canEdit: boolean,
) {
  const columns: DataTableColumn<UsageDependant>[] = [
    {
      key: "name",
      label: t("modifiers.name"),
      cell: (entry) => entry.name,
      searchValue: (entry) => entry.name,
      sortValue: (entry) => entry.name,
    },
  ];
  if (canEdit) columns.push(rowLinkColumn(t("action.edit")));
  const rows: UsageDependant[] = (products ?? []).map((entry) => ({
    ...entry,
    type: "product" as const,
  }));
  return html`<wt-data-table
    noMatchesMessage=${tableNoMatches()}
    data-test="list-usage"
    aria-label=${heading}
    searchable
    searchLabel=${t("modifiers.search_products")}
    viewKey=${`waitron.modifiers.${kind}.usage.table`}
    sortKey="name"
    sortDirection="ascending"
    .loading=${products === null}
    loadingMessage=${t("products.loading")}
    .rows=${rows}
    .columns=${columns}
    .rowHref=${canEdit ? (entry: UsageDependant) => productAddress(entry.id) : undefined}
    .rowClick=${canEdit ? (entry: UsageDependant) => requestProductEdit(target, entry.id) : undefined}
    .rowClickLabel=${(entry: UsageDependant) => `${t("action.edit")}: ${entry.name}`}
    .rowKey=${(entry: UsageDependant) => `${entry.type}:${entry.id}`}
    .emptyMessage=${t("modifiers.no_product_usage")}
  ></wt-data-table>`;
}
