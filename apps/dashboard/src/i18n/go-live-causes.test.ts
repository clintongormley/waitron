import { afterEach, expect, it } from "vitest";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { catalogues } from "./strings.js";
import { currentLocale, setLocale } from "./t.js";
import { goLiveActionLabel, goLiveCause, type GoLiveAction } from "../screens/go-live-causes.js";

const opening = currentLocale();
afterEach(() => setLocale(opening));

const contributed = DASHBOARD_MODULES.find((module) => module.goLiveCause)?.goLiveCause;
const venue = { legalName: "Sunny Deli SL", taxId: "B12345678", contributed };
type When = "before" | "failed";

/** `code {params} | English | Spanish | action`, the params left out when there are none. */
function rows(table: string) {
  return table
    .trim()
    .split("\n")
    .map((line) => {
      const [error, en, es, action] = line.split(" | ").map((cell) => cell.trim());
      const [, code, params = "{}"] = /^(\S+)\s*(.*)$/.exec(error!)!;
      const read = JSON.parse(params || "{}") as object;
      return { name: error!, error: { code: code!, params: read }, en, es, action };
    });
}

function answer(error: { code: string; params: object }, when: When, locale = "en-GB") {
  setLocale(locale);
  return goLiveCause(error, { ...venue, when });
}

const refused = (reason: string, rest = {}) => ({
  code: "go_live.refused",
  params: { reason, ...rest },
});

