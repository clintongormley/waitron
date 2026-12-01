import { describe, expect, it } from "vitest";
import type { FiledVersionFigures } from "@waitron/fiscal";
import { decimal } from "@waitron/shared";
import { restatementFields } from "./restatement-record.js";

function figures(total: string, lines: [rate: string, base: string, tax: string][]) {
  return {
    total: decimal(total),
    vatBreakdown: lines.map(([rate, base, tax]) => ({
      rate: decimal(rate),
      base: decimal(base),
      tax: decimal(tax),
    })),
  } satisfies FiledVersionFigures;
}

function line(rate: string, base: string, tax: string) {
  return {
    ClaveRegimen: "01",
    CalificacionOperacion: "S1",
    BaseImponibleOimporteNoSujeto: base,
    TipoImpositivo: rate,
    CuotaRepercutida: tax,
  };
}

const target = { saleId: "sale-1", tipoFactura: "F2" };

describe("restatementFields", () => {
  it("files A: 9.00 restated to 6.00 at 10 %, rectifying the replaced 8.18 / 0.82", () => {
    const fields = restatementFields(
      {
        replaced: figures("9.00", [["10", "8.18", "0.82"]]),
        restated: figures("6.00", [["10", "5.45", "0.55"]]),
      },
      figures("-3.00", [["10", "-2.73", "-0.27"]]),
      target,
    );

    expect(fields).toEqual({
      TipoRectificativa: "S",
      Desglose: [line("10", "5.45", "0.55")],
      CuotaTotal: "0.55",
      ImporteTotal: "6.00",
      ImporteRectificacion: { BaseRectificada: "8.18", CuotaRectificada: "0.82" },
    });
  });

  it("files F: a rate the change empties leaves one line, rectifying both replaced rates", () => {
    const fields = restatementFields(
      {
        replaced: figures("9.63", [
          ["10", "5.45", "0.55"],
          ["21", "3.00", "0.63"],
        ]),
        restated: figures("6.00", [["10", "5.45", "0.55"]]),
      },
      figures("-3.63", [["21", "-3.00", "-0.63"]]),
      target,
    );

    expect(fields.Desglose).toEqual([line("10", "5.45", "0.55")]);
    expect(fields.ImporteRectificacion).toEqual({
      BaseRectificada: "8.45",
      CuotaRectificada: "1.18",
    });
    expect(fields.CuotaTotal).toBe("0.55");
    expect(fields.ImporteTotal).toBe("6.00");
  });

  it("accepts restated figures in another rate order and spelling than restate gives", () => {
    const fields = restatementFields(
      {
        replaced: figures("9.63", [
          ["10", "5.45", "0.55"],
          ["21", "3.00", "0.63"],
        ]),
        restated: figures("8.63", [
          ["21.00", "3.00", "0.63"],
          ["10.00", "4.55", "0.45"],
        ]),
      },
      figures("-1.00", [["10", "-0.90", "-0.10"]]),
      target,
    );

    expect(fields.Desglose).toEqual([line("21.00", "3.00", "0.63"), line("10.00", "4.55", "0.45")]);
    expect(fields.CuotaTotal).toBe("1.08");
  });

  const refused = {
    code: "fiscal.correction_unsupported",
    params: { saleId: "sale-1", tipoFactura: "F2", reason: "restated_figures_invalid" },
  };

  it.each([
    {
      name: "a restated total of 0.00",
      replaced: figures("9.00", [["10", "8.18", "0.82"]]),
      restated: figures("0.00", []),
      change: figures("-9.00", [["10", "-8.18", "-0.82"]]),
    },
    {
      name: "a negative restated base alone",
      replaced: figures("9.63", [
        ["10", "5.45", "0.55"],
        ["21", "3.00", "0.63"],
      ]),
      restated: figures("5.81", [
        ["10", "-0.91", "0.09"],
        ["21", "6.00", "0.63"],
      ]),
      change: figures("-3.82", [
        ["10", "-6.36", "-0.46"],
        ["21", "3.00", "0.00"],
      ]),
    },
    {
      name: "a negative restated rate",
      replaced: figures("9.00", [["10", "8.18", "0.82"]]),
      restated: figures("-1.00", [["10", "-0.91", "-0.09"]]),
      change: figures("-10.00", [["10", "-9.09", "-0.91"]]),
    },
    {
      name: "a negative restated VAT alone",
      replaced: figures("9.00", [["10", "8.18", "0.82"]]),
      restated: figures("8.00", [["10", "8.18", "-0.18"]]),
      change: figures("-1.00", [["10", "0.00", "-1.00"]]),
    },
    {
      name: "a restated split that is not the replaced figures plus the change",
      replaced: figures("9.00", [["10", "8.18", "0.82"]]),
      restated: figures("6.00", [["10", "5.46", "0.54"]]),
      change: figures("-3.00", [["10", "-2.73", "-0.27"]]),
    },
    {
      name: "a restated total that is not the replaced total plus the change",
      replaced: figures("9.00", [["10", "8.18", "0.82"]]),
      restated: figures("6.01", [["10", "5.45", "0.55"]]),
      change: figures("-3.00", [["10", "-2.73", "-0.27"]]),
    },
    {
      name: "a restated split missing a rate the change leaves",
      replaced: figures("9.63", [
        ["10", "5.45", "0.55"],
        ["21", "3.00", "0.63"],
      ]),
      restated: figures("6.00", [["10", "5.45", "0.55"]]),
      change: figures("-3.63", [["10", "-3.00", "-0.63"]]),
    },
    {
      name: "a restated split keeping a rate the change empties, at 0.00 and 0.00",
      replaced: figures("9.63", [
        ["10", "5.45", "0.55"],
        ["21", "3.00", "0.63"],
      ]),
      restated: figures("6.00", [
        ["10", "5.45", "0.55"],
        ["21", "0.00", "0.00"],
      ]),
      change: figures("-3.63", [["21", "-3.00", "-0.63"]]),
    },
    {
      name: "a replaced split naming one rate twice",
      replaced: figures("9.00", [
        ["10", "0.01", "-0.01"],
        ["10", "8.18", "0.82"],
      ]),
      restated: figures("6.00", [["10", "5.46", "0.54"]]),
      change: figures("-3.00", [["10", "-2.73", "-0.27"]]),
    },
    {
      name: "a restated split naming one rate twice",
      replaced: figures("12.00", [["10", "10.91", "1.09"]]),
      restated: figures("12.00", [
        ["10", "10.91", "1.09"],
        ["10", "10.91", "1.09"],
      ]),
      change: figures("0.00", []),
    },
  ])("refuses $name", ({ replaced, restated, change }) => {
    expect(() => restatementFields({ replaced, restated }, change, target)).toThrow(
      expect.objectContaining(refused),
    );
  });
});
