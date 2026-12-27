import type { startEn } from "./start.js";

export const startEu: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Utzi hutsik pasahitzari eusteko.",
  "admin.pin.held_hint": "Utzi hutsik PINari eusteko.",
  "admin.cloud_expired": "Waitron zerbitzariak jada ez dauzka zure administratzaile-kredentzialak.",
  "cloud_sign_in.heading": "Konektatu Waitron Cloud zerbitzura",
  "cloud_sign_in.copy":
    "Hasi saioa edo sortu kontu bat lokala gordetzean Waitron zerbitzari hau konektatzeko.",
  "cloud_sign_in.box": "Waitron zerbitzaria",
  "cloud_sign_in.sign_in": "Hasi saioa Waitron Cloud zerbitzuan",
  "cloud_sign_in.skip": "Saltatu",
  "cloud_sign_in.error": "Ez da amaitu Cloud zerbitzuan saioa hasteko prozesua.",
  "cloud_sign_in.expired": "Waitron Cloud zerbitzuko saioa iraungi da.",
  "emergency.heading": "Abiarazi lokala hodeian",
  "emergency.authenticator":
    "Waitron zerbitzariak huts egin aurretik Waitronen konfiguratutako autentifikazio-aplikazio bat behar duzu. Hemen ezin duzu konfiguratu.",
  "emergency.no_passkeys": "Hemen ezin da sarbide-gakorik erabili.",
  "emergency.email": "Helbide elektronikoa",
  "emergency.email_invalid": "Idatzi baliozko helbide elektroniko bat.",
  "emergency.password": "Pasahitza",
  "emergency.code": "Autentifikazio-aplikazioaren kodea",
  "emergency.recovery_code": "Berreskuratze-kodea",
  "emergency.use_recovery": "Erabili berreskuratze-kode bat",
  "emergency.use_authenticator": "Erabili autentifikazio-aplikazioaren kodea",
  "emergency.sign_in": "Hasi saioa",
  "emergency.invalid": "Helbide elektronikoa, pasahitza edo kodea ez da zuzena.",
  "emergency.permission": "Zure rolak ez dizu lokala beste makina batean abiarazten uzten.",
  "emergency.expired": "Saioa iraungi da. Ez da ezer abiarazi.",
  "emergency.throttled": "Saioa hasteko saiakera gehiegi egin dira.",
  "emergency.copy_failed": "Ezin izan da kopia hau kargatu.",
  "emergency.session_failed": "Orri honek ezin izan du egiaztatu saioa hasi duzun.",
  "emergency.waiting": "Waitron Cloud-en erantzunaren zain…",
  "emergency.unavailable": "Eragiketak huts egin du, saiatu berriro.",
  "emergency.account": "Hasi saioa jabearen Cloud kontuan",
  "emergency.not_started":
    "Lokala ez da hemen abiarazi. Oraindik ezin dira adierazpena eta aktibazioa egin.",
  "emergency.actor": "Saioa hasita ({name}).",
  "emergency.stops": "Kopia hau beranduenez une honetan geldituko da",
  "emergency.sign_out": "Amaitu saioa",
  "emergency.required": "Idatzi balio hau.",
  "emergency.source_contact":
    "Cloud zerbitzuak aurreko Waitron zerbitzariaren berri azkenekoz izan zuen unea",
  "emergency.source_contact_unknown":
    "Cloud zerbitzuak ez daki noiz izan zuen azkenekoz aurreko Waitron zerbitzariaren berri.",
  "emergency.status_unavailable": "Cloud zerbitzuaren egoera ez dago eskuragarri.",
  "emergency.status_source_recent":
    "Cloud zerbitzuak jakinarazi du duela gutxi izan duela aurreko Waitron zerbitzariaren berri.",
  "emergency.status_setting_off": "Larrialdiko abioa desaktibatuta dago.",
  "emergency.status_level_inactive": "Larrialdiko abiorako «Konektatuta» plan aktiboa behar da.",
  "emergency.status_no_payment_method": "Larrialdiko abiorako ordainketa-metodo bat behar da.",
  "emergency.status_not_provisioned": "Cloud zerbitzuak ezin du oraindik lokal hau abiarazi.",
  "emergency.status_state_not_ready":
    "Cloud zerbitzuak ezin izan du egiaztatu larrialdiko abioa erabilgarri dagoen.",
  "emergency.check_status": "Egiaztatu berriro",
  "connection.heading": "Segurua al da orri hau?",
  "connection.check_address_bar": "Begiratu nabigatzailearen helbide-barrari. Bertan",
  "connection.warning_words": "Ez da segurua",
  "connection.install_before_continuing":
    " agertzen bada, instalatu Waitron zerbitzari honen ziurtagiria jarraitu aurretik.",
  "connection.install_certificate": "Instalatu ziurtagiria",
  "connection.checking": "Konexioa egiaztatzen…",
  "connection.continue": "Jarraitu konfigurazioarekin",
  "connection.join": "Egin bat edo berreskuratu",
  "connection.join_hint": "Bat egiteko edo berreskuratzeko ez da ziurtagiririk behar.",
  "role.heading": "Egin bat lehendik dagoen jatetxe batekin edo berreskuratu",
  "role.mirror.heading": "Gehitu ordezko Waitron zerbitzari bat",
  "role.mirror.copy": "Waitron zerbitzari nagusia oraindik martxan duen jatetxe baterako.",
  "role.restore.heading": "Leheneratu segurtasun-kopia batetik",
  "role.restore.copy": "Segurtasun-kopiaren fitxategi bat edo Waitron Cloud zerbitzuko kopia bat.",
  "role.bucket.heading": "Leheneratu nire segurtasun-kopiaren kokalekutik",
  "role.bucket.copy": "Zure biltegiko segurtasun-kopiak.",
  "role.back": "Atzera",
  "connect.heading": "Egin bat Waitron zerbitzari nagusiarekin",
  "connect.intro":
    "Waitron zerbitzari honek ordezko gisa bat egingo du zerbitzari nagusiarekin. Lokalaren datuen kopia eguneratua gordeko du, zerbitzari nagusiak huts egiten badu edo aurrez prestatutako eskualdatzea aukeratzen baduzu haren lekua hartzeko.",
  "connect.primary_url.label": "Waitron zerbitzari nagusiaren helbidea",
  "connect.primary_url.error": "Idatzi Waitron zerbitzari nagusiaren helbidea.",
  "connect.primary_url.refused":
    "Ezin da helbide hau erabili. Waitron zerbitzari nagusiaren helbideak haren izena eta https:// behar ditu, adibidez https://waitron.local. Ez da sare lokaleko IP helbiderik onartzen, hala nola https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Atzera",
  "connect.join": "Egin bat",
  "connect.start_again": "Hasi berriro",
  "connect.no": "Ez",
  "connect.try_again": "Saiatu berriro",
  "connect.finish.bundle_fetch_failed":
    "Waitron zerbitzari honek ezin izan du zerbitzari nagusitik egiaztapena gainditzen duen kopiarik lortu. Ez da ezer instalatu.",
  "connect.confirm.bundle_fetch_failed":
    "Waitron zerbitzari nagusiak ez dio erantzun erabilgarririk eman zerbitzari honen bat egiteko eskaerari.",
  "connect.waiting.open_link": "Ireki Waitron zerbitzariak orria zerbitzari nagusian",
  "connect.waiting.open_after":
    " eta aukeratu «Egiaztatu» Waitron zerbitzari honen eskaeraren ondoan.",
  "connect.waiting.lead": "Waitron zerbitzari nagusiak kode hau erakusten al du?",
  "connect.waiting.confirmed": "Orain aukeratu «Gehitu ordezko gisa» Waitron zerbitzari nagusian.",
  "connect.waiting.time_left": "Geratzen den denbora: {minutes} min",
  "connect.approved": "Waitron zerbitzari nagusiak zerbitzari hau gehitu du.",
  "connect.approved.finishing": "Waitron zerbitzari hau bat egiten amaitzen ari da…",
  "connect.elsewhere":
    "Beste orri edo gailu batetik hasi da bat egiteko prozesua. Orri honek ezin du haren kodea erakutsi.",
  "connect.replaced":
    "Beste orri edo gailu batetik amaitu da orri honetako bat egiteko prozesua. Kodeak ez du jada balio.",
  "connect.ended.dismissed":
    "Waitron zerbitzari nagusian eskaera hau baztertu dute edo «Ez» erantzun diote.",
  "connect.ended.cancelled":
    "Eskaera hau bertan behera utzi da. Kodeak ez du jada balio eta ez da ezer bidali.",
  "connect.ended.stopped":
    "Waitron zerbitzari nagusia zerbitzari hau onartu bitartean gelditu da. Ez da ezer instalatu.",
  "connect.ended.membership_full": "Waitron zerbitzari nagusiaren zerbitzari-zerrenda beteta dago.",
  "connect.ended.unknown":
    "Waitron zerbitzari nagusiak eskaera hau amaitu du. Kodeak ez du jada balio eta ez da ezer bidali.",
  "connect.ended.code_taken": "Bat egiteko kodea dagoeneko erabiltzen ari da.",
  "connect.ended.invalid":
    "Waitron zerbitzari nagusiak ezin izan du zerbitzari honen eskaera irakurri.",
  "connect.failed":
    "Bat egiteko prozesua gelditu da. Kodeak ez du jada balio eta ez da ezer bidali.",
  "connect.failed.not_found":
    "Waitron zerbitzari nagusiak jada ez dauka eskaera hau. Epea amaitu da edo zerbitzari nagusia berrabiarazi da.",
  "connect.failed.copy_invalid":
    "Waitron zerbitzari nagusiak zerbitzari hau onartu du, baina bidalitako kopiak ez du egiaztapena gainditu. Ez da ezer instalatu.",
  "connect.refusal.join_invalid":
    "Waitron zerbitzari nagusiak ezin izan du zerbitzari honen eskaera irakurri.",
  "connect.refusal.join_not_found":
    "Waitron zerbitzari nagusiak jada ez dauka eskaera hau. Epea amaitu da edo zerbitzari nagusia berrabiarazi da.",
  "connect.refusal.join_address_mismatch":
    "Waitron zerbitzari nagusiak zerbitzari honek ez duen sare-helbide batetik jaso du haren eskaera. Baliteke sareko zerbaitek birbidaltzea.",
  "connect.refusal.join_code_taken": "Bat egiteko kodea dagoeneko erabiltzen ari da.",
  "connect.refusal.join_full_address":
    "Waitron zerbitzari nagusiak eskaera gehiegi jaso ditu zerbitzari honen helbidetik azken minutuan.",
  "connect.refusal.join_full_network":
    "Waitron zerbitzari nagusiak bat egiteko eskaera gehiegi jaso ditu saretik azken minutuan.",
  "connect.refusal.join_full_listed":
    "Beste {max} Waitron zerbitzarik eskatu diote dagoeneko zerbitzari nagusiari bat egitea.",
  "connect.refusal.join_full_recent":
    "Waitron zerbitzari nagusiak bat egiteko {max} eskaera jaso ditu azken {minutes} minutuetan, «Ez» edo «Hasi berriro» aukeratuta amaitu direnak barne. Horiek ez dira jada «Waitron zerbitzariak» orrian agertzen. Muga beranduenez une honetan kenduko da: {retryAt}.",
  "connect.refusal.join_waiting":
    "Waitron zerbitzari hau bat egiteko zain dago edo oraindik azken eskaera amaitzen ari da.",
  "connect.refusal.join_approving":
    "Waitron zerbitzari nagusia zerbitzari hau gehitzen ari da dagoeneko. Ezin da eskaera hemendik amaitu.",
  "connect.refusal.join_in_use":
    "Waitron zerbitzari honen bat egiteko eskaera beste orri edo gailu batean dago irekita orain.",
  "connect.refusal.join_handle_invalid":
    "Bat egiteko prozesua beste orri edo gailu batean hasi da eta ezin da orri honetan amaitu.",
  "connect.refusal.unreachable":
    "Waitron zerbitzari honek ez du erantzun erabilgarririk jaso helbide horretako zerbitzari nagusitik.",
  "connect.refusal.clocks_apart":
    "Bi Waitron zerbitzarien erlojuen artean 10 minututik gorako aldea dago (zerbitzari nagusian {primaryAt}, hemen {standbyAt}).",
  "connect.refusal.name_taken":
    "Waitron zerbitzari honek lokaleko beste zerbitzari batek darabilen izena aukeratu du. Ez da ezer aldatu.",
  "connect.refusal.insecure":
    "Orri honek ez du konexio segururik erabiltzen. Waitron zerbitzari honek ez du hemendik bat egingo.",
  "connect.refusal.adopt_incomplete":
    "Waitron zerbitzari honen bat egiteko aurreko saiakera erdibidean gelditu da.",
  "connect.refusal.generic": "Eragiketak huts egin du, saiatu berriro.",
  "mode.heading": "Konfiguratu Waitron zerbitzari hau",
  "mode.other_box": "Beste Waitron zerbitzari batek jatetxe bat du martxan sare honetan.",
  "mode.join_spare.heading": "Egin bat ordezko gisa",
  "mode.join_spare.copy":
    "Gehitu Waitron zerbitzari hau martxan dagoen jatetxearen ordezko zerbitzari gisa. Zerbitzari nagusiak huts egiten badu, haren lekua har dezake.",
  "mode.others.heading": "Beste aukera batzuk",
  "mode.demo.heading": "Erakustaldia",
  "mode.demo.copy":
    "Praktikatzeko Waitron zerbitzaria. Ez zaio ezer bidaltzen Zerga Agentziari, lasai probatu eta gero baztertu dezakezu.",
  "mode.prepare.heading": "Prestatu zure jatetxea",
  "mode.prepare.copy":
    "Sartu benetako kartak, langileak eta planoak, eta praktikatu probako ordainketekin. Ez zaio ezer bidaltzen Zerga Agentziari.",
  "mode.live.heading": "Abiarazi jatetxe berri bat",
  "mode.live.copy":
    "Salmenta bakoitza Zerga Agentziari (AEAT) bidaltzen zaio. Gero ezin izango duzu aldatu.",
  "mode.existing.heading": "Egin bat jatetxe batekin edo berreskuratu",
  "mode.recover.heading": "Berreskuratu jatetxe bat",
  "mode.confirm.heading": "Hau behin betikoa da",
  "mode.confirm.warning":
    "Jatetxe berri batek salmenta bakoitza Zerga Agentziari (AEAT) bidaltzen dio eta ezin da INOIZ erakustaldi bihurtu. Behin betikoa da.",
  "mode.confirm.understand": "Ulertzen dut ezin dela atzera egin",
  "mode.confirm.back": "Atzera",
  "mode.confirm.button": "Abiarazi jatetxe berri bat",
  "admin.heading": "Zure kontua",
  "admin.first_names.label": "Izena edo izenak",
  "admin.first_names.error": "Idatzi zure izena edo izenak.",
  "admin.first_names.hint": "Nortasun-agirian bezala",
  "admin.last_names.label": "Abizena edo abizenak",
  "admin.last_names.error": "Idatzi zure abizena edo abizenak.",
  "admin.last_names.hint": "Nortasun-agirian bezala",
  "admin.display_name.label": "Bistaratzeko izena",
  "admin.display_name.error": "Idatzi bistaratzeko izena.",
  "admin.display_name.hint": "Lankideek ikusiko duten izena",
  "admin.email.label": "Helbide elektronikoa",
  "admin.email.error": "Idatzi zure helbide elektronikoa.",
  "admin.email.hint": "Saioa hasteko eta kontua berreskuratzeko",
  "admin.password.label": "Pasahitza",
  "admin.password.error": "Idatzi zure pasahitza.",
  "admin.password.hint": "Kontrol-panelean saioa hasteko",
  "admin.pin.label": "PINa",
  "admin.pin.error": "Idatzi zure PINa.",
  "admin.pin.hint": "Salmenta-puntuko terminalean saioa hasteko digituak",
  "admin.show_password": "Erakutsi pasahitza",
  "admin.hide_password": "Ezkutatu pasahitza",
  "admin.password_shown": "Pasahitza ikusgai",
  "admin.password_hidden": "Pasahitza ezkutatuta",
  "admin.show_pin": "Erakutsi PINa",
  "admin.hide_pin": "Ezkutatu PINa",
  "admin.back": "Atzera",
  "admin.next": "Hurrengoa",
  "successor.heading": "Baliteke beste Waitron zerbitzari batek lekua hartu izana",
  "successor.reason": "Segurtasun-kopia hau leheneratuz gero, ondorengo lan guztia galduko da.",
  "successor.unknown": "Lekua hartu duen Waitron zerbitzaririk badago, behin betiko itzalita dago.",
  "successor.gone": "Lekua hartu duen Waitron zerbitzaria{id} behin betiko itzalita dago.",
  "successor.problem":
    "Berretsi lekua hartu duen Waitron zerbitzaria behin betiko itzalita dagoela.",
  "old_box.heading": "Baliteke aurreko Waitron zerbitzaria oraindik martxan egotea",
  "old_box.problem": "Berretsi aurreko Waitron zerbitzaria behin betiko itzalita dagoela.",
  "old_box.wrote_at":
    "Aurreko Waitron zerbitzariak segurtasun-kopiaren kokalekuan idatzi du une honetan: {time}.",
  "old_box.unchecked":
    "Waitron zerbitzariak ezin izan du egiaztatu aurreko zerbitzariak segurtasun-kopiaren kokalekuan idazten jarraitzen duen.",
  "old_box.consequence": "Bi Waitron zerbitzarik saltzen badute, ezingo da atzera egin.",
  "old_box.gone": "Aurreko Waitron zerbitzaria behin betiko itzalita dago.",
  "server_fields.legal_name":
    "Izenak gehienez 120 karaktere izan behar ditu. Kendu Zerga Agentziaren erregistroek onartzen ez dituzten ezkutuko karaktereak. Izena itsatsi ordez eskuz idatzita kendu ohi dira.",
  "server_fields.tax_id": "Egiaztatu IFZ. Enpresa berri batek berea behar du.",
  "server_fields.taxpayer_domicile": "Idatzi enpresaren zerga-helbide osoa.",
  "server_fields.day_cutover":
    "Ordu hori ez da baliozkoa. Idatzi 00:00 eta 23:59 arteko ordu bat, adibidez 04:00.",
};
