import { afterEach, expect, it, vi } from "vitest";
import { conjunctionList, conjunctionListParts, disjunctionList } from "./list.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ["en-GB", "Wine, Beer and Soup"],
  ["es-ES", "Wine, Beer y Soup"],
])("joins the items as an 'and' list in the locale given (%s)", (locale, joined) => {
  expect(conjunctionList(["Wine", "Beer", "Soup"], locale)).toBe(joined);
  expect(
    conjunctionListParts(["Wine", "Beer", "Soup"], locale)
      .map((part) => part.value)
      .join(""),
  ).toBe(joined);
});

it("keeps Galician and Basque join words without native list data", () => {
  const ListFormat = class extends Intl.ListFormat {
    constructor(locale: string, options: Intl.ListFormatOptions) {
      super(locale === "gl-ES" || locale === "eu-ES" ? "en-GB" : locale, options);
    }

    static override supportedLocalesOf(): string[] {
      return [];
    }
  };
  vi.stubGlobal("Intl", Object.create(Intl, { ListFormat: { value: ListFormat } }));

  expect(conjunctionList(["A", "B"], "eu-ES")).toBe("A eta B");
  expect(disjunctionList(["A", "B"], "eu-ES")).toBe("A edo B");
  expect.soft(conjunctionList([], "gl-ES")).toBe("");
  expect.soft(conjunctionList(["Pan"], "gl-ES")).toBe("Pan");
  expect.soft(conjunctionList(["Pan", "Queixo"], "gl-ES")).toBe("Pan e Queixo");
  expect.soft(conjunctionList(["Pan", "Queixo", "Sopa"], "gl-ES")).toBe("Pan, Queixo e Sopa");
  expect(conjunctionListParts(["Pan, Queixo", "Pan", "Sopa"], "gl-ES")).toEqual([
    { type: "element", value: "Pan, Queixo" },
    { type: "literal", value: ", " },
    { type: "element", value: "Pan" },
    { type: "literal", value: " e " },
    { type: "element", value: "Sopa" },
  ]);
  expect(disjunctionList(["Pan", "Queixo", "Sopa"], "gl-ES")).toBe("Pan, Queixo ou Sopa");
});

it("keeps conjunctions and disjunctions distinct in the same locale", () => {
  expect(conjunctionList(["Soup", "Salad"], "en-GB")).toBe("Soup and Salad");
  expect(disjunctionList(["Soup", "Salad"], "en-GB")).toBe("Soup or Salad");
});

it("builds one list formatter per language and reuses it", () => {
  const Original = Intl.ListFormat;
  const built: string[] = [];
  const options: (Intl.ListFormatOptions | undefined)[] = [];
  vi.spyOn(Intl, "ListFormat").mockImplementation(function (
    locale?: Intl.LocalesArgument,
    given?: Intl.ListFormatOptions,
  ) {
    built.push(String(locale));
    options.push(given);
    return new Original(locale, given);
  } as unknown as typeof Intl.ListFormat);
  // Locales no other case in this file uses, so neither is cached before the spy is in place.
  for (const locale of ["fr-FR", "de-DE", "fr-FR", "de-DE"]) {
    conjunctionList(["A", "B"], locale);
    conjunctionList(["A", "B", "C"], locale);
  }
  expect(built).toEqual(["fr-FR", "de-DE"]);
  expect(options).toEqual([{ type: "conjunction" }, { type: "conjunction" }]);
  expect(conjunctionList(["A", "B"], "fr-FR")).toBe("A et B");
  expect(conjunctionList(["A", "B"], "de-DE")).toBe("A und B");
});
