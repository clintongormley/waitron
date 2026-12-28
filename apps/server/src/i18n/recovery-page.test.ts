import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENVIRONMENT_RECOVERY_WORDS } from "./recovery-actions.js";
import { BOOT_INCOMPLETE, OPERATOR_WORDS, RECOVERY_PAGE_WORDS } from "./recovery-page.js";
import { START_FAILURE_CAUSE_WORDS, START_FAILURE_FRAME_WORDS } from "./start-failure-page.js";
import { WAITING_PAGE_WORDS } from "./waiting-page.js";
import { START_FAILURE_CAUSES } from "../start-failure-cause.js";

describe("recovery page wording", () => {
  const redirect =
    /whoever installed|quien instaló|support|soporte|suport|(?:qui|persona que) (?:l[’'])?(?:va|ha) instal·l/i;
  const locales = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"] as const;
  it.each([
    ["eu-ES", "Waitron ez da abiarazi", "Saiatu berriro"],
    ["gl-ES", "Waitron non se iniciou", "Téntao de novo"],
    ["en-GB", "Waitron did not start", "Try again"],
    ["es-ES", "Waitron no ha arrancado", "Reintentar"],
    ["ca-ES", "Waitron no s’ha iniciat", "Torna-ho a provar"],
    ["ca-ES-valencia", "Waitron no s’ha iniciat", "Torna-ho a provar"],
  ] as const)("provides the %s heading and retry button", (locale, heading, retry) => {
    expect(RECOVERY_PAGE_WORDS[locale].heading).toBe(heading);
    expect(RECOVERY_PAGE_WORDS[locale].retry).toBe(retry);
  });

  it("keys the unfinished-start wording by its recorded code", () => {
    expect(BOOT_INCOMPLETE).toBe("server.boot_incomplete");
    expect(Object.hasOwn(START_FAILURE_CAUSES, "server.boot_incomplete")).toBe(true);
  });

  it("sends nobody to someone else on any row, in any language", () => {
    const rows: [string, Record<string, string>][] = [
      ...Object.entries(OPERATOR_WORDS).flatMap(([code, text]) =>
        locales.map(
          (lang) => [`${code} ${lang}`, { ...text![lang] }] as [string, Record<string, string>],
        ),
      ),
      ...locales.map(
        (lang) =>
          [`generic ${lang}`, { failed: WAITING_PAGE_WORDS[lang].carryOn.failed }] as [
            string,
            Record<string, string>,
          ],
      ),
      ...locales.map((lang): [string, Record<string, string>] => [
        `causes ${lang}`,
        { ...START_FAILURE_CAUSE_WORDS[lang], ...START_FAILURE_FRAME_WORDS[lang] },
      ]),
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
