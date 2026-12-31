import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale, t } from "./t.js";

const opening = currentLocale();
afterEach(() => setLocale(opening));

it.each([
  [
    "en",
    "Check the business and venue before connecting.",
    "Approve lets this account recover its access to Waitron Cloud.",
    "business",
  ],
  [
    "es",
    "Comprueba el negocio y el local antes de conectar.",
    "Aprobar permite a esta cuenta recuperar su acceso a Waitron Cloud.",
    "negocio",
  ],
  [
    "ca-ES",
    "Comprova el negoci i el local abans de connectar.",
    "Si ho aproves, aquest compte podrà recuperar l’accés a Waitron Cloud.",
    "negoci",
  ],
  [
    "ca-ES-valencia",
    "Comprova el negoci i el local abans de connectar.",
    "Si ho aproves, este compte podrà recuperar l’accés a Waitron Cloud.",
    "negoci",
  ],
  [
    "gl-ES",
    "Revisa o negocio e o local antes de conectar.",
    "Ao aprobar, permites que esta conta recupere o acceso a Waitron Cloud.",
    "negocio",
  ],
  [
    "eu-ES",
    "Berrikusi negozioa eta lokala konektatu aurretik.",
    "Onartuz gero, kontu honek Waitron Clouderako sarbidea berreskuratuko du.",
    "negozio",
  ],
])("names the business with one word on Cloud services in %s", (locale, check, approve, word) => {
  setLocale(locale);
  expect(t("cloud.confirm_help")).toBe(check);
  expect(t("cloud.recovery_approve_help").startsWith(`${approve} `)).toBe(true);
  for (const line of [
    t("venue_settings.card.business").toLowerCase(),
    t("cloud.other_business"),
    t("cloud.billing_business_change"),
  ])
    expect(line).toContain(word);
});
