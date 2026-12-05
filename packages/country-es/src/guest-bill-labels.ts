import type { GuestBillLabels } from "@waitron/country";

const CATALAN = {
  heading: "Aquí té el seu compte",
  table: "Taula {table}",
  total: "Total",
  handBack: "Tornar-ho al cambrer",
  language: "Idioma",
} as const satisfies GuestBillLabels;

export const SPAIN_GUEST_BILL_LABELS = {
  "en-GB": {
    heading: "Here is your bill",
    table: "Table {table}",
    total: "Total",
    handBack: "Hand back to your waiter",
    language: "Language",
  },
  "es-ES": {
    heading: "Aquí tiene su cuenta",
    table: "Mesa {table}",
    total: "Total",
    handBack: "Devolver a su camarero",
    language: "Idioma",
  },
  "ca-ES": CATALAN,
  "ca-ES-valencia": { ...CATALAN, heading: "Ací té el seu compte" },
  "gl-ES": {
    heading: "Aquí ten a súa conta",
    table: "Mesa {table}",
    total: "Total",
    handBack: "Devolver ao seu camareiro",
    language: "Idioma",
  },
  "eu-ES": {
    heading: "Hona hemen zure kontua",
    table: "{table} mahaia",
    total: "Guztira",
    handBack: "Itzuli zure zerbitzariari",
    language: "Hizkuntza",
  },
} as const satisfies Readonly<Record<string, GuestBillLabels>>;
