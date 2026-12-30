import { currentLocale, type DashboardContribution } from "@waitron/dashboard-kit";
import { pickStaffText } from "@waitron/shared";
import { agencyAnswer } from "./agency-test.js";

/** Clauses, as `DashboardContribution.goLiveCause` reads them. */
export const GO_LIVE_CAUSE_STRINGS = {
  not_accepted: {
    en: "the tax agency did not accept the certificate, and gave no reason.",
    es: "Hacienda no ha aceptado el certificado y no ha dado el motivo.",
    "ca-ES": "l’Agència Tributària no ha acceptat el certificat i no n’ha dit el motiu.",
    "gl-ES": "a Axencia Tributaria non aceptou o certificado e non deu o motivo.",
    "eu-ES": "Zerga Agentziak ez [du|duelako] ziurtagiria onartu, arrazoirik eman gabe.",
  },
  certificate: {
    en: "this certificate cannot be used for tax ID {taxId}.",
    es: "este certificado no sirve para el NIF {taxId}.",
    "ca-ES": "aquest certificat no serveix per al NIF {taxId}.",
    "ca-ES-valencia": "este certificat no servix per al NIF {taxId}.",
    "gl-ES": "este certificado non serve para o NIF {taxId}.",
    "eu-ES": "ziurtagiri honek ez [du|duelako] balio {taxId} IFZrako.",
  },
  unknown_id: {
    en: "the tax agency does not know the tax ID {taxId} with the name {legalName}.",
    es: "Hacienda no reconoce el NIF {taxId} con el nombre {legalName}.",
    "ca-ES": "l’Agència Tributària no reconeix el NIF {taxId} amb el nom {legalName}.",
    "gl-ES": "a Axencia Tributaria non recoñece o NIF {taxId} co nome {legalName}.",
    "eu-ES": "Zerga Agentziak ez [du|duelako] {taxId} IFZ ezagutzen {legalName} izenarekin.",
  },
  incorrect_id: {
    en: "the tax agency says the tax ID {taxId} is incorrect.",
    es: "según Hacienda, el NIF {taxId} es incorrecto.",
    "ca-ES": "segons l’Agència Tributària, el NIF {taxId} és incorrecte.",
    "gl-ES": "segundo a Axencia Tributaria, o NIF {taxId} é incorrecto.",
    "eu-ES": "Zerga Agentziaren arabera, {taxId} IFZ ez [da|delako] zuzena.",
  },
  uncertain: {
    en: "the tax agency did not answer the test.",
    es: "Hacienda no ha respondido a la prueba.",
    "ca-ES": "l’Agència Tributària no ha respost a la prova.",
    "gl-ES": "a Axencia Tributaria non respondeu á proba.",
    "eu-ES": "Zerga Agentziak ez [dio|diolako] probari erantzun.",
  },
  refused: {
    en: "the tax agency refused the test.",
    es: "Hacienda ha rechazado la prueba.",
    "ca-ES": "l’Agència Tributària ha rebutjat la prova.",
    "gl-ES": "a Axencia Tributaria rexeitou a proba.",
    "eu-ES": "Zerga Agentziak proba baztertu [du|duelako].",
  },
  expired: {
    en: "the certificate has expired.",
    es: "el certificado ha caducado.",
    "ca-ES": "el certificat ha caducat.",
    "gl-ES": "o certificado caducou.",
    "eu-ES": "ziurtagiria iraungi [da|delako].",
  },
  other_taxpayer: {
    en: "the certificate is for tax ID {nif}, not {taxId}.",
    es: "el certificado es del NIF {nif}, no del {taxId}.",
    "ca-ES": "el certificat correspon al NIF {nif}, no al {taxId}.",
    "gl-ES": "o certificado corresponde ao NIF {nif} e non ao {taxId}.",
    "eu-ES": "ziurtagiriaren IFZa {nif} [da|delako], eta ez {taxId}.",
  },
  unusable: {
    en: "the box cannot use this certificate.",
    es: "el servidor no puede usar este certificado.",
    "ca-ES": "el servidor no pot fer servir aquest certificat.",
    "ca-ES-valencia": "el servidor no pot usar este certificat.",
    "gl-ES": "o servidor non pode usar este certificado.",
    "eu-ES": "Waitron zerbitzariak ezin [du|duelako] ziurtagiri hau erabili.",
  },
  removed: {
    en: "the certificate was removed.",
    es: "se ha quitado el certificado.",
    "ca-ES": "s’ha tret el certificat.",
    "ca-ES-valencia": "s’ha llevat el certificat.",
    "gl-ES": "se quitou o certificado.",
    "eu-ES": "ziurtagiria kendu [da|delako].",
  },
  replaced: {
    en: "somebody replaced the certificate.",
    es: "alguien ha sustituido el certificado.",
    "ca-ES": "algú ha substituït el certificat.",
    "gl-ES": "alguén substituíu o certificado.",
    "eu-ES": "norbaitek ziurtagiria ordeztu [du|duelako].",
  },
};

type Words = keyof typeof GO_LIVE_CAUSE_STRINGS;
const NOT_ACCEPTED = "fiscal.certificate_not_accepted";
const IN_DETAILS = new Set<Words>(["unknown_id", "incorrect_id"]);

interface Params {
  reason?: string;
  status?: string;
  rejectionCodes?: readonly (string | null)[];
  certificateTaxId?: string;
}

function wordsFor(code: string, params: Params, when: "before" | "failed"): Words | undefined {
  const { reason, status, rejectionCodes: codes = [] } = params;
  if (code === "go_live.refused" && reason === "fiscal_test") {
    if (status === "uncertain") return "uncertain";
    const answer = codes.includes(NOT_ACCEPTED) ? NOT_ACCEPTED : (codes[0] ?? null);
    const { words } = agencyAnswer(answer);
    return words === "id_format" ? "incorrect_id" : words;
  }
  if (code === "setup.certificate_refused")
    return reason === "expired" || reason === "other_taxpayer" ? reason : "unusable";
  // Before the start there is no telling a certificate removed from one never given.
  if (code === "setup.provisioning_secret_required" && when === "failed") return "removed";
  // The run tested the certificate it began with, and practice holds another by the end.
  if (code === "setup.fiscal_test_required" && when === "failed") return "replaced";
  return undefined;
}

/** The certificate itself is what failed, where the box's own reading of it finds no fault. */
export function certificateFault({ code, params }: Parameters<typeof goLiveCause>[0]) {
  const words = wordsFor(code, params, "failed");
  if (words === "certificate") return "not_for_tax_id";
  return words === "unusable" ? "unusable" : undefined;
}

export const goLiveCause: NonNullable<DashboardContribution["goLiveCause"]> = (error, when) => {
  const params: Params = error.params;
  const words = wordsFor(error.code, params, when);
  if (words === undefined) return undefined;
  const nif = params.certificateTaxId;
  const again = when === "failed" ? "start_again" : undefined;
  return {
    clause: pickStaffText(GO_LIVE_CAUSE_STRINGS[words], currentLocale()),
    ...(nif !== undefined && { values: { nif } }),
    action: IN_DETAILS.has(words) ? "change_details" : again,
  };
};
