import { roundedShortfall } from "@waitron/shared/src/i18n/disk-space.js";
import { basqueSignInAndShell } from "./strings/sign-in-shell-eu.js";
import { refundCheckMessage } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { billSettlementMessages } from "@waitron/ui";
import {
  codeMessage as registeredCodeMessage,
  codeOf,
  refusedPermission,
  registerCodeMessages,
  type NameTable,
} from "@waitron/dashboard-kit";
import {
  conjunctionList,
  formatAbsoluteDate,
  formatBytes,
  type RegionalStaffText,
} from "@waitron/shared";
import { formatRecentMinute } from "../date-utils.js";
import { t, currentLocale, pickLocale } from "./t.js";
import { en, es } from "./strings.js";
import { catalanSignInAndShell, valencianSignInAndShell } from "./strings/sign-in-shell.js";
import { galicianSignInAndShell } from "./strings/sign-in-shell-gl.js";
import { galicianBoxStatus } from "./strings/box-status-gl.js";
import { basqueBoxStatus } from "./strings/box-status-eu.js";
import { catalanBoxStatus, valencianBoxStatus } from "./strings/box-status.js";
import { galicianCloudServices } from "./strings/cloud-services-gl.js";
import { basqueCloudServices } from "./strings/cloud-services-eu.js";
import { catalanUsersAndAccessRoles } from "./strings/users-and-access-roles.js";
import { galicianUsersAndAccessRoles } from "./strings/users-and-access-roles-gl.js";
import { basqueUsersAndAccessRoles } from "./strings/users-and-access-roles-eu.js";
import { vatRateText } from "./domain.js";

// Add new codes with BOTH columns.
export const CODE_MESSAGES: Readonly<
  Record<string, { en: string; es: string } & RegionalStaffText>
> = {
  "customer_menu.address_invalid": {
    "gl-ES":
      "O enderezo debe ter entre 1 e 63 letras minúsculas, díxitos ou guións e comezar e rematar cunha letra ou un díxito.",
    en: "Use 1 to 63 lowercase letters, digits or hyphens. Start and end with a letter or digit.",
    es: "Usa de 1 a 63 letras minúsculas, dígitos o guiones. Empieza y termina con una letra o un dígito.",
    "ca-ES":
      "Aquesta adreça no és vàlida. Admet entre 1 i 63 lletres minúscules, xifres o guionets, amb una lletra o xifra a cada extrem.",
    "ca-ES-valencia":
      "Esta adreça no és vàlida. Admet entre 1 i 63 lletres minúscules, xifres o guionets, amb una lletra o xifra en cada extrem.",
    "eu-ES":
      "Helbideak 1 eta 63 karaktere artean izan behar ditu: letra xeheak, zenbakiak edo marratxoak. Lehen eta azken karaktereek letrak edo zenbakiak izan behar dute.",
  },
  "customer_menu.address_taken": {
    "gl-ES": "Outra carta xa usa este enderezo.",
    en: "Another menu already uses this address.",
    es: "Otra carta ya usa esta dirección.",
    "ca-ES": "Una altra carta ja fa servir aquesta adreça.",
    "ca-ES-valencia": "Una altra carta ja usa esta adreça.",
    "eu-ES": "Beste karta batek erabiltzen du helbide hau.",
  },
  "customer_menu.style_is_default": {
    "gl-ES": "Este é o estilo predeterminado do local e non se pode eliminar.",
    en: "This is the venue’s default style.",
    es: "Este es el estilo predeterminado del local.",
    "ca-ES": "Aquest estil és el del local per defecte.",
    "ca-ES-valencia": "Este estil és el del local per defecte.",
    "eu-ES": "Hau da lokaleko estilo lehenetsia.",
  },
  "customer_menu.style_in_use": {
    "gl-ES": "Hai cartas que usan este estilo e non se pode eliminar.",
    en: "Some menus still use this style.",
    es: "Hay cartas que aún usan este estilo.",
    "ca-ES": "Encara hi ha cartes que fan servir aquest estil.",
    "ca-ES-valencia": "Encara hi ha cartes que usen este estil.",
    "eu-ES": "Karta batzuek estilo hau erabiltzen dute oraindik.",
  },
  "customer_menu.style_name_taken": {
    "gl-ES": "Outro estilo xa usa este nome.",
    en: "Another style already uses this name.",
    es: "Otro estilo ya usa este nombre.",
    "ca-ES": "Un altre estil ja té aquest nom.",
    "ca-ES-valencia": "Un altre estil ja té este nom.",
    "eu-ES": "Beste estilo batek izen hau du dagoeneko.",
  },
  "customer_menu.not_published": {
    "gl-ES": "Non se pode activar a carta porque aínda non se publicou.",
    en: "This menu has not been published yet.",
    es: "Esta carta aún no se ha publicado.",
    "ca-ES": "La carta encara no s’ha publicat.",
    "eu-ES": "Karta hau ez da oraindik argitaratu.",
  },
  "diet.invalid_contains_tag": {
    "eu-ES": "Dieta-etiketa hau ez da baliozkoa.",
    "ca-ES": "L’etiqueta de dieta no és vàlida.",
    "gl-ES": "A etiqueta de contido alimentario non é válida.",
    en: "Choose a valid dietary contains tag",
    es: "Elige una etiqueta dietética válida",
  },
  "box_network.not_saved": {
    "eu-ES": "Waitron zerbitzariak jada ez dauka sare hau gordeta.",
    en: "The box no longer has this network saved.",
    es: "El servidor ya no tiene guardada esta red.",
    "ca-ES": "El servidor ja no té aquesta xarxa desada.",
    "ca-ES-valencia": "El servidor ja no té esta xarxa guardada.",
    "gl-ES": "O servidor xa non ten gardada esta rede.",
  },
  "box_network.no_wifi": {
    "eu-ES": "Ez dago Wi-Fi egokigailurik erabilgarri.",
    en: "No Wi-Fi adapter is available.",
    es: "No hay adaptador Wi‑Fi disponible.",
    "ca-ES": "No hi ha cap adaptador Wi-Fi disponible.",
    "gl-ES": "Non hai ningún adaptador wifi dispoñible.",
  },
  "box_network.password_invalid": {
    "eu-ES": "Wi-Fi pasahitzaren formatua ez da baliozkoa.",
    en: "The Wi-Fi password format is invalid.",
    es: "El formato de la contraseña Wi-Fi no es válido.",
    "ca-ES": "El format de la contrasenya de la Wi-Fi no és vàlid.",
    "gl-ES": "O formato do contrasinal da wifi non é válido.",
  },
  "box_network.busy": {
    "eu-ES": "Sare-aldaketa bat martxan dago dagoeneko.",
    en: "A network change is already running.",
    es: "Ya hay un cambio de red en curso.",
    "ca-ES": "Ja hi ha un canvi de xarxa en curs.",
    "gl-ES": "Xa hai un cambio de rede en curso.",
  },
  "box_host.busy": {
    "eu-ES": "Waitron zerbitzaria lanpetuta dago.",
    en: "The box is busy.",
    es: "El servidor está ocupado.",
    "ca-ES": "El servidor està ocupat.",
    "gl-ES": "O servidor está ocupado.",
  },
  "box_host.unavailable": {
    "eu-ES": "Waitron zerbitzariak ezin du hemen sarea aldatu.",
    en: "The box cannot change its network here.",
    es: "El servidor no puede cambiar su red desde aquí.",
    "ca-ES": "El servidor no pot canviar la xarxa des d’aquí.",
    "ca-ES-valencia": "El servidor no pot canviar la xarxa des d’ací.",
    "gl-ES": "O servidor non pode cambiar a súa rede desde aquí.",
  },
  "box_system.upgrade_pending": {
    en: "A Waitron upgrade has not finished.",
    es: "Hay una actualización de Waitron sin terminar.",
    "eu-ES": "Waitronen eguneratze bat amaitu gabe dago.",
    "ca-ES": "Hi ha una actualització de Waitron sense acabar.",
    "gl-ES": "Hai unha actualización de Waitron sen rematar.",
  },
  "box_network.join_connection_insecure": {
    "eu-ES":
      "Wi-Fi pasahitza sartzeko konexio zifratua (HTTPS) behar da Waitron zerbitzariaren helbidean.",
    en: "Entering a Wi-Fi password requires an encrypted connection (HTTPS) at the box’s own address.",
    es: "Para introducir una contraseña Wi-Fi hace falta una conexión cifrada (HTTPS) en la dirección del propio servidor.",
    "ca-ES":
      "Per introduir una contrasenya de Wi-Fi cal una connexió xifrada (HTTPS) a l’adreça del mateix servidor.",
    "ca-ES-valencia":
      "Per a introduir una contrasenya de Wi-Fi cal una connexió xifrada (HTTPS) en l’adreça del mateix servidor.",
    "gl-ES":
      "Para introducir un contrasinal da wifi fai falta unha conexión cifrada (HTTPS) no enderezo do propio servidor.",
  },
  "module.providers_enabled": {
    "ca-ES":
      "No es poden desactivar els pagaments mentre hi hagi un proveïdor de pagaments amb targeta actiu.",
    "ca-ES-valencia":
      "No es poden desactivar els pagaments mentre hi haja un proveïdor de pagaments amb targeta actiu.",
    en: "Payments can't be turned off while a card provider is on.",
    es: "No se puede desactivar Pagos mientras haya un proveedor de tarjeta activado.",
    "gl-ES": "Non se poden desactivar os pagamentos con tarxeta mentres haxa un provedor activo.",
  },
  "module.disabled": {
    "eu-ES": "Ordainketak modulua desaktibatuta dago edo berrabiarazteko zain dago.",
    en: "Payments is off or waiting for restart.",
    es: "Pagos está desactivado o pendiente de reinicio.",
    "ca-ES": "Pagaments està desactivat o pendent de reinici.",
    "gl-ES":
      "O módulo Pagamentos con tarxeta está desactivado ou á espera de que se reinicie o servidor.",
  },
  "module.not_prepared": {
    "ca-ES": "Aquest servidor no està preparat per activar aquest mòdul. No s’ha desat el canvi.",
    "ca-ES-valencia":
      "Este servidor no està preparat per a activar este mòdul. No s’ha guardat el canvi.",
    en: "This box is not prepared to turn this module on. The change was not saved.",
    es: "Este servidor no está preparado para activar este módulo. No se ha guardado el cambio.",
    "gl-ES": "Este servidor non está preparado para activar este módulo. Non se gardou o cambio.",
  },
  "person.job_roles_changed": {
    "eu-ES":
      "Norbaitek pertsona honen lan-rolak aldatu ditu editatzen ari zinela. Zure aldaketak mantenduko dira berriro kargatu arte.",
    en: "Someone changed this person's staff roles while you were editing. Your changes are kept until you reload.",
    es: "Alguien cambió los roles de personal de esta persona mientras editabas. Tus cambios se conservan hasta que recargues.",
    "ca-ES":
      "Algú ha canviat els rols de personal d’aquesta persona mentre els editaves. Els teus canvis es conservaran fins que tornis a carregar.",
    "ca-ES-valencia":
      "Algú ha canviat els rols de personal d’esta persona mentre els editaves. Els teus canvis es conservaran fins que tornes a carregar.",
    "gl-ES":
      "Alguén cambiou os roles do persoal desta persoa mentres editabas. Os teus cambios consérvanse ata que volvas cargar.",
  },
  "management_session.proof_required": {
    "eu-ES": "Ez da ekintza gauzatu. Zure nortasuna berretsi behar da.",
    en: "Confirm it is you to continue. The action has not been carried out.",
    es: "Confirma que eres tú para continuar. La acción no se ha realizado.",
    "ca-ES": "Confirma la teva identitat per continuar. L’acció no s’ha dut a terme.",
    "ca-ES-valencia": "Confirma la teua identitat per a continuar. L’acció no s’ha dut a terme.",
    "gl-ES": "A acción non se realizou. Precisas confirmar a túa identidade.",
  },
  "node.spare": {
    "ca-ES":
      "Aquest és el servidor de reserva. Aquí no hi ha disponibles les pantalles ni les dades del local.",
    "ca-ES-valencia":
      "Este és el servidor de reserva. Ací no estan disponibles les pantalles ni les dades del local.",
    "gl-ES":
      "Este é o servidor de reserva. As pantallas e os datos do local non están dispoñibles aquí.",
    en: "This box is the spare. The venue's screens and data are unavailable here.",
    es: "Este es el servidor de reserva. Las pantallas y los datos del local no están disponibles aquí.",
  },
  "connection.cancelled": {
    "eu-ES": "Eragiketa gelditu da. Emaitza ez dago eskuragarri.",
    en: "The request was stopped. Its result is unavailable.",
    es: "Se ha parado la solicitud. Su resultado no está disponible.",
    "ca-ES": "S’ha aturat la sol·licitud. El resultat no està disponible.",
    "ca-ES-valencia": "S’ha parat la sol·licitud. El resultat no està disponible.",
    "gl-ES": "Detívose a solicitude. O resultado non está dispoñible.",
  },
  "fiscal.fingerprint_mismatch": {
    "ca-ES":
      "Ha fallat una comprovació i no s’ha desat el nou registre de facturació. És un error de Waitron.",
    "ca-ES-valencia":
      "Ha fallat una comprovació i no s’ha guardat el nou registre de facturació. És un error de Waitron.",
    "gl-ES":
      "Fallou unha comprobación e non se gardou o novo rexistro de facturación. É un fallo de Waitron.",
    en: "A check failed and the new invoice record was not saved. This is a fault in Waitron.",
    es: "Una comprobación ha fallado y no se ha guardado el nuevo registro de facturación. Es un fallo de Waitron.",
  },
  "fiscal.chain_handed_over": {
    "ca-ES":
      "Aquest servidor ja no és el principal i no pot afegir registres per a l’Agència Tributària.",
    "ca-ES-valencia":
      "Este servidor ja no és el principal i no pot afegir registres per a l’Agència Tributària.",
    "gl-ES":
      "Este servidor xa non é o principal e non pode engadir novos rexistros para a Axencia Tributaria.",
    en: "This box is no longer the main box, so it cannot add new records for the tax agency.",
    es: "Este servidor ya no es el servidor principal, así que no puede añadir registros nuevos para Hacienda.",
  },
  "tax_office.export_running": {
    "eu-ES": "Waitron zerbitzaria dagoeneko hilabete bateko fakturak prestatzen ari da.",
    en: "Invoices for a month are already being prepared on the box.",
    es: "Ya se están preparando las facturas de un mes en el servidor.",
    "ca-ES": "El servidor ja està preparant les factures d’un mes.",
    "gl-ES": "O servidor xa está a preparar as facturas dun mes.",
  },
  "tax_office.space_low": {
    "eu-ES":
      "Waitron zerbitzariaren diskoa ia beteta dago. {free} libre daude eta fitxategia prestatzeko {needed} behar dira.",
    en: "The box's disk is nearly full: it has {free} free, and preparing this file needs {needed}.",
    es: "El disco del servidor está casi lleno: tiene {free} libres y preparar este archivo necesita {needed}.",
    "ca-ES":
      "El disc del servidor és gairebé ple. Hi ha {free} lliures i el fitxer necessita {needed}.",
    "ca-ES-valencia":
      "El disc del servidor està quasi ple. Hi ha {free} lliures i el fitxer necessita {needed}.",
    "gl-ES": "O disco do servidor está case cheo. Ten {free} libres e o ficheiro precisa {needed}.",
  },
  "tax_office.space_ran_out": {
    "eu-ES":
      "Fitxategia prestatzean Waitron zerbitzaria lekurik gabe geratu da diskoan. Prestaketa eten eta fitxategia ezabatu du. Fitxategiak {written} zituen ordurako.",
    en: "The box ran short of disk space while preparing this file, so it stopped and deleted it. The file had already reached {written}.",
    es: "El servidor se quedó sin espacio en disco mientras preparaba este archivo, así que lo detuvo y lo borró. El archivo ya ocupaba {written}.",
    "ca-ES":
      "El servidor s’ha quedat sense espai mentre preparava aquest fitxer i l’ha esborrat. El fitxer ja ocupava {written}.",
    "ca-ES-valencia":
      "El servidor s’ha quedat sense espai mentre preparava este fitxer i l’ha esborrat. El fitxer ja ocupava {written}.",
    "gl-ES":
      "O servidor quedou sen espazo mentres preparaba o ficheiro e eliminouno. O ficheiro xa ocupaba {written}.",
  },
  "tax_office.download_missing": {
    "eu-ES": "Fitxategi hau jada ez dago Waitron zerbitzarian.",
    en: "This file is no longer on the box.",
    es: "Este archivo ya no está en el servidor.",
    "ca-ES": "Aquest fitxer ja no és al servidor.",
    "ca-ES-valencia": "Este fitxer ja no està en el servidor.",
    "gl-ES": "Este ficheiro xa non está no servidor.",
  },
  "invoice_customer.not_found": {
    "eu-ES": "Hautatutako bisita bat aldatu egin da edo ezin da jada aurkitu.",
    en: "A selected visit has changed or can no longer be found.",
    es: "Una visita seleccionada ha cambiado o ya no se encuentra.",
    "ca-ES": "Una visita seleccionada ha canviat o ja no es troba.",
    "ca-ES-valencia": "Una visita seleccionada ha canviat o ja no es troba.",
    "gl-ES": "Unha visita seleccionada cambiou ou xa non se atopa.",
  },
  "customer_copy.nobody_named": {
    "eu-ES": "Hautatutako errenkadetako batek ere ez du bezerorik erakusten.",
    en: "No selected row shows a customer.",
    es: "Ninguna fila seleccionada muestra un cliente.",
    "ca-ES": "Cap fila seleccionada no mostra cap client.",
    "ca-ES-valencia": "Cap fila seleccionada mostra cap client.",
    "gl-ES": "Ningunha fila seleccionada amosa un cliente.",
  },
  "vat_rate.area_unsupported": {
    "ca-ES":
      "Waitron no té tipus d’IVA per al país i el territori fiscal d’aquest local, fixats en configurar el servidor. És un error de Waitron.",
    "ca-ES-valencia":
      "Waitron no té tipus d’IVA per al país i el territori fiscal d’este local, fixats en configurar el servidor. És un error de Waitron.",
    "gl-ES":
      "Waitron non ten tipos de IVE para o país e o territorio fiscal deste local, fixados ao configurar o servidor. É un fallo de Waitron.",
    en: `Waitron has no VAT rates for this venue's country and fiscal territory, which were fixed when the box was set up, so trying again will not help. This is a fault in Waitron; choose ${en["problem_report.title"]} at the top of the page to report it.`,
    es: `Waitron no tiene tipos de IVA para el país y el territorio fiscal de este local, que quedaron fijados al configurar el servidor, así que reintentarlo no servirá. Es un fallo de Waitron; elige ${es["problem_report.title"]} en la parte superior de la página para comunicarlo.`,
  },
  "venue.time_zone_invalid": {
    "eu-ES": basqueSignInAndShell["zone_repair.invalid_zone"],
    "ca-ES": catalanSignInAndShell["zone_repair.invalid_zone"],
    "ca-ES-valencia": valencianSignInAndShell["zone_repair.invalid_zone"],
    en: en["zone_repair.invalid_zone"],
    es: es["zone_repair.invalid_zone"],
    "gl-ES": galicianSignInAndShell["zone_repair.invalid_zone"],
  },
  "venue.time_zone_conversion_failed": {
    "eu-ES": basqueSignInAndShell["zone_repair.conversion_failed"],
    "ca-ES": catalanSignInAndShell["zone_repair.conversion_failed"],
    "ca-ES-valencia": valencianSignInAndShell["zone_repair.conversion_failed"],
    en: en["zone_repair.conversion_failed"],
    es: es["zone_repair.conversion_failed"],
    "gl-ES": galicianSignInAndShell["zone_repair.conversion_failed"],
  },
  "venue.time_zone_repair_not_needed": {
    "eu-ES": basqueSignInAndShell["zone_repair.not_needed"],
    "ca-ES": catalanSignInAndShell["zone_repair.not_needed"],
    en: en["zone_repair.not_needed"],
    es: es["zone_repair.not_needed"],
    "gl-ES": galicianSignInAndShell["zone_repair.not_needed"],
  },
  "contract.changed": {
    en: "The contract has changed.",
    es: "El contrato ha cambiado.",
    "ca-ES": "El contracte ha canviat.",
    "ca-ES-valencia": "El contracte ha canviat.",
    "gl-ES": "O contrato cambiou.",
    "eu-ES": "Kontratua aldatu da.",
  },
  "contract.overlaps": {
    en: "These dates overlap another contract.",
    es: "Estas fechas coinciden con las de otro contrato.",
    "ca-ES": "Aquestes dates coincideixen amb les d’un altre contracte.",
    "ca-ES-valencia": "Estes dates coincideixen amb les d’un altre contracte.",
    "gl-ES": "Estas datas coinciden coas doutro contrato.",
    "eu-ES": "Data hauek beste kontratu batekoekin gainjartzen dira.",
  },
  "contract.pay_change": {
    en: "This change also changes pay.",
    es: "Este cambio también modifica el salario.",
    "ca-ES": "Aquest canvi també modifica el salari.",
    "ca-ES-valencia": "Este canvi també modifica el salari.",
    "gl-ES": "Este cambio tamén modifica o salario.",
    "eu-ES": "Aldaketa honek soldata ere aldatzen du.",
  },
  "contract.started": {
    en: "Contract terms that have started cannot be removed.",
    es: "No se pueden quitar condiciones de un contrato que ya han empezado.",
    "ca-ES": "No es poden treure condicions d’un contracte que ja han començat.",
    "ca-ES-valencia": "No es poden llevar condicions d’un contracte que ja han començat.",
    "gl-ES": "Non se poden quitar condicións dun contrato que xa comezaron.",
    "eu-ES": "Ezin dira kendu hasita dauden kontratu-baldintzak.",
  },
  "contract.start_closed": {
    en: "This start date would leave out days in a closed month.",
    es: "Esta fecha de inicio dejaría fuera días de un mes cerrado.",
    "ca-ES": "Aquesta data d’inici deixaria fora dies d’un mes tancat.",
    "ca-ES-valencia": "Esta data d’inici deixaria fora dies d’un mes tancat.",
    "gl-ES": "Esta data de inicio deixaría fóra días dun mes pechado.",
    "eu-ES": "Hasiera-data honek itxitako hilabete bateko egunak kanpoan utziko lituzke.",
  },
  "contract.invalid": {
    en: "The contract is invalid.",
    es: "El contrato no es válido.",
    "ca-ES": "El contracte no és vàlid.",
    "ca-ES-valencia": "El contracte no és vàlid.",
    "gl-ES": "O contrato non é válido.",
    "eu-ES": "Kontratua ez da baliozkoa.",
  },
  "rule_profile.changed": {
    en: "The settings have changed.",
    es: "La configuración ha cambiado.",
    "ca-ES": "La configuració ha canviat.",
    "ca-ES-valencia": "La configuració ha canviat.",
    "gl-ES": "A configuración cambiou.",
    "eu-ES": "Ezarpenak aldatu dira.",
  },
  "rule_profile.in_use": {
    en: "This rule profile is in use.",
    es: "Este perfil de reglas está en uso.",
    "ca-ES": "Aquest perfil de regles està en ús.",
    "ca-ES-valencia": "Este perfil de regles està en ús.",
    "gl-ES": "Este perfil de regras está en uso.",
    "eu-ES": "Arau-profil hau erabiltzen ari da.",
  },
  "booking_profile.not_found": {
    en: "That booking profile no longer exists.",
    es: "Ese perfil de reservas ya no existe.",
    "ca-ES": "Aquest perfil de reserves ja no existeix.",
    "ca-ES-valencia": "Este perfil de reserves ja no existix.",
    "gl-ES": "Ese perfil de reservas xa non existe.",
    "eu-ES": "Erreserba-profil hori jada ez dago.",
  },
  "booking_profile.name_taken": {
    en: "Another booking profile has this name.",
    es: "Otro perfil de reservas tiene este nombre.",
    "ca-ES": "Un altre perfil de reserves té aquest nom.",
    "ca-ES-valencia": "Un altre perfil de reserves té este nom.",
    "gl-ES": "Outro perfil de reservas ten este nome.",
    "eu-ES": "Beste erreserba-profil batek du izen hau.",
  },
  "booking_profile.invalid": {
    en: "The booking profile could not be saved.",
    es: "No se pudo guardar el perfil de reservas.",
    "ca-ES": "No s’ha pogut desar el perfil de reserves.",
    "ca-ES-valencia": "No s’ha pogut guardar el perfil de reserves.",
    "gl-ES": "Non se puido gardar o perfil de reservas.",
    "eu-ES": "Ezin izan da erreserba-profila gorde.",
  },
  "booking_profile.painted": {
    en: "{name} is still painted in the calendar: {places}.",
    es: "{name} sigue pintado en el calendario: {places}.",
    "ca-ES": "{name} encara està pintat al calendari: {places}.",
    "ca-ES-valencia": "{name} encara està pintat en el calendari: {places}.",
    "gl-ES": "{name} segue pintado no calendario: {places}.",
    "eu-ES": "{name} egutegian margotuta dago oraindik: {places}.",
  },
  "rule_profile.name_taken": {
    en: "Another rule profile has this name.",
    es: "Otro perfil de reglas tiene este nombre.",
    "ca-ES": "Un altre perfil de regles té aquest nom.",
    "ca-ES-valencia": "Un altre perfil de regles té este nom.",
    "gl-ES": "Outro perfil de regras ten este nome.",
    "eu-ES": "Beste arau-profil batek du izen hau.",
  },
  "rule_profile.not_found": {
    en: "Rule profile not found.",
    es: "No se ha encontrado el perfil de reglas.",
    "ca-ES": "No s’ha trobat el perfil de regles.",
    "ca-ES-valencia": "No s’ha trobat el perfil de regles.",
    "gl-ES": "Non se atopou o perfil de regras.",
    "eu-ES": "Ez da aurkitu arau-profila.",
  },
  "person_limit.invalid": {
    en: "The rule is invalid.",
    es: "La regla no es válida.",
    "ca-ES": "La regla no és vàlida.",
    "ca-ES-valencia": "La regla no és vàlida.",
    "gl-ES": "A regra non é válida.",
    "eu-ES": "Araua ez da baliozkoa.",
  },
  "work_rules.invalid": {
    en: "The rule is invalid.",
    es: "La regla no es válida.",
    "ca-ES": "La regla no és vàlida.",
    "ca-ES-valencia": "La regla no és vàlida.",
    "gl-ES": "A regra non é válida.",
    "eu-ES": "Araua ez da baliozkoa.",
  },
  "attendance.state_changed": {
    "eu-ES": "Bertaratze-erregistroa aldatu egin da.",
    "ca-ES": "El registre de jornada ha canviat.",
    en: "The attendance record changed.",
    es: "El registro de horas ha cambiado.",
    "gl-ES": "O rexistro da xornada cambiou.",
  },
  "correction.not_pending": {
    "eu-ES": "Eskaera hau aldatu da.",
    "ca-ES": "Aquesta sol·licitud ha canviat.",
    "ca-ES-valencia": "Esta sol·licitud ha canviat.",
    en: "This request has changed.",
    es: "Esta solicitud ha cambiado.",
    "gl-ES": "Esta solicitude cambiou.",
  },
  "correction.not_permitted": {
    "eu-ES": "Ezin duzu aldaketa hau baimendu.",
    "ca-ES": "No pots autoritzar aquest canvi.",
    "ca-ES-valencia": "No pots autoritzar este canvi.",
    en: "You cannot authorise this change.",
    es: "No puedes autorizar este cambio.",
    "gl-ES": "Non tes permiso para autorizar este cambio.",
  },
  "correction.invalid": {
    "eu-ES": "Ordu horiek ezin zaizkio aplikatu oraingo erregistroari.",
    "ca-ES": "Aquestes hores no es poden aplicar al registre de jornada actual.",
    "ca-ES-valencia": "Estes hores no es poden aplicar al registre de jornada actual.",
    en: "These times cannot be applied to the current attendance record.",
    es: "Estas horas no se pueden aplicar al registro actual.",
    "gl-ES": "Estas horas non se poden aplicar ao rexistro actual.",
  },
  "correction.target_not_found": {
    "eu-ES": "Ezin izan da ordu-erregistro hau aurkitu.",
    "ca-ES": "No s’ha trobat aquest fitxatge.",
    "ca-ES-valencia": "No s’ha trobat este fitxatge.",
    en: "This time entry could not be found.",
    es: "No se ha encontrado este fichaje.",
    "gl-ES": "Non se atopou esta fichaxe.",
  },
  "attendance.not_pending": {
    "eu-ES": "Galdera honek jada ez du erantzunik behar.",
    "ca-ES": "Aquesta pregunta ja no necessita resposta.",
    "ca-ES-valencia": "Esta pregunta ja no necessita resposta.",
    en: "This question no longer needs an answer.",
    es: "Esta pregunta ya no necesita respuesta.",
    "gl-ES": "Esta pregunta xa non precisa resposta.",
  },

  "ticket.extra_not_movable": {
    "ca-ES": "Els extres no es poden moure per separat",
    "gl-ES": "Os extras non se poden mover por separado.",
    en: "Extras cannot be moved separately",
    es: "Los extras no se pueden pasar por separado",
  },
  "cloud.owner_recovery_admin_required": {
    "eu-ES":
      "Berreskuratze-eskaera kargatzeko edo erabakitzeko, Waitron zerbitzariko administratzaile batek saioa hasita izan behar du.",
    "ca-ES":
      "Cal una sessió d’administrador del servidor per carregar una sol·licitud de recuperació o decidir sobre la sol·licitud.",
    en: "Loading or deciding a recovery request requires a signed-in box administrator.",
    es: "Solo un administrador del servidor con sesión iniciada puede cargar o decidir una solicitud de recuperación.",
    "gl-ES":
      "Para cargar ou resolver unha solicitude de recuperación, cómpre iniciar sesión como administrador do servidor.",
  },
  "cloud.owner_recovery_not_available": {
    "eu-ES": "Jabearen kontua berreskuratzeko aukera ez dago oraindik erabilgarri Clouden.",
    "ca-ES": "La recuperació del compte del titular encara no està disponible a Cloud.",
    en: "Owner recovery is not available in Cloud yet.",
    es: "La recuperación de propietarios aún no está disponible en Cloud.",
    "gl-ES": "A recuperación da conta da persoa propietaria aínda non está dispoñible en Cloud.",
  },
  "cloud.unavailable": {
    "eu-ES": "Waitronek ezin izan du Cloudekin harremanetan jarri edo haren erantzuna egiaztatu.",
    "ca-ES": "Waitron no ha pogut contactar amb Cloud o verificar-ne la resposta.",
    en: "Waitron could not reach Cloud or verify its reply.",
    es: "Waitron no pudo conectar con Cloud o verificar su respuesta.",
    "gl-ES": "Waitron non puido contactar con Cloud ou verificar a súa resposta.",
  },
  "cloud.tunnel_unavailable": {
    "eu-ES": "Ezin izan da langileen tunela Waitron zerbitzari honetan konfiguratu.",
    "ca-ES": "No s’ha pogut configurar el túnel del personal en aquest servidor.",
    "ca-ES-valencia": "No s’ha pogut configurar el túnel del personal en este servidor.",
    en: "The staff tunnel could not be configured on this box.",
    es: "No se pudo configurar el túnel del personal en este servidor.",
    "gl-ES": "Non se puido configurar o acceso remoto do persoal neste servidor.",
  },
  "cloud.tunnel_conflict": {
    "eu-ES":
      "Tunelaren konfigurazioak gatazka du Clouden gordetako konexio batekin. Saiakera automatikoak eten dira. Tokiko salmentek jarraitzen dute.",
    "ca-ES":
      "La configuració del túnel entra en conflicte amb una connexió desada a Cloud. S’han aturat els intents automàtics. Les vendes locals continuen.",
    "ca-ES-valencia":
      "La configuració del túnel entra en conflicte amb una connexió guardada a Cloud. S’han aturat els intents automàtics. Les vendes locals continuen.",
    en: "This tunnel setup conflicts with a connection already saved in Cloud. Automatic attempts have stopped. Local trading continues.",
    es: "Esta configuración del túnel entra en conflicto con una conexión ya guardada en Cloud. Los intentos automáticos se han detenido. Las ventas locales siguen funcionando.",
    "gl-ES":
      "Esta configuración de acceso remoto entra en conflito cunha conexión xa gardada en Cloud. Detivéronse os intentos automáticos. O local segue funcionando.",
  },
  "cloud.tunnel_plan_required": {
    "eu-ES": "Urruneko sarbidea barne hartzen duen Cloudeko plan bat behar da.",
    "ca-ES": "L’accés remot requereix un pla de Cloud que l’inclogui.",
    "ca-ES-valencia": "L’accés remot requerix un pla de Cloud que l’incloga.",
    en: "Remote access needs a Cloud plan that includes it.",
    es: "El acceso remoto requiere un plan de Cloud que lo incluya.",
    "gl-ES": "O acceso remoto require un plan de Cloud que o inclúa.",
  },
  "cloud.tunnel_refused": {
    "eu-ES": "Waitron Cloudek Waitron zerbitzari honen urruneko sarbidea ukatu du.",
    "ca-ES": "Waitron Cloud ha rebutjat l’accés remot d’aquest servidor.",
    "ca-ES-valencia": "Waitron Cloud ha rebutjat l’accés remot d’este servidor.",
    en: "Waitron Cloud refused remote access for this box.",
    es: "Waitron Cloud rechazó el acceso remoto para este servidor.",
    "gl-ES": "Waitron Cloud rexeitou o acceso remoto para este servidor.",
  },
  "cloud.request_unavailable": {
    "eu-ES": "Eskaera hau ez dago erabilgarri.",
    "ca-ES": "Aquesta sol·licitud no està disponible.",
    "ca-ES-valencia": "Esta sol·licitud no està disponible.",
    en: "This request is unavailable.",
    es: "Esta solicitud no está disponible.",
    "gl-ES": "Esta solicitude non está dispoñible.",
  },
  "cloud.state_invalid": {
    "eu-ES": "Ezin da gordetako Cloud konexioa irakurri.",
    en: "The saved Cloud connection cannot be read.",
    es: "No se puede leer la conexión Cloud guardada.",
    "ca-ES": "No es pot llegir la connexió desada amb Waitron Cloud.",
    "ca-ES-valencia": "No es pot llegir la connexió guardada amb Waitron Cloud.",
    "gl-ES": "Non se pode ler a conexión gardada con Cloud.",
  },
  "cloud.menu_changed": {
    "eu-ES": "{menu} argitaratu gabe dago.",
    "ca-ES": "{menu} està sense publicar.",
    en: "{menu} is unpublished.",
    es: "{menu} está sin publicar.",
    "gl-ES": "{menu} está sen publicar.",
  },
  "cloud.binding_conflict": {
    "eu-ES": "Konexioaren datuak aldatu dira edo aurreko eskaera aktibo dago oraindik.",
    "ca-ES": "Les dades de connexió han canviat o la sol·licitud anterior continua activa.",
    en: "The connection details changed or the previous request is still active.",
    es: "Los datos de conexión han cambiado o la solicitud anterior sigue activa.",
    "gl-ES": "Os datos da conexión cambiaron ou a solicitude anterior segue activa.",
  },
  "cloud.registration_conflict": {
    "eu-ES":
      "Waitron Clouden arabera, beste Waitron zerbitzari bat dago oraindik lokal honetarako konektatuta.",
    "ca-ES": "Waitron Cloud indica que un altre servidor continua connectat per a aquest local.",
    "ca-ES-valencia":
      "Waitron Cloud indica que un altre servidor continua connectat per a este local.",
    en: "Waitron Cloud says another box is still connected for this venue.",
    es: "Waitron Cloud indica que otro servidor sigue conectado para este local.",
    "gl-ES": "Waitron Cloud indica que outro servidor segue conectado para este local.",
  },
  "cloud.busy": {
    "eu-ES": "Konexio-eragiketa bat martxan dago.",
    "ca-ES": "Hi ha una operació de connexió en curs.",
    en: "A connection operation is in progress.",
    es: "Hay una operación de conexión en curso.",
    "gl-ES": "Hai unha operación de conexión en curso.",
  },
  "cloud.not_primary": {
    "eu-ES": basqueCloudServices["cloud.not_primary"],
    en: "This box is not the venue’s active main box.",
    es: "Este servidor no es el servidor principal activo del local.",
    "ca-ES": "Aquest servidor no és el servidor principal actiu del local.",
    "ca-ES-valencia": "Este servidor no és el servidor principal actiu del local.",
    "gl-ES": galicianCloudServices["cloud.not_primary"],
  },
  "cloud.wrong_address": {
    "eu-ES":
      "Ezin da helbide honetan erabili {address} helbideko Waitron zerbitzariaren Cloudeko saio-hasiera.",
    en: "Cloud sign-in for the box at {address} cannot be used at this address.",
    es: "El inicio de sesión en Cloud del servidor en {address} no se puede usar en esta dirección.",
    "ca-ES":
      "L’inici de sessió a Cloud del servidor a {address} no es pot fer servir en aquesta adreça.",
    "ca-ES-valencia":
      "L’inici de sessió a Cloud del servidor en {address} no es pot usar en esta adreça.",
    "gl-ES":
      "O inicio de sesión en Cloud do servidor en {address} non se pode usar neste enderezo.",
  },
  "cloud.not_configured": {
    "eu-ES": basqueCloudServices["cloud.not_configured"],
    en: "This box is not connected to Waitron Cloud",
    es: "Este servidor no está conectado a Waitron Cloud",
    "ca-ES": "Aquest servidor no està connectat a Waitron Cloud.",
    "ca-ES-valencia": "Este servidor no està connectat a Waitron Cloud.",
    "gl-ES": galicianCloudServices["cloud.not_configured"],
  },
  "cloud.request_invalid": {
    "eu-ES": "Cloudeko eskaera ez zen baliozkoa.",
    "ca-ES": "La sol·licitud de Cloud no era vàlida.",
    en: "The Cloud request was not valid.",
    es: "La solicitud a Cloud no era válida.",
    "gl-ES": "A solicitude a Cloud non era válida.",
  },
  "cloud.request_not_found": {
    "eu-ES": "Waitron zerbitzari honek ez du Cloudera konektatzeko eskaerarik amaitzeko zain.",
    "ca-ES": "Aquest servidor no té cap sol·licitud de connexió a Cloud pendent.",
    "ca-ES-valencia": "Este servidor no té cap sol·licitud de connexió a Cloud pendent.",
    en: "This box has no Cloud connection request waiting to finish.",
    es: "Este servidor no tiene ninguna solicitud de conexión con Cloud pendiente de terminar.",
    "gl-ES":
      "Este servidor non ten ningunha solicitude de conexión con Cloud pendente de completar.",
  },
  "cloud.replacement_not_restored": {
    "eu-ES":
      "Waitron zerbitzari honek oraindik ez du amaitu Cloudeko segurtasun-kopia onartua leheneratzen eta horren berri ematen.",
    "ca-ES":
      "Aquest servidor no ha acabat de restaurar la còpia aprovada de Cloud i comunicar-ne el resultat.",
    "ca-ES-valencia":
      "Este servidor no ha acabat de restaurar la còpia aprovada de Cloud i comunicar-ne el resultat.",
    en: "This box has not finished restoring and reporting the approved Cloud backup.",
    es: "Este servidor no ha terminado de restaurar la copia aprobada de Cloud ni de informar de la restauración.",
    "gl-ES":
      "Este servidor aínda non acabou de restaurar a copia de Cloud aprobada e de informar da restauración.",
  },
  "cloud.replacement_state_invalid": {
    "eu-ES":
      "Ezin da irakurri Waitron zerbitzari honetan gordetako Cloudera berriro konektatzeko eskaera.",
    "ca-ES": "No s’ha pogut llegir la sol·licitud de reconnexió a Cloud desada en aquest servidor.",
    "ca-ES-valencia":
      "No s’ha pogut llegir la sol·licitud de reconnexió a Cloud guardada en este servidor.",
    en: "The saved Cloud reconnection request on this box cannot be read.",
    es: "No se puede leer la solicitud guardada de reconexión con Cloud de este servidor.",
    "gl-ES": "Non se pode ler a solicitude de reconexión con Cloud gardada neste servidor.",
  },
  "cloud.replacement_refused": {
    "eu-ES": "Cloudek ordezkapen-eskaera baztertu du.",
    "ca-ES": "Cloud ha rebutjat la sol·licitud de substitució.",
    en: "Cloud refused the replacement request.",
    es: "Cloud rechazó la solicitud de sustitución.",
    "gl-ES": "Cloud rexeitou a solicitude de substitución.",
  },

  "business_day.clock_invalid": {
    "eu-ES": "Ezin izan da lokaleko negozio-egunaren erlojua irakurri.",
    en: "The venue’s business-day clock cannot be read.",
    es: "No se puede leer el reloj del día del local.",
    "ca-ES": "No s’ha pogut llegir el rellotge que marca l’inici de la jornada.",
    "gl-ES": "Non se pode ler o reloxo que marca o inicio da xornada comercial.",
  },
  "venue.business_day_invalid": {
    "eu-ES": "Hasierako ordua ez da baliozkoa.",
    en: "The start time is not valid.",
    es: "La hora de inicio no es válida.",
    "ca-ES": "L’hora d’inici no és vàlida.",
    "gl-ES": "A hora de inicio non é válida.",
  },
  "venue.business_day_changed": {
    "eu-ES": "Negozio-egunaren hasiera aldatu da.",
    en: "The business-day start has changed.",
    es: "El inicio del día de trabajo ha cambiado.",
    "ca-ES": "L’hora d’inici de la jornada ha canviat.",
    "gl-ES": "Cambiou o inicio da xornada comercial.",
  },
  "venue.business_day_locked": {
    "eu-ES": "Aldaketa hau blokeatuta dago.",
    en: "This change is locked.",
    es: "Este cambio está bloqueado.",
    "ca-ES": "L’inici de la jornada està bloquejat.",
    "gl-ES": "O inicio da xornada comercial está bloqueado.",
  },
  "venue.business_day_hours_conflict": {
    "eu-ES": "Irekiera-ordutegia ez da bateragarria negozio-egunaren hasiera berriarekin.",
    en: "The opening hours do not fit the new business-day start.",
    es: "Los horarios de apertura no son compatibles con el nuevo inicio del día de trabajo.",
    "ca-ES": "Els horaris d’obertura no són compatibles amb el nou inici de jornada.",
    "gl-ES": "O horario de apertura non encaixa co novo inicio da xornada comercial.",
  },
  "connection.failed": {
    "eu-ES": "Nabigatzaile hau ezin izan da Waitronera konektatu.",
    en: "This browser could not connect to Waitron.",
    es: "Este navegador no pudo conectar con Waitron.",
    "ca-ES": "El navegador no s’ha pogut connectar a Waitron.",
    "gl-ES": "Este navegador non puido conectar con Waitron.",
  },
  "connection.timed_out": {
    "eu-ES": "Waitron denbora gehiegi hartzen ari da erantzuteko.",
    en: "Waitron is taking too long to answer.",
    es: "Waitron está tardando demasiado en responder.",
    "ca-ES": "Waitron triga massa a respondre.",
    "ca-ES-valencia": "Waitron tarda massa a respondre.",
    "gl-ES": "Waitron está a tardar demasiado en responder.",
  },
  "category.not_found": {
    en: "This category no longer exists.",
    es: "Esta categoría ya no existe.",
    "ca-ES": "Aquesta categoria ja no existeix.",
    "ca-ES-valencia": "Esta categoria ja no existix.",
    "gl-ES": "Esta categoría xa non existe.",
    "eu-ES": "Kategoria hau jada ez dago.",
  },
  "category.invalid": {
    en: "Enter a name for the category.",
    es: "Introduce un nombre para la categoría.",
    "ca-ES": "Cal un nom per a la categoria.",
    "gl-ES": "Falta o nome da categoría.",
    "eu-ES": "Kategoriaren izena falta da.",
  },
  "category.parent_cycle": {
    en: "The parent category cannot be this category or one of its subcategories.",
    es: "La categoría superior no puede ser esta categoría ni una de sus subcategorías.",
    "ca-ES":
      "La categoria superior no pot ser aquesta categoria ni una de les seves subcategories.",
    "ca-ES-valencia":
      "La categoria superior no pot ser esta categoria ni una de les seues subcategories.",
    "gl-ES":
      "A categoría superior non pode ser esta mesma categoría nin unha das súas subcategorías.",
    "eu-ES": "Goragoko kategoria ezin da izan kategoria hau, ezta bere azpikategorietako bat ere.",
  },
  "category.name_taken": {
    en: "Another category in the same place already has this name.",
    es: "Otra categoría en el mismo lugar ya tiene este nombre.",
    "ca-ES": "Ja hi ha una altra categoria amb aquest nom al mateix lloc.",
    "ca-ES-valencia": "Ja hi ha una altra categoria amb este nom al mateix lloc.",
    "gl-ES": "Xa hai outra categoría con este nome no mesmo lugar.",
    "eu-ES": "Leku bereko beste kategoria batek izen hau du dagoeneko.",
  },
  "category.contents_changed": {
    en: "What these categories hold has changed, so nothing was deleted.",
    es: "Lo que contienen estas categorías ha cambiado, así que no se ha eliminado nada.",
    "ca-ES": "El contingut de les categories ha canviat i no s’ha eliminat res.",
    "gl-ES": "O contido das categorías cambiou e non se eliminou nada.",
    "eu-ES": "Kategoria hauen edukia aldatu da eta ez da ezer ezabatu.",
  },
  "menu_section.not_found": {
    "gl-ES": "Esta sección ou o elemento que contén xa non existe.",
    en: "This section, or the item in it, no longer exists.",
    es: "Esta sección, o el elemento que contiene, ya no existe.",
    "ca-ES": "Aquesta secció o l’element que conté ja no existeix.",
    "ca-ES-valencia": "Esta secció o l’element que conté ja no existix.",
    "eu-ES": "Atal hau edo bertako elementua jada ez dago.",
  },
  "menu_section.invalid": {
    "gl-ES": "Non se puideron gardar os datos da sección ou a súa posición.",
    en: "The section details or its position could not be saved.",
    es: "No se pudieron guardar los datos de la sección o su posición.",
    "ca-ES": "No s’han pogut desar les dades de la secció o la seva posició.",
    "ca-ES-valencia": "No s’han pogut guardar les dades de la secció o la seua posició.",
    "eu-ES": "Ezin izan dira atalaren datuak edo kokapena gorde.",
  },
  "menu_section.translation_required": {
    "gl-ES": "Falta o nome da sección para a clientela no idioma principal.",
    en: "Add the section's customer-facing name in the main language, or remove the customer-facing names.",
    es: "Añade el nombre de la sección para el cliente en el idioma principal, o quita los nombres para el cliente.",
    "ca-ES": "Falta el nom de la secció per als clients en l’idioma principal.",
    "eu-ES": "Atalaren bezeroentzako izena falta da hizkuntza nagusian.",
  },
  "menu_section.member_cycle": {
    "gl-ES":
      "Unha sección non pode conterse a si mesma, nin directamente nin a través doutra sección.",
    en: "A section cannot contain itself, directly or through another section.",
    es: "Una sección no puede contenerse a sí misma, ni directamente ni a través de otra sección.",
    "ca-ES":
      "Una secció no es pot contenir a si mateixa, ni directament ni a través d’una altra secció.",
    "eu-ES": "Atal batek ezin du bere burua barne hartu, ez zuzenean, ez beste atal baten bidez.",
  },
  "menu_section.member_duplicate": {
    "gl-ES": "Esta lista xa contén ese elemento.",
    en: "This list already contains that item.",
    es: "Esta lista ya contiene ese elemento.",
    "ca-ES": "Aquesta llista ja conté l’element.",
    "ca-ES-valencia": "Esta llista ja conté l’element.",
    "eu-ES": "Elementu hori dagoeneko zerrenda honetan dago.",
  },
  "menu_section.wrong_role": {
    "gl-ES": "A lista propia dunha carta non se pode usar así.",
    en: "A menu's own list cannot be used this way.",
    es: "La lista propia de una carta no se puede usar de esta forma.",
    "ca-ES": "La llista pròpia d’una carta no es pot fer servir així.",
    "ca-ES-valencia": "La llista pròpia d’una carta no es pot usar així.",
    "eu-ES": "Kartaren berezko zerrenda ezin da horrela erabili.",
  },
  "menu_section.membership_invalid": {
    "gl-ES": "Non se poden usar algúns dos elementos escollidos.",
    en: "Some of the chosen items cannot be used.",
    es: "Algunos de los elementos elegidos no se pueden usar.",
    "ca-ES": "Alguns dels elements triats no es poden incloure.",
    "eu-ES": "Aukeratutako elementu batzuk ezin dira erabili.",
  },
  "menu.reset_required": {
    "gl-ES": "Este local ten unha carta cun formato non compatible.",
    en: "This venue has a menu in an unsupported format.",
    es: "Este local tiene una carta en un formato no compatible.",
    "ca-ES": "Aquest local té una carta en un format incompatible.",
    "ca-ES-valencia": "Este local té una carta en un format incompatible.",
    "eu-ES": "Lokal honek onartzen ez den formatu bateko karta du.",
  },
  "menu.shortcut_unreachable": {
    "gl-ES": "A pantalla de inicio só admite accesos directos a produtos e seccións desta carta.",
    en: "Only products and sections that are on this menu can be shortcuts on its Device Home Page.",
    es: "Solo los productos y secciones que están en esta carta pueden ser accesos directos en su pantalla inicial.",
    "ca-ES": "La pantalla inicial només admet dreceres a productes i seccions d’aquesta carta.",
    "ca-ES-valencia":
      "La pantalla inicial només admet dreceres a productes i seccions d’esta carta.",
    "eu-ES":
      "Kartako produktuak eta atalak soilik izan daitezke hasierako pantailako lasterbideak.",
  },
  "menu.clashes_unresolved": {
    "gl-ES": "Non se pode publicar a carta con prezos en conflito.",
    en: "The menu cannot be published with conflicting prices.",
    es: "La carta no se puede publicar con precios en conflicto.",
    "ca-ES": "La carta no es pot publicar mentre hi hagi preus en conflicte.",
    "ca-ES-valencia": "La carta no es pot publicar mentres hi haja preus en conflicte.",
    "eu-ES": "Ezin da karta argitaratu prezioak bat ez badatoz.",
  },
  "menu.changed_since_preview": {
    "gl-ES": "A carta cambiou despois da vista previa e non se publicou.",
    en: "This menu changed after the preview was shown, so it was not published.",
    es: "Esta carta ha cambiado después de mostrar la vista previa, así que no se ha publicado.",
    "ca-ES": "La carta ha canviat després de la previsualització i no s’ha publicat.",
    "eu-ES": "Karta hau aurrebista erakutsi ondoren aldatu da eta ez da argitaratu.",
  },
  "menu_patch.base_changed": {
    "gl-ES": "Publicouse outra versión mentres facías a corrección.",
    en: "Another version went live while you were patching. Changes that still fit can be kept.",
    es: "Otra versión se ha publicado mientras corregías la carta. Las correcciones que todavía encajan se pueden conservar.",
    "ca-ES": "S’ha publicat una altra versió mentre corregies la carta.",
    "eu-ES":
      "Zuzenketa egiten ari zinela beste bertsio bat argitaratu da. Oraindik bateragarriak diren aldaketak gorde daitezke.",
  },
  "menu_patch.declarations_changed": {
    "gl-ES":
      "Os alérxenos, as dietas ou as versións programadas cambiaron durante a revisión. Non se publicou ningún cambio.",
    en: "Allergens, diets or scheduled versions changed while you were reviewing. Nothing was put live.",
    es: "Los alérgenos, las dietas o las versiones programadas han cambiado mientras revisabas. No se ha publicado nada.",
    "ca-ES":
      "Els al·lèrgens, les dietes o les versions programades han canviat durant la revisió. No s’ha publicat cap canvi.",
    "eu-ES":
      "Berrikusten ari zinela alergenoak, dietak edo programatutako bertsioak aldatu dira. Ez da ezer argitaratu.",
  },
  "menu_patch.unchanged": {
    "gl-ES": "Estes valores xa están publicados. Non se gardou nada.",
    en: "These values are already live. Nothing was saved.",
    es: "Estos valores ya están publicados. No se ha guardado nada.",
    "ca-ES": "Aquests valors ja són a la carta publicada. No s’ha desat res.",
    "ca-ES-valencia": "Estos valors ja estan en la carta publicada. No s’ha guardat res.",
    "eu-ES": "Balio hauek argitaratuta daude dagoeneko. Ez da ezer gorde.",
  },
  "menu_patch.not_published": {
    "gl-ES": "Esta carta nunca se publicou e non hai ningunha versión publicada que corrixir.",
    en: "This menu has never been published, so there is nothing live to patch.",
    es: "Esta carta no se ha publicado nunca, así que no hay nada publicado que corregir.",
    "ca-ES": "Aquesta carta encara no s’ha publicat.",
    "ca-ES-valencia": "Esta carta encara no s’ha publicat.",
    "eu-ES": "Karta hau ez da inoiz argitaratu. Ez dago zuzentzeko bertsio argitaraturik.",
  },
  "menu_patch.invalid": {
    "gl-ES": "Este valor non é válido.",
    en: "Check this value.",
    es: "Revisa este valor.",
    "ca-ES": "Aquest valor no és vàlid.",
    "ca-ES-valencia": "Este valor no és vàlid.",
    "eu-ES": "Balio hau ez da baliozkoa.",
  },
  "menu_publication.overtakes_queued": {
    "gl-ES": "Unha versión xa programada publicaríase fóra de orde.",
    en: "A version that is already scheduled would go live in the wrong order.",
    es: "Una versión ya programada se publicaría en el orden equivocado.",
    "ca-ES": "Una versió programada es publicaria fora d’ordre.",
    "eu-ES": "Programatutako bertsio bat ordenaz kanpo argitaratuko litzateke.",
  },
  "menu_publication.not_found": {
    "gl-ES": "Esa versión programada xa non existe.",
    en: "That scheduled version no longer exists.",
    es: "Esa versión programada ya no existe.",
    "ca-ES": "Aquesta versió programada ja no existeix.",
    "ca-ES-valencia": "Esta versió programada ja no existix.",
    "eu-ES": "Programatutako bertsio hori jada ez dago.",
  },
  "menu_publication.not_queued": {
    "gl-ES": "Esa versión xa non está programada porque se publicou ou se cancelou.",
    en: "That version is no longer scheduled: it has already gone live or been cancelled.",
    es: "Esa versión ya no está programada: ya se ha publicado o se ha cancelado.",
    "ca-ES": "Aquesta versió ja s’ha publicat o s’ha cancel·lat.",
    "ca-ES-valencia": "Esta versió ja s’ha publicat o s’ha cancel·lat.",
    "eu-ES": "Bertsio hori jada ez dago programatuta. Argitaratu da edo bertan behera utzi da.",
  },
  "menu_publication.time_past": {
    "gl-ES": "A hora de publicación debe ser posterior á actual.",
    en: "Choose a time later than now.",
    es: "Elige una hora posterior a la actual.",
    "ca-ES": "L’hora indicada ja ha passat.",
    "eu-ES": "Orduak oraingoa baino geroagokoa izan behar du.",
  },
  "menu_publication.unchanged": {
    "gl-ES": "Non se programou a publicación porque a carta é idéntica á versión que a precedería.",
    en: "Nothing to schedule: this menu is the same as the version it would follow.",
    es: "No hay nada que programar: esta carta es igual que la versión a la que seguiría.",
    "ca-ES":
      "No s’ha programat cap publicació. La carta té el mateix contingut que la versió que la precediria.",
    "eu-ES": "Ez dago zer programatu. Karta hau aurreko bertsioaren berdina da.",
  },
  "menu_publication.time_skipped": {
    "gl-ES": "O reloxo do local non marca esa hora porque se adianta co cambio de hora.",
    en: "The venue's clock never shows that time, because the clocks go forward past it.",
    es: "El reloj del local nunca marca esa hora, porque se adelanta al cambiar la hora.",
    "ca-ES": "El rellotge del local no marca aquesta hora perquè s’avança amb el canvi d’hora.",
    "ca-ES-valencia":
      "El rellotge del local no marca esta hora perquè s’avança amb el canvi d’hora.",
    "eu-ES":
      "Ordu-aldaketan erlojua aurreratzen denez, lokaleko erlojuak ez du ordu hori erakutsiko.",
  },
  "menu_publication.time_repeated": {
    "gl-ES": "O reloxo do local marca esa hora dúas veces porque se atrasa co cambio de hora.",
    en: "The venue's clock shows that time twice, because the clocks go back.",
    es: "El reloj del local marca esa hora dos veces, porque se atrasa al cambiar la hora.",
    "ca-ES": "El rellotge del local marca aquesta hora dues vegades perquè s’endarrereix.",
    "ca-ES-valencia": "El rellotge del local marca esta hora dos vegades perquè es retarda.",
    "eu-ES":
      "Ordu-aldaketan erlojua atzeratzen denez, lokaleko erlojuak bi aldiz erakutsiko du ordu hori.",
  },
  "time_zone.unreadable": {
    "eu-ES": "Ezin izan da irakurri lokaleko ordu-eremua edo laneguna hasteko ordua.",
    "ca-ES": "No s’ha pogut llegir el fus horari del local o l’hora de canvi de dia.",
    en: "The venue's time zone or day cutover cannot be read.",
    es: "No se puede leer la zona horaria o el corte del día del local.",
    "gl-ES": "Non se pode ler o fuso horario do local ou a hora de inicio da xornada comercial.",
  },
  "sale_classification.invalid": {
    "eu-ES":
      "Ezin izan dira uneko kategoriak irakurri, produktu baten kategorien konfigurazioa ez baita koherentea.",
    en: "Current categories could not be read: a product's category setup is inconsistent.",
    es: "No se pudieron leer las categorías actuales: la configuración de categorías de un producto no es coherente.",
    "ca-ES":
      "No s’han pogut llegir les categories actuals: la configuració de categories d’un producte no és coherent.",
    "gl-ES":
      "Non se puideron ler as categorías actuais. A configuración das categorías dun produto é incoherente.",
  },

  "printer.probe_busy": {
    "eu-ES": "Hainbat helbide egiaztatzen ari dira.",
    en: "Several addresses are being checked.",
    es: "Se están comprobando varias direcciones.",
    "ca-ES": "Ja s’estan comprovant diverses adreces.",
    "gl-ES": "Estanse a comprobar varios enderezos.",
  },
  "printer.bluetooth_command_busy": {
    "eu-ES": "Bluetooth eskaera bat abian da dagoeneko.",
    en: "A Bluetooth request is already running.",
    es: "Ya hay una solicitud Bluetooth en curso.",
    "ca-ES": "Ja hi ha una sol·licitud Bluetooth en curs.",
    "gl-ES": "Xa hai unha solicitude Bluetooth en curso.",
  },
  "printer.bluetooth_not_discovered": {
    "eu-ES": "Inprimatze-agente honek ez du Bluetooth gailu hori aurkitu azkenaldian.",
    en: "This print agent has not found that Bluetooth device recently.",
    es: "Este agente de impresión no ha encontrado ese dispositivo Bluetooth recientemente.",
    "ca-ES": "L’agent d’impressió no ha trobat aquest dispositiu Bluetooth fa poc.",
    "ca-ES-valencia": "L’agent d’impressió no ha trobat este dispositiu Bluetooth fa poc.",
    "gl-ES": "O axente de impresión non detectou ese dispositivo Bluetooth recentemente.",
  },
  "printer.not_visible": {
    "eu-ES": "Une honetan inprimatze-agente bakar batek ere ez du inprimagailu hau ikusten.",
    en: "No print agent currently sees this printer.",
    es: "Ningún agente de impresión ve esta impresora ahora.",
    "ca-ES": "Ara mateix cap agent d’impressió detecta aquesta impressora.",
    "ca-ES-valencia": "Ara mateix cap agent d’impressió detecta esta impressora.",
    "gl-ES": "Agora mesmo ningún axente de impresión detecta esta impresora.",
  },
  "print_job.could_not_connect": {
    "eu-ES": "Ezin izan da inprimagailuarekin konektatu",
    en: "Couldn't reach the printer",
    es: "No se pudo conectar con la impresora",
    "ca-ES": "No s’ha pogut connectar amb la impressora",
    "gl-ES": "Non se puido conectar coa impresora",
  },
  "print_job.connection_refused": {
    "eu-ES": "Inprimagailuak konexioa ukatu du",
    en: "The printer refused the connection",
    es: "La impresora rechazó la conexión",
    "ca-ES": "La impressora ha rebutjat la connexió",
    "gl-ES": "A impresora rexeitou a conexión",
  },
  "print_job.stopped_answering": {
    "eu-ES": "Inprimagailuak erantzuteari utzi dio",
    en: "The printer stopped answering",
    es: "La impresora dejó de responder",
    "ca-ES": "La impressora ha deixat de respondre",
    "gl-ES": "A impresora deixou de responder",
  },
  "print_job.delivery_failed": {
    "eu-ES": "Ezin izan da inprimatu",
    en: "Printing failed",
    es: "No se ha podido imprimir",
    "ca-ES": "No s’ha pogut imprimir",
    "gl-ES": "Non se puido imprimir",
  },
  "print_job.drawer_expired": {
    "eu-ES": "Tiradera irekitzeko agindua bidali aurretik iraungi da.",
    en: "The drawer command expired before it was sent.",
    es: "La orden del cajón caducó antes de enviarse.",
    "ca-ES": "L’ordre d’obrir el calaix ha caducat abans d’enviar-se.",
    "gl-ES": "A orde de abrir o caixón caducou antes de enviarse.",
  },
  "print_job.drawer_outcome_unknown": {
    "eu-ES":
      "Ez da emaitzarik jaso. Baliteke tiradera ireki izana. Agindua ez da berriro bidaliko.",
    en: "No result was reported. The drawer may have opened. This command will not be retried.",
    es: "No se recibió el resultado. El cajón puede haberse abierto. Esta orden no se volverá a intentar.",
    "ca-ES":
      "No s’ha rebut cap resultat. Pot ser que el calaix s’hagi obert. L’ordre no es repetirà.",
    "ca-ES-valencia":
      "No s’ha rebut cap resultat. Pot ser que el calaix s’haja obert. L’ordre no es repetirà.",
    "gl-ES": "Non chegou o resultado. É posible que o caixón se abrise. A orde non se repetirá.",
  },
  "printer.deleted": {
    "eu-ES": "Inprimagailua ezabatu da. Lan hau ez da berriro bidaliko.",
    en: "The printer was deleted, so this job will not be retried.",
    es: "La impresora se eliminó, así que este trabajo no se volverá a intentar.",
    "ca-ES": "S’ha eliminat la impressora. El treball d’impressió no es tornarà a enviar.",
    "gl-ES": "Eliminouse a impresora e non se volverá tentar imprimir este traballo.",
  },
  "print_job.moved": {
    "eu-ES": "Kopia berriago batek ordeztu du. Lan hau ez da berriro bidaliko.",
    en: "Replaced by a newer copy. This job won’t be retried.",
    es: "Se sustituyó por una copia más reciente. Este trabajo no se volverá a intentar.",
    "ca-ES": "S’ha substituït per una còpia més recent. Aquest treball no es tornarà a enviar.",
    "ca-ES-valencia":
      "S’ha substituït per una còpia més recent. Este treball no es tornarà a enviar.",
    "gl-ES": "Substituíuse por unha copia máis recente. Este traballo non se repetirá.",
  },
  "print_job.day_closed": {
    "eu-ES": "Laneguna amaitu da. Lan hau ez da berriro bidaliko.",
    en: "The business day ended. This job won’t be retried.",
    es: "Se cerró el día. Este trabajo no se volverá a intentar.",
    "ca-ES": "S’ha tancat el dia. Aquest treball no es tornarà a enviar.",
    "ca-ES-valencia": "S’ha tancat el dia. Este treball no es tornarà a enviar.",
    "gl-ES": "Pechouse a xornada. Este traballo non se repetirá.",
  },
  "receipt.out_of_date": {
    "eu-ES":
      "Ezin izan zaio tiket honi geroagoko ordainketa bat gehitu. Horregatik, ez da inprimatu.",
    en: "A later payment could not be added to this receipt, so it was not printed.",
    es: "No se pudo añadir un pago posterior a este recibo, así que no se imprimió.",
    "ca-ES": "No s’ha pogut afegir un pagament posterior al rebut i el rebut no s’ha imprès.",
    "ca-ES-valencia":
      "No s’ha pogut afegir un pagament posterior al rebut i el rebut no s’ha imprés.",
    "gl-ES": "Non se puido engadir un pagamento posterior ao tícket e o tícket non se imprimiu.",
  },
  "content.language_invalid": {
    "eu-ES": "Hizkuntza ezezaguna da.",
    en: "Choose a recognised language.",
    es: "Elige un idioma reconocido.",
    "ca-ES": "No es reconeix l’idioma indicat.",
    "gl-ES": "Non se recoñece o idioma escollido.",
  },
  "content.languages_invalid": {
    "eu-ES":
      "Hizkuntza nagusia ez dago aukeratutakoen artean edo hizkuntzaren bat errepikatuta dago.",
    en: "Choose a main language from your languages and remove any duplicates.",
    es: "Elige un idioma principal entre tus idiomas y elimina los duplicados.",
    "ca-ES": "La selecció d’idiomes no és vàlida.",
    "gl-ES": "A selección de idiomas non é válida.",
  },
  "content.suggestion_job_running": {
    "eu-ES": "«Itzuli dena» martxan dago dagoeneko.",
    en: "Translate all is already running.",
    es: "Traducir todo ya está en marcha.",
    "ca-ES": "«Tradueix-ho tot» ja està en marxa.",
    "ca-ES-valencia": "«Traduïx-ho tot» ja està en marxa.",
    "gl-ES": "«Traduce todo» xa está en marcha.",
  },
  "content.suggestion_consent_required": {
    "eu-ES":
      "Waitron Cloud kontuak ez du oraindik baimenik eman kartako izenak itzulpen-hornitzaileei bidaltzeko.",
    en: "Your Waitron Cloud account must first agree to menu names going to its translation providers.",
    es: "Tu cuenta de Waitron Cloud debe aceptar primero que los nombres de la carta se envíen a sus proveedores de traducción.",
    "ca-ES":
      "El compte de Waitron Cloud encara no ha autoritzat l’enviament dels noms de la carta als seus proveïdors de traducció.",
    "gl-ES":
      "A conta de Waitron Cloud aínda non autorizou o envío dos nomes da carta aos seus provedores de tradución.",
  },
  "content.suggestion_languages_limit": {
    "eu-ES": "«Itzuli dena» aukerak gehienez 20 hizkuntza onartzen ditu.",
    en: "Translate all supports up to 20 languages.",
    es: "Traducir todo admite hasta 20 idiomas.",
    "ca-ES": "«Tradueix-ho tot» admet com a màxim 20 idiomes.",
    "ca-ES-valencia": "«Traduïx-ho tot» admet com a màxim 20 idiomes.",
    "gl-ES": "«Traduce todo» admite como máximo 20 idiomas.",
  },
  "content.suggestion_limit_reached": {
    "eu-ES": "Hilabete honetako itzulpen-mugara iritsi da.",
    en: "This month's translation limit is reached.",
    es: "Se ha alcanzado el límite de traducción de este mes.",
    "ca-ES": "S’ha arribat al límit de traduccions d’aquest mes.",
    "ca-ES-valencia": "S’ha arribat al límit de traduccions d’este mes.",
    "gl-ES": "Chegouse ao límite de traducións deste mes.",
  },
  "content.suggestion_service_unavailable": {
    "eu-ES": "Itzulpen-zerbitzuak huts egin du.",
    en: "The translation service failed.",
    es: "El servicio de traducción ha fallado.",
    "ca-ES": "El servei de traducció ha fallat.",
    "gl-ES": "Fallou o servizo de tradución.",
  },
  "content.suggestion_expired": {
    "eu-ES": "Emaitzak ezabatu dira Waitronek jaso baino lehen.",
    en: "The results were deleted before Waitron collected them.",
    es: "Los resultados se borraron antes de que Waitron los recogiera.",
    "ca-ES": "Els resultats es van esborrar abans que Waitron els recollís.",
    "ca-ES-valencia": "Els resultats es van esborrar abans que Waitron els arreplegara.",
    "gl-ES": "Os resultados borráronse antes de que Waitron os recollese.",
  },
  "content.suggestion_not_found": {
    "eu-ES": "Iradokizun hori jada ez dago erabilgarri.",
    en: "That suggestion is no longer there.",
    es: "Esa sugerencia ya no existe.",
    "ca-ES": "El suggeriment ja no està disponible.",
    "gl-ES": "Esa suxestión xa non está dispoñible.",
  },
  "content.translation_stale": {
    "eu-ES": "Izen hauek edo haien hizkuntza-ezarpenak aldatu dira.",
    en: "These names or their language settings changed. Review the latest values before saving again.",
    es: "Estos nombres o su configuración de idiomas han cambiado. Revisa los valores actuales antes de volver a guardar.",
    "ca-ES": "Aquests noms o els ajustos dels idiomes han canviat.",
    "ca-ES-valencia": "Estos noms o els ajustos dels idiomes han canviat.",
    "gl-ES": "Cambiaron estes nomes ou os seus axustes de idioma.",
  },
  "content.translation_unavailable": {
    "eu-ES": "Editatutako elementu bat jada ez dago hemen erabilgarri.",
    en: "An edited item is no longer available here. Review the latest items before saving again.",
    es: "Un elemento editado ya no está disponible aquí. Revisa los elementos actuales antes de volver a guardar.",
    "ca-ES": "Un dels elements editats ja no està disponible aquí.",
    "ca-ES-valencia": "Un dels elements editats ja no està disponible ací.",
    "gl-ES": "Un dos elementos editados xa non está dispoñible aquí.",
  },
  "content.translation_batch_invalid": {
    "eu-ES":
      "Itzulpen-aldaketen formatua ez da baliozkoa edo tamaina-muga gainditu da. Aldi bakoitzean gehienez 100 elementu eta 256 KiB bidal daitezke, eta izen bakoitzak gehienez 4 KiB izan ditzake.",
    en: "The translation changes did not use a valid format or exceeded the size limit. Each request can contain up to 100 items and 256 KiB, and each name can use up to 4 KiB.",
    es: "Los cambios de traducción tenían un formato no válido o superaban el límite de tamaño. Cada solicitud admite hasta 100 elementos y 256 KiB, y cada nombre puede ocupar hasta 4 KiB.",
    "ca-ES": "El conjunt de canvis té un format o una mida no vàlids.",
    "gl-ES":
      "Os cambios teñen un formato incorrecto ou superan o límite. Cada solicitude admite ata 100 elementos e 256 KiB. Cada nome admite ata 4 KiB.",
  },
  "content.translation_refused": {
    "eu-ES": "Ezin izan da itzulpena gorde.",
    en: "The translation could not be saved.",
    es: "No se pudo guardar la traducción.",
    "ca-ES": "No s’ha pogut desar la traducció.",
    "ca-ES-valencia": "No s’ha pogut guardar la traducció.",
    "gl-ES": "Non se puido gardar a tradución.",
  },
  "content.translation_invalid": {
    "eu-ES": "Itzulpenen batean testua falta da.",
    en: "Enter text for each translation.",
    es: "Introduce texto para cada traducción.",
    "ca-ES": "Hi ha una traducció no vàlida.",
    "gl-ES": "Hai unha tradución que non é válida.",
  },
  "content.translation_required": {
    "eu-ES": "Nahitaezko testua falta da hizkuntza nagusian.",
    en: "Enter the required text in the main language.",
    es: "Introduce el texto obligatorio en el idioma principal.",
    "ca-ES": "Falta el text en l’idioma principal.",
    "gl-ES": "Falta o texto obrigatorio no idioma principal.",
  },
  "content.language_required": {
    "eu-ES":
      "Waitronek hizkuntza hau gaituta mantentzen du eskualde honetako lokaletan. Ezin da kendu.",
    en: "Waitron keeps this language enabled for venues in this region, so it cannot be removed.",
    es: "Waitron mantiene este idioma activado en los locales de esta región, así que no se puede quitar.",
    "ca-ES":
      "No es pot treure aquest idioma perquè Waitron el manté disponible als locals d’aquesta regió.",
    "ca-ES-valencia":
      "No es pot traure este idioma perquè Waitron el manté disponible als locals d’esta regió.",
    "gl-ES":
      "Waitron mantén este idioma activado para os locais desta rexión, polo que non se pode retirar.",
  },
  "unit.invalid": {
    en: "Enter the unit's staff name and abbreviation.",
    es: "Introduce el nombre y la abreviatura de la unidad para el personal.",
    "ca-ES": "Hi falta el nom de la unitat o l’abreviatura per al personal.",
    "gl-ES": "Falta o nome ou a abreviatura da unidade para o persoal.",
    "eu-ES": "Langileentzako unitatearen izena edo laburdura falta da.",
  },
  "unit.precision_invalid": {
    en: "Choose between 0 and 3 decimal places.",
    es: "Elige entre 0 y 3 decimales.",
    "ca-ES": "La unitat admet de 0 a 3 decimals.",
    "gl-ES": "A unidade admite de 0 a 3 decimais.",
    "eu-ES": "Hamartar kopuruak 0 eta 3 artean egon behar du.",
  },
  "unit.not_found": {
    en: "That unit could not be found.",
    es: "No se ha encontrado esa unidad.",
    "ca-ES": "No s’ha trobat aquesta unitat.",
    "ca-ES-valencia": "No s’ha trobat esta unitat.",
    "gl-ES": "Non se atopou a unidade.",
    "eu-ES": "Ez da unitate hori aurkitu.",
  },
  "unit.target_not_found": {
    en: "The unit you chose no longer exists.",
    es: "La unidad que elegiste ya no existe.",
    "ca-ES": "La unitat que heu triat ja no existeix.",
    "ca-ES-valencia": "La unitat que heu triat ja no existix.",
    "gl-ES": "A unidade que escolliches xa non existe.",
    "eu-ES": "Aukeratutako unitatea jada ez dago.",
  },
  "unit.name_taken": {
    en: "Another unit already uses that name.",
    es: "Ya hay otra unidad con ese nombre.",
    "ca-ES": "Ja hi ha una altra unitat amb el mateix nom.",
    "gl-ES": "Xa hai outra unidade con ese nome.",
    "eu-ES": "Beste unitate batek izen hori du dagoeneko.",
  },
  "unit.built_in": {
    en: "Built-in units can't be edited or deleted.",
    es: "Las unidades integradas no se pueden editar ni eliminar.",
    "ca-ES": "Les unitats integrades no es poden editar ni eliminar.",
    "gl-ES": "As unidades integradas non se poden editar nin eliminar.",
    "eu-ES": "Unitate integratuak ezin dira editatu edo ezabatu.",
  },
  "unit.in_use": {
    en: "That unit can't be deleted because products are still using it.",
    es: "Esa unidad no se puede eliminar porque todavía la usan algunos productos.",
    "ca-ES": "No es pot eliminar aquesta unitat perquè encara hi ha productes que la fan servir.",
    "ca-ES-valencia":
      "No es pot eliminar esta unitat perquè encara hi ha productes que la fan servir.",
    "gl-ES": "Non se pode eliminar a unidade porque aínda hai produtos que a usan.",
    "eu-ES": "Ezin da unitate hori ezabatu. Produktu batzuek erabiltzen dute oraindik.",
  },
  "unit.translation_required": {
    en: "Enter the unit's name and abbreviation in the main language.",
    es: "Introduce el nombre y la abreviatura de la unidad en el idioma principal.",
    "ca-ES": "Hi falta el nom de la unitat o l’abreviatura en l’idioma principal.",
    "gl-ES": "Falta o nome ou a abreviatura da unidade no idioma principal.",
    "eu-ES": "Unitatearen izena edo laburdura falta da hizkuntza nagusian.",
  },
  "management_session.required": {
    "eu-ES": "Ez duzu saioa hasi.",
    en: "You are not logged in.",
    es: "No has iniciado sesión.",
    "ca-ES": "No has iniciat la sessió.",
    "ca-ES-valencia": "No has iniciat la sessió.",
    "gl-ES": "Non iniciaches sesión.",
  },
  "management_session.expired": {
    "eu-ES": "Zure saioa iraungi da.",
    en: "Your session has expired.",
    es: "Tu sesión ha caducado.",
    "ca-ES": "La sessió ha caducat.",
    "gl-ES": "A túa sesión caducou.",
  },
  "node.reset": {
    "eu-ES": "Waitron zerbitzari hau berrezarri da.",
    en: "This box was reset.",
    es: "Este servidor se ha restablecido.",
    "ca-ES": "S’ha restablert aquest servidor.",
    "ca-ES-valencia": "S’ha restablit este servidor.",
    "gl-ES": "Restableceuse este servidor.",
  },
  "password.invalid": {
    "eu-ES": "Pasahitz okerra",
    en: "Incorrect password",
    es: "Contraseña incorrecta",
    "ca-ES": "La contrasenya no és correcta.",
    "gl-ES": "Contrasinal incorrecto.",
  },
  "password.throttled": {
    "eu-ES":
      "Saiakera oker gehiegi egin dira. Beste saiakera batzuk aldi baterako blokeatuta daude.",
    en: "Too many incorrect attempts. More attempts are temporarily blocked.",
    es: "Demasiados intentos incorrectos. Los nuevos intentos están bloqueados temporalmente.",
    "ca-ES":
      "Hi ha hagut massa intents incorrectes. Els nous intents estan bloquejats temporalment.",
    "gl-ES": "Demasiados intentos incorrectos. Os novos intentos están bloqueados temporalmente.",
  },
  "password.reset_complete": {
    "eu-ES": "Pasahitza aldatu da. Hasi saioa pasahitz berriarekin jarraitzeko.",
    en: "Your password has been changed. Log in with it to continue.",
    es: "Tu contraseña se ha cambiado. Inicia sesión con ella para continuar.",
    "ca-ES": "S’ha canviat la contrasenya. Inicia la sessió amb la nova contrasenya per continuar.",
    "ca-ES-valencia":
      "S’ha canviat la contrasenya. Inicia la sessió amb la nova contrasenya per a continuar.",
    "gl-ES": "Cambiouse o contrasinal. Inicia sesión co novo contrasinal para continuar.",
  },
  "profile.invalid": {
    "eu-ES": "Nahitaezko izen bat falta da.",
    "ca-ES": "Falta un nom o cognom obligatori.",
    "gl-ES": "Falta un nome ou apelido obrigatorio.",
    en: "A required name is missing.",
    es: "Falta un nombre o apellido obligatorio.",
  },
  "totp.invalid": {
    "eu-ES": "Kode okerra",
    en: "Incorrect code",
    es: "Código incorrecto",
    "ca-ES": "El codi no és correcte.",
    "gl-ES": "Código incorrecto.",
  },
  "totp.setup_expired": {
    "eu-ES": "Konfigurazio hau iraungi da.",
    en: "This setup has expired.",
    es: "Esta configuración ha caducado.",
    "ca-ES": "Aquesta configuració ha caducat.",
    "ca-ES-valencia": "Esta configuració ha caducat.",
    "gl-ES": "Esta configuración caducou.",
  },
  "totp.required": {
    "eu-ES": "Idatzi autentifikazio-aplikazioaren kodea edo berreskuratze-kodea",
    en: "Enter your authenticator or recovery code",
    es: "Introduce el código del autenticador o un código de recuperación",
    "ca-ES": "Introdueix el codi de l’autenticador o un codi de recuperació",
    "ca-ES-valencia": "Introduïx el codi de l’autenticador o un codi de recuperació",
    "gl-ES": "Introduce un código da aplicación ou un de recuperación",
  },
  "passkey.not_registered": {
    "eu-ES": "Sarbide-gako hau jada ez dago Waitronen erregistratuta.",
    en: "This passkey is no longer registered with Waitron.",
    es: "Esta llave de acceso ya no está registrada en Waitron.",
    "ca-ES": "Aquesta clau d’accés ja no està registrada a Waitron.",
    "ca-ES-valencia": "Esta clau d’accés ja no està registrada en Waitron.",
    "gl-ES": "Esta clave de acceso xa non está rexistrada en Waitron.",
  },
  "passkey.verification_failed": {
    "eu-ES": "Ezin izan da sarbide-gakoa egiaztatu.",
    en: "Could not verify the passkey.",
    es: "No se pudo verificar la llave de acceso.",
    "ca-ES": "No s’ha pogut verificar la clau d’accés.",
    "gl-ES": "Non se puido verificar a clave de acceso.",
  },
  "passkey.wrong_address": {
    "eu-ES":
      "Ezin dira helbide honetan erabili {address} helbideko Waitron zerbitzariaren sarbide-gakoak.",
    en: "Passkeys for the box at {address} cannot be used at this address.",
    es: "Las llaves de acceso del servidor en {address} no se pueden usar en esta dirección.",
    "ca-ES": "Les claus d’accés del servidor a {address} no es poden fer servir en aquesta adreça.",
    "ca-ES-valencia":
      "Les claus d’accés del servidor en {address} no es poden usar en esta adreça.",
    "gl-ES": "As claves de acceso do servidor en {address} non se poden usar neste enderezo.",
  },
  "passkey.challenge_expired": {
    "eu-ES": "Sarbide-gakoaren eskaera iraungi da.",
    en: "The passkey request expired.",
    es: "La solicitud de llave de acceso ha caducado.",
    "ca-ES": "La sol·licitud de clau d’accés ha caducat.",
    "gl-ES": "Caducou a solicitude da clave de acceso.",
  },
  "passkey.registered": {
    "eu-ES": "Sarbide-gakoa gehitu da",
    en: "Passkey added",
    es: "Llave de acceso añadida",
    "ca-ES": "S’ha afegit la clau d’accés",
    "gl-ES": "Engadiuse a clave de acceso",
  },
  "passkey.already_registered": {
    "eu-ES": "Gailu honek badu dagoeneko zure konturako sarbide-gako bat.",
    en: "This device already holds a passkey for your account.",
    es: "Este dispositivo ya tiene una llave de acceso para tu cuenta.",
    "ca-ES": "Aquest dispositiu ja té una clau d’accés per al teu compte.",
    "ca-ES-valencia": "Este dispositiu ja té una clau d’accés per al teu compte.",
    "gl-ES": "Este dispositivo xa ten unha clave de acceso para a túa conta.",
  },
  "google.invalid": {
    "eu-ES": "Googlek ezin izan du saio-hasiera osatu.",
    en: "Google could not complete the login.",
    es: "Google no pudo completar el inicio de sesión.",
    "ca-ES": "Google no ha pogut completar l’inici de sessió.",
    "gl-ES": "Google non puido completar o inicio de sesión.",
  },
  "google.already_linked": {
    "eu-ES": "Google kontu hori beste erabiltzaile bati lotuta dago dagoeneko.",
    en: "That Google account is already linked to another user.",
    es: "Esa cuenta de Google ya está vinculada a otro usuario.",
    "ca-ES": "Aquest compte de Google ja està vinculat a un altre usuari.",
    "ca-ES-valencia": "Este compte de Google ja està vinculat a un altre usuari.",
    "gl-ES": "Esa conta de Google xa está vinculada a outro usuario.",
  },
  "google.second_factor_required": {
    "eu-ES": "Kontu honek autentifikazio-aplikazioaren kodea ere behar du.",
    en: "This account also requires an authenticator code.",
    es: "Esta cuenta también requiere un código de autenticación.",
    "ca-ES": "Aquest compte també necessita un codi de l’autenticador.",
    "ca-ES-valencia": "Este compte també necessita un codi de l’autenticador.",
    "gl-ES": "Esta conta tamén precisa un código da aplicación de autenticación.",
  },
  "person.self_deactivation": {
    "eu-ES": "Ezin duzu desgaitu saioa hasteko erabili duzun kontua.",
    en: "You cannot disable the account you are signed in with.",
    es: "No puedes deshabilitar la cuenta con la que has iniciado sesión.",
    "ca-ES": "No pots desactivar el compte amb què has iniciat la sessió.",
    "ca-ES-valencia": "No pots desactivar el compte amb què has iniciat la sessió.",
    "gl-ES": "Non podes desactivar a conta coa que iniciaches sesión.",
  },
  "person.suspended": {
    "eu-ES": "Saioa hasteko erabili duzun kontua desgaituta dago.",
    en: "The account you were signed in with is disabled.",
    es: "La cuenta con la que habías iniciado sesión está deshabilitada.",
    "ca-ES": "El compte amb què havies iniciat la sessió està desactivat.",
    "ca-ES-valencia": "El compte amb què havies iniciat la sessió està desactivat.",
    "gl-ES": "A conta coa que iniciaches sesión está desactivada.",
  },
  "person.not_found": {
    "eu-ES": "Ezin izan da pertsona hori aurkitu.",
    en: "That person could not be found.",
    es: "No se ha encontrado a esa persona.",
    "ca-ES": "No s’ha trobat aquesta persona.",
    "ca-ES-valencia": "No s’ha trobat esta persona.",
    "gl-ES": "Non se atopou esa persoa.",
  },
  "menu.deleted": {
    "gl-ES": "Eliminouse esta carta ou este menú pechado.",
    en: "This menu was deleted.",
    es: "Se ha eliminado esta carta o este menú.",
    "ca-ES": "S’ha eliminat aquesta carta o aquest menú tancat.",
    "ca-ES-valencia": "S’ha eliminat esta carta o este menú tancat.",
    "eu-ES": "Karta hau ezabatu da.",
  },
  "menu.delete_default": {
    "gl-ES": "A carta predeterminada do local cambiou ou a súa substituta xa non está dispoñible.",
    en: "The venue default menu changed or its replacement is no longer available.",
    es: "La carta predeterminada del local cambió o su sustituta ya no está disponible.",
    "ca-ES":
      "La carta per defecte del local ha canviat o la seva substituta ja no està disponible.",
    "ca-ES-valencia":
      "La carta per defecte del local ha canviat o la seua substituta ja no està disponible.",
    "eu-ES": "Lokaleko karta lehenetsia aldatu da edo ordezkoa jada ez dago erabilgarri.",
  },
  "menu_period.delete_replacement": {
    "gl-ES": "Cambiou o período ou cambiaron as cartas dispoñibles.",
    en: "The period or the available menus changed.",
    es: "El periodo o las cartas disponibles han cambiado.",
    "ca-ES": "El període o les cartes disponibles han canviat.",
    "eu-ES": "Tartea edo erabilgarri dauden kartak aldatu dira.",
  },
  "menu.not_found": {
    "gl-ES": "Non se atopou esa carta.",
    en: "That menu could not be found",
    es: "No se ha encontrado esa carta",
    "ca-ES": "No s’ha trobat aquesta carta",
    "ca-ES-valencia": "No s’ha trobat esta carta",
    "eu-ES": "Ez da karta hori aurkitu.",
  },
  "menu_item.not_found": {
    "gl-ES": "Este elemento xa non está na carta.",
    en: "This item is no longer on the menu.",
    es: "Este artículo ya no está en la carta.",
    "ca-ES": "Aquest element ja no és a la carta.",
    "ca-ES-valencia": "Este element ja no està en la carta.",
    "eu-ES": "Elementu hau jada ez dago kartan.",
  },
  "menu_item.has_variants": {
    "gl-ES": "Nun produto con variantes, cada variante ten o seu prezo.",
    en: "A product with variants is priced on its variants.",
    es: "Un producto con variantes se cobra por sus variantes.",
    "ca-ES": "Un producte amb variants es cobra al preu de la variant.",
    "eu-ES": "Aldaerak dituen produktu baten prezioa aldaera bakoitzean ezartzen da.",
  },
  "set_menu.not_found": {
    "gl-ES": "Non se atopou ese menú pechado.",
    en: "That set menu could not be found.",
    es: "No se ha encontrado ese menú.",
    "ca-ES": "No s’ha trobat el menú tancat.",
    "eu-ES": "Ez da menu itxi hori aurkitu.",
  },
  "set_menu.invalid": {
    "gl-ES": "Non se aceptaron os datos do menú pechado.",
    en: "The set-menu details were not accepted.",
    es: "No se han aceptado los datos del menú.",
    "ca-ES": "No s’han acceptat les dades del menú tancat.",
    "eu-ES": "Ez dira menu itxiaren datuak onartu.",
  },
  "set_menu.dishes_only": {
    "gl-ES": "Un menú pechado só admite pratos.",
    en: "A set menu lists dishes only.",
    es: "Un menú solo admite platos.",
    "ca-ES": "Un menú tancat només admet plats.",
    "eu-ES": "Menu itxiak platerak soilik izan ditzake.",
  },
  "set_menu.not_publishable": {
    "gl-ES": "Non se puido publicar a carta porque hai problemas nun menú pechado.",
    en: "The menu could not be published because a set menu has problems.",
    es: "No se pudo publicar la carta porque hay problemas en un menú.",
    "ca-ES": "No s’ha pogut publicar la carta perquè hi ha problemes en un menú tancat.",
    "eu-ES": "Ezin izan da karta argitaratu menu itxi batek arazoak dituelako.",
  },
  "set_menu.wrong_place": {
    "gl-ES": "Un menú pechado só se pode vender como parte dunha carta.",
    en: "A set menu can only be sold as part of a menu.",
    es: "Un menú solo se puede vender como parte de una carta.",
    "ca-ES": "Un menú tancat només es pot vendre com a part d’una carta.",
    "eu-ES": "Menu itxi bat karta baten barruan soilik sal daiteke.",
  },
  "node.operation_page_required": {
    "eu-ES":
      "Eragiketa honetarako konexio zifratua (HTTPS) behar da Waitron zerbitzari honen orritik.",
    en: "This operation needs an encrypted connection (HTTPS) from this box's own page.",
    es: "Esta operación necesita una conexión cifrada (HTTPS) desde la página del propio servidor.",
    "ca-ES":
      "Aquesta operació necessita una connexió xifrada (HTTPS) des de la pàgina del mateix servidor.",
    "ca-ES-valencia":
      "Esta operació necessita una connexió xifrada (HTTPS) des de la pàgina del mateix servidor.",
    "gl-ES":
      "Esta operación require unha conexión cifrada (HTTPS) desde a páxina do propio servidor.",
  },
  "authorization.not_permitted": {
    "eu-ES": "Ez duzu hori egiteko baimenik.",
    en: "You don't have permission to do that.",
    es: "No tienes permiso para hacer eso.",
    "ca-ES": "No tens permís per fer-ho.",
    "ca-ES-valencia": "No tens permís per a fer-ho.",
    "gl-ES": "Non tes permiso para facer iso.",
  },
  "authorization.inspection_only": {
    "eu-ES": "Saio honetan Zerga Agentziarentzako fakturak soilik ikus daitezke.",
    en: "This sign-in can only see Invoices for the tax office.",
    es: "Esta sesión solo puede ver Facturas para Hacienda.",
    "ca-ES": "Amb aquesta sessió només pots veure Factures per a Hisenda.",
    "ca-ES-valencia": "Amb esta sessió només pots veure Factures per a Hisenda.",
    "gl-ES": "Nesta sesión só podes ver Facturas para a Axencia Tributaria.",
  },
  "pin.too_short": {
    "eu-ES": "PINa laburregia da.",
    en: "The PIN is too short.",
    es: "El PIN es demasiado corto.",
    "ca-ES": "El PIN és massa curt.",
    "gl-ES": "O PIN é demasiado curto.",
  },
  "pin.invalid": {
    "eu-ES": "PINa ez da zuzena.",
    en: "Incorrect PIN",
    es: "PIN incorrecto",
    "ca-ES": "PIN incorrecte",
    "gl-ES": "PIN incorrecto",
  },
  "pin.throttled": {
    "eu-ES": "PIN oker gehiegi sartu dira. Saiakera gehiago aldi baterako blokeatu dira.",
    en: "Too many incorrect PINs. More attempts are temporarily blocked.",
    es: "Demasiados PIN incorrectos. Los nuevos intentos están bloqueados temporalmente.",
    "ca-ES": "Massa intents amb un PIN incorrecte. Els intents nous estan bloquejats temporalment.",
    "gl-ES": "Demasiados PIN incorrectos. Bloqueáronse temporalmente os novos intentos.",
  },
  "person.email_invalid": {
    "eu-ES": "Helbide elektroniko hori ez da baliozkoa",
    en: "That email address isn't valid",
    es: "Esa dirección de correo no es válida",
    "ca-ES": "L’adreça electrònica no és vàlida",
    "gl-ES": "Ese enderezo electrónico non é válido.",
  },
  "person.email_taken": {
    "eu-ES": "Helbide elektroniko hori dagoeneko erabiltzen da",
    en: "That email is already in use",
    es: "Ese correo ya está en uso",
    "ca-ES": "Aquesta adreça electrònica ja es fa servir",
    "ca-ES-valencia": "Esta adreça electrònica ja s’usa",
    "gl-ES": "Ese enderezo electrónico xa está en uso.",
  },
  "person.email_missing": {
    "eu-ES":
      "Erabiltzaile honek ez du helbide elektronikorik. Ezin izan zaio gonbidapenik bidali eta ez da ezer aldatu.",
    en: "This user has no email address, so no invitation can be sent and nothing was changed.",
    es: "Este usuario no tiene correo electrónico, así que no se le puede enviar una invitación y no se ha cambiado nada.",
    "ca-ES":
      "Aquest usuari no té adreça electrònica. No s’ha enviat cap invitació ni s’ha canviat res.",
    "ca-ES-valencia":
      "Este usuari no té adreça electrònica. No s’ha enviat cap invitació ni s’ha canviat res.",
    "gl-ES":
      "Non se enviou a invitación nin se gardou ningún cambio. Este usuario non ten enderezo de correo.",
  },
  "person.telephone_invalid": {
    "eu-ES":
      "Telefono-zenbakia ez da baliozkoa. Atzerriko zenbakiek + ikurra eta herrialdearen aurrezenbakia behar dituzte hasieran.",
    en: "Enter a valid phone number or leave it blank. Start foreign numbers with + and the country code.",
    es: "Introduce un teléfono válido o déjalo en blanco. Empieza los números extranjeros con + y el prefijo del país.",
    "ca-ES":
      "Introdueix un telèfon vàlid o deixa el camp en blanc. Per als números estrangers, comença amb + i el prefix del país.",
    "ca-ES-valencia":
      "Introduïx un telèfon vàlid o deixa el camp en blanc. Per als números estrangers, comença amb + i el prefix del país.",
    "gl-ES":
      "Introduce un teléfono válido ou deixa o campo en branco. Nos números estranxeiros, comeza por + e o prefixo do país.",
  },
  "person.display_name_taken": {
    "eu-ES": "Bistaratzeko izen hori dagoeneko erabiltzen da.",
    en: "That display name is already in use.",
    es: "Ese nombre visible ya está en uso.",
    "ca-ES": "Aquest nom visible ja es fa servir.",
    "ca-ES-valencia": "Este nom visible ja s’usa.",
    "gl-ES": "Ese nome visible xa está en uso.",
  },
  "role.name_required": {
    "eu-ES": "Idatzi sarbide-rol honen izena.",
    en: "Enter a name for this access role.",
    es: "Introduce un nombre para este rol de acceso.",
    "ca-ES": "Introdueix un nom per a aquest rol d’accés.",
    "ca-ES-valencia": "Introduïx un nom per a este rol d’accés.",
    "gl-ES": "Introduce un nome para este rol de acceso.",
  },
  "role.name_taken": {
    "eu-ES": "Sarbide-rol horren izena dagoeneko erabiltzen da.",
    en: "That access role name is already in use.",
    es: "Ese nombre de rol de acceso ya está en uso.",
    "ca-ES": "Aquest nom de rol d’accés ja es fa servir.",
    "ca-ES-valencia": "Este nom de rol d’accés ja s’usa.",
    "gl-ES": "Ese nome de rol de acceso xa está en uso.",
  },
  "role.permission_unknown": {
    "eu-ES": "Baimen hau ez dago erabilgarri jada.",
    en: "This permission is no longer available.",
    es: "Este permiso ya no está disponible.",
    "ca-ES": "Aquest permís ja no està disponible.",
    "ca-ES-valencia": "Este permís ja no està disponible.",
    "gl-ES": "Este permiso xa non está dispoñible.",
  },
  "role.changed": {
    "eu-ES": "Norbaitek sarbide-rol hau aldatu du editatzen ari zinela.",
    en: "Someone changed this access role while you were editing.",
    es: "Alguien cambió este rol de acceso mientras editabas.",
    "ca-ES": "Algú ha canviat aquest rol d’accés mentre l’editaves.",
    "ca-ES-valencia": "Algú ha canviat este rol d’accés mentre l’editaves.",
    "gl-ES": "Alguén cambiou este rol de acceso mentres editabas.",
  },
  "role.built_in": {
    "eu-ES":
      "Ezin dira rol integratuak ezabatu edo haien izenak aldatu. Administratzailearen baimenak finkoak dira.",
    en: "Built-in role names cannot change and built-in roles cannot be deleted. Admin's permissions are fixed.",
    es: "Los roles integrados no se pueden renombrar ni eliminar. Los permisos de Admin son fijos.",
    "ca-ES":
      "Els rols integrats no es poden reanomenar ni eliminar. Els permisos del rol Administrador són fixos.",
    "gl-ES":
      "Non se pode cambiar o nome dos roles integrados nin eliminalos. O rol de administración ten permisos fixos.",
  },
  "role.not_found": {
    "eu-ES": "Sarbide-rol hau ez dago erabilgarri jada.",
    en: "This access role is no longer available.",
    es: "Este rol de acceso ya no está disponible.",
    "ca-ES": "Aquest rol d’accés ja no està disponible.",
    "ca-ES-valencia": "Este rol d’accés ja no està disponible.",
    "gl-ES": "Este rol de acceso xa non está dispoñible.",
  },
  "role.not_permitted": {
    "eu-ES":
      "Rol bat sortzeko, aldatzeko, esleitzeko edo kentzeko, rol horren baimen guztiak behar dituzu.",
    en: "You can only create, change, give or take away a role if you hold all of its permissions.",
    es: "Solo puedes crear, cambiar, dar o quitar un rol si tienes todos sus permisos.",
    "ca-ES": "Només pots crear, canviar, assignar o retirar un rol si tens tots els seus permisos.",
    "gl-ES": "Non tes todos os permisos que concede este rol de acceso.",
  },
  "person.roles_changed": {
    "eu-ES":
      "Norbaitek pertsona honen sarbide-rolak aldatu ditu editatzen ari zinela. Zure aldaketak mantenduko dira berriro kargatu arte.",
    en: "Someone changed this person's access roles while you were editing. Your changes are kept until you reload.",
    es: "Alguien cambió los roles de acceso de esta persona mientras editabas. Tus cambios se conservan hasta que recargues.",
    "ca-ES":
      "Algú ha canviat els rols d’accés d’aquesta persona mentre els editaves. Els teus canvis es conservaran fins que tornis a carregar.",
    "ca-ES-valencia":
      "Algú ha canviat els rols d’accés d’esta persona mentre els editaves. Els teus canvis es conservaran fins que tornes a carregar.",
    "gl-ES":
      "Alguén cambiou os roles de acceso desta persoa mentres editabas. Os teus cambios consérvanse ata que volvas cargar.",
  },
  "person.holds_more": {
    "eu-ES":
      "Pertsona honek zuk ez dituzun baimenak ditu. Haren baimen guztiak dituenak soilik alda ditzake haren saioa hasteko moduak.",
    en: "This person can do things you can't, so only someone who can do everything they can may change their sign-in.",
    es: "Esta persona puede hacer cosas que tú no, así que solo alguien que pueda hacer todo lo que ella hace puede cambiar su acceso.",
    "ca-ES":
      "Aquesta persona té permisos que tu no tens. Només algú amb tots els seus permisos pot canviar-li l’accés.",
    "ca-ES-valencia":
      "Esta persona té permisos que tu no tens. Només algú amb tots els seus permisos pot canviar-li l’accés.",
    "gl-ES":
      "Non tes todos os permisos desta persoa. Non se pode cambiar o seu acceso desde esta conta.",
  },
  "person.last_admin": {
    "eu-ES":
      "Gutxienez administratzaile aktibo batek izan behar du kontrol-panelean saioa hasteko aukera.",
    en: "Keep at least one active Admin who can sign in to the dashboard.",
    es: "Mantén al menos un administrador activo que pueda entrar al panel.",
    "ca-ES": "Mantén com a mínim un administrador actiu que pugui iniciar la sessió al tauler.",
    "ca-ES-valencia":
      "Mantín com a mínim un administrador actiu que puga iniciar la sessió al tauler.",
    "gl-ES": "O panel quedaría sen unha conta activa de administración que poida iniciar sesión.",
  },
  "person.transition_invalid": {
    "eu-ES": "Kontuaren uneko egoeran ezin da ekintza hau egin.",
    en: "This action is unavailable for the account's current status.",
    es: "Esta acción no está disponible para el estado actual de la cuenta.",
    "ca-ES": "Aquesta acció no està disponible amb l’estat actual del compte.",
    "ca-ES-valencia": "Esta acció no està disponible amb l’estat actual del compte.",
    "gl-ES": "Esta acción non está dispoñible no estado actual da conta.",
  },
  "password.temporary": {
    "eu-ES": "Hau aldi baterako pasahitza da.",
    en: "This is the temporary password.",
    es: "Esta es la contraseña temporal.",
    "ca-ES": "Aquesta és la contrasenya temporal.",
    "ca-ES-valencia": "Esta és la contrasenya temporal.",
    "gl-ES": "Este é o contrasinal temporal.",
  },
  "password.too_short": {
    "eu-ES": "Pasahitza laburregia da",
    en: "The password is too short",
    es: "La contraseña es demasiado corta",
    "ca-ES": "La contrasenya és massa curta",
    "gl-ES": "O contrasinal é demasiado curto.",
  },
  "locale.unsupported": {
    "eu-ES": "Hizkuntza hori ez dago erabilgarri.",
    en: "That language isn't available.",
    es: "Ese idioma no está disponible.",
    "ca-ES": "Aquest idioma no està disponible.",
    "ca-ES-valencia": "Este idioma no està disponible.",
    "gl-ES": "Ese idioma non está dispoñible.",
  },
  "account_action.delivery_unavailable": {
    "eu-ES":
      "Waitron zerbitzari honek ezin du mezu elektronikorik bidali. Ez da aldi baterako pasahitza bidali.",
    en: "This box cannot send email. The temporary password was not sent.",
    es: "Este servidor no puede enviar correos. No se ha enviado la contraseña temporal.",
    "ca-ES": "Aquest servidor no pot enviar correus. No s’ha enviat la contrasenya temporal.",
    "ca-ES-valencia":
      "Este servidor no pot enviar correus. No s’ha enviat la contrasenya temporal.",
    "gl-ES": "Este servidor non pode enviar correos. Non se enviou o contrasinal temporal.",
  },
  "account_action.invalid": {
    "eu-ES": "Esteka hau ez da baliozkoa edo iraungi da.",
    en: "This link is invalid or has expired.",
    es: "Este enlace no es válido o ha caducado.",
    "ca-ES": "L’enllaç no és vàlid o ha caducat.",
    "gl-ES": "A ligazón non é válida ou caducou.",
  },
  "account_action.rate_limited": {
    "eu-ES": "Saiakera gehiegi egin dira. Beste saiakera batzuk aldi baterako blokeatuta daude.",
    en: "Too many attempts. More attempts are temporarily blocked.",
    es: "Demasiados intentos. Los nuevos intentos están bloqueados temporalmente.",
    "ca-ES": "Hi ha hagut massa intents. Els nous intents estan bloquejats temporalment.",
    "gl-ES": "Demasiados intentos. Os novos intentos están bloqueados temporalmente.",
  },
  "email.test_host_not_found": {
    "eu-ES": "Ez dago izen hori duen posta-zerbitzaririk.",
    "ca-ES": "No hi ha cap servidor de correu amb aquest nom.",
    "ca-ES-valencia": "No hi ha cap servidor de correu amb este nom.",
    en: "No mail server has this name.",
    es: "No hay ningún servidor de correo con este nombre.",
    "gl-ES": "Non se atopou un servidor de correo con ese nome.",
  },
  "email.test_connection_refused": {
    "eu-ES": "Posta-zerbitzariak konexioa ukatu du ataka honetan.",
    "ca-ES": "Aquest servidor de correu ha rebutjat la connexió en aquest port.",
    "ca-ES-valencia": "Este servidor de correu ha rebutjat la connexió en este port.",
    en: "This mail server refused the connection on this port.",
    es: "El servidor de correo ha rechazado la conexión en este puerto.",
    "gl-ES": "Este servidor de correo rexeitou a conexión neste porto.",
  },
  "email.test_starttls_refused": {
    "eu-ES": "Posta-zerbitzariak ez du zifratzea hasi ataka honetan.",
    "ca-ES": "Aquest servidor de correu ha rebutjat iniciar el xifratge en aquest port.",
    "ca-ES-valencia": "Este servidor de correu ha rebutjat iniciar el xifratge en este port.",
    en: "This mail server would not start encryption on this port.",
    es: "El servidor de correo no ha iniciado el cifrado en este puerto.",
    "gl-ES": "Este servidor de correo non iniciou o cifrado neste porto.",
  },
  "email.test_tls_refused": {
    "eu-ES": "Ataka hau ez da TLSrekin hasten.",
    "ca-ES": "Aquest port no inicia la connexió amb TLS.",
    "ca-ES-valencia": "Este port no inicia la connexió amb TLS.",
    en: "This port does not start with TLS.",
    es: "Este puerto no inicia la conexión con TLS.",
    "gl-ES": "Este porto non inicia a conexión con TLS.",
  },
  "email.test_certificate_untrusted": {
    "eu-ES":
      "Posta-zerbitzariaren ziurtagiria ez da fidagarria. Waitronek ez dio zure pasahitza bidaliko.",
    "ca-ES":
      "El certificat d’aquest servidor de correu no és de confiança. Waitron no hi enviarà la teva contrasenya.",
    "ca-ES-valencia":
      "El certificat d’este servidor de correu no és de confiança. Waitron no hi enviarà la teua contrasenya.",
    en: "This mail server's certificate is not trusted, so Waitron will not send it your password.",
    es: "El certificado de este servidor de correo no es de confianza, por lo que Waitron no le enviará tu contraseña.",
    "gl-ES":
      "Waitron non confía no certificado deste servidor de correo e non lle enviará o teu contrasinal.",
  },
  "email.test_login_refused": {
    "eu-ES": "Posta-zerbitzariak erabiltzaile eta pasahitz hauek baztertu ditu.",
    "ca-ES": "El servidor de correu ha rebutjat l’usuari i la contrasenya.",
    en: "The mail server refused this user and password.",
    es: "El servidor de correo ha rechazado este usuario y contraseña.",
    "gl-ES": "O servidor de correo rexeitou este usuario e contrasinal.",
  },
  "email.test_login_required": {
    "eu-ES": "Posta-zerbitzari honek erabiltzailea eta pasahitza behar ditu.",
    "ca-ES": "Aquest servidor de correu requereix usuari i contrasenya.",
    "ca-ES-valencia": "Este servidor de correu requerix usuari i contrasenya.",
    en: "This mail server needs a user and password.",
    es: "Este servidor de correo necesita un usuario y una contraseña.",
    "gl-ES": "Este servidor de correo require un usuario e un contrasinal.",
  },
  "email.test_timeout": {
    "eu-ES": "Posta-zerbitzariak ez du garaiz erantzun.",
    "ca-ES": "El servidor de correu no ha respost a temps.",
    en: "The mail server did not answer in time.",
    es: "El servidor de correo no ha respondido a tiempo.",
    "gl-ES": "O servidor de correo non respondeu a tempo.",
  },
  "email.test_refused": {
    "eu-ES": "Eragiketak huts egin du, saiatu berriro.",
    "ca-ES": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
    en: "Request unsuccessful, please try again.",
    es: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    "gl-ES": "Non se puido completar a solicitude. Téntao de novo.",
  },
  "mail.relay_refused": {
    "ca-ES": "Waitron Cloud no ha pogut acceptar aquest correu.",
    "ca-ES-valencia": "Waitron Cloud no ha pogut acceptar este correu.",
    "gl-ES": "Waitron Cloud non puido aceptar este correo.",
    en: "Waitron Cloud could not accept this email.",
    es: "Waitron Cloud no ha podido aceptar este correo.",
  },
  "mail.relay_unknown": {
    "ca-ES": "Waitron Cloud no ha pogut confirmar si s’ha enviat el correu. Encara pot arribar.",
    "gl-ES": "Waitron Cloud non puido confirmar se se enviou este correo. Aínda pode chegar.",
    en: "Waitron Cloud could not confirm whether this email was sent. It may still arrive. Request a new email if you need another link or code.",
    es: "Waitron Cloud no ha podido confirmar si se ha enviado este correo. Aún puede llegar. Solicita un correo nuevo si necesitas otro enlace o código.",
  },
  "email.settings_invalid": {
    "eu-ES": "Posta-zerbitzariaren ezarpenak ez dira baliozkoak.",
    "ca-ES": "La configuració del servidor de correu no és vàlida.",
    en: "The mail server settings are invalid.",
    es: "La configuración del servidor de correo no es válida.",
    "gl-ES": "A configuración do servidor de correo non é válida.",
  },
  "email.test_recipient_missing": {
    "eu-ES": "Zure kontuak ez du proba bidaltzeko helbide elektronikorik.",
    "ca-ES": "El teu compte no té cap adreça electrònica on enviar la prova.",
    en: "Your account has no email address to send the test to.",
    es: "Tu cuenta no tiene una dirección de correo a la que enviar la prueba.",
    "gl-ES": "A túa conta non ten un enderezo de correo ao que enviar a proba.",
  },
  "email.settings_not_allowed": {
    "eu-ES": "Ezin dituzu posta-ezarpenak aldatu erakustaldi edo prestaketa moduan.",
    "ca-ES": "No es pot canviar la configuració del correu en mode de demostració o de preparació.",
    en: "You cannot change mail settings in Demo or Prepare mode.",
    es: "No puedes cambiar el correo en modo Demo o Preparación.",
    "gl-ES": "A configuración do correo non se pode cambiar en Demostración nin en Preparación.",
  },
  "email.test_inbox_unavailable": {
    "eu-ES": "Waitron zerbitzari honek ez ditu kontuen mezuak gordetzen.",
    "ca-ES": "Aquest servidor no desa els correus dels comptes.",
    "ca-ES-valencia": "Este servidor no guarda els correus dels comptes.",
    en: "This box does not save account emails.",
    es: "Este servidor no guarda los correos de las cuentas.",
    "gl-ES": "Este servidor non garda os correos das contas.",
  },
  "email.message_not_found": {
    "eu-ES": "Mezu hau jada ez dago erabilgarri.",
    "ca-ES": "Aquest correu ja no està disponible.",
    "ca-ES-valencia": "Este correu ja no està disponible.",
    en: "This email is no longer available.",
    es: "Este correo ya no está disponible.",
    "gl-ES": "Este correo xa non está dispoñible.",
  },
  "email.retry_address_mismatch": {
    "eu-ES": "Helbidea ez dator bat huts egin duen bidalketakoarekin.",
    "ca-ES": "L’adreça no coincideix amb la de l’error de lliurament.",
    "ca-ES-valencia": "L’adreça no coincidix amb la de l’error de lliurament.",
    en: "Type the same address shown on this delivery failure.",
    es: "Escribe la misma dirección que aparece en este fallo de entrega.",
    "gl-ES": "O enderezo non coincide co que figura neste fallo de entrega.",
  },
  "email.retry_unavailable": {
    "eu-ES": "Waitron zerbitzariak ezin izan du mezua berriro bidaltzen saiatu. Ez da ezer bidali.",
    "ca-ES": "El servidor no ha pogut tornar a enviar el correu. No s’ha enviat res.",
    en: "The box could not retry this email. Nothing was sent.",
    es: "El servidor no ha podido reintentar este envío y no ha enviado nada.",
    "gl-ES": "O servidor non puido volver tentar o envío. Non se enviou nada.",
  },
  "management.request_invalid": {
    "eu-ES": "Eskaerako datu batzuk ez dira baliozkoak.",
    en: "The request contains invalid information.",
    es: "La solicitud contiene datos no válidos.",
    "ca-ES": "La sol·licitud conté dades no vàlides.",
    "gl-ES": "A solicitude contén datos non válidos.",
  },

  "device_profile.not_found": {
    "eu-ES": "Gailu-profil hori jada ez dago",
    en: "That device profile no longer exists",
    es: "Ese perfil de dispositivo ya no existe",
    "ca-ES": "Aquest perfil de dispositiu ja no existeix",
    "ca-ES-valencia": "Este perfil de dispositiu ja no existix",
    "gl-ES": "Ese perfil de dispositivo xa non existe",
  },
  "device_profile.name_taken": {
    "eu-ES": "Badago izen hori duen gailu-profil bat",
    en: "A device profile with that name already exists",
    es: "Ya existe un perfil de dispositivo con ese nombre",
    "ca-ES": "Ja hi ha un perfil de dispositiu amb aquest nom",
    "ca-ES-valencia": "Ja hi ha un perfil de dispositiu amb este nom",
    "gl-ES": "Xa hai un perfil de dispositivo con ese nome",
  },
  "device_profile.in_use": {
    "eu-ES": "Profil hau gailu bati esleituta dago oraindik.",
    en: "This profile is still assigned to a device.",
    es: "Este perfil todavía está asignado a un dispositivo.",
    "ca-ES": "Aquest perfil encara està assignat a un dispositiu.",
    "ca-ES-valencia": "Este perfil encara està assignat a un dispositiu.",
    "gl-ES": "Este perfil aínda está asignado a un dispositivo.",
  },
  "device_profile.invalid": {
    "eu-ES": "Gailu-profila ez da baliozkoa",
    en: "The device profile isn't valid",
    es: "El perfil de dispositivo no es válido",
    "ca-ES": "El perfil de dispositiu no és vàlid",
    "gl-ES": "O perfil de dispositivo non é válido",
  },
  // Client-side pseudo-codes live here, not in `t()`, so one editor banner resolves them and the
  // server's codes through the same `codeMessage` call.

  "receipt.invalid": {
    "eu-ES": "Tiketaren ezarpenak ez dira baliozkoak.",
    "ca-ES": "La configuració dels tiquets no és vàlida.",
    en: "The receipt settings aren't valid",
    es: "Los ajustes del recibo no son válidos",
    "gl-ES": "Os axustes dos tíckets non son válidos.",
  },
  "receipt.language_fixed": {
    "eu-ES": "Lokalaren eskualdeak finkatzen du tiketaren hizkuntza. Ezin da beste bat aukeratu.",
    en: "This venue's region fixes the receipt language, so another one cannot be chosen.",
    es: "La región del local fija el idioma del recibo, así que no se puede elegir otro.",
    "ca-ES": "La llengua triada no és la que el territori fixa per als tiquets.",
    "gl-ES": "O idioma escollido non é o que fixa a rexión do local para os tíckets.",
  },
  "receipt.language_orders_open": {
    "eu-ES":
      "Lokal honetan eskaera batzuk irekita daude oraindik tiketaren uneko hizkuntzan. Oraingoz ezin da hizkuntza aldatu.",
    en: "Some orders at this venue are still in progress in the current receipt language, so it cannot be changed yet.",
    es: "Algunos pedidos de este local siguen en curso en el idioma actual del tique, así que todavía no se puede cambiar.",
    "ca-ES": "No es pot canviar la llengua dels tiquets mentre hi ha comandes obertes.",
    "gl-ES":
      "Non se pode cambiar o idioma dos tíckets mentres haxa pedidos abertos no idioma actual.",
  },
  "department.name_taken": {
    "ca-ES": "Ja hi ha un departament amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un departament amb este nom.",
    en: "A department with that name already exists",
    es: "Ya existe un departamento con ese nombre",
    "gl-ES": "Xa hai un departamento con ese nome.",
    "eu-ES": "Badago dagoeneko izen hori duen sail bat.",
  },
  "zone.name_taken": {
    "ca-ES": "Ja hi ha una zona amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha una zona amb este nom.",
    en: "A zone with that name already exists",
    es: "Ya existe una zona con ese nombre",
    "gl-ES": "Xa hai unha zona con ese nome.",
    "eu-ES": "Badago dagoeneko izen hori duen eremu bat.",
  },
  "service_zone.not_found": {
    "ca-ES": "Aquesta zona ja no existeix.",
    "ca-ES-valencia": "Esta zona ja no existix.",
    en: "That zone no longer exists",
    es: "Esa zona ya no existe",
    "gl-ES": "Esa zona xa non existe.",
    "eu-ES": "Eremu hori jada ez dago.",
  },
  "department.not_found": {
    "ca-ES": "Aquest departament ja no existeix.",
    "ca-ES-valencia": "Este departament ja no existix.",
    en: "That department no longer exists",
    es: "Ese departamento ya no existe",
    "gl-ES": "Ese departamento xa non existe.",
    "eu-ES": "Sail hori jada ez dago.",
  },
  "department.booked": {
    en: "This department has bookings.",
    es: "Hay reservas en este departamento.",
    "ca-ES": "Hi ha reserves en aquest departament.",
    "ca-ES-valencia": "Hi ha reserves en este departament.",
    "gl-ES": "Hai reservas neste departamento.",
    "eu-ES": "Sail honetan erreserbak daude.",
  },
  "department.last_active": {
    "ca-ES": "No es pot eliminar l’últim departament actiu.",
    en: "This is the last active department.",
    es: "Este es el último departamento activo.",
    "gl-ES": "O local precisa polo menos un departamento.",
    "eu-ES": "Hau da aktibo dagoen azken saila.",
  },
  "zone.order_in_progress": {
    "ca-ES": "No es pot eliminar aquesta zona perquè té comandes obertes.",
    "ca-ES-valencia": "No es pot eliminar esta zona perquè té comandes obertes.",
    en: "This zone has open orders.",
    es: "Hay pedidos abiertos en esta zona.",
    "gl-ES": "Hai pedidos abertos nesta zona.",
    "eu-ES": "Eremu honetan eskaera irekiak daude.",
  },
  "zone.transfer_pending": {
    "ca-ES": "No es pot eliminar aquesta zona perquè hi ha trasllats pendents cap a la zona.",
    "ca-ES-valencia": "No es pot eliminar esta zona perquè hi ha trasllats pendents cap a la zona.",
    en: "There are pending transfers to this zone.",
    es: "Hay traslados pendientes a esta zona.",
    "gl-ES": "Hai traspasos pendentes a esta zona.",
    "eu-ES": "Eremu honetarako eskualdaketak daude egiteke.",
  },
  "zone.profile_in_use": {
    "ca-ES": "Un perfil de dispositiu encara fa servir aquesta zona de servei.",
    "ca-ES-valencia": "Un perfil de dispositiu encara utilitza esta zona de servici.",
    en: "This service zone is still used by a device profile.",
    es: "Un perfil de dispositivo sigue utilizando esta zona de servicio.",
    "gl-ES": "Un perfil de dispositivo aínda usa esta zona de servizo.",
    "eu-ES": "Gailu-profil batek zerbitzu-eremu hau erabiltzen du oraindik.",
  },
  "department.order_in_progress": {
    "ca-ES": "No es pot eliminar aquest departament perquè té comandes obertes.",
    "ca-ES-valencia": "No es pot eliminar este departament perquè té comandes obertes.",
    en: "This department has open orders.",
    es: "Hay pedidos abiertos en este departamento.",
    "gl-ES": "Hai pedidos abertos neste departamento.",
    "eu-ES": "Sail honetan eskaera irekiak daude.",
  },
  "department.transfer_pending": {
    "ca-ES": "No es pot eliminar aquest departament perquè té trasllats pendents.",
    "ca-ES-valencia": "No es pot eliminar este departament perquè té trasllats pendents.",
    en: "This department has pending transfers.",
    es: "Hay traslados pendientes en este departamento.",
    "gl-ES": "Hai traspasos pendentes neste departamento.",
    "eu-ES": "Sail honetan eskualdaketak daude egiteke.",
  },
  "department.profile_in_use": {
    "ca-ES": "No es pot eliminar aquest departament perquè un perfil de dispositiu el fa servir.",
    "ca-ES-valencia":
      "No es pot eliminar este departament perquè un perfil de dispositiu l’utilitza.",
    en: "A device profile still uses this department.",
    es: "Un perfil de dispositivo sigue usando este departamento.",
    "gl-ES": "Un perfil de dispositivo aínda usa este departamento.",
    "eu-ES": "Gailu-profil batek sail hau erabiltzen du oraindik.",
  },
  "zone.table_in_use": {
    "ca-ES": "No es pot eliminar aquesta zona perquè encara hi ha taules ocupades.",
    "ca-ES-valencia": "No es pot eliminar esta zona perquè encara hi ha taules ocupades.",
    en: "Tables in this zone still have open visits.",
    es: "Hay visitas abiertas en las mesas de esta zona.",
    "gl-ES": "Aínda hai mesas ocupadas nesta zona.",
    "eu-ES": "Eremu honetako mahai batzuetan bisitak irekita daude oraindik.",
  },
  "table.delivery_in_progress": {
    "ca-ES": "No es pot eliminar aquesta taula perquè hi ha un lliurament en curs.",
    "ca-ES-valencia": "No es pot eliminar esta taula perquè hi ha un lliurament en curs.",
    en: "A delivery to this table is in progress.",
    es: "Hay una entrega en curso a esta mesa.",
    "gl-ES": "Hai unha entrega en curso nesta mesa.",
    "eu-ES": "Mahai honetarako entrega bat abian da.",
  },
  "table.booked": {
    "ca-ES": "No es pot eliminar aquesta taula perquè té reserves.",
    "ca-ES-valencia": "No es pot eliminar esta taula perquè té reserves.",
    en: "This table has bookings.",
    es: "Esta mesa tiene reservas.",
    "gl-ES": "Esta mesa ten reservas.",
    "eu-ES": "Mahai honek erreserbak ditu.",
  },
  "zone.not_found": {
    "ca-ES": "Aquesta zona ja no existeix.",
    "ca-ES-valencia": "Esta zona ja no existix.",
    en: "That zone no longer exists.",
    es: "Esa zona ya no existe.",
    "gl-ES": "Esa zona xa non existe.",
    "eu-ES": "Eremu hori jada ez dago.",
  },
  "table.label_taken": {
    "ca-ES": "Ja hi ha una taula amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha una taula amb este nom.",
    en: "A table with that name already exists",
    es: "Ya existe una mesa con ese nombre",
    "gl-ES": "Xa hai outra mesa con ese nome.",
    "eu-ES": "Badago dagoeneko izen hori duen mahai bat.",
  },
  "table.short_name_taken": {
    "ca-ES": "Una altra taula ja té aquest nom curt.",
    "ca-ES-valencia": "Una altra taula ja té este nom curt.",
    en: "Another table already uses that short name",
    es: "Otra mesa ya usa ese nombre corto",
    "gl-ES": "Outra mesa xa usa ese nome curto.",
    "eu-ES": "Beste mahai batek izen labur hori erabiltzen du dagoeneko.",
  },
  "table.not_found": {
    "ca-ES": "Aquesta taula ja no existeix",
    "ca-ES-valencia": "Esta taula ja no existix",
    en: "That table no longer exists",
    es: "Esa mesa ya no existe",
    "gl-ES": "Esa mesa xa non existe.",
    "eu-ES": "Mahai hori jada ez dago.",
  },
  "table.fixed": {
    "ca-ES": "Aquesta taula és fixa",
    "ca-ES-valencia": "Esta taula és fixa",
    en: "That table is fixed in place",
    es: "Esa mesa está fija",
    "gl-ES": "Esa mesa é fixa.",
    "eu-ES": "Mahai hori finkoa da.",
  },
  "table.merged": {
    "ca-ES": "Aquesta taula està unida a una altra.",
    "ca-ES-valencia": "Esta taula està unida a una altra.",
    en: "That table is joined to another.",
    es: "Esa mesa está unida a otra.",
    "gl-ES": "Esa mesa está xunta con outra.",
    "eu-ES": "Mahai hori beste mahai batekin elkartuta dago.",
  },
  "table.taken_off": {
    "ca-ES": "Aquesta taula s’ha retirat del plànol d’avui.",
    "ca-ES-valencia": "Esta taula s’ha retirat del plànol de hui.",
    en: "That table is off today's plan.",
    es: "Esa mesa está quitada hoy.",
    "gl-ES": "Esa mesa está retirada do plano de hoxe.",
    "eu-ES": "Mahai hori gaurko planotik kendu da.",
  },
  "merge.seats_required": {
    "ca-ES": "Falta el nombre de places de les taules unides.",
    en: "Enter the seats for this merge",
    es: "Indica las plazas de esta unión",
    "gl-ES": "Falta o número de prazas das mesas xuntas.",
    "eu-ES": "Mahaiak elkartzeko eserleku kopurua falta da.",
  },
  "table.not_on_today_plan": {
    "ca-ES": "Aquesta taula no és al plànol d’avui",
    "ca-ES-valencia": "Esta taula no és al plànol de hui",
    en: "That table is not on today's plan",
    es: "Esa mesa no está en el plano de hoy",
    "gl-ES": "Esa mesa non está no plano de hoxe.",
    "eu-ES": "Mahai hori ez dago gaurko planoan.",
  },
  "table.delivery_pending": {
    "ca-ES": "Hi ha plats de camí cap a aquesta taula",
    "ca-ES-valencia": "Hi ha plats de camí cap a esta taula",
    en: "Food is on its way to that table",
    es: "Hay comida en camino a esa mesa",
    "gl-ES": "Hai pratos de camiño a esa mesa.",
    "eu-ES": "Janaria mahai horretara bidean da.",
  },
  "floor_plan.out_of_date": {
    "ca-ES": "Algú altre ha modificat aquest plànol.",
    "ca-ES-valencia": "Algú altre ha modificat este plànol.",
    en: "Someone else changed this floor plan.",
    es: "Otra persona ha cambiado este plano de sala.",
    "gl-ES": "Outra persoa cambiou este plano de sala.",
    "eu-ES": "Beste norbaitek aretoaren plano hau aldatu du.",
  },
  "floor_plan.table_type_required": {
    "ca-ES": "Falta el tipus de taula.",
    en: "The table has no type.",
    es: "Falta el tipo de mesa.",
    "gl-ES": "Falta o tipo de mesa.",
    "eu-ES": "Mahai mota falta da.",
  },
  "floor_plan.invalid": {
    "ca-ES": "Les dades de les taules del plànol no són vàlides.",
    en: "The floor plan has invalid table details.",
    es: "Hay datos de mesa no válidos en el plano de sala.",
    "gl-ES": "O plano de sala contén datos de mesas que non son válidos.",
    "eu-ES": "Aretoaren planoan mahaien datu batzuk ez dira baliozkoak.",
  },
  "tab.already_open": {
    "eu-ES": "Beste talde bat dago jada mahai honetan eserita.",
    "ca-ES": "Ja hi ha un altre grup assegut en aquesta taula.",
    "ca-ES-valencia": "Ja hi ha un altre grup assegut en esta taula.",
    en: "Another party is already seated at this table.",
    es: "Ya hay clientes sentados en esta mesa.",
    "gl-ES": "Xa hai comensais sentados nesta mesa.",
  },
  "table.needs_clearing": {
    "ca-ES": "Aquesta taula encara està pendent de recollir.",
    "ca-ES-valencia": "Esta taula encara està pendent d’arreplegar.",
    en: "That table still needs clearing.",
    es: "Esa mesa está por recoger.",
    "gl-ES": "Esa mesa está por recoller.",
    "eu-ES": "Mahai hori garbitu behar da oraindik.",
  },
  "table.needs_moving": {
    "ca-ES": "Aquesta taula encara està pendent de moure.",
    "ca-ES-valencia": "Esta taula encara està pendent de moure.",
    en: "That table still needs moving.",
    es: "Esa mesa está por mover.",
    "gl-ES": "Esa mesa está por mover.",
    "eu-ES": "Mahai hori mugitu behar da oraindik.",
  },
  "service_zone.mode_incompatible": {
    "ca-ES": "La zona d’aquesta taula no té servei a taula.",
    "ca-ES-valencia": "La zona d’esta taula no té servici a taula.",
    en: "That table's area has no table service. Edit the booking and choose a table in an area with table service",
    es: "La zona de esa mesa no tiene servicio de mesa. Edita la reserva y elige una mesa de una zona con servicio de mesa",
    "gl-ES": "A zona desa mesa non ten servizo de mesa.",
    "eu-ES": "Mahai horren eremuan ez dago mahai-zerbitzurik.",
  },
  "station.name_taken": {
    "ca-ES": "Ja hi ha una estació amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha una estació amb este nom.",
    en: "A station with that name already exists",
    es: "Ya existe una estación con ese nombre",
    "gl-ES": "Xa existe unha estación con ese nome",
  },
  "station.not_found": {
    "ca-ES": "Aquesta estació ja no existeix.",
    "ca-ES-valencia": "Esta estació ja no existix.",
    en: "That station no longer exists",
    es: "Esa estación ya no existe",
    "gl-ES": "Esa estación xa non existe",
  },
  "course.name_taken": {
    en: "A course with that name already exists",
    es: "Ya existe un orden de plato con ese nombre",
    "ca-ES": "Ja hi ha un ordre de plat amb aquest nom",
    "ca-ES-valencia": "Ja hi ha un ordre de plat amb este nom",
    "gl-ES": "Xa hai unha quenda de pratos con ese nome.",
    "eu-ES": "Badago izen hori duen plater-talde bat.",
  },
  "course.not_found": {
    en: "That course no longer exists",
    es: "Ese orden de plato ya no existe",
    "ca-ES": "Aquest ordre de plat ja no existeix",
    "ca-ES-valencia": "Este ordre de plat ja no existix",
    "gl-ES": "Esa quenda de pratos xa non existe.",
    "eu-ES": "Plater-talde hori jada ez dago.",
  },
  "device.not_found": {
    "eu-ES": "Gailu hori jada ez dago.",
    en: "That device no longer exists.",
    es: "Ese dispositivo ya no existe.",
    "ca-ES": "Aquest dispositiu ja no existeix.",
    "ca-ES-valencia": "Este dispositiu ja no existix.",
    "gl-ES": "Ese dispositivo xa non existe.",
  },
  "device.join_mismatch": {
    "eu-ES": "Zenbakia ez dator bat. Horregatik, parekatze-eskaera ukatu da.",
    en: "That number did not match, so the request was refused.",
    es: "Ese número no coincide, así que se rechazó la solicitud.",
    "ca-ES": "El número no coincideix i s’ha rebutjat la sol·licitud.",
    "ca-ES-valencia": "El número no coincidix i s’ha rebutjat la sol·licitud.",
    "gl-ES": "O número non coincidiu e rexeitouse a solicitude.",
  },
  "join_request.not_found": {
    "eu-ES": "Parekatze-eskaera hori ez dago jada zain.",
    en: "That request is no longer waiting.",
    es: "Esa solicitud ya no está esperando.",
    "ca-ES": "Aquesta sol·licitud ja no està pendent.",
    "ca-ES-valencia": "Esta sol·licitud ja no està pendent.",
    "gl-ES": "Esa solicitude xa non está pendente.",
  },
  "device.pairing_hold_lapsed": {
    "eu-ES":
      "Gailuek jada ezin dute leiho honetatik parekatzea eskatu. Baliteke zain zeuden gailuek berriro eskatu behar izatea.",
    en: "Devices can no longer ask to join from this dialog, and any that were waiting may have to ask again.",
    es: "Este diálogo ya no acepta dispositivos, y los que esperaban pueden tener que solicitarlo de nuevo.",
    "ca-ES":
      "Aquest diàleg ja no admet sol·licituds. Pot ser que els dispositius en espera ho hagin de tornar a demanar.",
    "ca-ES-valencia":
      "Este diàleg ja no admet sol·licituds. Pot ser que els dispositius en espera ho hagen de tornar a demanar.",
    "gl-ES":
      "Esta xanela xa non acepta solicitudes. É posible que as solicitudes pendentes caducasen.",
  },
  "join_request.claimed": {
    "eu-ES": "Beste arduradun bat gailu hau parekatzen ari da.",
    en: "Another manager is pairing this device.",
    es: "Otro responsable está emparejando este dispositivo.",
    "ca-ES": "Un altre responsable està aparellant aquest dispositiu.",
    "ca-ES-valencia": "Un altre responsable està aparellant este dispositiu.",
    "gl-ES": "Outra persoa responsable está a emparellar este dispositivo.",
  },
  // Also the answer for an id that is gone or already approved, such as a repeated submit after success.
  "join_request.unclaimed": {
    "eu-ES": "Parekatze-eskaera hau ez dago jada zure onarpenaren zain.",
    en: "This request is no longer waiting for your approval.",
    es: "Esta solicitud ya no espera tu aprobación.",
    "ca-ES": "Aquesta sol·licitud ja no espera que l’aprovis.",
    "ca-ES-valencia": "Esta sol·licitud ja no espera que l’aproves.",
    "gl-ES": "Esta solicitude xa non está pendente da túa aprobación.",
  },
  "kitchen_screen.not_allowed": {
    "eu-ES": "Gailu honen profilak ez du pantaila hori eskaintzen.",
    en: "This device's profile does not offer that screen.",
    es: "El perfil de este dispositivo no ofrece esa pantalla.",
    "ca-ES": "El perfil d’aquest dispositiu no inclou aquesta pantalla.",
    "ca-ES-valencia": "El perfil d’este dispositiu no inclou esta pantalla.",
    "gl-ES": "O perfil deste dispositivo non ofrece esa pantalla.",
  },
  "kitchen_screen.zone_not_allowed": {
    "eu-ES": "Eremu hori ez dago gailu honen profilean.",
    en: "This device's profile does not list that zone.",
    es: "El perfil de este dispositivo no incluye esa zona.",
    "ca-ES": "El perfil d’aquest dispositiu no inclou aquesta zona.",
    "ca-ES-valencia": "El perfil d’este dispositiu no inclou esta zona.",
    "gl-ES": "O perfil deste dispositivo non inclúe esa zona.",
  },
  "kitchen_screen.invalid": {
    "eu-ES": "Gailu honetako partiden pantailek erabiltzen duten zerbait jada ez dago erabilgarri.",
    en: "Something this device's station screens name is no longer available.",
    es: "Algo que nombran las pantallas de estación de este dispositivo ya no está disponible.",
    "ca-ES": "Alguna opció de les pantalles d’estació d’aquest dispositiu ja no està disponible.",
    "ca-ES-valencia":
      "Alguna opció de les pantalles d’estació d’este dispositiu ja no està disponible.",
    "gl-ES": "Algunha opción destas pantallas de estación xa non está dispoñible.",
  },
  "device.name_taken": {
    "eu-ES": "Hemengo gailu aktibo batek izen hori du dagoeneko.",
    en: "An active device here already has that name.",
    es: "Ya hay un dispositivo activo con ese nombre aquí.",
    "ca-ES": "Ja hi ha un dispositiu actiu amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un dispositiu actiu amb este nom.",
    "gl-ES": "Xa hai un dispositivo activo con ese nome.",
  },
  "device.payment_in_progress": {
    "eu-ES": "Gailu honetan ordainketa bat abian da oraindik.",
    en: "A payment on this device is still in progress.",
    es: "Hay un pago en curso en este dispositivo.",
    "ca-ES": "Hi ha un pagament en curs en aquest dispositiu.",
    "ca-ES-valencia": "Hi ha un pagament en curs en este dispositiu.",
    "gl-ES": "Hai un pagamento en curso neste dispositivo.",
  },
  "device_profile.incompatible": {
    "eu-ES": "Profil hori beste gailu mota baterako da.",
    en: "That profile is for another kind of device.",
    es: "Ese perfil es para otro tipo de dispositivo.",
    "ca-ES": "Aquest perfil és per a un altre tipus de dispositiu.",
    "ca-ES-valencia": "Este perfil és per a un altre tipus de dispositiu.",
    "gl-ES": "Ese perfil é para outro tipo de dispositivo.",
  },
  "station.not_allowed": {
    "eu-ES": "Partida hori ez dago gailu honen profilean.",
    en: "This device's profile does not list that station.",
    es: "El perfil de este dispositivo no incluye esa estación.",
    "ca-ES": "El perfil d’aquest dispositiu no inclou aquesta estació.",
    "ca-ES-valencia": "El perfil d’este dispositiu no inclou esta estació.",
    "gl-ES": "O perfil deste dispositivo non inclúe esa estación.",
  },
  "device_profile.access_invalid": {
    "eu-ES": "Profil honek erabiltzen duen zerbait jada ez dago erabilgarri.",
    en: "Something this profile uses is no longer available.",
    es: "Algo que usa este perfil ya no está disponible.",
    "ca-ES": "Alguna opció d’aquest perfil ja no està disponible.",
    "ca-ES-valencia": "Alguna opció d’este perfil ja no està disponible.",
    "gl-ES": "Algunha opción que usa este perfil xa non está dispoñible.",
  },
  "device_profile.admission_invalid": {
    "eu-ES": "Ezin izan dira profil honetan saioa hasteko aukerak gorde.",
    en: "The sign-in choices for this profile could not be saved.",
    es: "No se pudieron guardar las opciones de inicio de sesión de este perfil.",
    "ca-ES": "No s’han pogut desar les opcions d’inici de sessió d’aquest perfil.",
    "ca-ES-valencia": "No s’han pogut guardar les opcions d’inici de sessió d’este perfil.",
    "gl-ES": "Non se puideron gardar as opcións de inicio de sesión deste perfil.",
  },
  "device.equipment_held": {
    "eu-ES": "Beste gailu batek du orain ekipamendu hori.",
    en: "Another device has that equipment now.",
    es: "Otro dispositivo tiene ahora ese equipo.",
    "ca-ES": "Un altre dispositiu està fent servir aquest equip.",
    "ca-ES-valencia": "Un altre dispositiu està usant este equip.",
    "gl-ES": "Outro dispositivo ten agora ese equipamento.",
  },
  "reader.payment_in_progress": {
    "eu-ES": "Txartel-irakurgailu horretan ordainketa bat abian da.",
    en: "A payment is in progress on that card reader.",
    es: "Hay un cobro en curso en ese lector de tarjetas.",
    "ca-ES": "Hi ha un pagament en curs en aquest lector de targetes.",
    "ca-ES-valencia": "Hi ha un pagament en curs en este lector de targetes.",
    "gl-ES": "Hai un pagamento en curso nese lector de tarxetas.",
  },
  "reader.not_held": {
    "eu-ES": "Gailu honek ez du txartel-irakurgailu hori.",
    en: "This device does not have that card reader.",
    es: "Este dispositivo no tiene ese lector de tarjetas.",
    "ca-ES": "Aquest dispositiu no té aquest lector de targetes.",
    "ca-ES-valencia": "Este dispositiu no té este lector de targetes.",
    "gl-ES": "Este dispositivo non ten ese lector de tarxetas.",
  },
  "device.binding_invalid": {
    "eu-ES":
      "Profil honek ezin du inprimagailu edo txartel-irakurgailu hori erabili, edo inprimagailua edo irakurgailua desaktibatuta dago.",
    en: "This profile cannot use that printer or card reader, or it has been switched off.",
    es: "Este perfil no puede usar esa impresora o lector de tarjetas, o se ha desactivado.",
    "ca-ES":
      "Aquest perfil no pot fer servir la impressora o el lector de targetes triat, o bé s’ha desactivat.",
    "ca-ES-valencia":
      "Este perfil no pot usar la impressora o el lector de targetes triat, o bé s’ha desactivat.",
    "gl-ES":
      "Este perfil non pode usar a impresora ou o lector de tarxetas seleccionado, ou o aparello está desactivado.",
  },
  "shared.invalid_id": {
    "ca-ES": "L’identificador no és vàlid.",
    en: "That identifier isn't valid",
    es: "Ese identificador no es válido",
    "gl-ES": "Ese identificador non é válido",
  },
  "printer.invalid_config": {
    "eu-ES": "Inprimagailuaren konexio-ezarpenak ez dira baliozkoak.",
    en: "The printer's connection settings are invalid.",
    es: "Los ajustes de conexión de la impresora no son válidos.",
    "ca-ES": "La configuració de connexió de la impressora no és vàlida.",
    "gl-ES": "A configuración de conexión da impresora non é válida.",
  },
  "printer.portable_with_drawer": {
    "eu-ES": "Inprimagailu eramangarri batek ezin du diru-tiraderarik izan.",
    en: "The printer cannot be portable and have a cash drawer.",
    es: "Una impresora portátil no puede tener un cajón portamonedas.",
    "ca-ES": "Una impressora portàtil no pot tenir un calaix portamonedes.",
    "ca-ES-valencia": "Una impressora portàtil no pot tindre un calaix portamonedes.",
    "gl-ES": "Unha impresora portátil non pode ter caixón.",
  },
  "printer.not_found": {
    "eu-ES": "Inprimagailu hori jada ez dago.",
    en: "That printer no longer exists.",
    es: "Esa impresora ya no existe.",
    "ca-ES": "Aquesta impressora ja no existeix.",
    "ca-ES-valencia": "Esta impressora ja no existix.",
    "gl-ES": "Esa impresora xa non existe.",
  },
  "drawer.close_not_found": {
    "eu-ES": "Tiraderaren itxiera hau ez dago erabilgarri.",
    en: "This drawer close is unavailable.",
    es: "Este cierre de caja no está disponible.",
    "ca-ES": "Aquest tancament del calaix no està disponible.",
    "ca-ES-valencia": "Este tancament del calaix no està disponible.",
    "gl-ES": "Este peche de caixón xa non está dispoñible.",
  },
  ...billSettlementMessages,
  "working_order.not_found": {
    "eu-ES": "Ez da kontu hori aurkitu",
    en: "That bill was not found",
    es: "No se encontró esa cuenta",
    "ca-ES": "No s’ha trobat aquest compte.",
    "ca-ES-valencia": "No s’ha trobat este compte.",
    "gl-ES": "Non se atopou esa conta.",
  },
  "device.forbidden_action": {
    "eu-ES": "Gailu honen profilak ez du hori baimentzen.",
    en: "This device's profile does not allow that.",
    es: "El perfil de este dispositivo no lo permite.",
    "ca-ES": "El perfil d’aquest dispositiu no permet aquesta acció.",
    "ca-ES-valencia": "El perfil d’este dispositiu no permet esta acció.",
    "gl-ES": "O perfil deste dispositivo non permite esta acción.",
  },
  "invoice_delivery.active": {
    "eu-ES": "Faktura hau entregatzeko zain dago dagoeneko.",
    en: "This invoice is already waiting for delivery.",
    es: "Esta factura ya está pendiente de entrega.",
    "ca-ES": "Aquesta factura ja està pendent de lliurament.",
    "ca-ES-valencia": "Esta factura ja està pendent de lliurament.",
    "gl-ES": "Esta factura xa está pendente de entrega.",
  },
  "invoice_delivery.printer_invalid": {
    "eu-ES": "Inprimagailu hori ez dago erabilgarri.",
    en: "That printer is unavailable.",
    es: "Esa impresora no está disponible.",
    "ca-ES": "Aquesta impressora no està disponible.",
    "ca-ES-valencia": "Esta impressora no està disponible.",
    "gl-ES": "A impresora non está dispoñible.",
  },
  "invoice_delivery.email_unavailable": {
    "eu-ES": "Fakturak posta elektronikoz bidaltzeko zerbitzua ez dago erabilgarri.",
    en: "Invoice email is unavailable.",
    es: "No se puede enviar la factura por correo.",
    "ca-ES": "No es pot enviar la factura per correu electrònic.",
    "gl-ES": "Non se pode enviar a factura por correo.",
  },
  "sale.correction_not_admitted": {
    en: "This receipt or invoice cannot be corrected.",
    es: "Este ticket o factura no se puede corregir.",
    "ca-ES": "Aquest tiquet o factura no es pot corregir.",
    "ca-ES-valencia": "Este tiquet o factura no es pot corregir.",
    "gl-ES": "Este tícket ou factura non se pode corrixir.",
  },
  "invoice_correction.already_open": {
    en: "A correction to this receipt or invoice is already under way.",
    es: "Ya hay una corrección en curso de este ticket o factura.",
    "ca-ES": "Ja hi ha una correcció en curs d’aquest tiquet o factura.",
    "ca-ES-valencia": "Ja hi ha una correcció en curs d’este tiquet o factura.",
    "gl-ES": "Xa hai unha corrección en curso deste tícket ou factura.",
  },
  "give_back.items_missing": {
    en: "The items on this receipt or invoice are missing, so the refund cannot be recorded.",
    es: "Faltan los artículos de este ticket o factura, así que no se puede registrar la devolución.",
    "ca-ES": "Falten els articles d’aquest tiquet o factura i no es pot registrar la devolució.",
    "ca-ES-valencia":
      "Falten els articles d’este tiquet o factura i no es pot registrar la devolució.",
    "gl-ES":
      "Faltan os artigos deste tícket ou factura, polo que non se pode rexistrar a devolución.",
    "eu-ES": "Tiket edo faktura honetako elementuak falta dira eta ezin da itzulketa erregistratu.",
  },
  "sale.correction_history_unusable": {
    en: "The earlier corrections to this receipt or invoice cannot be read.",
    es: "No se pueden leer las correcciones anteriores de este ticket o factura.",
    "ca-ES": "No es poden llegir les correccions anteriors d’aquest tiquet o factura.",
    "ca-ES-valencia": "No es poden llegir les correccions anteriors d’este tiquet o factura.",
    "gl-ES": "Non se poden ler as correccións anteriores deste tícket ou factura.",
  },
  "invoice_delivery.full_invoice_required": {
    "eu-ES": "Faktura osoak bakarrik bidal daitezke horrela.",
    en: "Only a full invoice can be sent this way.",
    es: "Solo una factura completa se puede enviar así.",
    "ca-ES": "Només es pot enviar una factura completa d’aquesta manera.",
    "ca-ES-valencia": "Només es pot enviar una factura completa d’esta manera.",
    "gl-ES": "Só se pode enviar así unha factura completa.",
  },
  "invoice_delivery.not_found": {
    "eu-ES": "Ez da faktura hori aurkitu.",
    en: "That invoice was not found.",
    es: "No se encontró esa factura.",
    "ca-ES": "No s’ha trobat aquesta factura.",
    "ca-ES-valencia": "No s’ha trobat esta factura.",
    "gl-ES": "Non se atopou esa factura.",
  },
  "deferred_close.ineligible": {
    "ca-ES":
      "No es pot tancar el compte com a pagament ajornat si ja s’ha pagat, modificat o anul·lat, o si no queda res per pagar.",
    "gl-ES":
      "Non se pode pechar esta conta como pagamento aprazado porque xa se pagou, se modificou ou se anulou, ou porque non queda nada por pagar.",
    en: "This bill can't be closed as a deferred payment: it has already been paid, changed or cancelled, or owes nothing",
    es: "Esta cuenta no se puede cerrar como pago aplazado: ya se ha pagado, modificado o anulado, o no debe nada",
  },
  "deferred_close.conflict": {
    "ca-ES": "El total o les dades de facturació d’aquest compte han canviat des que l’has obert.",
    "ca-ES-valencia":
      "El total o les dades de facturació d’este compte han canviat des que l’has obert.",
    "gl-ES": "O total ou os datos de facturación desta conta cambiaron desde que a abriches.",
    en: "This bill's total or invoice details have changed since you opened it.",
    es: "El total o los datos de factura de esta cuenta han cambiado desde que la abriste.",
  },
  "submission.id_reused": {
    "gl-ES": "Esta solicitude non coincide co que se enviou antes.",
    en: "This request could not be matched to what was sent before.",
    es: "Esta petición no coincide con la que se envió antes.",
    "ca-ES": "Aquesta sol·licitud no coincideix amb la que es va enviar abans.",
    "ca-ES-valencia": "Esta sol·licitud no coincidix amb la que es va enviar abans.",
  },
  "printer.already_registered": {
    "eu-ES": "Gailu hori inprimagailu gisa erregistratuta dago dagoeneko",
    en: "That device is already registered as a printer",
    es: "Ese dispositivo ya está dado de alta como impresora",
    "ca-ES": "Aquest dispositiu ja està donat d’alta com a impressora",
    "ca-ES-valencia": "Este dispositiu ja està donat d’alta com a impressora",
    "gl-ES": "Ese dispositivo xa está rexistrado como impresora",
  },
  "printer.office_printer": {
    "eu-ES": "Hori bulegoko inprimagailua da, ez tiket-inprimagailua",
    en: "That is an office printer, not a receipt printer",
    es: "Es una impresora de oficina, no una impresora de tickets",
    "ca-ES": "Aquesta és una impressora d’oficina, no de tiquets",
    "ca-ES-valencia": "Esta és una impressora d’oficina, no de tiquets",
    "gl-ES": "Ese enderezo corresponde a unha impresora de oficina",
  },
  "page_printer.not_found": {
    "eu-ES": "Ez da bulegoko inprimagailu hori aurkitu.",
    en: "That office printer wasn't found.",
    es: "No se encontró esa impresora de oficina.",
    "ca-ES": "No s’ha trobat la impressora d’oficina",
    "gl-ES": "Non se atopou esa impresora de oficina.",
  },
  "page_printer.not_printable": {
    "eu-ES": "Inprimagailu horrek ezin ditu Waitronen fakturak inprimatu",
    en: "That printer can't print Waitron's invoices",
    es: "Esa impresora no puede imprimir las facturas de Waitron",
    "ca-ES": "Aquesta impressora no pot imprimir les factures de Waitron",
    "ca-ES-valencia": "Esta impressora no pot imprimir les factures de Waitron",
    "gl-ES": "Esa impresora non pode imprimir as facturas de Waitron",
  },
  "page_printer.no_agent": {
    "eu-ES": "Inprimagailu horrek ez du inprimatze-agenterik.",
    en: "That printer has no print agent.",
    es: "Esa impresora no tiene agente de impresión.",
    "ca-ES": "Aquesta impressora no té cap agent d’impressió",
    "ca-ES-valencia": "Esta impressora no té cap agent d’impressió",
    "gl-ES": "Esa impresora non ten axente de impresión.",
  },
  "print_job.sale_payload_expired": {
    "eu-ES":
      "Gordetako inprimatze-datuak astebete igaro ondoren ezabatzen dira. Jada ezin da tiket edo faktura hau hemen berriro inprimatu.",
    en: "Saved print data is removed after a week. This receipt or invoice can no longer be reprinted here.",
    es: "Los datos de impresión guardados se eliminan al cabo de una semana. Este recibo o factura ya no se puede reimprimir desde aquí.",
    "ca-ES":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. El document ja no es pot tornar a imprimir des d’aquí.",
    "ca-ES-valencia":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. El document ja no es pot tornar a imprimir des d’ací.",
    "gl-ES":
      "Os datos de impresión bórranse ao cabo dunha semana. Este tícket ou factura xa non se pode volver imprimir desde aquí.",
  },
  "print_job.payload_expired": {
    "eu-ES":
      "Gordetako inprimatze-datuak astebete igaro ondoren ezabatzen dira. Jada ezin da dokumentu hau berriro inprimatu. Partidetako tiketei, itzulketa-tiketei, ordainagiriei eta txostenei ere aplikatzen zaie muga hori.",
    en: "Saved print data is removed after a week. This printout can no longer be reprinted, including station tickets, refund receipts, payment slips and reports.",
    es: "Los datos de impresión guardados se eliminan al cabo de una semana. Ya no se puede reimprimir este documento, incluidos los comandas de estación, recibos de devolución, comprobantes de pago e informes.",
    "ca-ES":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. Aquest document ja no es pot tornar a imprimir.",
    "ca-ES-valencia":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. Este document ja no es pot tornar a imprimir.",
    "gl-ES":
      "Os datos de impresión bórranse ao cabo dunha semana. Este documento xa non se pode volver imprimir.",
  },
  "print_job.not_resendable": {
    "eu-ES": "Lan hori inprimatzeko edo automatikoki berriro saiatzeko zain dago oraindik",
    en: "That job is still waiting to print or retry automatically",
    es: "Ese trabajo sigue pendiente de impresión o reintento automático",
    "ca-ES": "Aquest treball encara està pendent d’impressió o de reintent automàtic",
    "ca-ES-valencia": "Este treball encara està pendent d’impressió o de reintent automàtic",
    "gl-ES": "O traballo aínda está pendente de impresión ou dun reintento automático",
  },
  "print_job.own_printer_only": {
    "eu-ES": "Dokumentu hau jatorrizko inprimagailuan bakarrik inprima daiteke berriro.",
    en: "This printout can only be reprinted on its own printer.",
    es: "Esta impresión solo se puede reimprimir en su propia impresora.",
    "ca-ES": "Aquest document només es pot tornar a imprimir a la impressora original.",
    "ca-ES-valencia": "Este document només es pot tornar a imprimir a la impressora original.",
    "gl-ES": "Este documento só se pode volver imprimir na súa impresora.",
  },
  "print_job.printer_unsuitable": {
    "eu-ES":
      "Inprimagailu hori desaktibatuta edo ezabatuta dago, edo estuegia da dokumentu honetarako.",
    en: "That printer is disabled, deleted or narrower than this printout.",
    es: "Esa impresora está deshabilitada, eliminada o es más estrecha que esta impresión.",
    "ca-ES":
      "Aquesta impressora està desactivada, s’ha eliminat o és massa estreta per al document.",
    "ca-ES-valencia":
      "Esta impressora està desactivada, s’ha eliminat o és massa estreta per al document.",
    "gl-ES": "A impresora está desactivada, eliminada ou é máis estreita ca o documento.",
  },
  "print_job.not_found": {
    "eu-ES": "Inprimatze-lan hori jada ez dago",
    en: "That print job no longer exists",
    es: "Ese trabajo de impresión ya no existe",
    "ca-ES": "Aquest treball d’impressió ja no existeix",
    "ca-ES-valencia": "Este treball d’impressió ja no existix",
    "gl-ES": "Ese traballo de impresión xa non existe",
  },
  "agent.not_found": {
    "eu-ES": "Inprimatze-agente hori jada ez dago.",
    en: "That print agent no longer exists.",
    es: "Ese agente de impresión ya no existe.",
    "ca-ES": "Aquest agent d’impressió ja no existeix.",
    "ca-ES-valencia": "Este agent d’impressió ja no existix.",
    "gl-ES": "Ese axente de impresión xa non existe.",
  },
  "allergen.kinds_required": {
    en: "Choose which cereals",
    es: "Elige los cereales",
    "ca-ES": "Cal indicar quins cereals conté.",
    "gl-ES": "Falta indicar que cereais contén.",
    "eu-ES": "Zereal motak falta dira.",
  },
  "allergen.invalid_kind": {
    en: "Choose a valid cereal or nut",
    es: "Elige un cereal o fruto de cáscara válido",
    "ca-ES": "El cereal o la fruita de closca no és vàlid.",
    "gl-ES": "O cereal ou o froito de casca non é válido.",
    "eu-ES": "Zereala edo oskoldun fruitu lehorra ez da baliozkoa.",
  },
  "allergen.invalid_code": {
    en: "That allergen isn't valid",
    es: "Ese alérgeno no es válido",
    "ca-ES": "Aquest al·lergen no és vàlid.",
    "ca-ES-valencia": "Este al·lergen no és vàlid.",
    "gl-ES": "Este alérxeno non é válido.",
    "eu-ES": "Alergeno hori ez da baliozkoa.",
  },
  // `options.label_required` and `extras.limit_exceeded` are deliberately absent: only the order
  // path's selection validators throw them, never a management route.
  "options.invalid": {
    en: "This options list has invalid details.",
    es: "La lista de opciones tiene datos no válidos.",
    "ca-ES": "La llista d’opcions conté dades no vàlides.",
    "gl-ES": "A lista de opcións contén datos que non son válidos.",
    "eu-ES": "Aukera-zerrenda honetako datu batzuk ez dira baliozkoak.",
  },
  "options.not_found": {
    en: "This options list no longer exists.",
    es: "Esta lista de opciones ya no existe.",
    "ca-ES": "Aquesta llista d’opcions ja no existeix.",
    "ca-ES-valencia": "Esta llista d’opcions ja no existix.",
    "gl-ES": "Esta lista de opcións xa non existe.",
    "eu-ES": "Aukera-zerrenda hau jada ez dago.",
  },
  "options.translation_required": {
    en: "Enter the customer-facing name in the main language.",
    es: "Introduce el nombre para el cliente en el idioma principal.",
    "ca-ES": "Hi falta el nom per als clients en l’idioma principal.",
    "gl-ES": "Falta o nome para a clientela no idioma principal.",
    "eu-ES": "Bezeroentzako izena falta da hizkuntza nagusian.",
  },
  "extras.invalid": {
    en: "This extras list has invalid details.",
    es: "La lista de extras tiene datos no válidos.",
    "ca-ES": "La llista d’extres conté dades no vàlides.",
    "gl-ES": "A lista de extras contén datos que non son válidos.",
    "eu-ES": "Gehigarri-zerrenda honetako datu batzuk ez dira baliozkoak.",
  },
  "extras.not_found": {
    en: "This extras list no longer exists.",
    es: "Esta lista de extras ya no existe.",
    "ca-ES": "Aquesta llista d’extres ja no existeix.",
    "ca-ES-valencia": "Esta llista d’extres ja no existix.",
    "gl-ES": "Esta lista de extras xa non existe.",
    "eu-ES": "Gehigarri-zerrenda hau jada ez dago.",
  },
  "extras.translation_required": {
    en: "Enter the customer-facing name in the main language.",
    es: "Introduce el nombre para el cliente en el idioma principal.",
    "ca-ES": "Hi falta el nom per als clients en l’idioma principal.",
    "gl-ES": "Falta o nome para a clientela no idioma principal.",
    "eu-ES": "Bezeroentzako izena falta da hizkuntza nagusian.",
  },
  "extras.product_has_variants": {
    en: "This product has active variants, so it can't be offered as an extra.",
    es: "Este producto tiene variantes activas, así que no se puede ofrecer como extra.",
    "ca-ES": "Aquest producte té variants actives i no es pot oferir com a extra.",
    "ca-ES-valencia": "Este producte té variants actives i no es pot oferir com a extra.",
    "gl-ES": "Este produto ten variantes activas e non se pode ofrecer como extra.",
    "eu-ES": "Produktu honek aldaera aktiboak ditu eta ezin da gehigarri gisa eskaini.",
  },
  "product.deleted": {
    en: "This product was deleted and can no longer be changed.",
    es: "Este producto se eliminó y ya no se puede modificar.",
    "ca-ES": "Aquest producte s’ha eliminat i ja no es pot canviar.",
    "ca-ES-valencia": "Este producte s’ha eliminat i ja no es pot canviar.",
    "gl-ES": "Eliminouse este produto e xa non se pode modificar.",
    "eu-ES": "Produktu hau ezabatu da eta jada ezin da aldatu.",
  },
  "product.on_live_menu": {
    en: "It is on a live or scheduled menu.",
    es: "Está en una carta publicada o programada.",
    "ca-ES": "És en una carta publicada o programada.",
    "ca-ES-valencia": "Està en una carta publicada o programada.",
    "gl-ES": "Está nunha carta publicada ou programada.",
    "eu-ES": "Argitaratuta edo programatuta dagoen karta batean dago.",
  },
  "product.name_taken": {
    en: "Another active product or variant already has this name.",
    es: "Ya hay otro producto o variante activo con este nombre.",
    "ca-ES": "Ja hi ha un altre producte o variant actius amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un altre producte o variant actius amb este nom.",
    "gl-ES": "Xa hai un produto ou unha variante en activo con este nome.",
    "eu-ES": "Beste produktu edo aldaera aktibo batek izen hau du dagoeneko.",
  },
  "product.not_found": {
    en: "This product no longer exists.",
    es: "Este producto ya no existe.",
    "ca-ES": "Aquest producte ja no existeix.",
    "ca-ES-valencia": "Este producte ja no existix.",
    "gl-ES": "Este produto xa non existe.",
    "eu-ES": "Produktu hau jada ez dago.",
  },
  "product.variant_not_found": {
    en: "This variant can no longer be used here.",
    es: "Esta variante ya no se puede usar aquí.",
    "ca-ES": "Aquesta variant ja no es pot fer servir aquí.",
    "ca-ES-valencia": "Esta variant ja no es pot usar ací.",
    "gl-ES": "Esta variante xa non se pode usar aquí.",
    "eu-ES": "Aldaera hau jada ezin da hemen erabili.",
  },
  // `codeMessage` names the rate when the refusal carries one.
  "product.takeaway_vat_changed": {
    en: "Its takeaway VAT changed while you were editing.",
    es: "Su IVA para llevar cambió mientras lo editabas.",
    "ca-ES": "L’IVA per emportar ha canviat mentre editaves el producte.",
    "ca-ES-valencia": "L’IVA per a emportar ha canviat mentres editaves el producte.",
    "gl-ES": "O IVE para levar cambiou mentres editabas o produto.",
    "eu-ES": "Editatzen ari zinela eramateko BEZa aldatu da.",
  },
  // `codeMessage` words the `started` reason.
  "product.takeaway_vat_change_gone": {
    en: "The takeaway VAT for that day changed meanwhile.",
    es: "El IVA para llevar de ese día ha cambiado mientras tanto.",
    "ca-ES": "L’IVA per emportar d’aquell dia ha canviat mentrestant.",
    "ca-ES-valencia": "L’IVA per a emportar d’aquell dia ha canviat mentrestant.",
    "gl-ES": "O IVE para levar dese día cambiou mentres tanto.",
    "eu-ES": "Bitartean, egun horretako eramateko BEZa aldatu da.",
  },
  // `codeMessage` words each reason the refusal carries.
  "product.takeaway_vat_history": {
    en: "This variant keeps a takeaway VAT rate of its own.",
    es: "Esta variante conserva un IVA para llevar propio.",
    "ca-ES": "Aquesta variant conserva un IVA per emportar propi.",
    "ca-ES-valencia": "Esta variant conserva un IVA per a emportar propi.",
    "gl-ES": "Esta variante conserva un tipo de IVE propio para levar.",
    "eu-ES": "Aldaera honek berezko BEZ-tasa mantentzen du eramateko.",
  },
  // The screen shows the names of the lists after this sentence.
  "product.offered_as_extra": {
    en: "A product offered as an extra can't have active variants. It appears on these extras lists:",
    es: "Un producto que se ofrece como extra no puede tener variantes activas. Aparece en estas listas de extras:",
    "ca-ES":
      "Un producte que s’ofereix com a extra no pot tenir variants actives. Llistes d’extres on apareix:",
    "ca-ES-valencia":
      "Un producte que s’oferix com a extra no pot tindre variants actives. Llistes d’extres on apareix:",
    "gl-ES":
      "Un produto que se ofrece como extra non pode ter variantes activas. Aparece nestas listas de extras:",
    "eu-ES":
      "Gehigarri gisa eskaintzen den produktuak ezin du aldaera aktiborik izan. Gehigarri-zerrenda hauetan agertzen da:",
  },
  "media.read_failed": {
    en: "The image couldn't be read",
    es: "No se pudo leer la imagen",
    "ca-ES": "No s’ha pogut llegir la imatge",
    "gl-ES": "Non se puido ler a imaxe.",
    "eu-ES": "Ezin izan da irudia irakurri.",
  },
  "media.unsupported_type": {
    en: "That image type isn't supported",
    es: "Ese tipo de imagen no es compatible",
    "ca-ES": "El tipus d’imatge no és compatible",
    "gl-ES": "Este tipo de imaxe non é compatible.",
    "eu-ES": "Irudi mota hori ez da onartzen.",
  },
  "roster.draft_exists": {
    "eu-ES": "Aste horretarako zirriborro bat badago jada.",
    "ca-ES": "Ja hi ha un esborrany per a aquesta setmana.",
    "ca-ES-valencia": "Ja hi ha un esborrany per a esta setmana.",
    en: "A draft already exists for that week",
    es: "Ya existe un borrador para esa semana",
    "gl-ES": "Xa hai un borrador para esa semana.",
  },
  "roster.not_draft": {
    "eu-ES": "Aste hori argitaratuta dago jada.",
    "ca-ES": "L’horari d’aquesta setmana ja està publicat.",
    "ca-ES-valencia": "L’horari d’esta setmana ja està publicat.",
    en: "That week is already published",
    es: "Esa semana ya está publicada",
    "gl-ES": "Esa semana xa está publicada.",
  },
  "roster.not_found": {
    "eu-ES": "Ezin izan da txanden egutegi hori aurkitu.",
    "ca-ES": "No s’ha trobat l’horari.",
    en: "That roster could not be found",
    es: "No se ha encontrado ese cuadrante",
    "gl-ES": "Non se atopou ese cadro de quendas.",
  },
  "roster.already_published": {
    "eu-ES": "Txanden egutegi hori argitaratuta dago jada.",
    "ca-ES": "Aquest horari ja està publicat.",
    "ca-ES-valencia": "Este horari ja està publicat.",
    en: "That roster is already published",
    es: "Ese cuadrante ya está publicado",
    "gl-ES": "Ese cadro de quendas xa está publicado.",
  },
  "roster.period_already_published": {
    "eu-ES": "Aste horren beste bertsio bat argitaratu berri da.",
    "ca-ES": "S’acaba de publicar una altra versió de l’horari d’aquesta setmana.",
    "ca-ES-valencia": "S’acaba de publicar una altra versió de l’horari d’esta setmana.",
    en: "Another version of that week was just published",
    es: "Se acaba de publicar otra versión de esa semana",
    "gl-ES": "Acaba de publicarse outra versión desa semana.",
  },
  "shift.not_found": {
    "eu-ES": "Ezin izan da txanda hori aurkitu.",
    "ca-ES": "No s’ha trobat aquest torn.",
    "ca-ES-valencia": "No s’ha trobat este torn.",
    en: "That shift could not be found",
    es: "No se ha encontrado ese turno",
    "gl-ES": "Non se atopou esa quenda.",
  },
  "shift.invalid": {
    "eu-ES": "Txandaren orduak ez dira baliozkoak.",
    "ca-ES": "Les hores del torn no són vàlides.",
    en: "The shift times are invalid.",
    es: "Las horas del turno no son válidas.",
    "gl-ES": "As horas da quenda non son válidas.",
  },
  "convenio.not_found": {
    "eu-ES": "Lokaleko lanaldi-arauak konfiguratu gabe daude.",
    "ca-ES": "El local no té configurades les normes de jornada laboral.",
    en: "The venue’s working-time rules have not been set up.",
    es: "Las reglas de jornada del local no están configuradas.",
    "gl-ES": "As normas da xornada laboral deste local aínda non están configuradas.",
  },
  "swap.started": {
    "eu-ES": "Txanda hau hasi da.",
    "ca-ES": "Aquest torn ja ha començat.",
    "ca-ES-valencia": "Este torn ja ha començat.",
    en: "This shift has started.",
    es: "Este turno ya ha empezado.",
    "gl-ES": "Esta quenda xa comezou.",
  },
  "swap.on_leave": {
    "eu-ES": "Pertsona honek lanetik kanpoko egun bat onartuta du egun horretan.",
    "ca-ES": "Aquesta persona té una absència aprovada aquell dia.",
    "ca-ES-valencia": "Esta persona té una absència aprovada eixe dia.",
    en: "This person has approved time off that day.",
    es: "Esta persona tiene una ausencia aprobada ese día.",
    "gl-ES": "Esta persoa ten unha ausencia aprobada ese día.",
  },
  "swap.suspended": {
    "eu-ES": "Pertsona honen kontua desgaituta dago.",
    "ca-ES": "El compte d’aquesta persona està desactivat.",
    "ca-ES-valencia": "El compte d’esta persona està desactivat.",
    en: "This person's account is disabled.",
    es: "La cuenta de esta persona está deshabilitada.",
    "gl-ES": "A conta desta persoa está desactivada.",
  },
  "swap.not_found": {
    "eu-ES": "Txanda-truke hau jada ez dago erabilgarri.",
    "ca-ES": "Aquest canvi de torn ja no està disponible.",
    "ca-ES-valencia": "Este canvi de torn ja no està disponible.",
    en: "This swap is no longer available.",
    es: "Este cambio de turno ya no está disponible.",
    "gl-ES": "Este cambio de quenda xa non está dispoñible.",
  },
  "swap.not_decidable": {
    "eu-ES": "Jada ezin da truke horri buruzko erabakirik hartu.",
    "ca-ES": "Ja no es pot decidir sobre aquest canvi de torn.",
    "ca-ES-valencia": "Ja no es pot decidir sobre este canvi de torn.",
    en: "That swap can no longer be decided.",
    es: "Ese cambio de turno ya no se puede decidir.",
    "gl-ES": "Xa non se pode decidir sobre ese cambio de quenda.",
  },
  "swap.not_permitted": {
    "eu-ES":
      "Zure txandak bakarrik eskain ditzakezu eta zuri eskainitako trukeak bakarrik onar ditzakezu.",
    "ca-ES": "Només pots oferir els teus torns i acceptar els canvis que t’han ofert.",
    "ca-ES-valencia": "Només pots oferir els teus torns i acceptar els canvis que t’han oferit.",
    en: "You can only offer your own shifts, and accept only swaps offered to you",
    es: "Solo puedes ofrecer tus propios turnos y aceptar los cambios que te ofrezcan",
    "gl-ES": "Só podes ofrecer as túas quendas e aceptar os cambios que che ofrezan.",
  },
  "swap.return_shift_not_owned": {
    "eu-ES": "Trukean eskainitako txanda ez da lankide horrena.",
    "ca-ES": "El torn que s’ofereix a canvi no és d’aquest company o companya.",
    "ca-ES-valencia": "El torn que s’oferix a canvi no és d’este company o companya.",
    en: "The shift offered in return is not that colleague's. Choose one of their shifts",
    es: "El turno ofrecido a cambio no es de ese compañero. Elige uno de sus turnos",
    "gl-ES": "A quenda ofrecida a cambio non pertence a esa persoa.",
  },
  "swap.shift_unavailable": {
    "eu-ES": "Txanda honen ordutegia aldatzen ari dira.",
    "ca-ES": "S’està modificant l’horari d’aquest torn.",
    "ca-ES-valencia": "S’està modificant l’horari d’este torn.",
    en: "The rota for this shift is being changed.",
    es: "El cuadrante de este turno se está modificando.",
    "gl-ES": "O cadro desta quenda está a cambiar.",
  },
  "swap.not_acceptable": {
    "eu-ES": "Truke hori jada ezin da onartu.",
    "ca-ES": "Aquest canvi de torn ja no es pot acceptar.",
    "ca-ES-valencia": "Este canvi de torn ja no es pot acceptar.",
    en: "That swap can no longer be accepted.",
    es: "Ese cambio de turno ya no se puede aceptar.",
    "gl-ES": "Xa non se pode aceptar ese cambio de quenda.",
  },
  "absence.shifts_changed": {
    en: "The shifts on these days have changed.",
    es: "Los turnos de estos días han cambiado.",
    "ca-ES": "Els torns d’aquests dies han canviat.",
    "ca-ES-valencia": "Els torns d’estos dies han canviat.",
    "gl-ES": "As quendas destes días cambiaron.",
    "eu-ES": "Egun hauetako txandak aldatu dira.",
  },
  "absence.not_found": {
    "eu-ES": "Ezin izan da lanetik kanpoko egun horien eskaera aurkitu.",
    "ca-ES": "No s’ha trobat l’absència.",
    en: "That absence could not be found",
    es: "No se ha encontrado esa ausencia",
    "gl-ES": "Non se atopou esa ausencia.",
  },
  "absence.overlaps": {
    "eu-ES": "Dagoeneko badituzu lanetik kanpoko egunak data horietan.",
    "ca-ES": "Aquesta absència se solapa amb una altra que ja tens.",
    "ca-ES-valencia": "Esta absència se solapa amb una altra que ja tens.",
    en: "That time off overlaps time off you already have",
    es: "Esa ausencia se solapa con otra que ya tienes",
    "gl-ES": "Esa ausencia coincide con outra que xa tes.",
  },
  "absence.invalid": {
    "eu-ES": "Lanetik kanpoko egunen datak ez dira baliozkoak.",
    "ca-ES": "Les dates de l’absència no són vàlides.",
    en: "The time-off dates are invalid.",
    es: "Las fechas de la ausencia no son válidas.",
    "gl-ES": "As datas da ausencia non son válidas.",
  },
  "purchase.not_found": {
    "eu-ES": "Ezin izan da erosketa-faktura hori aurkitu.",
    "ca-ES": "No s’ha trobat la factura de compra.",
    en: "That purchase invoice could not be found.",
    es: "No se ha encontrado esa factura recibida.",
    "gl-ES": "Non se atopou esa factura recibida.",
  },
  "purchase.duplicate": {
    "eu-ES": "Hornitzailearen faktura hori erregistratuta dago dagoeneko",
    "ca-ES": "Aquesta factura del proveïdor ja està registrada.",
    "ca-ES-valencia": "Esta factura del proveïdor ja està registrada.",
    en: "That supplier invoice is already recorded",
    es: "Esa factura del proveedor ya está registrada",
    "gl-ES": "Esa factura do provedor xa está rexistrada",
  },
  "purchase.invalid": {
    "eu-ES": "Erosketaren zenbatekoak edo BEZaren banaketa ez dira baliozkoak.",
    "ca-ES": "Els imports de la compra o el desglossament de l’IVA no són vàlids.",
    en: "The purchase amounts or VAT breakdown are invalid.",
    es: "Los importes o el desglose de IVA de la compra no son válidos.",
    "gl-ES": "Os importes ou a desagregación do IVE da compra non son válidos.",
  },
  "shared.invalid_decimal": {
    "ca-ES": "El valor no és vàlid.",
    "gl-ES": "O valor non é válido.",
    en: "The value is invalid.",
    es: "El valor no es válido.",
  },
  "shared.decimal_overflow": {
    "ca-ES": "L’import és massa alt.",
    "gl-ES": "Ese importe é demasiado grande.",
    en: "That amount is too large",
    es: "Ese importe es demasiado grande",
  },
  "purchase.lines_required": {
    "eu-ES": "Gutxienez BEZaren lerro bat behar da",
    "ca-ES": "Cal almenys una línia d’IVA.",
    en: "Add at least one VAT line",
    es: "Añade al menos una línea de IVA",
    "gl-ES": "A factura precisa polo menos unha liña de IVE",
  },
  "backup.not_primary": {
    "eu-ES": "Lokaleko Waitron zerbitzari nagusiak soilik kudea ditzake segurtasun-kopiak.",
    en: "Only the venue’s main box can manage backups.",
    es: "Solo el servidor principal del local puede gestionar las copias de seguridad.",
    "ca-ES": "Només el servidor principal del local pot gestionar les còpies de seguretat.",
    "ca-ES-valencia":
      "Només el servidor principal del local pot gestionar les còpies de seguretat.",
    "gl-ES": "Só o servidor principal do local pode xestionar as copias de seguridade.",
  },
  "backup.download_missing": {
    "eu-ES": "Fitxategi hau jada ez dago Waitron zerbitzarian.",
    en: "This file is no longer on the box.",
    es: "Este archivo ya no está en el servidor.",
    "ca-ES": "Aquest fitxer ja no és al servidor.",
    "ca-ES-valencia": "Este fitxer ja no està en el servidor.",
    "gl-ES": "Este ficheiro xa non está no servidor.",
  },
  "backup.recovery_key_too_short": {
    "eu-ES": "Waitron zerbitzari honen segurtasun-kopien gakoa laburregia da.",
    en: "The backup key this box holds is too short.",
    es: "La clave de las copias que tiene este servidor es demasiado corta.",
    "ca-ES": "La clau de les còpies d’aquest servidor és massa curta.",
    "ca-ES-valencia": "La clau de les còpies d’este servidor és massa curta.",
    "gl-ES": "A chave das copias de seguridade deste servidor é demasiado curta.",
  },
  "backup.recovery_key_missing": {
    "eu-ES": "Waitron zerbitzari honek ez du segurtasun-kopien gakorik.",
    en: "This box holds no backup key.",
    es: "Este servidor no tiene clave de las copias.",
    "ca-ES": "El servidor no té cap clau de les còpies.",
    "ca-ES-valencia": "El servidor no té cap clau de les còpies.",
    "gl-ES": "Este servidor non ten chave das copias de seguridade.",
  },
  "backup.key_number_unknown": {
    "eu-ES":
      "Waitron zerbitzariak ezin du segurtasun-kopien gakoaren zenbakia irakurri. Aldatuz gero, kendutako zerbitzari batek oraindik duen gakoa sor liteke. Ez da ezer aldatu.",
    en: "This box cannot read the number of its backup key. Changing it could make a key that a removed box still holds, so nothing was changed.",
    es: "Este servidor no puede leer el número de la clave de las copias. Cambiarla podría crear una clave que aún tiene un servidor retirado, así que no se ha cambiado nada.",
    "ca-ES":
      "Aquest servidor no pot llegir el número de la clau de les còpies. Canviar-la podria crear una clau que encara té un servidor retirat, de manera que no s’ha canviat res.",
    "ca-ES-valencia":
      "Este servidor no pot llegir el número de la clau de les còpies. Canviar-la podria crear una clau que encara té un servidor retirat, de manera que no s’ha canviat res.",
    "gl-ES":
      "O servidor non puido ler o número da súa chave de copia de seguridade. Cambiala podería crear unha chave que aínda conserva un servidor retirado. Non se cambiou nada.",
  },
  "promotion.break_glass_invalid": {
    "ca-ES": "Aquesta no és la clau mestra actual.",
    "ca-ES-valencia": "Esta no és la clau mestra actual.",
    "gl-ES": "Esa non é a chave mestra actual.",
    en: "That is not the current master key.",
    es: "Esa no es la clave maestra actual.",
  },
  "backup.destinations_invalid": {
    "eu-ES": "Segurtasun-kopiaren helmuga ez da baliozkoa.",
    en: "The backup destination is invalid.",
    es: "El destino de la copia de seguridad no es válido.",
    "ca-ES": "La destinació de les còpies de seguretat no és vàlida.",
    "gl-ES": "O destino das copias de seguridade non é válido.",
  },
  "backup.cloud_needs_daily": {
    "eu-ES": "Waitron Cloudek zerbitzariak egunero segurtasun-kopia bat egitea behar du.",
    en: "Waitron Cloud needs the box to back up every day.",
    es: "Waitron Cloud necesita que el servidor haga una copia de seguridad cada día.",
    "ca-ES": "Waitron Cloud necessita que el servidor faci una còpia de seguretat cada dia.",
    "gl-ES": "Waitron Cloud precisa que o servidor faga unha copia de seguridade cada día.",
  },
  "backup.cloud_unavailable": {
    "eu-ES":
      "Waitron Cloudeko segurtasun-kopiak oraindik ez daude erabilgarri Waitron zerbitzari honetan.",
    en: "Waitron Cloud backups are not available on this box yet.",
    es: "Las copias en Waitron Cloud aún no están disponibles en este servidor.",
    "ca-ES":
      "Les còpies de seguretat a Waitron Cloud encara no estan disponibles en aquest servidor.",
    "ca-ES-valencia":
      "Les còpies de seguretat en Waitron Cloud encara no estan disponibles en este servidor.",
    "gl-ES": "As copias de seguridade de Waitron Cloud aínda non están dispoñibles neste servidor.",
  },
  "backup.request_invalid": {
    "eu-ES": "Segurtasun-kopien ezarpenak ez dira baliozkoak.",
    en: "The backup settings are invalid.",
    es: "Los ajustes de la copia de seguridad no son válidos.",
    "ca-ES": "Els ajustos de les còpies de seguretat no són vàlids.",
    "gl-ES": "A configuración das copias de seguridade non é válida.",
  },
  "backup.effective_mismatch": {
    "eu-ES":
      "Waitron zerbitzariak ezin izan du egiaztatu segurtasun-kopiek zein gako erabiltzen duten. Kargatutako gakoa eta gordetakoa desberdinak dira.",
    en: "The box could not confirm which backup key its backups use. The key it loaded differs from the one it has saved.",
    es: "El servidor no ha podido confirmar qué clave usan sus copias. La clave que ha cargado es distinta de la que tiene guardada.",
    "ca-ES":
      "El servidor no ha pogut confirmar quina clau fan servir les còpies. La clau que ha carregat és diferent de la que té desada.",
    "ca-ES-valencia":
      "El servidor no ha pogut confirmar quina clau fan servir les còpies. La clau que ha carregat és diferent de la que té guardada.",
    "gl-ES":
      "O servidor non puido confirmar que chave usan as copias de seguridade. A chave que cargou non coincide coa que ten gardada.",
  },
  "backup.not_enabled": {
    "eu-ES": "Ezin izan da segurtasun-kopia hasi Waitron zerbitzariaren oraingo egoeran.",
    en: "A backup could not start in the box’s current state.",
    es: "No se ha podido iniciar una copia con el estado actual del servidor.",
    "ca-ES": "No s’ha pogut iniciar una còpia amb l’estat actual del servidor.",
    "gl-ES": "Non se puido iniciar unha copia de seguridade no estado actual do servidor.",
  },
  "backup.run_in_progress": {
    "eu-ES": "Segurtasun-kopia bat martxan zegoen dagoeneko.",
    en: "A backup was already running.",
    es: "Ya había una copia de seguridad en curso.",
    "ca-ES": "Ja hi havia una còpia en curs.",
    "ca-ES-valencia": "Ja hi havia una còpia en curs.",
    "gl-ES": "Xa había unha copia de seguridade en curso.",
  },
  "backup.reload_in_progress": {
    "eu-ES": "Waitron zerbitzaria aurreko aldaketa aplikatzen ari da oraindik.",
    en: "The box is still applying an earlier change.",
    es: "El servidor todavía está aplicando un cambio anterior.",
    "ca-ES": "El servidor encara està aplicant un canvi anterior.",
    "gl-ES": "O servidor aínda está a aplicar un cambio anterior.",
  },
  "backup.stream_held_by_another_box": {
    "eu-ES":
      "Baliteke beste Waitron zerbitzari bat kopia idazten aritzea. Horregatik, zerbitzari honek ez du berriz saiatzeko eskaera onartu.",
    en: "Another box may be writing the copy, so this box refused to try again.",
    es: "Puede que otro servidor esté guardando la copia, así que este servidor no ha vuelto a intentarlo.",
    "ca-ES":
      "Pot ser que un altre servidor estigui escrivint la còpia. Per això, aquest servidor no ho ha tornat a provar.",
    "ca-ES-valencia":
      "Pot ser que un altre servidor estiga escrivint la còpia. Per això, este servidor no ho ha tornat a provar.",
    "gl-ES":
      "É posible que outro servidor estea a escribir a copia. Este servidor rexeitou volver tentalo.",
  },
  "backup.spare_stream_active": {
    "eu-ES":
      "Lokal honek badu ordezko Waitron zerbitzaria. Datuak aldi berean leku bakarrean kopia daitezke.",
    en: "This venue already has a spare box. The venue can copy its data to only one place at a time.",
    es: "Este local ya tiene un servidor de reserva. Solo se pueden copiar los datos a un sitio a la vez.",
    "ca-ES":
      "Aquest local ja té un servidor de reserva. Només es poden copiar les dades a un lloc alhora.",
    "ca-ES-valencia":
      "Este local ja té un servidor de reserva. Només es poden copiar les dades en un lloc alhora.",
    "gl-ES": "O local xa ten un servidor de reserva. Só se poden copiar os datos nun sitio á vez.",
  },
  "backup.stream_config_unsafe": {
    "eu-ES": "Zuzeneko kopiak ezin du ezarpen hauetako bat dagoen moduan erabili.",
    en: "The live backup cannot use one of these settings as written.",
    es: "La copia en directo no puede usar uno de estos ajustes tal como está escrito.",
    "ca-ES": "La còpia en directe no pot fer servir un d’aquests ajustos tal com està escrit.",
    "ca-ES-valencia":
      "La còpia en directe no pot fer servir un d’estos ajustos tal com està escrit.",
    "gl-ES": "A copia en directo non pode usar un destes axustes tal como está.",
  },
  "backup.stream_test_failed": {
    "eu-ES": "Segurtasun-kopien kokapenak ez du proba gainditu.",
    en: "Your backup location failed the test.",
    es: "La ubicación de la copia de seguridad no ha superado la prueba.",
    "ca-ES": "La ubicació de la còpia de seguretat no ha superat la prova.",
    "gl-ES": "Fallou a proba da localización das copias de seguridade.",
  },
  "backup.not_configured": {
    "eu-ES": "Waitron zerbitzari honek oraindik ez du segurtasun-kopien ezarpenik.",
    en: "This box has no backup settings yet.",
    es: "Este servidor aún no tiene ajustes de copia de seguridad.",
    "ca-ES": "Aquest servidor encara no té ajustos de còpies.",
    "ca-ES-valencia": "Este servidor encara no té ajustos de còpies.",
    "gl-ES": "O servidor aínda non ten unha configuración de copias de seguridade.",
  },
  "backup.stream_not_configured": {
    "eu-ES": "Zuzeneko kopia ez dago konfiguratuta.",
    en: "The live backup is not set up.",
    es: "La copia en directo no está configurada.",
    "ca-ES": "La còpia en directe no està configurada.",
    "gl-ES": "A copia en directo non está configurada.",
  },
  "backup.archive_namespace_overlap": {
    "eu-ES":
      "Biltegi honetan zuzeneko kopiak eta programatutako segurtasun-kopiek elkarren karpetetan idatziko lukete.",
    en: "The live backup and the scheduled backups would write into each other’s folder in this storage.",
    es: "La copia en directo y las copias programadas escribirían una en la carpeta de la otra en este almacenamiento.",
    "ca-ES":
      "La còpia en directe i les còpies programades escriurien cadascuna a la carpeta de l’altra en aquest emmagatzematge.",
    "ca-ES-valencia":
      "La còpia en directe i les còpies programades escriurien cada una en la carpeta de l’altra en este emmagatzematge.",
    "gl-ES":
      "Neste almacenamento, a copia en directo e as copias programadas escribirían no cartafol da outra.",
  },
  "backup.archive_test_failed": {
    "eu-ES": "Biltegiak ez du proba gainditu. Ez da ezer gorde.",
    en: "The storage failed the test, so nothing was saved.",
    es: "El almacenamiento no ha superado la prueba, así que no se ha guardado nada.",
    "ca-ES": "L’emmagatzematge no ha superat la prova. No s’ha desat res.",
    "ca-ES-valencia": "L’emmagatzematge no ha superat la prova. No s’ha guardat res.",
    "gl-ES": "O almacenamento non superou a proba. Non se gardou nada.",
  },
  "backup.archive_invalid": {
    "eu-ES": "Waitronek ezin izan du gordetako segurtasun-kopia egiaztatu.",
    en: "Waitron could not verify the saved backup.",
    es: "Waitron no pudo verificar la copia de seguridad guardada.",
    "ca-ES": "Waitron no ha pogut verificar la còpia de seguretat desada.",
    "ca-ES-valencia": "Waitron no ha pogut verificar la còpia de seguretat guardada.",
    "gl-ES": "Waitron non puido verificar a copia de seguridade gardada.",
  },
  "restore.archive_resource_limit": {
    "ca-ES":
      "En comprovar la còpia, Waitron ha arribat al límit de mida de la còpia de seguretat o d’espai al disc.",
    "ca-ES-valencia":
      "En comprovar la còpia, Waitron ha arribat al límit de grandària de la còpia de seguretat o d’espai en el disc.",
    "gl-ES":
      "Ao comprobar a copia de seguridade, Waitron acadou o límite de tamaño da copia ou de espazo no disco.",
    en: "Waitron reached a limit on backup size or disk space while checking the copy.",
    es: "Waitron alcanzó un límite de tamaño o espacio en disco al comprobar la copia.",
  },
  "backup.staging_space_low": {
    "eu-ES": "Waitron zerbitzariak leku libre gehiago behar du diskoan segurtasun-kopiarako.",
    en: "The box needs more free disk space for the backup.",
    es: "El servidor necesita más espacio libre en disco para la copia de seguridad.",
    "ca-ES": "El servidor necessita més espai lliure al disc per fer la còpia de seguretat.",
    "ca-ES-valencia":
      "El servidor necessita més espai lliure en el disc per a fer la còpia de seguretat.",
    "gl-ES": "O servidor non ten espazo libre suficiente no disco para a copia de seguridade.",
  },
  "backup.cloud_disconnected": {
    "eu-ES": "Waitron zerbitzari hau jada ez dago Waitron Cloudera konektatuta.",
    en: "This box is no longer connected to Waitron Cloud.",
    es: "Este servidor ya no está conectado a Waitron Cloud.",
    "ca-ES": "Aquest servidor ja no està connectat a Waitron Cloud.",
    "ca-ES-valencia": "Este servidor ja no està connectat a Waitron Cloud.",
    "gl-ES": "Este servidor xa non está conectado a Waitron Cloud.",
  },
  "backup.destination_timed_out": {
    "eu-ES":
      "Segurtasun-kopiaren helmugak gehiegi luzatu du erantzuna eta Waitron zerbitzariak itxaroteari utzi dio.",
    en: "The backup destination took too long to answer, so the box stopped waiting for it.",
    es: "El destino de las copias ha tardado demasiado en responder, así que el servidor ha dejado de esperarlo.",
    "ca-ES":
      "La destinació de les còpies ha trigat massa a respondre. El servidor ha deixat d’esperar-la.",
    "ca-ES-valencia":
      "La destinació de les còpies ha tardat massa a respondre. El servidor ha deixat d’esperar-la.",
    "gl-ES":
      "O destino da copia de seguridade tardou demasiado en responder. O servidor deixou de agardar.",
  },
  "backup.destination_cancelled": {
    "eu-ES":
      "Segurtasun-kopia erdibidean eten da kopiak berrabiarazten edo desaktibatzen ari zirelako.",
    en: "The backup was stopped part-way because backups were restarting or switching off.",
    es: "La copia se ha detenido a medias porque las copias se estaban reiniciando o apagando.",
    "ca-ES": "La còpia s’ha aturat a mig fer perquè les còpies s’estaven reiniciant o desactivant.",
    "ca-ES-valencia":
      "La còpia s’ha parat a mitjan procés perquè les còpies s’estaven reiniciant o desactivant.",
    "gl-ES":
      "A copia de seguridade detívose a medias porque se estaban a reiniciar ou desactivar as copias.",
  },
  "backup.destination_key_invalid": {
    "eu-ES":
      "Waitron zerbitzariak ezin du segurtasunez erabili segurtasun-kopiaren helmugako fitxategi edo karpeta baten izena.",
    en: "A file or folder name at the backup destination is not one the box can safely use.",
    es: "Un nombre de archivo o de carpeta en el destino de las copias no es uno que el servidor pueda usar con seguridad.",
    "ca-ES":
      "El servidor no pot fer servir amb seguretat un nom de fitxer o de carpeta a la destinació de les còpies.",
    "ca-ES-valencia":
      "El servidor no pot fer servir amb seguretat un nom de fitxer o de carpeta en la destinació de les còpies.",
    "gl-ES":
      "O servidor non pode usar de forma segura un nome de ficheiro ou cartafol do destino da copia.",
  },
  "backup.destination_object_too_large": {
    "eu-ES":
      "Segurtasun-kopiaren helmugara bidalitako edo handik irakurritako fitxategi batek Waitron zerbitzariaren tamaina-muga gainditu du.",
    en: "A file sent to or read from the backup destination was larger than the box allows.",
    es: "Un archivo enviado al destino de las copias o leído de él superaba el tamaño que admite el servidor.",
    "ca-ES":
      "Un fitxer enviat a la destinació de les còpies o llegit des d’allà superava la mida que admet el servidor.",
    "ca-ES-valencia":
      "Un fitxer enviat a la destinació de les còpies o llegit des d’allí superava la mida que admet el servidor.",
    "gl-ES":
      "Un ficheiro enviado ao destino da copia de seguridade ou lido del superaba o tamaño que admite o servidor.",
  },
  "backup.rotation_metadata_failed": {
    "eu-ES":
      "Segurtasun-kopien gako berria erabiltzen ari da, baina Waitron zerbitzariak ezin izan du aldaketa ezarpenetan erregistratu.",
    en: "The new backup key is in use, but the box could not record the change in the backup settings.",
    es: "La nueva clave de las copias ya está en uso, pero el servidor no ha podido anotar el cambio en los ajustes de las copias.",
    "ca-ES":
      "La clau nova de les còpies ja es fa servir, però el servidor no ha pogut anotar el canvi als ajustos.",
    "ca-ES-valencia":
      "La clau nova de les còpies ja es fa servir, però el servidor no ha pogut anotar el canvi en els ajustos.",
    "gl-ES":
      "A nova chave xa está en uso, pero o servidor non puido rexistrar o cambio na configuración das copias de seguridade.",
  },
  "backup.archive_settings_invalid": {
    "eu-ES": "Programatutako segurtasun-kopien ezarpen gordeak ez dira baliozkoak.",
    en: "The saved settings for scheduled backups are not valid.",
    es: "Los ajustes guardados de las copias programadas no son válidos.",
    "ca-ES": "Els ajustos desats de les còpies programades no són vàlids.",
    "ca-ES-valencia": "Els ajustos guardats de les còpies programades no són vàlids.",
    "gl-ES": "A configuración gardada das copias programadas non é válida.",
  },
  "backup.archive_settings_unreadable": {
    "eu-ES": "Ezin dira irakurri programatutako segurtasun-kopien ezarpen gordeak.",
    en: "The saved settings for scheduled backups can't be read.",
    es: "No se pueden leer los ajustes guardados de las copias programadas.",
    "ca-ES": "No s’han pogut llegir els ajustos desats de les còpies programades.",
    "ca-ES-valencia": "No s’han pogut llegir els ajustos guardats de les còpies programades.",
    "gl-ES": "Non se pode ler a configuración gardada das copias de seguridade programadas.",
  },
  "recovery.pack_connection_insecure": {
    "eu-ES": "Waitron zerbitzariak berreskuratze-eskaera baztertu du konexioa segurua ez zelako.",
    en: "The box refused the recovery request because the connection was not secure.",
    es: "El servidor ha rechazado la solicitud de recuperación porque la conexión no era segura.",
    "ca-ES":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè la connexió no era segura.",
    "ca-ES-valencia":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè la connexió no era segura.",
    "gl-ES": "O servidor rexeitou a solicitude de recuperación porque a conexión non era segura.",
  },
  // A fault in Waitron: `makeRecoveryPack` sends the make route's exact JSON, and no screen shows
  // the received route's answer.
  "recovery.pack_invalid": {
    "eu-ES":
      "Waitron zerbitzariak ezin izan du berreskuratze-paketearen eskaera irakurri. Waitronen akatsa da.",
    en: "The box could not read the request for a recovery pack. This is a fault in Waitron.",
    es: "El servidor no pudo leer la solicitud de un paquete de recuperación. Es un fallo de Waitron.",
    "ca-ES":
      "El servidor no ha pogut llegir la sol·licitud d’un paquet de recuperació. És un error de Waitron.",
    "gl-ES":
      "O servidor non puido ler a solicitude do paquete de recuperación. É un fallo de Waitron.",
  },
  "management.origin_refused": {
    "eu-ES":
      "Waitron zerbitzariak ez du aldaketa egin orri honen helbidea fidagarritzat ez duelako.",
    en: "The box did not make this change because this page's address is not one it trusts.",
    es: "El servidor no ha hecho este cambio porque no confía en la dirección de esta página.",
    "ca-ES": "El servidor no ha fet el canvi perquè no confia en l’adreça d’aquesta pàgina.",
    "ca-ES-valencia": "El servidor no ha fet el canvi perquè no confia en l’adreça d’esta pàgina.",
    "gl-ES": "O servidor non fixo este cambio porque non confía no enderezo desta páxina.",
  },
  "recovery.pack_origin_refused": {
    "eu-ES":
      "Waitron zerbitzariak berreskuratze-eskaera baztertu du bere kontrol-paneleko orritik ez zetorrelako.",
    en: "The box refused the recovery request because it did not come from its own dashboard page.",
    es: "El servidor ha rechazado la solicitud de recuperación porque no venía de su propia página del panel.",
    "ca-ES":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè no venia de la pàgina del seu tauler.",
    "ca-ES-valencia":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè no venia de la pàgina del seu tauler.",
    "gl-ES":
      "O servidor rexeitou a solicitude de recuperación porque non viña da páxina do seu propio panel.",
  },
  "backup.stream_settings_unreadable": {
    "eu-ES": "Ezin dira irakurri zuzeneko kopiaren ezarpen gordeak.",
    en: "The saved settings for the live backup can't be read.",
    es: "No se pueden leer los ajustes guardados de la copia en directo.",
    "ca-ES": "No s’han pogut llegir els ajustos desats de la còpia en directe.",
    "ca-ES-valencia": "No s’han pogut llegir els ajustos guardats de la còpia en directe.",
    "gl-ES": "Non se pode ler a configuración gardada da copia en directo.",
  },
  "backup.stream_request_failed": {
    "eu-ES": "Segurtasun-kopien kokapenera egindako eskaerak huts egin du.",
    en: "The request to your backup location failed.",
    es: "Ha fallado la solicitud a la ubicación de la copia de seguridad.",
    "ca-ES": "Ha fallat la sol·licitud a la ubicació de la còpia de seguretat.",
    "ca-ES-valencia": "Ha fallat la sol·licitud a la ubicació de la còpia de seguretat.",
    "gl-ES": "Fallou a solicitude á túa localización das copias de seguridade.",
  },
  "reader.not_listed": {
    "eu-ES": "Irakurgailu hau ez dago jada ordainketa-hornitzailearen zerrendan.",
    en: "This reader is no longer listed by the payment provider.",
    es: "Este lector ya no aparece en la lista del proveedor de pagos.",
    "ca-ES": "El proveïdor de pagaments ja no té aquest lector a la llista.",
    "ca-ES-valencia": "El proveïdor de pagaments ja no té este lector en la llista.",
    "gl-ES": "Este lector xa non aparece na lista do provedor de pagamentos.",
  },
  "reader.not_found": {
    "eu-ES": "Txartel-irakurgailu hori ez da jada existitzen.",
    en: "That card reader no longer exists",
    es: "Ese lector de tarjetas ya no existe",
    "ca-ES": "Aquest lector de targetes ja no existeix",
    "ca-ES-valencia": "Este lector de targetes ja no existix",
    "gl-ES": "Ese lector de tarxetas xa non existe",
  },
  "reader.reference_unknown": {
    "eu-ES": "Ordainketa-hornitzaileak ez du ID hori duen irakurgailurik.",
    en: "The payment provider has no reader with this ID",
    es: "El proveedor de pagos no tiene ningún lector con este ID",
    "ca-ES": "El proveïdor de pagaments no té cap lector amb aquest ID",
    "ca-ES-valencia": "El proveïdor de pagaments no té cap lector amb este ID",
    "gl-ES": "O provedor de pagamentos non ten ningún lector con este ID",
  },
  "reader.provider_disconnected": {
    "eu-ES": "Ordainketa-hornitzaile hau ez dago konektatuta.",
    en: "This payment provider isn't connected.",
    es: "Este proveedor de pagos no está conectado.",
    "ca-ES": "Aquest proveïdor de pagaments no està connectat.",
    "ca-ES-valencia": "Este proveïdor de pagaments no està connectat.",
    "gl-ES": "Este provedor de pagamentos non está conectado.",
  },
  "reader.unpair_failed": {
    "eu-ES":
      "Hornitzaileak ez du ezabaketa baieztatu, eta txartel-irakurgailua desaktibatuta dago.",
    en: "The card provider didn't confirm the removal, so the card reader is switched off.",
    es: "El proveedor de pagos no confirmó la eliminación, así que el lector de tarjetas está desactivado.",
    "ca-ES":
      "El proveïdor de pagaments no ha confirmat la retirada i el lector ha quedat desactivat.",
    "gl-ES":
      "O provedor de pagamentos non confirmou a eliminación e o lector de tarxetas quedou desactivado.",
  },
  "reader.unpair_in_progress": {
    "eu-ES": "Txartel-irakurgailu hori ezabatzen ari dira dagoeneko.",
    en: "That card reader is already being removed.",
    es: "Ese lector de tarjetas ya se está eliminando.",
    "ca-ES": "Aquest lector de targetes ja s’està retirant.",
    "ca-ES-valencia": "Este lector de targetes ja s’està retirant.",
    "gl-ES": "Xa se está a eliminar ese lector de tarxetas.",
  },
  "reader.removed_while_adding": {
    "eu-ES": "Txartel-irakurgailu hori ezabatzen ari ziren, aldi berean gehitzen ari zirela.",
    en: "That card reader was being removed while it was being added.",
    es: "Ese lector de tarjetas se estaba eliminando mientras se añadía.",
    "ca-ES": "Aquest lector de targetes s’estava retirant mentre s’afegia.",
    "ca-ES-valencia": "Este lector de targetes s’estava retirant mentre s’afegia.",
    "gl-ES": "Ese lector de tarxetas estábase a eliminar mentres se engadía.",
  },
  "payment.provider_disabled": {
    "eu-ES": "Ordainketa-hornitzaile hau desaktibatuta dago.",
    en: "This payment provider is switched off.",
    es: "Este proveedor de pagos está desactivado.",
    "ca-ES": "Aquest proveïdor de pagaments està desactivat.",
    "ca-ES-valencia": "Este proveïdor de pagaments està desactivat.",
    "gl-ES": "Este provedor de pagamentos está desactivado.",
  },
  "payment.not_offered": {
    en: "Phone payment is unavailable.",
    es: "El pago desde el móvil no está disponible.",
    "ca-ES": "El pagament des del mòbil no està disponible.",
    "ca-ES-valencia": "El pagament des del mòbil no està disponible.",
    "gl-ES": "O pagamento desde o móbil non está dispoñible.",
  },
  "payment.tip_rates_required": {
    "gl-ES": "Falta polo menos unha propina suxerida.",
    en: "Enter at least one suggested tip.",
    es: "Introduce al menos una propina sugerida.",
    "ca-ES": "Introdueix almenys una propina suggerida.",
    "ca-ES-valencia": "Introduïx almenys una propina suggerida.",
  },
  "payment.tip_rate_duplicate": {
    "gl-ES": "As propinas suxeridas deben ser distintas.",
    en: "Each suggested tip must be different.",
    es: "Cada propina sugerida debe ser distinta.",
    "ca-ES": "Cada propina suggerida ha de ser diferent.",
    "ca-ES-valencia": "Cada propina suggerida ha de ser diferent.",
  },
  "payment.tip_rate_out_of_range": {
    "gl-ES": "Cada propina suxerida debe ser superior ao 0 % e como máximo do 100 %.",
    en: "A suggested tip must be more than 0% and at most 100%.",
    es: "Una propina sugerida debe ser mayor que el 0 % y como máximo del 100 %.",
    "ca-ES": "Una propina suggerida ha de ser superior al 0 % i com a màxim del 100 %.",
    "ca-ES-valencia": "Una propina suggerida ha de ser superior al 0 % i com a màxim del 100 %.",
  },
  "payment.provider_in_use": {
    "eu-ES": "Hornitzaile honek oraindik baditu txartel-irakurgailuak aktibatuta.",
    "ca-ES": "Aquest proveïdor encara té lectors de targetes activats.",
    "ca-ES-valencia": "Este proveïdor encara té lectors de targetes activats.",
    "gl-ES": "Este provedor aínda ten lectores de tarxetas activados.",
    en: "This provider still has card readers switched on.",
    es: "Este proveedor todavía tiene lectores de tarjetas activados.",
  },
  "payment.provider_credential_rejected": {
    "ca-ES": "El proveïdor de pagaments ha rebutjat aquestes dades.",
    "ca-ES-valencia": "El proveïdor de pagaments ha rebutjat estes dades.",
    "gl-ES": "O provedor de pagamentos rexeitou eses datos.",
    en: "The payment provider rejected those details.",
    es: "El proveedor de pagos rechazó esos datos.",
  },
  "payment.provider_merchant_ambiguous": {
    "ca-ES": "Aquesta clau correspon a més d’un comerç.",
    "ca-ES-valencia": "Esta clau correspon a més d’un comerç.",
    "gl-ES": "Esa chave corresponde a máis dun comercio.",
    en: "That key covers more than one merchant.",
    es: "Esa clave cubre más de un comercio.",
  },
  "payment.provider_unknown": {
    "eu-ES": "Ordainketa-hornitzaile hori ez dago erabilgarri.",
    en: "That payment provider is not available",
    es: "Ese proveedor de pagos no está disponible",
    "ca-ES": "Aquest proveïdor de pagaments no està disponible",
    "ca-ES-valencia": "Este proveïdor de pagaments no està disponible",
    "gl-ES": "Ese provedor de pagamentos non está dispoñible",
  },
  "payment.provider_duplicate": {
    "eu-ES": "Arazo bat dago ordainketa-hornitzailearen konfigurazioan.",
    "ca-ES": "Hi ha un problema amb la configuració del proveïdor de pagaments.",
    "gl-ES": "Hai un problema coa configuración do provedor de pagamentos.",
    en: "There is a problem with the payment provider setup",
    es: "Hay un problema con la configuración del proveedor de pagos",
  },
  "payment.pairing_expired": {
    "eu-ES": "Irakurgailua ez da garaiz parekatu.",
    en: "The reader did not pair in time.",
    es: "El lector no se emparejó a tiempo.",
    "ca-ES": "El lector no s’ha aparellat a temps.",
    "gl-ES": "O lector non se emparellou a tempo.",
  },
  "payment.pairing_refused": {
    "eu-ES": "Irakurgailuak parekatzea ukatu du.",
    en: "The reader refused to pair.",
    es: "El lector rechazó el emparejamiento.",
    "ca-ES": "El lector ha rebutjat l’aparellament.",
    "gl-ES": "O lector rexeitou o emparellamento.",
  },
  "payment.credential_environment_mismatch": {
    "eu-ES":
      "Kredentzial horiek eta lokala ingurune desberdinetakoak dira (probak edo produkzioa).",
    "ca-ES": "Les credencials són d’un entorn diferent del del local (proves o producció).",
    en: "Those credentials are for a different environment (test vs live) than this venue",
    es: "Esas credenciales son de un entorno distinto (prueba o real) al de este local",
    "gl-ES": "Esas credenciais non son do mesmo contorno (de probas ou real) ca este local.",
  },
  "payment.not_stuck": {
    "eu-ES": "Ordainketa hau jada ez dago hornitzailearen erantzunaren zain.",
    en: "This payment is no longer stuck.",
    es: "Este cobro ya no está pendiente.",
    "ca-ES": "Aquest pagament ja no està pendent.",
    "ca-ES-valencia": "Este pagament ja no està pendent.",
    "gl-ES": "Este pagamento xa non está pendente.",
  },
  "payment.hold_not_found": {
    "eu-ES": "Ordainketa hori jada ez dago atxikita.",
    en: "That payment is no longer held.",
    es: "Ese pago ya no está retenido.",
    "ca-ES": "Aquest pagament ja no està retingut.",
    "ca-ES-valencia": "Este pagament ja no està retingut.",
    "gl-ES": "Ese pagamento xa non está retido.",
  },
  "payment.hold_already_recorded": {
    "eu-ES": "Norbaitek erregistratu du jada ordainketa horrekin zer egin den.",
    en: "Someone has already recorded what was done with that payment.",
    es: "Alguien ya ha registrado qué se hizo con ese pago.",
    "ca-ES": "Ja s’ha registrat què s’ha fet amb aquest pagament.",
    "ca-ES-valencia": "Ja s’ha registrat què s’ha fet amb este pagament.",
    "gl-ES": "Xa se rexistrou o que se fixo con ese pagamento.",
  },
  "payment.resolve_unsupported": {
    "eu-ES":
      "Waitronek ezin dio hornitzaile honi erantzunaren zain dagoen txartel bidezko ordainketari buruz galdetu. Eskaerak blokeatuta jarraitzen du.",
    en: "Waitron cannot ask this card provider about a stuck payment, so the order stays locked.",
    es: "Waitron no puede consultar un cobro pendiente con este proveedor de pagos, así que el pedido sigue bloqueado.",
    "ca-ES":
      "Waitron no pot consultar el pagament pendent amb aquest proveïdor de targetes. La comanda continua bloquejada.",
    "ca-ES-valencia":
      "Waitron no pot consultar el pagament pendent amb este proveïdor de targetes. La comanda continua bloquejada.",
    "gl-ES":
      "Waitron non pode consultar un pagamento pendente con este provedor de pagamentos con tarxeta. O pedido segue bloqueado.",
  },
  "payment.outcome_unknown": {
    "eu-ES":
      "Txartel bidezko ordainketen hornitzaileak ezin izan du argitu ordainketa honekin zer gertatu den. Eskaerak blokeatuta jarraitzen du.",
    en: "The card provider could not say what happened to this payment. The order stays locked.",
    es: "El proveedor de pagos no pudo confirmar qué pasó con este cobro. El pedido sigue bloqueado.",
    "ca-ES":
      "El proveïdor de targetes no ha pogut confirmar el resultat del pagament. La comanda continua bloquejada.",
    "gl-ES":
      "O provedor de pagamentos con tarxeta non puido aclarar que pasou con este pagamento. O pedido segue bloqueado.",
  },
  "copied_bill.unanswered": {
    "eu-ES":
      "Kontu hau Waitron zerbitzari hau abiarazteko erabilitako kopiatik dator. Oraindik inork ez du baieztatu ordaindu den ala ez.",
    en: "This bill came from the copy this box started from, and nobody has confirmed whether it was paid.",
    es: "Esta cuenta viene de la copia con la que arrancó este servidor y nadie ha confirmado si se pagó.",
    "ca-ES":
      "El compte prové de la còpia amb què es va posar en marxa aquest servidor. Ningú no ha confirmat si s’ha pagat.",
    "ca-ES-valencia":
      "El compte prové de la còpia amb què es va posar en marxa este servidor. Ningú ha confirmat si s’ha pagat.",
    "gl-ES":
      "Esta conta vén da copia coa que arrancou este servidor e ninguén confirmou se se pagou.",
  },
  "bill.dish_holds_goodwill": {
    "eu-ES":
      "Kontu honetako plater bati egindako itzulketa baten zati bat dagokio eta prezioa ezin da zati hori baino txikiagoa izan.",
    en: "A dish on this bill holds part of a refund already made, so its price cannot go below that part.",
    es: "Un plato de esta cuenta incluye parte de una devolución ya hecha, así que su precio no puede bajar de esa parte.",
    "ca-ES":
      "Un plat d’aquest compte inclou part d’una devolució ja feta. El seu preu no pot baixar d’aquesta part.",
    "ca-ES-valencia":
      "Un plat d’este compte inclou part d’una devolució ja feta. El seu preu no pot baixar d’esta part.",
    "gl-ES":
      "Un prato desta conta inclúe parte dunha devolución xa feita. O seu prezo non pode baixar desa parte.",
  },
  "bill.allocation_changed": {
    "eu-ES": "Zenbatekoak aldatu dira.",
    "ca-ES": "Els imports han canviat.",
    en: "The amounts changed.",
    es: "Los importes han cambiado.",
    "gl-ES": "Cambiaron os importes.",
  },
  "bill.tip_not_allowed": {
    "eu-ES":
      "Ezin izan da aparteko zenbatekoa eskupeko gisa gorde, eskupekoak desaktibatuta daudelako.",
    "ca-ES":
      "No s’ha pogut desar l’import addicional com a propina perquè les propines estan desactivades.",
    "ca-ES-valencia":
      "No s’ha pogut guardar l’import addicional com a propina perquè les propines estan desactivades.",
    en: "The extra amount could not be kept as a tip because tips are off.",
    es: "No se pudo conservar el importe sobrante como propina porque las propinas están desactivadas.",
    "gl-ES":
      "Non se puido gardar o importe sobrante como propina porque as propinas están desactivadas.",
  },
  "bill.nothing_outstanding": {
    "eu-ES": "Kontu honetan ez dago ezer ordaintzeko.",
    "ca-ES": "No queda res per pagar en aquest compte.",
    "ca-ES-valencia": "No queda res per pagar en este compte.",
    en: "This bill has nothing left to pay.",
    es: "Esta cuenta no tiene nada pendiente de pago.",
    "gl-ES": "Esta conta non ten nada pendente de pagamento.",
  },
  "order.payment_in_flight": {
    "eu-ES": "Beste txartel bidezko ordainketa bat ebatzi gabe dago oraindik.",
    "ca-ES": "Encara hi ha un altre pagament amb targeta pendent de resoldre.",
    en: "Another card payment is still unresolved.",
    es: "Otro pago con tarjeta sigue sin resolverse.",
    "gl-ES": "Aínda queda outro pagamento con tarxeta por resolver.",
  },
  "bill.refund_in_progress": {
    "eu-ES": "Itzulketa bat ebatzi gabe dago oraindik.",
    "ca-ES": "Encara hi ha una devolució pendent de resoldre.",
    en: "A refund is still unresolved.",
    es: "Una devolución sigue sin resolverse.",
    "gl-ES": "Aínda queda unha devolución por resolver.",
  },
  "bill.payment_not_found": {
    "eu-ES": "Kontuko ordainketa hori jada ez dago.",
    en: "That bill payment no longer exists.",
    es: "Ese pago de la cuenta ya no existe.",
    "ca-ES": "Aquest pagament del compte ja no existeix.",
    "ca-ES-valencia": "Este pagament del compte ja no existix.",
    "gl-ES": "Ese pagamento da conta xa non existe.",
  },
  "bill.payment_not_stuck": {
    "eu-ES": "Txartel bidezko ordainketa hau jada ez dago zain edo oraintxe ari dira kudeatzen.",
    en: "This card payment is no longer waiting, or it is being handled right now.",
    es: "Este pago con tarjeta ya no está pendiente, o se está gestionando ahora mismo.",
    "ca-ES": "Aquest pagament amb targeta ja no està pendent o s’està gestionant ara mateix.",
    "ca-ES-valencia":
      "Este pagament amb targeta ja no està pendent o s’està gestionant ara mateix.",
    "gl-ES": "Este pagamento con tarxeta xa non está pendente ou está a tramitarse agora.",
  },
  "bill.payment_outcome_unconfirmed": {
    "eu-ES":
      "Waitronek ezin izan du baieztatu zer gertatu den txartel bidezko ordainketa honekin. Ez da ezer erregistratu eta kontuak blokeatuta jarraitzen du.",
    en: "Waitron could not confirm what happened to this card payment, so nothing was recorded and the bill stays locked.",
    es: "Waitron no ha podido confirmar qué pasó con este pago con tarjeta, así que no se ha registrado nada y la cuenta sigue bloqueada.",
    "ca-ES":
      "Waitron no ha pogut confirmar el resultat del pagament amb targeta. No s’ha registrat cap resultat i el compte continua bloquejat.",
    "gl-ES":
      "Waitron non puido confirmar o resultado do pagamento con tarxeta. Non se rexistrou ningún resultado e a conta segue bloqueada.",
  },
  "bill.refund_not_found": {
    "eu-ES": "Itzulketa hori jada ez dago.",
    en: "That refund no longer exists.",
    es: "Esa devolución ya no existe.",
    "ca-ES": "Aquesta devolució ja no existeix.",
    "ca-ES-valencia": "Esta devolució ja no existix.",
    "gl-ES": "Esa devolución xa non existe.",
  },
  "tender.refund_not_found": {
    "eu-ES": "Ezin izan da itzulketa hori aurkitu.",
    en: "That refund could not be found.",
    es: "No se ha encontrado esa devolución.",
    "ca-ES": "No s’ha trobat la devolució.",
    "gl-ES": "Non se atopou esa devolución.",
  },
  "tender.refund_not_stuck": {
    "eu-ES": "Itzulketa hau jada ez dago zain edo oraintxe ari dira egiaztatzen.",
    en: "This refund is no longer waiting, or it is being checked right now.",
    es: "Esta devolución ya no está pendiente, o se está comprobando ahora mismo.",
    "ca-ES": "Aquesta devolució ja no està pendent o s’està comprovant ara mateix.",
    "ca-ES-valencia": "Esta devolució ja no està pendent o s’està comprovant ara mateix.",
    "gl-ES": "Esta devolución xa non está pendente ou estase a comprobar agora.",
  },
  "tender.refund_outcome_unconfirmed": {
    "eu-ES":
      "Hornitzaileak ez du itzulketa honen emaitza berretsi. Itzulketak zain jarraitzen du eta jatorrizko faktura ez da aldatu.",
    en: "The provider has not confirmed this refund's outcome. It stays pending and the original invoice is unchanged.",
    es: "El proveedor no ha confirmado el resultado de esta devolución. Sigue pendiente y la factura original no cambia.",
    "ca-ES":
      "El proveïdor no ha confirmat el resultat de la devolució. Continua pendent i la factura original no canvia.",
    "gl-ES":
      "O provedor non confirmou o resultado desta devolución. Segue pendente e a factura orixinal non cambia.",
  },
  "tender.attestation_contradicted": {
    "eu-ES":
      "Waitronen erregistroen arabera, itzulketa hau ez da inoiz bidali. Ezin da egindakotzat erregistratu.",
    en: "Waitron's records show this refund was never sent, so it cannot be recorded as completed.",
    es: "Los registros de Waitron muestran que esta devolución nunca se envió, así que no se puede registrar como completada.",
    "ca-ES":
      "La devolució no consta com a enviada al registre de Waitron. No es pot registrar com a completada.",
    "gl-ES":
      "Segundo os rexistros de Waitron, esta devolución nunca se enviou. Non se pode rexistrar como completada.",
  },
  "bill.refund_not_stuck": {
    "eu-ES": "Itzulketa hau jada ez dago zain edo oraintxe ari dira egiaztatzen.",
    en: "This refund is no longer waiting, or it is being checked right now.",
    es: "Esta devolución ya no está pendiente, o se está comprobando ahora mismo.",
    "ca-ES": "Aquesta devolució ja no està pendent o s’està comprovant ara mateix.",
    "ca-ES-valencia": "Esta devolució ja no està pendent o s’està comprovant ara mateix.",
    "gl-ES": "Esta devolución xa non está pendente ou estase a comprobar agora.",
  },
  "bill.refund_outcome_unconfirmed": {
    "eu-ES":
      "Ordainketa-hornitzaileak ez du erakusten zer gertatu den itzulketa honekin. Ez da ezer erregistratu eta kontuak blokeatuta jarraitzen du.",
    en: "The card provider does not show what happened to this refund, so nothing was recorded and the bill stays locked.",
    es: "El proveedor de pagos no muestra qué pasó con esta devolución, así que no se ha registrado nada y la cuenta sigue bloqueada.",
    "ca-ES":
      "El proveïdor de targetes no indica el resultat de la devolució. No s’ha registrat cap resultat i el compte continua bloquejat.",
    "gl-ES":
      "O provedor de pagamentos non indica o resultado da devolución. Non se rexistrou ningún resultado e a conta segue bloqueada.",
  },
  "payment.not_refundable": {
    "eu-ES": "Txartel bidezko ordainketa hau ezin da jada itzuli.",
    en: "This card payment can no longer be refunded.",
    es: "Este pago con tarjeta ya no se puede devolver.",
    "ca-ES": "Aquest pagament amb targeta ja no es pot retornar.",
    "ca-ES-valencia": "Este pagament amb targeta ja no es pot retornar.",
    "gl-ES": "Este pagamento con tarxeta xa non se pode devolver.",
  },
  "payment.refund_exceeds_capture": {
    "eu-ES":
      "Zenbateko hori txartel bidezko ordainketa honetan itzultzeko geratzen dena baino handiagoa da.",
    en: "That is more than is left to refund on this card payment.",
    es: "Es más de lo que queda por devolver de este pago con tarjeta.",
    "ca-ES": "L’import supera el que queda per retornar d’aquest pagament amb targeta.",
    "ca-ES-valencia": "L’import supera el que queda per retornar d’este pagament amb targeta.",
    "gl-ES": "O importe supera o que queda por devolver neste pagamento con tarxeta.",
  },
  "bill.attestation_contradicted": {
    "eu-ES": "Emaitza hori ez dator bat Waitronen erregistroekin eta ez da erregistratu.",
    en: "Waitron's own records contradict that outcome, so it was not recorded.",
    es: "Los registros de Waitron contradicen ese resultado, así que no se ha registrado.",
    "ca-ES": "El resultat contradiu el registre de Waitron i no s’ha registrat.",
    "gl-ES": "Os rexistros de Waitron contradín ese resultado. Non se rexistrou.",
  },
  "membership.node_not_found": {
    "eu-ES": "Waitron zerbitzari hori ez dago lokal honetako zerbitzarien zerrendan.",
    en: "That box is not on this venue's list of boxes.",
    es: "Ese servidor no está en la lista de servidores del local.",
    "ca-ES": "Aquest servidor no és a la llista de servidors del local.",
    "ca-ES-valencia": "Este servidor no està en la llista de servidors del local.",
    "gl-ES": "Ese servidor non figura na lista de servidores do local.",
  },
  "membership.not_primary": {
    "eu-ES":
      "Waitron zerbitzari nagusiak soilik kendu dezake zerbitzari bat lokaletik edo zerrendatik.",
    en: "Only the main box can remove a box or clear it from the list.",
    es: "Solo el servidor principal puede retirar un servidor o quitarlo de la lista.",
    "ca-ES":
      "Només el servidor principal pot treure un servidor del local o treure’l de la llista.",
    "ca-ES-valencia":
      "Només el servidor principal pot traure un servidor del local o traure’l de la llista.",
    "gl-ES": "Só o servidor principal pode retirar un servidor ou quitalo da lista.",
  },
  "membership.node_is_primary": {
    "eu-ES": "Ezin da Waitron zerbitzari nagusia lokaletik edo zerrendatik kendu.",
    en: "The main box cannot be removed or cleared from the list.",
    es: "El servidor principal no se puede retirar ni quitar de la lista.",
    "ca-ES": "No es pot treure el servidor principal del local ni de la llista.",
    "ca-ES-valencia": "No es pot traure el servidor principal del local ni de la llista.",
    "gl-ES": "O servidor principal non se pode retirar nin quitar da lista.",
  },
  "membership.reset_statement_required": {
    "eu-ES":
      "Waitron zerbitzari hau lehen nagusia zen eta ez ditu fakturazio-erregistroak eta lanorduak itzuli. Ez da kendu. Ez dago baieztatuta datuak ezabatu diren edo betiko itzalita geratuko den. Datuekin piztuz gero, zerbitzari nagusiarekin batera sal lezake.",
    en: "This box was the main box before and has not returned its invoice records and working hours, so it was not removed. There is no confirmation that it has been wiped or will stay off permanently. If switched on with its data, it could sell beside the main box.",
    es: "Este servidor fue el servidor principal y no ha devuelto sus registros de facturación y horas trabajadas, así que no se ha retirado. No se ha confirmado que se haya borrado o que vaya a permanecer apagado. Si se enciende con sus datos, podría vender a la vez que el servidor principal.",
    "ca-ES":
      "Aquest servidor era el principal i no ha retornat els registres de facturació ni les hores treballades, per això no s’ha retirat. No s’ha confirmat que s’hagi esborrat o que es mantingui apagat definitivament. Si es torna a encendre amb les seves dades, podria vendre alhora que el servidor principal.",
    "ca-ES-valencia":
      "Este servidor era el principal i no ha retornat els registres de facturació ni les hores treballades, per això no s’ha retirat. No s’ha confirmat que s’haja esborrat o que es mantinga apagat definitivament. Si es torna a encendre amb les seues dades, podria vendre alhora que el servidor principal.",
    "gl-ES":
      "Non se retirou o servidor principal anterior porque aínda non devolveu os rexistros de facturación e as horas traballadas. Falta confirmar que se borraron os seus datos ou que quedará apagado para sempre. Se se acende cos seus datos, podería vender ao mesmo tempo ca o servidor principal.",
  },
  "membership.standby_joined": {
    "eu-ES":
      "Ez da ordezko Waitron zerbitzaria kendu. Ez dago baieztatuta itzalita dagoenik eta leheneratzerik edo beste zerbitzari baterako aldaketarik martxan ez dagoenik.",
    en: "The spare was not removed. There is no confirmation that it is off and that no restore or switch to another box is in progress.",
    es: "No se ha retirado el servidor de reserva. No se ha confirmado que esté apagado y que no haya una restauración o un cambio a otro servidor en curso.",
    "ca-ES":
      "No s’ha tret el servidor de reserva del local. No s’ha confirmat que estigui apagat i que no hi hagi cap restauració o canvi a un altre servidor en curs.",
    "ca-ES-valencia":
      "No s’ha tret el servidor de reserva del local. No s’ha confirmat que estiga apagat i que no hi haja cap restauració o canvi a un altre servidor en curs.",
    "gl-ES":
      "Non se retirou o servidor de reserva. Falta confirmar que estea apagado e que non haxa unha restauración ou un cambio de servidor en curso.",
  },
  "membership.node_not_removed": {
    "eu-ES": "Waitron zerbitzari hau ez da lokaletik kendu. Ezin da zerrendatik kendu.",
    en: "This box has not been removed, so it cannot be cleared from the list.",
    es: "Este servidor no está retirado, así que no se puede quitar de la lista.",
    "ca-ES":
      "Aquest servidor encara no s’ha retirat del local, així que no es pot treure de la llista.",
    "ca-ES-valencia":
      "Este servidor encara no s’ha retirat del local, així que no es pot traure de la llista.",
    "gl-ES": "Este servidor aínda non se retirou e non se pode quitar da lista.",
  },
  "membership.chart_too_large": {
    "eu-ES": "Waitron zerbitzarien zerrenda tamaina-mugara iritsi da. Ezin da aldaketa egin.",
    en: "The list of boxes has reached its size limit, so this change cannot be made.",
    es: "La lista de servidores ha llegado a su tamaño máximo, así que no se puede hacer este cambio.",
    "ca-ES":
      "La llista de servidors ha arribat a la mida màxima, així que no es pot fer aquest canvi.",
    "ca-ES-valencia":
      "La llista de servidors ha arribat a la mida màxima, així que no es pot fer este canvi.",
    "gl-ES": "A lista de servidores alcanzou o límite de tamaño. Non se pode facer este cambio.",
  },
  "membership.cleared_list_full": {
    "eu-ES":
      "Zerrendatik kendutako Waitron zerbitzarien kopurua mugara iritsi da. Ezin da zerbitzari hau zerrendatik kendu.",
    en: "The list of cleared boxes has reached its size limit, so this box cannot be cleared.",
    es: "La lista de servidores que se han quitado ha llegado a su tamaño máximo, así que este servidor no se puede quitar.",
    "ca-ES":
      "La llista de servidors que s’han tret ha arribat a la mida màxima, així que no es pot treure aquest servidor de la llista.",
    "ca-ES-valencia":
      "La llista de servidors que s’han tret ha arribat a la mida màxima, així que no es pot traure este servidor de la llista.",
    "gl-ES":
      "A lista de servidores xa quitados alcanzou o límite. Non se pode quitar este servidor.",
  },
  "membership.revoked_duplicate": {
    "eu-ES": "Waitron zerbitzari honen zerbitzari-zerrenda ez da baliozkoa. Ezin da hemen aldatu.",
    en: "The list of boxes this box holds is not valid, so it cannot be changed here.",
    es: "La lista de servidores que tiene este servidor no es válida, así que no se puede cambiar aquí.",
    "ca-ES":
      "La llista de servidors que té aquest servidor no és vàlida, així que no es pot canviar aquí.",
    "ca-ES-valencia":
      "La llista de servidors que té este servidor no és vàlida, així que no es pot canviar ací.",
    "gl-ES": "A lista de servidores deste servidor non é válida e non se pode cambiar aquí.",
  },
  "membership.revoked_node_listed": {
    "eu-ES": "Waitron zerbitzari honen zerbitzari-zerrenda ez da baliozkoa. Ezin da hemen aldatu.",
    en: "The list of boxes this box holds is not valid, so it cannot be changed here.",
    es: "La lista de servidores que tiene este servidor no es válida, así que no se puede cambiar aquí.",
    "ca-ES":
      "La llista de servidors que té aquest servidor no és vàlida, així que no es pot canviar aquí.",
    "ca-ES-valencia":
      "La llista de servidors que té este servidor no és vàlida, així que no es pot canviar ací.",
    "gl-ES": "A lista de servidores deste servidor non é válida e non se pode cambiar aquí.",
  },
  "membership.held_untrusted": {
    "eu-ES":
      "Waitron zerbitzari honek ezin du bere zerbitzari-zerrenda egiaztatu eta ezin du zerbitzaririk gehitu. Ez da ezer aldatu.",
    en: "This box cannot check its own list of boxes, so it cannot add a box. Nothing was changed.",
    es: "Este servidor no puede comprobar su propia lista de servidores, así que no puede añadir otro. No se ha cambiado nada.",
    "ca-ES":
      "Aquest servidor no pot comprovar la seva llista de servidors i no en pot afegir cap. No s’ha canviat res.",
    "ca-ES-valencia":
      "Este servidor no pot comprovar la seua llista de servidors i no en pot afegir cap. No s’ha canviat res.",
    "gl-ES":
      "Este servidor non puido verificar a súa propia lista de servidores, polo que non pode engadir outro. Non se cambiou nada.",
  },
  "mirror.join_not_found": {
    "eu-ES":
      "Waitron zerbitzari honek jada ez du bat egiteko eskatzen. Beste orri batetik gehitu da, denbora agortu da edo norbaitek «Ez» edo «Hasi berriro» hautatu du.",
    en: "This box is no longer asking to join: it was added from another page, it ran out of time, or someone chose No or Start again.",
    es: "Este servidor ya no está pidiendo unirse: se añadió desde otra página, se agotó el tiempo o alguien eligió No o Empezar de nuevo.",
    "ca-ES":
      "Aquest servidor ja no demana incorporar-se: s’ha afegit des d’una altra pàgina, s’ha esgotat el temps o algú ha triat «No» o «Torna a començar».",
    "ca-ES-valencia":
      "Este servidor ja no demana incorporar-se: s’ha afegit des d’una altra pàgina, s’ha esgotat el temps o algú ha triat «No» o «Torna a començar».",
    "gl-ES":
      "Este servidor xa non solicita incorporarse. Engadiuse desde outra páxina, esgotouse o tempo ou alguén escolleu «Non» ou «Comeza de novo».",
  },
  "mirror.join_not_confirmed": {
    "eu-ES": "Waitron zerbitzari berrian oraindik ez da «Egin bat» hautatu.",
    en: "The new box has not chosen Join yet.",
    es: "Aún no se ha elegido Unirse en el servidor nuevo.",
    "ca-ES": "Encara no s’ha triat «Uneix-te» al servidor nou.",
    "ca-ES-valencia": "Encara no s’ha triat «Unix-te» en el servidor nou.",
    "gl-ES": "No novo servidor aínda non se escolleu «Incorpórate».",
  },
  "mirror.join_in_progress": {
    "eu-ES": "Waitron zerbitzari honen kopia prestatzen ari da dagoeneko.",
    en: "This box's copy is already being prepared.",
    es: "Ya se está preparando la copia para este servidor.",
    "ca-ES": "Ja s’està preparant la còpia per a aquest servidor.",
    "ca-ES-valencia": "Ja s’està preparant la còpia per a este servidor.",
    "gl-ES": "Xa se está a preparar a copia deste servidor.",
  },
  "mirror.join_other_approved": {
    "eu-ES": "Beste Waitron zerbitzari bat ordezko gisa gehitzen ari da edo gehitu berri da.",
    en: "Another box is being added as a spare, or was added a moment ago.",
    es: "Se está añadiendo otro servidor como reserva, o se añadió hace un momento.",
    "ca-ES": "S’està afegint un altre servidor de reserva o se n’ha afegit un fa un moment.",
    "ca-ES-valencia":
      "S’està afegint un altre servidor de reserva o se n’ha afegit un fa un moment.",
    "gl-ES": "Estase a engadir outro servidor como reserva ou acaba de engadirse.",
  },
  "mirror.join_stopped_after_listing": {
    "eu-ES":
      "Waitron zerbitzari berriaren kopia prestatzean eten da bat egitea. Ez da ezer bidali, baina zerbitzari berria zerrendan dago.",
    en: "This join stopped while the new box's copy was being prepared. Nothing was sent, but the new box is on the list.",
    es: "Esta unión se detuvo mientras se preparaba la copia del servidor nuevo. No se ha enviado nada, pero el servidor nuevo está en la lista.",
    "ca-ES":
      "La incorporació s’ha aturat mentre es preparava la còpia del servidor nou. No s’ha enviat res, però el servidor nou ja surt a la llista.",
    "ca-ES-valencia":
      "La incorporació s’ha parat mentre es preparava la còpia del servidor nou. No s’ha enviat res, però el servidor nou ja apareix en la llista.",
    "gl-ES":
      "A incorporación detívose durante a preparación da copia para o novo servidor. Non se enviou nada, pero o novo servidor figura na lista.",
  },
  "mirror.spare_already_joined": {
    "eu-ES": "Lokal honek badu ordezko Waitron zerbitzaria.",
    en: "This venue already has a spare box.",
    es: "Este local ya tiene un servidor de reserva.",
    "ca-ES": "Aquest local ja té un servidor de reserva.",
    "ca-ES-valencia": "Este local ja té un servidor de reserva.",
    "gl-ES": "Este local xa ten un servidor de reserva.",
  },
  "mirror.bucket_stream_active": {
    "eu-ES":
      "Ezin da ordezko Waitron zerbitzaririk gehitu segurtasun-kopien kokapenerako zuzeneko kopia aktibo dagoen bitartean.",
    en: "A spare cannot be added while the live backup to your backup location is on.",
    es: "No se puede añadir un servidor de reserva mientras la copia en directo a la ubicación de la copia de seguridad esté activada.",
    "ca-ES":
      "No es pot afegir un servidor de reserva mentre la còpia en directe a la ubicació de la còpia de seguretat estigui activada.",
    "ca-ES-valencia":
      "No es pot afegir un servidor de reserva mentre la còpia en directe a la ubicació de la còpia de seguretat estiga activada.",
    "gl-ES":
      "Non se pode engadir un servidor de reserva mentres estea activa a copia en directo na túa localización das copias de seguridade.",
  },
  "mirror.clocks_apart": {
    "eu-ES":
      "Bi Waitron zerbitzarien erlojuen artean gutxienez 10 minutuko aldea dago (zerbitzari hau {primaryAt}, berria {standbyAt}).",
    en: "The two boxes' clocks are at least 10 minutes apart (this box {primaryAt}, the new box {standbyAt}).",
    es: "Hay al menos 10 minutos de diferencia entre los relojes de los dos servidores (este {primaryAt}, el nuevo {standbyAt}).",
    "ca-ES":
      "Hi ha almenys 10 minuts de diferència entre els rellotges dels dos servidors (aquest marca {primaryAt} i el nou, {standbyAt}).",
    "ca-ES-valencia":
      "Hi ha almenys 10 minuts de diferència entre els rellotges dels dos servidors (este marca {primaryAt} i el nou, {standbyAt}).",
    "gl-ES":
      "Os reloxos dos dous servidores difiren polo menos 10 minutos (este servidor: {primaryAt}, o novo: {standbyAt}).",
  },
  "mirror.standby_name_taken": {
    "eu-ES": "Hemengo beste Waitron zerbitzari batek zerbitzari berriaren izen labur bera du.",
    en: "Another box here has the same short name as the new box.",
    es: "Otro servidor de este local tiene el mismo nombre corto que el nuevo.",
    "ca-ES": "Un altre servidor d’aquest local té el mateix nom curt que el servidor nou.",
    "ca-ES-valencia": "Un altre servidor d’este local té el mateix nom curt que el servidor nou.",
    "gl-ES": "Outro servidor de aquí ten o mesmo nome curto ca o novo.",
  },
  "mirror.membership_full": {
    "eu-ES": "Lokal honen Waitron zerbitzarien zerrenda beteta dago ({limit} zerbitzari).",
    en: "This venue's list of boxes is full ({limit} boxes).",
    es: "La lista de servidores de este local está llena ({limit} servidores).",
    "ca-ES": "La llista de servidors d’aquest local és plena ({limit} servidors).",
    "ca-ES-valencia": "La llista de servidors d’este local està plena ({limit} servidors).",
    "gl-ES": "A lista de servidores do local está chea ({limit} servidores).",
  },
  "mirror.standby_removed": {
    "eu-ES":
      "Waitron zerbitzari berriak lokal honetatik kendutako zerbitzari baten izenarekin egin du eskaera.",
    en: "The new box asked under the name of a box removed from this venue.",
    es: "El servidor nuevo lo pidió con el nombre de un servidor retirado de este local.",
    "ca-ES": "El servidor nou ha demanat incorporar-se amb el nom d’un servidor retirat del local.",
    "ca-ES-valencia":
      "El servidor nou ha demanat incorporar-se amb el nom d’un servidor retirat del local.",
    "gl-ES": "O novo servidor fixo a solicitude co nome dun servidor retirado do local.",
  },
  "mirror.standby_invalid": {
    "eu-ES": "Ezin izan da Waitron zerbitzari berriaren eskaera irakurri. Ez da ezer bidali.",
    en: "The new box's request could not be read, so nothing was sent.",
    es: "No se ha podido leer la solicitud del servidor nuevo, así que no se ha enviado nada.",
    "ca-ES": "No s’ha pogut llegir la sol·licitud del servidor nou i no s’ha enviat res.",
    "ca-ES-valencia": "No s’ha pogut llegir la sol·licitud del servidor nou i no s’ha enviat res.",
    "gl-ES": "Non se puido ler a solicitude do novo servidor. Non se enviou nada.",
  },
  // Setting up a venue (`apps/server/src/provision.ts`) and joining as a spare
  // (`apps/server/src/adopt.ts`) both record whether it is a preparation or the real venue; the
  // development demo seed (`apps/server/scripts/dev-setup.ts`) does not.
  "mirror.not_provisioned": {
    "eu-ES":
      "Waitron zerbitzari honek ez du jasota lokala prestaketakoa ala benetakoa den. Ezin da ordezko zerbitzarira kopiatu. Ez da ezer aldatu. Waitronen akatsa da.",
    en: "This box does not record whether this venue is a preparation venue or the real one, so it cannot be copied to a spare. Nothing was changed. This is a fault in Waitron.",
    es: "Este servidor no tiene registrado si este local es de preparación o el real, así que no se puede copiar a un servidor de reserva. No se ha cambiado nada. Es un fallo de Waitron.",
    "ca-ES":
      "Aquest servidor no té registrat si el local és de preparació o és el real, i no el pot copiar a un servidor de reserva. No s’ha canviat res. És un error de Waitron.",
    "ca-ES-valencia":
      "Este servidor no té registrat si el local és de preparació o és el real, i no el pot copiar a un servidor de reserva. No s’ha canviat res. És un error de Waitron.",
    "gl-ES":
      "Este servidor non ten rexistrado se o local está en preparación ou é real e non se pode copiar nun servidor de reserva. Non se cambiou nada. É un fallo de Waitron.",
  },
  "module.config_invalid": {
    "ca-ES":
      "No s’ha pogut fer l’operació perquè no s’ha pogut llegir la configuració d’un mòdul d’aquest servidor. No s’ha canviat res.",
    "ca-ES-valencia":
      "No s’ha pogut fer l’operació perquè no s’ha pogut llegir la configuració d’un mòdul d’este servidor. No s’ha canviat res.",
    en: "A module's settings on this box could not be read, so this could not be done. Nothing was changed.",
    es: "No se han podido leer los ajustes de un módulo en este servidor, así que no se ha podido hacer. No se ha cambiado nada.",
    "gl-ES": "Non se puideron ler os axustes dun módulo neste servidor. Non se cambiou nada.",
  },
  "membership.write_contended": {
    "eu-ES": "Aldaketa ez da gorde aldi berean Waitron zerbitzarien zerrenda aldatu delako.",
    en: "This change was not saved because the list of boxes changed at the same time.",
    es: "El cambio no se ha guardado porque la lista de servidores ha cambiado al mismo tiempo.",
    "ca-ES": "El canvi no s’ha desat perquè la llista de servidors ha canviat al mateix temps.",
    "gl-ES": "Non se gardou este cambio porque a lista de servidores cambiou ao mesmo tempo.",
  },
  "handover.request_invalid": {
    "eu-ES":
      "Beste Waitron zerbitzari bati lana eskualdatzeko eskaera ez zen baliozkoa. Ez da ezer aldatu.",
    en: "The request to hand the work over to another box was not valid, so nothing was changed.",
    es: "La solicitud para pasar el trabajo a otro servidor no era válida, así que no se ha cambiado nada.",
    "ca-ES": "La sol·licitud de traspàs a un altre servidor no era vàlida i no s’ha canviat res.",
    "gl-ES": "A solicitude de traspaso a outro servidor non era válida. Non se cambiou nada.",
  },
  "handover.step_out_of_order": {
    "eu-ES": "Eskualdatzea beste fase batean dago. Ezin da orain urrats hau egin.",
    en: "The handover is at a different stage, so this step cannot be taken now.",
    es: "El traspaso está en otra fase, así que este paso no se puede dar ahora.",
    "ca-ES": "El traspàs és en una altra fase i ara no es pot fer aquest pas.",
    "ca-ES-valencia": "El traspàs està en una altra fase i ara no es pot fer este pas.",
    "gl-ES": "O traspaso está noutra fase. Este paso non se pode realizar agora.",
  },
  "handover.operation_conflict": {
    "eu-ES": "Eskualdatze hau beste datu batzuekin hasi zen. Ez da ezer aldatu.",
    en: "This handover was already started with different details, so nothing was changed.",
    es: "Este traspaso ya se empezó con otros datos, así que no se ha cambiado nada.",
    "ca-ES": "Aquest traspàs ja s’havia iniciat amb altres dades i no s’ha canviat res.",
    "ca-ES-valencia": "Este traspàs ja s’havia iniciat amb altres dades i no s’ha canviat res.",
    "gl-ES": "Este traspaso xa se iniciou con outros datos. Non se cambiou nada.",
  },
  "handover.operation_in_progress": {
    "eu-ES": "Eskaera baztertu da eskualdatze bat martxan dagoelako.",
    en: "This request was refused because a handover is already in progress.",
    es: "La solicitud se ha rechazado porque ya hay un traspaso en curso.",
    "ca-ES": "S’ha rebutjat la sol·licitud perquè ja hi ha un traspàs en curs.",
    "ca-ES-valencia": "S’ha rebutjat la sol·licitud perquè ja hi ha un traspàs en curs.",
    "gl-ES": "A solicitude rexeitouse porque xa hai un traspaso en curso.",
  },
  "handover.return_outstanding": {
    "eu-ES":
      "Azken eskualdatzea aurreko Waitron zerbitzari nagusiak fakturazio-erregistroak eta lanorduak itzultzeko zain dago oraindik. Zerbitzari nagusi hau abiarazteko erabilitako kopiaren ondoren jasotako fakturazio-erregistroak eta lanorduak aurreko zerbitzarian soilik egongo dira itzuli arte.",
    en: "The last handover is still waiting for the old main box to return its invoice records and working hours. Invoice records and working hours recorded after the copy used to start this main box stay only on the old box until returned.",
    es: "El último traspaso sigue esperando a que el servidor principal anterior devuelva sus registros de facturación y horas trabajadas. Los registros y las horas posteriores a la copia con la que empezó este servidor principal solo están en el servidor anterior hasta que se devuelvan.",
    "ca-ES":
      "L’últim traspàs encara espera que el servidor principal anterior retorni els registres de facturació i les hores treballades. Els registres i les hores posteriors a la còpia amb què es va iniciar aquest servidor principal només són al servidor anterior fins que es retornin.",
    "ca-ES-valencia":
      "L’últim traspàs encara espera que el servidor principal anterior retorne els registres de facturació i les hores treballades. Els registres i les hores posteriors a la còpia amb què es va iniciar este servidor principal només estan en el servidor anterior fins que es retornen.",
    "gl-ES":
      "O último traspaso aínda agarda a que o servidor principal anterior devolva os rexistros de facturación e as horas traballadas. Os datos rexistrados despois da copia da que arrancou este servidor quedan só no servidor anterior ata que os devolva.",
  },
  "handover.reset_loss_unaccepted": {
    "eu-ES":
      "Aurreko Waitron zerbitzari nagusiak ez ditu fakturazio-erregistro eta lanordu guztiak itzuli. Ez zaio bere datuak ezabatzeko eskatu.",
    en: "The old main box has not returned all its invoice records and working hours, so it was not asked to wipe itself.",
    es: "El servidor principal anterior no ha devuelto todos sus registros de facturación y horas trabajadas, así que no se le ha pedido que se borre.",
    "ca-ES":
      "El servidor principal anterior encara no ha retornat tots els registres de facturació i totes les hores treballades, i no se li ha demanat que s’esborri.",
    "ca-ES-valencia":
      "El servidor principal anterior encara no ha retornat tots els registres de facturació i totes les hores treballades, i no se li ha demanat que s’esborre.",
    "gl-ES":
      "O servidor principal anterior non devolveu todos os rexistros de facturación e as horas traballadas, polo que non se lle pediu que borrase os seus datos.",
  },
  "handover.reset_not_previous_main": {
    "eu-ES":
      "Waitron zerbitzari nagusi honek ez zuen zuzenean aurreko zerbitzari nagusi horren lekua hartu. Ezin dio ezabatzeko agindurik bidali eta ez dio datuak ezabatzeko eskatu.",
    en: "This main box did not take over directly from that old main box, so it cannot send it the wipe, and it was not asked to wipe itself.",
    es: "Este servidor principal no sustituyó directamente a ese servidor principal anterior, así que no puede enviarle el borrado y no se le ha pedido que se borre.",
    "ca-ES":
      "Aquest servidor principal no va substituir directament el servidor principal anterior, així que no li pot enviar l’ordre d’esborrament i no se li ha demanat que s’esborri.",
    "ca-ES-valencia":
      "Este servidor principal no va substituir directament el servidor principal anterior, així que no li pot enviar l’orde d’esborrament i no se li ha demanat que s’esborre.",
    "gl-ES":
      "Este servidor principal non tomou o relevo directamente dese servidor. Non lle puido enviar a orde de borrado e non se lle pediu que borrase os seus datos.",
  },
  "handover.old_box_data_unavailable": {
    "eu-ES":
      "Waitron zerbitzari hori jada ez da aurreko zerbitzari nagusi gisa ageri. Ez da ezer deskargatu.",
    en: "That box is not listed as the old main box any more, so nothing was downloaded.",
    es: "Ese servidor ya no figura como el servidor principal anterior, así que no se ha descargado nada.",
    "ca-ES":
      "Aquest servidor ja no figura com a servidor principal anterior i no s’ha descarregat res.",
    "ca-ES-valencia":
      "Este servidor ja no figura com a servidor principal anterior i no s’ha descarregat res.",
    "gl-ES":
      "Ese servidor xa non figura como o servidor principal anterior. Non se descargou nada.",
  },
  "handover.old_box_data_wipe_ordered": {
    "eu-ES":
      "Aurreko Waitron zerbitzari nagusiari dagoeneko eskatu zaio datuak ezabatzeko. Ezin dira hemendik deskargatu.",
    en: "The old main box has already been asked to wipe itself, so its data can no longer be downloaded from here.",
    es: "Ya se ha pedido al servidor principal anterior que se borre, así que sus datos ya no se pueden descargar desde aquí.",
    "ca-ES":
      "Ja s’ha demanat al servidor principal anterior que s’esborri. Les seves dades ja no es poden descarregar des d’aquí.",
    "ca-ES-valencia":
      "Ja s’ha demanat al servidor principal anterior que s’esborre. Les seues dades ja no es poden descarregar des d’ací.",
    "gl-ES":
      "Xa se lle pediu ao servidor principal anterior que borrase os seus datos. Xa non se poden descargar desde aquí.",
  },
  "handover.old_box_unreachable": {
    "eu-ES":
      "Waitron zerbitzari honek ezin izan du aurreko zerbitzari nagusiarekin harremanetan jarri. Ez da ezer deskargatu.",
    en: "This box could not reach the old main box, so nothing was downloaded.",
    es: "Este servidor no ha podido comunicarse con el servidor principal anterior, así que no se ha descargado nada.",
    "ca-ES":
      "Aquest servidor no s’ha pogut comunicar amb el servidor principal anterior i no s’ha descarregat res.",
    "ca-ES-valencia":
      "Este servidor no s’ha pogut comunicar amb el servidor principal anterior i no s’ha descarregat res.",
    "gl-ES":
      "Este servidor non puido contactar co servidor principal anterior. Non se descargou nada.",
  },
  "handover.old_box_data_refused": {
    "eu-ES":
      "Aurreko Waitron zerbitzari nagusiak ez du zerbitzari honek egiazta dezakeen fitxategirik bidali. Ez da ezer deskargatu.",
    en: "The old main box did not send a file this box could check, so nothing was downloaded.",
    es: "El servidor principal anterior no ha enviado un archivo que este servidor pueda comprobar, así que no se ha descargado nada.",
    "ca-ES":
      "El servidor principal anterior no ha enviat cap fitxer que aquest servidor pugui comprovar i no s’ha descarregat res.",
    "ca-ES-valencia":
      "El servidor principal anterior no ha enviat cap fitxer que este servidor puga comprovar i no s’ha descarregat res.",
    "gl-ES":
      "O servidor principal anterior non enviou un ficheiro que este servidor puidese verificar. Non se descargou nada.",
  },
  "handover.old_box_data_busy": {
    "eu-ES":
      "Aurreko Waitron zerbitzari nagusiaren datuen beste deskarga bat martxan dago. Oraingoan ez da ezer deskargatu.",
    en: "Another download of the old main box's data is running, so nothing was downloaded this time.",
    es: "Ya hay otra descarga de los datos del servidor principal anterior en curso, así que esta vez no se ha descargado nada.",
    "ca-ES":
      "Ja hi ha una altra descàrrega de les dades del servidor principal anterior en curs. Aquesta vegada no s’ha descarregat res.",
    "ca-ES-valencia":
      "Ja hi ha una altra descàrrega de les dades del servidor principal anterior en curs. Esta vegada no s’ha descarregat res.",
    "gl-ES":
      "Xa hai outra descarga dos datos do servidor principal anterior en curso. Esta vez non se descargou nada.",
  },
  "handover.old_box_data_too_large": {
    "eu-ES":
      "Aurreko Waitron zerbitzari nagusiaren fitxategia handiegia da zerbitzari honetatik pasatzeko. Ez da ezer deskargatu.",
    en: "The old main box's file is too large to pass on through this box, so nothing was downloaded.",
    es: "El archivo del servidor principal anterior es demasiado grande para pasarlo por este servidor, así que no se ha descargado nada.",
    "ca-ES":
      "El fitxer del servidor principal anterior és massa gran per enviar-lo a través d’aquest servidor i no s’ha descarregat res.",
    "ca-ES-valencia":
      "El fitxer del servidor principal anterior és massa gran per a enviar-lo a través d’este servidor i no s’ha descarregat res.",
    "gl-ES":
      "O ficheiro do servidor principal anterior é demasiado grande para pasalo por este servidor. Non se descargou nada.",
  },
  "membership.node_not_replaced": {
    "eu-ES":
      "Waitron zerbitzari hori jada ez da ordeztutako zerbitzari nagusi gisa ageri. Ez zaio datuak ezabatzeko eskatu.",
    en: "That box is not listed as a replaced main box any more, so it was not asked to wipe itself.",
    es: "Ese servidor ya no figura como un servidor principal sustituido, así que no se le ha pedido que se borre.",
    "ca-ES":
      "Aquest servidor ja no figura com a servidor principal substituït. No se li ha demanat que s’esborri.",
    "ca-ES-valencia":
      "Este servidor ja no figura com a servidor principal substituït. No se li ha demanat que s’esborre.",
    "gl-ES":
      "Ese servidor xa non figura como principal substituído. Non se lle pediu que borrase os seus datos.",
  },
  "handover.return_not_outstanding": {
    "eu-ES":
      "Hemen ez dago Waitron zerbitzari horrek fakturazio-erregistroak eta lanorduak itzultzeko zain dagoen eskualdatzerik. Ez da ezer aldatu.",
    en: "No handover here is waiting for that box to return its invoice records and working hours, so nothing was changed.",
    es: "Ningún traspaso de este servidor está esperando a que ese servidor devuelva sus registros de facturación y horas trabajadas, así que no se ha cambiado nada.",
    "ca-ES":
      "Cap traspàs d’aquest servidor espera que aquell servidor retorni els registres de facturació i les hores treballades. No s’ha canviat res.",
    "ca-ES-valencia":
      "Cap traspàs d’este servidor espera que aquell servidor retorne els registres de facturació i les hores treballades. No s’ha canviat res.",
    "gl-ES":
      "Ningún traspaso de aquí está á espera de que ese servidor devolva os rexistros de facturación e as horas traballadas. Non se cambiou nada.",
  },
  // A fault in Waitron: a box records one restriction, a repeat carries the same values, and nothing
  // rewrites one.
  "handover.restriction_conflict": {
    "eu-ES":
      "Waitron zerbitzari honek dagoeneko erregistratu du lana eskualdatu duela, beste datu batzuekin. Erregistroa ez da aldatu. Waitronen akatsa da.",
    en: "This box has already recorded that it handed over its work, with different details, so the record was not changed. This is a fault in Waitron.",
    es: "Este servidor ya registró que pasó su trabajo a otro, con otros datos, así que el registro no se ha cambiado. Es un fallo de Waitron.",
    "ca-ES":
      "Aquest servidor ja ha registrat que ha traspassat el local, però amb altres dades. No s’ha modificat el registre. És un error de Waitron.",
    "ca-ES-valencia":
      "Este servidor ja ha registrat que ha traspassat el local, però amb altres dades. No s’ha modificat el registre. És un error de Waitron.",
    "gl-ES":
      "Este servidor xa rexistrou que fixo o traspaso con outros datos. O rexistro non se cambiou. É un fallo de Waitron.",
  },
  "provisioning.database_ahead": {
    "ca-ES": "La base de dades conté canvis que aquesta versió de Waitron no reconeix.",
    "ca-ES-valencia": "La base de dades conté canvis que esta versió de Waitron no reconeix.",
    "gl-ES": "A base de datos contén cambios que esta versión de Waitron non recoñece.",
    en: "The database contains changes this version of Waitron does not recognise.",
    es: "La base de datos contiene cambios que esta versión de Waitron no reconoce.",
  },
  "box.shutdown_in_progress": {
    "eu-ES": "Waitron zerbitzari hau itzaltzeko etenaldian dago.",
    en: "This box is paused for shutdown.",
    es: "Este servidor está en pausa para apagarse.",
    "ca-ES": "Aquest servidor està en pausa per a l’apagada.",
    "ca-ES-valencia": "Este servidor està en pausa per a l’apagada.",
    "gl-ES": "Este servidor está en pausa para apagarse.",
  },
  "box.shutdown_spare_unchecked": {
    "eu-ES":
      "Waitronek ezin izan du baieztatu ordezko Waitron zerbitzariak azken eguneratzea jaso duen.",
    en: "Waitron could not confirm that the spare box received the final update.",
    es: "Waitron no pudo confirmar que el servidor de reserva recibió la última actualización.",
    "ca-ES":
      "Waitron no ha pogut confirmar que el servidor de reserva hagi rebut l’última actualització.",
    "ca-ES-valencia":
      "Waitron no ha pogut confirmar que el servidor de reserva haja rebut l’última actualització.",
    "gl-ES":
      "Waitron non puido confirmar que o servidor de reserva recibise a última actualización.",
  },
  "box.shutdown_bucket_unchecked": {
    "eu-ES":
      "Waitronek ezin izan du baieztatu segurtasun-kopien kokapenak azken eguneratzea jaso duen.",
    en: "Waitron could not confirm that your backup location received the final update.",
    es: "Waitron no pudo confirmar que la ubicación de la copia de seguridad recibió la última actualización.",
    "ca-ES":
      "Waitron no ha pogut confirmar que l’última actualització hagi arribat a la ubicació de la còpia de seguretat.",
    "ca-ES-valencia":
      "Waitron no ha pogut confirmar que l’última actualització haja arribat a la ubicació de la còpia de seguretat.",
    "gl-ES":
      "Waitron non puido confirmar que a última actualización chegase á localización das copias de seguridade.",
  },
  "box.shutdown_unavailable": {
    "eu-ES":
      "Egiaztapen bidezko itzaltzea ez dago erabilgarri. Waitron zerbitzari nagusia behar da eta ez du segurtasun-kopiarik bidali behar Waitron Cloudera. Gordetako segurtasun-kopiek aktibo egon behar dute gutxienez helmuga batekin edo, gordetako ezarpenik ez badago, segurtasun-kopien gako zenbakiduna behar da. Lokalak beste zerbitzari bakarra izan dezake, eta nagusiarekin bat egindako ordezko bat izan behar du, nagusiaren eskura. Ezin dira batera egiaztatu ordezko zerbitzaria eta segurtasun-kopien kokapenera bidalitako zuzeneko kopia.",
    en: "Checked shutdown is unavailable. It requires the main box, and that box must not send backups to Waitron Cloud. It needs saved backups switched on with at least one destination, or a numbered backup key when there are no saved backup settings. If the venue has other boxes, there can only be one, and it must be a joined spare this box can reach. Checked shutdown cannot check a spare and a live backup to your backup location together.",
    es: "El apagado con comprobación no está disponible. Requiere el servidor principal, y que este no envíe copias a Waitron Cloud. Necesita que las copias guardadas estén activadas y tengan al menos un destino, o una clave de copia numerada si no hay ajustes de copia guardados. Si el local tiene otros servidores, solo puede haber uno y tiene que ser un servidor de reserva vinculado y accesible desde este servidor. El apagado con comprobación no puede verificar a la vez un servidor de reserva y una copia en directo en la ubicación de la copia de seguridad.",
    "ca-ES":
      "L’apagada amb comprovació no està disponible. Cal el servidor principal, i que no enviï còpies a Waitron Cloud. Calen còpies de seguretat activades amb almenys una destinació o, si no s’han configurat, una clau de còpia numerada. Si el local té altres servidors, només pot tenir un servidor de reserva vinculat i accessible des d’aquest servidor. L’apagada amb comprovació no pot comprovar alhora un servidor de reserva i una còpia en directe a la ubicació de la còpia de seguretat.",
    "ca-ES-valencia":
      "L’apagada amb comprovació no està disponible. Cal el servidor principal, i que no envie còpies a Waitron Cloud. Calen còpies de seguretat activades amb almenys una destinació o, si no s’han configurat, una clau de còpia numerada. Si el local té altres servidors, només pot tindre un servidor de reserva vinculat i accessible des d’este servidor. L’apagada amb comprovació no pot comprovar alhora un servidor de reserva i una còpia en directe a la ubicació de la còpia de seguretat.",
    "gl-ES":
      "O apagado con comprobación non está dispoñible. Require o servidor principal, e que este non envíe copias a Waitron Cloud. Fan falta copias gardadas activadas con polo menos un destino ou, se non hai axustes de copia gardados, unha chave de copia numerada. Se o local ten outros servidores, só pode haber un e debe ser un servidor de reserva incorporado ao que este servidor poida acceder. O apagado con comprobación non pode verificar á vez un servidor de reserva e unha copia en directo na túa localización das copias de seguridade.",
  },
  "handover.stepping_down": {
    "eu-ES":
      "Waitron zerbitzari honek ekintza baztertu du, lokala beste Waitron zerbitzari bati eskualdatzen ari zaiolako edo dagoeneko eskualdatu diolako.",
    en: "This box is handing over or has handed over the venue, so it refused this action.",
    es: "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción.",
    "ca-ES":
      "Aquest servidor està traspassant el servei del local o ja l’ha traspassat. Per això ha rebutjat l’acció.",
    "ca-ES-valencia":
      "Este servidor està traspassant el servici del local o ja l’ha traspassat. Per això ha rebutjat l’acció.",
    "gl-ES":
      "O servidor está a traspasar o servizo do local ou xa o traspasou. Rexeitou esta acción.",
  },
  "handover.known_handover": {
    "eu-ES": "Waitron zerbitzari honek dagoeneko eskualdatu du lokala.",
    en: "This box has already handed over the venue.",
    es: "Este servidor ya ha traspasado el local.",
    "ca-ES": "Aquest servidor ja ha traspassat el local.",
    "ca-ES-valencia": "Este servidor ja ha traspassat el local.",
    "gl-ES": "Este servidor xa traspasou o local.",
  },
  "handover.peer_unknown": {
    "eu-ES": "Waitron zerbitzari igorlea ez da fidagarria eskaera honetarako.",
    en: "The sending box is not trusted for this request.",
    es: "El servidor que envía la solicitud no está autorizado para hacerla.",
    "ca-ES": "El servidor que ha enviat la sol·licitud no està autoritzat a fer-la.",
    "ca-ES-valencia": "El servidor que ha enviat la sol·licitud no està autoritzat a fer-la.",
    "gl-ES": "O servidor que envía a solicitude non é de confianza para esta operación.",
  },
  "handover.not_stepped_down": {
    "eu-ES": "Aurreko Waitron zerbitzariak ez du baieztatu eskualdatze honetarako gelditu denik.",
    en: "The old box has not confirmed that it stopped for this handover.",
    es: "El servidor antiguo no ha confirmado que se haya detenido para este traspaso.",
    "ca-ES":
      "El servidor principal anterior no ha confirmat que s’hagi aturat per a aquest traspàs.",
    "ca-ES-valencia":
      "El servidor principal anterior no ha confirmat que s’haja aturat per a este traspàs.",
    "gl-ES": "O servidor anterior aínda non confirmou que se detivese para este traspaso.",
  },
  "handover.operation_unknown": {
    "eu-ES": "Waitron zerbitzari horrek ez du eskualdatze honen erregistrorik.",
    en: "That box has no record of this handover.",
    es: "Ese servidor no tiene constancia de este traspaso.",
    "ca-ES": "Aquest servidor no té constància del traspàs.",
    "ca-ES-valencia": "Este servidor no té constància del traspàs.",
    "gl-ES": "Ese servidor non ten rexistro deste traspaso.",
  },
  "handover.final_copy_changed": {
    "eu-ES":
      "Aurreko Waitron zerbitzariko lokalaren datuak azken kopia egin ondoren aldatu dira. Beste kopia bat eskatzen ari da.",
    en: "The old box’s venue data changed after its final copy was made. Another copy is being requested.",
    es: "Los datos del local en el servidor antiguo han cambiado después de hacer su copia final. Se está solicitando otra copia.",
    "ca-ES":
      "Les dades del local al servidor principal anterior han canviat després de fer la còpia final. Se’n demana una altra.",
    "gl-ES":
      "Os datos do local no servidor anterior cambiaron despois da copia final. Estase a solicitar outra copia.",
  },
  "handover.source_unreachable": {
    "eu-ES":
      "Waitron zerbitzari honek ezin izan du eskualdatzearen urrats hau osatu. Berez saiatuko da berriro.",
    en: "This box could not complete this handover step. It retries by itself.",
    es: "Este servidor no ha podido completar este paso del traspaso. Lo reintenta solo.",
    "ca-ES":
      "Aquest servidor no ha pogut completar aquest pas del traspàs. Ho torna a provar automàticament.",
    "ca-ES-valencia":
      "Este servidor no ha pogut completar este pas del traspàs. Ho torna a provar automàticament.",
    "gl-ES":
      "Este servidor non puido completar este paso do traspaso. Volverá tentalo automaticamente.",
  },
  "handover.not_a_spare": {
    "eu-ES": "Waitron zerbitzari hau ez da ordezkoa eta ezin du eskualdatzea onartu.",
    en: "This box is not a spare and cannot accept this handover.",
    es: "Este servidor no es de reserva y no puede aceptar este traspaso.",
    "ca-ES": "Aquest servidor no és de reserva i no pot acceptar el traspàs.",
    "ca-ES-valencia": "Este servidor no és de reserva i no pot acceptar el traspàs.",
    "gl-ES": "Este servidor non é de reserva e non pode aceptar o traspaso.",
  },
  "handover.promotion_running": {
    "eu-ES":
      "Waitron zerbitzari hau nagusi bihurtzen ari da. Ez du eskualdatzea onartu. Ez da ezer aldatu.",
    en: "This box is being made the main box right now, so it did not accept this handover. Nothing was changed.",
    es: "Este servidor está pasando a ser el servidor principal en este momento, así que no ha aceptado el traspaso. No se ha cambiado nada.",
    "ca-ES":
      "Aquest servidor està passant a ser el servidor principal i no ha acceptat el traspàs. No s’ha canviat res.",
    "ca-ES-valencia":
      "Este servidor està passant a ser el servidor principal i no ha acceptat el traspàs. No s’ha canviat res.",
    "gl-ES":
      "Este servidor está a pasar a principal e non aceptou o traspaso. Non se cambiou nada.",
  },
  "handover.membership_mismatch": {
    "eu-ES":
      "Waitron zerbitzariak ez datoz bat lokalari edo zerbitzarien zerrendari dagokienez, edo igorlea ez da nagusi gisa ageri.",
    en: "The boxes disagree about the venue or its list of boxes, or the sender is not listed as main.",
    es: "Los servidores no coinciden en el local o en su lista de servidores, o el remitente no figura como principal.",
    "ca-ES":
      "Els servidors no coincideixen sobre quin és el local o quins servidors hi ha a la llista, o bé el servidor que ha enviat la sol·licitud no hi figura com a principal.",
    "ca-ES-valencia":
      "Els servidors no coincidixen sobre quin és el local o quins servidors hi ha en la llista, o bé el servidor que ha enviat la sol·licitud no hi figura com a principal.",
    "gl-ES":
      "Os servidores non coinciden nos datos do local ou na súa lista de servidores, ou o que envía a solicitude non figura como principal.",
  },
  "handover.not_main_box": {
    "eu-ES": "Waitron zerbitzari hau ez da nagusia.",
    en: "This box is not the main box.",
    es: "Este servidor no es el principal.",
    "ca-ES": "Aquest servidor no és el principal.",
    "ca-ES-valencia": "Este servidor no és el principal.",
    "gl-ES": "Este non é o servidor principal.",
  },
  "handover.venue_not_supported": {
    "eu-ES":
      "Lokal honek fakturak aurkezteko erabiltzen duen moduak ez du oraindik eskualdatzea onartzen.",
    en: "This venue’s way of filing invoices does not support handover yet.",
    es: "La forma de presentar facturas de este local aún no admite el traspaso.",
    "ca-ES": "La manera com aquest local presenta les factures encara no admet el traspàs.",
    "ca-ES-valencia": "La manera com este local presenta les factures encara no admet el traspàs.",
    "gl-ES": "O modo de presentar facturas deste local aínda non admite o traspaso.",
  },
  "handover.destination_not_spare": {
    "eu-ES": "Waitron zerbitzari hori ez da ordezko gisa ageri.",
    en: "That box is not listed as a spare.",
    es: "Ese servidor no figura como reserva.",
    "ca-ES": "El servidor triat no figura com a servidor de reserva.",
    "ca-ES-valencia": "El servidor triat no figura com a servidor de reserva.",
    "gl-ES": "Ese servidor non figura como reserva.",
  },
  "handover.destination_not_joined": {
    "eu-ES": "Ordezko Waitron zerbitzari horrek ez du oraindik lokal honekin bat egiten amaitu.",
    en: "That spare has not finished joining this venue.",
    es: "Ese servidor de reserva no ha terminado de unirse a este local.",
    "ca-ES": "Aquest servidor de reserva encara no s’ha acabat d’incorporar al local.",
    "ca-ES-valencia": "Este servidor de reserva encara no s’ha acabat d’incorporar al local.",
    "gl-ES": "O servidor de reserva aínda non rematou de incorporarse ao local.",
  },
  "handover.destination_unaddressable": {
    "eu-ES": "Ordezko Waitron zerbitzariak ez du bere helbiderik zerbitzari honen zerrendan.",
    en: "The spare has no separate address on this box’s list.",
    es: "El servidor de reserva no tiene una dirección propia en la lista de este servidor.",
    "ca-ES": "El servidor de reserva no té cap adreça pròpia a la llista d’aquest servidor.",
    "ca-ES-valencia":
      "El servidor de reserva no té cap adreça pròpia en la llista d’este servidor.",
    "gl-ES": "O servidor de reserva non ten un enderezo propio na lista deste servidor.",
  },
  "handover.destination_unreachable": {
    "eu-ES": "Ordezko Waitron zerbitzariak ez du erantzun egiaztagarririk eman.",
    en: "The spare did not give a verifiable answer.",
    es: "El servidor de reserva no ha dado una respuesta verificable.",
    "ca-ES": "El servidor de reserva no ha donat cap resposta que es pugui verificar.",
    "ca-ES-valencia": "El servidor de reserva no ha donat cap resposta que es puga verificar.",
    "gl-ES": "O servidor de reserva non deu unha resposta verificable.",
  },
  "handover.restarted_before_stepdown": {
    "eu-ES":
      "Eskualdatzea bertan behera geratu da Waitron zerbitzari honek lana eskualdatu aurretik.",
    en: "This handover was cancelled before this box handed over.",
    es: "Este traspaso se canceló antes de que este servidor cediera el local.",
    "ca-ES": "El traspàs s’ha cancel·lat abans que aquest servidor traspassés el local.",
    "ca-ES-valencia": "El traspàs s’ha cancel·lat abans que este servidor traspassara el local.",
    "gl-ES": "Cancelouse o traspaso antes de que este servidor cedese o control.",
  },
  "handover.superseded_during_start": {
    "eu-ES":
      "Beste Waitron zerbitzari batek hartu du lekukoa edo lokalaren zerbitzari-zerrenda aldatu da.",
    en: "Another box took over or the venue’s list of boxes changed.",
    es: "Otro servidor ha pasado a llevar el local o ha cambiado la lista de servidores.",
    "ca-ES": "Un altre servidor ha pres el relleu o la llista de servidors ha canviat.",
    "ca-ES-valencia": "Un altre servidor ha pres el relleu o la llista de servidors ha canviat.",
    "gl-ES": "Outro servidor tomou o relevo ou cambiou a lista de servidores do local.",
  },
  "handover.membership_changed": {
    "eu-ES": "Lokalaren datuak edo Waitron zerbitzarien zerrenda aldatu dira eskualdatzean.",
    en: "The venue’s details or its list of boxes changed during this handover.",
    es: "Los datos del local o su lista de servidores han cambiado durante el traspaso.",
    "ca-ES": "Durant el traspàs han canviat les dades del local o la llista de servidors.",
    "ca-ES-valencia": "Durant el traspàs han canviat les dades del local o la llista de servidors.",
    "gl-ES": "Durante o traspaso cambiaron os datos do local ou a súa lista de servidores.",
  },
  "handover.backup_settings_differ": {
    "eu-ES":
      "Ordezko Waitron zerbitzariak ez ditu zerbitzari honen segurtasun-kopien ezarpenak eta ez du eskualdatzea onartu. Zerbitzari honek saltzen jarraitzen du eta berez bidaltzen dizkio ezarpenak ordezkoari.",
    en: "The spare does not hold this box's backup settings, so it did not accept the handover. This box keeps selling, and sends the spare its settings by itself.",
    es: "El servidor de reserva no tiene los ajustes de copia de seguridad de este servidor, así que no ha aceptado el traspaso. Este servidor sigue vendiendo y le envía sus ajustes solo.",
    "ca-ES":
      "El servidor de reserva no té els ajustos de les còpies de seguretat d’aquest servidor i no ha acceptat el traspàs. Aquest servidor continua fent vendes i li envia els ajustos automàticament.",
    "ca-ES-valencia":
      "El servidor de reserva no té els ajustos de les còpies de seguretat d’este servidor i no ha acceptat el traspàs. Este servidor continua fent vendes i li envia els ajustos automàticament.",
    "gl-ES":
      "O servidor de reserva non ten a configuración de copias deste servidor e non aceptou o traspaso. Este servidor segue vendendo e envíalle automaticamente a súa configuración ao de reserva.",
  },
  "handover.modules_differ": {
    "eu-ES": "Bi Waitron zerbitzariek software edo modulu aktibo desberdinak dituzte.",
    en: "The two boxes have different software or enabled modules.",
    es: "Los dos servidores tienen programas o módulos activados distintos.",
    "ca-ES": "Els dos servidors tenen programari o mòduls activats diferents.",
    "ca-ES-valencia": "Els dos servidors tenen programari o mòduls activats diferents.",
    "gl-ES": "Os servidores teñen software ou módulos activos diferentes.",
  },
  "handover.key_ring_mismatch": {
    "eu-ES":
      "Ordezko Waitron zerbitzariari lokal honetarako behar den zifratze-gako bat falta zaio edo beste bat dauka.",
    en: "The spare has a missing or different encryption key needed for this venue.",
    es: "Al servidor de reserva le falta una clave de cifrado necesaria para este local o tiene una distinta.",
    "ca-ES":
      "Al servidor de reserva li falta una clau de xifratge necessària per a aquest local o en té una de diferent.",
    "ca-ES-valencia":
      "Al servidor de reserva li falta una clau de xifratge necessària per a este local o en té una de diferent.",
    "gl-ES":
      "Ao servidor de reserva fáltalle unha chave de cifrado necesaria para o local ou ten unha distinta.",
  },
  "handover.source_check_failed": {
    "eu-ES":
      "Waitron zerbitzari honek ezin izan ditu lokalaren datuak egiaztatu eskualdatzeko. Salmentek hemen jarraitzen dute.",
    en: "This box could not verify the venue data for handover. Sales continue here.",
    es: "Este servidor no ha podido verificar los datos del local para el traspaso. Las ventas continúan aquí.",
    "ca-ES":
      "Aquest servidor no ha pogut verificar les dades del local per al traspàs. Les vendes continuen aquí.",
    "ca-ES-valencia":
      "Este servidor no ha pogut verificar les dades del local per al traspàs. Les vendes continuen ací.",
    "gl-ES":
      "Este servidor non puido verificar os datos do local para o traspaso. As vendas continúan aquí.",
  },
  "handover.settings_unreadable": {
    "eu-ES":
      "Waitron zerbitzari honek ezin izan ditu eskualdatzeko behar diren ezarpenak irakurri.",
    en: "This box could not read the settings needed for handover.",
    es: "Este servidor no ha podido leer los ajustes necesarios para el traspaso.",
    "ca-ES": "Aquest servidor no ha pogut llegir els ajustos necessaris per al traspàs.",
    "ca-ES-valencia": "Este servidor no ha pogut llegir els ajustos necessaris per al traspàs.",
    "gl-ES": "Este servidor non puido ler a configuración necesaria para o traspaso.",
  },
  "handover.destination_settings_unreadable": {
    "eu-ES":
      "Ordezko Waitron zerbitzariak ezin izan ditu eskualdatzeko behar diren ezarpenak irakurri.",
    en: "The spare could not read the settings needed for handover.",
    es: "El servidor de reserva no ha podido leer los ajustes necesarios para el traspaso.",
    "ca-ES": "El servidor de reserva no ha pogut llegir els ajustos necessaris per al traspàs.",
    "ca-ES-valencia":
      "El servidor de reserva no ha pogut llegir els ajustos necessaris per al traspàs.",
    "gl-ES": "O servidor de reserva non puido ler a configuración necesaria para o traspaso.",
  },
  "handover.settings_changed": {
    "eu-ES": "Waitron zerbitzari honen ezarpenak eskualdatzean aldatu dira.",
    en: "This box’s settings changed during the handover.",
    es: "Los ajustes de este servidor han cambiado durante el traspaso.",
    "ca-ES": "Els ajustos d’aquest servidor han canviat durant el traspàs.",
    "ca-ES-valencia": "Els ajustos d’este servidor han canviat durant el traspàs.",
    "gl-ES": "A configuración deste servidor cambiou durante o traspaso.",
  },
  "handover.indicator_untrusted": {
    "eu-ES":
      "Ezin izan da egiaztatu azken kopiaren deskribapena aurreko Waitron zerbitzaritik datorrenik.",
    en: "The final copy’s description could not be verified as coming from the old box.",
    es: "No se ha podido verificar que la descripción de la copia final venga del servidor antiguo.",
    "ca-ES":
      "No s’ha pogut verificar que la descripció de la còpia final provingui del servidor principal anterior.",
    "ca-ES-valencia":
      "No s’ha pogut verificar que la descripció de la còpia final provinga del servidor principal anterior.",
    "gl-ES": "Non se puido verificar que a descrición da copia final viñese do servidor anterior.",
  },
  "handover.copy_mismatch": {
    "eu-ES":
      "Kopia hau ez da eskualdatze honetarako berretsi. Eskualdatze kontrolatuak berriro eskuratuko du. Larrialdiko berrabiarazte baten ondoren, aldaketa-orriak kopia berriro egiaztatzen du. Aldatutako kopiak ezin du gordetako aldaketa hasi.",
    en: "This copy has not been confirmed for this handover. A controlled handover fetches it again. After an emergency restart, the switch page checks the copy again; a changed copy cannot start a saved switch.",
    es: "Esta copia no está confirmada para este traspaso. Un traspaso controlado vuelve a pedirla. Tras reiniciar durante una emergencia, la página de cambio vuelve a comprobar la copia; una copia que haya cambiado no puede iniciar un cambio guardado.",
    "ca-ES":
      "Aquesta còpia no està confirmada per a aquest traspàs. En un traspàs controlat, es torna a descarregar. Després d’un reinici d’emergència, la pàgina de canvi torna a comprovar la còpia. Si ha canviat, no es pot iniciar el canvi desat.",
    "ca-ES-valencia":
      "Esta còpia no està confirmada per a este traspàs. En un traspàs controlat, es torna a descarregar. Després d’un reinici d’emergència, la pàgina de canvi torna a comprovar la còpia. Si ha canviat, no es pot iniciar el canvi desat.",
    "gl-ES":
      "Esta copia non se confirmou para o traspaso. Nun traspaso controlado vólvese descargar. Tras un reinicio de emerxencia, a páxina de cambio comproba a copia de novo. Se a copia cambiou, non pode iniciar un cambio gardado.",
  },
  "handover.copy_damaged": {
    "eu-ES":
      "Kopia honek ez du datu-basearen egiaztapena gainditu. Eskualdatze kontrolatuak beste kopia bat eskatzen du, baina horrek ezin ditu aurreko Waitron zerbitzariko datu baliogabeak konpondu.",
    en: "This copy failed its database check. A controlled handover requests another copy, but that cannot repair invalid data on the old box.",
    es: "Esta copia no ha superado la comprobación de su base de datos. Un traspaso controlado pide otra copia, pero eso no repara datos inválidos en el servidor antiguo.",
    "ca-ES":
      "La còpia no ha superat la comprovació de la base de dades. En un traspàs controlat, se’n demana una altra, però això no corregeix les dades incorrectes del servidor principal anterior.",
    "ca-ES-valencia":
      "La còpia no ha superat la comprovació de la base de dades. En un traspàs controlat, se’n demana una altra, però això no corregix les dades incorrectes del servidor principal anterior.",
    "gl-ES":
      "A copia non superou a comprobación da base de datos. Nun traspaso controlado solicítase outra copia, pero iso non corrixe datos non válidos no servidor anterior.",
  },
  "handover.chain_broken": {
    "eu-ES":
      "Kopia honetako erregistroek ez dute egiaztapena gainditu. Waitron zerbitzari honek ez du lekukoa hartu.",
    en: "The records in this copy failed their check, so this box has not taken over.",
    es: "Los registros de esta copia no han superado su comprobación, así que este servidor no ha tomado el relevo.",
    "ca-ES":
      "Els registres d’aquesta còpia no han superat la comprovació. Aquest servidor no ha pres el relleu.",
    "ca-ES-valencia":
      "Els registres d’esta còpia no han superat la comprovació. Este servidor no ha pres el relleu.",
    "gl-ES":
      "Os rexistros da copia non superaron a comprobación. Este servidor non tomou o relevo.",
  },
  "handover.preparation_state_too_large": {
    "eu-ES":
      "Gordetako modulu-prestaketek ez dute behar adina leku uzten eskualdatzea onartzeko. Waitronen akatsa da. Kopia berarekin berriz saiatzeak ez du fitxategia txikituko.",
    en: "The saved module preparations leave too little room to accept this handover. This is a fault in Waitron; retrying the same copy will not make that file smaller.",
    es: "Los preparativos de módulos guardados dejan demasiado poco espacio para aceptar este traspaso. Es un fallo de Waitron; reintentar con la misma copia no reduce ese archivo.",
    "ca-ES":
      "Les dades desades de preparació dels mòduls ocupen massa espai per acceptar el traspàs. És un error de Waitron. Tornar-ho a provar amb la mateixa còpia no redueix la mida del fitxer.",
    "ca-ES-valencia":
      "Les dades desades de preparació dels mòduls ocupen massa espai per a acceptar el traspàs. És un error de Waitron. Tornar-ho a provar amb la mateixa còpia no reduïx la mida del fitxer.",
    "gl-ES":
      "Os datos gardados de preparación dos módulos ocupan demasiado espazo para aceptar o traspaso. É un fallo de Waitron. Volver tentalo coa mesma copia non reduce o tamaño do ficheiro.",
  },
  "handover.summary_mismatch": {
    "eu-ES":
      "Kopiaren edukia ez dator bat aurreko Waitron zerbitzariaren deskribapenarekin. Egiaztapena errepikatzeak ez du kopia konpontzen.",
    en: "The copy’s contents do not match the old box’s description. Repeating the check does not repair that copy.",
    es: "El contenido de la copia no coincide con la descripción del servidor antiguo. Repetir la comprobación no repara esa copia.",
    "ca-ES":
      "El contingut de la còpia no coincideix amb la descripció del servidor principal anterior. Repetir la comprovació no repara la còpia.",
    "ca-ES-valencia":
      "El contingut de la còpia no coincidix amb la descripció del servidor principal anterior. Repetir la comprovació no repara la còpia.",
    "gl-ES":
      "O contido da copia non coincide coa descrición do servidor anterior. Repetir a comprobación non arranxa a copia.",
  },
  "handover.summary_unreadable": {
    "eu-ES": "Waitron zerbitzari honek ezin izan du kopiaren edukia irakurri egiaztatzeko.",
    en: "This box could not read the copy’s contents to check them.",
    es: "Este servidor no ha podido leer el contenido de la copia para comprobarlo.",
    "ca-ES": "Aquest servidor no ha pogut llegir el contingut de la còpia per comprovar-lo.",
    "ca-ES-valencia":
      "Este servidor no ha pogut llegir el contingut de la còpia per a comprovar-lo.",
    "gl-ES": "Este servidor non puido ler o contido da copia para comprobalo.",
  },
  "handover.copy_lacks_destination": {
    "eu-ES":
      "Kopia honetan ez dago ordezko Waitron zerbitzari honen erregistro erabilgarririk. Eskualdatze kontrolatuak bat egiten amaitu duen ordezko zerbitzaria behar du.",
    en: "This copy has no usable record of this spare. A controlled handover needs a spare that has finished joining.",
    es: "Esta copia no tiene un registro válido de este servidor de reserva. Un traspaso controlado requiere un servidor de reserva que haya terminado de unirse.",
    "ca-ES":
      "La còpia no conté cap registre vàlid d’aquest servidor de reserva. Per a un traspàs controlat cal que el servidor de reserva ja s’hagi incorporat al local.",
    "ca-ES-valencia":
      "La còpia no conté cap registre vàlid d’este servidor de reserva. Per a un traspàs controlat cal que el servidor de reserva ja s’haja incorporat al local.",
    "gl-ES":
      "A copia non contén un rexistro utilizable deste servidor de reserva. O traspaso controlado require que o servidor de reserva xa estea incorporado.",
  },
  "handover.authoriser_not_permitted": {
    "eu-ES": `Kopia honetan, eskualdatzea baimendu duen pertsonak ez du «${basqueUsersAndAccessRoles["permission.node.manage"]}» baimena.`,
    en: "The person who authorised this handover lacks Manage boxes permission in this copy.",
    es: "La persona que autorizó este traspaso no tiene permiso de Gestionar servidores en esta copia.",
    "ca-ES": `En aquesta còpia, la persona que ha autoritzat el traspàs no té el permís «${catalanUsersAndAccessRoles["permission.node.manage"]}».`,
    "ca-ES-valencia": `En esta còpia, la persona que ha autoritzat el traspàs no té el permís «${catalanUsersAndAccessRoles["permission.node.manage"]}».`,
    "gl-ES": `Nesta copia, a persoa que autorizou o traspaso non ten o permiso «${galicianUsersAndAccessRoles["permission.node.manage"]}».`,
  },
  "handover.preparation_state_unusable": {
    "eu-ES":
      "Waitron zerbitzari honek ezin du moduluak prestatzeko fitxategia irakurri edo bertan daturik gehitu. Ez du onartutako kopia bere lekuan jarri. Waitronen edo diskoaren akatsa da.",
    en: "This box cannot read or add to its module preparation file, so it has not placed the accepted copy. This is a fault in Waitron or this box’s disk.",
    es: "Este servidor no puede leer o ampliar su archivo de preparación de módulos, así que no ha colocado la copia aceptada. Es un fallo de Waitron o del disco de este servidor.",
    "ca-ES":
      "Aquest servidor no pot llegir ni ampliar el fitxer de preparació dels mòduls. No ha pogut posar la còpia acceptada al seu lloc. És un error de Waitron o del disc del servidor.",
    "ca-ES-valencia":
      "Este servidor no pot llegir ni ampliar el fitxer de preparació dels mòduls. No ha pogut posar la còpia acceptada al seu lloc. És un error de Waitron o del disc del servidor.",
    "gl-ES":
      "Este servidor non pode ler nin ampliar o ficheiro de preparación dos módulos. A copia aceptada aínda non está no seu sitio. É un fallo de Waitron ou do disco do servidor.",
  },
  "handover.placement_failed": {
    "eu-ES":
      "Waitron zerbitzari honek ezin izan du lokalaren kopia onartua bere lekuan jarri. Kopia gordeta dago.",
    en: "This box could not put the copy of the venue it accepted in place. The copy is kept.",
    es: "Este servidor no pudo poner en su sitio la copia del local que aceptó. La copia se conserva.",
    "ca-ES":
      "Aquest servidor no ha pogut posar la còpia acceptada del local al seu lloc. La còpia es conserva.",
    "ca-ES-valencia":
      "Este servidor no ha pogut posar la còpia acceptada del local al seu lloc. La còpia es conserva.",
    "gl-ES":
      "Este servidor non puido colocar no seu sitio a copia aceptada do local. A copia consérvase.",
  },
  "handover.placement_no_room": {
    "eu-ES":
      "Waitron zerbitzari honen diskoan ez dago tokirik lokalaren kopia onartuarentzat. Beste kopia oso baterako tokia behar da. Kopia gordeta dago.",
    en: "This box's disk has no room for the copy of the venue it accepted: it needs room for one more whole copy. The copy is kept.",
    es: "El disco de este servidor no tiene sitio para la copia del local que aceptó: necesita sitio para otra copia entera. La copia se conserva.",
    "ca-ES":
      "Al disc d’aquest servidor no hi ha prou espai per a la còpia acceptada del local. Hi ha de cabre una altra còpia sencera. La còpia acceptada es conserva.",
    "ca-ES-valencia":
      "Al disc d’este servidor no hi ha prou espai per a la còpia acceptada del local. Hi ha de cabre una altra còpia sencera. La còpia acceptada es conserva.",
    "gl-ES":
      "O disco deste servidor precisa espazo para outra copia completa do local. A copia aceptada consérvase.",
  },
  "handover.no_room_at_offer": {
    "eu-ES":
      "Ordezko Waitron zerbitzariak ezin izan du baieztatu lokalaren bi kopia osotarako eta zerbitzaria abiarazteko behar den leku librerako tokia duenik. Saiakera amaitu da. Zerbitzari nagusiak saltzen jarraitzen du.",
    en: "The spare could not confirm room for two whole copies of the venue plus space kept free so the box can start. This attempt has ended while the main box keeps selling.",
    es: "El servidor de reserva no ha podido confirmar sitio para dos copias enteras del local y el espacio que se mantiene libre para que el servidor pueda arrancar. Este intento ha terminado y el servidor principal sigue vendiendo.",
    "ca-ES":
      "El servidor de reserva no ha pogut confirmar que hi caben dues còpies senceres del local, a més de l’espai que ha de quedar lliure perquè pugui arrencar. Aquest intent s’ha acabat i el servidor principal continua fent vendes.",
    "ca-ES-valencia":
      "El servidor de reserva no ha pogut confirmar que hi caben dues còpies senceres del local, a més de l’espai que ha de quedar lliure perquè puga arrancar. Este intent s’ha acabat i el servidor principal continua fent vendes.",
    "gl-ES":
      "O servidor de reserva non puido confirmar que teña espazo para dúas copias completas do local e para o espazo libre que precisa ao arrancar. O intento acabou e o servidor principal segue vendendo.",
  },
  "handover.no_room_to_place": {
    "eu-ES":
      "Waitron zerbitzari honen diskoan ez dago tokirik lokalaren kopia onartua bere lekuan jartzeko. Tokia dagoenean aurreko zerbitzariari erregistroak aurkezteari uzteko eskatuko dio. Aurreko zerbitzariak geldirik jarraitzen du.",
    en: "This box's disk has no room to put the accepted copy of the venue in place. It asks the old box to give up filing once there is room. The old box stays stopped.",
    es: "El disco de este servidor no tiene sitio para poner en su sitio la copia aceptada del local. Pedirá al servidor antiguo que ceda el envío de registros cuando haya sitio. El servidor antiguo sigue detenido.",
    "ca-ES":
      "No hi ha prou espai al disc per posar la còpia acceptada del local al seu lloc. Quan hi hagi espai, aquest servidor demanarà al servidor principal anterior que li cedeixi l’enviament de registres fiscals. El servidor principal anterior continua aturat.",
    "ca-ES-valencia":
      "No hi ha prou espai al disc per a posar la còpia acceptada del local al seu lloc. Quan hi haja espai, este servidor demanarà al servidor principal anterior que li cedisca l’enviament de registres fiscals. El servidor principal anterior continua aturat.",
    "gl-ES":
      "Non hai espazo no disco para colocar a copia aceptada. Cando haxa espazo, este servidor pediralle ao anterior que ceda o envío de rexistros fiscais. O servidor anterior segue detido.",
  },
  "handover.accepted_copy_missing": {
    "eu-ES":
      "Onartutako kopia jada ez dago Waitron zerbitzari honen diskoan. Waitronen edo diskoaren akatsa da.",
    en: "The accepted copy is no longer on this box’s disk. This is a fault in Waitron or this box’s disk.",
    es: "La copia aceptada ya no está en el disco de este servidor. Es un fallo de Waitron o del disco de este servidor.",
    "ca-ES":
      "La còpia acceptada ja no és al disc d’aquest servidor. És un error de Waitron o del disc del servidor.",
    "ca-ES-valencia":
      "La còpia acceptada ja no és al disc d’este servidor. És un error de Waitron o del disc del servidor.",
    "gl-ES":
      "A copia aceptada xa non está no disco deste servidor. É un fallo de Waitron ou do disco do servidor.",
  },
  "handover.source_no_longer_main": {
    "eu-ES":
      "Waitron zerbitzari honen zerrendan aurreko zerbitzaria jada ez da nagusi gisa ageri. Zerbitzari honek ez du haren lekua hartu.",
    en: "This box's list of boxes no longer has the old box as the main box, so this box has not taken over from it.",
    es: "La lista de servidores de este servidor ya no tiene al servidor antiguo como servidor principal, así que este servidor no ha asumido sus funciones.",
    "ca-ES":
      "El servidor anterior ja no figura com a principal a la llista d’aquest servidor. Aquest servidor no ha pres el relleu.",
    "ca-ES-valencia":
      "El servidor anterior ja no figura com a principal a la llista d’este servidor. Este servidor no ha pres el relleu.",
    "gl-ES":
      "O servidor anterior xa non figura como principal na lista deste servidor. Este servidor non tomou o relevo.",
  },
  "handover.relinquishment_invalid": {
    "eu-ES":
      "Aurreko Waitron zerbitzariaren erantzunak ez dio zerbitzari honi erregistroak aurkezteko ardura eskualdatu onartutako kopiarako. Ez du lekukoa hartu. Aurreko zerbitzariari eskatzen jarraitzen du.",
    en: "The old box's answer did not hand filing to this box for the copy it accepted, so this box has not taken over. It keeps asking the old box.",
    es: "La respuesta del servidor antiguo no le cede a este servidor el envío de registros de la copia que aceptó, así que este servidor no ha asumido el envío. Sigue preguntando al servidor antiguo.",
    "ca-ES":
      "La resposta del servidor principal anterior no ha cedit a aquest servidor l’enviament de registres fiscals de la còpia acceptada. Aquest servidor no ha pres el relleu i continua demanant la cessió.",
    "ca-ES-valencia":
      "La resposta del servidor principal anterior no ha cedit a este servidor l’enviament de registres fiscals de la còpia acceptada. Este servidor no ha pres el relleu i continua demanant la cessió.",
    "gl-ES":
      "A resposta do servidor anterior non cedeu o envío de rexistros fiscais para a copia aceptada. Este servidor non tomou o relevo e segue preguntándolle ao anterior.",
  },
  "handover.summary_failed": {
    "eu-ES":
      "Aurreko Waitron zerbitzariak ezin izan du lokalaren datuen zati bat azken kopiatik irakurri. Ez du kopiarik edo deskribapenik bidali. Lokalaren datuak ez dira aldatu. Berriro eskatuz gero, kopia berri bat egin eta irakurriko du.",
    en: "The old box could not read part of the venue's data from its final copy, so it sent neither the copy nor its description. Its venue data is unchanged. Asking again makes it take a new copy and read that.",
    es: "El servidor antiguo no ha podido leer parte de los datos del local en su copia final, así que no ha enviado ni la copia ni su descripción. Sus datos del local no han cambiado. Si se vuelve a pedir, hará una copia nueva y la leerá.",
    "ca-ES":
      "El servidor principal anterior no ha pogut llegir part de les dades del local a la còpia final. No ha enviat ni la còpia ni la descripció. Les dades del local no han canviat. Amb cada nova sol·licitud fa una còpia nova i la llegeix.",
    "ca-ES-valencia":
      "El servidor principal anterior no ha pogut llegir part de les dades del local a la còpia final. No ha enviat ni la còpia ni la descripció. Les dades del local no han canviat. Amb cada nova sol·licitud fa una còpia nova i la llig.",
    "gl-ES":
      "O servidor anterior non puido ler parte dos datos do local na copia final e non enviou nin a copia nin a descrición. Os datos do local seguen igual. Outra solicitude fai que tome e lea unha nova copia.",
  },
  "handover.indicator_mismatch": {
    "eu-ES": "Azken kopiaren deskribapena ezin da irakurri edo ez dator bat eskualdatze honekin.",
    en: "The final copy’s description cannot be read or does not match this handover.",
    es: "La descripción de la copia final no se puede leer o no corresponde a este traspaso.",
    "ca-ES": "La descripció de la còpia final no es pot llegir o no correspon a aquest traspàs.",
    "ca-ES-valencia":
      "La descripció de la còpia final no es pot llegir o no correspon a este traspàs.",
    "gl-ES": "Non se pode ler a descrición da copia final ou non coincide con este traspaso.",
  },
  "handover.copy_check_failed": {
    "eu-ES":
      "Waitron zerbitzari honek ezin izan du kopia egiaztatzen amaitu eta ez du lekukoa hartu. Eskualdatze kontrolatua berez saiatuko da berriro.",
    en: "This box could not finish checking the copy, so it has not taken over. A controlled handover retries by itself.",
    es: "Este servidor no ha podido terminar de comprobar la copia, así que no ha tomado el relevo. Un traspaso controlado lo reintenta solo.",
    "ca-ES":
      "Aquest servidor no ha pogut acabar de comprovar la còpia i no ha pres el relleu. En un traspàs controlat, es torna a provar automàticament.",
    "ca-ES-valencia":
      "Este servidor no ha pogut acabar de comprovar la còpia i no ha pres el relleu. En un traspàs controlat, es torna a provar automàticament.",
    "gl-ES":
      "Este servidor non puido rematar de comprobar a copia e non tomou o relevo. Nun traspaso controlado inténtase de novo automaticamente.",
  },
  "handover.source_still_answering": {
    "eu-ES":
      "Aurreko Waitron zerbitzariak erantzuten du oraindik. Aktibatu aurretik itzalita egon behar du edo zerbitzari honek ordezten duela baieztatu behar du.",
    en: "The old box still answers. Before activation, it must be off or confirm that this box replaces it.",
    es: "El servidor antiguo sigue respondiendo. Antes de activar, debe estar apagado o confirmar que este servidor lo sustituye.",
    "ca-ES":
      "El servidor principal anterior encara respon. L’activació requereix que estigui apagat o que confirmi que aquest servidor el substitueix.",
    "ca-ES-valencia":
      "El servidor principal anterior encara respon. L’activació requerix que estiga apagat o que confirme que este servidor el substituïx.",
    "gl-ES":
      "O servidor anterior segue respondendo. Para a activación, debe estar apagado ou confirmar que este servidor o substitúe.",
  },
  "handover.source_not_established": {
    "eu-ES": "Ezin izan da aurreko Waitron zerbitzariaren egoera zehaztu.",
    en: "The old box's status could not be established.",
    es: "No se ha podido determinar el estado del servidor antiguo.",
    "ca-ES": "No s’ha pogut determinar l’estat del servidor principal anterior.",
    "gl-ES": "Non se puido determinar o estado do servidor anterior.",
  },
  "handover.controlled_unresolved": {
    "eu-ES":
      "Waitron zerbitzari honetan eskualdatze bat amaitu gabe dago. Larrialdiko aldaketak ezin du ordezkatu.",
    en: "This box has an unfinished handover that an emergency switch cannot replace.",
    es: "Este servidor tiene un traspaso sin terminar que un cambio de emergencia no puede sustituir.",
    "ca-ES": "Aquest servidor té un traspàs pendent que un canvi d’emergència no pot substituir.",
    "ca-ES-valencia":
      "Este servidor té un traspàs pendent que un canvi d’emergència no pot substituir.",
    "gl-ES":
      "Este servidor ten un traspaso sen rematar que non se pode substituír cun traspaso de emerxencia.",
  },
  "alert.not_found": {
    "eu-ES": "Abisu hau jada ez dago.",
    "ca-ES": "Aquesta alerta ja no existeix.",
    "ca-ES-valencia": "Esta alerta ja no existix.",
    en: "This alert no longer exists.",
    es: "Este aviso ya no existe.",
    "gl-ES": "Este aviso xa non existe.",
  },
  "fiscal.not_filing": {
    "eu-ES": "Waitron zerbitzari honek ez dio erregistrorik bidaltzen Zerga Agentziari.",
    en: "This box does not send records to the tax agency.",
    es: "Este servidor no envía registros a Hacienda.",
    "ca-ES": "Aquest servidor no envia registres a Hisenda.",
    "ca-ES-valencia": "Este servidor no envia registres a Hisenda.",
    "gl-ES": "Este servidor non envía rexistros á Axencia Tributaria.",
  },
  "fiscal.awaiting_certificate": {
    "eu-ES": basqueBoxStatus["box_status.retry_awaiting_certificate"],
    en: en["box_status.retry_awaiting_certificate"],
    es: es["box_status.retry_awaiting_certificate"],
    "ca-ES": catalanBoxStatus["box_status.retry_awaiting_certificate"],
    "ca-ES-valencia": valencianBoxStatus["box_status.retry_awaiting_certificate"],
    "gl-ES": galicianBoxStatus["box_status.retry_awaiting_certificate"],
  },
  "storage.disk_full": {
    "eu-ES": "Ez da gorde. Waitron zerbitzariaren diskoan ez dago lekurik.",
    en: "Not saved: the box is out of disk space.",
    es: "No se ha guardado: el servidor no tiene espacio en disco.",
    "ca-ES": "No s’ha desat: el disc del servidor és ple.",
    "ca-ES-valencia": "No s’ha guardat: el disc del servidor està ple.",
    "gl-ES": "Non se gardou. O servidor non ten espazo no disco.",
  },
  "clock.unusable": {
    "ca-ES": "No s’ha registrat perquè l’hora del servidor és incorrecta.",
    en: "Not recorded: the box's clock is wrong.",
    es: "No se ha registrado: la hora del servidor es incorrecta.",
    "gl-ES": "Non se rexistrou porque a hora do servidor é incorrecta.",
  },
  "clock.unconfirmed": {
    en: "Not recorded: the box is waiting for its time to be confirmed.",
    es: "No se ha registrado: el servidor espera a que se confirme su hora.",
    "ca-ES": "No s’ha registrat: el servidor espera que es confirmi l’hora.",
    "ca-ES-valencia": "No s’ha registrat: el servidor espera que es confirme l’hora.",
    "gl-ES": "Non se rexistrou porque o servidor agarda a que se confirme a súa hora.",
    "eu-ES": "Ez da erregistratu. Waitron zerbitzaria ordua berresteko zain dago.",
  },
  "clock.check_expired": {
    "eu-ES": "Egiaztapena gehiegi luzatu da.",
    en: "The check took too long.",
    es: "La comprobación ha tardado demasiado.",
    "ca-ES": "La comprovació de l’hora ha trigat massa.",
    "ca-ES-valencia": "La comprovació de l’hora ha tardat massa.",
    "gl-ES": "A comprobación da hora tardou demasiado.",
  },
  "clock.set_refused": {
    "eu-ES": "Waitron zerbitzariaren erlojua ez da doitu.",
    en: "The box's clock was not set.",
    es: "No se ha puesto en hora el servidor.",
    "ca-ES": "No s’ha posat en hora el rellotge del servidor.",
    "ca-ES-valencia": "No s’ha posat en hora el rellotge del servidor.",
    "gl-ES": "Non se puxo en hora o reloxo do servidor.",
  },
  "clock.set_failed": {
    "eu-ES": basqueBoxStatus["box_status.clock.admin.set.failed.refused"],
    en: "The box could not set its clock.",
    es: "El servidor no ha podido poner su reloj en hora.",
    "ca-ES": catalanBoxStatus["box_status.clock.admin.set.failed.refused"],
    "ca-ES-valencia": catalanBoxStatus["box_status.clock.admin.set.failed.refused"],
    "gl-ES": galicianBoxStatus["box_status.clock.admin.set.failed.refused"],
  },
  "theme.name_taken": {
    "eu-ES": "Izen hori duen gai bat badago dagoeneko.",
    en: "A theme with this name already exists.",
    es: "Ya existe un tema con este nombre.",
    "ca-ES": "Ja hi ha un tema amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un tema amb este nom.",
    "gl-ES": "Xa hai un tema con ese nome.",
  },
  "theme.not_found": {
    "eu-ES": "Gai hau jada ez dago erabilgarri.",
    en: "This theme no longer exists.",
    es: "Este tema ya no existe.",
    "ca-ES": "Aquest tema ja no existeix.",
    "ca-ES-valencia": "Este tema ja no existix.",
    "gl-ES": "Este tema xa non existe.",
  },
  "server.internal": {
    "eu-ES": "Eragiketak huts egin du, saiatu berriro.",
    en: "Request unsuccessful, please try again.",
    es: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    "ca-ES": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
    "gl-ES": "Non se puido completar a solicitude. Téntao de novo.",
  },
};

export const UNIT_NAME_TAKEN = {
  "unit.name_taken": {
    en: "Another unit is already called {name}.",
    es: "Ya hay otra unidad llamada {name}.",
    "ca-ES": "Ja hi ha una altra unitat amb el nom «{name}».",
    "gl-ES": "Xa hai outra unidade co nome «{name}».",
    "eu-ES": "Beste unitate batek «{name}» izena du dagoeneko.",
  },
} satisfies Readonly<NameTable>;

export const SET_MENU_FIELDS: Readonly<NameTable> = {
  setPrice: {
    "gl-ES": "O prezo do menú pechado debe estar entre 0,00 e 10 000,00.",
    en: "Enter a set-menu price from 0.00 to 10,000.00.",
    es: "Indica un precio entre 0,00 y 10.000,00 para el menú.",
    "ca-ES": "El preu del menú tancat ha d’estar entre 0,00 i 10.000,00.",
    "eu-ES": "Menu itxiaren prezioak 0,00 eta 10.000,00 artean egon behar du.",
  },
  surcharge: {
    "gl-ES": "O suplemento debe estar entre 0,00 e 10 000,00.",
    en: "Enter a surcharge from 0.00 to 10,000.00.",
    es: "Indica un suplemento de 0,00 a 10.000,00.",
    "ca-ES": "El suplement ha d’estar entre 0,00 i 10.000,00.",
    "eu-ES": "Gainordainak 0,00 eta 10.000,00 artean egon behar du.",
  },
  lines: {
    "gl-ES": "Un menú pechado admite ata 20 liñas.",
    en: "A set menu can have up to 20 inclusion lines. Combine courses in one line or remove a line.",
    es: "Un menú puede tener hasta 20 líneas. Combina varios órdenes de plato en una línea o elimina una.",
    "ca-ES": "Un menú tancat admet com a màxim 20 línies.",
    "eu-ES": "Menu itxi batek 20 lerro izan ditzake gehienez.",
  },
  count: {
    "gl-ES": "A cantidade de pratos debe ser un número enteiro entre 1 e 99.",
    en: "Enter a whole number from 1 to 99.",
    es: "Indica un número entero del 1 al 99.",
    "ca-ES": "La quantitat de plats ha de ser un nombre enter entre 1 i 99.",
    "eu-ES": "Plater kopuruak 1 eta 99 arteko zenbaki osoa izan behar du.",
  },
  courseId: {
    "gl-ES": "Esta quenda de pratos xa non está dispoñible.",
    en: "Choose a course that is still available.",
    es: "Elige un orden de plato que siga disponible.",
    "ca-ES": "Aquest ordre de plat ja no està disponible.",
    "ca-ES-valencia": "Este ordre de plat ja no està disponible.",
    "eu-ES": "Plater-talde hau jada ez dago erabilgarri.",
  },
  courseIds: {
    "gl-ES":
      "Cada liña debe ter polo menos unha quenda de pratos dispoñible e non pode repetir ningunha.",
    en: "Choose at least one available course and select each course only once per line.",
    es: "Elige al menos un orden de plato disponible. Selecciona cada uno solo una vez por línea.",
    "ca-ES": "Cada línia ha de tenir com a mínim un ordre de plat disponible i sense repetir.",
    "eu-ES":
      "Lerro bakoitzak gutxienez plater-talde erabilgarri bat izan behar du, eta ezin du talderik errepikatu.",
  },
  variants: {
    "gl-ES": "As opcións xa non coinciden coas variantes actuais do prato.",
    en: "The choices no longer match the dish's current variants.",
    es: "Las opciones ya no corresponden a las variantes actuales del plato.",
    "ca-ES": "Les opcions enviades no coincideixen amb les variants actuals del plat.",
    "ca-ES-valencia": "Les opcions enviades no coincidixen amb les variants actuals del plat.",
    "eu-ES": "Aukerak jada ez datoz bat plateraren egungo aldaerekin.",
  },
};

registerCodeMessages(CODE_MESSAGES);

export const TAKEAWAY_VAT_WORDS: Readonly<NameTable> = {
  changed_to: {
    en: "Its takeaway VAT changed to {rate} while you were editing.",
    es: "Su IVA para llevar cambió a {rate} mientras lo editabas.",
    "gl-ES": "O IVE para levar cambiou ao {rate} mentres editabas.",
    "ca-ES": "L’IVA per emportar ha canviat a {rate} mentre l’editaves.",
    "ca-ES-valencia": "L’IVA per a emportar ha canviat a {rate} mentres l’editaves.",
    "eu-ES": "Editatzen ari zinela eramateko BEZa aldatu da. Tasa berria: {rate}.",
  },
  changed_to_product: {
    en: "Its takeaway VAT changed to its product's rate while you were editing.",
    es: "Su IVA para llevar pasó a ser el de su producto mientras lo editabas.",
    "gl-ES": "O IVE para levar pasou a ser o do produto mentres editabas.",
    "ca-ES": "L’IVA per emportar ha passat a ser el del producte mentre l’editaves.",
    "ca-ES-valencia": "L’IVA per a emportar ha passat a ser el del producte mentres l’editaves.",
    "eu-ES": "Editatzen ari zinela eramateko BEZa aldatu da. Orain produktuaren tasa du.",
  },
  own_rate_before_today: {
    en: "This variant had a takeaway VAT rate of its own before today, so it keeps one. Its product's current rate is {rate}.",
    es: "Esta variante tenía un IVA para llevar propio antes de hoy, así que lo conserva. El tipo actual de su producto es del {rate}.",
    "gl-ES":
      "A variante conserva o seu propio IVE para levar porque xa o tiña antes de hoxe. O tipo actual do produto é do {rate}.",
    "ca-ES":
      "La variant conserva l’IVA per emportar propi perquè ja el tenia abans d’avui. L’IVA actual del seu producte és {rate}.",
    "ca-ES-valencia":
      "La variant conserva l’IVA per a emportar propi perquè ja el tenia abans de hui. L’IVA actual del seu producte és {rate}.",
    "eu-ES":
      "Aldaera honek eramateko berezko BEZ-tasa zuen gaur baino lehen eta mantendu egin du. Produktuaren egungo tasa: {rate}.",
  },
  change_started: {
    en: "That change has already started, so it can no longer be removed.",
    es: "Ese cambio ya ha empezado, así que ya no se puede quitar.",
    "gl-ES": "O cambio xa comezou e non se pode quitar.",
    "ca-ES": "El canvi ja ha començat i no es pot treure.",
    "ca-ES-valencia": "El canvi ja ha començat i no es pot traure.",
    "eu-ES": "Aldaketa hori indarrean jarri da eta jada ezin da kendu.",
  },
  scheduled_changes: {
    en: "This variant has takeaway VAT changes scheduled, so it keeps a rate of its own.",
    es: "Esta variante tiene cambios de IVA para llevar programados, así que conserva un IVA propio.",
    "gl-ES": "A variante conserva o seu propio IVE para levar porque ten cambios programados.",
    "ca-ES": "La variant conserva un IVA per emportar propi perquè té canvis programats.",
    "ca-ES-valencia":
      "La variant conserva un IVA per a emportar propi perquè té canvis programats.",
    "eu-ES":
      "Aldaera honek eramateko BEZ aldaketak programatuta ditu eta berezko tasa mantentzen du.",
  },
};

function takeawayVatWords(key: string, locale: string, rate = ""): string {
  const percent = rate ? vatRateText(rate, locale) : "";
  return pickLocale(TAKEAWAY_VAT_WORDS[key]!, locale).replace("{rate}", () => percent);
}

export { codeOf, refusedPermission };

/** The field a refusal belongs beside, by what the error carries (packages/menu/src/errors.ts):
 * `menu_section.translation_required` names a language, `menu_section.invalid` a field. */
export function fieldOf(error: unknown): string {
  const params = (error as { params?: { field?: unknown; language?: unknown } }).params;
  if (codeOf(error) === "menu_section.translation_required" && typeof params?.language === "string")
    return `names-${params.language}`;
  return typeof params?.field === "string" ? params.field : "_form";
}

/** The words' values a refusal carries, for `codeMessage`. */
export const paramsOf = (error: unknown) =>
  (error as { params?: Parameters<typeof codeMessage>[2] } | null)?.params;

export function codeMessage(
  code: string,
  locale: string = currentLocale(),
  params?: {
    provider?: unknown;
    money?: unknown;
    menu?: unknown;
    menuId?: unknown;
    reason?: unknown;
    field?: unknown;
    name?: unknown;
    seasons?: unknown;
    specialDays?: unknown;
    dates?: unknown;
    count?: unknown;
    seconds?: unknown;
    kind?: unknown;
    freeBytes?: unknown;
    neededBytes?: unknown;
    writtenBytes?: unknown;
    primaryAt?: unknown;
    standbyAt?: unknown;
    limit?: unknown;
    address?: unknown;
    rate?: unknown;
    productRate?: unknown;
  },
): string {
  if (code === "bill.refund_confirmed" || code === "bill.refund_not_sent")
    return refundCheckMessage(code, locale, params) ?? codeMessage("server.internal", locale);
  if (code === "cloud.menu_changed" && typeof params?.menu === "string")
    return registeredCodeMessage(code, locale).replace("{menu}", () => params.menu as string);
  if (code === "product.takeaway_vat_changed" && params && "rate" in params) {
    if (typeof params.rate === "string") return takeawayVatWords("changed_to", locale, params.rate);
    if (params.rate === null) return takeawayVatWords("changed_to_product", locale);
  }
  if (code === "product.takeaway_vat_history") {
    if (params?.reason === "own_rate_before_today" && typeof params.productRate === "string")
      return takeawayVatWords("own_rate_before_today", locale, params.productRate);
    if (params?.reason === "scheduled_changes")
      return takeawayVatWords("scheduled_changes", locale);
  }
  if (code === "product.takeaway_vat_change_gone" && params?.reason === "started")
    return takeawayVatWords("change_started", locale);
  if (
    code === "mirror.clocks_apart" &&
    typeof params?.primaryAt === "string" &&
    typeof params.standbyAt === "string"
  )
    return registeredCodeMessage(code, locale)
      .replace("{primaryAt}", formatRecentMinute(params.primaryAt))
      .replace("{standbyAt}", formatRecentMinute(params.standbyAt));
  if (
    (code === "passkey.wrong_address" || code === "cloud.wrong_address") &&
    typeof params?.address === "string"
  )
    return registeredCodeMessage(code, locale).replace("{address}", () => params.address as string);
  if (code === "mirror.membership_full" && typeof params?.limit === "number")
    return registeredCodeMessage(code, locale).replace("{limit}", String(params.limit));
  if (
    code === "printer.bluetooth_command_busy" &&
    typeof params?.seconds === "number" &&
    (params.kind === "pair" || params.kind === "forget")
  ) {
    const operation = pickLocale(
      {
        "eu-ES": params.kind === "pair" ? "Parekatzen" : "Parekatzea desegiten",
        en: params.kind === "pair" ? "Pairing" : "Unpairing",
        es: params.kind === "pair" ? "El emparejamiento" : "La desvinculación",
        "ca-ES": params.kind === "pair" ? "L’aparellament" : "El desemparellament",
        "gl-ES": params.kind === "pair" ? "O emparellamento" : "O desemparellamento",
      },
      locale,
    );
    return pickLocale(
      {
        "eu-ES":
          params.seconds === 1
            ? "{operation} ari da oraindik. Eskaera segundo bat barru iraungiko da, gutxi gorabehera."
            : "{operation} ari da oraindik. Eskaera {seconds} segundo barru iraungiko da, gutxi gorabehera.",
        en: "{operation} is still running. Its request expires in about {seconds} seconds.",
        es: "{operation} sigue en curso. La solicitud vence en unos {seconds} segundos.",
        "ca-ES":
          "{operation} encara està en curs i la sol·licitud caduca d’aquí a uns {seconds} segons.",
        "ca-ES-valencia":
          "{operation} encara està en curs i la sol·licitud caduca d’ací a uns {seconds} segons.",
        "gl-ES":
          params.seconds === 1
            ? "{operation} segue en curso. A solicitude caduca nun segundo."
            : "{operation} segue en curso. A solicitude caduca nuns {seconds} segundos.",
      },
      locale,
    )
      .replace("{operation}", operation)
      .replace("{seconds}", String(params.seconds));
  }
  if (code === "tax_office.space_low")
    return (
      roundedShortfall("file", params?.neededBytes, params?.freeBytes, locale) ??
      registeredCodeMessage(code, locale)
        .replace("{free}", formatBytes(params?.freeBytes, locale))
        .replace("{needed}", formatBytes(params?.neededBytes, locale))
    );
  if (code === "tax_office.space_ran_out")
    return registeredCodeMessage(code, locale).replace(
      "{written}",
      formatBytes(params?.writtenBytes, locale),
    );
  if (
    code === "set_menu.invalid" &&
    typeof params?.field === "string" &&
    Object.hasOwn(SET_MENU_FIELDS, params.field)
  )
    return pickLocale(SET_MENU_FIELDS[params.field]!, locale);
  if (
    code === "set_menu.not_publishable" &&
    typeof params?.name === "string" &&
    typeof params.count === "number"
  ) {
    const { name, count } = params;
    const key =
      count === 1
        ? "menu_preview.set_menu_problem_count_one"
        : "menu_preview.set_menu_problem_count";
    return (
      t(key, locale)
        .replace("{count}", String(count))
        .replace("{name}", () => name) + "."
    );
  }
  if (code === "booking_profile.painted" && params) {
    const painted = params as Record<"seasons" | "specialDays" | "dates", string[]>;
    const dates = painted.dates.map((date) => formatAbsoluteDate(date, locale));
    const places = [...painted.seasons, ...painted.specialDays, ...dates];
    return registeredCodeMessage(code, locale)
      .replace("{places}", () => conjunctionList(places, locale))
      .replace("{name}", () => String(params.name));
  }
  if (code === "unit.name_taken" && typeof params?.name === "string") {
    const { name } = params;
    return pickLocale(UNIT_NAME_TAKEN["unit.name_taken"], locale).replace("{name}", () => name);
  }
  if (code === "venue.time_zone_not_ready") return zoneAdmissionMessage(params?.reason, locale);
  if (code === "receipt.language_orders_open" && typeof params?.count === "number")
    return ordersOpenMessage(params.count, locale);
  return registeredCodeMessage(code, locale);
}

export function allergenRefusalText(error: unknown): string {
  const params = (error as { params?: { code?: unknown } }).params;
  return codeOf(error) === "allergen.kinds_required" && params?.code === "nuts"
    ? t("allergen.choose_nuts")
    : codeMessage(codeOf(error));
}

function zoneAdmissionMessage(reason: unknown, locale: string): string {
  const key =
    reason === "missing" || reason === "invalid"
      ? "venue.time_zone_confirm"
      : reason === "restart_required"
        ? "venue.time_zone_restart"
        : "venue.time_zone_wait";
  return t(key, locale);
}

function ordersOpenMessage(count: number, locale: string): string {
  const key = count === 1 ? "receipts.language_orders_open_one" : "receipts.language_orders_open";
  return t(key, locale).replace("{count}", String(count));
}
