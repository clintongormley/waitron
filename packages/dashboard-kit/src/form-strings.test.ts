import { afterEach, expect, it } from "vitest";
import * as dashboardKit from "./index.js";
import { setLocale } from "./i18n.js";

afterEach(() => setLocale("es-ES"));

it.each([
  ["en-GB", "1 field is not valid.", "2 fields are not valid."],
  ["es-ES", "1 campo no es válido.", "2 campos no son válidos."],
  ["ca-ES", "1 camp no és vàlid.", "2 camps no són vàlids."],
  ["ca-ES-valencia", "1 camp no és vàlid.", "2 camps no són vàlids."],
])("formats the field count in %s", (locale, singular, plural) => {
  expect(dashboardKit.invalidFieldsMessage(0, locale)).toBe("");
  expect(dashboardKit.invalidFieldsMessage(1, locale)).toBe(singular);
  expect(dashboardKit.invalidFieldsMessage(2, locale)).toBe(plural);
});

it("uses the current Dashboard language by default", () => {
  setLocale("en-GB");
  expect(dashboardKit.invalidFieldsMessage(1)).toBe("1 field is not valid.");
});
