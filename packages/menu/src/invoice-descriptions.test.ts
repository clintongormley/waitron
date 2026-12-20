import { describe, expect, it } from "vitest";

import { toInvoiceLineDescriptions } from "./invoice-descriptions.js";

describe("toInvoiceLineDescriptions", () => {
  it("uses the configured content default for missing receipt translations regardless of key order", () => {
    expect(toInvoiceLineDescriptions({ en: "Bread", es: "Pan" }, ["ca-ES"], "es")).toEqual({
      "ca-ES": "Pan",
    });
  });
  it("region-strips a full tag to its bare language and uses that text", () => {
    expect(toInvoiceLineDescriptions({ es: "ES coffee" }, ["es-ES"], "es")).toEqual({
      "es-ES": "ES coffee",
    });
  });

  it("resolves each full tag independently from its bare language", () => {
    expect(
      toInvoiceLineDescriptions({ es: "ES coffee", ca: "CA coffee" }, ["es-ES", "ca-ES"], "es"),
    ).toEqual({
      "es-ES": "ES coffee",
      "ca-ES": "CA coffee",
    });
  });

  it("graceful-fills a missing language from the configured default-language value (never throws)", () => {
    expect(toInvoiceLineDescriptions({ es: "ES coffee" }, ["es-ES", "ca-ES"], "es")).toEqual({
      "es-ES": "ES coffee",
      "ca-ES": "ES coffee",
    });
  });

  it("drops menu languages not requested in invoiceLocales", () => {
    expect(toInvoiceLineDescriptions({ es: "ES coffee", en: "Coffee" }, ["es-ES"], "es")).toEqual({
      "es-ES": "ES coffee",
    });
  });

  it("tolerates a menu already keyed by full tag (exact-tag arm)", () => {
    expect(toInvoiceLineDescriptions({ "es-ES": "ES coffee" }, ["es-ES"], "es")).toEqual({
      "es-ES": "ES coffee",
    });
  });

  it("matches by language when the menu is keyed by a different full tag", () => {
    // Neither es-ES nor bare `es` exists, so the request misses and the bare default `es` takes
    // the first `es-*` key.
    expect(toInvoiceLineDescriptions({ "es-419": "ES coffee" }, ["es-ES"], "es")).toEqual({
      "es-ES": "ES coffee",
    });
  });

  it("fills a full tag from a default in another language, not from another region of its own", () => {
    expect(
      toInvoiceLineDescriptions({ "es-MX": "Pan MX", fr: "Pain" }, ["es-ES", "fr-FR"], "fr"),
    ).toEqual({
      "es-ES": "Pain",
      "fr-FR": "Pain",
    });
  });

  it("maps every tag to the empty string for an empty menu (no throw)", () => {
    expect(toInvoiceLineDescriptions({}, ["es-ES"], "es")).toEqual({ "es-ES": "" });
  });

  it("returns exactly the invoiceLocales keys — no extra, none missing", () => {
    const result = toInvoiceLineDescriptions(
      { es: "ES coffee", en: "Coffee" },
      ["es-ES", "ca-ES"],
      "es",
    );
    expect(Object.keys(result).sort()).toEqual(["ca-ES", "es-ES"]);
  });
});

it("freezes distinct Valencian and Catalan content under the requested snapshot keys", () => {
  expect(
    toInvoiceLineDescriptions(
      { ca: "Catalan", "ca-ES-valencia": "Valencian", es: "Spanish" },
      ["ca-ES", "ca-ES-valencia", "es-ES"],
      "es",
    ),
  ).toEqual({ "ca-ES": "Catalan", "ca-ES-valencia": "Valencian", "es-ES": "Spanish" });
});
