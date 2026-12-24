import type { StringKey } from "../strings.js";

export const catalanTableCodes = {
  "table_codes.title": "Codis QR de les taules",
  "table_codes.guests": "Els clients poden demanar",
  "table_codes.off": "No",
  "table_codes.print": "Imprimeix els codis…",
  "table_codes.no_address": "L’adreça pública encara no està disponible.",
  "table_codes.zone": "Zona",
  "table_codes.from_phones": "Comandes des del mòbil",
  "table_codes.once_seated": "Quan els assegui un cambrer",
  "table_codes.on": "Sí",
  "table_codes.needs_cloud": "Falta Cloud",
  "table_codes.no_tables": "Sense taules",
  "table_codes.paid_first": "Es cobra abans d’enviar",
  "table_codes.to_print": "Per imprimir els codis",
  "table_codes.replace": "Substitueix tots els codis…",
  "table_codes.load_failed": "No s’han pogut carregar els codis QR de les taules.",
  "table_codes.menu_only": "Els codis d’aquestes taules només obren la carta.",
  "table_codes.zone_paid_first": "A {zone} es cobra abans d’enviar la comanda.",
  "table_codes.change_paid": "Canvia com es cobra a {zone}",
} satisfies Partial<Record<StringKey, string>>;

export const valencianTableCodes = {
  "table_codes.print": "Imprimix els codis…",
  "table_codes.once_seated": "Quan els assega un cambrer",
  "table_codes.to_print": "Per a imprimir els codis",
  "table_codes.replace": "Substituïx tots els codis…",
  "table_codes.menu_only": "Els codis d’estes taules només obrin la carta.",
} satisfies Partial<Record<StringKey, string>>;
