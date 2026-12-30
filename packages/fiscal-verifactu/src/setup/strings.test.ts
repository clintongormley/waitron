import { describe, expect, it } from "vitest";
import { seriesPurposeLabel, seriesPurposes } from "./strings.js";

describe("seriesPurposeLabel", () => {
  it("names every series purpose from the setup strings in each locale", () => {
    expect(seriesPurposes.map((purpose) => seriesPurposeLabel(purpose, "en"))).toEqual([
      "Simplified invoices (tickets)",
      "Full invoices",
      "Corrective receipts",
      "Corrective invoices",
    ]);
    expect(seriesPurposes.map((purpose) => seriesPurposeLabel(purpose, "es"))).toEqual([
      "Facturas simplificadas (tickets)",
      "Facturas completas",
      "Tickets rectificativos",
      "Facturas rectificativas",
    ]);
    expect(seriesPurposes.map((purpose) => seriesPurposeLabel(purpose, "eu-ES"))).toEqual([
      "Faktura sinplifikatuak (tiketak)",
      "Faktura osoak",
      "Tiket zuzentzaileak",
      "Faktura zuzentzaileak",
    ]);
    expect(seriesPurposes.map((purpose) => seriesPurposeLabel(purpose, "gl-ES"))).toEqual([
      "Facturas simplificadas (tíckets)",
      "Facturas completas",
      "Tíckets rectificativos",
      "Facturas rectificativas",
    ]);
    for (const locale of ["ca-ES", "ca-ES-valencia"] as const)
      expect(seriesPurposes.map((purpose) => seriesPurposeLabel(purpose, locale))).toEqual([
        "Factures simplificades (tiquets)",
        "Factures completes",
        "Tiquets rectificatius",
        "Factures rectificatives",
      ]);
  });

  it("shows a purpose outside the list as written, never as a known label", () => {
    expect(seriesPurposeLabel("heading", "en")).toBe("heading");
  });
});
