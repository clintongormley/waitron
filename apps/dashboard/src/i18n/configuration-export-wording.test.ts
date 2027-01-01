import { afterEach, expect, it } from "vitest";
import { exportRefusal } from "../screens/configuration-export.js";
import { fill, setLocale, t } from "./t.js";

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

it.each([
  [
    "es-ES",
    "Generando el archivo de la copia…",
    "Este servidor conserva el archivo de la copia hasta las 14:26.",
  ],
  [
    "ca-ES",
    "Generant el fitxer de la còpia…",
    "Aquest servidor conserva el fitxer de la còpia fins a les 14:26.",
  ],
  [
    "ca-ES-valencia",
    "Generant el fitxer de la còpia…",
    "Este servidor conserva el fitxer de la còpia fins a les 14:26.",
  ],
  [
    "gl-ES",
    "Xerando o ficheiro da copia…",
    "Este servidor conserva o ficheiro da copia ata as 14:26.",
  ],
  [
    "eu-ES",
    "Segurtasun-kopiaren fitxategia sortzen…",
    "Waitron zerbitzari honek 14:26 arte gordeko du segurtasun-kopiaren fitxategia.",
  ],
])("names the backup file and expiry in %s", (locale, button, line) => {
  setLocale(locale);
  expect(t("backup.download.preparing")).toBe(button);
  expect(fill("backup.download.ready", { time: "14:26" })).toBe(line);
});

it("explains the saved settings failure before naming the repair in Spanish", () => {
  setLocale("es-ES");
  expect(t("backup.fault.stream_settings.reason")).toBe(
    "Este servidor no ha podido usar los ajustes guardados de la copia en directo, así que los cambios nuevos no se están guardando. Puedes seguir vendiendo. Vuelve a introducir los ajustes con «Cambiar la ubicación» en Copia en directo para iniciar las copias en directo.",
  );
});
