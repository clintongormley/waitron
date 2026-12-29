import { describe, expect, it } from "vitest";
import { isPackCoverLocale, PACK_WORDS, packCoverLocaleFor } from "./pack-words.js";

describe("pack cover locales", () => {
  it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])("%s is a cover locale", (locale) => {
    expect(isPackCoverLocale(locale)).toBe(true);
  });

  it.each([["fr"], [42], [undefined]])("%s is not a cover locale", (locale) => {
    expect(isPackCoverLocale(locale)).toBe(false);
  });

  it.each([
    ["es-MX", "es"],
    ["fr-FR", "en"],
    ["ca-ES", "ca-ES"],
    ["ca-ES-valencia", "ca-ES-valencia"],
    ["gl-ES", "gl-ES"],
  ])("%s draws the cover in %s", (locale, cover) => {
    expect(packCoverLocaleFor(locale)).toBe(cover);
  });
});

it("says these recovery words, and no others, in Spanish", () => {
  const { places, ...words } = PACK_WORDS.es.recovery;
  expect(places("23 dic 2026")).toBe("Dónde estaban tus copias el 23 dic 2026");
  expect(words).toEqual({
    heading: "Si el servidor ha fallado o se ha perdido",
    spare: "Si tienes un servidor de reserva, escanea su código QR en lugar de seguir estos pasos.",
    cloudStart: "Para iniciar el local en Waitron Cloud, escanea el código de arriba a la derecha.",
    steps: [
      "Instala Waitron en un servidor nuevo y abre su página de instalación.",
      "Acepta el aviso del navegador y elige Unirse o recuperar.",
      "Abre una de tus copias. Si hay copia en directo, prueba primero con ella.",
      "Cuando te pida la clave maestra, escribe la de arriba o escanea su código.",
      "Elige Revisar copia, compruébala y elige Restaurar la copia.",
    ],
    continuous: {
      label: "Copia en directo",
      say: "Elige Restaurar desde mi ubicación de la copia de seguridad. También necesitas las claves de acceso de tu proveedor de almacenamiento.",
    },
    scheduled: {
      label: "Copias programadas, almacenamiento fuera del servidor",
      say: "Elige Restaurar desde mi ubicación de la copia de seguridad. También necesitas las claves de acceso de tu proveedor de almacenamiento.",
    },
    cloud: {
      label: "Copias programadas, Waitron Cloud",
      say: "Elige Restaurar desde una copia de seguridad y después Restaurar desde Waitron Cloud. Tienes que iniciar sesión en Waitron Cloud.",
    },
    boxFolder: {
      label: "Copias programadas, carpeta del servidor",
      say: "Las copias de la carpeta del propio servidor se pierden con él.",
    },
    boxFolderOnly: "No hay ninguna copia fuera del servidor.",
    none: "Cuando se hizo este paquete no había copias configuradas. Cuando las haya, imprime un paquete nuevo desde Copias de seguridad.",
    unreadable: "No se pudieron leer las ubicaciones cuando se hizo este paquete.",
    tooLong: "Las ubicaciones son demasiado largas para imprimirlas.",
    unprintable: "Las ubicaciones tienen caracteres que no se pueden imprimir aquí.",
    fields: {
      storage: "Almacenamiento",
      address: "Dirección de almacenamiento",
      bucket: "Nombre del bucket",
      region: "Región",
      folder: "Carpeta",
    },
  });
});
