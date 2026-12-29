import { expect, it } from "vitest";
import { agencyTestRefusal } from "./agency-test.js";

const venue = { taxId: "B12345678", legalName: "Sunny Deli SL" };
const catalan = [
  "L’AEAT no reconeix el NIF B12345678 amb el nom Sunny Deli SL.",
  "Aquest certificat no permet enviar registres per al NIF B12345678.",
  "L’AEAT no ha acceptat el certificat.",
  "L’AEAT ha rebutjat la prova.",
];

it.each([
  [
    "en-GB",
    [
      "AEAT does not recognise the tax ID B12345678 with the name Sunny Deli SL.",
      "This certificate cannot submit records for tax ID B12345678.",
      "AEAT did not accept this certificate.",
      "AEAT refused the test.",
    ],
  ],
  [
    "es-ES",
    [
      "La AEAT no reconoce el NIF B12345678 con el nombre Sunny Deli SL.",
      "Este certificado no permite enviar registros para el NIF B12345678.",
      "La AEAT no ha aceptado este certificado.",
      "La AEAT ha rechazado la prueba.",
    ],
  ],
  ["ca-ES", catalan],
  ["ca-ES-valencia", catalan],
  [
    "gl-ES",
    [
      "A AEAT non recoñece o NIF B12345678 co nome Sunny Deli SL.",
      "Este certificado non permite enviar rexistros para o NIF B12345678.",
      "A AEAT non aceptou este certificado.",
      "A AEAT rexeitou a proba.",
    ],
  ],
  [
    "eu-ES",
    [
      "AEATk ez du B12345678 IFZ ezagutzen Sunny Deli SL izenarekin.",
      "Ziurtagiri honekin ezin dira B12345678 IFZri dagozkion erregistroak aurkeztu.",
      "AEATk ez du ziurtagiri hau onartu.",
      "AEATk proba baztertu du.",
    ],
  ],
])("words each answer to the test in %s", (locale, [name, certificate, notAccepted, refused]) => {
  const say = (code: string | null) => agencyTestRefusal({ locale, code, ...venue }).text;
  expect(["4104", "4107", "1109"].map(say)).toEqual([name, name, name]);
  expect(say("4112")).toBe(certificate);
  expect(say("fiscal.certificate_not_accepted")).toBe(notAccepted);
  for (const code of ["4102", "4109", "4115", "4116", "constructor", null])
    expect(say(code)).toBe(refused);
});

it("names no tax ID when there is none", () => {
  const say = (code: string) =>
    agencyTestRefusal({ locale: "en-GB", code, taxId: "", legalName: "" });
  const refused = { text: "AEAT refused the test." };
  expect(["4104", "4112"].map(say)).toEqual([refused, refused]);
});

it.each([
  ["4104", "name"],
  ["4107", "name"],
  ["1109", "name"],
  ["4112", "certificate"],
  ["4102", undefined],
  ["fiscal.certificate_not_accepted", undefined],
  [null, undefined],
])("says what corrects %s: %s", (code, corrects) => {
  expect(agencyTestRefusal({ locale: "en-GB", code, ...venue }).corrects).toBe(corrects);
});
