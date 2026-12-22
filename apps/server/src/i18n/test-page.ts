import type { RegionalOutputLanguage, SupportedLocale } from "@waitron/shared";

interface Captions {
  widthQuestion: string;
  qrQuestion: string;
}

const catalanQr =
  "Mesura amb un regle el quadrat negre del codi QR sense la vora blanca. La mida és més a prop de 40 mm o de 45 mm? No cal escanejar el codi.";

export const CALIBRATION_PAGE_WORDS: Readonly<
  Record<SupportedLocale | RegionalOutputLanguage | "gl-ES", Captions>
> = {
  "ca-ES": {
    widthQuestion: "Quin és l’últim número que es veu sencer al regle?",
    qrQuestion: catalanQr,
  },
  "ca-ES-valencia": {
    widthQuestion: "Quin és l’últim número que es veu sencer en el regle?",
    qrQuestion: catalanQr,
  },
  "gl-ES": {
    widthQuestion: "Cal é o último número que se le enteiro na regra?",
    qrQuestion:
      "Mide cunha regra o cadrado negro do código QR sen o bordo branco. Está máis preto de 40 mm ou de 45 mm? Non cómpre escanear o código.",
  },
  "es-ES": {
    widthQuestion: "¿Cuál es el último número de la regla que se ve entero?",
    qrQuestion:
      "Mida con una regla el cuadrado negro del QR. Ignore el borde blanco. ¿Mide más cerca de 40 mm o de 45 mm? No hace falta escanear el código.",
  },
  "en-GB": {
    widthQuestion: "Which is the last number on the ruler that you can see in full?",
    qrQuestion:
      "Measure the black square of the QR with a ruler. Ignore the white border. Is it closer to 40 mm or 45 mm? No need to scan the code.",
  },
};
