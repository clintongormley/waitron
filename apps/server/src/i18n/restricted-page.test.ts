import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RESTRICTED_PAGE_WORDS,
  RESTRICTED_RETURN_WORDS,
  STANDING_DOWN_PAGE_WORDS,
} from "./restricted-page.js";

describe("stepped-down page wording", () => {
  it.each([
    [
      "ca-ES",
      "si s’esborra aquest servidor, s’hi guarden a part i no s’eliminen",
      "Comprova l’hora dels dos servidors",
    ],
    [
      "ca-ES-valencia",
      "si s’esborra este servidor, s’hi guarden a banda i no s’eliminen",
      "Comprova l’hora dels dos servidors",
    ],
    [
      "gl-ES",
      "se se borra este servidor, gárdanse á parte nel e non se eliminan",
      "Comproba a hora dos dous servidores",
    ],
  ] as const)("warns about unsaved hours and both clocks in %s", (locale, retention, clocks) => {
    expect(RESTRICTED_RETURN_WORDS[locale]["hours-refused"]).toContain(retention);
    expect(RESTRICTED_RETURN_WORDS[locale].clock).toContain(clocks);
  });
  it.each([
    [
      "ca-ES",
      "Mantén aquest servidor encès",
      "El servidor principal no ha pogut confirmar el retorn.",
      "només",
    ],
    [
      "ca-ES-valencia",
      "Mantín este servidor encés",
      "El servidor principal no ha pogut confirmar el retorn.",
      "només",
    ],
    [
      "gl-ES",
      "Mantén este servidor acendido",
      "O servidor principal non puido confirmar a devolución.",
      "só está nel",
    ],
  ] as const)(
    "keeps the conditions for returning records in %s",
    (locale, power, unconfirmed, record) => {
      const text = RESTRICTED_RETURN_WORDS[locale];
      expect(text["needs-attention"]).toContain(power);
      expect(text.clash).toBe(unconfirmed);
      expect(text["record-clash"]).toContain(record);
    },
  );
  it.each([
    [
      "en-GB",
      "This box no longer runs the venue",
      "Open the dashboard on the new main box.",
      "Progress",
      "This page could not be shown.",
    ],
    [
      "es-ES",
      "El local ya no funciona con este servidor",
      "Abrir el panel en el nuevo servidor principal.",
      "Progreso",
      "No se ha podido mostrar esta página.",
    ],
  ] as const)(
    "provides the %s title, dashboard link, progress link and failure heading, and nothing else",
    (locale, title, openDashboard, progress, failed) => {
      expect(RESTRICTED_PAGE_WORDS[locale]).toEqual({ title, openDashboard, progress, failed });
    },
  );

  it.each([
    ["en-GB", "This box is standing down", "Another box now runs the venue.", "Restarting…"],
    [
      "es-ES",
      "Este servidor se está retirando",
      "Otro servidor lleva ahora el local.",
      "Reiniciando…",
    ],
  ] as const)("provides the %s standing-down words", (locale, title, body, restarting) => {
    expect(STANDING_DOWN_PAGE_WORDS[locale]).toEqual({ title, body, restarting });
  });

  it.each([
    [
      "en-GB",
      "This box is still sending its invoice records and working hours to the main box. Keep it switched on and connected; it keeps trying by itself.",
      "This box cannot yet confirm that the main box holds all the invoice records and working hours this box holds. Keep this box switched on; it tries again by itself.",
    ],
    [
      "es-ES",
      "Este servidor aún está enviando sus registros de facturación y horas trabajadas al servidor principal. Mantenlo encendido y conectado; lo sigue intentando por sí mismo.",
      "Este servidor aún no puede confirmar que el servidor principal tenga todos los registros de facturación y horas trabajadas que tiene este servidor. Mantén este servidor encendido; lo vuelve a intentar por sí mismo.",
    ],
  ] as const)(
    "names working hours beside invoice records in the %s return's waiting, sending and needs-attention lines",
    (locale, sending, refused) => {
      expect(RESTRICTED_RETURN_WORDS[locale].waiting).toBe(sending);
      expect(RESTRICTED_RETURN_WORDS[locale].sending).toBe(sending);
      expect(RESTRICTED_RETURN_WORDS[locale]["needs-attention"]).toBe(refused);
    },
  );

  // Reads the module's source as text; it does not observe what loads at runtime.
  it("imports only types", () => {
    const source = readFileSync(new URL("./restricted-page.ts", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line).toMatch(/^import type\b/);
  });
});
