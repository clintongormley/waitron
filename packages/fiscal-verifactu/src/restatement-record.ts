import "./errors.js";
import { restate, sameFigures } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import type { FiledVersionFigures } from "@waitron/fiscal";
import { AppError, decimalToBasisPoints, decimalToCents, sumDecimals } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import type { AltaInput } from "@waitron/verifactu";
import { toDetalleDesglose } from "./detalle-desglose.js";
import { filedFiguresFor } from "./filed-figures.js";

type RestatementFields = Pick<
  AltaInput,
  "TipoRectificativa" | "Desglose" | "CuotaTotal" | "ImporteTotal" | "ImporteRectificacion"
>;

/**
 * `restatementFields` of the figures the newest version of `namedSaleId` files, whatever AEAT has
 * answered of it, once `replaced` is found to be them. Refuses `fiscal.correction_unsupported` with
 * `reason: "filed_figures_unreadable"` when those figures cannot be read, and
 * `"replaced_figures_differ"` when `replaced` is not them or names a rate twice.
 */
export async function restatementFor(
  tx: Transaction,
  namedSaleId: SaleId,
  restatement: { replaced: FiledVersionFigures; restated: FiledVersionFigures },
  change: FiledVersionFigures,
  original: { saleId: string; tipoFactura: string },
): Promise<RestatementFields> {
  const filed = (await filedFiguresFor(tx, [namedSaleId])).get(namedSaleId);
  if (filed?.readable !== true) {
    throw new AppError("fiscal.correction_unsupported", {
      ...original,
      reason: "filed_figures_unreadable",
    });
  }
  if (!ratesOnce(restatement.replaced) || !sameFigures(filed.newest, restatement.replaced)) {
    throw new AppError("fiscal.correction_unsupported", {
      ...original,
      reason: "replaced_figures_differ",
    });
  }
  return restatementFields(
    { replaced: filed.newest, restated: restatement.restated },
    change,
    original,
  );
}

/** Whether `figures` names each rate once; `sameFigures` keeps only a rate's last line. */
function ratesOnce(figures: FiledVersionFigures): boolean {
  const rates = figures.vatBreakdown.map((line) => decimalToBasisPoints(line.rate));
  return new Set(rates).size === rates.length;
}

/**
 * The record fields of a restatement, a corrective by substitution (AEAT's option 1): the restated
 * figures, and in `ImporteRectificacion` the base and VAT of the version it replaces. Refuses
 * `fiscal.correction_unsupported` with `reason: "restated_figures_invalid"` unless `restated` is
 * `restate(replaced, change)`, rate by rate in whole cents and in any order, with each rate once in
 * both, a total above zero and no negative base or VAT.
 */
export function restatementFields(
  restatement: { replaced: FiledVersionFigures; restated: FiledVersionFigures },
  change: FiledVersionFigures,
  original: { saleId: string; tipoFactura: string },
): RestatementFields {
  const { replaced, restated } = restatement;
  const valid =
    ratesOnce(replaced) &&
    ratesOnce(restated) &&
    sameFigures(restated, restate(replaced, change)) &&
    decimalToCents(restated.total) > 0 &&
    restated.vatBreakdown.every(
      (line) => decimalToCents(line.base) >= 0 && decimalToCents(line.tax) >= 0,
    );
  if (!valid) {
    throw new AppError("fiscal.correction_unsupported", {
      ...original,
      reason: "restated_figures_invalid",
    });
  }
  return {
    TipoRectificativa: "S",
    Desglose: restated.vatBreakdown.map(toDetalleDesglose),
    CuotaTotal: sumDecimals(restated.vatBreakdown.map((line) => line.tax)),
    ImporteTotal: restated.total,
    ImporteRectificacion: {
      BaseRectificada: sumDecimals(replaced.vatBreakdown.map((line) => line.base)),
      CuotaRectificada: sumDecimals(replaced.vatBreakdown.map((line) => line.tax)),
    },
  };
}
