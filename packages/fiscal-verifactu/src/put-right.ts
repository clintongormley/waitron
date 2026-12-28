// Browser-safe: the Fiscal filing screen reaches this file, so it imports types only
// (scripts/dashboard-browser-purity.test.ts).
import type { FilingCaseView } from "./filing-overview-types.js";

export type PutRight =
  | { kind: "record-correction" }
  /** The same invoice filed again, unchanged. */
  | { kind: "resend" }
  | { kind: "replacement-invoice" }
  | { kind: "repeat-correction" }
  | {
      kind: "none";
      why: "full-invoice" | "not-yet" | "voided" | "set-aside" | "credit" | "reissued";
    };

/** The parts of a case `putRightFor` reads. */
export interface PutRightCase {
  cause: FilingCaseView["cause"];
  cancelledNeverHeld?: boolean;
  receiptCredit: boolean;
  receiptAndInvoiceHeld: boolean;
  everyFilingRefused: boolean;
  lookups: readonly unknown[];
  correction: boolean;
  madeFromReceipt: string | null;
  evidence: Pick<FilingCaseView["evidence"], "codigo" | "mensaje">;
  record: Pick<FilingCaseView["record"], "tipoRegistro" | "tipoFactura">;
  submission: Pick<
    NonNullable<FilingCaseView["submission"]>,
    "estado" | "codigoError" | "mensajeError"
  > | null;
}

/** AEAT's own technical faults with one record. The same record is sent again by itself (./drain.ts),
 * never a new one: AEAT may hold it, and would then hold a different one under its number. */
export const AGENCY_FAULT_CODES: readonly string[] = ["1241", "1243", "1256", "1288"];

const NOT_YET: PutRight = { kind: "none", why: "not-yet" };
const REISSUED: PutRight = { kind: "none", why: "reissued" };

/**
 * Whether a full invoice (F1) AEAT refused for a future date can be replaced with an R4 "S". The
 * server's remedy policy (`record-remedy-routes.ts`) and the Fiscal filing page follow this too.
 */
export const FULL_INVOICE_REPLACEMENT_ON: boolean = true;

/**
 * Which fix the Fiscal filing page offers for a case. The first check repeats the case and delivery
 * checks the server makes before a remedy (`record-remedy.ts`, `record-remedy-corrective.ts`); the
 * server still makes its own.
 */
export function putRightFor(
  view: PutRightCase,
  {
    fullInvoiceReplacement = FULL_INVOICE_REPLACEMENT_ON,
  }: { fullInvoiceReplacement?: boolean } = {},
): PutRight {
  if (view.cancelledNeverHeld === true) {
    if (view.cause === "fiscal.anulacion_retenida") return { kind: "none", why: "set-aside" };
    if (view.cause === "fiscal.registro_rechazado" && view.record.tipoRegistro === "alta")
      return { kind: "none", why: "voided" };
  }
  const code = view.evidence.codigo;
  if (
    view.cause !== "fiscal.registro_rechazado" ||
    view.submission?.estado !== "rechazado" ||
    code === null ||
    String(code) !== view.submission.codigoError ||
    AGENCY_FAULT_CODES.includes(String(code)) ||
    view.record.tipoRegistro !== "alta"
  )
    return NOT_YET;
  const none = view.madeFromReceipt === null ? NOT_YET : REISSUED;
  if (code === 1112) {
    const replace: PutRight = view.everyFilingRefused ? { kind: "replacement-invoice" } : none;
    if (view.receiptCredit)
      return view.receiptAndInvoiceHeld ? replace : { kind: "none", why: "credit" };
    if (view.correction) return view.everyFilingRefused ? { kind: "repeat-correction" } : none;
    if (view.record.tipoFactura === "F2") return replace;
    if (fullInvoiceReplacement) return view.record.tipoFactura === "F1" ? replace : none;
    if (view.record.tipoFactura === "F1" || view.record.tipoFactura === "F3")
      return view.madeFromReceipt === null ? { kind: "none", why: "full-invoice" } : REISSUED;
    return none;
  }
  // AEAT holds another record under this number, as after a restore from an older backup.
  if (view.lookups.length > 0) return none;
  if (code === 1100) {
    // A description fix is refused again when AEAT objected to some other field.
    const message = view.submission.mensajeError ?? view.evidence.mensaje ?? "";
    if (message.toLowerCase().includes("descripcionoperacion"))
      return { kind: "record-correction" };
  }
  // A resend says AEAT holds nothing under the number: not so for a duplicate, or once it took in
  // another version.
  return code === 3000 || !view.everyFilingRefused ? none : { kind: "resend" };
}

/* `@waitron/verifactu`'s `validate` refuses these in `DescripcionOperacion` (`DESCRIPCION_LENGTH`,
 * counted in code points, and `CONTROL_CHAR`); ./put-right.test.ts compares this copy with its
 * verdict. */
const DESCRIPTION_MAX = 500;
// eslint-disable-next-line no-control-regex -- deliberately matching control characters
const CONTROL_CHARACTER = /[\x00-\x08\x0B\x0C\x0E-\x1F]/;

/** What the library's record check would refuse in an operation description, before it is sent. */
export function descriptionProblem(description: string): "too_long" | "control_character" | null {
  if ([...description].length > DESCRIPTION_MAX) return "too_long";
  return CONTROL_CHARACTER.test(description) ? "control_character" : null;
}
