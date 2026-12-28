import { describe, expect, it } from "vitest";
import { buildAltaRecord, validate } from "@waitron/verifactu";
import type { FilingCaseView } from "./filing-overview-types.js";
import { descriptionProblem, FULL_INVOICE_REPLACEMENT_ON, putRightFor } from "./put-right.js";

function refused(
  code: number,
  {
    tipoFactura = "F2",
    mensaje = null,
    mensajeError = null,
  }: { tipoFactura?: string; mensaje?: string | null; mensajeError?: string | null } = {},
): FilingCaseView {
  return {
    registroId: "r1",
    cause: "fiscal.registro_rechazado",
    openedAt: "2026-11-13T10:00:00.000Z",
    evidence: { codigo: code, mensaje, csv: null },
    record: {
      tipoRegistro: "alta",
      idEmisorFactura: "89890001K",
      numSerieFactura: "A/1",
      fechaExpedicionFactura: "13-11-2026",
      tipoFactura,
      importeTotal: "12.10",
      cuotaTotal: "1.10",
      descripcionOperacion: "Venta en establecimiento",
      huella: "H",
      anteriorHuella: null,
      fechaHoraHusoGenRegistro: "2026-11-13T11:00:00+01:00",
      numeroInstalacion: "1",
    },
    submission: {
      estado: "rechazado",
      codigoError: String(code),
      mensajeError,
      enviadoEn: "2026-11-13T10:00:00.000Z",
    },
    conflicts: [],
    lookups: [],
    heldBehind: 0,
    cancelledNeverHeld: false,
    receiptCredit: false,
    receiptAndInvoiceHeld: false,
    everyFilingRefused: true,
    correction: false,
    creditOf: null,
    madeFromReceipt: null,
  };
}

const RESEND = { kind: "resend" };
const DESCRIPTION_MESSAGE = "Valor o tipo incorrecto del campo: DescripcionOperacion";

