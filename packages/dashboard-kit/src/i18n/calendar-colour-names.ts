import type { CalendarColour } from "@waitron/shared";
import { resolveNameTable, type NameTable } from "../i18n.js";

const COLOUR_NAMES: Record<CalendarColour, NameTable[string]> = {
  red: {
    en: "Red",
    es: "Rojo",
    "ca-ES": "Vermell",
    "ca-ES-valencia": "Roig",
    "gl-ES": "Vermello",
    "eu-ES": "Gorria",
  },
  orange: {
    en: "Orange",
    es: "Naranja",
    "ca-ES": "Taronja",
    "gl-ES": "Laranxa",
    "eu-ES": "Laranja",
  },
  amber: { en: "Amber", es: "Ámbar", "ca-ES": "Ambre", "gl-ES": "Ámbar", "eu-ES": "Anbarra" },
  yellow: { en: "Yellow", es: "Amarillo", "ca-ES": "Groc", "gl-ES": "Amarelo", "eu-ES": "Horia" },
  lime: { en: "Lime", es: "Lima", "ca-ES": "Verd llima", "gl-ES": "Lima", "eu-ES": "Lima berdea" },
  green: { en: "Green", es: "Verde", "ca-ES": "Verd", "gl-ES": "Verde", "eu-ES": "Berdea" },
  teal: {
    en: "Teal",
    es: "Turquesa",
    "ca-ES": "Turquesa",
    "gl-ES": "Turquesa",
    "eu-ES": "Turkesa",
  },
  cyan: { en: "Cyan", es: "Cian", "ca-ES": "Cian", "gl-ES": "Cian", "eu-ES": "Ziana" },
  sky: {
    en: "Sky",
    es: "Celeste",
    "ca-ES": "Blau cel",
    "gl-ES": "Celeste",
    "eu-ES": "Zeru-urdina",
  },
  blue: { en: "Blue", es: "Azul", "ca-ES": "Blau", "gl-ES": "Azul", "eu-ES": "Urdina" },
  indigo: { en: "Indigo", es: "Índigo", "ca-ES": "Anyil", "gl-ES": "Índigo", "eu-ES": "Indigoa" },
  purple: { en: "Purple", es: "Morado", "ca-ES": "Morat", "gl-ES": "Morado", "eu-ES": "Morea" },
  magenta: {
    en: "Magenta",
    es: "Magenta",
    "ca-ES": "Magenta",
    "gl-ES": "Maxenta",
    "eu-ES": "Magenta",
  },
  pink: { en: "Pink", es: "Rosa", "ca-ES": "Rosa", "gl-ES": "Rosa", "eu-ES": "Arrosa" },
  brown: { en: "Brown", es: "Marrón", "ca-ES": "Marró", "gl-ES": "Marrón", "eu-ES": "Marroia" },
  grey: { en: "Grey", es: "Gris", "ca-ES": "Gris", "gl-ES": "Gris", "eu-ES": "Grisa" },
};

export function calendarColourName(colour: CalendarColour, locale?: string): string {
  return resolveNameTable(COLOUR_NAMES, colour, locale);
}
