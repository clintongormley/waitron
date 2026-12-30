import { prefixOf, seriesCodesWith, type HeldCodes, type SeriesCodes } from "@waitron/shared";
import type { SharedTaxId } from "@waitron/ui/src/shared-tax-id-fields.js";

export function sharedTaxIdFrom(held: HeldCodes): SharedTaxId {
  const letters = prefixOf(held);
  return { on: letters !== "", letters };
}

/** Off, codes without a prefix stay as they came, such as an import's own. */
export const seriesCodesToSend = (held: HeldCodes, { on, letters }: SharedTaxId): SeriesCodes =>
  seriesCodesWith(held, on ? letters : "");
