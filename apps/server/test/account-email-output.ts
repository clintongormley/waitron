import { renderEmail } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "../src/theme-defaults.js";

const name = `Ann O'Brien <&> "Lewis"`;
const dashboard = "https://dashboard.example.test";
const privacy = `https://restaurant.example/privacy?lang='en'&quote="x"`;
const profile = dashboard + "/account?token=fixture&next='profile'";
const link = { label: dashboard, url: dashboard };
const english = {
  sender: "Waitron",
  language: "en-GB",
  highlight: { label: "Temporary password", value: "123456" },
};
const spanish = {
  sender: "Waitron",
  language: "es-ES",
  highlight: { label: "Contraseña temporal", value: "123456" },
};
const notice = { label: "Privacy notice", url: privacy };
const spanishNotice = { label: "Aviso de privacidad", url: privacy };

function passwordMail(
  language: string,
  title: string,
  expiry: string,
  instructions: string,
  till = "",
) {
  const es = language === "es-ES";
  return renderEmail(SERVER_THEME_DEFAULTS, {
    ...(es ? spanish : english),
    language,
    title,
    notice: [expiry + "\n\n", instructions, link, "." + till, "\n\n", es ? spanishNotice : notice],
  }).html;
}

export const ACCOUNT_EMAIL_OUTPUTS = [
  {
    purpose: "invitation",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Set up your Waitron account",
      text: 'Hello Ann O\'Brien <&> "Lewis",\nTemporary password: 123456\nExpires: 9 Sep 2026 12:00 UTC\nEnter it in Password at https://dashboard.example.test.\nEnter these six digits on your till.\nIf you did not expect this email, you can ignore it.\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail(
        "en-GB",
        `Hello ${name},`,
        "Expires: 9 Sep 2026 12:00 UTC",
        `Enter it in Password at `,
        "\n\nEnter these six digits on your till.\n\nIf you did not expect this email, you can ignore it.",
      ),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Reset your Waitron password",
      text: 'Ann O\'Brien <&> "Lewis"\n\nReset your Waitron password\nTemporary password: 123456\nExpires: 8 Sep 2026 12:10 UTC\nEnter it in Password at https://dashboard.example.test.\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail(
        "en-GB",
        "Reset your Waitron password",
        "Expires: 8 Sep 2026 12:10 UTC",
        `Hello ${name},\nEnter it in Password at `,
      ),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "email_change",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Confirm your new Waitron email",
      text: "Hello Ann O'Brien <&> \"Lewis\",\n\nUse this link to confirm your new email address:\nhttps://dashboard.example.test/account?token=fixture&next='profile'\n\nEnter 123456 in your Waitron profile. This code expires at 8 Sep 2026 12:10 UTC.\n\nThis single-use link expires at 8 Sep 2026 12:30 UTC.\nIf you did not expect this email, you can ignore it.\nPrivacy notice\nhttps://restaurant.example/privacy?lang='en'&quote=\"x\"",
      html: renderEmail(SERVER_THEME_DEFAULTS, {
        ...english,
        highlight: { label: "Code", value: "123456" },
        action: { label: "Open your Waitron profile", url: profile },
        title: `Hello ${name},`,
        notice: [
          "Enter this code in your Waitron profile. This code expires at 8 Sep 2026 12:10 UTC.\n\nThis single-use link expires at 8 Sep 2026 12:30 UTC.\nIf you did not expect this email, you can ignore it.",
          "\n\n",
          notice,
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
      text: 'Hola Ann O\'Brien <&> "Lewis",\nContraseña temporal: 123456\nCaduca: 9 sep 2026 12:00 UTC\nIntrodúcela en el campo Contraseña en https://dashboard.example.test.\nIntroduce estos seis dígitos en tu caja.\nSi no esperabas este correo, puedes ignorarlo.\nAviso de privacidad\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail(
        "es-ES",
        `Hola ${name},`,
        "Caduca: 9 sep 2026 12:00 UTC",
        `Introdúcela en el campo Contraseña en `,
        "\n\nIntroduce estos seis dígitos en tu caja.\n\nSi no esperabas este correo, puedes ignorarlo.",
      ),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Restablece tu contraseña de Waitron",
      text: 'Ann O\'Brien <&> "Lewis"\n\nRestablece tu contraseña de Waitron\nContraseña temporal: 123456\nCaduca: 8 sep 2026 12:10 UTC\nIntrodúcela en el campo Contraseña en https://dashboard.example.test.\nAviso de privacidad\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail(
        "es-ES",
        "Restablece tu contraseña de Waitron",
        "Caduca: 8 sep 2026 12:10 UTC",
        `Hola ${name},\nIntrodúcela en el campo Contraseña en `,
      ),
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "email_change",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Confirma tu nuevo correo de Waitron",
      text: "Hola Ann O'Brien <&> \"Lewis\",\n\nUsa este enlace para confirmar tu nueva dirección de correo:\nhttps://dashboard.example.test/account?token=fixture&next='profile'\n\nIntroduce 123456 en tu perfil de Waitron. Este código caduca el 8 sep 2026 12:10 UTC.\n\nEste enlace de un solo uso caduca el 8 sep 2026 12:30 UTC.\nSi no esperabas este correo, puedes ignorarlo.\nAviso de privacidad\nhttps://restaurant.example/privacy?lang='en'&quote=\"x\"",
      html: renderEmail(SERVER_THEME_DEFAULTS, {
        ...spanish,
        highlight: { label: "Código", value: "123456" },
        action: { label: "Abre tu perfil de Waitron", url: profile },
        title: `Hola ${name},`,
        notice: [
          "Introduce este código en tu perfil de Waitron. Este código caduca el 8 sep 2026 12:10 UTC.\n\nEste enlace de un solo uso caduca el 8 sep 2026 12:30 UTC.\nSi no esperabas este correo, puedes ignorarlo.",
          "\n\n",
          spanishNotice,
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
      text: 'Ann O\'Brien <&> "Lewis"\n\nReset your Waitron password\nTemporary password: 123456\nExpires: 8 sep 2026 12:10 UTC\nEnter it in Password at https://dashboard.example.test.\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: passwordMail(
        "ES",
        "Reset your Waitron password",
        "Expires: 8 sep 2026 12:10 UTC",
        `Hello ${name},\nEnter it in Password at `,
      ),
      from: "Waitron <hello@example.test>",
    },
  },
] as const;
