import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RESTRICTED_DOWNLOAD_WORDS, RESTRICTED_MAIN_BOX_WORDS } from "./restricted-page.js";
import { REPLACED_PAGE_WORDS, SHUTDOWN_WAIT_WORDS, WAITING_PAGE_WORDS } from "./waiting-page.js";

const regionalLocales = ["ca-ES", "ca-ES-valencia"] as const;

describe("waiting page wording", () => {
  // Reads the module's source as text; it does not observe what loads at runtime.
  it("imports only types", () => {
    const source = readFileSync(new URL("./waiting-page.ts", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line).toMatch(/^import type\b/);
  });

  it("names the unreachable box in Galician", () => {
    expect(WAITING_PAGE_WORDS["gl-ES"].title).toBe("Este servidor non pode conectar co outro");
  });

  it("gives every language the same parts", () => {
    for (const words of Object.values(WAITING_PAGE_WORDS)) {
      expect(words.title).not.toBe("");
      expect(words.body).toContain("({a})");
      expect(words.carryOn.switchedOff).toContain("({a})");
      expect(words.otherBox).not.toBe("");
    }
  });

  it.each(regionalLocales)("uses singular and plural wait times in %s", (locale) => {
    const { carryOn } = WAITING_PAGE_WORDS[locale];
    const download = RESTRICTED_DOWNLOAD_WORDS[locale];
    const when = locale === "ca-ES" ? "d’aquí a" : "d’ací a";
    for (const { throttled } of [carryOn, download]) {
      expect(throttled(1)).toContain(`${when} un minut. No s’ha canviat res.`);
      expect(throttled(2)).toContain(`${when} 2 minuts. No s’ha canviat res.`);
    }
  });

  it.each([
    ["en-GB", "The lockout ends in a minute.", "The lockout ends in 2 minutes."],
    [
      "eu-ES",
      "Blokeoa minutu baten buruan amaituko da.",
      "Blokeoa 2 minuturen buruan amaituko da.",
    ],
    ["gl-ES", "O bloqueo remata dentro dun minuto.", "O bloqueo remata dentro de 2 minutos."],
    ["es-ES", "El bloqueo termina en un minuto.", "El bloqueo termina en 2 minutos."],
  ] as const)("states when the lockout ends in %s", (locale, singular, plural) => {
    for (const { throttled } of [
      WAITING_PAGE_WORDS[locale].carryOn,
      RESTRICTED_DOWNLOAD_WORDS[locale],
    ]) {
      expect(throttled(1)).toContain(singular);
      expect(throttled(2)).toContain(plural);
    }
  });

  it.each([
    ["ca-ES", "Inicia la sessió per continuar venent aquí o per mantenir-lo aturat."],
    ["ca-ES-valencia", "Inicia la sessió per a continuar venent ací o per a mantindre’l parat."],
  ] as const)("explains both stopped-page choices in %s", (locale, explanation) => {
    expect(SHUTDOWN_WAIT_WORDS[locale].body).toContain(explanation);
  });

  it.each(regionalLocales)(
    "says the venue was unchanged after the relevant refusals in %s",
    (locale) => {
      const { carryOn } = WAITING_PAGE_WORDS[locale];
      const download = RESTRICTED_DOWNLOAD_WORDS[locale];
      for (const refusal of [
        carryOn.signInRefused,
        carryOn.notPermitted,
        download.otherPage,
        download.signInRefused,
        download.passkeyRefused,
        download.passkeyExpired,
        download.notPermitted,
      ]) {
        expect(refusal).toContain("No s’ha canviat res.");
      }
    },
  );

  it("names the Galician recovery guide on the replacement page", () => {
    expect(REPLACED_PAGE_WORDS["gl-ES"].guide).toBe(
      "Como restaurar a copia de seguridade do novo servidor",
    );
  });

  it.each(regionalLocales)("links to the translated replacement guide in %s", (locale) => {
    expect(REPLACED_PAGE_WORDS[locale].guide).toBe(
      "Com restaurar la còpia del servidor de substitució",
    );
  });

  it.each([
    [
      "ca-ES",
      "Aquest servidor no pot connectar amb l’altre",
      "Aquest servidor ja ha traspassat el local a ",
    ],
    [
      "ca-ES-valencia",
      "Este servidor no pot connectar amb l’altre",
      "Este servidor ja ha traspassat el local a ",
    ],
  ] as const)(
    "uses the %s heading, form labels and handover sentence",
    (locale, title, handover) => {
      const words = WAITING_PAGE_WORDS[locale];
      expect(words.title).toBe(title);
      expect(words.body).toBe(
        locale === "ca-ES"
          ? "Aquest servidor no està fent vendes. Si l’altre servidor ({a}) està apagat, aquest pot prendre el relleu."
          : "Este servidor no està fent vendes. Si l’altre servidor ({a}) està apagat, este pot prendre el relleu.",
      );
      expect(words.carryOn.email).toBe("Correu electrònic");
      expect(RESTRICTED_DOWNLOAD_WORDS[locale].email).toBe("Correu electrònic");
      expect(words.carryOn.knownHandover).toEqual([
        handover,
        ". No pot prendre el relleu com a servidor principal.",
      ]);
      expect(RESTRICTED_MAIN_BOX_WORDS[locale]).toBe("servidor principal");
    },
  );
});
