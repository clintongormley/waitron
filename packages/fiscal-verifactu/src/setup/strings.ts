export const seriesPurposes = ["standard", "full", "corrective", "full_corrective"] as const;

export type FiscalSetupLocale = "en" | "es" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES";

export function fiscalSetupLocale(locale: string): FiscalSetupLocale {
  if (locale === "eu-ES" || locale === "gl-ES" || locale === "ca-ES" || locale === "ca-ES-valencia")
    return locale;
  return locale.startsWith("es") ? "es" : "en";
}

export const seriesPurposeCa: Record<(typeof seriesPurposes)[number], string> = {
  standard: "Factures simplificades (tiquets)",
  full: "Factures completes",
  corrective: "Tiquets rectificatius",
  full_corrective: "Factures rectificatives",
};

const seriesPurposeEu: typeof seriesPurposeCa = {
  standard: "Faktura sinplifikatuak (tiketak)",
  full: "Faktura osoak",
  corrective: "Tiket zuzentzaileak",
  full_corrective: "Faktura zuzentzaileak",
};

const seriesPurposeGl: typeof seriesPurposeCa = {
  standard: "Facturas simplificadas (tíckets)",
  full: "Facturas completas",
  corrective: "Tíckets rectificativos",
  full_corrective: "Facturas rectificativas",
};

export function seriesPurposeLabel(purpose: string, locale: FiscalSetupLocale): string {
  const known = seriesPurposes.find((item) => item === purpose);
  if (known === undefined) return purpose;
  if (locale === "eu-ES") return seriesPurposeEu[known];
  if (locale === "gl-ES") return seriesPurposeGl[known];
  return locale === "en" || locale === "es"
    ? fiscalSetupStrings[locale][known]
    : seriesPurposeCa[known];
}

export const fiscalSetupStrings = {
  en: {
    standard: "Simplified invoices (tickets)",
    full: "Full invoices",
    corrective: "Corrective receipts",
    full_corrective: "Corrective invoices",
    refusal: "Request unsuccessful, please try again.",
  },
  es: {
    standard: "Facturas simplificadas (tickets)",
    full: "Facturas completas",
    corrective: "Tickets rectificativos",
    full_corrective: "Facturas rectificativas",
    refusal: "No se pudo completar la solicitud. Inténtalo de nuevo.",
  },
} as const;
