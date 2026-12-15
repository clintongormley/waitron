import { describe, expect, it } from "vitest";
import { receiptLabelsFor } from "@waitron/country-packs";
import { receiptFacts, receiptFigures, type ReceiptDocumentInput } from "./receipt-facts.js";
import type { OneLine } from "./invoice-typing.js";
import type { TillSaleLine } from "./receipt-lines.js";

const spanish = receiptLabelsFor("es-ES");
const service = spanish.restaurantService;

const burger: TillSaleLine = {
  descriptions: { "es-ES": "Hamburguesa" },
  quantity: "-1",
  gross: "-16.50",
  vatRate: "10.00",
  net: { unitPrice: "15.00", priceQuantity: "1.000", base: "-15.00", tax: "-1.50", rate: "10.00" },
  adjustments: [{ kind: "discount", percentBp: 1000, amount: "-1.65" }],
};
const drink: TillSaleLine = {
  descriptions: { "es-ES": "Refresco" },
  quantity: "-1",
  gross: "-3.00",
  vatRate: "21.00",
  net: { unitPrice: "2.48", priceQuantity: "1.000", base: "-2.48", tax: "-0.52", rate: "21.00" },
};
const comped: TillSaleLine = {
  descriptions: { "es-ES": "Pan" },
  quantity: "-1",
  gross: "0.00",
  vatRate: "4.00",
  net: { unitPrice: "0.00", priceQuantity: "1.000", base: "0.00", tax: "0.00", rate: "4.00" },
};
const advanceBack: TillSaleLine = {
  descriptions: { "es-ES": "Payment on account" },
  quantity: "1",
  gross: "22.00",
  vatRate: "10.00",
  net: { unitPrice: "20.00", priceQuantity: "1.000", base: "20.00", tax: "2.00", rate: "10.00" },
  advance: { invoiceNumber: "S/90", issuedOn: "2026-03-19" },
};

function backOut(
  overrides: Partial<ReceiptDocumentInput["result"]>,
  oneLine: OneLine = "service",
  invoiceLocale = "es-ES",
): ReceiptDocumentInput {
  return {
    result: {
      locale: invoiceLocale,
      orderLabel: null,
      orderNumber: 0,
      invoiceNumber: "SR/7",
      issuedAt: "2026-03-20T21:41:00.000Z",
      issuedOffsetMinutes: 60,
      invoiceType: "R5",
      corrects: { invoiceNumber: "S/101", issuedAt: "2026-03-20T20:58:00.000Z", oneLine },
      total: "-71.50",
      vatBreakdown: [{ rate: "10.00", base: "-65.00", tax: "-6.50" }],
      lines: [],
      tender: { method: "cash", change: "0.00" },
      qr: "",
      ...overrides,
    },
    issuer: { venueName: "Restaurante Ejemplo SL", nif: "B00000000" },
    receipt: {},
    invoiceLocale,
  };
}

const ticketRow = (item: string, amount: string, rateLetter = "") => ({
  kind: "withVat" as const,
  group: {
    quantity: { amount: "", unit: null },
    item,
    amount,
    rateLetter,
    answers: [],
    options: [],
    adjustments: [],
  },
});

