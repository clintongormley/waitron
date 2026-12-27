import { describe, expect, it } from "vitest";
import { ACCOUNT_EMAIL_OUTPUTS } from "../../test/account-email-output.js";

import { composeAccountEmail } from "../account-email.js";

import { messageSender } from "../testing/account-mail.js";

it.each([
  ["ca-ES", "o introdueix aquests sis dígits a la caixa."],
  ["ca-ES-valencia", "o introduïx estos sis dígits a la caixa."],
])("includes the temporary password and expiry in both %s invitation formats", (locale, entry) => {
  const expiry = "2026-09-09T12:00:00.000Z";
  const mail = composeAccountEmail(
    {
      locale,
      purpose: "invitation",
      email: "ann@example.test",
      displayName: "Ann",
      actionUrl: "https://dashboard.example.test",
      code: "012345",
      codeExpiresAt: expiry,
      expiresAt: expiry,
    },
    { timeZone: "Europe/Madrid" },
  );
  expect(mail.text).toContain("Contrasenya temporal: 012345");
  expect(mail.html).toMatch(/Contrasenya temporal<br><strong[^>]*>012345<\/strong>/);
  expect(mail.subject).toBe("Configura el teu compte de Waitron");
  for (const body of [mail.html, mail.text]) {
    expect(body).toContain(entry);

    expect(body).toContain("Caduca: 9 de set. 2026 14:00 CEST");
  }
});

describe("account email output", () => {
  it.each(ACCOUNT_EMAIL_OUTPUTS)(
    "keeps the complete $locale $purpose message",
    async ({ purpose, locale, message }) => {
      const sent: unknown[] = [];
      const sender = messageSender(
        {
          url: "smtp://mail.example.test:587",
          from: "Waitron <hello@example.test>",
          timeZone: "UTC",
          privacyNoticeUrl: "https://restaurant.example/privacy?lang='en'&quote=\"x\"",
        },
        {
          sendMail(actual) {
            sent.push(actual);
            return Promise.resolve({ messageId: "fixture" });
          },
          close() {},
        },
      );

      await sender({
        purpose,
        locale,
        email: "ann@example.test",
        displayName: `Ann O'Brien <&> "Lewis"`,
        code: "123456",
        ...(purpose === "invitation"
          ? {
              actionUrl: "https://dashboard.example.test",
              codeExpiresAt: "2026-09-09T12:00:00.000Z",
              expiresAt: "2026-09-09T12:00:00.000Z",
            }
          : {
              actionUrl:
                purpose === "email_change"
                  ? "https://dashboard.example.test/profile"
                  : "https://dashboard.example.test",
              codeExpiresAt: "2026-09-08T12:10:00.000Z",
              expiresAt: "2026-09-08T12:30:00.000Z",
            }),
      });

      expect(sent).toStrictEqual([message]);
    },
  );

  it("uses Valencian for the profile link and plain text address confirmation", () => {
    const expiry = "2026-09-09T12:00:00.000Z";
    const mail = composeAccountEmail(
      {
        locale: "ca-ES-valencia",
        purpose: "email_change",
        email: "ann@example.test",
        displayName: "Ann",
        actionUrl: "https://dashboard.example.test/account",
        code: "012345",
        codeExpiresAt: expiry,
        expiresAt: expiry,
      },
      { timeZone: "Europe/Madrid" },
    );
    expect.soft(mail.html).toContain(">Obri Configuració del compte</a>");
    expect(mail.text).toContain(
      "Introduïx este codi a Configuració del compte per a confirmar la teua nova adreça de correu.",
    );
  });
});
