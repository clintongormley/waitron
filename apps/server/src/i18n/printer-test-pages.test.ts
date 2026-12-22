import { describe, expect, it } from "vitest";

describe("calibration ruler wording", () => {
  it.each([
    [
      "en-GB",
      "Which is the last number on the ruler that you can see in full?",
      "Measure the black square of the QR with a ruler. Ignore the white border. Is it closer to 40 mm or 45 mm? No need to scan the code.",
    ],
    [
      "es-ES",
      "¿Cuál es el último número de la regla que se ve entero?",
      "Mida con una regla el cuadrado negro del QR. Ignore el borde blanco. ¿Mide más cerca de 40 mm o de 45 mm? No hace falta escanear el código.",
    ],
    [
      "ca-ES",
      "Quin és l’últim número que es veu sencer al regle?",
      "Mesura amb un regle el quadrat negre del codi QR sense la vora blanca. La mida és més a prop de 40 mm o de 45 mm? No cal escanejar el codi.",
    ],
    [
      "ca-ES-valencia",
      "Quin és l’últim número que es veu sencer en el regle?",
      "Mesura amb un regle el quadrat negre del codi QR sense la vora blanca. La mida és més a prop de 40 mm o de 45 mm? No cal escanejar el codi.",
    ],
    [
      "gl-ES",
      "Cal é o último número que se le enteiro na regra?",
      "Mide cunha regra o cadrado negro do código QR sen o bordo branco. Está máis preto de 40 mm ou de 45 mm? Non cómpre escanear o código.",
    ],
  ] as const)(
    "provides both %s measurement questions",
    async (locale, widthQuestion, qrQuestion) => {
      const { CALIBRATION_PAGE_WORDS } = await import("./test-page.js");
      expect(CALIBRATION_PAGE_WORDS[locale]).toEqual({ widthQuestion, qrQuestion });
    },
  );
});
