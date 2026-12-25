import { afterEach, expect, it } from "vitest";
import { exportRefusal } from "../screens/configuration-export.js";
import { setLocale } from "./t.js";

afterEach(() => setLocale("en-GB"));

it.each([
  ["en-GB", "The configuration export is larger than 64 MB."],
  ["es-ES", "La exportación de la configuración ocupa más de 64 MB."],
  ["ca-ES", "L’exportació de la configuració ocupa més de 64\u00a0MB."],
  ["ca-ES-valencia", "L’exportació de la configuració ocupa més de 64\u00a0MB."],
  ["gl-ES", "A exportación da configuración ocupa máis de 64 MB."],
])("says in %s that a configuration export is too large", (locale, sentence) => {
  setLocale(locale);
  expect(exportRefusal({ code: "configuration_export.too_large", params: {} })).toEqual({
    message: sentence,
  });
});
