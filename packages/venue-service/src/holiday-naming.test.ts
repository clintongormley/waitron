import { GALICIAN_HOLIDAY_NAMES } from "@waitron/country-packs";
import { describe, expect, it } from "vitest";
import { holidayDateName, holidayDateNames, holidayDisplayName } from "./holiday-naming.js";
import type { HolidayFact, LocalDate } from "./hours-types.js";

// Invented facts: nothing here claims a real public holiday.
const fact = (
  id: string,
  date: LocalDate,
  name: string,
  scope: HolidayFact["scope"],
): HolidayFact => ({ id, date, name, scope, sourceId: `source-${id}` });

const TARGET = "2026-06-24";
const NATIONAL = fact("n", TARGET, "National label", "national");
const REGIONAL = fact("r", TARGET, "Regional label", "regional");
const TOWN = fact("t", TARGET, "Town label", "local");

describe("a date's holiday name", () => {
  it("joins every label national, regional, then local, whatever order the facts arrive in", () => {
    const expected = "National label · Regional label · Town label";
    for (const facts of [
      [NATIONAL, REGIONAL, TOWN],
      [TOWN, REGIONAL, NATIONAL],
      [REGIONAL, TOWN, NATIONAL],
    ])
      expect(holidayDateName(facts, TARGET, "Summer opening")).toBe(expected);
  });

  it("orders two labels of one scope by fact id", () => {
    const facts = [fact("b", TARGET, "Second", "regional"), fact("a", TARGET, "First", "regional")];
    expect(holidayDateName(facts, TARGET, "Summer opening")).toBe("First · Second");
  });

  it("keeps the original name when the date has no holiday", () => {
    expect(holidayDateName([], TARGET, "Summer opening")).toBe("Summer opening");
  });

  it("ignores another date's labels, the source date's included", () => {
    const source = fact("s", "2026-06-23", "Source-date label", "national");
    expect(holidayDateName([source], TARGET, "Summer opening")).toBe("Summer opening");
    expect(holidayDateName([source, TOWN], TARGET, "Summer opening")).toBe("Town label");
  });

  it("shows identical text once, and the same fact repeated once", () => {
    const sameText = fact("t2", TARGET, "National label", "local");
    expect(holidayDateName([NATIONAL, sameText, NATIONAL, REGIONAL], TARGET, "x")).toBe(
      "National label · Regional label",
    );
  });

  it("falls back to the canonical date a caller passes as the original", () => {
    expect(holidayDateName([], TARGET, TARGET)).toBe("2026-06-24");
  });

  it("keeps every label in full, however long the joined name", () => {
    const long = (letter: string) => letter.repeat(200);
    const facts = [
      fact("a", TARGET, long("a"), "national"),
      fact("b", TARGET, long("b"), "regional"),
      fact("c", TARGET, long("c"), "local"),
    ];
    expect(holidayDateName(facts, TARGET, "x")).toBe(`${long("a")} · ${long("b")} · ${long("c")}`);
  });
});

describe("holiday display language", () => {
  const translated = { ...NATIONAL, englishName: "English public holiday" };

  it("uses English display names without changing official facts", () => {
    expect(holidayDateName([translated], TARGET, "", "en-GB")).toBe("English public holiday");
    expect(translated.name).toBe(NATIONAL.name);
  });

  it("retains official names in Spanish and when no display language is requested", () => {
    expect(holidayDateName([translated], TARGET, "", "es-ES")).toBe(NATIONAL.name);
    expect(holidayDateName([translated], TARGET, "")).toBe(NATIONAL.name);
  });

  it("keeps locally authored names and deduplicates the displayed labels", () => {
    expect(holidayDateName([NATIONAL], TARGET, "", "en")).toBe(NATIONAL.name);
    expect(
      holidayDateName(
        [translated, { ...REGIONAL, englishName: "English public holiday" }],
        TARGET,
        "",
        "en",
      ),
    ).toBe("English public holiday");
  });
});

it("uses the dashboard's English fallback for an unsupported display language", () => {
  expect(
    holidayDateName([{ ...NATIONAL, englishName: "English holiday" }], TARGET, "", "fr-CA"),
  ).toBe("English holiday");
});

it.each(["", "   "])(
  "keeps the official name when the English label is blank: %j",
  (englishName) => {
    expect(holidayDateName([{ ...NATIONAL, englishName }], TARGET, "", "en")).toBe(NATIONAL.name);
  },
);

it.each([
  ["Galician Literature Day", GALICIAN_HOLIDAY_NAMES.get("Galician Literature Day")!],
  ["Lleida, outside Aran", GALICIAN_HOLIDAY_NAMES.get("Lleida, outside Aran")!],
  ["Unlisted holiday", "Unlisted holiday"],
] as const)("shows the Galician Calendar label for %s", (englishName, expected) => {
  expect(holidayDisplayName({ name: "Official", englishName }, "gl-ES")).toBe(expected);
});

it.each(["ca", "ca-ES", "ca-ES-valencia"])("names holidays in %s", (locale) => {
  expect(holidayDisplayName({ name: "Official", englishName: "Christmas Day" }, locale)).toBe(
    "Nadal",
  );
  expect(holidayDisplayName({ name: "Official", englishName: "Town day" }, locale)).toBe(
    "Town day",
  );
});

it("recognises an existing special day named in Catalan", () => {
  expect(holidayDateNames([{ ...NATIONAL, englishName: "Christmas Day" }], TARGET)).toContain(
    "Nadal",
  );
});

it("shows Basque Calendar labels and recognises a special day saved under that name", () => {
  const holiday = { ...NATIONAL, englishName: "Christmas Day" };
  expect.soft(holidayDisplayName(holiday, "eu-ES")).toBe("Eguberri eguna");
  expect.soft(holidayDateNames([holiday], TARGET)).toContain("Eguberri eguna");
  expect(holidayDisplayName({ name: "Official", englishName: "Town day" }, "eu-ES")).toBe(
    "Town day",
  );
});
