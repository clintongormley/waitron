import { describe, expect, it } from "vitest";

describe("working-time PDF wording", () => {
  it.each([
    [
      "en",
      "Working-time record",
      "From 2026-01-01  /  Before (excluded) 2026-02-01",
      "Shifts (continued)",
      "Page 2 / 3",
      "Characters unavailable in the font are shown as [U+XXXX].",
    ],
    [
      "es",
      "Registro de jornada",
      "Desde 2026-01-01  /  Antes de (excluido) 2026-02-01",
      "Shifts (continuación)",
      "Página 2 / 3",
      "Caracteres no disponibles en la fuente: se muestran como [U+XXXX].",
    ],
    [
      "ca-ES",
      "Registre de jornada",
      "Des de 2026-01-01  /  Abans de (exclòs) 2026-02-01",
      "Shifts (continuació)",
      "Pàgina 2 / 3",
      "Caràcters no disponibles a la font: es mostren com a [U+XXXX].",
    ],
    [
      "ca-ES-valencia",
      "Registre de jornada",
      "Des de 2026-01-01  /  Abans de (exclòs) 2026-02-01",
      "Shifts (continuació)",
      "Pàgina 2 / 3",
      "Caràcters no disponibles en la font: es mostren com a [U+XXXX].",
    ],
  ] as const)(
    "formats the %s frame with the supplied period and page numbers",
    async (language, title, period, continued, page, unavailableCharacters) => {
      const { ATTENDANCE_PDF_WORDS } = await import("./attendance-export-pdf.js");
      const words = ATTENDANCE_PDF_WORDS[language];
      expect(words.title).toBe(title);
      expect(words.period("2026-01-01", "2026-02-01")).toBe(period);
      expect(words.continued("Shifts")).toBe(continued);
      expect(words.page(2, 3)).toBe(page);
      expect(words.unavailableCharacters).toBe(unavailableCharacters);
    },
  );
});

describe("category sales wording", () => {
  it.each([
    [
      "en-GB",
      "From first to last",
      "Business day first",
      "Directly in Drinks",
      "Gross total incomplete: 1 line recorded before classification began",
      "Gross total incomplete: 2 lines recorded before classification began",
    ],
    [
      "gl-ES",
      "Desde first ata last",
      "Día first",
      "Directamente en Drinks",
      "Total bruto incompleto: 1 liña rexistrada antes de comezar a clasificación",
      "Total bruto incompleto: 2 liñas rexistradas antes de comezar a clasificación",
    ],
    [
      "es-ES",
      "Desde first hasta last",
      "Día first",
      "Directamente en Drinks",
      "Total bruto incompleto: 1 línea registrada antes de que empezara la clasificación",
      "Total bruto incompleto: 2 líneas registradas antes de que empezara la clasificación",
    ],
  ] as const)(
    "formats the %s range, category path and singular/plural warning",
    async (locale, range, day, directlyIn, singular, plural) => {
      const { CATEGORY_SALES_WORDS } = await import("./category-sales-page.js");
      const words = CATEGORY_SALES_WORDS[locale];
      expect(words.range("first", "last")).toBe(range);
      expect(words.day("first")).toBe(day);
      expect(words.directlyIn("Drinks")).toBe(directlyIn);
      expect(words.incomplete(1)).toBe(singular);
      expect(words.incomplete(2)).toBe(plural);
    },
  );
});

describe("regional category sales wording", () => {
  it.each(["ca-ES", "ca-ES-valencia"] as const)(
    "fills the %s range, category path and singular/plural warning",
    async (locale) => {
      const { CATEGORY_SALES_WORDS } = await import("./category-sales-page.js");
      const words = CATEGORY_SALES_WORDS[locale];
      const spanish = CATEGORY_SALES_WORDS["es-ES"];
      expect(words.range("first", "last")).toMatch(/^.+ first .+ last$/);
      expect(words.day("first")).toMatch(/ first$/);
      expect(words.directlyIn("Drinks")).toMatch(/ Drinks$/);
      expect(words.incomplete(1)).toContain(" 1 ");
      expect(words.incomplete(2)).toContain(" 2 ");
      expect(words.incomplete(2).replace(" 2 ", " 1 ")).not.toBe(words.incomplete(1));
      expect(words.range("first", "last")).not.toBe(spanish.range("first", "last"));
      expect(words.incomplete(2)).not.toBe(spanish.incomplete(2));
    },
  );
});

it("uses the Galician sales terms for expected cash and card payments before refunds", async () => {
  const { DRAWER_CLOSE_TICKET_WORDS } = await import("./drawer-close-ticket.js");
  const words = DRAWER_CLOSE_TICKET_WORDS["gl-ES"];
  expect.soft(words.cashIn).toBe("Entradas de efectivo");
  expect.soft(words.cashOut).toBe("Saídas de efectivo");
  expect.soft(words.expected).toBe("Efectivo agardado");
  expect.soft(words.cards).toBe("Cobramentos con tarxeta, antes das devolucións");
});
