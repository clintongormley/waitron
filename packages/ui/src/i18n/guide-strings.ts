import { staffCatalogueText } from "@waitron/shared";

export const guideStrings = {
  "en-GB": {
    "help.guide_title": "Guide",
    "help.guide_close": "Close",
  },
  "es-ES": {
    "help.guide_title": "Guía",
    "help.guide_close": "Cerrar",
  },
  "ca-ES": {
    "help.guide_title": "Guia",
    "help.guide_close": "Tanca",
  },
  "eu-ES": {
    "help.guide_title": "Gida",
    "help.guide_close": "Itxi",
  },
  "gl-ES": {
    "help.guide_title": "Guía",
    "help.guide_close": "Pecha",
  },
};

export type GuideKey = keyof (typeof guideStrings)["en-GB"];
const catalogues: Record<string, Record<GuideKey, string>> = {
  ...guideStrings,
  es: guideStrings["es-ES"],
};

export function guideText(key: GuideKey, locale: string) {
  return staffCatalogueText(locale, (tag) => catalogues[tag]?.[key]) ?? guideStrings["en-GB"][key];
}
