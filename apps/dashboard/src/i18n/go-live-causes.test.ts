import { afterEach, expect, it } from "vitest";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { catalogues } from "./strings.js";
import { currentLocale, setLocale } from "./t.js";
import { goLiveAction, goLiveCause, type GoLiveAction } from "../screens/go-live-causes.js";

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

const refused = (reason: string) => ({ code: "go_live.refused", params: { reason } });

// The cause ends "Going live failed because …"; after "Going live cannot start." it is a sentence
// of its own. The last two columns are the action before the start, then after a failure; `*` is a
// cause that only a failure has.
const CAUSES = `
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":"Table 4"} | the card payment of €18.40 at Table 4 has not finished. | el pago con tarjeta de 18,40\u00a0€ de la Table 4 no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"1234.50","place":12} | the card payment of €1,234.50 (Order 12) has not finished. | el pago con tarjeta de 1234,50\u00a0€ (Pedido 12) no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":"MESA 4"} | the card payment of €18.40 at MESA 4 has not finished. | el pago con tarjeta de 18,40\u00a0€ de la MESA 4 no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":"Taula"} | the card payment of €18.40 at Taula has not finished. | el pago con tarjeta de 18,40\u00a0€ de la Taula no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":"Ana"} | the card payment of €18.40 (Ana) has not finished. | el pago con tarjeta de 18,40\u00a0€ (Ana) no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":"Tablet 2"} | the card payment of €18.40 (Tablet 2) has not finished. | el pago con tarjeta de 18,40\u00a0€ (Tablet 2) no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":"Terrace table 4"} | the card payment of €18.40 (Terrace table 4) has not finished. | el pago con tarjeta de 18,40\u00a0€ (Terrace table 4) no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":1,"amount":"18.40","place":null} | the card payment of €18.40 has not finished. | el pago con tarjeta de 18,40\u00a0€ no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"payment","count":3} | 3 card payments have not finished. | 3 pagos con tarjeta no han terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"refund","count":1,"amount":"18.40","place":"Table 4"} | the refund of €18.40 at Table 4 has not finished. | la devolución de 18,40\u00a0€ de la Table 4 no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"refund","count":1,"amount":"18.40","place":12} | the refund of €18.40 (Order 12) has not finished. | la devolución de 18,40\u00a0€ (Pedido 12) no ha terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"money_open","kind":"refund","count":2} | 2 refunds have not finished. | 2 devoluciones no han terminado. | check_card_payments check_card_payments
go_live.refused {"reason":"space_low","freeable":500000} | the box does not have enough free space. | el servidor no tiene espacio suficiente. | free_space free_space
go_live.refused {"reason":"space_low","freeable":499999} | the box does not have enough free space. | el servidor no tiene espacio suficiente. | see_space see_space
go_live.refused {"reason":"space_low","freeable":null} | the box does not have enough free space. | el servidor no tiene espacio suficiente. | see_space see_space
go_live.refused {"reason":"business_day_waiting"} | a new start of the business day has not begun yet. | todavía no ha empezado el nuevo inicio del día de trabajo. | open_venue_settings open_venue_settings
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
cloud.binding_conflict | Waitron Cloud refused the change. | Waitron Cloud ha rechazado el cambio. | cloud_services start_again
cloud.registration_conflict | Waitron Cloud refused the change. | Waitron Cloud ha rechazado el cambio. | cloud_services start_again
cloud.binding_conflict {"reason":"billing_business_change"} | this restaurant’s plan in Waitron Cloud still belongs to another business. | el plan de este restaurante en Waitron Cloud todavía pertenece a otro negocio. | cloud_services cloud_services
cloud.binding_conflict {"reason":"transfer_pending"} | this business has a pending transfer offer. | este negocio tiene una oferta de traspaso pendiente. | cloud_services cloud_services
cloud.binding_conflict {"reason":"permission_denied"} | this Waitron Cloud account has no active owner. | esta cuenta de Waitron Cloud no tiene ningún propietario activo. | cloud_services cloud_services
cloud.binding_conflict {"reason":"billing_business_change","accountUrl":"https://cloud.test/account"} | this restaurant’s plan in Waitron Cloud still belongs to another business. | el plan de este restaurante en Waitron Cloud todavía pertenece a otro negocio. | cloud_services open_cloud
cloud.binding_conflict {"reason":"transfer_pending","accountUrl":"https://cloud.test/account"} | this business has a pending transfer offer. | este negocio tiene una oferta de traspaso pendiente. | cloud_services open_cloud
cloud.binding_conflict {"reason":"permission_denied","accountUrl":"https://cloud.test/account"} | this Waitron Cloud account has no active owner. | esta cuenta de Waitron Cloud no tiene ningún propietario activo. | cloud_services open_cloud
cloud.binding_conflict {"reason":"backup_settings_missing"} | Waitron Cloud cannot store this restaurant’s backups. | Waitron Cloud no puede guardar las copias de seguridad de este restaurante. | try_again start_again
go_live.refused {"reason":"live_on_another_box"} | this restaurant now sells on another box. | este restaurante ya vende en otro servidor. | - -
go_live.refused {"reason":"safe_mode"} | Waitron is in safe mode. | Waitron está en modo seguro. | - -
go_live.refused {"reason":"cloud_unfinished"} | the connection to Waitron Cloud is not finished. | la conexión con Waitron Cloud no está terminada. | cloud_services cloud_services
cloud.state_invalid | the saved Cloud connection cannot be read. | no se puede leer la conexión Cloud guardada. | cloud_services cloud_services
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4102","fiscal.certificate_not_accepted"]} | the tax agency did not accept the certificate, and gave no reason. | Hacienda no ha aceptado el certificado y no ha dado el motivo. | - start_again
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4112"]} | this certificate cannot be used for tax ID B12345678. | este certificado no sirve para el NIF B12345678. | - start_again
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4104"]} | the tax agency does not know the tax ID B12345678 with the name Sunny Deli SL. | Hacienda no reconoce el NIF B12345678 con el nombre Sunny Deli SL. | change_details change_details
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4109"]} | the tax agency says the tax ID B12345678 is incorrect. | según Hacienda, el NIF B12345678 es incorrecto. | change_details change_details
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4115"]} | the tax agency says the tax ID B12345678 is incorrect. | según Hacienda, el NIF B12345678 es incorrecto. | change_details change_details
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":["4116"]} | the tax agency says the tax ID B12345678 is incorrect. | según Hacienda, el NIF B12345678 es incorrecto. | change_details change_details
go_live.refused {"reason":"fiscal_test","status":"uncertain","rejectionCodes":[]} | the tax agency did not answer the test. | Hacienda no ha respondido a la prueba. | - start_again
go_live.refused {"reason":"fiscal_test","status":"rejected","rejectionCodes":[null]} | the tax agency refused the test. | Hacienda ha rechazado la prueba. | - start_again
setup.certificate_refused {"field":"pfxBase64","reason":"expired"} | the certificate has expired. | el certificado ha caducado. | - start_again
setup.certificate_refused {"field":"pfxBase64","reason":"other_taxpayer","certificateTaxId":"A87654321","taxId":"B12345678"} | the certificate is for tax ID A87654321, not B12345678. | el certificado es del NIF A87654321, no del B12345678. | - start_again
setup.certificate_refused {"field":"body","reason":"setup_stopped"} | the box cannot use this certificate. | el servidor no puede usar este certificado. | - start_again
go_live.refused {"reason":"cancelled"} | it was cancelled. | se ha cancelado. | * start_again
go_live.refused {"reason":"details_changed","field":"address"} | somebody changed the restaurant’s address. | alguien ha cambiado la dirección del restaurante. | * start_again
go_live.refused {"reason":"details_changed","field":"legal_name"} | somebody changed the legal name. | alguien ha cambiado la razón social. | * start_again
go_live.refused {"reason":"details_changed","field":"tax_id"} | somebody changed the tax ID. | alguien ha cambiado el NIF. | * start_again
go_live.refused {"reason":"details_changed","field":null} | somebody changed the restaurant’s details. | alguien ha cambiado los datos del restaurante. | * start_again
go_live.refused {"reason":"person_not_allowed","person":"Ana Ruiz"} | only an administrator can go live. | solo un administrador puede pasar a En vivo. | sign_in_administrator -
authorization.not_permitted | only an administrator can go live. | solo un administrador puede pasar a En vivo. | sign_in_administrator -
person.suspended | only an administrator can go live. | solo un administrador puede pasar a En vivo. | sign_in_administrator -
setup.provisioning_secret_required {"module":"fiscal-verifactu"} | the certificate was removed. | se ha quitado el certificado. | * start_again
setup.fiscal_test_required {"module":"fiscal-verifactu"} | somebody replaced the certificate. | alguien ha sustituido el certificado. | * start_again
`;

