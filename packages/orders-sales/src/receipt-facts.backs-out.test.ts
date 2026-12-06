import { describe, expect, it } from "vitest";
import { receiptLabelsFor } from "@waitron/country-packs";
import { backsOutText, receiptFacts, type ReceiptDocumentInput } from "./receipt-facts.js";
import type { BacksOut } from "./invoice-typing.js";

const spanish = receiptLabelsFor("es-ES");
const english = receiptLabelsFor("en-GB");
const rebaja = spanish.reduction.toLocaleLowerCase("es-ES");
const advance = (number: string) =>
  spanish.advanceNoLongerTakenOff.replace("{number}", () => number);

const oneAdvance: BacksOut = {
  reduction: "-55.00",
  advances: [{ invoiceNumber: "S/90", amount: "22.00" }],
};
const twoAdvances: BacksOut = {
  reduction: "-1234.50",
  advances: [
    { invoiceNumber: "S/90", amount: "11.00" },
    { invoiceNumber: "F/3", amount: "1000.00" },
  ],
};

describe("backsOutText", () => {
  it("parts the change into the reduction and the advance no longer taken off, in Spanish and English", () => {
    expect(backsOutText(oneAdvance, spanish, "es-ES")).toBe(
      `(${rebaja} -55,00; ${advance("S/90")} +22,00)`,
    );
    expect(backsOutText(oneAdvance, english, "en-GB")).toBe(
      "(reduction -55.00; payment on account S/90 no longer taken off +22.00)",
    );
  });

  it("names every advance in order, each with its own amount", () => {
    expect(backsOutText(twoAdvances, spanish, "es-ES")).toBe(
      `(${rebaja} -1234,50; ${advance("S/90")} +11,00; ${advance("F/3")} +1000,00)`,
    );
    expect(backsOutText(twoAdvances, english, "en-GB")).toBe(
      "(reduction -1,234.50; payment on account S/90 no longer taken off +11.00; payment on account F/3 no longer taken off +1,000.00)",
    );
  });

  it("prints an invoice number holding a replacement pattern as it is", () => {
    const backsOut = { ...oneAdvance, advances: [{ invoiceNumber: "S$&/9$1", amount: "22.00" }] };
    expect(backsOutText(backsOut, spanish, "es-ES")).toBe(
      `(${rebaja} -55,00; ${advance("S$&/9$1")} +22,00)`,
    );
  });
});

describe("receiptFacts", () => {
  const corrects = {
    invoiceNumber: "S/101",
    issuedAt: "2026-03-20T20:58:00.000Z",
    issuedOffsetMinutes: 60,
    inFull: true as const,
    rectificationAmount: "-33.00",
  };

  function restatement(backsOut?: BacksOut): ReceiptDocumentInput {
    return {
      result: {
        locale: "es-ES",
        orderLabel: null,
        orderNumber: 0,
        invoiceNumber: "SR/7",
        issuedAt: "2026-03-20T21:41:00.000Z",
        issuedOffsetMinutes: 60,
        invoiceType: "R5",
        corrects: { ...corrects, ...(backsOut === undefined ? {} : { backsOut }) },
        total: "16.50",
        vatBreakdown: [{ rate: "10.00", base: "15.00", tax: "1.50" }],
        lines: [],
        tender: { method: "cash", change: "0.00" },
        qr: "",
      },
      issuer: { venueName: "Restaurante Ejemplo SL", nif: "B00000000" },
      receipt: {},
      invoiceLocale: "es-ES",
    };
  }

  it("carries what a restatement backed out, and nothing when it backed none out", () => {
    expect(receiptFacts(restatement(twoAdvances)).corrects).toEqual({
      ...corrects,
      backsOut: twoAdvances,
    });
    expect(receiptFacts(restatement()).corrects).toEqual(corrects);
  });
});
