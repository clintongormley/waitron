import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale, t } from "./t.js";

const opening = currentLocale();
afterEach(() => setLocale(opening));

it.each([
  [
    "en",
    "Connecting cuts the preparation box off from Cloud and stops the menu’s QR codes for a few minutes.",
  ],
  [
    "es",
    "Al conectar, el servidor de preparación se queda sin Cloud y los códigos QR de la carta dejan de funcionar unos minutos.",
  ],
  [
    "ca-ES",
    "En connectar, el servidor de preparació es queda sense Cloud i els codis QR de la carta deixen de funcionar uns minuts.",
  ],
  [
    "ca-ES-valencia",
    "En connectar, el servidor de preparació es queda sense Cloud i els codis QR de la carta deixen de funcionar uns minuts.",
  ],
  [
    "gl-ES",
    "Ao conectar, o servidor de preparación queda sen Cloud e os códigos QR da carta deixan de funcionar uns minutos.",
  ],
])("words what the last press ends in %s", (locale, ends) => {
  setLocale(locale);
  expect(t("cloud.switch_ends")).toBe(ends);
});

it("says in Galician that the press cannot be undone", () => {
  setLocale("gl-ES");
  expect(t("printers.delete_irreversible")).toBe("Esta acción non se pode desfacer.");
});
