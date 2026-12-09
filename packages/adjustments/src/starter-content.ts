import type { StarterContentLanguage, StarterTranslations } from "@waitron/country-packs";

/** The starter void and comp reasons' names in each language a new venue can start with, keyed by
 * the English name `provisioning.ts` seeds. */
export const STARTER_REASON_NAMES = {
  "Entry error": {
    es: "Error al marcar",
    ca: "Error en marcar",
    "ca-ES-valencia": "Error en marcar",
    gl: "Erro ao marcar",
    eu: "Markatze-akatsa",
  },
  "Item not available": {
    es: "Producto agotado",
    ca: "Producte no disponible",
    "ca-ES-valencia": "Producte no disponible",
    gl: "Produto non dispoñible",
    eu: "Produktua ez dago eskuragarri",
  },
  "Customer changed mind": {
    es: "Cambio de opinión",
    ca: "Canvi d'opinió",
    "ca-ES-valencia": "Canvi d'opinió",
    gl: "Cambio de opinión",
    eu: "Bezeroak iritziz aldatu du",
  },
  "Not served": {
    es: "No servido",
    ca: "No servit",
    "ca-ES-valencia": "No servit",
    gl: "Non servido",
    eu: "Zerbitzatu gabe",
  },
  Other: {
    es: "Otro motivo",
    ca: "Altre motiu",
    "ca-ES-valencia": "Altre motiu",
    gl: "Outro motivo",
    eu: "Beste arrazoi bat",
  },
  Complaint: { es: "Queja", ca: "Queixa", "ca-ES-valencia": "Queixa", gl: "Queixa", eu: "Kexa" },
  "On the house": {
    es: "Invitación",
    ca: "Invitació",
    "ca-ES-valencia": "Invitació",
    gl: "Invitación",
    eu: "Etxearen kontura",
  },
  "Staff meal": {
    es: "Comida de personal",
    ca: "Àpat del personal",
    "ca-ES-valencia": "Menjar del personal",
    gl: "Comida do persoal",
    eu: "Langileen otordua",
  },
  "General discount": {
    es: "Descuento general",
    ca: "Descompte general",
    "ca-ES-valencia": "Descompte general",
    gl: "Desconto xeral",
    eu: "Deskontu orokorra",
  },
} as const satisfies StarterTranslations<StarterContentLanguage>;

/** The names in other languages of the fixed reason `fixed-reasons.ts` declares. */
export const LEFT_WITHOUT_PAYING_NAMES = {
  es: "Se fueron sin pagar",
  ca: "Han marxat sense pagar",
  "ca-ES-valencia": "Se n’han anat sense pagar",
  gl: "Marcharon sen pagar",
  eu: "Ordaindu gabe joan dira",
} as const satisfies Record<StarterContentLanguage, string>;
