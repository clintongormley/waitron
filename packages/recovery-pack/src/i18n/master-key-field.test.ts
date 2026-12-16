import { describe, expect, it } from "vitest";
import { MASTER_KEY_FIELD_WORDS } from "./master-key-field.js";

describe("the master-key field's words", () => {
  it("names the key, the pack button and each refusal in English", () => {
    const words = MASTER_KEY_FIELD_WORDS.en;
    expect(words.label).toBe("Master key");
    expect(words.button).toBe("Choose the recovery pack PDF");
    expect(words.notPack).toBe("This PDF is not a recovery pack.");
    expect(words.damaged).toBe("This recovery pack PDF is damaged. Type the key or scan it.");
    expect(words.damagedNoScan).toBe("This recovery pack PDF is damaged. Type the key.");
    expect(words.notWhole).toBe("Not a whole master key.");
    expect(words.wrongKey("2026-11-23 · QZJV")).toBe(
      "Wrong master key. The expected key is dated 2026-11-23 · QZJV.",
    );
    expect(words.visibility).toEqual({
      show: "Show key",
      hide: "Hide key",
      shown: "Key shown",
      hidden: "Key hidden",
    });
  });

  it("names the key, the pack button and each refusal in Spanish", () => {
    const words = MASTER_KEY_FIELD_WORDS.es;
    expect(words.label).toBe("Clave maestra");
    expect(words.button).toBe("Elegir el PDF del paquete de recuperación");
    expect(words.notPack).toBe("Este PDF no es un paquete de recuperación.");
    expect(words.damaged).toBe(
      "Este PDF del paquete de recuperación está dañado. Escribe la clave o escanéala.",
    );
    expect(words.damagedNoScan).toBe(
      "Este PDF del paquete de recuperación está dañado. Escribe la clave.",
    );
    expect(words.notWhole).toBe("No es una clave maestra completa.");
    expect(words.wrongKey("2026-11-23 · QZJV")).toBe(
      "Clave maestra incorrecta. La clave esperada es la del 2026-11-23 · QZJV.",
    );
    expect(words.visibility).toEqual({
      show: "Mostrar clave",
      hide: "Ocultar clave",
      shown: "Clave visible",
      hidden: "Clave oculta",
    });
  });

  it.each([
    [
      "en",
      {
        scan: "Scan the recovery pack",
        scanning: "Hold the master key's QR code up to the camera.",
        notKeyCode: "That is not the master key's QR code.",
        cameraFailed: "The camera is not available.",
        camera: "Camera",
        stopScan: "Stop scanning",
      },
    ],
    [
      "es",
      {
        scan: "Escanear el paquete de recuperación",
        scanning: "Pon el código QR de la clave maestra delante de la cámara.",
        notKeyCode: "Ese no es el código QR de la clave maestra.",
        cameraFailed: "La cámara no está disponible.",
        camera: "Cámara",
        stopScan: "Dejar de escanear",
      },
    ],
  ] as const)("names the scan control and its lines in %s", (locale, words) => {
    expect(MASTER_KEY_FIELD_WORDS[locale]).toMatchObject(words);
  });

  it.each([
    ["ca-ES", "Aquest"],
    ["ca-ES-valencia", "Este"],
  ] as const)("names the required key and pack in %s", (locale, article) => {
    const words = MASTER_KEY_FIELD_WORDS[locale];
    expect(words.wrongKey("2026-11-23 · QZJV")).toBe(
      "La clau mestra és incorrecta. La clau esperada és la del 2026-11-23 · QZJV.",
    );
    expect(words.cameraFailed).toBe("La càmera no està disponible.");
    expect(words.elsewhere(2)).toContain("paquet de recuperació 2");
    expect(words.elsewhere(null)).toContain(`${article} paquet de recuperació`);
  });

  it("says which pack holds the master key, when it is known", () => {
    expect(MASTER_KEY_FIELD_WORDS.en.elsewhere(2)).toBe(
      "This recovery pack does not hold the master key. It is on recovery pack 2: choose that pack, or type the key from it.",
    );
    expect(MASTER_KEY_FIELD_WORDS.en.elsewhere(null)).toBe(
      "This recovery pack does not hold the master key: choose the pack that holds it, or type the key from it.",
    );
    expect(MASTER_KEY_FIELD_WORDS.es.elsewhere(2)).toBe(
      "Este paquete de recuperación no tiene la clave maestra. Está en el paquete de recuperación 2: elige ese paquete o introduce su clave.",
    );
    expect(MASTER_KEY_FIELD_WORDS.es.elsewhere(null)).toBe(
      "Este paquete de recuperación no tiene la clave maestra: elige el paquete que la tiene o introduce su clave.",
    );
  });
});

it("identifies the expected key and the pack that holds it in Galician", () => {
  const words = MASTER_KEY_FIELD_WORDS["gl-ES"];
  expect(words.wrongKey("2026-11-23 · QZJV")).toContain("2026-11-23 · QZJV");
  expect(words.elsewhere(42)).toContain("42");
  expect(words.elsewhere(null)).not.toContain("null");
});
