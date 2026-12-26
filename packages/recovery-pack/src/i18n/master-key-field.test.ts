import { describe, expect, it } from "vitest";
import { MASTER_KEY_FIELD_WORDS, masterKeyFieldWords, refusedKeyName } from "./master-key-field.js";

describe("the master-key field's words", () => {
  it("names the key, the pack button and each refusal in English", () => {
    const words = MASTER_KEY_FIELD_WORDS.en;
    expect(words.label).toBe("Master key");
    expect(words.button).toBe("Choose the recovery pack PDF");
    expect(words.notPack).toBe("This PDF is not a recovery pack.");
    expect(words.damaged).toBe("This recovery pack PDF is damaged.");
    expect(words.damagedNoScan).toBe("This recovery pack PDF is damaged.");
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
    expect(words.damaged).toBe("Este PDF del paquete de recuperación está dañado.");
    expect(words.damagedNoScan).toBe("Este PDF del paquete de recuperación está dañado.");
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
      "This recovery pack does not hold the master key. It is on recovery pack 2.",
    );
    expect(MASTER_KEY_FIELD_WORDS.en.elsewhere(null)).toBe(
      "This recovery pack does not hold the master key.",
    );
    expect(MASTER_KEY_FIELD_WORDS.es.elsewhere(2)).toBe(
      "Este paquete de recuperación no tiene la clave maestra. Está en el paquete de recuperación 2.",
    );
    expect(MASTER_KEY_FIELD_WORDS.es.elsewhere(null)).toBe(
      "Este paquete de recuperación no tiene la clave maestra.",
    );
  });
});

it("identifies the expected key and the pack that holds it in Galician", () => {
  const words = MASTER_KEY_FIELD_WORDS["gl-ES"];
  expect(words.wrongKey("2026-11-23 · QZJV")).toContain("2026-11-23 · QZJV");
  expect(words.elsewhere(42)).toContain("42");
  expect(words.elsewhere(null)).not.toContain("null");
});

it("only identifies an unnamed mismatch for a supplied key and an identified backup key", () => {
  const code = "promotion.break_glass_invalid";
  const masterKeyId = "13b5f8e1798205df";
  const keyName = "2026-11-23 · QZJV";
  const rejected = { code, params: { masterKeyId } };
  expect(refusedKeyName({ code, params: { masterKeyId, keyName } }, true)).toBe(keyName);
  expect(refusedKeyName(rejected, true)).toBeNull();
  expect(refusedKeyName(rejected, false)).toBeUndefined();
  expect(refusedKeyName({ ...rejected, code: "backup.artifact_invalid" }, true)).toBeUndefined();
  for (const params of [
    {},
    { masterKeyId: "" },
    { masterKeyId: "invalid" },
    { keyName: "" },
    { masterKeyId, keyName: " " },
    { masterKeyId, keyName: 42 },
  ])
    expect(refusedKeyName({ code, params }, true)).toBeUndefined();
});

it.each([
  ["en", "Wrong master key."],
  ["es", "Clave maestra incorrecta."],
  ["gl-ES", "A chave mestra é incorrecta."],
  ["ca-ES", "La clau mestra és incorrecta."],
  ["ca-ES-valencia", "La clau mestra és incorrecta."],
] as const)("gives the short refusal in %s", (locale, sentence) => {
  expect(MASTER_KEY_FIELD_WORDS[locale].wrongKey(null)).toBe(sentence);
});

it("identifies the expected key and recovery pack in the Basque preview", () => {
  const words = masterKeyFieldWords("eu-ES");
  expect(words.label).toBe("Gako nagusia");
  expect(words).toBe(MASTER_KEY_FIELD_WORDS["eu-ES"]);
  expect(words.wrongKey(null)).toBe("Gako nagusia okerra da.");
  expect(words.wrongKey("2026-11-23 · QZJV")).toContain("2026-11-23 · QZJV");
  expect(words.elsewhere(42)).toContain("42. berreskuratze-paketean");
  expect(words.elsewhere(null)).toBe("Berreskuratze-pakete honek ez du gako nagusia.");
});
