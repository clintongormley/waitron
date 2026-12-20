export const seriesPurposes = ["standard", "full", "corrective", "full_corrective"] as const;

export type FiscalSetupLocale = "en" | "es" | "ca-ES" | "ca-ES-valencia" | "gl-ES";

export function fiscalSetupLocale(locale: string): FiscalSetupLocale {
  if (locale === "gl-ES" || locale === "ca-ES" || locale === "ca-ES-valencia") return locale;
  return locale.startsWith("es") ? "es" : "en";
}

export const seriesPurposeCa: Record<(typeof seriesPurposes)[number], string> = {
  standard: "Factures simplificades (tiquets)",
  full: "Factures completes",
  corrective: "Tiquets rectificatius",
  full_corrective: "Factures rectificatives",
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
  if (locale === "gl-ES") return seriesPurposeGl[known];
  return locale === "en" || locale === "es"
    ? fiscalSetupStrings[locale][known]
    : seriesPurposeCa[known];
}

export const fiscalSetupStrings = {
  en: {
    heading: "First fiscal identity",
    assignment: "Imported assignment",
    installation: "Installation",
    series: "Exact series",
    box: "Box",
    event: "Setup event",
    operator: "Administrator",
    custodian: "Custodian",
    generation: "Generation",
    block: "Block",
    software: "Software",
    source: "Setup source",
    standard: "Simplified invoices (tickets)",
    full: "Full invoices",
    corrective: "Corrective receipts",
    full_corrective: "Corrective invoices",
    production: "Live / Production",
    preproduction: "Live / Preproduction",
    question: "Does this scope already have a current master?",
    newKit: "No — create the first kit",
    existing: "Yes — use its custodian",
    outside:
      "Create the kit offline on the custodian’s separate computer. Save and reopen its protected file, then restore from the actual printed secret sheet in a clean session. Keep the same public original.",
    existingHelp:
      "Use the existing custodian and current paper original. Never start another master or reuse an entry.",
    serials: "Proposed serials",
    serialsHint: "1, 2, 3",
    serialsError: "Use distinct whole numbers from 1 to 999999, at most 100.",
    candidates: "Check proposed names",
    validated:
      "Names checked. Reserve these exact entries in the current original before signing outside the box.",
    download: "Save public setup request",
    resume: "Load saved public request",
    allocation: "Public allocation file",
    import: "Import public allocation",
    key: "Custodian public-key file",
    fingerprint: "Full fingerprint from the current original",
    fingerprintError: "Enter the complete 64-character fingerprint from the current original.",
    enrol: "Compare and enrol public key",
    consulted: "I consulted the current paper original for this event.",
    consumed:
      "This entry is marked consumed for this event, node and administrator. Failure never frees it.",
    incident: "Record reference from the original",
    incidentError: "Use the reference in this signed allocation.",
    confirm: "Confirm current original",
    confirmed: "Current original confirmed. Continue to review.",
    refusal: "Request unsuccessful, please try again.",
    keyError: "Check the public key and independent fingerprint.",
    inputError: "The public allocation file is not valid.",
    waiting: "Working…",
    publicOnly:
      "Public files only. Never select a custody key, protected key file or secret recovery sheet.",
  },
  es: {
    heading: "Primera identidad fiscal",
    assignment: "Asignación importada",
    installation: "Instalación",
    series: "Series exactas",
    box: "Servidor",
    event: "Evento de configuración",
    operator: "Administrador",
    custodian: "Custodio",
    generation: "Generación",
    block: "Bloque",
    software: "Software",
    source: "Origen de configuración",
    standard: "Facturas simplificadas (tickets)",
    full: "Facturas completas",
    corrective: "Tickets rectificativos",
    full_corrective: "Facturas rectificativas",
    production: "Real / Producción",
    preproduction: "Real / Preproducción",
    question: "¿Este ámbito ya tiene un registro maestro vigente?",
    newKit: "No — crear el primer kit",
    existing: "Sí — usar su custodio",
    outside:
      "Crea el kit sin conexión en el ordenador separado del custodio. Guarda y vuelve a abrir el archivo protegido; después restaura la clave desde el papel secreto impreso en una sesión limpia. Conserva el mismo original público.",
    existingHelp:
      "Usa el custodio existente y el original vigente en papel. No crees otro registro ni reutilices una entrada.",
    serials: "Números propuestos",
    serialsHint: "1, 2, 3",
    serialsError: "Usa enteros distintos de 1 a 999999, como máximo 100.",
    candidates: "Comprobar nombres",
    validated:
      "Nombres comprobados. Reserva estas entradas exactas en el original vigente antes de firmar fuera del servidor.",
    download: "Guardar solicitud pública",
    resume: "Cargar solicitud pública guardada",
    allocation: "Archivo público de asignación",
    import: "Importar asignación pública",
    key: "Archivo de clave pública del custodio",
    fingerprint: "Huella completa del original vigente",
    fingerprintError: "Introduce la huella completa de 64 caracteres del original vigente.",
    enrol: "Comparar y registrar clave pública",
    consulted: "He consultado el original vigente en papel para este evento.",
    consumed:
      "Esta entrada figura consumida para este evento, nodo y administrador. Un fallo nunca la libera.",
    incident: "Referencia del original",
    incidentError: "Usa la referencia de esta asignación firmada.",
    confirm: "Confirmar original vigente",
    confirmed: "Original vigente confirmado. Continúa para revisar.",
    refusal: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    keyError: "Comprueba la clave pública y la huella independiente.",
    inputError: "El archivo público de asignación no es válido.",
    waiting: "En curso…",
    publicOnly:
      "Solo archivos públicos. No selecciones una clave de custodia, un archivo de clave protegido ni el papel secreto.",
  },
} as const;
