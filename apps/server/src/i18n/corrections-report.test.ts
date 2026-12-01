import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import { renderCorrectionsWorkbook, renderWrongVatRatesWorkbook } from "../corrections-report.js";
import type { FreeItem } from "../free-items.js";
import { CORRECTIONS_REPORT_WORDS } from "./corrections-report.js";
import { row, worksheetRows } from "../testing/xlsx-rows.js";

const item = (overrides: Partial<FreeItem>): FreeItem => ({
  adjustmentId: "a",
  date: "2026-04-03",
  invoice: { seriesCode: "A", number: 12 },
  item: "Burger",
  quantity: decimal("1.000"),
  kind: "comp",
  department: "Bar",
  menuPrice: decimal("11.00"),
  amountTakenOff: decimal("11.00"),
  estimatedCost: null,
  reason: "Casa",
  note: null,
  ...overrides,
});

describe("the Given free sheet's Spanish wording", () => {
  it("names the sheet, its columns, its kinds and a whole bill", async () => {
    const files = unzipSync(
      await renderCorrectionsWorkbook(
        { madeIn: "2026-2T", summary: [], rows: [] },
        [item({}), item({ adjustmentId: "b", item: null, quantity: null, kind: "discount" })],
        "es",
        [],
        "quarter",
      ),
    );
    expect(strFromU8(files["xl/workbook.xml"]!)).toContain('<sheet name="Invitaciones"');
    const sheet = strFromU8(files["xl/worksheets/sheet3.xml"]!);
    expect(row(sheet, 1)).toEqual([
      "Fecha",
      "Número de factura",
      "Artículo",
      "Cantidad",
      "Tipo",
      "Departamento",
      "Precio de carta (EUR)",
      "Importe descontado (EUR)",
      "Coste estimado (EUR)",
      "Motivo",
      "Nota",
    ]);
    expect(row(sheet, 2)[4]).toBe("Invitación");
    expect(row(sheet, 3).slice(2, 5)).toEqual(["Toda la cuenta", "", "Descuento hasta cero"]);
    // The same number's column on the Corrections sheet.
    expect(row(strFromU8(files["xl/worksheets/sheet2.xml"]!), 1)[2]).toBe("Número de factura");
  });

  it("names the Wrong VAT rates sheet", () => {
    expect(CORRECTIONS_REPORT_WORDS.es.wrongSheet).toBe("Tipos de IVA erróneos");
    expect(CORRECTIONS_REPORT_WORDS.en.wrongSheet).toBe("Wrong VAT rates");
  });

  it("writes a Wrong VAT rates block in Spanish: no rate charged yet, a set menu share, one to check by hand and the voids of both", async () => {
    const amounts = {
      priceCharged: decimal("2.28"),
      vatCharged: decimal("0.21"),
      vatAtRightRate: decimal("0.40"),
      difference: decimal("0.19"),
    };
    const about = {
      period: "2026-4T",
      mealDay: "2026-11-03",
      invoice: { seriesCode: "T", number: 2 },
      corrects: null,
      quantity: decimal("1.000"),
    };
    const files = unzipSync(
      await renderWrongVatRatesWorkbook(
        [
          {
            correctionId: "c",
            recordingId: "r",
            productId: "p",
            product: "Limonada",
            variant: null,
            recordedBy: "Ana",
            rightRate: decimal("5.50"),
            startsOn: "2026-09-15",
            recordedOn: "2026-11-29",
            recordedAt: "2026-11-29T10:00:00.000Z",
            ratesCharged: [],
            periods: [
              {
                period: "2026-4T",
                lines: [
                  {
                    ...about,
                    ...amounts,
                    rateCharged: decimal("10.00"),
                    setMenu: { name: "Menú", price: decimal("14.00") },
                  },
                  {
                    ...about,
                    rateCharged: null,
                    priceCharged: null,
                    vatCharged: null,
                    vatAtRightRate: null,
                    difference: null,
                    setMenu: { name: "Menú", price: null },
                    checkByHand: true,
                  },
                  {
                    ...about,
                    quantity: decimal("-1.000"),
                    priceCharged: decimal("-2.28"),
                    vatCharged: decimal("-0.21"),
                    vatAtRightRate: decimal("-0.40"),
                    difference: decimal("-0.19"),
                    rateCharged: decimal("10.00"),
                    setMenu: { name: "Menú", price: decimal("14.00") },
                    voided: true,
                  },
                  {
                    ...about,
                    quantity: decimal("-1.000"),
                    rateCharged: null,
                    priceCharged: null,
                    vatCharged: null,
                    vatAtRightRate: null,
                    difference: null,
                    setMenu: { name: "Menú", price: null },
                    checkByHand: true,
                    voided: true,
                  },
                ],
                totals: amounts,
              },
            ],
            totals: amounts,
            found: [],
            direction: "overpaid",
          },
        ],
        "es",
      ),
    );
    const rows = worksheetRows(strFromU8(files["xl/worksheets/sheet1.xml"]!));
    expect(rows.slice(0, 3)).toEqual([
      ["Tipo de IVA para llevar erróneo — Limonada"],
      [
        "Debía ser el 5,5 % desde el 15 sep 2026. Registrado el 29 nov 2026 por Ana; el tipo del producto pasó a ser el 5,5 % desde el 29 nov.",
      ],
      [
        "Tipo demasiado alto: si el IVA pagado de más se declaró en una autoliquidación ya presentada, su asesor decide si pide que se rectifique. Los tiques de los clientes quedan como estaban y no se envió nada a la AEAT. Cada línea se calcula tomando el precio cobrado como si incluyera el tipo correcto.",
      ],
    ]);
    expect(rows[3]).toEqual([
      "Trimestre",
      "Día de la comida",
      "Factura",
      "Rectifica",
      "Cant.",
      "Precio cobrado",
      "Tipo cobrado",
      "IVA cobrado",
      "Tipo correcto",
      "IVA al tipo correcto",
      "IVA pagado de más",
      "Nota",
    ]);
    expect(rows[4]![11]).toBe("Parte de Menú (menú 14,00)");
    expect(rows[5]![11]).toBe("Revisar a mano: parte de Menú");
    expect(rows[6]![11]).toBe("Factura anulada. Parte de Menú (menú 14,00)");
    expect(rows[7]![11]).toBe("Factura anulada. Revisar a mano: parte de Menú");
    expect(rows[8]![1]).toBe("4 líneas");
  });

  it("says in Spanish that no takeaway sale was charged another rate", () => {
    expect(CORRECTIONS_REPORT_WORDS.es.wrongNone).toBe(
      "Ninguna venta para llevar se cobró a otro tipo en estos días",
    );
    expect(CORRECTIONS_REPORT_WORDS.es.wrongNote).toBe("Nota");
  });

  it.each([
    [["4.00", "21.00"], "el 4 % y el 21 %"],
    [["4.00", "10.00", "21.00"], "el 4 %, el 10 % y el 21 %"],
  ])("names the rates charged %j in Spanish as %s", async (charged, named) => {
    const none = {
      priceCharged: decimal("0.00"),
      vatCharged: decimal("0.00"),
      vatAtRightRate: decimal("0.00"),
      difference: decimal("0.00"),
    };
    const files = unzipSync(
      await renderWrongVatRatesWorkbook(
        [
          {
            correctionId: "c",
            recordingId: "r",
            productId: "p",
            product: "Limonada",
            variant: null,
            recordedBy: "Ana",
            rightRate: decimal("10.00"),
            startsOn: "2026-09-15",
            recordedOn: "2026-11-29",
            recordedAt: "2026-11-29T10:00:00.000Z",
            ratesCharged: charged.map((rate) => decimal(rate)),
            periods: [],
            totals: none,
            found: [],
            direction: "short",
          },
        ],
        "es",
      ),
    );
    expect(worksheetRows(strFromU8(files["xl/worksheets/sheet1.xml"]!))[1]).toEqual([
      `Se cobró ${named}; debía ser el 10 % desde el 15 sep 2026. Registrado el 29 nov 2026 por Ana; el tipo del producto pasó a ser el 10 % desde el 29 nov.`,
    ]);
  });
});
