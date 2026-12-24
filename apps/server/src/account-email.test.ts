import { expected } from "./testing/i18n/account-mail-words.js";
import { describe, expect, it, vi } from "vitest";

import { PERSON_ROLE_NAMES } from "@waitron/shared";
import { composeAccountEmail } from "./account-email.js";
import { messageSender } from "./testing/account-mail.js";

describe("account email", () => {
  it.each([
    ["2026-03-29T00:30:00.000Z", "01:30 CET"],
    ["2026-03-29T01:30:00.000Z", "03:30 CEST"],
  ])("formats expiry %s in the venue time zone", async (expiresAt, expected) => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      {
        url: "smtp://mail.example.test:587",
        from: "hello@example.test",
        timeZone: "Europe/Madrid",
      },
      { sendMail, close() {} },
    );
    const outcome = await sender({
      purpose: "email_change",
      email: "bea@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/profile",
      code: "123456",
      expiresAt,
      codeExpiresAt: expiresAt,
      locale: "en-GB",
    });
    expect(outcome).toEqual({ status: "sent" });
    const message = sendMail.mock.calls[0]![0] as { text: string; html: string };
    expect(message.text).not.toContain("link expires");
    expect(message.text).toContain(`Expires: 29 Mar 2026 ${expected}`);
    expect(message.html).toContain(expected);
    expect(message.text).not.toContain("UTC");
  });

  it("sends an invitation code without putting it in the subject", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      {
        url: "smtp://mail.example.test:587",
        from: "Waitron <hello@example.test>",
        timeZone: "UTC",
        privacyNoticeUrl: "https://restaurant.example/privacy",
      },
      { sendMail, close() {} },
    );
    await sender({
      purpose: "invitation",
      email: "bea@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/",
      code: "012345",
      codeExpiresAt: "2026-09-09T12:00:00.000Z",
      expiresAt: "2026-09-09T12:00:00.000Z",
      locale: "en-GB",
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Waitron <hello@example.test>",
        to: "bea@example.test",
        subject: "Set up your Waitron account",
      }),
    );
    const message = sendMail.mock.calls[0]![0] as { subject: string; text: string; html: string };
    expect(message.subject).not.toContain("012345");
    expect(message.text).toContain("012345");
    expect(message.html).toContain("012345");
    expect(message.html).toContain('href="https://restaurant.example/privacy"');
  });

  it("sends an invitation with no privacy notice when the settings hold no privacy page", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      {
        url: "smtp://mail.example.test:587",
        from: "Waitron <hello@example.test>",
        timeZone: "UTC",
      },
      { sendMail, close() {} },
    );
    await sender({
      purpose: "invitation",
      email: "bea@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/",
      code: "012345",
      codeExpiresAt: "2026-09-09T12:00:00.000Z",
      expiresAt: "2026-09-09T12:00:00.000Z",
      locale: "en-GB",
    });
    const message = sendMail.mock.calls[0]![0] as { text: string; html: string };
    expect(message.text).not.toContain("Privacy notice");
    expect(message.html).not.toContain("Privacy notice");
    expect(message.html).toContain('href="https://dashboard.example.test/"');
    expect(message.html).toContain("https://dashboard.example.test/");
  });

  it("uses password-reset wording for a reset action", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      { url: "smtp://mail.example.test:587", from: "hello@example.test", timeZone: "UTC" },
      { sendMail, close() {} },
    );
    await sender({
      purpose: "password_reset",
      email: "bea@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/",
      code: "123456",
      codeExpiresAt: "2026-09-08T12:10:00.000Z",
      expiresAt: "2026-09-08T12:30:00.000Z",
      locale: "en-GB",
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Reset your Waitron password",
        text: expect.stringContaining("Enter it in Password at https://dashboard.example.test/."),
      }),
    );
  });

  it.each([
    [
      "en-GB",
      "Enter it in Password at https://dashboard.example.test/",
      "or enter these six digits on your till.",
    ],
    [
      "es-ES",
      "Introdúcela en el campo Contraseña en https://dashboard.example.test/",
      "o introduce estos seis dígitos en tu caja.",
    ],
  ])("tells a %s invitee where to enter their code", async (locale, control, till) => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      { url: "smtp://mail.example.test:587", from: "hello@example.test", timeZone: "UTC" },
      { sendMail, close() {} },
    );
    await sender({
      purpose: "invitation",
      email: "bea@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/",
      code: "123456",
      codeExpiresAt: "2026-09-08T12:10:00.000Z",
      expiresAt: "2026-09-09T12:00:00.000Z",
      locale,
    });
    const message = sendMail.mock.calls[0]![0] as { text: string; html: string };
    expect(message.text).toContain("123456");
    expect(message.text).toContain(control);
    expect(message.text).toContain("https://dashboard.example.test/");
    expect(message.html).toContain("123456");
    expect(message.html.replace(/<[^>]+>/g, "")).toContain(control);
    expect(message.text).toContain(till);
    expect(message.html).toContain(till);
    expect(message.html).toContain('href="https://dashboard.example.test/"');
    expect(message.text).toContain("UTC");
  });

  it.each([
    ["en-GB", "Use these six digits in 'Forgot PIN?' on your till."],
    ["es-ES", "Usa estos seis dígitos en «¿Has olvidado el PIN?» en tu caja."],
  ])("points %s PIN recovery mail to the till’s keypad", (locale, instructions) => {
    const message = composeAccountEmail(
      {
        purpose: "pin_recovery",
        email: "bea@example.test",
        displayName: "Bea",
        actionUrl: "https://dashboard.example.test/",
        code: "123456",
        codeExpiresAt: "2026-09-08T12:10:00.000Z",
        expiresAt: "2026-09-08T12:10:00.000Z",
        locale,
      },
      { timeZone: "UTC" },
    );
    expect(message.text).toContain(instructions);
    expect(message.html).toContain(instructions);
  });

  it("explains how to confirm a replacement email", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      { url: "smtp://mail.example.test:587", from: "hello@example.test", timeZone: "UTC" },
      { sendMail, close() {} },
    );
    await sender({
      purpose: "email_change",
      email: "new@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/",
      code: "123456",
      codeExpiresAt: "2026-09-08T12:10:00.000Z",
      expiresAt: "2026-09-08T12:30:00.000Z",
      locale: "en-GB",
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "new@example.test",
        subject: "Confirm your new Waitron email",
      }),
    );
    const message = sendMail.mock.calls[0]![0] as { text: string };
    expect(message.text).toContain(
      "Enter this code in Account settings to confirm your new email address.",
    );
    expect(message.text).toContain("Expires: 8 Sep 2026 12:10 UTC");
    expect(message.text).not.toContain("12:30 UTC");
  });

  it("localises a Spanish recipient's invitation and expiry", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      { url: "smtp://mail.example.test:587", from: "hello@example.test", timeZone: "UTC" },
      { sendMail, close() {} },
    );
    await sender({
      purpose: "invitation",
      email: "bea@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/",
      code: "012345",
      codeExpiresAt: "2026-09-09T12:00:00.000Z",
      expiresAt: "2026-09-09T12:00:00.000Z",
      locale: "es-ES",
    });
    const message = sendMail.mock.calls[0]![0] as { subject: string; text: string; html: string };
    expect(message.subject).toBe("Configura tu cuenta de Waitron");
    expect(message.text).toContain("Hola, Bea");
    expect(message.text).toContain("9 sep 2026");
    expect(message.text).toContain("UTC");
  });

  it("gives a Spanish recipient the code for a replacement email in Spanish", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "m1" });
    const sender = messageSender(
      { url: "smtp://mail.example.test:587", from: "hello@example.test", timeZone: "UTC" },
      { sendMail, close() {} },
    );
    await sender({
      purpose: "email_change",
      email: "nuevo@example.test",
      displayName: "Bea",
      actionUrl: "https://dashboard.example.test/",
      code: "654321",
      codeExpiresAt: "2026-09-08T12:10:00.000Z",
      expiresAt: "2026-09-08T12:30:00.000Z",
      locale: "es-ES",
    });
    const message = sendMail.mock.calls[0]![0] as { subject: string; text: string; html: string };
    expect(message.subject).toBe("Confirma tu nuevo correo de Waitron");
    expect(message.text).toContain(
      "Introduce este código en Configuración de la cuenta para confirmar tu nueva dirección de correo.",
    );
    expect(message.html).toContain(`>${expected.accountSettings}</a>`);
  });
});

