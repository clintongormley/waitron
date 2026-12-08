import { css, html, nothing } from "lit";
import type { Product } from "../api/client.js";
import { t } from "../i18n/t.js";
import { countOf } from "./count-text.js";
import "@waitron/ui/src/components/wt-lozenge.js";

export const productRowStyles = css`
  wt-data-table::part(thumb-frame),
  wt-data-table::part(thumb-placeholder),
  wt-data-table::part(color-swatch) {
    inline-size: var(--products-media-size);
    block-size: var(--products-media-size);
  }
  wt-data-table::part(product-media) {
    align-items: center;
    justify-content: center;
  }
  wt-data-table[wrap-to-fit]::part(tree-toggle) {
    flex-shrink: 0;
  }
  wt-data-table::part(variant-cell) {
    padding-inline-start: var(--wt-space-4);
  }
  wt-data-table[narrow]::part(variant-cell) {
    /* A variant follows its parent's full-width toggle with a small indent. */
    padding-inline-start: calc(
      var(--wt-tap-min) - var(--products-toggle-overhang) - var(--tree-arrow-width) +
        var(--wt-space-2)
    );
  }
  wt-data-table:not([narrow])::part(name-stack) {
    flex-flow: row wrap;
    align-items: baseline;
    column-gap: var(--wt-space-2);
  }
  wt-data-table::part(row-labels) {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--wt-space-2);
    align-items: baseline;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table:not([data-phone])::part(name-and-status) {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--wt-space-2);
    /* Adds back the badge's negative block margin, so a wrapped badge sits a full gap below. */
    row-gap: calc(var(--wt-space-2) + var(--wt-space-1));
  }
  wt-data-table:not([data-phone])::part(unavailable-label) {
    /* Cancels the badge's block padding so it does not make the name's line taller. */
    margin-block: calc(-1 * var(--wt-space-1));
  }
  wt-data-table::part(product-name),
  wt-data-table::part(variant-name) {
    font-weight: var(--wt-font-weight-normal);
  }
  wt-data-table::part(unavailable-count) {
    color: var(--wt-color-danger);
  }
  wt-data-table[data-phone]::part(unavailable-total) {
    display: inline-block;
    max-inline-size: 100%;
  }
  wt-data-table[data-phone]::part(availability-switch) {
    --wt-switch-track-offset: calc(var(--wt-tap-min) - var(--wt-space-6));
  }
  wt-data-table[data-phone]::part(column-actions)::before,
  wt-data-table[data-phone]::part(products-cell)::before {
    inset-inline-start: calc(var(--wt-space-2) - var(--wt-table-cell-padding-inline));
  }
  wt-data-table[data-phone]::part(column-actions),
  wt-data-table[data-phone]::part(product-menu-trigger) {
    /* Shift the centred icon by half the divider inset without shrinking the tap target. */
    text-indent: calc(var(--wt-space-2) - var(--wt-table-cell-padding-inline));
  }
  wt-data-table[data-phone]::part(unavailable-label) {
    --wt-lozenge-plain: true;
    max-inline-size: 100%;
  }
  wt-data-table::part(phone-row-labels) {
    /* This line can use the gap between Name and Price. */
    margin-inline-end: calc(-2 * var(--wt-table-cell-padding-inline));
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--wt-space-2);
    overflow: hidden;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table[phone-rows]::part(unavailable-label) {
    --wt-lozenge-plain: true;
    margin-block: 0;
  }
  wt-data-table::part(phone-variant-name),
  wt-data-table::part(phone-variant-status) {
    display: block;
    padding-inline-start: var(--wt-space-5);
  }
  wt-data-table::part(phone-variant-name) {
    font-weight: var(--wt-font-weight-normal);
  }
  wt-data-table[phone-rows]::part(phone-row-end) {
    min-inline-size: 0;
    max-inline-size: 50%;
  }
  wt-data-table[phone-rows]::part(price-layout) {
    display: block;
    padding-block-start: 0;
    white-space: normal;
    font-variant-numeric: tabular-nums;
  }
  wt-data-table[phone-rows]::part(price-unit) {
    white-space: nowrap;
  }
  wt-data-table::part(inherited-allergens),
  wt-data-table::part(inherited-price) {
    color: var(--wt-color-text-muted);
  }
  wt-data-table {
    --products-unit-width: calc(var(--wt-tap-min) + var(--wt-space-2));
  }
  wt-data-table::part(column-available) {
    inline-size: 0;
  }
  wt-data-table:not([narrow])::part(column-price) {
    inline-size: calc(var(--wt-tap-min) * 4 + var(--wt-space-4));
  }
  wt-data-table:not([narrow])::part(column-sort-price),
  wt-data-table:not([narrow])::part(price-layout) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--products-unit-width);
    column-gap: var(--wt-space-1);
    inline-size: 100%;
  }
  wt-data-table:not([narrow])::part(column-sort-price) {
    box-sizing: content-box;
  }
  wt-data-table:not([narrow])::part(price-layout) {
    align-items: last baseline;
  }
  wt-data-table::part(column-heading-price),
  wt-data-table::part(price-layout) {
    text-align: end;
  }
  wt-data-table[narrow]::part(column-price) {
    inline-size: calc(var(--wt-tap-min) * 2 + var(--wt-space-1));
  }
  wt-data-table[narrow][data-phone]:not([data-list])::part(column-price) {
    inline-size: calc(var(--wt-tap-min) * 2 - var(--wt-space-1));
  }
  wt-data-table[narrow][data-list]::part(column-price) {
    inline-size: calc(var(--wt-tap-min) + var(--wt-space-6) + var(--wt-space-1) / 2);
  }
  wt-data-table[narrow]::part(column-sort-price) {
    flex-direction: row-reverse;
  }
  wt-data-table[narrow]::part(price-layout) {
    display: block;
  }
  wt-data-table[narrow]::part(price-unit) {
    display: inline-block;
    max-inline-size: 100%;
  }
  wt-data-table::part(price-amount) {
    white-space: normal;
  }
  wt-data-table::part(price-unit) {
    text-align: start;
    overflow-wrap: anywhere;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table::part(vat-note) {
    grid-column: 1 / -1;
  }
`;

