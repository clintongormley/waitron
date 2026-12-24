import type { StringKey } from "../strings.js";

export const galicianTableCodes = {
  "table_codes.title": "Códigos QR das mesas",
  "table_codes.guests": "Os clientes poden pedir",
  "table_codes.off": "Non",
  "table_codes.print": "Imprime os códigos…",
  "table_codes.no_address": "O enderezo público aínda non está dispoñible.",
  "table_codes.zone": "Zona",
  "table_codes.from_phones": "Pedidos desde o móbil",
  "table_codes.once_seated": "Cando os sente un camareiro",
  "table_codes.on": "Si",
  "table_codes.needs_cloud": "Falta Cloud",
  "table_codes.no_tables": "Sen mesas",
  "table_codes.paid_first": "Cóbrase antes de enviar",
  "table_codes.to_print": "Para imprimir os códigos",
  "table_codes.replace": "Substitúe todos os códigos…",
  "table_codes.load_failed": "Non se puideron cargar os códigos QR das mesas.",
  "table_codes.menu_only": "Os códigos destas mesas só abren a carta.",
  "table_codes.zone_paid_first": "En {zone} cóbrase antes de enviar o pedido.",
  "table_codes.change_paid": "Cambia como se cobra en {zone}",
} satisfies Partial<Record<StringKey, string>>;
