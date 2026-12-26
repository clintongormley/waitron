import type { startEn } from "./start.js";

export const startEu: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Utzi hutsik pasahitzari eusteko.",
  "admin.pin.held_hint": "Utzi hutsik PINari eusteko.",
  "admin.cloud_expired": "Zerbitzariak jada ez dauzka zure administratzaile-kredentzialak.",
  "cloud_sign_in.heading": "Konektatu Waitron Cloud zerbitzura",
  "cloud_sign_in.copy":
    "Hasi saioa edo sortu kontu bat lokala gordetzean zerbitzari hau konektatzeko.",
  "cloud_sign_in.box": "Zerbitzaria",
  "cloud_sign_in.sign_in": "Hasi saioa Waitron Cloud zerbitzuan",
  "cloud_sign_in.skip": "Saltatu",
  "cloud_sign_in.error": "Ez da amaitu Cloud zerbitzuan saioa hasteko prozesua.",
  "cloud_sign_in.expired": "Waitron Cloud zerbitzuko saioa iraungi da.",
  "emergency.heading": "Abiarazi lokala hodeian",
  "emergency.authenticator":
    "Zerbitzariak huts egin aurretik Waitronen konfiguratutako autentifikazio-aplikazio bat behar duzu. Hemen ezin duzu konfiguratu.",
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
  "emergency.unavailable": "Eragiketak huts egin du, saiatu berriro.",
  "emergency.account": "Hasi saioa jabearen Cloud kontuan",
  "emergency.not_started":
    "Lokala ez da hemen abiarazi. Oraindik ezin dira adierazpena eta aktibazioa egin.",
  "emergency.actor": "Saioa hasita ({name}).",
  "emergency.stops": "Kopia hau beranduenez une honetan geldituko da",
  "emergency.sign_out": "Amaitu saioa",
  "emergency.required": "Idatzi balio hau.",
  "emergency.loading": "Kopia hau irakurtzen…",
  "emergency.retry": "Saiatu berriro",
  "emergency.source_contact":
    "Cloud zerbitzuak zerbitzari zaharraren berri azkenekoz izan zuen unea",
  "emergency.source_contact_unknown":
    "Cloud zerbitzuak ez daki noiz izan zuen azkenekoz zerbitzari zaharraren berri.",
  "emergency.status_unavailable": "Cloud zerbitzuaren egoera ez dago eskuragarri.",
  "emergency.status_source_recent":
    "Cloud zerbitzuak jakinarazi du duela gutxi izan duela zerbitzari zaharraren berri.",
  "emergency.status_setting_off": "Larrialdiko abioa desaktibatuta dago.",
  "emergency.status_level_inactive": "Larrialdiko abiorako Connected plan aktibo bat behar da.",
  "emergency.status_no_payment_method": "Larrialdiko abiorako ordainketa-metodo bat behar da.",
  "emergency.status_not_provisioned": "Cloud zerbitzuak ezin du oraindik lokal hau abiarazi.",
  "emergency.status_state_not_ready":
    "Cloud zerbitzuak ezin izan du egiaztatu larrialdiko abioa erabilgarri dagoen.",
  "emergency.check_status": "Egiaztatu berriro",
  "connection.heading": "Segurua al da orri hau?",
  "connection.check_address_bar": "Begiratu nabigatzailearen helbide-barrari. Bertan",
  "connection.warning_words": "Ez da segurua",
  "connection.install_before_continuing":
    " agertzen bada, instalatu zerbitzari honen ziurtagiria jarraitu aurretik.",
  "connection.install_certificate": "Instalatu ziurtagiria",
  "connection.checking": "Konexioa egiaztatzen…",
  "connection.continue": "Jarraitu konfigurazioarekin",
  "connection.join": "Elkartu edo berreskuratu",
  "connection.join_hint": "Elkartzeko edo berreskuratzeko ez da ziurtagiririk behar.",
  "role.heading": "Elkartu lehendik dagoen jatetxe batekin edo berreskuratu",
  "role.mirror.heading": "Gehitu ispilu-nodo bat",
  "role.mirror.copy": "Zerbitzari nagusia oraindik martxan duen jatetxe baterako.",
  "role.restore.heading": "Leheneratu segurtasun-kopia batetik",
  "role.restore.copy": "Segurtasun-kopiaren fitxategi bat edo Waitron Cloud zerbitzuko kopia bat.",
  "role.bucket.heading": "Leheneratu nire segurtasun-kopiaren kokalekutik",
  "role.bucket.copy": "Zure biltegiko etengabeko kopia.",
  "role.back": "Atzera",
  "connect.heading": "Elkartu zerbitzari nagusiarekin",
  "connect.intro":
    "Zerbitzari hau ordezko gisa elkartuko da zerbitzari nagusiarekin. Lokalaren datuen kopia eguneratua gordeko du, zerbitzari nagusiak huts egiten badu edo aurrez prestatutako eskualdatzea aukeratzen baduzu haren lekua hartzeko.",
  "connect.primary_url.label": "Zerbitzari nagusiaren helbidea",
  "connect.primary_url.error": "Idatzi zerbitzari nagusiaren helbidea.",
  "connect.primary_url.refused":
    "Ezin da helbide hau erabili. Zerbitzari nagusiaren helbideak haren izena eta https:// behar ditu, adibidez https://waitron.local. Ez da sare lokaleko IP helbiderik onartzen, hala nola https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Atzera",
  "connect.join": "Elkartu",
  "connect.start_again": "Hasi berriro",
  "connect.no": "Ez",
  "connect.try_again": "Saiatu berriro",
  "connect.finish.bundle_fetch_failed":
    "Zerbitzari honek ezin izan du zerbitzari nagusitik egiaztapena gainditzen duen kopiarik lortu. Ez da ezer instalatu.",
  "connect.confirm.bundle_fetch_failed":
    "Zerbitzari nagusiak ez dio erantzun erabilgarririk eman zerbitzari honen elkartze-eskaerari.",
  "connect.reading": "Zerbitzari honen elkartze-eskaera egiaztatzen…",
  "connect.waiting.open_link": "Ireki Zerbitzariak orria zerbitzari nagusian",
  "connect.waiting.open_after": " eta aukeratu Egiaztatu zerbitzari honen eskaeraren ondoan.",
  "connect.waiting.lead": "Zerbitzari nagusiak kode hau erakusten al du?",
  "connect.waiting.confirmed": "Orain aukeratu Gehitu ordezko gisa zerbitzari nagusian.",
  "connect.waiting.time_left": "Geratzen den denbora: {minutes} min",
  "connect.approved": "Zerbitzari nagusiak zerbitzari hau gehitu du.",
  "connect.approved.finishing": "Zerbitzari hau elkartzen amaitzen ari da…",
  "connect.elsewhere":
    "Beste orri edo gailu batetik hasi da elkartzea. Orri honek ezin du haren kodea erakutsi.",
  "connect.replaced":
    "Beste orri edo gailu batetik amaitu da orri honetako elkartzea. Kodeak ez du jada balio.",
  "connect.ended.dismissed": "Zerbitzari nagusian eskaera hau baztertu dute edo Ez erantzun diote.",
  "connect.ended.cancelled":
    "Eskaera hau bertan behera utzi da. Kodeak ez du jada balio eta ez da ezer bidali.",
  "connect.ended.stopped":
    "Zerbitzari nagusia zerbitzari hau onartu bitartean gelditu da. Ez da ezer instalatu.",
  "connect.ended.membership_full": "Zerbitzari nagusiaren zerbitzari-zerrenda beteta dago.",
  "connect.ended.unknown":
    "Zerbitzari nagusiak eskaera hau amaitu du. Kodeak ez du jada balio eta ez da ezer bidali.",
  "connect.ended.code_taken": "Elkartzeko kodea dagoeneko erabiltzen ari da.",
  "connect.ended.invalid": "Zerbitzari nagusiak ezin izan du zerbitzari honen eskaera irakurri.",
  "connect.failed": "Elkartzea gelditu da. Kodeak ez du jada balio eta ez da ezer bidali.",
  "connect.failed.not_found":
    "Zerbitzari nagusiak jada ez dauka eskaera hau. Epea amaitu da edo zerbitzari nagusia berrabiarazi da.",
  "connect.failed.copy_invalid":
    "Zerbitzari nagusiak zerbitzari hau onartu du, baina bidalitako kopiak ez du egiaztapena gainditu. Ez da ezer instalatu.",
  "connect.refusal.join_invalid":
    "Zerbitzari nagusiak ezin izan du zerbitzari honen eskaera irakurri.",
  "connect.refusal.join_not_found":
    "Zerbitzari nagusiak jada ez dauka eskaera hau. Epea amaitu da edo zerbitzari nagusia berrabiarazi da.",
  "connect.refusal.join_address_mismatch":
    "Zerbitzari nagusiak zerbitzari honek ez duen sare-helbide batetik jaso du haren eskaera. Baliteke sareko zerbaitek birbidaltzea.",
  "connect.refusal.join_code_taken": "Elkartzeko kodea dagoeneko erabiltzen ari da.",
  "connect.refusal.join_full_address":
    "Zerbitzari nagusiak eskaera gehiegi jaso ditu zerbitzari honen helbidetik azken minutuan.",
  "connect.refusal.join_full_network":
    "Zerbitzari nagusiak elkartze-eskaera gehiegi jaso ditu saretik azken minutuan.",
  "connect.refusal.join_full_listed":
    "Beste {max} zerbitzarik eskatu diote dagoeneko zerbitzari nagusiari elkartzea.",
  "connect.refusal.join_full_recent":
    "Zerbitzari nagusiak {max} elkartze-eskaera jaso ditu azken {minutes} minutuetan, Ez edo Hasi berriro aukeratuta amaitu direnak barne. Horiek ez dira jada Zerbitzariak orrian agertzen. Muga beranduenez une honetan kenduko da: {retryAt}.",
  "connect.refusal.join_waiting":
    "Zerbitzari hau elkartzeko zain dago edo oraindik azken eskaera amaitzen ari da.",
  "connect.refusal.join_approving":
    "Zerbitzari nagusia zerbitzari hau gehitzen ari da dagoeneko. Ezin da eskaera hemendik amaitu.",
  "connect.refusal.join_in_use":
    "Zerbitzari honen elkartze-eskaera beste orri edo gailu batean dago irekita orain.",
  "connect.refusal.join_handle_invalid":
    "Elkartzea beste orri edo gailu batean hasi da eta ezin da orri honetan amaitu.",
  "connect.refusal.unreachable":
    "Zerbitzari honek ez du erantzun erabilgarririk jaso helbide horretako zerbitzari nagusitik.",
  "connect.refusal.clocks_apart":
    "Bi zerbitzarien erlojuen artean 10 minututik gorako aldea dago (zerbitzari nagusian {primaryAt}, hemen {standbyAt}).",
  "connect.refusal.name_taken":
    "Zerbitzari honek lokaleko beste zerbitzari batek darabilen izena aukeratu du. Ez da ezer aldatu.",
  "connect.refusal.insecure":
    "Orri honek ez du konexio segururik erabiltzen. Zerbitzari hau ez da hemendik elkartuko.",
  "connect.refusal.adopt_incomplete":
    "Zerbitzari honen aurreko elkartze bat erdibidean gelditu da.",
  "connect.refusal.generic": "Eragiketak huts egin du, saiatu berriro.",
  "mode.heading": "Konfiguratu zerbitzari hau",
  "mode.other_box": "Beste Waitron zerbitzari batek jatetxe bat du martxan sare honetan.",
  "mode.join_spare.heading": "Elkartu ordezko gisa",
  "mode.join_spare.copy":
    "Gehitu zerbitzari hau martxan dagoen jatetxearen ordezko zerbitzari gisa. Zerbitzari nagusiak huts egiten badu, haren lekua har dezake.",
  "mode.others.heading": "Beste aukera batzuk",
  "mode.demo.heading": "Erakustaldia",
  "mode.demo.copy":
    "Praktikatzeko zerbitzaria. Ez zaio ezer bidaltzen Zerga Agentziari, lasai probatu eta gero baztertu dezakezu.",
  "mode.prepare.heading": "Prestatu zure jatetxea",
  "mode.prepare.copy":
    "Sartu benetako menuak, langileak eta planoak, eta praktikatu probako ordainketekin. Ez zaio ezer bidaltzen Zerga Agentziari.",
  "mode.live.heading": "Abiarazi jatetxe berri bat",
  "mode.live.copy":
    "Salmenta bakoitza Zerga Agentziari (AEAT) bidaltzen zaio. Gero ezin izango duzu aldatu.",
  "mode.existing.heading": "Elkartu jatetxe batekin edo berreskuratu",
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
  "successor.heading": "Baliteke beste zerbitzari batek lekua hartu izana",
  "successor.reason":
    "Zerbitzari honek eskualdatze bat erregistratu du. Segurtasun-kopia hau leheneratuz gero, ondorengo lan guztia galduko da.",
  "successor.gone": "Ordezko zerbitzaria{id} behin betiko itzalita dago.",
  "successor.problem": "Berretsi ordezko zerbitzaria behin betiko itzalita dagoela.",
  "old_box.heading": "Baliteke zerbitzari zaharra oraindik martxan egotea",
  "old_box.problem": "Berretsi zerbitzari zaharra behin betiko itzalita dagoela.",
  "old_box.wrote_at":
    "Zerbitzari zaharrak segurtasun-kopiaren kokalekuan idatzi du une honetan: {time}.",
  "old_box.unchecked":
    "Zerbitzariak ezin izan du egiaztatu zerbitzari zaharrak segurtasun-kopiaren kokalekuan idazten jarraitzen duen.",
  "old_box.consequence": "Bi zerbitzarik saltzen badute, ezingo da atzera egin.",
  "old_box.gone": "Zerbitzari zaharra behin betiko itzalita dago.",
  "server_fields.legal_name":
    "Izenak gehienez 120 karaktere izan behar ditu. Kendu Zerga Agentziaren erregistroek onartzen ez dituzten ezkutuko karaktereak. Izena itsatsi ordez eskuz idatzita kendu ohi dira.",
  "server_fields.tax_id": "Egiaztatu IFZ. Enpresa berri batek berea behar du.",
  "server_fields.taxpayer_domicile": "Idatzi enpresaren helbide sozial osoa.",
  "server_fields.day_cutover":
    "Ordu hori ez da baliozkoa. Idatzi 00:00 eta 23:59 arteko ordu bat, adibidez 04:00.",
};
