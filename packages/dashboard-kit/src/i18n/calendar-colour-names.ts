import type { CalendarColour } from "@waitron/shared";
import { resolveNameTable, type NameTable } from "../i18n.js";

const COLOUR_NAMES: Record<CalendarColour, NameTable[string]> = {
  red: { en: "Red", es: "Rojo", "ca-ES": "Vermell", "ca-ES-valencia": "Roig", "gl-ES": "Vermello" },
  orange: { en: "Orange", es: "Naranja", "ca-ES": "Taronja", "gl-ES": "Laranxa" },
  amber: { en: "Amber", es: "Ámbar", "ca-ES": "Ambre", "gl-ES": "Ámbar" },
  yellow: { en: "Yellow", es: "Amarillo", "ca-ES": "Groc", "gl-ES": "Amarelo" },
  lime: { en: "Lime", es: "Lima", "ca-ES": "Verd llima", "gl-ES": "Lima" },
  green: { en: "Green", es: "Verde", "ca-ES": "Verd", "gl-ES": "Verde" },
  teal: { en: "Teal", es: "Turquesa", "ca-ES": "Turquesa", "gl-ES": "Turquesa" },
  cyan: { en: "Cyan", es: "Cian", "ca-ES": "Cian", "gl-ES": "Cian" },
  sky: { en: "Sky", es: "Celeste", "ca-ES": "Blau cel", "gl-ES": "Celeste" },
  blue: { en: "Blue", es: "Azul", "ca-ES": "Blau", "gl-ES": "Azul" },
  indigo: { en: "Indigo", es: "Índigo", "ca-ES": "Anyil", "gl-ES": "Índigo" },
  purple: { en: "Purple", es: "Morado", "ca-ES": "Morat", "gl-ES": "Morado" },
  magenta: { en: "Magenta", es: "Magenta", "ca-ES": "Magenta", "gl-ES": "Maxenta" },
  pink: { en: "Pink", es: "Rosa", "ca-ES": "Rosa", "gl-ES": "Rosa" },
  brown: { en: "Brown", es: "Marrón", "ca-ES": "Marró", "gl-ES": "Marrón" },
  grey: { en: "Grey", es: "Gris", "ca-ES": "Gris", "gl-ES": "Gris" },
};

export function calendarColourName(colour: CalendarColour, locale?: string): string {
  return resolveNameTable(COLOUR_NAMES, colour, locale);
}
