import { expect, it } from "vitest";
import { guideLanguage } from "./index.js";

it.each([
  ["ca-ES", "ca"],
  ["ca-ES-valencia", "ca-ES-valencia"],
  ["gl-ES", "gl"],
  ["es-MX", "es"],
  ["fr", "en"],
])("selects the guide folder for %s", (locale, folder) => {
  expect(guideLanguage(locale)).toBe(folder);
});
