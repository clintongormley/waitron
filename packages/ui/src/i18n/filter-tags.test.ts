import { expect, it } from "vitest";
import { removeFilterLabel } from "./filter-tags.js";

it.each([
  ["ca-ES-valencia", "Trau Bar"],
  ["ca-ES", "Treu Bar"],
  ["ca", "Treu Bar"],
  ["es-ES", "Quitar Bar"],
  ["gl-ES", "Retira Bar"],
  ["en", "Remove Bar"],
  ["", "Remove Bar"],
])("names a filter's remove button in %j as %j", (language, label) => {
  expect(removeFilterLabel(language, "Bar")).toBe(label);
});
