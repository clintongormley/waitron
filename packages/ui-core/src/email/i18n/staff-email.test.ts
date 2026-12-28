import { invoiceOrderLabel } from "./guest-email.js";
import { expect, it } from "vitest";
import { WAITRON_DEFAULTS } from "../../theme/waitron.js";
import * as email from "../../email.js";

it.each([
  [
    "invitation",
    "Configura a túa conta de Waitron",
    "ou introduce estes seis díxitos no punto de venda.",
  ],
  ["password_reset", "Restablece o teu contrasinal de Waitron", "Contrasinal temporal: 012345"],
  ["pin_recovery", "Restablece o teu PIN de Waitron", "Esqueciches o PIN?"],
  [
    "email_change",
    "Confirma o teu novo correo de Waitron",
    "Introduce este código en Configuración da conta para confirmar o teu novo enderezo de correo.",
  ],
] as const)("writes both Galician %s bodies", (purpose, subject, phrase) => {
  const expiry = "2026-09-09T12:00:00.000Z";
  const mail = email.accountEmail(
    WAITRON_DEFAULTS,
    {
      locale: "gl-ES",
      purpose,
      displayName: "Ann",
      actionUrl: "https://dashboard.example.test",
      code: "012345",
      codeExpiresAt: expiry,
    },
    { timeZone: "Europe/Madrid" },
  );
  expect(mail.subject).toBe(subject);
  expect(mail.text).toContain(phrase);
  if (purpose === "password_reset")
    expect(mail.html).toMatch(/Contrasinal temporal<br><strong[^>]*>012345<\/strong>/);
  else expect(mail.html).toContain(phrase);
});

it.each([
  ["en-GB", "clock in or out", "issues are", "Open Hours"],
  ["es-ES", "fichar la entrada y la salida", "asuntos pendientes", "Abre Horas"],
  ["gl-ES", "fichar a entrada e a saída", "incidencias pendentes", "Abre Horas"],
  ["ca-ES", "fitxar ni l’entrada ni la sortida", "incidències pendents", "Obre Hores"],
  ["ca-ES-valencia", "fitxar ni l’entrada ni l’eixida", "incidències pendents", "Obri Hores"],
])("names both missing times and counts open issues in %s", (locale, missing, issues, action) => {
  const language = email.mailLanguage(locale);
  const day = "2026-10-12";
  const at = "2026-10-12T12:00:00Z";
  const sender = "Harbour";
  expect(email.attendanceEmail(language, day, sender, "both").text).toContain(missing);
  const hours = (count: number) => email.monthlyHoursEmail(language, day, at, "UTC", count);
  expect(hours(2)).toMatchObject({ label: action, text: expect.stringContaining("2 " + issues) });
  expect(hours(1).text).not.toContain(issues);
});
it.each([
  ["en-GB", "password was changed"],
  ["es-ES", "tu contraseña"],
  ["gl-ES", "teu contrasinal"],
  ["ca-ES", "teva contrasenya"],
  ["ca-ES-valencia", "teua contrasenya"],
])("identifies the changed role, password and reset link in %s", (locale, password) => {
  const at = "2026-10-12T12:00:00Z";
  const sender = "Harbour";
  const added = email.roleMembershipEmail(
    { locale, at, editorName: "Ann", change: "added" },
    "Bar",
    "UTC",
  );
  expect(added.subject).toContain("Bar");
  expect(added.text).toMatch(/Ann.*Bar/);
  expect(
    email.securityChangeEmail(locale, sender, at, "UTC", { change: "password_changed" }).text,
  ).toContain(password);
  const reset = email.accountEmail(
    WAITRON_DEFAULTS,
    {
      locale,
      purpose: "password_reset",
      displayName: "Ana",
      code: "123456",
      codeExpiresAt: at,
      actionUrl: "https://box.test/",
    },
    { timeZone: "UTC", sender, privacyNoticeUrl: "https://box.test/privacy" },
  );
  expect(reset.text).toMatch(
    /Harbour.*Ana.*123456.*https:\/\/box.test\/.*https:\/\/box.test\/privacy/s,
  );
});
it.each([
  ["en-GB", "order", "more"],
  ["es-ES", "pedido", "más"],
  ["gl-ES", "pedido", "máis"],
  ["ca-ES", "comanda", "més"],
  ["ca-ES-valencia", "comanda", "més"],
])("distinguishes one unfinished order from a partial list in %s", (locale, order, more) => {
  const sender = "Harbour";
  const day = "2026-10-12";
  const report = (remaining: number) =>
    email.dailyReportEmail(WAITRON_DEFAULTS, {
      locale,
      sender,
      businessDay: day,
      salesUrl: "https://box.test/report",
      totals: {
        billsClosed: { count: 1, total: "1.00" },
        received: "1.00",
        deferredPayments: "0.00",
        gross: "1.00",
        tips: "0.00",
      },
      stuckOrders: { numbers: [42], more: remaining },
    });
  expect(report(0).text).toContain(order + " 42 ");
  expect(report(3).html).toContain("3 " + more);
});

it("uses the fallback for Ready unless a translated message was supplied", () => {
  const ready = (message?: string) => email.collectionReadyEmail("xx", "en", 42, "Bar", message);
  expect(ready().subject).toBe("Your order 42 is ready");
  expect(ready().mail.title).toBe("Your order is ready");
  expect(ready("Ready at the bar").mail).toMatchObject({
    language: "xx",
    title: "Ready at the bar",
  });
  expect(invoiceOrderLabel("eu-ES")).toBe("Ikusi eskaera");
});

it("shows the login code, outside address and password warning in HTML", () => {
  const { html } = email.accountEmail(
    WAITRON_DEFAULTS,
    {
      locale: "en-GB",
      purpose: "sign_in",
      displayName: "Ana",
      actionUrl: "https://staff.example.test",
      code: "012345",
      codeExpiresAt: "2026-09-09T12:00:00Z",
    },
    { timeZone: "Europe/Madrid" },
  );
  expect(html).toMatch(/Code<br><strong[^>]*>012345<\/strong>/);
  expect(html).toContain('href="https://staff.example.test"');
  expect(html).toContain("somebody else used your password");
});