const BEFORE_ONLY = `
go_live.refused {"reason":"cancelled"} | Request unsuccessful, please try again. | No se pudo completar la solicitud. Inténtalo de nuevo. | try_again
go_live.refused {"reason":"details_changed","field":"address"} | Going live did not start. The restaurant’s details changed in the meantime. | El paso a En vivo no ha empezado. Los datos del restaurante han cambiado entretanto. | -
`;

const action = (name: string | undefined) => (name === "-" ? undefined : name);
const sentence = (cause: string) => cause[0]!.toUpperCase() + cause.slice(1);

it.each(rows(CAUSES))("words $name", ({ error, en, es, action: next }) => {
  const [before, failed] = next!.split(" ");
  const because = `Going live failed because ${en}`;
  const account = failed === "open_cloud" ? "https://cloud.test/account" : undefined;
  expect(answer(error, "failed")).toEqual({ text: because, action: action(failed), account });
  expect(answer(error, "failed", "es-ES").text).toBe(`El paso a En vivo ha fallado porque ${es}`);
  if (before === "*") return;
  const cannot = `Going live cannot start. ${sentence(en!)} Nothing has changed.`;
  expect(answer(error, "before")).toEqual({ text: cannot, action: action(before) });
  expect(answer(error, "before", "es-ES").text).toBe(
    `No se puede pasar a En vivo. ${sentence(es!)} No ha cambiado nada.`,
  );
});

