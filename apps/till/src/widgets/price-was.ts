import { css, html, type TemplateResult } from "lit";
import { compareDecimal, formatMoney, type Decimal } from "@waitron/shared";
import { visuallyHiddenStyles } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";

export const priceWasStyles = css`
  .list-total {
    color: var(--wt-color-text-muted);
  }

  .visually-hidden {
    ${visuallyHiddenStyles}
    clip-path: inset(50%);
  }
`;

/** A line's total; after a give-away or a discount, the total it had first, struck through. */
export function lineTotal(
  before: Decimal,
  now: Decimal,
  className = "line-total",
  text = formatMoney(now, currentLocale()),
  inMenu = false,
  prefix = "",
): TemplateResult {
  if (compareDecimal(before, now) === 0)
    return html`<span class=${className} ?data-in-menu=${inMenu}>${text}</span>`;
  return html`<span class=${className} ?data-in-menu=${inMenu}
    ><span class="visually-hidden" data-price-was>${t("table.price_was")} </span
    ><s class="list-total">${prefix}${formatMoney(before, currentLocale())}</s> ${text}</span
  >`;
}

/** The price of a dish coming off the bill, struck through, with nothing in its place. */
export function priceComingOff(amount: Decimal, className = "line-total"): TemplateResult {
  return html`<span class=${className}
    ><span class="visually-hidden" data-price-was>${t("table.price_was")} </span
    ><s class="list-total">${formatMoney(amount, currentLocale())}</s></span
  >`;
}
