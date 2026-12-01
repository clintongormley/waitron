import type { KitchenLanguage } from "./kitchen-ticket.js";

const CATALAN_LATE_SEND_WORDS = {
  mark: "Després de {period} — acceptat",
  unaskedMark: "Després de {period}",
};

export const KITCHEN_LATE_SEND_WORDS = {
  en: { mark: "After {period} — agreed", unaskedMark: "After {period}" },
  es: { mark: "Tras {period} — aceptado", unaskedMark: "Tras {period}" },
  ca: CATALAN_LATE_SEND_WORDS,
  "ca-ES-valencia": CATALAN_LATE_SEND_WORDS,
  gl: { mark: "Despois de {period} — aceptado", unaskedMark: "Despois de {period}" },
  eu: { mark: "{period} ondoren — onartuta", unaskedMark: "{period} ondoren" },
} as const satisfies Record<KitchenLanguage, { mark: string; unaskedMark: string }>;