it.each(rows(BEFORE_ONLY))("words $name before the start", ({ error, en, es, action: next }) => {
  expect(answer(error, "before")).toEqual({ text: en, action: action(next) });
  expect(answer(error, "before", "es-ES").text).toBe(es);
});

// The language and the sentence before the start; in Basque, how a failure's sentence ends too.
const CLOUD_WORDS = `
go_live.refused {"reason":"live_on_another_box"} | ca-ES | Aquest restaurant ja ven en un altre servidor.
go_live.refused {"reason":"safe_mode"} | ca-ES | Waitron està en mode segur.
go_live.refused {"reason":"cloud_unfinished"} | ca-ES | La connexió amb Waitron Cloud no està acabada.
cloud.binding_conflict {"reason":"permission_denied"} | ca-ES | Aquest compte de Waitron Cloud no té cap propietari actiu.
cloud.binding_conflict {"reason":"billing_business_change"} | ca-ES | El pla d’aquest restaurant a Waitron Cloud encara pertany a un altre negoci.
cloud.binding_conflict {"reason":"transfer_pending"} | ca-ES | Aquest negoci té una oferta de traspàs pendent.
cloud.binding_conflict {"reason":"backup_settings_missing"} | ca-ES | Waitron Cloud no pot desar les còpies de seguretat d’aquest restaurant.
cloud.state_invalid | ca-ES | No es pot llegir la connexió desada amb Waitron Cloud.
go_live.refused {"reason":"live_on_another_box"} | ca-ES-valencia | Este restaurant ja ven en un altre servidor.
go_live.refused {"reason":"safe_mode"} | ca-ES-valencia | Waitron està en mode segur.
go_live.refused {"reason":"cloud_unfinished"} | ca-ES-valencia | La connexió amb Waitron Cloud no està acabada.
cloud.binding_conflict {"reason":"permission_denied"} | ca-ES-valencia | Este compte de Waitron Cloud no té cap propietari actiu.
cloud.binding_conflict {"reason":"billing_business_change"} | ca-ES-valencia | El pla d’este restaurant a Waitron Cloud encara pertany a un altre negoci.
cloud.binding_conflict {"reason":"transfer_pending"} | ca-ES-valencia | Este negoci té una oferta de traspàs pendent.
cloud.binding_conflict {"reason":"backup_settings_missing"} | ca-ES-valencia | Waitron Cloud no pot guardar les còpies de seguretat d’este restaurant.
cloud.state_invalid | ca-ES-valencia | No es pot llegir la connexió guardada amb Waitron Cloud.
go_live.refused {"reason":"live_on_another_box"} | gl-ES | Este restaurante xa vende noutro servidor.
go_live.refused {"reason":"safe_mode"} | gl-ES | Waitron está en modo seguro.
go_live.refused {"reason":"cloud_unfinished"} | gl-ES | A conexión con Waitron Cloud non está rematada.
cloud.binding_conflict {"reason":"permission_denied"} | gl-ES | Esta conta de Waitron Cloud non ten ningún propietario activo.
cloud.binding_conflict {"reason":"billing_business_change"} | gl-ES | O plan deste restaurante en Waitron Cloud aínda pertence a outro negocio.
cloud.binding_conflict {"reason":"transfer_pending"} | gl-ES | Este negocio ten unha oferta de traspaso pendente.
cloud.binding_conflict {"reason":"backup_settings_missing"} | gl-ES | Waitron Cloud non pode gardar as copias de seguridade deste restaurante.
go_live.refused {"reason":"live_on_another_box"} | eu-ES | Jatetxe honek dagoeneko beste Waitron zerbitzari batean saltzen du. | saltzen duelako.
go_live.refused {"reason":"safe_mode"} | eu-ES | Waitron modu seguruan dago. | modu seguruan dagoelako.
go_live.refused {"reason":"cloud_unfinished"} | eu-ES | Waitron Cloudekiko konexioa ez dago amaituta. | dagoelako amaituta.
cloud.binding_conflict {"reason":"permission_denied"} | eu-ES | Waitron Cloudeko kontu honek ez du jabe aktiborik. | duelako jabe aktiborik.
cloud.binding_conflict {"reason":"billing_business_change"} | eu-ES | Jatetxe honen Waitron Cloudeko plana oraindik beste negozio batena da. | batena delako.
cloud.binding_conflict {"reason":"transfer_pending"} | eu-ES | Negozio honek eskualdatze-eskaintza bat du zain. | duelako zain.
cloud.binding_conflict {"reason":"backup_settings_missing"} | eu-ES | Waitron Cloudek ezin ditu gorde jatetxe honen segurtasun-kopiak. | ezin dituelako gorde jatetxe honen segurtasun-kopiak.
`;

