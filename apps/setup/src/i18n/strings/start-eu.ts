import type { startEn } from "./start.js";

export const startEu: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Utzi hutsik pasahitzari eusteko.",
  "admin.pin.held_hint": "Utzi hutsik PINari eusteko.",
  "admin.cloud_expired":
    "Zerbitzari honek jada ez ditu sartu dituzun administratzaile-datuak. Sartu berriro.",
  "cloud_sign_in.heading": "Konektatu Waitron Cloud zerbitzura",
  "cloud_sign_in.copy":
    "Hasi saioa edo sortu kontu bat lokala gordetzean Waitron zerbitzari hau konektatzeko.",
  "cloud_sign_in.box": "Waitron zerbitzaria",
  "cloud_sign_in.sign_in": "Hasi saioa Waitron Cloud zerbitzuan",
  "cloud_sign_in.skip": "Saltatu",
  "cloud_sign_in.error":
    "Ez da amaitu Waitron Cloud zerbitzuan saioa hasteko prozesua. Sakatu «Hasi saioa Waitron Cloud zerbitzuan» berriro saiatzeko, edo «Saltatu» saioa hasi gabe jarraitzeko.",
  "cloud_sign_in.expired":
    "Waitron Cloud zerbitzuko saioa iraungi da. Sakatu «Hasi saioa Waitron Cloud zerbitzuan» berriro sartzeko.",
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
  "emergency.permission":
    "Zure kontuak ez du lokala beste makina batean abiarazteko baimenik. Hasi saioa beste kontu batekin.",
  "emergency.expired": "Zure saioa iraungi da eta lokala ez da abiarazi. Hasi saioa berriro.",
  "emergency.throttled":
    "Saioa hasteko saiakera gehiegi egin dira. Itxaron minutu bat eta saiatu berriro.",
  "emergency.copy_failed": "Ezin izan da kopia hau kargatu.",
  "emergency.session_failed":
    "Orri honek ezin izan du egiaztatu saioa hasita duzun. Saiatu berriro edo hasi saioa behean.",
  "emergency.waiting": "Waitron Cloud-en erantzunaren zain…",
  "emergency.unavailable": "Eragiketak huts egin du, saiatu berriro.",
  "emergency.account": "Hasi saioa jabearen Cloud kontuan",
  "emergency.not_started":
    "Lokala ez da Waitron Clouden abiarazi. Oraindik ezin da orri honetatik abiarazi.",
  "emergency.actor": "Saioa hasita ({name}).",
  "emergency.stops": "Kopia hau beranduenez une honetan geldituko da",
  "emergency.sign_out": "Amaitu saioa",
  "emergency.source_contact":
    "Cloud zerbitzuak aurreko Waitron zerbitzariaren berri azkenekoz izan zuen unea",
  "emergency.source_contact_unknown":
    "Cloud zerbitzuak ez daki noiz izan zuen azkenekoz aurreko Waitron zerbitzariaren berri.",
  "emergency.status_unavailable":
    "Orri honek ezin izan du egiaztatu Waitron Cloudek lokal hau abiaraz dezakeen. Saiatu berriro.",
  "emergency.status_source_recent":
    "Waitron Cloudek duela gutxi izan du aurreko Waitron zerbitzariaren berri eta ezin du oraindik lokal hau abiarazi. Egiaztatu aurreko Waitron zerbitzaria oraindik martxan dagoen.",
  "emergency.status_setting_off":
    "Larrialdiko abioa desaktibatuta dago lokal honetan eta Waitron Cloudek ezin du lokala abiarazi.",
  "emergency.status_level_inactive":
    "Waitron Cloudek ezin du lokal hau abiarazi, larrialdiko abiorako «Konektatuta» plan aktiboa behar delako.",
  "emergency.status_no_payment_method":
    "Waitron Cloudek ezin du lokal hau abiarazi, larrialdiko abiorako ordainketa-metodo bat behar delako jabearen Cloud kontuan.",
  "emergency.status_not_provisioned": "Cloud zerbitzuak ezin du oraindik lokal hau abiarazi.",
  "emergency.status_state_not_ready":
    "Waitron Cloudek ezin izan du egiaztatu lokal honetan larrialdiko abioa erabilgarri dagoen. Sakatu «Egiaztatu berriro».",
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
    "Zerbitzari hau nagusiarekin elkartuko da ordezko gisa. Jatetxeko datuen kopia eguneratua gordeko du eta nagusiaren lekua har dezake hark huts egiten badu.",
  "connect.primary_url.label": "Waitron zerbitzari nagusiaren helbidea",
  "connect.primary_url.refused":
    "Ezin da helbide hau erabili. Waitron zerbitzari nagusiaren helbideak haren izena eta https:// behar ditu, adibidez https://waitron.local. Ez da sare lokaleko IP helbiderik onartzen, hala nola https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Atzera",
  "connect.join": "Egin bat",
  "connect.start_again": "Hasi berriro",
  "connect.no": "Ez",
  "connect.try_again": "Saiatu berriro",
  "connect.finish.bundle_fetch_failed":
    "Zerbitzari honek ezin izan du zerbitzari nagusitik lokalaren datuen egiaztapenak gainditu dituen kopiarik lortu. Ez da ezer instalatu. Ziurtatu bi zerbitzariak konektatuta daudela eta elkarrekin komunika daitezkeela. Ondoren, sakatu «Saiatu berriro».",
  "connect.confirm.bundle_fetch_failed":
    "«Egin bat» sakatu ondoren, zerbitzari honek ez du baliozko erantzunik jaso zerbitzari nagusitik. Ziurtatu bi zerbitzariak konektatuta daudela eta elkarrekin komunika daitezkeela. Ondoren, sakatu berriro «Egin bat».",
  "connect.waiting.open_link": "Ireki Waitron zerbitzariak orria zerbitzari nagusian",
  "connect.waiting.open_after":
    " eta aukeratu «Egiaztatu» Waitron zerbitzari honen eskaeraren ondoan.",
  "connect.waiting.lead": "Waitron zerbitzari nagusiak kode hau erakusten al du?",
  "connect.waiting.confirmed": "Orain aukeratu «Gehitu ordezko gisa» Waitron zerbitzari nagusian.",
  "connect.waiting.time_left": "Geratzen den denbora: {minutes} min",
  "connect.approved": "Waitron zerbitzari nagusiak zerbitzari hau gehitu du.",
  "connect.approved.finishing": "Waitron zerbitzari hau bat egiten amaitzen ari da…",
  "connect.elsewhere":
    "Zerbitzari hau beste orri edo gailu batetik hasi da bat egiten. Horregatik, orri honek ezin du bat egiteko kodea erakutsi. Jarraitu han edo sakatu «Hasi berriro» hemen hasteko.",
  "connect.replaced":
    "Orri honek jada ez du bat egiteko eskaera hau. Baliteke beste orri edo gailu batetik amaitu edo ordeztu izana, edo zerbitzari hau berrabiarazi izana. Sakatu «Hasi berriro» beste kode bat lortzeko.",
  "connect.ended.dismissed":
    "Zerbitzari nagusian ez dute bat egiteko eskaera hau onartu. Norbaitek eskaera baztertu du edo «Ez» sakatu du. Sakatu «Hasi berriro» berriz eskatzeko.",
  "connect.ended.cancelled":
    "Bat egiteko eskaera hau bertan behera utzi da. Kodeak ez du balio jada eta ez da daturik bidali. Sakatu «Hasi berriro» beste kode bat lortzeko.",
  "connect.ended.stopped":
    "Zerbitzari nagusiak ezin izan du zerbitzari hau gehitzen amaitu. Ez da ezer instalatu. Zerbitzari hau zerbitzari nagusiaren «Waitron zerbitzariak» orrian agertzen bada, aukeratu «Kendu lokaletik» han. Ondoren, sakatu «Hasi berriro» hemen.",
  "connect.ended.membership_full":
    "Zerbitzari nagusiaren zerrenda beteta dago eta zerbitzari honek ezin izan du bat egin. Zerbitzari nagusiaren «Waitron zerbitzariak» orrian, aukeratu «Kendu zerrendatik» lokaletik kendutako zerbitzari baterako. Ondoren, sakatu «Hasi berriro» hemen.",
  "connect.ended.unknown":
    "Zerbitzari nagusiak amaitu du bat egiteko eskaera hau. Kodeak ez du balio jada eta ez da daturik bidali. Sakatu «Hasi berriro» beste kode bat lortzeko.",
  "connect.ended.code_taken":
    "Beste zerbitzari bat ari da bat egiteko kode hau erabiltzen. Sakatu «Hasi berriro» beste kode bat lortzeko.",
  "connect.ended.invalid":
    "Zerbitzari nagusiak ez du zerbitzari honen mezu bat onartu eta bat egiteko eskaera amaitu du. Sakatu «Hasi berriro» beste eskaera bat egiteko.",
  "connect.failed":
    "Bat egiteko prozesua eten da. Kodeak ez du balio jada eta ez da daturik bidali. Sakatu «Hasi berriro» beste kode bat lortzeko.",
  "connect.failed.not_found":
    "Zerbitzari nagusiak jada ez du zerbitzari honen eskaera. Eskaera iraungi edo amaitu da, edo zerbitzari nagusia berrabiarazi da. Sakatu «Hasi berriro» beste eskaera bat bidaltzeko.",
  "connect.failed.copy_invalid":
    "Zerbitzari nagusiak zerbitzari hau onartu du, baina honek ezin izan du erantzuna erabili. Ez da ezer instalatu. Sakatu «Hasi berriro» berriz saiatzeko.",
  "connect.refusal.join_invalid":
    "Bat egiteko prozesua eten da, zerbitzari batek ez duelako bestearen mezu bat onartu. Saiatu berriro.",
  "connect.refusal.join_not_found":
    "Zerbitzari nagusiak jada ez du zerbitzari honen eskaera. Eskaera iraungi edo amaitu da, edo zerbitzari nagusia berrabiarazi da. Hasi berriro bat egiteko prozesua.",
  "connect.refusal.join_address_mismatch":
    "Zerbitzari nagusiak beste sare-helbide batetik jaso du zerbitzari honen eskaera. Baliteke beste gailu bat trafikoa birbidaltzen aritzea. Konektatu bi zerbitzariak zuzenean lokalaren sarera eta saiatu berriro.",
  "connect.refusal.join_code_taken":
    "Beste zerbitzari bat ari da bat egiteko kode hau erabiltzen. Saiatu berriro beste kode bat lortzeko.",
  "connect.refusal.join_full_address":
    "Zerbitzari nagusiak eskaera gehiegi jaso ditu zerbitzari honetatik azken minutuan. Itxaron minutu bat eta saiatu berriro.",
  "connect.refusal.join_full_network":
    "Zerbitzari nagusiak bat egiteko eskaera gehiegi jaso ditu sare honetatik azken minutuan. Itxaron minutu bat eta saiatu berriro.",
  "connect.refusal.join_full_listed":
    "Beste {max} zerbitzarik eskatu diote zerbitzari nagusiari bat egitea. Hori da muga. Erantzun eskaerei edo baztertu zerbitzari nagusiaren «Waitron zerbitzariak» orrian eta saiatu berriro.",
  "connect.refusal.join_full_recent":
    "Zerbitzari nagusiak bat egiteko {max} eskaera jaso ditu azken {minutes} minutuetan. Hori da muga. Amaitutako eskaerak ere zenbatzen dira. Saiatu berriro {retryAt} igaro ondoren.",
  "connect.refusal.join_waiting":
    "Zerbitzari honek dagoeneko eskatu du bat egitea, edo aurreko eskaera amaitzen ari da oraindik. Sakatu «Hasi berriro» eskaera amaitu eta beste bat egiteko.",
  "connect.refusal.join_approving":
    "Zerbitzari nagusia dagoeneko hasi da zerbitzari hau gehitzen eta ezin da eskaera hemendik bertan behera utzi. Itxaron orri honek emaitza erakutsi arte. Ondoren, zerbitzari hau zerbitzari nagusiaren «Waitron zerbitzariak» orrian agertzen bada, aukeratu «Kendu lokaletik» han.",
  "connect.refusal.join_in_use":
    "Zerbitzari hau beste orri edo gailu batetik ari da bat egiten. Jarraitu han edo sakatu «Hasi berriro» hemen hasteko.",
  "connect.refusal.join_handle_invalid":
    "Orri honek jada ez du bat egiteko eskaera hau eta ezin du amaitu. Beste orri edo gailu batean jarraitu baduzu, amaitu han. Bestela, hasi berriro bat egiteko prozesua.",
  "connect.refusal.unreachable":
    "Zerbitzari honek ez du baliozko erantzunik jaso helbide honetako zerbitzari nagusitik. Egiaztatu helbidea eta ziurtatu bi zerbitzariak konektatuta daudela eta elkarrekin komunika daitezkeela. Ondoren, saiatu berriro.",
  "connect.refusal.clocks_apart":
    "Zerbitzari honek ezin izan du bat egin, bi erlojuen artean 10 minutuko edo gehiagoko aldea dagoelako (zerbitzari nagusian {primaryAt}, hemen {standbyAt}). Zuzendu oker dagoen erlojua eta saiatu berriro.",
  "connect.refusal.name_taken":
    "Zerbitzari honek lokaleko beste zerbitzari baten izena aukeratu du. Ez da ezer aldatu. Hasi berriro bat egiteko prozesua eta zerbitzari honek beste izen bat aukeratuko du.",
  "connect.refusal.insecure":
    "Orri honek ez du konexio segururik erabiltzen eta zerbitzari honek ezin du hemendik bat egin. Ireki orri hau https:// hasiera duen helbide batean eta saiatu berriro.",
  "connect.refusal.adopt_incomplete":
    "Zerbitzari honek bat egiteko aurreko saiakera erdizka utzi zuen. Ezin du bat egin berrezarri arte. Kargatu berriro orri hau zerbitzaria berrezartzeko.",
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
    "Sartu benetako kartak, langileak eta planoak, eta praktikatu probako ordainketekin. Praktikako salmentak ez zaizkio inoiz bidaltzen Zerga Agentziari.",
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
  "admin.first_names.hint": "Nortasun-agirian bezala",
  "admin.last_names.label": "Abizena edo abizenak",
  "admin.last_names.hint": "Nortasun-agirian bezala",
  "admin.display_name.label": "Bistaratzeko izena",
  "admin.display_name.hint": "Lankideek ikusiko duten izena",
  "admin.email.label": "Helbide elektronikoa",
  "admin.email.hint": "Saioa hasteko eta kontua berreskuratzeko",
  "admin.password.label": "Pasahitza",
  "admin.password.hint": "Kontrol-panelean saioa hasteko",
  "admin.pin.label": "PINa",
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
  "successor.unknown": "Lekua hartu duen Waitron zerbitzaririk badago, behin betiko itzalita dago.",
  "successor.gone": "Lekua hartu duen Waitron zerbitzaria{id} behin betiko itzalita dago.",
  "old_box.wrote_at": "Jatetxe honetako zerbitzari bat martxan zegoen oraindik ({time}).",
  "old_box.still_running":
    "Baliteke beste zerbitzaria oraindik martxan egotea, azken jardueraren ordua aldatu baita orri honek azken aldiz egiaztatu zuenetik. Ziurtatu beste zerbitzaria itzalita dagoela hau zerbitzari nagusi gisa leheneratu aurretik.",
  "old_box.consequence": "Bi Waitron zerbitzarik saltzen badute, ezingo da atzera egin.",
  "server_fields.legal_name":
    "Izenak gehienez 120 karaktere izan behar ditu. Kendu Zerga Agentziaren erregistroek onartzen ez dituzten ezkutuko karaktereak. Izena itsatsi ordez eskuz idatzita kendu ohi dira.",
  "server_fields.tax_id": "Egiaztatu IFZ. Enpresa berri batek berea behar du.",
  "server_fields.taxpayer_domicile": "Idatzi enpresaren zerga-helbide osoa.",
  "server_fields.day_cutover":
    "Ordu hori ez da baliozkoa. Idatzi 00:00 eta 23:59 arteko ordu bat, adibidez 04:00.",
};
