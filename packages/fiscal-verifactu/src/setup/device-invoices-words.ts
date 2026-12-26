import type { FiscalSetupLocale } from "./strings.js";

const deviceInvoicesCa = {
  heading: "Factures vistes en aquest dispositiu",
  hint: "Són les últimes factures que aquest navegador ha guardat per a aquest contribuent i entorn. La llista pot ser incompleta.",
};
export const deviceInvoicesValencia = {
  heading: "Factures vistes en este dispositiu",
  hint: "Són les últimes factures que este navegador ha guardat per a este contribuent i entorn. La llista pot ser incompleta.",
} satisfies Partial<typeof deviceInvoicesCa>;
export const deviceInvoicesWords = {
  en: {
    heading: "Invoices seen on this device",
    hint: "These are the last invoices this browser kept for this taxpayer and environment. The list may be incomplete.",
  },
  es: {
    heading: "Facturas vistas en este dispositivo",
    hint: "Son las últimas facturas que este navegador guardó para este contribuyente y entorno. La lista puede estar incompleta.",
  },
  "eu-ES": {
    heading: "Gailu honetan ikusitako fakturak",
    hint: "Nabigatzaile honek zergadun eta ingurune honetarako gordetako azken fakturak dira. Baliteke zerrenda osorik ez egotea.",
  },
  "gl-ES": {
    heading: "Facturas vistas neste dispositivo",
    hint: "Estas son as últimas facturas que este navegador gardou para este contribuínte e contorno. Pode que a lista estea incompleta.",
  },
  "ca-ES": deviceInvoicesCa,
  "ca-ES-valencia": { ...deviceInvoicesCa, ...deviceInvoicesValencia },
} satisfies Record<FiscalSetupLocale, typeof deviceInvoicesCa>;