it("preserves a structured sender name in the account envelope", async () => {
  const sendMail = vi.fn().mockResolvedValue({});
  const from = { name: "Harbour Kitchen", address: "venue@example.test" };
  await messageSender(
    { url: "smtp://localhost", from, timeZone: "UTC" },
    { sendMail, close() {} },
  )({
    purpose: "invitation",
    email: "admin@example.test",
    displayName: "Admin",
    actionUrl: "https://venue.example.test/",
    code: "012345",
    codeExpiresAt: "2026-10-23T12:00:00Z",
    expiresAt: "2026-10-23T12:00:00Z",
    locale: "en-GB",
  });
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from }));
});

describe("invitation roles", () => {
  const invitation = {
    purpose: "invitation" as const,
    email: "ana@example.test",
    displayName: "Anna",
    actionUrl: "https://dashboard.example.test/",
    code: "012345",
    codeExpiresAt: "2026-09-09T12:00:00.000Z",
    expiresAt: "2026-09-09T12:00:00.000Z",
  };
  it.each(["invitation", "password_reset", "pin_recovery", "email_change"] as const)(
    "shows the venue and a prominent code before the expiry for %s",
    (purpose) => {
      const mail = composeAccountEmail(
        { ...invitation, purpose, locale: "es-ES", roles: [{ builtInKey: "staff", name: null }] },
        {
          timeZone: "Europe/Madrid",
          sender: "Bar & Grill",
          privacyNoticeUrl: "https://bar.test/privacy",
        },
      );
      expect(mail.text).toContain("Bar & Grill");
      expect(mail.html?.match(/012345/g)).toHaveLength(1);
      expect(mail.html).toContain("Bar &amp; Grill</h2>");
      expect(mail.html).toContain("prefers-color-scheme: dark");
      expect(mail.html).toMatch(/font-size:36px[^>]*>012345<\/strong>[\s\S]*14:00 CEST/);
      expect(mail.html).toContain('href="https://bar.test/privacy"');
      if (purpose === "invitation") {
        expect(mail.html?.split("012345")[0]).toContain(expected.staffRole);
        expect(mail.html).toContain('href="https://dashboard.example.test/"');
      }
    },
  );

  const roles = [
    { builtInKey: "staff" as const, name: null },
    { builtInKey: null, name: "Bar <&" },
  ];

  it.each([
    ["ca-ES", expected.roles, expected.rolesHtml],
    ["ca-ES-valencia", expected.roles, expected.rolesHtml],
    ["en-GB", "Your roles: Staff, Bar <&.", "Your roles: Staff, Bar &lt;&amp;."],
    ["es-ES", "Tus roles: Empleado, Bar <&.", "Tus roles: Empleado, Bar &lt;&amp;."],
  ])("lists the roles an invitation gives in %s", (locale, text, html) => {
    const message = composeAccountEmail({ ...invitation, locale, roles }, { timeZone: "UTC" });
    const lines = message.text.split("\n");
    expect(lines[1]).toBe(text);
    expect(message.html).toContain(`>${html}</p>`);
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])("names invitation roles in %s", (locale) => {
    const message = composeAccountEmail({ ...invitation, locale, roles }, { timeZone: "UTC" });
    const name = PERSON_ROLE_NAMES.staff[locale === "gl-ES" ? "gl-ES" : "ca-ES"];
    expect(message.text).toContain(`${name}, Bar <&`);
  });

  it.each([[[]], [undefined]])("has no roles line for a person holding none (%j)", (held) => {
    const message = composeAccountEmail(
      { ...invitation, locale: "en-GB", ...(held === undefined ? {} : { roles: held }) },
      { timeZone: "UTC" },
    );
    expect(message.text).not.toContain("roles");
    expect(message.html).not.toContain("roles");
  });
});