it.each(rows(CLOUD_WORDS))(
  "words $name in $en",
  ({ error, en: locale, es: before, action: end }) => {
    expect(answer(error, "before", locale).text).toContain(` ${before} `);
    const ending = end ?? before!.slice(1);
    expect(answer(error, "failed", locale).text.endsWith(ending)).toBe(true);
  },
);

it.each([
  refused("not_preparation"),
  refused("environment_fixed"),
  refused("venue_folder"),
  refused("work_folder"),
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
  expect(answer(error, "before")).toEqual({ text, action: "try_again" });
  expect(answer(error, "failed")).toEqual({ text, action: "start_again" });
  expect(answer(error, "failed", "es-ES").text).toBe(
    "No se pudo completar la solicitud. Inténtalo de nuevo.",
  );
});

it("knows no certificate or tax agency without the module that files", () => {
  const error = { code: "setup.certificate_refused", params: { reason: "expired" } };
  expect(goLiveCause(error, { ...venue, when: "before", contributed: undefined })).toEqual({
    text: "Request unsuccessful, please try again.",
    action: "try_again",
  });
});

// The page before the start, then after a failure; changed details; a place at a table, one with
// another label, and an order's number.
const REFUSED_BY_CLOUD = `
ca-ES | No es pot passar a En servei. Waitron Cloud ha rebutjat el canvi. No ha canviat res. | El pas a En servei ha fallat perquè Waitron Cloud ha rebutjat el canvi. | El pas a En servei no ha començat. Les dades del restaurant han canviat mentrestant. | de la Mesa 4 | (Ana) | (Comanda 12)
ca-ES-valencia | No es pot passar a En servei. Waitron Cloud ha rebutjat el canvi. No ha canviat res. | El pas a En servei ha fallat perquè Waitron Cloud ha rebutjat el canvi. | El pas a En servei no ha començat. Les dades del restaurant han canviat mentrestant. | de la Mesa 4 | (Ana) | (Comanda 12)
gl-ES | Non se pode pasar a En servizo. Waitron Cloud rexeitou o cambio. Non cambiou nada. | O paso a En servizo fallou porque Waitron Cloud rexeitou o cambio. | O paso a En servizo non comezou. Os datos do restaurante cambiaron mentres tanto. | da Mesa 4 | (Ana) | (Pedido 12)
eu-ES | Ezin da «Zerbitzuan» modura pasatu. Waitron Cloudek aldaketa baztertu du. Ez da ezer aldatu. | Ezin izan da «Zerbitzuan» modura pasatu, Waitron Cloudek aldaketa baztertu duelako. | «Zerbitzuan» modurako aldaketa ez da hasi. Jatetxearen datuak aldatu dira bitartean. | (Mesa 4) | (Ana) | (12. eskaera)
`;

