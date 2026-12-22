import { catalanPrefix } from "./catalan-mail.js";
import { PERSON_ROLE_NAMES, pickStaffText } from "@waitron/shared";

export function emailRoleName(key: keyof typeof PERSON_ROLE_NAMES, locale: string): string {
  return pickStaffText(PERSON_ROLE_NAMES[key], locale);
}

export const ROLE_MEMBERSHIP_EMAIL_WORDS = {
  en: {
    added: {
      subject: (role: string) => `Role added: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} added you to ${role} on ${when}.`,
    },
    removed: {
      subject: (role: string) => `Role removed: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} removed you from ${role} on ${when}.`,
    },
  },
  "gl-ES": {
    added: {
      subject: (role: string) => `Rol engadido: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} engadiute ao rol ${role} o ${when}.`,
    },
    removed: {
      subject: (role: string) => `Rol retirado: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} retirouche o rol ${role} o ${when}.`,
    },
  },
  es: {
    added: {
      subject: (role: string) => `Rol añadido: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} te añadió al rol ${role} el ${when}.`,
    },
    removed: {
      subject: (role: string) => `Rol quitado: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} te quitó del rol ${role} el ${when}.`,
    },
  },
  "ca-ES": {
    added: {
      subject: (role: string) => `Rol afegit: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} t’ha afegit al rol ${role} ${catalanPrefix("el", when)}${when}.`,
    },
    removed: {
      subject: (role: string) => `Rol retirat: ${role}`,
      text: (actor: string, role: string, when: string) =>
        `${actor} t’ha retirat el rol ${role} ${catalanPrefix("el", when)}${when}.`,
    },
  },
} as const;