// The cause ends "Going live failed because …"; after "Going live cannot start." it is a sentence
// of its own. The last two columns are the action before the start, then after a failure.
const BOTH = `
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":"Table 4"} | the card payment of €18.40 at Table 4 has not finished. | el pago con tarjeta de 18,40\u00a0€ de la Table 4 no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"1234.50","place":12} | the card payment of €1,234.50 at No. 12 has not finished. | el pago con tarjeta de 1234,50\u00a0€ del N.º 12 no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":null} | the card payment of €18.40 has not finished. | el pago con tarjeta de 18,40\u00a0€ no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":3} | 3 card payments have not finished. | 3 pagos con tarjeta no han terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"refund","count":1,"amount":"18.40","place":"Table 4"} | the refund of €18.40 at Table 4 has not finished. | la devolución de 18,40\u00a0€ de la Table 4 no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"refund","count":2} | 2 refunds have not finished. | 2 devoluciones no han terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"space_low","freeable":500000} | the box does not have enough free space. | el servidor no tiene espacio suficiente. | free_space free_space
go_live.refused {"reason":"space_low","freeable":499999} | the box does not have enough free space. | el servidor no tiene espacio suficiente. | see_space see_space
go_live.refused {"reason":"space_low","freeable":null} | the box does not have enough free space. | el servidor no tiene espacio suficiente. | see_space see_space
go_live.refused {"reason":"business_day_waiting"} | a new start of the business day has not begun yet. | todavía no ha empezado el nuevo inicio de la jornada. | open_venue_settings open_venue_settings
go_live.refused {"reason":"reader_test"} | a card reader is being tested. | se está probando un lector de tarjetas. | card_readers card_readers
go_live.refused {"reason":"time_not_synchronised"} | the box could not check its time. | el servidor no ha podido comprobar su hora. | check_time check_time
sif.allocation_invalid {"reason":"second_clock_missing"} | the box could not check its time. | el servidor no ha podido comprobar su hora. | check_time check_time
sif.allocation_invalid {"reason":"clock_disagreement"} | the box could not check its time. | el servidor no ha podido comprobar su hora. | check_time check_time
sif.allocation_invalid {"reason":"clock_unconfirmed"} | the box could not check its time. | el servidor no ha podido comprobar su hora. | check_time check_time
go_live.refused {"reason":"another_box"} | this restaurant has another box. | este restaurante tiene otro servidor. | servers servers
go_live.refused {"reason":"change_unfinished"} | the box is finishing another change. | el servidor está terminando otro cambio. | try_again start_again
box_host.busy | the box is finishing another change. | el servidor está terminando otro cambio. | try_again start_again
box.shutdown_in_progress | the box is finishing another change. | el servidor está terminando otro cambio. | try_again start_again
go_live.refused {"reason":"person_no_email"} | your account has no email address. | tu cuenta no tiene correo electrónico. | users users
server.unreleased_build | this box runs a test version of Waitron. | este servidor usa una versión de prueba de Waitron. | open_box_status open_box_status
cloud.unavailable | the box could not reach Waitron Cloud. | el servidor no ha podido conectar con Waitron Cloud. | try_again start_again
cloud.binding_conflict | Waitron Cloud refused the change. | Waitron Cloud ha rechazado el cambio. | cloud_services cloud_services
cloud.registration_conflict | Waitron Cloud refused the change. | Waitron Cloud ha rechazado el cambio. | cloud_services cloud_services
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4102","fiscal.certificate_not_accepted"]} | the tax agency did not accept the certificate, and gave no reason. | Hacienda no ha aceptado el certificado y no ha dado el motivo. | - start_again
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4112"]} | this certificate cannot be used for tax ID B12345678. | este certificado no sirve para el NIF B12345678. | - start_again
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4104"]} | the tax agency does not know the tax ID B12345678 with the name Sunny Deli SL. | Hacienda no reconoce el NIF B12345678 con el nombre Sunny Deli SL. | change_details change_details
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4109"]} | the tax ID B12345678 has the wrong format. | el formato del NIF B12345678 es incorrecto. | change_details change_details
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4115"]} | the tax agency says the tax ID B12345678 is incorrect. | según Hacienda, el NIF B12345678 es incorrecto. | change_details change_details
go_live.refused {"reason":"fiscal_test","status":"uncertain","rejectionCodes":[]} | the tax agency did not answer the test. | Hacienda no ha respondido a la prueba. | - start_again
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":[null]} | the tax agency refused the test. | Hacienda ha rechazado la prueba. | - start_again
setup.certificate_refused {"field":"pfxBase64","reason":"expired"} | the certificate has expired. | el certificado ha caducado. | - start_again
setup.certificate_refused {"field":"pfxBase64","reason":"other_taxpayer","certificateTaxId":"A87654321","taxId":"B12345678"} | the certificate is for tax ID A87654321, not B12345678. | el certificado es del NIF A87654321, no del B12345678. | - start_again
setup.certificate_refused {"field":"body","reason":"setup_stopped"} | the box cannot use this certificate. | el servidor no puede usar este certificado. | - start_again
`;

const FAILED_ONLY = `
go_live.refused {"reason":"cancelled"} | it was cancelled. | se ha cancelado. | start_again
go_live.refused {"reason":"details_changed","field":"address"} | somebody changed the restaurant's address. | alguien ha cambiado la dirección del restaurante. | start_again
go_live.refused {"reason":"details_changed","field":"legal_name"} | somebody changed the legal name. | alguien ha cambiado la razón social. | start_again
go_live.refused {"reason":"details_changed","field":"tax_id"} | somebody changed the tax ID. | alguien ha cambiado el NIF. | start_again
go_live.refused {"reason":"details_changed","field":null} | somebody changed the restaurant's details. | alguien ha cambiado los datos del restaurante. | start_again
go_live.refused {"reason":"person_not_allowed","person":"Ana Ruiz"} | Ana Ruiz is no longer an administrator. | Ana Ruiz ya no es administrador. | -
go_live.refused {"reason":"person_not_allowed","person":null} | you are no longer an administrator. | ya no eres administrador. | -
setup.provisioning_secret_required {"module":"fiscal-verifactu"} | the certificate was removed. | se ha quitado el certificado. | start_again
`;

const admin =
  "Going live cannot start. Only an administrator can go live. Nothing has changed. | No se puede pasar a En vivo. Solo un administrador puede pasar a En vivo. No ha cambiado nada. | sign_in_administrator";
