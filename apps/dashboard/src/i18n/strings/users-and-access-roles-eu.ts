import { NO_ACCESS_ROLE_NAMES } from "@waitron/shared";
import { basqueProfile } from "./profile-eu.js";
import { basqueSignInAndShell } from "./sign-in-shell-eu.js";

const addUser = "Gehitu erabiltzailea";
const accessRoles = basqueSignInAndShell["nav.access_roles"];
const missingPerson =
  "{name} zerrendan dago, baina Waitron zerbitzarian ez dago haren erregistrorik. Waitronen akatsa da.";

export const basqueUsersAndAccessRoles = {
  "device_profiles.roles_load_failed": "Ezin izan dira lan-rolak kargatu.",
  "action.delete": "Ezabatu",
  "action.delete_dialog": "Ezabatu…",
  "action.edit_dialog": "Editatu…",
  "table.previous_page": "Aurreko orria",
  "table.next_page": "Hurrengo orria",
  "table.page_range": "{from}–{to} (guztira {total})",
  "access_roles.reload": "Kargatu berriro",
  "access_roles.title": accessRoles,
  "access_roles.add": "Gehitu sarbide-rola",
  "access_roles.name": "Izena",
  "access_roles.people": "Pertsonak",
  "access_roles.permissions": "Baimenak",
  "access_roles.sales": "Salmentak",
  "access_roles.reports": "Txostenak eta zergak",
  "access_roles.people_area": "Langileak eta txandak",
  "access_roles.needs": "{permissions} behar du",
  "access_roles.on_count": "{count}/{total} aktibatuta",
  "access_roles.venue": "Lokala eta sistema",
  "access_roles.admin_fixed": "Administratzailearen rolak beti ditu baimen guztiak.",
  "access_roles.copy": "Kopiatu rola",
  "access_roles.copy_dialog": "Kopiatu rola…",
  "access_roles.copy_name": "Rol berriaren izena",
  "access_roles.delete": "Ezabatu rola",
  "access_roles.delete_question": "{role} ezabatu nahi duzu?",
  "access_roles.delete_message_one":
    "Pertsona batek du «{role}» rola. Ezabatzen baduzu, galdu egingo du.",
  "access_roles.delete_message":
    "{count} pertsonak dute «{role}» rola. Ezabatzen baduzu, galdu egingo dute.",
  "access_roles.load_error": "Ezin izan dira sarbide-rolak kargatu.",
  "access_roles.empty": "Ez dago sarbide-rolik.",
  "access_roles.limited":
    "Rol bat aldatzeko edo kopiatzeko, rol horren baimen guztiak behar dituzu.",
  "access_roles.actions": "Rolaren ekintzak",
  "permission.payments.providers.manage.help":
    "Aktibatu edo desaktibatu txartel bidezko ordainketen hornitzaile bat «Moduluak» atalean. Atala irekitzeko, «Kudeatu gailuak eta inprimagailuak» baimena ere behar duzu. Baimen horrekin hornitzaileak konektatu eta deskonekta ditzakezu.",
  "permission.payment.take.help":
    "Kobratu salmentak eta kontuak salmenta-puntuko terminalean, itzuli dirua txartelera, ireki berriro inprimatutako edo ordaindutako kontu bat edo itxi kontu bat geroago kobratzeko. Gailuak ere ordainketa-modua onartu behar du.",
  "permission.sale.void.help":
    "Baliogabetu erregistratutako salmenta bat edo erabili «Itxi ordaindu gabe» kontu batean. Utzi zerbitzatutakoa ordaindu gabe erregistratuta edo bertan behera utzi kontua ezer zerbitzatu ez bada. Horrek inprimatutako tiket edo faktura bat zuzentzen badu edo haren zenbatekoa abonatzen badu, «Jaulki tiket eta faktura zuzentzaileak» baimena behar da. Beste langileek zure PINarekin onartzeko eska diezazukete.",
  "permission.sale.refund.help":
    "Itzuli eskudirutan txartel bidez edo aurreko egun batean kobratutako dirua, eta egin itzulketak aparteko datafonoan. Baimen hau ere behar duzu Waitronetik kanpo egindako itzulketa bat erregistratzeko, erreserba baten ordainketa itzultzeko eta «Egiaztatu txartel bidezko ordainketak» atalean hornitzailearen zain dagoen txartel bidezko itzulketa bat egiaztatzeko edo erregistratzeko.",
  "permission.sale.rectify.help":
    "Eman tiket edo faktura zuzentzailea jaulkitzeko baimena. Salmenta-puntuko terminaleko tiket batean, baliteke baimen hau behar izatea platerengatik edo adeitasunez itzulitako zenbatekoa bertan behera utzitako platerengatik zor dena baino handiagoa bada. Bezero baten izenean jaulkitako faktura oso batean, edozein platerengatik edo adeitasunez egindako itzulketarako behar da. Ordainketa itzultzeko beste baimen bat behar da.",
  "permission.order.custom_item.help":
    "Gehitu salmentari kartan ez dagoen zerbait, izena eta prezioa salmenta-puntuko terminalean idatzita. Baimenik ez duenak baimena duenari PINa sartzeko eska diezaioke.",
  "permission.cash.drawer.help":
    "Ireki diru-tiradera eskuz salmenta-puntuko terminaletik edo «Inprimagailuak» ataletik. Horrela irekitzean, nork eskatu duen eta nork baimendu duen erregistratzen da. «Inprimagailuak» erabiltzeko, «Kudeatu gailuak eta inprimagailuak» baimena ere behar duzu.",
  "permission.adjustment.apply.help":
    "Aplikatu deskontuak platerei edo kontuei, arrazoiaren eta kontuaren mugen barruan. Muga bat gaindituz gero, eskatu PINa «Onartu deskontuak» baimena duen norbaiti.",
  "permission.adjustment.approve.help":
    "Aplikatu arrazoiaren edo kontuaren mugak gainditzen dituzten deskontuak, kendu kontutik sukaldean prestatzen hasi diren edo zerbitzatu duten plater baten zenbatekoa eta onartu bi ekintzak beste langileentzat zure PINarekin. Aukeratutako arrazoiak zehazten du zer egin daitekeen.",
  "permission.report.view.help":
    "Ikusi kontrol-panelean salmenten txostenak, doikuntzak eta zerbitzua eskualdatu ondorengo ordainketa-aldeak. Kontsultatu eskaeren historia osoa «Eskaerak» eta «Bilatu bezero bat» ataletan.",
  "permission.report.export.help":
    "Deskargatu kontabilitateko esportazioak, ordainketa-aldeak, fakturak eta beste langileen lanaldi-erregistroak. Bidali fakturak posta elektronikoz «Eskaerak» atalean. Ikusi erabilitako helbideak bertan eta «Bilatu bezero bat» atalean. Ireki BEZaren aitorpenaren eta AEATri bidaltzeko orriak ere.",
  "permission.fiscal.view.help":
    "Ikusi zerga-ziurtagiriaren xehetasunak eta zerga-alertak. Ziurtagiri bat instalatzeko edo ordezteko, «Kudeatu segurtasun-kopiak, eguneratzeak eta ziurtagiriak» eta «Aldatu lokalaren ezarpenak» baimenak behar dituzu.",
  "permission.invoice.inspect.help":
    "Bilatu, ireki, deskargatu eta inprimatu lokalak jaulkitako faktura guztiak Zerga Agentziarentzat. Baimen hau bakarrik baduzu, «Fakturak» atala eta zure kontuaren ezarpenak soilik ikusiko dituzu.",
  "permission.fiscal.remedy.help":
    "Baimendu AEATri bidaltzeko orriak eskaintzen dituen zuzenketak. Orria irekitzeko, «Esportatu txostenak» baimena ere behar duzu. Onartu Waitron zerbitzarien arteko eskualdatzean itzulitako zerga-erregistroak ere.",
  "permission.personal_data.export.help":
    "Deskargatu beste langile baten datu pertsonalen kopia «Erabiltzaileak» ataletik edo bezero baten datuak «Bilatu bezero bat» ataletik.",
  "permission.person.manage.help":
    "Editatu izenak eta harremanetarako datuak «Erabiltzaileak» atalean. Beste pertsona baten PINa, saio-hasierak, gonbidapenak eta kontuaren egoera kudeatzeko, «Kudeatu langileen baimenak» eta pertsona horren baimen guztiak ere behar dituzu. Haren helbide elektronikoa aldatzeko, «Aldatu besteen helbide elektronikoak» baimena ere behar duzu.",
  "permission.person.admin.help":
    "Sortu eta editatu sarbide-rolak, eta esleitu edo kendu «Erabiltzaileak» atalean. Rol bat aldatzeko edo esleitzeko, rol horrek ematen dituen baimen guztiak izan behar dituzu.",
  "permission.person.email.help":
    "Aldatu beste pertsona baten helbide elektronikoa «Erabiltzaileak» atalean. «Kudeatu langileen datuak», «Kudeatu langileen baimenak» eta pertsona horren baimen guztiak behar dituzu. Aurreko helbidera abisua bidaliko da.",
  "permission.schedule.manage.help":
    "Planifikatu eta argitaratu txanden egutegia, kudeatu kontratuak, arau-profilak, lan-rolak eta rol bakoitza nork duen, eta izapidetu txanda-trukeak eta absentziak. Aldatu langileen ordutegia planifikatzeko datuak ere «Erabiltzaileak» atalean. Ikusi pertsona bakoitzaren orduak eta hartzeko dituen opor-egunak.",
  "permission.workforce.correct.help":
    "Berrikusi bertaratze-gorabeherak, proposatu aldaketak edo erantzun proposamenei, eta onartu amaitutako lanaldiak. Zure orduak onartzeko, «Onartu zure lanorduak» baimena ere behar duzu.",
  "permission.workforce.self_approve.help":
    "Onartu amaitutako zure lanaldiak eta zure lanorduen aldaketak. «Zuzendu lanorduak» baimena ere behar duzu.",
  "permission.menu.manage.help":
    "Editatu produktuak, kartak, gehigarriak, aukerak eta produktuen irudiak. Argitaratu kartak.",
  "permission.venue.view.help":
    "Ikusi lokalaren ezarpenak, plateren ordena, itxura, lan-rolak eta langileen egutegiak. Aldaketak egiteko, dagokion edizio-baimena behar duzu.",
  "permission.venue.configure.help":
    "Aldatu lokalaren ezarpenak, sailak, zerbitzu-tarteak, planoak, gailuen profilak eta itxura. Baimendu zerbitzua irekita mantentzea edo platerak bidaltzea dagokien zerbitzu-tartea amaitu ondoren.",
  "permission.hardware.manage.help":
    "Erregistratu gailuak eta inprimatze-agenteak, eta kudeatu inprimagailuak eta txartel-irakurgailuak. Konektatu edo deskonektatu txartel bidezko ordainketen hornitzaileak eta ikusi lokalaren moduluak «Moduluak» atalean.",
  "permission.purchase.manage.help":
    "Erregistratu eta kontsultatu hornitzaileen fakturak «Erosketak» atalean. Ezabatu bertan oker sartutako fakturak.",
  "permission.adjustment.manage.help":
    "Ezarri bertan behera uzteko arrazoiak eta deskontuen arrazoiak eta mugak «Bertan behera uzteak eta deskontuak» atalean. Deskontuak aplikatzeko edo onartzeko beste baimen batzuk behar dira.",
  "permission.booking.manage.help":
    "Sortu erreserbak «Erreserbak» atalean eta aldatu bertan, «Bilatu bezero bat» atalean edo salmenta-puntuko terminaleko «Kontuak» atalean. Ikusi «Eskaerak» atalean nork erreserbatu duen mahaia. Eseri bezeroak, utzi erreserba bertan behera edo adierazi erreserba amaitu dela edo bezeroak ez direla agertu. Bezeroak agertu ez direla adierazteak, erreserba bertan behera uzteak edo itzulketa egiteak erreserbaren ordainketa zuzentzen badu, «Jaulki tiket eta faktura zuzentzaileak» baimena behar da.",
  "permission.system.manage.help":
    "Kudeatu segurtasun-kopiak, eguneratzeak, hodeiko konexioa eta Waitron zerbitzariaren wifia. Deskargatu berreskuratzeko fitxategiak, berrabiarazi Waitron zerbitzaria, kontsultatu diagnostikoa, kudeatu arazoen txostenak eta esportatu konfigurazioa. Instalatu zerga-ziurtagiriak («Aldatu lokalaren ezarpenak» baimena ere behar da) eta saiatu berriro zerga-erregistroak bidaltzen. Ezarri zenbat lanegun igaro behar diren orduen hileko itxieraren aurretik. Erlojua edo posta-zerbitzaria aldatzeko, «Kudeatu Waitron zerbitzariak» baimena behar duzu.",
  "permission.node.manage.help":
    "Prestatu ordezko Waitron zerbitzari bat edo ispilu bat, eskualdatu zerbitzua, hartu erreleboa ordezko Waitron zerbitzariarekin edo kendu, ezabatu edo berrezarri Waitron zerbitzari bat. Berretsi edo zuzendu erlojua eta aldatu posta-zerbitzaria. «Waitron zerbitzariaren egoera» irekitzeko, «Kudeatu segurtasun-kopiak, eguneratzeak eta ziurtagiriak» baimena behar duzu. «Posta elektronikoa» irekitzeko, «Kudeatu langileen datuak» baimena behar duzu. «Posta-zerbitzaria» azpiatalean sartzeko, «Kudeatu segurtasun-kopiak, eguneratzeak eta ziurtagiriak» baimena ere behar duzu.",
  "permission.payments.providers.manage": "Kudeatu ordainketa-hornitzaileak",
  "permission.payment.take": "Kobratu ordainketak",
  "permission.sale.void": "Baliogabetu salmentak",
  "permission.sale.refund": "Egin itzulketak eskudirutan",
  "permission.sale.rectify": "Jaulki tiket eta faktura zuzentzaileak",
  "permission.order.custom_item": "Gehitu kartatik kanpoko produktuak",
  "permission.cash.drawer": "Ireki diru-tiraderak",
  "permission.adjustment.apply": "Aplikatu deskontuak",
  "permission.adjustment.approve": "Onartu deskontuak",
  "permission.report.view": "Ikusi txostenak",
  "permission.report.export": "Esportatu txostenak",
  "permission.fiscal.view": "Ikusi zerga-erregistroak",
  "permission.invoice.inspect": "Ikusi Zerga Agentziarentzako fakturak",
  "permission.fiscal.remedy": "Zuzendu AEATri egindako bidalketak",
  "permission.personal_data.export": "Esportatu datu pertsonalak",
  "permission.person.manage": "Kudeatu langileen datuak",
  "permission.person.admin": "Kudeatu langileen baimenak",
  "permission.person.email": "Aldatu besteen helbide elektronikoak",
  "permission.schedule.manage": "Kudeatu txanden egutegia",
  "permission.workforce.correct": "Zuzendu lanorduak",
  "permission.staff_pay.manage": "Ikusi eta aldatu soldatak eta langileen kostua",
  "permission.staff_pay.manage.help":
    "Ikusi eta aldatu soldatak kontratuetan. «Kudeatu txanden egutegia» baimena ere behar duzu.",
  "permission.workforce.self_approve": "Onartu zure lanorduak",
  "permission.menu.manage": "Kudeatu kartak",
  "permission.venue.view": "Ikusi lokalaren ezarpenak",
  "permission.venue.configure": "Aldatu lokalaren ezarpenak",
  "permission.hardware.manage": "Kudeatu gailuak eta inprimagailuak",
  "permission.purchase.manage": "Kudeatu erosketak",
  "permission.adjustment.manage": "Kudeatu deskontuak",
  "permission.booking.manage": "Kudeatu erreserbak",
  "permission.system.manage": "Kudeatu segurtasun-kopiak, eguneratzeak eta ziurtagiriak",
  "permission.node.manage": "Kudeatu Waitron zerbitzariak",
  "staff.invitation_captured": "Gonbidapena Waitron zerbitzariko sarrerako ontzira bidean da.",
  "staff.invitation_unconfigured":
    "Ez da gonbidapenik bidali, posta elektronikoa konfiguratu gabe dagoelako.",
  "staff.invitation_reset_throttled":
    "Sarbidea berrezarri da. Aurretik jasotako gonbidapenek ez dute balio jada. Waitronek ezin izan du beste gonbidapenik bidali, azken minutuan bat eskatu delako.",
  "staff.invitation_throttled":
    "Waitronek ezin izan du beste gonbidapenik bidali, azken minutuan bat eskatu delako.",
  "staff.address_unavailable": "Pertsona hori ez dago erabilgarri jada.",
  "staff.title": basqueSignInAndShell["nav.staff"],
  "staff.add_user": addUser,
  "staff.field_display_name": basqueProfile["person.display_name"],
  "staff.field_legal_name": "Abizenak, izena",
  "staff.field_role": accessRoles,
  "staff.field_email": basqueSignInAndShell["person.email"],
  "staff.field_status": "Egoera",
  "staff.credentials": "Saioa hasteko moduak",
  "staff.actions": "Ekintzak",
  "staff.empty": "Oraindik ez dago erabiltzailerik.",
  "staff.search": "Bilatu erabiltzaileak",
  "staff.filter_role": accessRoles,
  "staff.filter_status": "Egoera",
  "staff.filter_all_roles": "Rol guztiak",
  "staff.filter_current": "Unekoak",
  "staff.loading": "Erabiltzaileak kargatzen…",
  "staff.load_error": "Ezin izan dira erabiltzaileak kargatu.",
  "staff.filter_current_help_label": "Uneko erabiltzaileei buruz",
  "staff.filter_current_help":
    "Uneko erabiltzaileen artean daude kontu aktiboak eta gonbidapena jaso baina konfigurazioa amaitu ez dutenen kontuak.",
  "staff.filter_all_statuses": "Edozein egoera",
  "staff.badge_password": basqueSignInAndShell["login.password"],
  "staff.badge_totp": "TOTP",
  "staff.invitation_sent": "Gonbidapena hartzailearen sarrerako ontzira bidean da.",
  "staff.data_copy_busy": "Datuen kopia prestatzen ({name})…",
  "staff.data_copy_not_permitted":
    "Kontu honek jada ez du erabiltzaile honen datuak deskargatzeko administratzaile-baimenik ({name}). Administratzaile gisa saioa hastean, uneko saioa amaituko da lehenik.",
  "staff.data_copy_not_found": missingPerson + " Zerrenda berriro kargatu da.",
  "staff.data_copy_not_found_unreloaded": missingPerson,
  "staff.reactivate_name_taken":
    "Ezin izan da kontua berriro aktibatu, beste kontu batek izen hori duelako. Lanaldien esportazioan bi kontuetako orduak agertzen dira.",
  "staff.email_missing_needs_admin":
    "Ez da gonbidapenik bidali eta ez da aldaketarik gorde. Kontu honek ez du helbide elektronikorik eta zuk ez duzu helbidea gehitzeko baimenik. Administratzaile gisa saioa hastean, uneko saioa amaituko da.",
  "person.new": addUser,
  "person.name": "Izena",
  "person.no_access_role": NO_ACCESS_ROLE_NAMES["eu-ES"],
  "person.reload_job_roles": "Kargatu berriro",
  "person.job_roles": "Lan-rolak",
  "person.job_roles_hint":
    "Pertsona hau txanden egutegian eta rol horiek onartzen dituzten gailuetan esleitzeko balio dute.",
  "person.tips": "Eskupekoetan parte hartzen du",
  "person.tip_departments": "Zein sailetako eskupekoetan parte hartzen du?",
  "person.no_department": "Sailik ez",
  "person.access_roles": "Sarbide-rolak — zer egin dezakeen",
  "person.email_help":
    "Helbide honetan jasoko ditu gonbidapena eta pasahitza berrezartzeko mezuak.",
  "person.email_help_label": "Helbide elektronikoari buruz",
  "person.edit": "Editatu erabiltzailea",
  "person.save_role": "Gorde rola",
  "staff.email_settings": "Postaren ezarpenak",
  "person.question_disable": "{name} desgaitu?",
  "person.question_reset-pin": "{name} erabiltzailearen PINa berrezarri?",
  "person.question_reset-login": "{name} erabiltzailearen sarbidea berrezarri?",
  "person.question_reactivate": "{name} gaitu eta gonbidapena bidali?",
  "person.question_resend-invitation": "Gonbidapen berria bidali {name} erabiltzaileari?",
  "person.reset_pin": "Berrezarri PINa",
  "person.open_contract": "Ireki kontratua…",
  "person.reset_login": "Berrezarri sarbidea",
  "person.disable": "Desgaitu",
  "person.enable_and_invite": "Gaitu eta bidali gonbidapena",
  "person.confirm_reset_login":
    "Saioa hasteko uneko modu guztiak ezabatuko dira, erabiltzailearen saioa amaituko da eta beste gonbidapen bat bidaliko zaio.",
  "person.confirm_reset_pin":
    "Uneko PINa ezabatuko da. Erabiltzaileak ezingo du salmenta-puntuko terminala erabili beste PIN bat ezarri arte.",
  "staff.disabled_email": "Helbide honen jabeak ({name}) kontua desgaituta dauka.",
  "person.confirm_disable":
    "Erabiltzailearen saioa amaituko da, saioa hasteko modu guztiak ezabatuko dira eta eskupekoen zerrenda guztietatik kenduko da.",
  "person.confirm_enable": "Kontua zain geratuko da eta beste gonbidapen bat bidaliko zaio.",
  "person.password": basqueSignInAndShell["login.password"],
  "person.set_password": basqueSignInAndShell["action.set_password"],
  "person.save_email": "Gorde helbidea",
  "person.resend_invitation": "Bidali beste gonbidapen bat",
  "person.download_data": "Deskargatu erabiltzailearen datuak",
};
