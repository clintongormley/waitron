import type { CalendarColour } from "@waitron/shared";
import { resolveNameTable, type NameTable } from "../i18n.js";

const COLOUR_NAMES: Record<CalendarColour, NameTable[string]> = {
  red: { en: "Red", es: "Rojo", "ca-ES": "Vermell", "ca-ES-valencia": "Roig" },
  orange: { en: "Orange", es: "Naranja", "ca-ES": "Taronja" },
  amber: { en: "Amber", es: "Ámbar", "ca-ES": "Ambre" },
  yellow: { en: "Yellow", es: "Amarillo", "ca-ES": "Groc" },
  lime: { en: "Lime", es: "Lima", "ca-ES": "Verd llima" },
  green: { en: "Green", es: "Verde", "ca-ES": "Verd" },
  teal: { en: "Teal", es: "Turquesa", "ca-ES": "Turquesa" },
  cyan: { en: "Cyan", es: "Cian", "ca-ES": "Cian" },
  sky: { en: "Sky", es: "Celeste", "ca-ES": "Blau cel" },
  blue: { en: "Blue", es: "Azul", "ca-ES": "Blau" },
  indigo: { en: "Indigo", es: "Índigo", "ca-ES": "Anyil" },
  purple: { en: "Purple", es: "Morado", "ca-ES": "Morat" },
  magenta: { en: "Magenta", es: "Magenta", "ca-ES": "Magenta" },
  pink: { en: "Pink", es: "Rosa", "ca-ES": "Rosa" },
  brown: { en: "Brown", es: "Marrón", "ca-ES": "Marró" },
  grey: { en: "Grey", es: "Gris", "ca-ES": "Gris" },
};

export function calendarColourName(colour: CalendarColour, locale?: string): string {
  return resolveNameTable(COLOUR_NAMES, colour, locale);
}
