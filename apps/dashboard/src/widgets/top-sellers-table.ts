import { type TemplateResult, css, html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import { type DataTableColumn, visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { quantity } from "../quantity.js";
import { currentLocale, t } from "../i18n/t.js";
import type { TopSellerRow } from "../api/reporting-api.js";

export interface TopSellersLabels {
  heading: string;
  viewKey: string;
  product: string;
  quantity: string;
  total: string;
  empty: string;
}

type Seller = Pick<TopSellerRow, "name" | "quantity" | "total"> & {
  key: string;
  parent: string | null;
  productName?: string;
};

export function renderTopSellers(
  rows: TopSellerRow[],
  labels: TopSellersLabels,
  inCard = false,
): TemplateResult {
  if (rows.length === 0) {
    const message = emptyReadMessage(labels.empty);
    return inCard ? message : html`<wt-card data-test="top-sellers-empty">${message}</wt-card>`;
  }
  const sellers: Seller[] = rows.flatMap(({ variants, ...product }, index) => {
    const key = `seller-row-${index}`;
    return [
      { ...product, key, parent: null },
      ...variants.map((variant, variantIndex) => ({
        ...variant,
        key: `${key}-variant-${variantIndex}`,
        parent: key,
        productName: product.name,
      })),
    ];
  });
  const columns: DataTableColumn<Seller>[] = [
    {
      key: "product",
      label: labels.product,
      rowHeader: true,
      cell: ({ name, productName }) => {
        const context =
          productName === undefined
            ? nothing
            : html`<span part="seller-context">${productName}, </span>`;
        return html`<span part="seller-name"
          >${context}<span
            data-test=${productName === undefined ? "seller-name" : "variant-name"}
            title=${name}
            >${sellerWords(name)}</span
          ></span
        >`;
      },
      sortValue: (row) => row.name,
    },
    {
      key: "quantity",
      label: labels.quantity,
      numeric: true,
      choosable: "shown",
      cell: (row) => quantity(row.quantity),
      sortValue: (row) => Number(row.quantity),
    },
    {
      key: "total",
      label: labels.total,
      numeric: true,
      choosable: "shown",
      cell: (row) => formatMoney(row.total, currentLocale()),
      sortValue: (row) => Number(row.total),
    },
  ];
  return html`<wt-data-table
    report
    wrap-to-fit
    hide-tree-spacer
    data-test="top-sellers-table"
    aria-label=${labels.heading}
    viewKey=${labels.viewKey}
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
    .rows=${sellers}
    .columns=${columns}
    .rowKey=${(row: Seller) => row.key}
    .rowParent=${(row: Seller) => row.parent}
    .rowCollapsible=${() => false}
    .rowKeepsChildOrder=${() => true}
  ></wt-data-table>`;
}

// Keep whitespace outside each clipped word so a name can wrap between words.
function sellerWords(name: string): (string | TemplateResult)[] {
  return name
    .split(/(\s+)/u)
    .map((word, index) => (index % 2 ? word : html`<span part="seller-word">${word}</span>`));
}

export const topSellersStyles = css`
  wt-data-table[data-test="top-sellers-table"]::part(tree-cell) {
    display: block;
    contain: inline-size;
  }
  wt-data-table::part(seller-word) {
    display: inline-block;
    max-inline-size: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: top;
  }
  wt-data-table::part(seller-context) {
    ${visuallyHiddenStyles}
  }
`;
