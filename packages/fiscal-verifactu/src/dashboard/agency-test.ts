import { pickStaffText } from "@waitron/shared";

/** Valencian reads the Catalan sentence. */
export const AGENCY_TEST_STRINGS = {
  unknown_id: {
    en: "AEAT does not recognise the tax ID {taxId} with the name {legalName}.",
    es: "La AEAT no reconoce el NIF {taxId} con el nombre {legalName}.",
    "ca-ES": "L’AEAT no reconeix el NIF {taxId} amb el nom {legalName}.",
    "gl-ES": "A AEAT non recoñece o NIF {taxId} co nome {legalName}.",
    "eu-ES": "AEATk ez du {taxId} IFZ ezagutzen {legalName} izenarekin.",
  },
  certificate: {
    en: "This certificate cannot submit records for tax ID {taxId}.",
    es: "Este certificado no permite enviar registros para el NIF {taxId}.",
    "ca-ES": "Aquest certificat no permet enviar registres per al NIF {taxId}.",
    "gl-ES": "Este certificado non permite enviar rexistros para o NIF {taxId}.",
    "eu-ES": "Ziurtagiri honekin ezin dira {taxId} IFZri dagozkion erregistroak aurkeztu.",
  },
  not_accepted: {
    en: "AEAT did not accept this certificate.",
    es: "La AEAT no ha aceptado este certificado.",
    "ca-ES": "L’AEAT no ha acceptat el certificat.",
    "gl-ES": "A AEAT non aceptou este certificado.",
    "eu-ES": "AEATk ez du ziurtagiri hau onartu.",
  },
  refused: {
    en: "AEAT refused the test.",
    es: "La AEAT ha rechazado la prueba.",
    "ca-ES": "L’AEAT ha rebutjat la prova.",
    "gl-ES": "A AEAT rexeitou a proba.",
    "eu-ES": "AEATk proba baztertu du.",
  },
};

const REASONS = new Map<string | null, keyof typeof AGENCY_TEST_STRINGS>([
  ["4104", "unknown_id"],
  ["4107", "unknown_id"],
  ["1109", "unknown_id"],
  ["4112", "certificate"],
]);

/** The sentence for a refused test; without a tax ID, one that names none. */
export function agencyTestRefusal(refusal: {
  locale: string;
  code: string | null;
  taxId: string;
  legalName: string;
}): string {
  const { locale, code, taxId, legalName } = refusal;
  const reason =
    code === "fiscal.certificate_not_accepted"
      ? "not_accepted"
      : (taxId && REASONS.get(code)) || "refused";
  return pickStaffText(AGENCY_TEST_STRINGS[reason], locale).replace(
    /\{(taxId|legalName)\}/g,
    (_, name) => (name === "taxId" ? taxId : legalName),
  );
}
