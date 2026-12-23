import { mailLanguage, mailWords } from "./mail-words.js";

export const SMTP_TEST = {
  en: {
    subject: "Waitron email test",
    text: "Waitron can send email through this mail server.",
  },
  es: {
    subject: "Prueba de correo de Waitron",
    text: "Waitron puede enviar mensajes desde este servidor de correo.",
  },
  "ca-ES": {
    subject: "Prova de correu de Waitron",
    text: "Waitron pot enviar correus a través d’aquest servidor de correu.",
  },
  "ca-ES-valencia": {
    text: "Waitron pot enviar correus a través d’este servidor de correu.",
  },
  "gl-ES": {
    subject: "Proba de correo de Waitron",
    text: "Waitron pode enviar correos a través deste servidor de correo.",
  },
};

export function smtpTestMessage(locale: string) {
  return mailWords(SMTP_TEST, mailLanguage(locale));
}
