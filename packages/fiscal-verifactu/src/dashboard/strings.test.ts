import { afterEach, beforeEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { CONFLICT_RECOVERY_STRINGS as recovery } from "./conflict-recovery-strings.js";
import { t } from "./strings.js";

let locale = "";

beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  setLocale(locale);
});

it("fills each placeholder, and leaves one with no value as written", () => {
  expect(t("aeat_certificate.days_left", { days: 12 })).toBe("12 days left");
  expect(t("aeat_certificate.days_left")).toBe("{days} days left");
});

it("names Bills after issuing a replacement in Galician", () => {
  setLocale("gl-ES");
  expect(t("fiscal_filing.put_right.replace.issued")).toContain("«Contas»");
  expect(t("fiscal_filing.put_right.replace.issued_not_emailed")).toContain("«Contas»");
});

it.each(["ca-ES", "ca-ES-valencia"] as const)("names Stop in %s recovery", (locale) => {
  const words = recovery[locale];
  expect(words["conflict_recovery.stop"]).toBe(locale === "ca-ES" ? "Atura" : "Para");
});

it.each([
  ["en", "The box could not check the venue's time zone. Nothing was sent."],
  ["es", "El servidor no ha podido comprobar la zona horaria del local. No se ha enviado nada."],
])("reports only the time zone failure in %s", (language, message) => {
  setLocale(language);
  expect(t("fiscal_filing.refused.time_zone")).toBe(message);
});

it.each([
  ["es", "Este servidor no figura en la lista de servidores del local. No se ha enviado nada."],
  ["gl-ES", "Este servidor non figura na lista de servidores do local. Non se enviou nada."],
])("names the venue's list of boxes in %s", (language, message) => {
  setLocale(language);
  expect(t("fiscal_filing.refused.zone_box")).toBe(message);
});

it.each([
  ["en", "You are not logged in."],
  ["es", "No has iniciado sesión."],
  ["ca-ES", "No has iniciat la sessió."],
  ["ca-ES-valencia", "No has iniciat la sessió."],
  ["gl-ES", "Non iniciaches sesión."],
])("uses the Dashboard signed-out message in %s", (language, message) => {
  setLocale(language);
  expect(t("fiscal_filing.refused.signed_out")).toBe(message);
});

it.each([
  ["fiscal_filing.refused.admin", "Only an administrator can fix this."],
  [
    "fiscal_filing.refused.fresh_sign_in",
    "Your sign-in is no longer recent enough. Nothing was sent.",
  ],
  ["fiscal_filing.refused.clock_unusable", "The box's clock is wrong, so nothing was sent."],
  ["fiscal_filing.refused.not_main", "This box no longer files the venue's invoices."],
  ["fiscal_filing.refused.disk_full", "The box's disk is full, so nothing was sent."],
  [
    "fiscal_filing.refused.try_again",
    "The box could not add the new record to its invoice records this time, so nothing was sent.",
  ],
] as const)("reports the cause without instructions for %s", (key, message) => {
  expect(t(key)).toBe(message);
});

it.each([
  ["fiscal_filing.refused.admin", "Solo un administrador puede corregirlo."],
  [
    "fiscal_filing.refused.fresh_sign_in",
    "Tu inicio de sesión ya no es lo bastante reciente. No se ha enviado nada.",
  ],
  [
    "fiscal_filing.refused.clock_unconfirmed",
    "El servidor está esperando a que se confirme su hora.",
  ],
  [
    "fiscal_filing.refused.clock_unusable",
    "La hora del servidor es incorrecta, así que no se ha enviado nada.",
  ],
  ["fiscal_filing.refused.not_main", "Este servidor ya no presenta las facturas del local."],
  [
    "fiscal_filing.refused.disk_full",
    "El disco del servidor está lleno, así que no se ha enviado nada.",
  ],
  [
    "fiscal_filing.refused.try_again",
    "El servidor no ha podido añadir el registro a sus registros de facturación esta vez, así que no se ha enviado nada.",
  ],
] as const)("reports the cause without instructions in Spanish for %s", (key, message) => {
  setLocale("es");
  expect(t(key)).toBe(message);
});

it.each([
  ["en", "The time check failed."],
  ["es", "Falló la comprobación de la hora."],
  ["ca-ES", "Ha fallat la comprovació de l’hora."],
  ["ca-ES-valencia", "Ha fallat la comprovació de l’hora."],
  ["gl-ES", "Fallou a comprobación da hora."],
] as const)("does not assume a second clock was missing in %s", (language, message) => {
  expect(recovery[language]["conflict_recovery.clock_missing"]).toBe(message);
});

it.each([
  ["en", "This is a fault in Waitron. The case stays open."],
  ["es", "Es un fallo de Waitron. El caso sigue abierto."],
  ["ca-ES", "És un error de Waitron. El cas continua obert."],
  ["ca-ES-valencia", "És un error de Waitron. El cas continua obert."],
  ["gl-ES", "É un fallo de Waitron. O caso segue aberto."],
] as const)(
  "identifies both correction faults without naming series in %s",
  (language, outcome) => {
    setLocale(language);
    for (const key of [
      "fiscal_filing.refused.no_corrective_series",
      "fiscal_filing.refused.no_full_corrective_series",
    ] as const) {
      expect(t(key)).toContain(outcome);
      expect(t(key)).not.toMatch(/s[eèé]rie/i);
    }
  },
);

it.each([
  [
    "en",
    "No certificate installed.",
    "Installed. AEAT accepted this certificate.",
    "Accepted by AEAT",
    "This certificate expires in 5 days.",
  ],
  [
    "es",
    "No hay ningún certificado instalado.",
    "Instalado. La AEAT ha aceptado este certificado.",
    "Aceptado por la AEAT",
    "Este certificado caduca dentro de 5 días.",
  ],
  [
    "ca-ES",
    "No hi ha cap certificat instal·lat.",
    "Certificat instal·lat. L’AEAT ha acceptat aquest certificat.",
    "Acceptat per l’AEAT",
    "Aquest certificat caduca d’aquí a 5 dies.",
  ],
  [
    "ca-ES-valencia",
    "No hi ha cap certificat instal·lat.",
    "Certificat instal·lat. L’AEAT ha acceptat este certificat.",
    "Acceptat per l’AEAT",
    "Este certificat caduca d’ací a 5 dies.",
  ],
  [
    "gl-ES",
    "Non hai ningún certificado instalado.",
    "Certificado instalado. A AEAT aceptou este certificado.",
    "Aceptado pola AEAT",
    "Este certificado caduca dentro de 5 días.",
  ],
  [
    "eu-ES",
    "Ez dago ziurtagiririk instalatuta.",
    "Ziurtagiria instalatu da. AEATk ziurtagiri hau onartu du.",
    "AEATk onartua",
    "Ziurtagiri hau 5 egun barru iraungiko da.",
  ],
] as const)(
  "words a Preparation box's certificate in %s",
  (language, none, installed, row, days) => {
    setLocale(language);
    expect(t("aeat_certificate.practice.none_installed")).toBe(none);
    expect(t("aeat_certificate.practice.installed_line")).toBe(installed);
    expect(t("aeat_certificate.practice.accepted")).toBe(row);
    expect(t("aeat_certificate.urgent", { days: 5 })).toBe(days);
  },
);
