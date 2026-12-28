import type { WaitingUiLocale } from "./waiting-page.js";

const catalan = {
  report: "Informa d’un problema",
  reportSaved:
    "Aquest informe explica amb detall què ha fallat en aquest servidor. Es desa en aquest dispositiu i no s’envia.",
  download: "Baixa l’informe",
  back: "Enrere",
  about: "Quant a Waitron",
  theme: "Tema",
  light: "Clar",
  dark: "Fosc",
  device: "Segons el dispositiu",
};

/** The words around the page `../start-failure-page.ts` draws, the same as setup's pages use. */
export const START_FAILURE_FRAME_WORDS: Record<WaitingUiLocale, typeof catalan> = {
  "en-GB": {
    report: "Report a problem",
    reportSaved:
      "This report says in detail what went wrong on this box. It is saved on this device and is not sent.",
    download: "Download report",
    back: "Back",
    about: "About Waitron",
    theme: "Theme",
    light: "Light",
    dark: "Dark",
    device: "Follow device",
  },
  "es-ES": {
    report: "Informar de un problema",
    reportSaved:
      "Este informe explica en detalle qué ha fallado en este servidor. Se guarda en este dispositivo y no se envía.",
    download: "Descargar informe",
    back: "Volver",
    about: "Acerca de Waitron",
    theme: "Tema",
    light: "Claro",
    dark: "Oscuro",
    device: "Según el dispositivo",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    reportSaved:
      "Este informe explica amb detall què ha fallat en este servidor. Es guarda en este dispositiu i no s’envia.",
    download: "Descarrega l’informe",
    back: "Arrere",
  },
  "gl-ES": {
    report: "Informa dun problema",
    reportSaved:
      "Este informe explica en detalle que fallou neste servidor. Gárdase neste dispositivo e non se envía.",
    download: "Descarga o informe",
    back: "Volve",
    about: "Sobre Waitron",
    theme: "Tema",
    light: "Claro",
    dark: "Escuro",
    device: "Segundo o dispositivo",
  },
  "eu-ES": {
    report: "Jakinarazi arazo bat",
    reportSaved:
      "Txosten honek xehetasunez azaltzen du zerk huts egin duen Waitron zerbitzari honetan. Gailu honetan gordetzen da eta ez da bidaltzen.",
    download: "Deskargatu txostena",
    back: "Atzera",
    about: "Waitroni buruz",
    theme: "Gaia",
    light: "Argia",
    dark: "Iluna",
    device: "Gailuaren arabera",
  },
};
