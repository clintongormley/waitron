import { fillTemplate } from "../fill-template.js";
import { describe, expect, it } from "vitest";
import { ACCOUNT_EMAIL_WORDS } from "./account-email.js";
import { ATTENDANCE_EMAIL_WORDS } from "./attendance-email.js";
import { boxEmailMessage } from "../box-alert-email.js";
import { mailWords } from "./mail-words.js";

it.each([
  ["ca-ES", "Introdueix", "aquest enllaç per"],
  ["ca-ES-valencia", "Introduïx", "este enllaç per a"],
] as const)("gives the profile code and link expiry in %s", (locale, enter, link) => {
  const words = mailWords(ACCOUNT_EMAIL_WORDS, locale);
  expect(words.emailChangeCode("012345", "13 de març")).toBe(
    `${enter} 012345 al teu perfil de Waitron. El codi caduca el 13 de març.`,
  );
  expect(words.useLink).toBe(`Fes servir ${link}`);
  expect(words.expires("13 de març")).toBe(
    `${locale === "ca-ES" ? "Aquest" : "Este"} enllaç d’un sol ús caduca el 13 de març.`,
  );
});

describe("account email wording", () => {
  it.each([
    [
      "en",
      "Hello Ann,",
      "This single-use link expires at tomorrow.",
      "Enter 123456 in your Waitron profile. This code expires at tomorrow.",
      "Use this link to",
    ],
    [
      "es",
      "Hola Ann,",
      "Este enlace de un solo uso caduca el tomorrow.",
      "Introduce 123456 en tu perfil de Waitron. Este código caduca el tomorrow.",
      "Usa este enlace para",
    ],
  ] as const)(
    "keeps the %s greeting and expiry instructions",
    (language, hello, expiry, code, useLink) => {
      const words = ACCOUNT_EMAIL_WORDS[language];
      expect(words.hello("Ann")).toBe(hello);
      expect(words.expires("tomorrow")).toBe(expiry);
      expect(words.emailChangeCode("123456", "tomorrow")).toBe(code);
      expect(words.useLink).toBe(useLink);
    },
  );
});

describe("attendance email wording", () => {
  it.each([
    [
      "en",
      "clock in",
      "clock out",
      "clock in or out",
      "Missing clock times: 2026-01-05",
      "On 2026-01-05 at Harbour, you did not clock out. Fix your hours at your next clock-in.",
    ],
    [
      "es",
      "fichar la entrada",
      "fichar la salida",
      "fichar la entrada y la salida",
      "Fichajes pendientes: 2026-01-05",
      "El 2026-01-05, en Harbour, faltó fichar la salida. Corrige las horas en tu próximo fichaje de entrada.",
    ],
  ] as const)(
    "keeps the %s missing-clock instructions",
    (language, clockIn, clockOut, both, subject, text) => {
      const words = ATTENDANCE_EMAIL_WORDS[language];
      expect(words.missingIn).toBe(clockIn);
      expect(words.missingOut).toBe(clockOut);
      expect(words.missingBoth).toBe(both);
      expect(fillTemplate(words.subject, { businessDay: "2026-01-05" })).toBe(subject);
      expect(
        fillTemplate(words.text, {
          businessDay: "2026-01-05",
          venueName: "Harbour",
          missing: clockOut,
        }),
      ).toBe(text);
    },
  );
});

it.each(["ca-ES", "ca-ES-valencia"] as const)("elides names and dates in %s mail", (locale) => {
  const clock = boxEmailMessage("clock.corrected", locale, "Bistro", {
    person: "Ana",
    before: "2026-03-11T12:00:00Z",
    beforeOffsetMinutes: 0,
  });
  expect(clock.text).toContain("dispositiu d’Ana");
  expect(clock.text).toContain("d’11/03/2026");
  expect(
    boxEmailMessage("start.unplanned_stop", locale, "Bistro", {
      lastRunningAt: "2026-03-01T12:00:00Z",
      lastRunningOffsetMinutes: 0,
    }).text,
  ).toContain("l’01/03/2026");
  expect(mailWords(ACCOUNT_EMAIL_WORDS, locale).expires("11 de març")).toContain("l’11 de març");
});

it("keeps the venue name and consonant sounds after de", () => {
  expect
    .soft(boxEmailMessage("storage.space_low", "ca-ES", "El Racó").text)
    .toContain("de El Racó");
  expect
    .soft(boxEmailMessage("clock.corrected", "ca-ES", "Bistro", { person: "Iolanda" }).text)
    .toContain("de Iolanda");
});

it.each([
  ["es", null, "Se cambió la cuenta bancaria que aparece en las facturas de pago aplazado el"],
  ["ca-ES", null, "S’ha canviat el compte bancari de les factures de pagament ajornat el"],
  ["ca-ES-valencia", "  ", "S’ha canviat el compte bancari de les factures de pagament ajornat el"],
] as const)("omits an unknown bank editor in %s", (language, editorName, start) => {
  const { text } = boxEmailMessage("venue.bank_account_changed", language, "Corner Bistro", {
    editorName,
    changedAt: "2026-11-09T11:58:00.000Z",
    changedAtOffset: 60,
  });
  expect(text.split("\n")[0]).toBe(`${start} 09/11/2026 12:58.`);
});
