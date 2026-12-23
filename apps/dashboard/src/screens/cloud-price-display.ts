import { centsToDecimal, formatMoney, formatPercent } from "@waitron/shared";
import type { CloudBilling } from "../api/cloud-api.js";
import { currentLocale } from "../i18n/t.js";

/** How Cloud services writes Cloud's prices, and the VAT rate once prices are published. */
export function priceDisplay(prices: CloudBilling["prices"] | undefined) {
  const locale = currentLocale();
  const money = (cents: number) => formatMoney(String(centsToDecimal(cents)), locale);
  const vat =
    prices?.status === "published" ? formatPercent(prices.vatRateBasisPoints / 100, locale) : "";
  return { money, vat };
}