describe("a document that takes its invoice to zero", () => {
  it("prints one service line for the rate, dropping dishes, discounts and 0.00 rows", () => {
    const figures = receiptFigures(
      backOut({
        lines: [burger, { ...burger, gross: "-55.00" }, comped],
        billAdjustments: [{ kind: "discount", amount: "-2.00" }],
      }),
    );
    expect(figures.sections).toEqual([ticketRow(service, "-71.50")]);
    expect(figures.vat).toEqual([{ rate: "10.00", base: "-65.00", tax: "-6.50" }]);
    expect(figures.total).toBe("-71.50");
  });

  it("prints a takeaway line per rate with its letter, and none for a rate at 0.00", () => {
    const figures = receiptFigures(
      backOut(
        {
          total: "-19.50",
          vatBreakdown: [
            { rate: "10.00", base: "-15.00", tax: "-1.50" },
            { rate: "21.00", base: "-2.48", tax: "-0.52" },
            { rate: "4.00", base: "0.00", tax: "0.00" },
          ],
          lines: [burger, drink, comped],
        },
        "takeaway",
      ),
    );
    expect(figures.sections).toEqual([
      ticketRow("Comida y bebida para llevar", "-16.50", "A"),
      ticketRow("Comida y bebida para llevar", "-3.00", "B"),
    ]);
  });

  it("prints one line at 0.00 for a bill whose every rate is 0.00", () => {
    const figures = receiptFigures(
      backOut({
        total: "0.00",
        vatBreakdown: [{ rate: "10.00", base: "0.00", tax: "0.00" }],
        lines: [{ ...burger, gross: "0.00" }],
      }),
    );
    expect(figures.sections).toEqual([ticketRow(service, "0.00")]);
  });

  it("prints a full invoice's line at −1 times the base, with the rate and VAT included", () => {
    const figures = receiptFigures(
      backOut(
        {
          invoiceType: "R1",
          lines: [burger, { ...burger, gross: "-55.00" }],
          billAdjustments: [{ kind: "discount", amount: "-2.00" }],
        },
        "service",
        "en-GB",
      ),
    );
    expect(figures.sections).toEqual([
      {
        kind: "filed",
        rows: [
          {
            kind: "line",
            units: "-1",
            item: "Restaurant service",
            indent: 0,
            unitPrice: "65.00",
            amountExVat: "-65.00",
            rate: "10.00",
            chargedWithVat: "-71.50",
          },
        ],
      },
    ]);
  });

  it("prints the credit cancelling a ticket made a full invoice the same", () => {
    const input = backOut({ lines: [burger], invoiceType: "F2" });
    delete input.result.corrects;
    input.result.credits = {
      invoiceNumber: "S/101",
      issuedAt: "2026-03-20T20:58:00.000Z",
      oneLine: "service",
    };
    expect(receiptFigures(input).sections).toEqual([ticketRow(service, "-71.50")]);
  });

  it("keeps an advance taken off the bill as its own row, the line being the meal's figures", () => {
    const rest = {
      total: "-49.50",
      vatBreakdown: [{ rate: "10.00", base: "-45.00", tax: "-4.50" }],
      lines: [burger, advanceBack],
    };
    const ticket = receiptFigures(backOut(rest)).sections;
    expect(ticket).toHaveLength(2);
    expect(ticket[0]).toEqual(ticketRow(service, "-71.50"));
    expect(ticket[1]).toMatchObject({
      kind: "withVat",
      group: {
        item: spanish.advanceTakenOff
          .replace("{paymentOnAccount}", spanish.paymentOnAccount)
          .replace("{number}", "S/90")
          .replace("{date}", "19/03/2026"),
        amount: "22.00",
      },
    });
    const full = receiptFigures(backOut({ ...rest, invoiceType: "R4" })).sections;
    expect(full).toEqual([
      {
        kind: "filed",
        rows: [
          {
            kind: "line",
            units: "-1",
            item: service,
            indent: 0,
            unitPrice: "65.00",
            amountExVat: "-65.00",
            rate: "10.00",
            chargedWithVat: "-71.50",
          },
          expect.objectContaining({ kind: "advance", amountExVat: "20.00", rate: "10.00" }),
        ],
      },
    ]);
  });

  it("prints no takeaway line for a rate whose only line is an advance taken off", () => {
    const lines = [
      { ...drink, gross: "-30.00" },
      { ...advanceBack, gross: "5.00" },
    ];
    for (const line of lines) delete line.net;
    const { sections } = receiptFigures(
      backOut(
        {
          total: "-25.00",
          vatBreakdown: [
            { rate: "21.00", base: "-24.79", tax: "-5.21" },
            { rate: "10.00", base: "4.55", tax: "0.45" },
          ],
          lines,
        },
        "takeaway",
      ),
    );
    expect(sections).toEqual([
      ticketRow("Comida y bebida para llevar", "-30.00", "A"),
      expect.objectContaining({ group: expect.objectContaining({ amount: "5.00" }) }),
    ]);
  });

  it("keeps a takeaway line at 0.00 whose base is not, at a rate with no advance taken off", () => {
    const { sections } = receiptFigures(
      backOut(
        {
          vatBreakdown: [
            { rate: "10.00", base: "-65.00", tax: "-6.50" },
            { rate: "21.00", base: "-0.01", tax: "0.01" },
          ],
          lines: [burger],
        },
        "takeaway",
      ),
    );
    expect(sections).toEqual([
      ticketRow("Comida y bebida para llevar", "-71.50", "A"),
      ticketRow("Comida y bebida para llevar", "0.00", "B"),
    ]);
  });

  it("keeps a full invoice's line whose base is not 0.00, so its bases come to the VAT table's", () => {
    const { sections } = receiptFigures(
      backOut({
        invoiceType: "R4",
        total: "-71.50",
        vatBreakdown: [
          { rate: "10.00", base: "-65.00", tax: "-6.50" },
          { rate: "21.00", base: "-0.01", tax: "0.01" },
        ],
        lines: [burger],
      }),
    );
    expect(sections).toMatchObject([
      {
        rows: [
          { rate: "10.00", amountExVat: "-65.00" },
          { rate: "21.00", amountExVat: "-0.01", chargedWithVat: "0.00" },
        ],
      },
    ]);
  });

  it("lists the dishes of a corrective that leaves money on the invoice (control)", () => {
    const input = backOut({ lines: [burger], total: "-16.50" });
    delete input.result.corrects!.oneLine;
    const [section] = receiptFigures(input).sections;
    expect(section).toMatchObject({ kind: "withVat", group: { item: "Hamburguesa" } });
  });

  it("carries the marker onto the facts' corrected invoice", () => {
    expect(receiptFacts(backOut({}, "takeaway")).corrects).toMatchObject({
      invoiceNumber: "S/101",
      inFull: false,
      oneLine: "takeaway",
    });
    const input = backOut({});
    delete input.result.corrects!.oneLine;
    expect(receiptFacts(input).corrects).not.toHaveProperty("oneLine");
  });
});
