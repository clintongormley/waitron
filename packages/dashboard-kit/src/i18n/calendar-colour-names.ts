import type { CalendarColour } from "@waitron/shared";
import { resolveNameTable, type NameTable } from "../i18n.js";

const COLOUR_NAMES: Record<CalendarColour, NameTable[string]> = {
  red: { en: "Red", es: "Rojo" },
  orange: { en: "Orange", es: "Naranja" },
  amber: { en: "Amber", es: "Ámbar" },
  yellow: { en: "Yellow", es: "Amarillo" },
  lime: { en: "Lime", es: "Lima" },
  green: { en: "Green", es: "Verde" },
  teal: { en: "Teal", es: "Turquesa" },
  cyan: { en: "Cyan", es: "Cian" },
  sky: { en: "Sky", es: "Celeste" },
  blue: { en: "Blue", es: "Azul" },
  indigo: { en: "Indigo", es: "Índigo" },
  purple: { en: "Purple", es: "Morado" },
  magenta: { en: "Magenta", es: "Magenta" },
  pink: { en: "Pink", es: "Rosa" },
  brown: { en: "Brown", es: "Marrón" },
  grey: { en: "Grey", es: "Gris" },
};

export function calendarColourName(colour: CalendarColour, locale?: string): string {
  return resolveNameTable(COLOUR_NAMES, colour, locale);
}
