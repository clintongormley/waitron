import type { StringKey } from "../strings.js";

export const catalanTableCodes = {
  "table_codes.title": "Codis QR de les taules",
  "table_codes.guests": "Els clients poden demanar",
  "table_codes.off": "No",
  "table_codes.print": "Imprimeix els codis…",
  "table_codes.no_address": "L’adreça pública encara no està disponible.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianTableCodes = {
  "table_codes.print": "Imprimix els codis…",
} satisfies Partial<Record<StringKey, string>>;
