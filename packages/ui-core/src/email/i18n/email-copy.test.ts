import { cancellationOpening } from "./guest-email.js";
import { backupEmailWords } from "../backup.js";
import { ATTENDANCE_EMAIL_WORDS } from "./attendance-email.js";
import { mailTime } from "../mail-time.js";
import { WAITRON_DEFAULTS } from "../../theme/waitron.js";
import { shownRoleName } from "@waitron/shared/src/i18n/person-list-labels.js";
import * as email from "../../email.js";
import { fillTemplate } from "../fill-template.js";
import { describe, expect, it } from "vitest";
import { boxEmailMessage } from "../box-alert.js";
import { mailWords } from "./mail-words.js";

it.each([
  ["ca-ES", "Introdueix aquest codi", "Obre Configuració del compte"],
  ["ca-ES-valencia", "Introduïx este codi", "Obri Configuració del compte"],
  ["en", "Enter this code", "Open Account settings"],
  ["es", "Introduce este código", "Abre Configuración de la cuenta"],
] as const)("names Account settings for the address code in %s", (locale, enter, link) => {
  const words = mailWords(email.ACCOUNT_EMAIL_WORDS, locale);
  expect(words.emailChangeCode).toContain(enter);
  expect(words.emailChangeLink).toBe(link);
  expect(words.codeExpiry("13:00")).toContain("13:00");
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

it.each([
  ["en-GB", "Your order 42 was cancelled", "X refunded to your card."],
  ["es-ES", "Tu pedido 42 se ha cancelado", "Se han devuelto X a tu tarjeta."],
  ["ca-ES", "La teva comanda 42 s’ha cancel·lat", "S’han retornat X a la teva targeta."],
  ["ca-ES-valencia", "La teua comanda 42 s’ha cancel·lat", "S’han retornat X a la teua targeta."],
  ["gl-ES", "O teu pedido 42 foi cancelado", "Devolvéronse X á túa tarxeta."],
  ["eu-ES", "Zure 42. eskaera bertan behera utzi da", "X itzuli dira zure txartelera."],
] as const)("names the cancelled order and the card refund in %s", (locale, title, sentence) => {
  expect(cancellationOpening(locale, 42, "X")).toEqual({ title, sentence });
});

it("keeps Valencian in the Ready subject and heading", () => {
  const ready = email.collectionReadyEmail("ca-ES-valencia", "en", 42, "Sea & Sky");
  expect(ready.subject).toBe("La teua comanda 42 està a punt");
  expect(ready.text).toBe(ready.subject + "\nSea & Sky");
  expect(ready.mail).toMatchObject({
    language: "ca-ES-valencia",
    title: "La teua comanda està a punt",
    highlight: { label: "El teu número", value: "42" },
  });
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "shares staff codes and account notices in %s",
  (locale) => {
    const lang = email.mailLanguage(locale);
    const copy = mailWords(email.ACCOUNT_EMAIL_WORDS, lang);
    const at = "2026-09-09T12:00:00.000Z";
    const venue = "Harbour";
    const editorName = "Ann";
    const timeZone = "Europe/Madrid";
    const invitation = email.accountEmail(
      WAITRON_DEFAULTS,
      {
        locale,
        purpose: "invitation",
        displayName: "A<&",
        code: "012345",
        actionUrl: "https://example.test/",
        codeExpiresAt: at,
        roles: [{ builtInKey: "staff", name: null }],
      },
      { timeZone },
    );
    expect(invitation.subject).toBe(copy.invitationSubject);
    expect(invitation.html).toContain("A&lt;&amp;");
    expect(invitation.text).toContain(
      copy.yourRoles(shownRoleName({ builtInKey: "staff", name: null }, [], locale).label),
    );
    const event = { locale, venue, editorName, at };
    const when = mailTime(at, locale, timeZone);
    expect(email.emailChanged(event, timeZone).text).toBe(
      mailWords(email.EMAIL_CHANGED_WORDS, lang).text(editorName, venue, when),
    );
    expect(email.roleMembershipEmail({ ...event, change: "removed" }, "Bar", timeZone).text).toBe(
      mailWords(email.ROLE_MEMBERSHIP_EMAIL_WORDS, lang).removed.text(editorName, "Bar", when),
    );
    expect(
      email.securityChangeEmail(locale, venue, at, timeZone, {
        change: "pin_changed_by_manager",
        editorName,
      }).text,
    ).toBe(
      mailWords(email.SECURITY_CHANGE_EMAIL_WORDS, lang).managerPin.text(editorName, venue, when),
    );
  },
);

it("shares the Galician backup failure details with Cloud", () => {
  const message = backupEmailWords(
    {
      code: "backup.overdue",
      failing: [{ place: "folder", failingSince: "2026-12-21", refused: true }],
      others: [{ place: "spare", upToDate: true }],
    },
    "gl-ES",
    "gl-ES",
  );
  expect(message.text).toContain("Denegouse o acceso.");
  expect(message.text).toContain("Outras copias: Copia no servidor de reserva, ao día.");
});
