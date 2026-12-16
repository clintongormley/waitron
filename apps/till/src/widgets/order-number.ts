import { css, html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";

/** The bracket sits inside the host's bold number span, so it sets normal weight itself. */
export const orderNumberStyles = css`
  .order-number-label {
    white-space: nowrap;
  }
  .was {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
    white-space: nowrap;
  }
`;

export function orderNumberWords(n: number, formerNumbers?: number[], localized = false) {
  const was =
    formerNumbers && formerNumbers.length > 0
      ? t("order.was_numbers").replace("{numbers}", () => formerNumbers.join(", "))
      : null;
  const label = localized ? t("find_page.order_number").replace("{number}", String(n)) : `#${n}`;
  return { label, was };
}

export function orderNumber(
  n: number,
  formerNumbers?: number[],
  localized = false,
): TemplateResult {
  const { label, was } = orderNumberWords(n, formerNumbers, localized);
  return html`${localized ? html`<span class="order-number-label">${label}</span>` : label}${
    was === null ? nothing : html` <span class="was">${was}</span>`
  }`;
}

/** An open order's number as the held-orders list writes it from the order's `listing` there,
 * then the order's name; undefined with no number. */
export function namedOrderNumber(
  n: number | undefined,
  name: string | null | undefined,
  listing: { formerNumbers?: number[] } | undefined,
): TemplateResult | undefined {
  if (n === undefined) return undefined;
  return html`${orderNumber(n, listing?.formerNumbers, true)}${name ? ` · ${name}` : nothing}`;
}
