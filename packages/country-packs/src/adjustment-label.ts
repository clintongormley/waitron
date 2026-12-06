import type { ReceiptLabels } from "@waitron/country";

/** A receipt's comp or discount as its wording needs it: a comp prints as 100%. */
export interface WordedAdjustment {
  kind: "comp" | "discount";
  percentBp?: number;
}

const percentFormatters = new Map<string, Intl.NumberFormat>();

export function adjustmentLabel(
  adjustment: WordedAdjustment,
  locale: string,
  label: ReceiptLabels,
): string {
  const percentBp = adjustment.kind === "comp" ? 10000 : adjustment.percentBp;
  if (percentBp === undefined) return label.discount;
  let formatter = percentFormatters.get(locale);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    percentFormatters.set(locale, formatter);
  }
  return `${label.discount} ${formatter.format(percentBp / 100)}%`;
}
