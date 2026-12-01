/**
 * The record type a correction by differences or a restatement of `original` files, or `undefined`
 * when none may.
 *
 * A full invoice (F1), or an R4 replacing one, must name a customer, and takes an R1 when the
 * corrective's `reason` is article 80 and an R4 otherwise; a simplified invoice (F2), or an R5
 * replacing one, takes an R5 for either reason and must name none. Every other original is
 * refused: an F3 (D1 of the correct-full-invoice plan), an earlier correction by differences, and a
 * restatement, whose "S" record is not a replacement (`replacement`, its sale's `replaces_original`).
 */
export function correctionRecordType(
  original: { tipo_factura: unknown; tipo_rectificativa: unknown; replacement: boolean },
  namesCustomer: boolean,
  reason: "article_80" | "other",
): "R1" | "R4" | "R5" | undefined {
  const replaced = original.tipo_rectificativa === "S" && original.replacement;
  if (
    namesCustomer &&
    (original.tipo_factura === "F1" || (original.tipo_factura === "R4" && replaced))
  ) {
    return reason === "article_80" ? "R1" : "R4";
  }
  if (
    !namesCustomer &&
    (original.tipo_factura === "F2" || (original.tipo_factura === "R5" && replaced))
  ) {
    return "R5";
  }
  return undefined;
}
