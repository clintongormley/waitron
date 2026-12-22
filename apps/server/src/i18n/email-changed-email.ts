import { catalanPrefix } from "./catalan-mail.js";
export const EMAIL_CHANGED_WORDS = {
  en: {
    subject: "Your sign-in email was changed",
    text: (actor: string, venue: string, when: string) =>
      `${actor} changed the email address you sign in with at ${venue} on ${when}. Messages for your account now go to the new address.`,
  },
  "gl-ES": {
    subject: "Cambiouse o teu correo de acceso",
    text: (actor: string, venue: string, when: string) =>
      `${actor} cambiou o correo co que accedes a ${venue} o ${when}. Agora as mensaxes da túa conta envíanse ao novo enderezo.`,
  },
  es: {
    subject: "Se cambió tu correo de acceso",
    text: (actor: string, venue: string, when: string) =>
      `${actor} cambió el correo con el que entras en ${venue} el ${when}. Los mensajes de tu cuenta ahora van a la nueva dirección.`,
  },
  "ca-ES": {
    subject: "Ha canviat el teu correu d’accés",
    text: (actor: string, venue: string, when: string) =>
      `${actor} ha canviat el correu amb què accedeixes a ${venue} ${catalanPrefix("el", when)}${when}. Ara els missatges del teu compte s’envien a la nova adreça.`,
  },
  "ca-ES-valencia": {
    text: (actor: string, venue: string, when: string) =>
      `${actor} ha canviat el correu amb què accedixes a ${venue} ${catalanPrefix("el", when)}${when}. Ara els missatges del teu compte s’envien a la nova adreça.`,
  },
} as const;
