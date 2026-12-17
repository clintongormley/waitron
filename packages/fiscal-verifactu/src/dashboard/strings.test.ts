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

it("names the till search after issuing a replacement in Galician", () => {
  setLocale("gl-ES");
  expect(t("fiscal_filing.put_right.replace.issued")).toContain("«Busca unha conta ou tícket»");
  expect(t("fiscal_filing.put_right.replace.issued_not_emailed")).toContain(
    "«Busca unha conta ou tícket»",
  );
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