export function productDetailText(text: string) {
  return text ? html`<span part="product-detail product-detail-text">${text}</span>` : nothing;
}

export function unavailableLabel(available: boolean, tone: "neutral" | "danger" = "neutral") {
  return available
    ? nothing
    : html`<wt-lozenge
        part="unavailable-label"
        tone=${tone}
        data-test="availability-badge"
        data-state="unavailable"
        >${t("product.unavailable_badge")}</wt-lozenge
      >`;
}

export function unavailableCount(count: number) {
  return count
    ? html`<span part="unavailable-count"
        >${" · "}<span part="unavailable-total"
          >${countOf("product.unavailable_count", count)}</span
        ></span
      >`
    : nothing;
}

export function productVariantCounts(product: Product) {
  const variants = product.variants.filter(({ active }) => active);
  return {
    label: variants.length ? countOf("product.variant_count", variants.length) : undefined,
    unavailable: variants.filter(({ available }) => !available).length,
  };
}

export function productRowLabelItems(product: Product) {
  const ordering =
    product.ordering === "staff_only"
      ? t("product.ordering_staff_only")
      : product.ordering === "not_sold_separately"
        ? t("product.not_sold_separately")
        : "";
  return [
    product.modifiers.length ? html`<span>${t("editor.modifiers")}</span>` : nothing,
    ordering ? html`<span>${ordering}</span>` : nothing,
  ].filter((label) => label !== nothing);
}

export function productRowLabels(product: Product) {
  const { label, unavailable } = productVariantCounts(product);
  const labels = productRowLabelItems(product);
  if (label)
    labels.unshift(
      html`<span part="variant-count" data-test="variant-count"
        >${label}${unavailableCount(unavailable)}</span
      >`,
    );
  return labels.length ? html`<span part="row-labels">${labels}</span>` : nothing;
}
