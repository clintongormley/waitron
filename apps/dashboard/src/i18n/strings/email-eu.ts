import { basqueSignInAndShell } from "./sign-in-shell-eu.js";

export const basqueEmail = {
  "email.title": basqueSignInAndShell["nav.email"],
  "email.local_capture":
    "Mezuak Waitron zerbitzari honetan gordetzen dira. Ez da mezurik bidaltzen Internet publikotik.",
  "email.smtp": "Posta-zerbitzaria kontuen mezuak bidaltzeko konfiguratuta dago.",
  "email.cloud": "Waitron Cloudek gonbidapenak eta pasahitza berrezartzeko mezuak bidaltzen ditu.",

  "email.guest.heading": "Bezeroentzako mezuak",
  "email.guest.ready": "Eskaera prest",
  "email.guest.receipt": "Jasotzeko eskaeraren tiketa",
  "email.guest.message": "Mezua",
  "email.guest.insert": "Txertatu",
  "email.guest.order": "Eskaeraren zenbakia",
  "email.guest.venue": "Lokalaren izena",
  "email.guest.invoice": "Tiketaren zenbakia",
  "email.guest.amount": "Guztira",
  "email.guest.duplicate": "{name} behin baino gehiagotan agertzen da.",
  "email.guest.unknown": "Ez da {name} ezagutzen.",
  "email.guest.url": "Mezuak web-helbide bat dauka.",
  "email.guest.long": "Mezuak 300 karaktere baino gehiago ditu.",
  "email.guest.control": "Mezuak ezkutuko karaktere bat dauka.",
  "email.guest.line": "Mezuak lerro-jauzi bat dauka.",
  "email.guest.load": "Ezin izan dira bezeroentzako mezuak kargatu.",

  "email.empty": "Oraindik ez dago jasotako mezurik.",
  "email.load_failed": "Ezin izan da posta kargatu.",
  "email.daily_report.load_error": "Ezin izan da eguneroko txostenaren konfigurazioa kargatu.",
  "email.message_load_failed": "Ezin izan da mezua kargatu.",
  "email.pause.notice":
    "Waitron Cloudek ordainpeko posta eten du azkenaldian mezu gehiegi itzuli edo zabor-postatzat markatu direlako. Etenaldiak dirauen bitartean ezin du ordainpeko mezurik bidali, hala nola fakturak eta eguneroko salmenta-txostenak.",
  "email.pause.review":
    "Berrikusi beheko entrega-hutsak eta hautatu «Jarraitu bidaltzen». Blokeatutako helbideek blokeatuta jarraituko dute.",
  "email.pause.operator":
    "Cloudek lokalaren jabeari eta Waitroni jakinarazten die. Waitronek bakarrik amaitu dezake etenaldi berri hau, berrikusi ondoren.",
  "email.pause.resume": "Jarraitu bidaltzen",
  "email.pause.resumed": "Waitron Cloud berriro hasi da bidaltzen.",
  "email.pause.failed": "Waitron Cloudek ezin izan dio bidalketari berriro ekin.",
  "email.retry.paused": "Waitron Cloudek ordainpeko posta eten du. Ez da mezua bidali.",
  "email.failures.title": "Ezin izan da entregatu",
  "email.failures.no_address": "Helbidea ez dago erabilgarri",
  "email.failures.empty": "Ez da entrega-hutsik izan azken 31 egunetan.",
  "email.failures.load_failed": "Ezin izan dira entrega-hutsak kargatu.",
  "email.failures.more": "Beste {count} azken 31 egunetan.",
  "email.failures.invoice": "Faktura",
  "email.failures.collection_ready": "Eskaera prest",
  "email.failures.daily_report": "Eguneroko salmenta-txostena",
  "email.failures.attendance_question": "Sarrera edo irteera fitxatu gabe",
  "email.failures.monthly_hours_reminder": "Orduen hileko abisua",
  "email.failures.box_alert": "Waitron zerbitzariaren abisua",
  "email.failures.hard_bounce": "Hartzailearen posta-zerbitzariak helbidea baztertu du",
  "email.failures.complaint": "Hartzaileak mezua zabor-postatzat markatu du",
  "email.failures.provider_suppressed":
    "Posta-hornitzaileak helbide honetarako bidalketak blokeatu ditu",
  "email.retry.open": "Saiatu berriro bidaltzen",
  "email.retry.address": "Idatzi helbide elektroniko osoa",
  "email.retry.send": "Bidali berriro",
  "email.retry.check_send": "Egiaztatu eta bidali",
  "email.retry.sending": "Bidaltzen…",
  "email.retry.invalid": "Idatzi helbide elektroniko osoa.",
  "email.retry.queued": "Waitron Cloudek mezua bidaltzeko ilaran jarri du.",
  "email.retry.already_queued": "Waitron Cloudek mezua bidaltzeko ilaran jarria zuen dagoeneko.",
  "email.retry.refused": "Waitron Cloudek ez du mezua bidaltzeko ilaran jarri.",
  "email.retry.blocked":
    "Waitron Cloudek helbide hau blokeatuta mantendu du. Saiakera honek ez du agortu 30 egunean behin desblokeatzeko aukera.",
  "email.retry.unknown":
    "Waitron Cloudek ezin izan du baieztatu mezua ilaran jarri duen. Berrespenik gabe, Waitronek 24 ordu itxaroten ditu aurreko saiakeratik beste kopia bat bidali ahal izateko.",
  "email.retry.allowance_exhausted": "Lokalak Waitron Cloudeko posta-kuota agortu du.",
  "email.retry.cooldown_until":
    "Waitron Cloudek 30 egunean behin desblokea dezake helbide bat. Hurrengo aukera data honetatik aurrera egongo da erabilgarri — {date}.",
  "email.refresh": "Freskatu sarrerako ontzia",
  "email.from": "Nork",
  "email.to": "Nori",
  "email.open_link": "Ireki kontuaren esteka",
  "email.settings.heading": "Posta-zerbitzaria",
  "email.settings.load_error": "Ezin izan da posta-zerbitzariaren konfigurazioa kargatu.",
  "email.cloud.enable": "Aktibatu langileen posta Clouden",
  "email.cloud.check": "Egiaztatu langileen posta Clouden",
  "email.cloud.approve":
    "Onartu langileen posta Clouden. Itzuli hona eta hautatu «Egiaztatu langileen posta Clouden».",
  "email.cloud.on": "Langileen posta aktibo dago Clouden.",
  "email.cloud.last_on":
    "Azken berrespenean langileen posta aktibo zegoen Clouden. Egiaztatu oraingo egoera.",
  "email.cloud.admin_sign_out":
    "Administratzaile gisa saioa hasten baduzu, uneko saioa amaituko da.",
  "email.cloud.smtp":
    "Langileen posta aktibo dago Clouden. Zure posta-zerbitzaria erabiltzen ari da.",
  "email.cloud.off": "Langileen posta desaktibatuta dago oraindik Clouden.",
  "email.cloud.blocked": "Nabigatzaileak ez du Waitron Cloudeko fitxa ireki.",
  "email.cloud.unsupported":
    "Cloudek ez du Waitron zerbitzari honetarako langileen posta onartzeko aukerarik eskaintzen.",
  "email.cloud.failed": "Ezin izan da Cloudekin harremanetan jarri edo langileen posta berretsi.",
  "email.daily_report.heading": `${basqueSignInAndShell["nav.sales"]} — eguneroko mezua`,
  "email.daily_report.hint": `Itxiera automatikoaren ondoren, mezuak eguneko guztizkoak eta «${basqueSignInAndShell["nav.sales"]}» ataleko txosten osorako esteka erakusten ditu.`,
  "email.daily_report.enabled": "Bidali eguneroko txostena posta elektronikoz",
  "email.daily_report.recipients": "Hartzaileak (nahitaezkoa)",
  "email.daily_report.pick_recipient":
    "Hautatu gutxienez «Salmentak eta kobrantzak» atalerako sarbidea duen pertsona bat.",
  "email.daily_report.stale": "Ezarpen hauek beste nonbait aldatu dira.",
  "email.settings.guide": "Posta konfiguratzeko laguntza",
  "email.settings.remove_help": "Zer gertatzen den posta-zerbitzaria kentzean",
  "email.settings.remove": "Kendu posta-zerbitzaria",
  "email.settings.remove_question": "Posta-zerbitzaria kendu nahi duzu?",
  "email.settings.remove_confirm": "Kendu",
  "email.settings.prepare_save":
    "Posta-zerbitzari bat gordetzean, gonbidapenak eta pasahitza berrezartzeko mezuak hartzaileen sarrera-ontzietara bidaliko dira.",
  "email.settings.remove_capture":
    "Posta berriro gordeko da Waitron zerbitzari honetako probako sarrera-ontzian.",
  "email.settings.remove_live":
    "Ezin izango da kontuen mezurik edo fakturarik bidali beste posta-zerbitzari bat konfiguratu arte. Lokalak martxan jarraituko du.",
  "email.settings.change": "Aldatu posta-zerbitzaria",
  "email.settings.set_up": "Konfiguratu posta-zerbitzaria",
  "email.settings.cloud_invoices": "Waitron Cloud fakturak bidaltzeko konfiguratuta dago.",
  "email.settings.unavailable":
    "Ezin da fakturarik posta elektronikoz bidali posta-zerbitzaririk konfiguratu gabe.",
  "email.settings.invalid_sender":
    "Fakturetarako gordetako bidaltzailearen helbidea ez da baliozkoa.",
  "email.settings.captured":
    "Fakturen mezuak Waitron zerbitzari honetan gordetzen dira. Ez dira kanpora bidaltzen.",
  "email.settings.gateway":
    "Fakturak posta-zerbitzari honen bidez bidaltzen dira posta elektronikoz.",
  "email.settings.authentication": "Erabili autentifikazioa",
  "email.settings.server": "Posta-zerbitzaria",
  "email.settings.port": "Ataka",
  "email.settings.port_hint": "Adibidez, {port}",
  "email.settings.encryption": "Zifratzea",
  "email.settings.user": "Erabiltzailea",
  "email.settings.password": "Pasahitza",
  "email.settings.password_help_label": "Postako pasahitzerako laguntza",
  "email.settings.password_help":
    "Google Workspace erabiltzeko, aktibatu bi urratseko egiaztapena Google-ko kontuan eta sortu aplikazio-pasahitz bat. Aktibatu «Erabili autentifikazioa» eta itsatsi aplikazio-pasahitza «Pasahitza» eremuan. Baliteke zure erakundearen ezarpenek aplikazio-pasahitzak blokeatzea.",
  "email.settings.password_help_guide": "Erabili Google Workspace-ko aplikazio-pasahitza",
  "email.settings.from": "Bidaltzailearen helbidea",
  "email.settings.server_error": "Idatzi posta-zerbitzariaren izena.",
  "email.settings.port_error": "Idatzi 1 eta 65535 arteko zenbaki osoa atakarako.",
  "email.settings.encryption_error": "Hautatu TLS edo STARTTLS.",
  "email.settings.user_error": "Idatzi posta-zerbitzariaren erabiltzailea.",
  "email.settings.password_error": "Idatzi posta-zerbitzariaren pasahitza.",
  "email.settings.from_error": "Idatzi baliozko helbide elektroniko bat bidaltzailearentzat.",
  "email.settings.fresh_authentication":
    "Idatzi berriro erabiltzailea eta pasahitza autentifikazioa duen posta-zerbitzari hau aldatzeko.",
  "email.settings.test": "Bidali proba zure helbide elektronikora",
  "email.settings.testing": "Proba bidaltzen…",
  "email.settings.test_help": "Probaren emaitzari buruzko laguntza",
  "email.settings.accepted": "Posta-zerbitzariak proba-mezua onartu du. Begiratu sarrera-ontzia.",
};
