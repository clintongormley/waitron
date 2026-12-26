const declarationCa = {
  noneTitle: "Aquesta compilació no té declaració responsable",
  none: "Només les versions publicades de Waitron en tenen i aquesta no ho és.",
  damagedTitle: "No es pot mostrar la declaració responsable d’aquest servidor",
  damaged: "Falta un dels fitxers o està malmès.",
  notFoundTitle: "No s’ha trobat la pàgina",
};
/** The words of the `/legal/*` pages (`../declaration-pages.ts`). The declaration itself is Spanish only. */
export const DECLARATION_PAGE_WORDS = {
  "eu-ES": {
    noneTitle: "Konpilazio honek ez du erantzukizunpeko adierazpenik",
    none: "Argitaratutako Waitron bertsioek soilik dute halakorik, eta hau ez da argitaratu.",
    damagedTitle: "Ezin da erakutsi Waitron zerbitzari honen erantzukizunpeko adierazpena",
    damaged: "Fitxategietako bat falta da edo hondatuta dago.",
    notFoundTitle: "Ez da orria aurkitu",
  },
  "gl-ES": {
    noneTitle: "Esta compilación non ten declaración responsable",
    none: "Só as versións publicadas de Waitron teñen unha e esta compilación non o é.",
    damagedTitle: "Non se pode mostrar a declaración responsable deste servidor",
    damaged: "Falta un dos ficheiros ou está danado.",
    notFoundTitle: "Non se atopou a páxina",
  },
  "ca-ES": declarationCa,
  "ca-ES-valencia": {
    ...declarationCa,
    noneTitle: "Esta compilació no té declaració responsable",
    none: "Només les versions publicades de Waitron en tenen i esta no ho és.",
    damagedTitle: "No es pot mostrar la declaració responsable d’este servidor",
    damaged: "Falta un dels fitxers o està danyat.",
  },
  en: {
    noneTitle: "This build has no declaración responsable",
    none: "Only a released version of Waitron carries one, and this build is not a release.",
    damagedTitle: "This box's declaración responsable cannot be shown",
    damaged: "One of its files is missing or damaged.",
    notFoundTitle: "Page not found",
  },
  es: {
    noneTitle: "Esta compilación no tiene declaración responsable",
    none: "Solo las versiones publicadas de Waitron llevan una, y esta compilación no lo es.",
    damagedTitle: "La declaración responsable de este servidor no se puede mostrar",
    damaged: "Falta uno de sus archivos o está dañado.",
    notFoundTitle: "Página no encontrada",
  },
} as const;

/** Spanish in every interface language. */
export const DECLARATION_LINK_WORDS = {
  title: "Declaración responsable",
  downloadPdf: "Descargar PDF",
  downloadText: "Descargar texto",
  earlierTitle: "Versiones anteriores",
} as const;
