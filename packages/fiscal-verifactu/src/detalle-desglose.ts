import type { VatBreakdownLine } from "@waitron/fiscal";
import type { DetalleDesgloseInput } from "@waitron/verifactu";

/**
 * One filed VAT line. "S1" is sujeta y no exenta, sin inversión del sujeto pasivo, the ordinary
 * domestic sale; a rectificativa por diferencias files the same shape with negative figures. No
 * exempt, reverse-charge or recargo de equivalencia line is filed today. `Impuesto` is omitted,
 * which AEAT reads as IVA, and IVA requires a regime: "01" is the general regime (AEAT
 * validation §3.1.3.15.6, enforced by `@waitron/verifactu` from 0.2.0). Not a huella input.
 */
export function toDetalleDesglose(line: VatBreakdownLine): DetalleDesgloseInput {
  return {
    ClaveRegimen: "01",
    CalificacionOperacion: "S1",
    BaseImponibleOimporteNoSujeto: line.base,
    TipoImpositivo: line.rate,
    CuotaRepercutida: line.tax,
  };
}
