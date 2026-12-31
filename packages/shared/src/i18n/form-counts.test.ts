import { expect, it } from "vitest";
import { formatInvalidFieldsMessage } from "./form-counts.js";

it.each([
  ["en-GB", "1 field is not valid.", "2 fields are not valid."],
  ["es-ES", "1 campo no es válido.", "2 campos no son válidos."],
  ["ca", "1 camp no és vàlid.", "2 camps no són vàlids."],
  ["ca-ES", "1 camp no és vàlid.", "2 camps no són vàlids."],
  ["ca-ES-valencia", "1 camp no és vàlid.", "2 camps no són vàlids."],
  ["eu-ES", "Eremu bat ez da baliozkoa.", "2 eremu ez dira baliozkoak."],
  ["gl", "1 campo non é válido.", "2 campos non son válidos."],
  ["gl-ES", "1 campo non é válido.", "2 campos non son válidos."],
])("formats the field count in %s", (locale, singular, plural) => {
  expect(formatInvalidFieldsMessage(0, locale)).toBe("");
  expect(formatInvalidFieldsMessage(1, locale)).toBe(singular);
  expect(formatInvalidFieldsMessage(2, locale)).toBe(plural);
});

it("uses English when the locale has no catalogue", () => {
  expect(formatInvalidFieldsMessage(2, "constructor")).toBe("2 fields are not valid.");
});
