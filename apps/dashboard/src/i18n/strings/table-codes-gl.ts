import type { StringKey } from "../strings.js";

export const galicianTableCodes = {
  "table_codes.title": "Códigos QR das mesas",
  "table_codes.guests": "Os clientes poden pedir",
  "table_codes.off": "Non",
  "table_codes.print": "Imprime os códigos…",
  "table_codes.no_address": "O enderezo público aínda non está dispoñible.",
} satisfies Partial<Record<StringKey, string>>;
