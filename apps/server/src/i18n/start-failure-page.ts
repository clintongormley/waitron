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
  withoutBookings: "Inicia sense reserves",
  bookingsKept: "Les reserves desades es conserven en aquest servidor.",
  dataLost: "Es perdran totes les dades d’aquest servidor.",
  dataKept: "Aquest servidor conserva les dades que tenia abans de la recuperació.",
};

/** The words around the page `../start-failure-page.ts` draws. */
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
    withoutBookings: "Start without bookings",
    bookingsKept: "Saved bookings stay on this box.",
    dataLost: "All data on this box will be lost.",
    dataKept: "This box keeps the data it had before the recovery.",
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
    withoutBookings: "Arrancar sin reservas",
    bookingsKept: "Las reservas guardadas permanecen en este servidor.",
    dataLost: "Se perderán todos los datos de este servidor.",
    dataKept: "Este servidor conserva los datos que tenía antes de la recuperación.",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    reportSaved:
      "Este informe explica amb detall què ha fallat en este servidor. Es guarda en este dispositiu i no s’envia.",
    download: "Descarrega l’informe",
    back: "Arrere",
    bookingsKept: "Les reserves guardades es conserven en este servidor.",
    dataLost: "Es perdran totes les dades d’este servidor.",
    dataKept: "Este servidor conserva les dades que tenia abans de la recuperació.",
  },
  "gl-ES": {
    report: "Informa dun problema",
    reportSaved:
      "Este informe explica en detalle o que fallou neste servidor. Gárdase neste dispositivo e non se envía.",
    download: "Descarga o informe",
    back: "Volve",
    about: "Sobre Waitron",
    theme: "Tema",
    light: "Claro",
    dark: "Escuro",
    device: "Segundo o dispositivo",
    withoutBookings: "Inicia sen reservas",
    bookingsKept: "As reservas gardadas consérvanse neste servidor.",
    dataLost: "Perderanse todos os datos deste servidor.",
    dataKept: "Este servidor conserva os datos que tiña antes da recuperación.",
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
    withoutBookings: "Abiarazi erreserbarik gabe",
    bookingsKept: "Gordetako erreserbek Waitron zerbitzari honetan jarraituko dute.",
    dataLost: "Waitron zerbitzari honetako datu guztiak galduko dira.",
    dataKept: "Waitron zerbitzari honek berreskuratu aurretik zituen datuak gordetzen ditu.",
  },
};