const BEFORE_ONLY = `
go_live.refused {"reason":"cancelled"} | Going live was cancelled. Nothing has changed. | Se ha cancelado el paso a En vivo. No ha cambiado nada. | -
go_live.refused {"reason":"details_changed","field":"address"} | The restaurant's details changed in the meantime. Nothing has changed. | Los datos del restaurante han cambiado entretanto. No ha cambiado nada. | -
go_live.refused {"reason":"person_not_allowed","person":"Ana Ruiz"} | ${admin}
authorization.not_permitted | ${admin}
person.suspended | ${admin}
`;

const action = (name: string | undefined) => (name === "-" ? undefined : name);
const sentence = (cause: string) => cause[0]!.toUpperCase() + cause.slice(1);

it.each(rows(BOTH))("words $name before the start and after a failure", (row) => {
  const { error, en, es } = row;
  const [before, failed] = row.action!.split(" ").map(action);
  expect(answer(error, "failed")).toEqual({
    text: `Going live failed because ${en}`,
    action: failed,
  });
  expect(answer(error, "before")).toEqual({
    text: `Going live cannot start. ${sentence(en!)} Nothing has changed.`,
    action: before,
  });
  expect(answer(error, "failed", "es-ES").text).toBe(`El paso a En vivo ha fallado porque ${es}`);
  expect(answer(error, "before", "es-ES").text).toBe(
    `No se puede pasar a En vivo. ${sentence(es!)} No ha cambiado nada.`,
  );
});

it.each(rows(FAILED_ONLY))("words $name after a failure", ({ error, en, es, action: next }) => {
  expect(answer(error, "failed")).toEqual({
    text: `Going live failed because ${en}`,
    action: action(next),
  });
  expect(answer(error, "failed", "es-ES").text).toBe(`El paso a En vivo ha fallado porque ${es}`);
});

it.each(rows(BEFORE_ONLY))("words $name before the start", ({ error, en, es, action: next }) => {
  expect(answer(error, "before")).toEqual({ text: en, action: action(next) });
  expect(answer(error, "before", "es-ES").text).toBe(es);
});

it.each([
  ["billing_business_change", "cloud_services", "cloud_services"],
  ["permission_denied", "cloud_services", "cloud_services"],
  ["backup_settings_missing", "try_again", "start_again"],
])("says why Cloud refused: %s", (reason, before, failed) => {
  const why = {
    billing_business_change:
      "This restaurant’s plan in Waitron Cloud still belongs to another business.",
    permission_denied: "This Waitron Cloud account has no active owner.",
    backup_settings_missing: "Waitron Cloud cannot store this restaurant’s backups.",
  }[reason]!;
  const error = { code: "cloud.binding_conflict", params: { reason } };
  expect(answer(error, "before")).toEqual({
    text: `Going live cannot start. ${why} Nothing has changed.`,
    action: before,
  });
  expect(answer(error, "failed")).toEqual({
    text: `Going live failed because Waitron Cloud refused the change. ${why}`,
    action: failed,
  });
});

it.each([
  refused("not_preparation"),
  refused("environment_fixed"),
  refused("venue_folder"),
  refused("work_folder"),
  refused("cloud_connected"),
  refused("constructor"),
  { code: "credentials.unusable", params: { purpose: "email.smtp", field: "url" } },
  { code: "go_live.check_failed", params: { check: "counts" } },
  { code: "sif.allocation_invalid", params: { reason: "minute_in_use" } },
  { code: "setup.request_invalid", params: { field: "taxId" } },
  { code: "cloud.not_configured", params: {} },
  { code: "server.internal", params: {} },
  { code: "constructor", params: {} },
])("names nothing it does not know: $code $params", (error) => {
  const text = "Request unsuccessful, please try again.";
  expect(answer(error, "before")).toEqual({ text });
  expect(answer(error, "failed")).toEqual({ text, action: "start_again" });
  expect(answer(error, "failed", "es-ES").text).toBe(
    "No se pudo completar la solicitud. Inténtalo de nuevo.",
  );
});

