import type { WaitingUiLocale } from "./waiting-page.js";

const catalan = {
  about: "Quant a Waitron",
  theme: "Tema",
  light: "Clar",
  dark: "Fosc",
  device: "Segons el dispositiu",
};

/** The words around the page `../start-failure-page.ts` draws, the same as setup's pages use. */
export const START_FAILURE_FRAME_WORDS: Record<WaitingUiLocale, typeof catalan> = {
  "en-GB": {
    about: "About Waitron",
    theme: "Theme",
    light: "Light",
    dark: "Dark",
    device: "Follow device",
  },
  "es-ES": {
    about: "Acerca de Waitron",
    theme: "Tema",
    light: "Claro",
    dark: "Oscuro",
    device: "Según el dispositivo",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": catalan,
  "gl-ES": {
    about: "Sobre Waitron",
    theme: "Tema",
    light: "Claro",
    dark: "Escuro",
    device: "Segundo o dispositivo",
  },
  "eu-ES": {
    about: "Waitroni buruz",
    theme: "Gaia",
    light: "Argia",
    dark: "Iluna",
    device: "Gailuaren arabera",
  },
};
