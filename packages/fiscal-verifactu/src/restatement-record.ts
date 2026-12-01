import "./errors.js";
import { restate, sameFigures } from "@waitron/core";
import type { FiledVersionFigures } from "@waitron/fiscal";
import { AppError, decimalToBasisPoints, decimalToCents, sumDecimals } from "@waitron/shared";
import type { AltaInput } from "@waitron/verifactu";
import { toDetalleDesglose } from "./detalle-desglose.js";

/**
 * The record fields of a restatement, a corrective by substitution (AEAT's option 1): the restated
 * figures, and in `ImporteRectificacion` the base and VAT of the version it replaces. Refuses
 * `fiscal.correction_unsupported` with `reason: "restated_figures_invalid"` unless `restated` is
 * `restate(replaced, change)`, rate by rate in whole cents and in any order, with each rate once,
 * a total above zero and no negative base or VAT.
 */
export function restatementFields(
  restatement: { replaced: FiledVersionFigures; restated: FiledVersionFigures },
  change: FiledVersionFigures,
  original: { saleId: string; tipoFactura: string },
): Pick<
  AltaInput,
  "TipoRectificativa" | "Desglose" | "CuotaTotal" | "ImporteTotal" | "ImporteRectificacion"
> {
  const { replaced, restated } = restatement;
  const rates = restated.vatBreakdown.map((line) => decimalToBasisPoints(line.rate));
  const valid =
    new Set(rates).size === rates.length &&
    sameFigures(restated, restate(replaced, change)) &&
    decimalToCents(restated.total) > 0 &&
    restated.vatBreakdown.every(
      (line) => decimalToCents(line.base) >= 0 && decimalToCents(line.tax) >= 0,
    );
  if (!valid) {
    throw new AppError("fiscal.correction_unsupported", {
      saleId: original.saleId,
      tipoFactura: original.tipoFactura,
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
