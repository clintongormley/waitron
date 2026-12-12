import type { StringKey } from "../strings.js";

export const catalanHandoverIntervals = {
  "handover_intervals.source": "Servidor principal anterior",
  "handover_intervals.zone": "Hores en {zone}",
  "returned_invoices.title": "Factures retornades",
  "returned_invoices.tracking":
    "El seguiment comença amb aquesta funció. Les factures que ja són en una còpia no s’afegeixen a la llista. La llista no identifica duplicats.",
  "returned_invoices.chain": "Instal·lació i cadena d’origen",
  "returned_invoices.position": "Posició a la cadena: {sequence}",
  "returned_invoices.invoice": "Factura, data d’emissió i tipus",
  "returned_invoices.record": "Registre i venda",
  "returned_invoices.sale": "Venda: {id}",
  "returned_invoices.corrects": "Rectifica el registre: {id}",
  "returned_invoices.taxable": "Base imposable",
  "returned_invoices.gross": "Import total",
  "returned_invoices.tax": "Quota",
  "returned_invoices.received": "Primera recepció",
  "returned_invoices.not_recorded": "No consta",
  "returned_invoices.kind_cancellation": "Anul·lació",
  "returned_invoices.kind_invoice": "Factura",
  "returned_invoices.kind_simplified": "Factura simplificada",
  "returned_invoices.kind_replacement": "Factura de substitució",
  "returned_invoices.kind_correction": "Factura rectificativa",
  "returned_invoices.kind_correction_receipt": "Tiquet rectificatiu",
  "returned_invoices.refresh": "Actualitza les factures",
  "returned_invoices.search": "Cerca factures retornades",
  "returned_invoices.empty": "No hi ha factures retornades registrades en aquesta llista.",
  "returned_invoices.loading": "Carregant les factures retornades…",
} satisfies Partial<Record<StringKey, string>>;

export const valencianHandoverIntervals = {
  "returned_invoices.tracking":
    "El seguiment comença amb esta funció. Les factures que ja estan en una còpia no s’afigen a la llista. La llista no identifica duplicats.",
  "returned_invoices.position": "Posició en la cadena: {sequence}",
  "returned_invoices.search": "Busca factures retornades",
  "returned_invoices.empty": "No hi ha factures retornades registrades en esta llista.",
} satisfies Partial<Record<keyof typeof catalanHandoverIntervals, string>>;