it.each(REFUSED_BY_CLOUD.trim().split("\n"))("has every word in %s", (line) => {
  const [locale, before, failed, changed, ...places] = line.split(" | ") as [string, ...string[]];
  const conflict = { code: "cloud.registration_conflict", params: {} };
  expect(answer(conflict, "before", locale).text).toBe(before);
  expect(answer(conflict, "failed", locale).text).toBe(failed);
  expect(answer(refused("details_changed"), "before", locale)).toEqual({ text: changed });
  for (const [i, place] of ["Mesa 4", "Ana", 12].entries()) {
    const params = { reason: "money_open", kind: "payment", count: 1, amount: "18.40", place };
    const { text } = answer({ code: "go_live.refused", params }, "before", locale);
    expect(text).toContain(` ${places[i]} `);
  }
  for (const { name, error } of rows(CAUSES)) {
    for (const when of ["before", "failed"] as const) {
      const { text } = answer(error, when, locale);
      expect(text, name).not.toMatch(/[{}[\]|]|undefined| {2}/);
      expect(text, name).not.toBe(answer(error, when).text);
    }
  }
});

it.each([
  ["en-GB", "with the name Casa Delgado S.L."],
  ["es-ES", "con el nombre Casa Delgado S.L."],
  ["ca-ES", "amb el nom Casa Delgado S.L."],
  ["ca-ES-valencia", "amb el nom Casa Delgado S.L."],
  ["gl-ES", "co nome Casa Delgado S.L."],
  ["eu-ES", "Casa Delgado S.L. izenarekin."],
])("ends a sentence with one full stop after a name that has its own, in %s", (locale, end) => {
  setLocale(locale);
  const params = { reason: "fiscal_test", status: "rejected", rejectionCodes: ["4104"] };
  const of = { ...venue, legalName: "Casa Delgado S.L." };
  for (const when of ["before", "failed"] as const) {
    const { text } = goLiveCause({ code: "go_live.refused", params }, { ...of, when });
    expect(text).toContain(end);
    expect(text).not.toContain("..");
  }
});

it("has its own words in every language", () => {
  const keys = Object.keys(catalogues["en-GB"]!).filter((key) => key.startsWith("go_live."));
  expect(keys).not.toEqual([]);
  for (const locale of ["ca-ES", "gl-ES", "eu-ES"])
    expect(keys.filter((key) => !Object.hasOwn(catalogues[locale]!, key))).toEqual([]);
});

it.each([
  ["eu-ES", /(?<!«)Zerbitzuan|Zerbitzuan(?!»)/],
  ["ca-ES", /Hisenda/],
  ["ca-ES-valencia", /Hisenda/],
])("names the mode and the tax agency one way in %s", (locale, other) => {
  const words = Object.entries(catalogues[locale]!).filter(([key]) => key.includes("go_live"));
  expect(words).not.toEqual([]);
  expect(words.filter(([, text]) => other.test(text!))).toEqual([]);
});

const LABELS = `
open_cloud | Open Waitron Cloud | Abrir Waitron Cloud
try_again | Try again | Reintentar
start_again | Start again | Empezar de nuevo
check_card_payments | Check card payments | Comprobar pagos con tarjeta
free_space | Free up space | Liberar espacio
see_space | See what takes up space | Ver qué ocupa espacio
open_venue_settings | Open Venue settings | Abrir Ajustes del local
change_details | Change in Venue settings | Cambiar en Ajustes del local
card_readers | Card readers | Lectores de tarjetas
check_time | Check the time | Comprobar la hora
servers | Servers | Servidores
users | Users | Usuarios
open_box_status | Open Box status | Abrir Estado del servidor
cloud_services | Cloud services | Servicios Cloud
sign_in_administrator | Sign in as an administrator to go live | Inicia sesión como administrador para pasar a En\u00a0vivo
`;

it.each(rows(LABELS))("names the action $name", ({ name: read, en, es }) => {
  const name = read as GoLiveAction;
  setLocale("en-GB");
  expect(goLiveAction(name).label).toBe(en);
  setLocale("es-ES");
  expect(goLiveAction(name).label).toBe(es);
});

it.each([
  ["ca-ES", "Inicia la sessió com a administrador per passar a En\u00a0servei"],
  ["ca-ES-valencia", "Inicia la sessió com a administrador per a passar a En\u00a0servei"],
  ["gl-ES", "Inicia sesión como administrador para pasar a En\u00a0servizo"],
])("keeps the mode's name on one line in the sign-in button in %s", (locale, label) => {
  setLocale(locale);
  expect(goLiveAction("sign_in_administrator").label).toBe(label);
});
