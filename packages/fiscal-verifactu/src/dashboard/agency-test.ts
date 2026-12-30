import { pickStaffText } from "@waitron/shared";

/** Valencian reads the Catalan sentence. */
export const AGENCY_TEST_STRINGS = {
  unknown_id: {
    en: "AEAT does not recognise the tax ID {taxId}.",
    es: "La AEAT no reconoce el NIF {taxId}.",
    "ca-ES": "L’AEAT no reconeix el NIF {taxId}.",
    "gl-ES": "A AEAT non recoñece o NIF {taxId}.",
    "eu-ES": "AEATk ez du {taxId} IFZ ezagutzen.",
  },
  id_format: {
    en: "The tax ID {taxId} has the wrong format.",
    es: "El formato del NIF {taxId} es incorrecto.",
    "ca-ES": "El format del NIF {taxId} és incorrecte.",
    "gl-ES": "O formato do NIF {taxId} é incorrecto.",
    "eu-ES": "{taxId} IFZren formatua ez da zuzena.",
  },
  incorrect_id: {
    en: "AEAT says the tax ID {taxId} is incorrect.",
    es: "Según la AEAT, el NIF {taxId} es incorrecto.",
    "ca-ES": "Segons l’AEAT, el NIF {taxId} és incorrecte.",
    "gl-ES": "Segundo a AEAT, o NIF {taxId} é incorrecto.",
    "eu-ES": "AEATren arabera, {taxId} IFZ ez da zuzena.",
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

type Reason = { words: keyof typeof AGENCY_TEST_STRINGS; corrects?: "taxId" | "certificate" };

const UNKNOWN_ID: Reason = { words: "unknown_id", corrects: "taxId" };
const REASONS = new Map<string | null, Reason>([
  ["4104", UNKNOWN_ID],
  ["4107", UNKNOWN_ID],
  ["1109", UNKNOWN_ID],
  ["4109", { words: "id_format", corrects: "taxId" }],
  ["4116", { words: "id_format", corrects: "taxId" }],
  ["4115", { words: "incorrect_id", corrects: "taxId" }],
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
}): { text: string; corrects?: "taxId" | "certificate" } {
  const { locale, code, taxId } = refusal;
  const answer = agencyAnswer(code);
  const { words, corrects }: Reason =
    taxId || answer.words === "not_accepted" ? answer : { words: "refused" };
  const text = pickStaffText(AGENCY_TEST_STRINGS[words], locale).replace("{taxId}", () => taxId);
  return { text, ...(corrects && { corrects }) };
}
