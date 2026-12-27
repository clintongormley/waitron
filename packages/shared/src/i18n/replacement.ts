const catalanReplaced = {
  title: "Aquest servidor s’ha substituït",
  body: "El servidor de substitució és ara el principal del local. Deixa aquest servidor apagat.",
  recovery:
    "Per tornar a fer servir aquest servidor, apaga el servidor de substitució i restaura’n la còpia de seguretat més recent en aquest servidor.",
};

export const REPLACEMENT_WORDS = {
  "en-GB": {
    title: "This box has been replaced",
    body: "The replacement is now this venue’s main box. Leave this box switched off.",
    recovery:
      "To move service back here, shut down the replacement and restore its latest backup onto this box.",
  },
  "gl-ES": {
    title: "Este servidor foi substituído",
    body: "O novo servidor é agora o servidor principal do local. Deixa este servidor apagado.",
    recovery:
      "Para volver prestar o servizo aquí, apaga o novo servidor e restaura neste a última copia de seguridade do novo.",
  },
  "es-ES": {
    title: "Este servidor se ha sustituido",
    body: "El servidor de sustitución es ahora el principal del local. Deja este servidor apagado.",
    recovery:
      "Para volver a usar este servidor, apaga el servidor de sustitución y restaura aquí su copia de seguridad más reciente.",
  },
  "ca-ES": catalanReplaced,
  "ca-ES-valencia": {
    ...catalanReplaced,
    title: "Este servidor s’ha substituït",
    body: "El servidor de substitució és ara el principal del local. Deixa este servidor apagat.",
    recovery:
      "Per a tornar a fer servir este servidor, apaga el servidor de substitució i restaura’n la còpia de seguretat més recent en este servidor.",
  },
} as const;

const catalanGuide = "Com restaurar la còpia del servidor de substitució";
export const REPLACED_PAGE_WORDS = {
  "eu-ES": {
    title: "Beste Waitron zerbitzari batek ordeztu du hau",
    body: "Waitron zerbitzari berria da orain lokal honetako zerbitzari nagusia. Utzi zerbitzari hau itzalita.",
    recovery:
      "Zerbitzua hona itzultzeko, itzali Waitron zerbitzari berria eta leheneratu haren azken segurtasun-kopia zerbitzari honetan.",
    guide: "Irakurri nola leheneratu Waitron zerbitzari berriaren segurtasun-kopia",
  },
  "en-GB": { ...REPLACEMENT_WORDS["en-GB"], guide: "Read how to restore the replacement’s backup" },
  "es-ES": {
    ...REPLACEMENT_WORDS["es-ES"],
    guide: "Consulta cómo restaurar la copia del servidor de sustitución",
  },
  "gl-ES": {
    ...REPLACEMENT_WORDS["gl-ES"],
    guide: "Como restaurar a copia de seguridade do novo servidor",
  },
  "ca-ES": { ...REPLACEMENT_WORDS["ca-ES"], guide: catalanGuide },
  "ca-ES-valencia": { ...REPLACEMENT_WORDS["ca-ES-valencia"], guide: catalanGuide },
} as const;
