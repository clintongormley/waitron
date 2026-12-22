const catalan = {
  title: "Registre de jornada",
  period: (start: string, end: string) => `Des de ${start}  /  Abans de (exclòs) ${end}`,
  continued: (heading: string) => `${heading} (continuació)`,
  unavailableCharacters: "Caràcters no disponibles a la font: es mostren com a [U+XXXX].",
  page: (page: number, total: number) => `Pàgina ${page} / ${total}`,
} as const;

export const ATTENDANCE_PDF_WORDS = {
  en: {
    title: "Working-time record",
    period: (start: string, end: string) => `From ${start}  /  Before (excluded) ${end}`,
    continued: (heading: string) => `${heading} (continued)`,
    unavailableCharacters: "Characters unavailable in the font are shown as [U+XXXX].",
    page: (page: number, total: number) => `Page ${page} / ${total}`,
  },
  es: {
    title: "Registro de jornada",
    period: (start: string, end: string) => `Desde ${start}  /  Antes de (excluido) ${end}`,
    continued: (heading: string) => `${heading} (continuación)`,
    unavailableCharacters: "Caracteres no disponibles en la fuente: se muestran como [U+XXXX].",
    page: (page: number, total: number) => `Página ${page} / ${total}`,
  },
  "gl-ES": {
    title: "Rexistro da xornada",
    period: (start: string, end: string) => `Desde ${start}  /  Antes de (excluído) ${end}`,
    continued: (heading: string) => `${heading} (continuación)`,
    unavailableCharacters: "Os caracteres que faltan na fonte amósanse como [U+XXXX].",
    page: (page: number, total: number) => `Páxina ${page} / ${total}`,
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    unavailableCharacters: "Caràcters no disponibles en la font: es mostren com a [U+XXXX].",
  },
} as const;
