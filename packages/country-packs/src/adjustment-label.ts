import type { ReceiptLabels } from "@waitron/country";
import { formatPercent } from "@waitron/shared";

/** A receipt's comp or discount as its wording needs it: a comp prints as 100%. */
export interface WordedAdjustment {
  kind: "comp" | "discount";
  percentBp?: number;
}

export function adjustmentLabel(
  adjustment: WordedAdjustment,
  locale: string,
  label: ReceiptLabels,
): string {
  const percentBp = adjustment.kind === "comp" ? 10000 : adjustment.percentBp;
  if (percentBp === undefined) return label.discount;
  return `${label.discount} ${formatPercent(percentBp / 100, locale)}`;
}
