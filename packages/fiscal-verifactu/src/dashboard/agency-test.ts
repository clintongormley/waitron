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

type Reason = { words: keyof typeof AGENCY_TEST_STRINGS; corrects?: "name" | "certificate" };

const UNKNOWN_ID: Reason = { words: "unknown_id", corrects: "name" };
const REASONS = new Map<string | null, Reason>([
  ["4104", UNKNOWN_ID],
  ["4107", UNKNOWN_ID],
  ["1109", UNKNOWN_ID],
  ["4112", { words: "certificate", corrects: "certificate" }],
  ["fiscal.certificate_not_accepted", { words: "not_accepted" }],
]);

/** What the agency's code for a refused test means. */
export const agencyAnswer = (code: string | null): Reason =>
  REASONS.get(code) ?? { words: "refused" };

/** The sentence for a refused test, and what corrects it. Without a tax ID the sentence names
 * none, and nothing is said to correct it. */
export function agencyTestRefusal(refusal: {
  locale: string;
  code: string | null;
  taxId: string;
  legalName: string;
}): { text: string; corrects?: "name" | "certificate" } {
  const { locale, code, taxId, legalName } = refusal;
  const answer = agencyAnswer(code);
  const { words, corrects }: Reason =
    taxId || answer.words === "not_accepted" ? answer : { words: "refused" };
  const text = pickStaffText(AGENCY_TEST_STRINGS[words], locale).replace(
    /\{(taxId|legalName)\}/g,
    (_, name) => (name === "taxId" ? taxId : legalName),
  );
  return { text, ...(corrects && { corrects }) };
}
