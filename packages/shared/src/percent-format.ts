import { numberFormat } from "./number-format.js";

export function formatPercent(
  percent: number,
  locale: string,
  maximumFractionDigits = 2,
  minimumFractionDigits = 0,
): string {
  return numberFormat(locale, {
    style: "percent",
    maximumFractionDigits,
    minimumFractionDigits,
  }).format(percent / 100);
}