describe("putRightFor, code 1112 (issue date in the future)", () => {
  it("offers the replacement corrective for a simplified invoice", () => {
    expect(putRightFor(refused(1112))).toEqual({ kind: "replacement-invoice" });
  });
  it("switches full-invoice replacement on by default", () => {
    expect(FULL_INVOICE_REPLACEMENT_ON).toBe(true);
  });
  it.each(["F1", "F3"])(
    "names the full-invoice corrective for %s while full-invoice replacement is off",
    (tipoFactura) => {
      expect(
        putRightFor(refused(1112, { tipoFactura }), { fullInvoiceReplacement: false }),
      ).toEqual({ kind: "none", why: "full-invoice" });
    },
  );
  it("offers the replacement corrective for a full invoice by default", () => {
    expect(putRightFor(refused(1112, { tipoFactura: "F1" }))).toEqual({
      kind: "replacement-invoice",
    });
  });
  it("offers nothing yet for an exchanged ticket (F3) by default", () => {
    expect(putRightFor(refused(1112, { tipoFactura: "F3" }))).toEqual({
      kind: "none",
      why: "not-yet",
    });
  });
  it("offers no replacement for a simplified invoice AEAT once took in an earlier version of", () => {
    expect(putRightFor({ ...refused(1112), everyFilingRefused: false })).toEqual({
      kind: "none",
      why: "not-yet",
    });
  });
  it("offers no replacement for a full invoice AEAT once took in an earlier version of, with full-invoice replacement on", () => {
    expect(
      putRightFor(
        { ...refused(1112, { tipoFactura: "F1" }), everyFilingRefused: false },
        { fullInvoiceReplacement: true },
      ),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it("offers no replacement for a credit AEAT once took in an earlier version of, though its receipt and full invoice are held", () => {
    expect(
      putRightFor({
        ...refused(1112),
        receiptCredit: true,
        receiptAndInvoiceHeld: true,
        everyFilingRefused: false,
      }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it.each(["R1", "R5"])("offers nothing yet for a refused corrective %s", (tipoFactura) => {
    expect(putRightFor(refused(1112, { tipoFactura }))).toEqual({ kind: "none", why: "not-yet" });
  });
});

describe("putRightFor, a correction AEAT refused", () => {
  const correction = (code: number) => ({
    ...refused(code, { tipoFactura: "R5" }),
    correction: true,
  });
  it("offers to issue one refused 1112 again", () => {
    expect(putRightFor(correction(1112))).toEqual({ kind: "repeat-correction" });
  });
  it("offers nothing once AEAT took in an earlier version of it, and a resend for another code", () => {
    const none = { kind: "none", why: "not-yet" };
    expect(putRightFor({ ...correction(1112), everyFilingRefused: false })).toEqual(none);
    expect(putRightFor(correction(1105))).toEqual(RESEND);
  });
});

describe("putRightFor, the credit that cancelled a receipt made a full invoice (N10)", () => {
  it("offers no replacement for a credit refused 1112 while its receipt and full invoice are not both held", () => {
    expect(putRightFor({ ...refused(1112), receiptCredit: true })).toEqual({
      kind: "none",
      why: "credit",
    });
  });
  it("offers the replacement for a credit refused 1112 once AEAT holds its receipt and full invoice", () => {
    expect(
      putRightFor({ ...refused(1112), receiptCredit: true, receiptAndInvoiceHeld: true }),
    ).toEqual({ kind: "replacement-invoice" });
  });
  it("offers to send again a credit refused 1105", () => {
    expect(
      putRightFor({ ...refused(1105), receiptCredit: true, receiptAndInvoiceHeld: true }),
    ).toEqual(RESEND);
  });
  it("offers the description fix for a credit refused 1100 for its description", () => {
    expect(
      putRightFor({
        ...refused(1100, { mensajeError: DESCRIPTION_MESSAGE }),
        receiptCredit: true,
      }),
    ).toEqual({ kind: "record-correction" });
  });
  it("offers no replacement for a credit refused 1112 and not yet held while full-invoice replacement is off", () => {
    expect(
      putRightFor({ ...refused(1112), receiptCredit: true }, { fullInvoiceReplacement: false }),
    ).toEqual({ kind: "none", why: "credit" });
  });
  it("offers the replacement for a held credit refused 1112 while full-invoice replacement is off", () => {
    expect(
      putRightFor(
        { ...refused(1112), receiptCredit: true, receiptAndInvoiceHeld: true },
        { fullInvoiceReplacement: false },
      ),
    ).toEqual({ kind: "replacement-invoice" });
  });
  it("says not yet for a credit's case that is not a refusal", () => {
    expect(
      putRightFor({ ...refused(1112), cause: "fiscal.huella_divergente", receiptCredit: true }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
});

describe("putRightFor, a full invoice made from a receipt (N16)", () => {
  const madeFrom = (found: FilingCaseView): FilingCaseView => ({
    ...found,
    record: { ...found.record, tipoFactura: "F1" },
    madeFromReceipt: "FS/123",
  });
  const REISSUED = { kind: "none", why: "reissued" };

  it("names the receipt for a refusal of a future date while full-invoice replacement is off", () => {
    expect(putRightFor(madeFrom(refused(1112)), { fullInvoiceReplacement: false })).toEqual(
      REISSUED,
    );
  });
  it("offers the replacement corrective for a future date by default", () => {
    expect(putRightFor(madeFrom(refused(1112)))).toEqual({ kind: "replacement-invoice" });
  });
  it("offers to send it again for any other refusal", () => {
    expect(putRightFor(madeFrom(refused(1105)))).toEqual(RESEND);
    expect(
      putRightFor(
        madeFrom(refused(1100, { mensajeError: "Valor o tipo incorrecto del campo: NombreRazon" })),
      ),
    ).toEqual(RESEND);
  });
  it("offers the description fix for a refusal of its description", () => {
    expect(putRightFor(madeFrom(refused(1100, { mensajeError: DESCRIPTION_MESSAGE })))).toEqual({
      kind: "record-correction",
    });
  });
  it("says not yet for a case that is not a refusal", () => {
    expect(putRightFor({ ...madeFrom(refused(1105)), cause: "fiscal.huella_divergente" })).toEqual({
      kind: "none",
      why: "not-yet",
    });
  });
  it("says not yet once the latest delivery is no longer the refusal", () => {
    const found = madeFrom(refused(1112));
    expect(
      putRightFor({ ...found, submission: { ...found.submission!, estado: "pendiente" } }),
    ).toEqual({ kind: "none", why: "not-yet" });
    expect(
      putRightFor({ ...found, submission: { ...found.submission!, codigoError: "1105" } }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
});

describe("putRightFor, code 1100 (a field has a wrong value or type)", () => {
  it("offers the correction record when the latest message names DescripcionOperacion", () => {
    expect(putRightFor(refused(1100, { mensajeError: DESCRIPTION_MESSAGE }))).toEqual({
      kind: "record-correction",
    });
  });
  it("ignores case in the field's name", () => {
    expect(
      putRightFor(refused(1100, { mensajeError: "campo descripcionoperacion incorrecto" })),
    ).toEqual({ kind: "record-correction" });
  });
  it("reads the case's opening message when there is no later one", () => {
    expect(putRightFor(refused(1100, { mensaje: DESCRIPTION_MESSAGE }))).toEqual({
      kind: "record-correction",
    });
  });
  it("reads the latest message over the opening one", () => {
    expect(
      putRightFor(
        refused(1100, {
          mensaje: DESCRIPTION_MESSAGE,
          mensajeError: "Valor o tipo incorrecto del campo: NombreRazon",
        }),
      ),
    ).toEqual(RESEND);
  });
  it("offers a resend when the message names another field", () => {
    expect(
      putRightFor(
        refused(1100, { mensajeError: "Valor o tipo incorrecto del campo: NombreRazon" }),
      ),
    ).toEqual(RESEND);
  });
  it("offers a resend when there is no message", () => {
    expect(putRightFor(refused(1100))).toEqual(RESEND);
  });
  it("offers a resend for an empty message", () => {
    expect(putRightFor(refused(1100, { mensajeError: "" }))).toEqual(RESEND);
  });
  it("offers the correction record for a full invoice too", () => {
    expect(
      putRightFor(refused(1100, { tipoFactura: "F1", mensajeError: DESCRIPTION_MESSAGE })),
    ).toEqual({ kind: "record-correction" });
  });
});

describe("putRightFor, sending the same invoice again", () => {
  it("offers to send again a receipt refused 1243 and a full invoice refused 1121", () => {
    expect(putRightFor(refused(1243))).toEqual(RESEND);
    expect(putRightFor(refused(1121, { tipoFactura: "F1" }))).toEqual(RESEND);
  });
  it("offers no resend while AEAT may hold another version of the invoice", () => {
    const none = { kind: "none", why: "not-yet" };
    expect(putRightFor({ ...refused(1243), everyFilingRefused: false })).toEqual(none);
  });
  it.each([
    ["resend", refused(1243)],
    ["description fix", refused(1100, { mensajeError: DESCRIPTION_MESSAGE })],
  ])("offers no %s once a look-up found the invoice at AEAT", (_, view) => {
    const found = {
      invoice: { IDEmisorFactura: "89890001K", NumSerieFactura: "A/1", FechaExpedicionFactura: "" },
      ...{ reference: null, state: "Correcto", fingerprint: "OTHER", system: null },
      recordedAt: "2026-11-13T10:05:00.000Z",
    };
    expect(putRightFor({ ...view, lookups: [found] })).toEqual({ kind: "none", why: "not-yet" });
  });
});

describe("putRightFor, cases no fix applies to", () => {
  const description = refused(1100, { mensajeError: DESCRIPTION_MESSAGE });
  it("offers nothing when the code now differs from the code the case opened with", () => {
    expect(
      putRightFor({
        ...description,
        submission: { ...description.submission!, codigoError: "1104" },
      }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it("offers nothing when the case opened with no code", () => {
    expect(
      putRightFor({ ...description, evidence: { ...description.evidence, codigo: null } }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it("offers nothing for an accepted-with-errors case", () => {
    expect(
      putRightFor({
        ...description,
        cause: "fiscal.aceptado_con_errores",
        submission: { ...description.submission!, estado: "aceptado_con_errores" },
      }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it("offers nothing when the delivery is no longer refused", () => {
    expect(
      putRightFor({
        ...description,
        submission: { ...description.submission!, estado: "pendiente" },
      }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it("offers nothing when the case has no delivery", () => {
    expect(putRightFor({ ...description, submission: null })).toEqual({
      kind: "none",
      why: "not-yet",
    });
  });
  it("offers nothing for a cancellation", () => {
    expect(
      putRightFor({ ...description, record: { ...description.record, tipoRegistro: "anulacion" } }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it("offers nothing for a duplicate (3000)", () => {
    expect(putRightFor(refused(3000, { mensajeError: DESCRIPTION_MESSAGE }))).toEqual({
      kind: "none",
      why: "not-yet",
    });
  });
  it("offers nothing for a full invoice whose cause is not a refusal", () => {
    expect(
      putRightFor({ ...refused(1112, { tipoFactura: "F1" }), cause: "fiscal.huella_divergente" }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
});

describe("putRightFor, an invoice cancelled in Waitron that AEAT never held", () => {
  const description = refused(1100, { mensajeError: DESCRIPTION_MESSAGE });
  it.each([
    ["a wrong description", description],
    ["a future date", refused(1112)],
  ])("offers nothing for its refused original, refused for %s", (_name, found) => {
    expect(putRightFor({ ...found, cancelledNeverHeld: true })).toEqual({
      kind: "none",
      why: "voided",
    });
  });
  const setAside: FilingCaseView = {
    ...description,
    cause: "fiscal.anulacion_retenida",
    evidence: { codigo: null, mensaje: null, csv: null },
    record: { ...description.record, tipoRegistro: "anulacion", tipoFactura: null },
    submission: { estado: "retenido", codigoError: null, mensajeError: null, enviadoEn: null },
  };
  it("says its set-aside cancellation needs nothing sent", () => {
    expect(putRightFor({ ...setAside, cancelledNeverHeld: true })).toEqual({
      kind: "none",
      why: "set-aside",
    });
  });
  it("keeps the general answer for a set-aside cancellation of an invoice AEAT may hold", () => {
    expect(putRightFor(setAside)).toEqual({ kind: "none", why: "not-yet" });
  });
  it("keeps the general answer for a refused cancellation of such an invoice", () => {
    expect(
      putRightFor({
        ...description,
        record: { ...description.record, tipoRegistro: "anulacion" },
        cancelledNeverHeld: true,
      }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
  it("keeps the general answer for a conflict on such an invoice", () => {
    expect(
      putRightFor({ ...description, cause: "fiscal.huella_divergente", cancelledNeverHeld: true }),
    ).toEqual({ kind: "none", why: "not-yet" });
  });
});

describe("descriptionProblem, the case dialog's copy of the library's description checks", () => {
  /** The library's own verdict on a record carrying `description`, for the codes the copy repeats. */
  function libraryRefuses(description: string): "too_long" | "control_character" | null {
    const at = new Date("2026-11-13T12:00:00.000Z");
    const record = buildAltaRecord({
      IDEmisorFactura: "89890001K",
      NumSerieFactura: "A/1",
      FechaExpedicionFactura: at,
      NombreRazonEmisor: "Restaurante",
      TipoFactura: "F2",
      DescripcionOperacion: description,
      Desglose: [
        {
          BaseImponibleOimporteNoSujeto: "100.00",
          CuotaRepercutida: "10.00",
          TipoImpositivo: "10.00",
          ClaveRegimen: "01",
          CalificacionOperacion: "S1",
        },
      ],
      CuotaTotal: "10.00",
      ImporteTotal: "110.00",
      SistemaInformatico: {
        NombreRazon: "Restaurante",
        NIF: "89890001K",
        NombreSistemaInformatico: "Waitron",
        IdSistemaInformatico: "WT",
        Version: "1.0.0",
        NumeroInstalacion: "1",
        TipoUsoPosibleSoloVerifactu: "S",
        TipoUsoPosibleMultiOT: "N",
        IndicadorMultiplesOT: "N",
      },
      Encadenamiento: { PrimerRegistro: "S" },
      generadoEn: at,
      offsetMinutes: 60,
    });
    const codes = validate(record, { now: at })
      .filter((issue) => issue.field === "DescripcionOperacion")
      .map((issue) => issue.code);
    if (codes.includes("DESCRIPCION_LENGTH")) return "too_long";
    return codes.includes("CONTROL_CHAR") ? "control_character" : null;
  }

  const samples = [
    "Servicio de restauración",
    ...Array.from({ length: 0x21 }, (_, code) => `Servicio${String.fromCodePoint(code)}de mesa`),
    "\u007f",
    "\u0085",
    "\u00a0",
    "\u2028",
    "\ufeff",
    "🍷".repeat(3),
    "x".repeat(500),
    "x".repeat(501),
    "🍷".repeat(500),
    "🍷".repeat(501),
    `${"🍷".repeat(500)}\u000B`,
  ];
  const label = (sample: string) => {
    const points = [...sample];
    return points.length <= 40
      ? JSON.stringify(sample)
      : `${points.length} code points ending ${JSON.stringify(points.slice(-2).join(""))}`;
  };
  it.each(samples.map((sample) => [label(sample), sample]))(
    "agrees with the library on %s",
    (_name, sample) => {
      expect(descriptionProblem(sample)).toBe(libraryRefuses(sample));
    },
  );
  it("finds what the library refuses, so the samples can tell the answers apart", () => {
    expect(libraryRefuses("Servicio\u000Bde mesa")).toBe("control_character");
    expect(libraryRefuses("Servicio\tde mesa")).toBe(null);
    expect(libraryRefuses("🍷".repeat(501))).toBe("too_long");
    expect(libraryRefuses("🍷".repeat(500))).toBe(null);
  });
});
