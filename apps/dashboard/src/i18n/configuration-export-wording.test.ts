import { afterEach, expect, it } from "vitest";
import { exportRefusal } from "../screens/configuration-export.js";
import { setLocale } from "./t.js";

afterEach(() => setLocale("en-GB"));

it.each([
  [
    "en-GB",
    "This configuration export can't be downloaded, because the file is larger than 64 MB, the most that a box can load.",
  ],
  [
    "es-ES",
    "Esta exportación de la configuración no se puede descargar, porque el archivo ocupa más de 64 MB, el máximo que puede cargar un servidor.",
  ],
  [
    "ca-ES",
    "No es pot descarregar aquesta exportació de la configuració perquè el fitxer supera els 64 MB, el màxim que pot carregar un servidor.",
  ],
  [
    "ca-ES-valencia",
    "No es pot descarregar esta exportació de la configuració perquè el fitxer supera els 64 MB, el màxim que pot carregar un servidor.",
  ],
  [
    "gl-ES",
    "Non se pode descargar esta exportación da configuración porque o ficheiro supera os 64 MB, o máximo que pode cargar un servidor.",
  ],
  [
    "eu-ES",
    "Ezin da ezarpenen esportazio hau deskargatu, fitxategiak 64 MB baino gehiago hartzen dituelako. Zerbitzari batek gehienez 64 MB karga ditzake.",
  ],
])("says in %s that a configuration export is too large", (locale, sentence) => {
  setLocale(locale);
  expect(exportRefusal({ code: "configuration_export.too_large", params: {} })).toEqual({
    message: sentence,
  });
});
