import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, taxpayer, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {} from "@waitron/menu";
import { departmentReceiptLanguages } from "./department-receipt-languages.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function read(receiptLanguage: string, languages?: string[], country: string | null = "ES") {
  if (country !== null)
    await suite.db
      .insert(taxpayer)
      .values({ id: 1, country, taxId: "B12345678", legalName: "Venue SL" });
  await seedVenueSettings(suite.db, {
    name: randomUUID(),
    invoiceLocales: [receiptLanguage],
  });
  await seedBusinessDay(suite.db, {});
  if (languages !== undefined) {
    await seedVenueSettings(suite.db, {
      defaultContentLanguage: languages[0]!,
      contentLanguages: languages,
    });
  }
  return withTransaction(suite.db, (tx) => departmentReceiptLanguages(tx));
}

describe("department receipt languages", () => {
  it("offers the current receipt language first and only labelled enabled content languages", async () => {
    expect(await read("gl-ES", ["es", "ca", "en"])).toEqual({
      receiptLanguage: "gl-ES",
      languages: ["gl-ES", "es-ES", "ca-ES"],
      storageLanguages: ["gl-ES", "es-ES", "ca-ES", "ca-ES-valencia", "eu-ES"],
    });
  });
  it("deduplicates the current language when it is enabled content", async () => {
    expect(await read("ca-ES", ["ca", "es", "gl", "eu"])).toEqual({
      receiptLanguage: "ca-ES",
      languages: ["ca-ES", "es-ES", "gl-ES", "eu-ES"],
      storageLanguages: ["ca-ES", "es-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
    });
  });
  it("does not treat Valencian content as Catalan receipt content", async () => {
    expect(await read("es-ES", ["es", "ca-ES-valencia", "en"])).toEqual({
      receiptLanguage: "es-ES",
      languages: ["es-ES", "ca-ES-valencia"],
      storageLanguages: ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
    });
  });
  it("retains a saved English receipt language without offering new English copies", async () => {
    expect(await read("en-GB", ["en", "ca"])).toEqual({
      receiptLanguage: "en-GB",
      languages: ["en-GB", "ca-ES"],
      storageLanguages: ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
    });
  });
  it("uses the receipt locale's content language when no content settings are saved", async () => {
    expect(await read("eu-ES")).toEqual({
      receiptLanguage: "eu-ES",
      languages: ["eu-ES"],
      storageLanguages: ["eu-ES", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"],
    });
  });
  it("keeps all labelled locales available for storage when only one is offered", async () => {
    const result = await read("es-ES", ["en"]);
    expect(result.languages).toEqual(["es-ES"]);
    expect(result.storageLanguages).toEqual(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"]);
  });
});

it.each([null, "XX"])(
  "does not offer another installed country's translations for country %s",
  async (country) => {
    expect(await read("es-ES", ["es", "ca", "gl", "eu"], country)).toEqual({
      receiptLanguage: "es-ES",
      languages: ["es-ES"],
      storageLanguages: ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
    });
  },
);

it("keeps the offered receipt languages when English gains a US regional version", async () => {
  expect((await read("es-ES", ["en", "en-US", "es"])).languages).toEqual(["es-ES"]);
});