it("knows no certificate or tax agency without the module that files", () => {
  const error = { code: "setup.certificate_refused", params: { reason: "expired" } };
  expect(goLiveCause(error, { ...venue, when: "before", contributed: undefined })).toEqual({
    text: "Request unsuccessful, please try again.",
  });
});

const REFUSED_BY_CLOUD = `
ca-ES | No es pot passar a En servei. Waitron Cloud ha rebutjat el canvi. No ha canviat res. | El pas a En servei ha fallat perquè Waitron Cloud ha rebutjat el canvi.
ca-ES-valencia | No es pot passar a En servei. Waitron Cloud ha rebutjat el canvi. No ha canviat res. | El pas a En servei ha fallat perquè Waitron Cloud ha rebutjat el canvi.
gl-ES | Non se pode pasar a En servizo. Waitron Cloud rexeitou o cambio. Non cambiou nada. | O paso a En servizo fallou porque Waitron Cloud rexeitou o cambio.
eu-ES | Ezin da «Zerbitzuan» modura pasatu. Waitron Cloudek aldaketa baztertu du. Ez da ezer aldatu. | Ezin izan da «Zerbitzuan» modura pasatu, Waitron Cloudek aldaketa baztertu duelako.
`;

it.each(REFUSED_BY_CLOUD.trim().split("\n"))("has every word in %s", (line) => {
  const [locale, before, failed] = line.split(" | ") as [string, string, string];
  const conflict = { code: "cloud.registration_conflict", params: {} };
  expect(answer(conflict, "before", locale).text).toBe(before);
  expect(answer(conflict, "failed", locale).text).toBe(failed);
  for (const { name, error } of rows(BOTH + FAILED_ONLY.trimStart())) {
    for (const when of ["before", "failed"] as const) {
      const { text } = answer(error, when, locale);
      expect(text, name).not.toMatch(/[{}[\]|]|undefined| {2}/);
      expect(text, name).not.toBe(answer(error, when).text);
    }
  }
});

it("has its own words in every language", () => {
  const keys = Object.keys(catalogues["en-GB"]!).filter((key) => key.startsWith("go_live."));
  expect(keys).not.toEqual([]);
  for (const locale of ["ca-ES", "gl-ES", "eu-ES"])
    expect(keys.filter((key) => !Object.hasOwn(catalogues[locale]!, key))).toEqual([]);
});

it.each([
  ["try_again", "Try again", "Reintentar"],
  ["start_again", "Start again", "Empezar de nuevo"],
  ["check_card_payments", "Check card payments", "Comprobar pagos con tarjeta"],
  ["free_space", "Free up space", "Liberar espacio"],
  ["see_space", "See what takes up space", "Ver qué ocupa espacio"],
  ["open_venue_settings", "Open Venue settings", "Abrir Ajustes del local"],
  ["change_details", "Change in Venue settings", "Cambiar en Ajustes del local"],
  ["card_readers", "Card readers", "Lectores de tarjetas"],
  ["check_time", "Check the time", "Comprobar la hora"],
  ["servers", "Servers", "Servidores"],
  ["users", "Users", "Usuarios"],
  ["open_box_status", "Open Box status", "Abrir Estado del servidor"],
  ["cloud_services", "Cloud services", "Servicios Cloud"],
  [
    "sign_in_administrator",
    "Sign in as an administrator to go live",
    "Inicia sesión como administrador para pasar a En vivo",
  ],
] satisfies [GoLiveAction, string, string][])("names the action %s", (name, en, es) => {
  setLocale("en-GB");
  expect(goLiveActionLabel(name)).toBe(en);
  setLocale("es-ES");
  expect(goLiveActionLabel(name)).toBe(es);
});
