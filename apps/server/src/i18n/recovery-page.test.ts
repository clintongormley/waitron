import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENVIRONMENT_RECOVERY_WORDS } from "./recovery-actions.js";
import {
  BOOT_INCOMPLETE,
  GENERIC_WORDS,
  OPERATOR_WORDS,
  RECOVERY_PAGE_WORDS,
  holderStalledText,
} from "./recovery-page.js";

describe("recovery page wording", () => {
  const redirect =
    /whoever installed|quien instaló|support|soporte|suport|(?:qui|persona que) (?:l[’'])?(?:va|ha) instal·l/i;
  const locales = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"] as const;
  it.each([
    ["eu-ES", "Waitron ez da abiarazi", "Saiatu berriro normal abiarazten"],
    ["gl-ES", "Waitron non se iniciou", "Volve tentar un arranque normal"],
    ["en-GB", "Waitron did not start", "Retry a normal boot"],
    ["es-ES", "Waitron no ha arrancado", "Reintentar un arranque normal"],
    ["ca-ES", "Waitron no s’ha iniciat", "Torna a provar l’inici normal"],
    ["ca-ES-valencia", "Waitron no s’ha iniciat", "Torna a provar l’inici normal"],
  ] as const)("provides the %s heading and retry button", (locale, heading, retry) => {
    expect(RECOVERY_PAGE_WORDS[locale].heading).toBe(heading);
    expect(RECOVERY_PAGE_WORDS[locale].retry).toBe(retry);
    const action = OPERATOR_WORDS["setup.start_again_move_unfinished"]![locale].action;
    expect(action).toContain(retry);
    if (locale.startsWith("ca"))
      expect(action).toMatch(/es perd tot .*inclosos els fitxers apartats/);
  });

  it.each([
    [
      "en-GB",
      "(no log yet)",
      "The log, and why the last start failed, are hidden: a settings file on the box could not be read, or a secret value has fewer than 8 characters and cannot be hidden safely.",
    ],
    [
      "es-ES",
      "(todavía no hay registro)",
      "El registro y el motivo por el que falló el último arranque están ocultos: no se pudo leer un archivo de configuración del servidor, o un valor secreto tiene menos de 8 caracteres y no se puede ocultar con seguridad.",
    ],
  ] as const)("tells a missing log from a hidden one in %s", (locale, noLog, logHidden) => {
    expect(RECOVERY_PAGE_WORDS[locale].noLog).toBe(noLog);
    expect(RECOVERY_PAGE_WORDS[locale].logHidden).toBe(logHidden);
  });

  it("provides the generic line in all preview languages", () => {
    expect(GENERIC_WORDS).toEqual({
      "eu-ES": {
        title: "Ezin izan da Waitron abiarazi.",
        action: "Eragiketak huts egin du, saiatu berriro.",
      },
      "gl-ES": {
        title: "Waitron non se puido iniciar.",
        action: "Non se puido completar a solicitude. Téntao de novo.",
      },
      "en-GB": {
        title: "Waitron could not start.",
        action: "Request unsuccessful, please try again.",
      },
      "es-ES": {
        title: "Waitron no ha podido arrancar.",
        action: "No se pudo completar la solicitud. Inténtalo de nuevo.",
      },
      "ca-ES": {
        title: "Waitron no s’ha pogut iniciar.",
        action: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
      },
      "ca-ES-valencia": {
        title: "Waitron no s’ha pogut iniciar.",
        action: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
      },
    });
  });

  it("provides the database-ahead wording in all preview languages", () => {
    expect(OPERATOR_WORDS["provisioning.database_ahead"]).toEqual({
      "eu-ES": {
        title:
          "Waitron zerbitzari honen datu-basea instalatutako bertsioaz bestelako batekin konfiguratu zen.",
        action:
          "Waitron berriz instalatzen baduzu, Waitron zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko da, salmentak barne, gero segurtasun-kopia bat leheneratu ezean.",
      },
      "gl-ES": {
        title:
          "Unha versión de Waitron distinta da instalada configurou a base de datos deste servidor.",
        action:
          "Se reinstalas Waitron, o servidor comeza de cero e pérdese todo, incluídas as vendas, salvo que despois restaures unha copia de seguridade.",
      },
      "en-GB": {
        title:
          "This box's database was set up by a different version of Waitron than the one installed.",
        action:
          "If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
      },
      "es-ES": {
        title:
          "La base de datos de este servidor la configuró una versión de Waitron distinta de la instalada.",
        action:
          "Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
      },
      "ca-ES": {
        title:
          "Una versió de Waitron diferent de la instal·lada va configurar la base de dades del servidor.",
        action:
          "Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restauri una còpia de seguretat.",
      },
      "ca-ES-valencia": {
        title:
          "Una versió de Waitron diferent de la instal·lada va configurar la base de dades del servidor.",
        action:
          "Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, incloses les vendes, llevat que després es restaure una còpia de seguretat.",
      },
    });
  });

  it.each([
    ["en-GB", "The change between the practice and the live restaurant did not finish."],
    ["es-ES", "El cambio entre el restaurante de prácticas y el real no ha terminado."],
    ["ca-ES", "El canvi entre el restaurant de pràctiques i el real no ha acabat."],
    ["ca-ES-valencia", "El canvi entre el restaurant de pràctiques i el real no ha acabat."],
    ["gl-ES", "O cambio entre o restaurante de prácticas e o real non rematou."],
    ["eu-ES", "Praktikatzeko jatetxearen eta benetakoaren arteko aldaketa ez da amaitu."],
  ] as const)("says in %s which change did not finish", (locale, title) => {
    expect(OPERATOR_WORDS["go_live.swap_unfinished"]?.[locale].title).toBe(title);
  });

  it("keys the unfinished-start wording by its recorded code", () => {
    expect(BOOT_INCOMPLETE).toBe("server.boot_incomplete");
    expect(Object.hasOwn(OPERATOR_WORDS, "server.boot_incomplete")).toBe(true);
    expect(OPERATOR_WORDS[BOOT_INCOMPLETE]).toBeDefined();
  });

  it("names the stalled holder in the title", () => {
    expect(holderStalledText("restore")["en-GB"].title).toBe(
      "The box's database is held by a restore from a backup, which appears to have stopped responding.",
    );
  });

  it.each(["server", "restore", "rejoin", "provisioning", "script", undefined] as const)(
    "explains the stalled holder (%s) and names nobody to ask",
    (kind) => {
      const text = holderStalledText(kind);
      expect(text["en-GB"].action).toContain(
        "Turning off the box ends any program holding the database.",
      );
      expect(text["es-ES"].action).toContain(
        "Al apagar el servidor se cierra cualquier programa que tenga ocupada la base de datos.",
      );
      for (const lang of locales) {
        expect(text[lang].action, lang).not.toMatch(redirect);
      }
    },
  );

  it("sends nobody to someone else on any row, in any language", () => {
    const rows: [string, Record<string, string>][] = [
      ...Object.entries(OPERATOR_WORDS).flatMap(([code, text]) =>
        locales.map(
          (lang) => [`${code} ${lang}`, { ...text![lang] }] as [string, Record<string, string>],
        ),
      ),
      ...locales.map(
        (lang) =>
          [`generic ${lang}`, { ...GENERIC_WORDS[lang] }] as [string, Record<string, string>],
      ),
      ...locales.map(
        (lang) =>
          [`environment ${lang}`, { ...ENVIRONMENT_RECOVERY_WORDS[lang] }] as [
            string,
            Record<string, string>,
          ],
      ),
      ...locales.map(
        (lang) =>
          [
            `page words ${lang}`,
            Object.fromEntries(
              Object.entries(RECOVERY_PAGE_WORDS[lang]).map(([key, value]) => [
                key,
                typeof value === "function"
                  ? String((value as (...args: unknown[]) => unknown)("x", 1))
                  : value,
              ]),
            ),
          ] as [string, Record<string, string>],
      ),
    ];
    expect(rows.length).toBeGreaterThan(6);
    for (const [label, fields] of rows) {
      for (const [field, value] of Object.entries(fields)) {
        expect(value, `${label} ${field}`).not.toMatch(redirect);
      }
    }
  });

  // Reads the module's source as text; it does not observe what loads at runtime.
  it.each(["recovery-page.ts", "recovery-page-details.ts"])("%s imports only types", (file) => {
    const source = readFileSync(new URL("./" + file, import.meta.url), "utf8");
    const forwarded = [...source.matchAll(/^export [^;]*? from "([^"]+)";/gm)].map(
      (match) => match[1],
    );
    expect(forwarded).toEqual(file === "recovery-page.ts" ? ["./recovery-page-details.js"] : []);
    const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line).toMatch(/^import type\b/);
  });
});
