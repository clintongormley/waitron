import { expected } from "../src/testing/i18n/account-mail-words.js";
import { renderEmail } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "../src/theme-defaults.js";

const name = `Ann O'Brien <&> "Lewis"`;
const dashboard = "https://dashboard.example.test";
const privacy = `https://restaurant.example/privacy?lang='en'&quote="x"`;
const profile = dashboard + "/account?token=fixture&next='profile'";
const link = { label: dashboard, url: dashboard };
const englishEnd =
  " or enter these six digits on your till.\n\nIf you did not expect this email, you can ignore it.";

function passwordMail(language: string, deadline: string, till = ".") {
  const es = language === "es-ES";
  return renderEmail(SERVER_THEME_DEFAULTS, {
    sender: "Waitron",
    language,
    title: es ? `Hola, ${name}` : `Hello ${name}`,
    deadline,
    highlight: { label: es ? "Contraseña temporal" : "Temporary password", value: "123456" },
    notice: [
      es ? expected.passwordEntry : "Enter it in Password at ",
      link,
      till,
      "\n\n",
      { label: es ? "Aviso de privacidad" : "Privacy notice", url: privacy },
    ],
  }).html;
}

export const ACCOUNT_EMAIL_OUTPUTS = [
  {
    purpose: "invitation",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Set up your Waitron account",
      text: 'Hello Ann O\'Brien <&> "Lewis"\nTemporary password: 123456\nExpires: 9 Sep 2026 12:00 UTC\n\nEnter it in Password at https://dashboard.example.test or enter these six digits on your till.\n\nIf you did not expect this email, you can ignore it.\n\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail("en-GB", "Expires: 9 Sep 2026 12:00 UTC", englishEnd),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Reset your Waitron password",
      text: 'Hello Ann O\'Brien <&> "Lewis"\nTemporary password: 123456\nExpires: 8 Sep 2026 12:10 UTC\n\nEnter it in Password at https://dashboard.example.test.\n\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail("en-GB", "Expires: 8 Sep 2026 12:10 UTC"),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "email_change",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Confirm your new Waitron email",
      text: "Hello Ann O'Brien <&> \"Lewis\"\nCode: 123456\nExpires: 8 Sep 2026 12:10 UTC\n\nOpen Account settings:\nhttps://dashboard.example.test/account?token=fixture&next='profile'\n\nEnter this code in Account settings to confirm your new email address.\n\nIf you did not expect this email, you can ignore it.\n\nPrivacy notice\nhttps://restaurant.example/privacy?lang='en'&quote=\"x\"",
      html: renderEmail(SERVER_THEME_DEFAULTS, {
        sender: "Waitron",
        language: "en-GB",
        highlight: { label: "Code", value: "123456" },
        deadline: "Expires: 8 Sep 2026 12:10 UTC",
        action: { label: "Open Account settings", url: profile },
        title: `Hello ${name}`,
        notice: [
          "Enter this code in Account settings to confirm your new email address.\n\nIf you did not expect this email, you can ignore it.",
          "\n\n",
          { label: "Privacy notice", url: privacy },
        ],
      }).html,
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "invitation",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Configura tu cuenta de Waitron",
      text: 'Hola, Ann O\'Brien <&> "Lewis"\nContraseña temporal: 123456\nCaduca: 9 sep 2026 12:00 UTC\n\nIntrodúcela en el campo Contraseña en https://dashboard.example.test o introduce estos seis dígitos en tu caja.\n\nSi no esperabas este correo, puedes ignorarlo.\n\nAviso de privacidad\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail("es-ES", "Caduca: 9 sep 2026 12:00 UTC", expected.invitationEnd),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Restablece tu contraseña de Waitron",
      text: 'Hola, Ann O\'Brien <&> "Lewis"\nContraseña temporal: 123456\nCaduca: 8 sep 2026 12:10 UTC\n\nIntrodúcela en el campo Contraseña en https://dashboard.example.test.\n\nAviso de privacidad\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail("es-ES", "Caduca: 8 sep 2026 12:10 UTC"),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "email_change",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Confirma tu nuevo correo de Waitron",
      text: "Hola, Ann O'Brien <&> \"Lewis\"\nCódigo: 123456\nCaduca: 8 sep 2026 12:10 UTC\n\nAbre Configuración de la cuenta:\nhttps://dashboard.example.test/account?token=fixture&next='profile'\n\nIntroduce este código en Configuración de la cuenta para confirmar tu nueva dirección de correo.\n\nSi no esperabas este correo, puedes ignorarlo.\n\nAviso de privacidad\nhttps://restaurant.example/privacy?lang='en'&quote=\"x\"",
      html: renderEmail(SERVER_THEME_DEFAULTS, {
        sender: "Waitron",
        language: "es-ES",
        highlight: { label: "Código", value: "123456" },
        deadline: "Caduca: 8 sep 2026 12:10 UTC",
        action: { label: "Abre Configuración de la cuenta", url: profile },
        title: `Hola, ${name}`,
        notice: [
          "Introduce este código en Configuración de la cuenta para confirmar tu nueva dirección de correo.\n\nSi no esperabas este correo, puedes ignorarlo.",
          "\n\n",
          { label: "Aviso de privacidad", url: privacy },
        ],
      }).html,
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "ES",
    message: {
      to: "ann@example.test",
      subject: "Reset your Waitron password",
      text: 'Hello Ann O\'Brien <&> "Lewis"\nTemporary password: 123456\nExpires: 8 sep 2026 12:10 UTC\n\nEnter it in Password at https://dashboard.example.test.\n\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail("ES", "Expires: 8 sep 2026 12:10 UTC"),
      from: "Waitron <hello@example.test>",
    },
  },
] as const;
