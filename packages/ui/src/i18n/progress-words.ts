import { pickStaffText } from "@waitron/shared";

const WORDS = {
  done: { en: "Done:", es: "Hecho:", "ca-ES": "Fet:", "gl-ES": "Feito:", "eu-ES": "Eginda:" },
  working: {
    en: "In progress:",
    es: "En curso:",
    "ca-ES": "En curs:",
    "gl-ES": "En curso:",
    "eu-ES": "Abian:",
  },
  waiting: {
    en: "Not started:",
    es: "Pendiente:",
    "ca-ES": "Pendent:",
    "gl-ES": "Pendente:",
    "eu-ES": "Hasi gabe:",
  },
};

export type ProgressState = keyof typeof WORDS;

/** What a screen reader says before a step's label. */
export const progressWord = (locale: string, state: ProgressState): string =>
  pickStaffText(WORDS[state], locale);
