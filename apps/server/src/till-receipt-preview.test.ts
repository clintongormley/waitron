import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "./testing/full-invoice-fixture.js";
import { readReceiptPresentation } from "./receipt-presentation.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { tillReceiptPreview } from "./till-receipt-preview.js";
import type { TillSaleResult } from "./till-sale.js";

describe("tillReceiptPreview", () => {
  const suite = useVenueDb({
    migrations: migrationOptionsFor(manifestSets(), null),
    timeoutMs: 60_000,
  });

  const ticket = async (domicile: string): Promise<TillSaleResult> => ({
    ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
    issuer: { venueName: "Santet SL", nif: "B00000000", domicile },
    receiptTrim: {},
    venueAddress: ["Carrer de Mallorca 123", "08010 Barcelona"],
    venueAddressLine: (
      await withTransaction(suite.db, (tx) =>
        readReceiptPresentation(tx, randomUUID(), "es-ES", false),
      )
    ).venueAddressLine,
    receiptSettings: { printAddress: true },
    simulatedCardPayment: false,
  });

  const previewText = async (domicile: string): Promise<string[]> => {
    const sold = await ticket(domicile);
    const { receiptPreview } = await withTransaction(suite.db, (tx) =>
      tillReceiptPreview(tx, randomUUID(), sold, false),
    );
    return (receiptPreview ?? []).flatMap((e) => (e.kind === "text" ? [e.text] : []));
  };

  it.each([
    ["as the screens save it", "Carrer de Mallorca 123, 08010 Barcelona"],
    ["province and all", "Carrer de Mallorca 123, 08010 Barcelona, Barcelona"],
  ])("prints a registered address once when it is the venue's, %s", async (_, domicile) => {
    await setupVenue(suite.db);
    await seedVenueSettings(suite.db, {
      addressLine1: "Carrer de Mallorca 123",
      postalCode: "08010",
      city: "Barcelona",
      province: "Barcelona",
    });
    const text = await previewText(domicile);
    expect(text.filter((t) => /Mallorca/.test(t))).toEqual(["Carrer de Mallorca 123"]);
    expect(text.some((t) => t.startsWith("Domicilio fiscal:"))).toBe(false);
  });

  it("shows the count before a repeated extra on one dish", async () => {
    await setupVenue(suite.db);
    const sold: TillSaleResult = {
      ...(await ticket("")),
      invoiceType: "F2",
      locale: "en-GB",
      lines: [
        { descriptions: { en: "Burger" }, quantity: "1", gross: "10.00" },
        { descriptions: { en: "Extra cheese" }, quantity: "2", gross: "2.00", parentLineNo: 1 },
      ],
    };
    const { receiptPreview } = await withTransaction(suite.db, (tx) =>
      tillReceiptPreview(tx, randomUUID(), sold, false),
    );
    expect(receiptPreview).toContainEqual({
      kind: "amount",
      caption: "  2 × Extra cheese",
      amount: "2.00",
      indent: { after: "  2 × " },
    });
  });

  it("prints a different registered address labelled", async () => {
    await setupVenue(suite.db);
    await seedVenueSettings(suite.db, {
      addressLine1: "Carrer de Mallorca 123",
      postalCode: "08010",
      city: "Barcelona",
      province: "Barcelona",
    });
    expect(await previewText("Carrer de Mallorca 125, 08010 Barcelona, Barcelona")).toContain(
      "Domicilio fiscal: Carrer de Mallorca 125, 08010 Barcelona, Barcelona",
    );
  });
});
