import type { KitchenLanguage } from "./kitchen-ticket.js";

const CATALAN_LATE_SEND_WORDS = {
  mark: "Després de les últimes comandes — acceptat",
  unaskedMark: "Després de les últimes comandes",
};

export const KITCHEN_LATE_SEND_WORDS = {
  en: { mark: "After last orders — agreed", unaskedMark: "After last orders" },
  es: { mark: "Tras los últimos pedidos — aceptado", unaskedMark: "Tras los últimos pedidos" },
  ca: CATALAN_LATE_SEND_WORDS,
  "ca-ES-valencia": CATALAN_LATE_SEND_WORDS,
  gl: {
    mark: "Despois dos últimos pedidos — aceptado",
    unaskedMark: "Despois dos últimos pedidos",
  },
  eu: { mark: "Azken eskaeren ondoren — onartuta", unaskedMark: "Azken eskaeren ondoren" },
} as const satisfies Record<KitchenLanguage, { mark: string; unaskedMark: string }>;
