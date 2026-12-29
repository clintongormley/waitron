import type { StringKey } from "../strings.js";
import { basqueServers } from "./servers-eu.js";
import { basqueSignInAndShell } from "./sign-in-shell-eu.js";
import { basqueUsersAndAccessRoles } from "./users-and-access-roles-eu.js";

const checkThisDevice = "Alderatu gailu honen orduarekin";
const retryNow = "Saiatu berriro orain";

export const basqueBoxStatus = {
  "box_status.title": basqueSignInAndShell["nav.box_status"],
  "box_status.network.title": "Sarea",
  "box_status.network.password_wpa":
    "Pasahitzak 8 eta 63 ASCII karaktere inprimagarri artean izan behar ditu (azenturik gabeko letrak, zenbakiak, zuriuneak eta puntuazio-markak), edo 64 digituko gako hamaseitarra izan behar du.",
  "box_status.network.password_sae":
    "Pasahitzak 1 eta 256 byte artean izan behar ditu UTF-8 formatuan, kontrol-karaktererik gabe.",
  "box_status.network.forget": "Ahaztu gordetako wifi-sarea",
  "box_status.network.forget_question": "{name} ahaztu?",
  "box_status.network.forget_what":
    "Kendu gordetako sare hau zerbitzaritik. Berriro erabiltzeko, bilatu sarea eta idatzi berriro pasahitza.",
  "box_status.network.stop": basqueServers["servers.handover_stop"],
  "box_status.network.accepted":
    "Zerbitzariak eskaera onartu du. Emaitza hemen agertzeko minutu pare bat behar izan daitezke.",
  "box_status.network.last_change": "Azken aldaketa",
  "box_status.network.running": "Aldaketa egiten ari da.",
  "box_status.network.join_applied": "Wifi-ezarpenak uneko konfigurazioari aplikatu zaizkio.",
  "box_status.network.forget_applied": "Sarea uneko konfiguraziotik kendu da.",
  "box_status.network.join_failed": "Zerbitzaria ezin izan da sare honetara konektatu.",
  "box_status.network.forget_failed": "Zerbitzariak ezin izan du sare hau ahaztu.",
  "box_status.network.password_rejected": "Konexioa ukatu da. Baliteke pasahitza okerra izatea.",
  "box_status.network.not_found": "Ez da sarea aurkitu.",
  "box_status.network.timed_out": "Konektatzeko denbora agortu da.",
  "box_status.network.copy_pending": "Abiorako kopia egiaztatzeko zain dago.",
  "box_status.network.copy_current": "Abiorako kopia eguneratuta dago.",
  "box_status.network.copy_absent": "Ez dago wifi-ezarpenen kopiarik hurrengo abiorako.",
  "box_status.network.copy_failed": "Abiorako kopiak huts egin du.",
  "box_status.network.copy_cable":
    "Zerbitzariak dio kable bidez soilik konektatzeko konfiguratuta dagoela.",
  "box_status.network.copy_password": "Ez zegoen abiorako kopian erabiltzeko baliozko pasahitzik.",
  "box_status.network.copy_security": "Ezin dira sare honen segurtasun-ezarpenak abiorako kopiatu.",
  "box_status.network.copy_io": "Ezin izan da abiorako kopia idatzi.",
  "box_status.network.copy_unverified": "Ezin izan da idatzitako abiorako kopia egiaztatu.",
  "box_status.network.copy_unsafe":
    "Ezin izan da egiaztatu abioko unitatean edo kopiaren kokapenean idatz daitekeen.",
  "box_status.network.scan_failed": "Ezin izan dira wifi-sareak kargatu.",
  "box_status.network.cable": "Kable bidez konektatuta",
  "box_status.network.by_wifi": "{name} sarera wifi bidez konektatuta",
  "box_status.network.address": "Helbidea · {address}",
  "box_status.network.saved_as": "Gordetako wifi-sarea · {name}",
  "box_status.network.after_restart":
    "Baliteke zerbitzaria wifi-sare honetara ez konektatzea berrabiarazi ondoren.",
  "box_status.network.scan": "Konektatu wifi-sare batera",
  "box_status.network.scan_again": "Bilatu berriro",
  "box_status.network.join": "Konektatu",
  "box_status.network.password": "Wifi-sarearen pasahitza",
  "box_status.network.empty": "Ez da sarerik aurkitu.",
  "box_status.network.unsupported": "Segurtasun mota ez da onartzen",
  "box_status.network.warning":
    "Wifi-sarea aldatzean, baliteke orri honek zerbitzariarekiko konexioa galtzea.",
  "box_status.network.recovery":
    "Orriak zerbitzariarekiko konexioa galtzen badu, konektatu sare-kable bat edo erabili zerbitzariaren pantaila berriro konektatzeko.",
  "box_status.network.unknown": "Ez dakigu eskaeraren emaitza.",
  "box_status.network.disconnected": "Konektatu gabe",
  "box_status.network.failed": "Ezin izan da sarea kargatu.",
  "box_status.network.guide": "Sarearen gida",
  "box_status.updated": "Azken egiaztapena · {time}",
  "box_status.tabs": "Zerbitzariaren atalak",
  "box_status.tab.selling": "Saltzea",
  "box_status.tab.box": "Zerbitzaria",
  "box_status.tab.upgrades": "Eguneratzeak",
  "box_status.shutting_down": "Zerbitzaria itzaltzen",
  "box_status.part.sales": "Salmentak",
  "box_status.part.tax": "Zerga Agentzia",
  "box_status.part.spare": basqueServers["servers.standing.standby"],
  "box_status.spare.rebuilding": "Kopia berreraikitzen",
  "box_status.spare.unknown": "Zerbitzariak ezin du jakin noizkoa den kopia",
  "box_status.spare.behind": "{seconds} s atzeratuta",
  "box_status.spare.pending": "Azken aldaketak jasotzen",
  "box_status.spare.last": "Jasotako azken kopia · {time}",
  "box_status.part.printers": basqueSignInAndShell["nav.printers"],
  "box_status.part.readers": basqueSignInAndShell["nav.payments"],
  "box_status.part.clock": "Erlojua",
  "box_status.part.disk": "Diskoko lekua",
  "box_status.part.upgrade": "Waitronen bertsioa",
  "box_status.upgrades.on": "Aktibatuta, {start} eta {end} artean",
  "box_status.upgrades.off": "Desaktibatuta",
  "box_status.role.replaced": "Zerbitzari hau ordeztu egin da. Ez du saltzen.",
  "box_status.upgrades.spare": "Desaktibatuta, ordezko zerbitzari bat dagoen bitartean",
  "box_status.upgrades.change": "Aldatu",
  "box_status.upgrade_settings.title": "Eguneratze automatikoak",
  "box_status.upgrade_settings.start": "Hasiera-ordua",
  "box_status.upgrade_settings.end": "Amaiera-ordua",
  "box_status.upgrade_settings.automatic": "Baimendu instalazio automatikoa",
  "box_status.upgrade_settings.hours_help":
    "Erabili lokaleko ordua HH:MM formatuan. Bi orduak hutsik utziz gero, zerbitzariak ez ditu eskainitako eguneratzeak instalatuko.",
  "box_status.upgrade_settings.short_window":
    "Bi orduen artean gutxienez 60 minutu egon behar dira.",
  "box_status.upgrade_settings.read_failed":
    "Zerbitzariak ezin izan ditu eguneratzeen ezarpenak irakurri.",
  "box_status.upgrade_settings.save_unavailable":
    "Zerbitzariak ezin izan du egiaztatu aldaketak gorde diren.",
  "box_status.upgrade_settings.save_stale":
    "Norbaitek beste ezarpen batzuk gorde ditu eguneratzeetarako.",
  "box_status.upgrade_settings.save_busy": "Beste aldaketa bat gordetzen ari da.",
  "box_status.upgrade_settings.read_only":
    "Zerbitzari honetan eguneratzeen ezarpenak irakurri besterik ezin da egin.",
  "box_status.upgrade.allowed":
    "Baimena eman da {version} bertsiora eguneratzeko segurtasun-kopia berririk gabe",
  "box_status.upgrade.by": "{name} erabiltzaileak baimenduta, {time}",
  "box_status.upgrade.allow": "Eguneratu segurtasun-kopia berririk gabe",
  "box_status.upgrade.question": "Segurtasun-kopia berririk gabe eguneratu nahi duzu?",
  "box_status.upgrade.wait": "Itxaron segurtasun-kopiari",
  "box_status.upgrade.confirm": "Baimendu eguneratzea",
  "box_status.upgrade.not_recorded":
    "Ezin izan da zure eskaera erregistratu eta ez da ezer aldatu.",
  "box_status.upgrade.replaced": "{version} bertsioa dagoeneko ez da eskaintzen.",
  "box_status.upgrade.when":
    "Zerbitzaria {version} bertsiora eguneratuko da baimendutako hurrengo tartean, {start} eta {end} artean.",
  "box_status.upgrade.risk":
    "Eguneratzean zerbitzaria hondatzen bada, zerbitzaritik kanpoko azken segurtasun-kopiaz geroztik egindako salmentak gal daitezke.",
  "box_status.upgrade.risk_time":
    "Eguneratzean zerbitzaria hondatzen bada, zerbitzaritik kanpoko azken segurtasun-kopiaz ({time}) geroztik egindako salmentak gal daitezke.",
  "box_status.upgrade.version": "{version} bertsioa",
  "box_status.upgrade.last": "Zerbitzari honetatik kanpoko azken kopia · {time}",
  "box_status.upgrade.upgraded": "{fromVersion} bertsiotik {toVersion} bertsiora eguneratu da",
  "box_status.upgrade.rolled_back":
    "{toVersion} bertsiorako eguneratzeak ez du funtzionatu. Zerbitzaria {fromVersion} bertsiora itzuli da.",
  "box_status.system": "Zerbitzariaren sistema",
  "box_status.system.available": "Sistemaren eguneratzea eskuragarri",
  "box_status.system.fixes": "Azken segurtasun-zuzenketak: {date}",
  "box_status.system.prepare": "Prestatu eguneratzea",
  "box_status.system.preparing": "Eguneratzea prestatzen · 4 urratsetatik {step}.a",
  "box_status.system.selling": "Salmenta-puntuko terminalek saltzen jarraitzen dute.",
  "box_status.system.ready": "Eguneratzea prest dago",
  "box_status.system.restart": "Eguneratu eta berrabiarazi",
  "box_status.system.question": "Waitron zerbitzaria eguneratu eta berrabiarazi nahi duzu?",
  "box_status.system.what":
    "Salmenta-puntuko terminal guztiek saltzeari utziko diote zerbitzaria berriro prest egon arte. Eguneratzeak ez badu funtzionatzen, zerbitzaria orain duen sistemara itzuliko da.",
  "box_status.system.updating": "Eguneratzen",
  "box_status.system.checking": "Eguneratzea egiaztatzen",
  "box_status.system.may_restart": "Baliteke zerbitzaria berriro berrabiaraztea.",
  "box_status.system.updated": "Eguneratuta",
  "box_status.system.went_back": "Zerbitzariak lehen zuen sistema darabil.",
  "box_status.system.undone": "Eguneratzeak ez du funtzionatu: {reason}.",
  "box_status.system.undone_unknown": "Eguneratzeak ez du funtzionatu.",
  "box_status.system.undone.waitron": "Waitron ez da abiatu",
  "box_status.system.undone.network": "zerbitzariak ez zuen sarerik",
  "box_status.system.undone.clock": "zerbitzariak ezin izan du ordua Internet bidez egiaztatu",
  "box_status.system.undone.start": "sistema berria ez da abiatu",
  "box_status.system.failed.fetch": "Ezin izan da eguneratzea deskargatu.",
  "box_status.system.failed.space": "Ez dago eguneratzerako nahikoa leku diskoan.",
  "box_status.system.failed.chip":
    "Ezin izan da eguneratzea prestatu: zerbitzaria azkenekoz abiatu zenean, diskoa gako nagusiarekin ireki zen.",
  "box_status.system.failed.other": "Ezin izan da eguneratzea prestatu.",
  "box_status.system.failed.restart": "Ezin izan da zerbitzaria berrabiarazi.",
  "box_status.state.ok": "Ondo",
  "box_status.state.attention": "Arreta behar du",
  "box_status.state.stopped": "Zerbait ezin da gorde edo kobratu",
  "box_status.sales.ok": "Normaltasunez erregistratzen dira",
  "box_status.sales.last": "Azken salmenta · {time}",
  "box_status.sales.none": "Oraindik ez dago salmentarik",
  "box_status.sales.clock_waiting": "Ezin da kobratu zerbitzariaren ordua berretsi arte",
  "box_status.sales.disk_full": "Ezin da salmentarik gorde: diskoa beteta dago",
  "box_status.disk.full": "Diskoa beteta dago: ezin da ezer gorde",
  "box_status.disk.low": "Ia beteta: {total} guztira, {free} libre",
  "box_status.notice.clock_unusable":
    "Ezin dira salmentak erregistratu, zerbitzariaren ordua okerra da",
  "box_status.tax.practice": "Praktikako salmentak ez dira bidaltzen",
  "box_status.tax.ok": "Normaltasunez bidaltzen dira",
  "box_status.tax.not_filing": "Zerbitzari honek ez dio erregistrorik bidaltzen Zerga Agentziari",
  "box_status.tax.unsent":
    "{count} erregistro bidali gabe · zerbitzaria bere kabuz saiatuko da berriro",
  "box_status.tax.unsent_one":
    "Erregistro 1 bidali gabe · zerbitzaria bere kabuz saiatuko da berriro",
  "box_status.tax.unsent_held": "{count} erregistro bidali gabe · gutxienez bat geldirik dago",
  "box_status.tax.unsent_held_one": "Erregistro 1 bidali gabe · geldirik dago",
  "box_status.tax.last_accepted": "Onartutako azken erregistroa · {time}",
  "box_status.tax.unsent_since": "Bidali gabe noiztik · {time}",
  "box_status.tax.nothing_yet": "Oraindik ez dago ezer bidaltzeko",
  "box_status.retry": retryNow,
  "box_status.retry_help_label": `Zer egiten du «${retryNow}» aukerak?`,
  "box_status.retry_help":
    "Bidalketak huts egin ondoren zain dauden erregistroak berriro bidaltzen saiatzen da. Baliteke oraindik itxaron behar izatea.",
  "box_status.retry_help_guide": "Berriro saiatzeari buruzko informazio gehiago",
  "box_status.retried":
    "Zerga Agentziak hurrengo bidalketa baimendu bezain laster, {count} erregistro berriro bidaltzen saiatuko da zerbitzaria.",
  "box_status.retried_one":
    "Zerga Agentziak hurrengo bidalketa baimendu bezain laster, erregistro 1 berriro bidaltzen saiatuko da zerbitzaria.",
  "box_status.retried_none": "Ez zegoen berriro bidaltzeko zain zegoen erregistrorik.",
  "box_status.retry_awaiting_certificate":
    "Ezin da ezer bidali Zerga Agentziarako zure ziurtagiria instalatu arte.",
  "box_status.bucket.off": "Konfiguratu gabe",
  "box_status.bucket.ok": "Eguneratuta",
  "box_status.bucket.behind": "{minutes} min atzeratuta",
  "box_status.bucket.not_copying": "Ez da kopiatzen ari",
  "box_status.backups.last": "Azken segurtasun-kopia · {time}",
  "box_status.not_needed": "Ez da beharrezkoa",
  "box_status.mark_not_needed": "Markatu beharrezkoa ez dela",
  "box_status.mark_needed": "Markatu beharrezkoa dela",
  "box_status.printers.none": "Ez dago inprimagailurik konfiguratuta",
  "box_status.readers.none": "Ez dago txartel-irakurgailurik konfiguratuta",
  "box_status.readers.other": "Txartelak {name} gailuan kobratzen dira",
  "box_status.no_problems": "Ez da arazorik jakinarazi",
  "box_status.clock.synced": "Interneteko orduarekin sinkronizatuta",
  "box_status.clock.not_synced": "Interneteko orduarekin sinkronizatu gabe",
  "box_status.clock.not_reached":
    "Zerbitzaria ordua Internetetik lortzen saiatzen ari da oraindik.",
  "box_status.clock.not_running":
    "Zerbitzariaren ordua mantentzen duen zatia ez dago martxan, eta baliteke erlojua gaizki egotea.",
  "box_status.clock.unreadable": "Zerbitzariak ezin du jakin erlojua sinkronizatuta dagoen",
  "box_status.clock.sells": "Saltzen jarrai dezakezu.",
  "box_status.clock.says": "Zerbitzariaren ordua: {boxAt}.",
  "box_status.clock.agreed": "Bat datozen gailuak: 2tik {agreed}.",
  "box_status.clock.waiting_jumped": "Zerbitzariaren erlojuak jauzi egin du.",
  "box_status.clock.waiting_future_date": "Zerga Agentziak salmenta bat ukatu du orduagatik.",
  "box_status.clock.confirm": "Data eta ordua zuzenak dira",
  "box_status.clock.confirm_help": `Berretsi goiko data eta ordua konfiantzazko erloju batekoekin bat badatoz soilik. Bestela, aukeratu «${checkThisDevice}».`,
  "box_status.clock.confirm_help_host_silent": `Berretsi goiko data eta ordua konfiantzazko erloju batekoekin bat badatoz soilik. Alderatzeko, aukeratu «${checkThisDevice}». Bat ez badatoz, zerbitzariak ezin du erlojua zuzendu Interneteko ordua irakurtzen duen osagaiak erantzun arte, eta kobrantzek etenda jarraituko dute.`,
  "box_status.clock.confirm_refused_stale":
    "Berrespena bidali bitartean zerbitzariaren ordua aldatu da.",
  "box_status.clock.confirm_refused_moved":
    "Zerbitzariaren ordua aldatu da orri honetan erakutsi zenetik.",
  "box_status.clock.admin.confirmed":
    "Gailu honen ordua bat dator. Zerbitzariaren ordua berretsi da.",
  "box_status.clock.admin.open": checkThisDevice,
  "box_status.clock.admin.sign_in_hint": `Zerbitzariaren data eta ordua berresteko edo zuzentzeko «${basqueUsersAndAccessRoles["permission.node.manage"]}» baimena behar duzu. Saioa berriro hasten baduzu, uneko saioa amaituko da lehenik.`,
  "box_status.clock.admin.times": "Zerbitzariaren ordua: {box}. Gailu honena: {device}.",
  "box_status.clock.admin.differ":
    "Zerbitzariak ezin izan du egiaztatu bere orduaren eta zure gailuarenaren artean gehienez minutu bateko aldea dagoen.",
  "box_status.clock.admin.differ_host_silent":
    "Zerbitzariak ezin izan du egiaztatu bere orduaren eta zure gailuarenaren artean gehienez minutu bateko aldea dagoen. Ezin da ordua zuzendu Interneteko ordua irakurtzen duen osagaiak erantzun arte. Kobrantzek etenda jarraitzen dute.",
  "box_status.clock.admin.set.question":
    "Zerbitzariaren ordua: {box}. Zure gailuarena: {device}. Zure gailuaren ordua erabili nahi duzu?",
  "box_status.clock.admin.set.confirm": "Erabili ordu hau",
  "box_status.clock.admin.set.done": "Zerbitzariaren ordua doitu da.",
  "box_status.clock.admin.set.sign_in_again": "Hasi saioa berriro jarraitzeko.",
  "box_status.clock.admin.set.refused.synchronised":
    "Zerbitzariak Internet bidez sinkronizatzen du erlojua eta ordua zuzena dela dio. Ez du gailu baten ordua hartzen.",
  "box_status.clock.admin.set.refused.stale": "Zerbitzariaren ordua aldatu da egiaztatzean.",
  "box_status.clock.admin.set.refused.host_unavailable":
    "Zerbitzariak ezin du bere erlojua doitu, hori egiten duen osagaiak ez duelako erantzuten. Interneteko konexioa badu, baliteke ordu-zerbitzuak erlojua bere kabuz zuzentzea.",
  "box_status.clock.admin.set.refused.target_invalid":
    "Zerbitzariak ez du gailu honen data onartzen.",
  "box_status.clock.admin.set.refused.pending_step":
    "Zerbitzariak oraindik ez du azken ordu-aldaketa gordetzen amaitu.",
  "box_status.clock.admin.set.refused.same_machine":
    "Pantaila hau zerbitzariarena da eta haren erlojuaren ordua erakusten du.",
  "box_status.clock.admin.set.refused.not_stopped":
    "Jada ez da beharrezkoa zerbitzariaren erlojua doitzea.",
  "box_status.clock.admin.set.refused.stopped":
    "Zerbitzariaren erlojuak 2024ko urriaren 28a baino lehenagoko data erakusten du eta ezin da horrela utzi.",
  "box_status.clock.admin.set.failed.refused": "Zerbitzariak ezin izan du erlojua doitu.",
  "box_status.clock.admin.set.failed.unverified":
    "Zerbitzariak erlojua doitu du, baina ezin izan du egiaztatu ordua zure gailuarenarekin bat datorren.",
  "box_status.clock_check_help_label": "Zer egiten du egiaztapen honek?",
  "box_status.clock_check_help":
    "Zerbitzariaren ordua gailu honenarekin alderatzen du. Kobrantzak etenda badaude eta aldea minutu batekoa edo txikiagoa bada, ordua berretsi eta kobrantzak berriro hasten dira. Aldea handiagoa bada eta zerbitzariak bere erlojua doitu badezake, gailu honen ordua erabil dezakezu. Egiaztatu lehenik gailuaren ordua zuzena dela. Ez du funtzionatzen zerbitzariaren beraren pantailan.",
  "box_status.clock_check_help_guide": "Erlojua egiaztatzeari buruzko informazio gehiago",
  "box_status.disk.free": "{total} guztira, {free} libre",
  "box_status.disk.unreadable": "Zerbitzariak ezin du diskoa neurtu",
  "box_status.disk.database": "Zure datuak: {size}",
  "box_status.disk.backups": "Zerbitzari honetako segurtasun-kopiak: {size}",
  "box_status.disk.not_locked":
    "Diskoa blokeatu gabe: hura lapurtzen duenak bertan dagoen guztia irakurri ahal izango du.",
  "box_status.disk.logs": "Erregistro teknikoak: {size}",
  "box_status.disk.other": "Gainerako guztia: {size}",
  "box_status.free": "Askatu {size}",
  "box_status.free_help": "Zure salmentak, ezarpenak eta segurtasun-kopiak gorde egiten dira.",
  "box_status.free_none": "Zerbitzariak ez du bere kabuz ezaba dezakeen ezer.",
  "box_status.free_deletes":
    "Hutsegiteen txosten eta erregistro zaharrak eta eten den kopia baten fitxategiak ezabatzen ditu.",
  "box_status.free_read_only":
    "Zerbitzari honek irakurtzeko soilik den kopia bat gordetzen du eta ezin du hemendik lekurik askatu.",
  "box_status.free_backup_running":
    "Segurtasun-kopia bat egiten ari da eta aldi baterako fitxategiak ez dira kontatzen.",
  "box_status.freed": "{size} askatu dira.",
  "box_status.free_help_label": "Zer gordetzen du «Askatu» aukerak?",
  "box_status.free_help_guide": "Lekua askatzeari buruzko informazio gehiago",
  "box_status.shutdown.title": "Itzali Waitron zerbitzari hau",
  "box_status.shutdown.check_and_shut_down": "Egiaztatu eta itzali",
  "box_status.shutdown.handover": "Eskualdatu ordezko Waitron zerbitzariari",
  "box_status.shutdown.spare_check":
    "Utzi ordezko Waitron zerbitzaria piztuta. Waitronek egiaztatuko du azken eguneratzea jaso duela, zerbitzari hau itzaltzeko esan aurretik.",
  "box_status.shutdown.checking_pair":
    "Waitron lana amaitzeko zain dago azken segurtasun-kopia eta ordezko Waitron zerbitzariaren kopia egiaztatzeko. Utzi bi zerbitzariak piztuta.",
  "box_status.shutdown.bucket_check":
    "Waitronek egiaztatuko du segurtasun-kopien kokapenean azken eguneratzea dagoela, Waitron zerbitzaria itzaltzeko esan aurretik.",
  "box_status.shutdown.checking_bucket":
    "Segurtasun-kopien kokapenak dena duela egiaztatzen. Utzi zerbitzaria piztuta.",
  "box_status.shutdown.retry_check": basqueServers["servers.join_check_again"],
  "box_status.shutdown.download_what":
    "Waitronek lana eten eta azken segurtasun-kopia bat egiaztatzen du Waitron zerbitzari honetan, deskarga dezazun.",
  "box_status.shutdown.checked":
    "Waitronek Waitron zerbitzari honetako segurtasun-kopia egiaztatu du.",
  "box_status.shutdown.download":
    "Waitronek Waitron zerbitzari honetako segurtasun-kopia egiaztatu du. Deskargatu itzali aurretik.",
  "box_status.shutdown.download_backup": "Deskargatu egiaztatutako segurtasun-kopia",
  "box_status.shutdown.backup_saved": "Segurtasun-kopia gorde dut",
  "box_status.shutdown.saved_question": "Segurtasun-kopia eta gako nagusia gorde dituzu?",
  "box_status.shutdown.check_file": "Egiaztatu {name} ({size}) Deskargak karpetan gorde duzula.",
  "box_status.shutdown.keys": "Segurtasun-kopia hau leheneratzeko, gako nagusia behar duzu.",
  "box_status.shutdown.question": "Waitron zerbitzari hau itzali nahi duzu?",
  "box_status.shutdown.clock_out_first":
    "Jarraitu aurretik, eskatu txanda irekita dutenei irteera erregistratzeko.",
  "box_status.shutdown.working": "Lanean",
  "box_status.shutdown.what":
    "Waitronek salmentak eta langileen sarrera-irteeren erregistroa eteten ditu gordetako helmuga bakoitzean segurtasun-kopia oso bat gorde eta egiaztatu bitartean. Leheneratzeko, segurtasun-kopia eta gako nagusia behar dituzu. Zerbitzaria abiatzean, administratzaile batek erabaki behar du hemen berriro salduko den.",
  "box_status.shutdown.password_reason": `Zure pasahitza erabil dezakezu saioa berriro hasi eta bertan behera uzteko edo Waitron zerbitzaria berriro abiatzean jarraitzeko. Oraindik pasahitzik ez baduzu, ezarri bat «${basqueSignInAndShell["action.account_settings"]}» atalean jarraitu aurretik.`,
  "box_status.shutdown.add_password": "Pasahitza behar duzu Waitron zerbitzari hau itzaltzeko.",
  "box_status.shutdown.checking":
    "Waitron lana amaitzeko zain dago azken segurtasun-kopia egiaztatzeko. Utzi Waitron zerbitzaria piztuta.",
  "box_status.shutdown.paused": "Itzaltze-prozesua etenda dago.",
  "box_status.shutdown.failed_destination":
    "Kaltetutako segurtasun-kopiaren helmuga: {destination}.",
  "box_status.shutdown.retry": "Saiatu berriro segurtasun-kopia egiten",
  "box_status.shutdown.stalled":
    "Segurtasun-kopiaren igoera trabatu da eta lana etenda dago. Waitronek itxaroten jarrai dezake igotzeko denbora agortu arte.",
  "box_status.shutdown.keep_waiting": "Jarraitu itxaroten",
  "box_status.shutdown.anyway": "Itzali hala ere",
  "box_status.shutdown.anyway_question": "Beste segurtasun-kopiarik egin gabe itzali nahi duzu?",
  "box_status.shutdown.anyway_warning":
    "Leheneratu behar izanez gero, baliteke aurreko segurtasun-kopia bat erabili behar izatea eta ordutik egindako lana galtzea.",
  "box_status.shutdown.unchecked":
    "Orain Waitron zerbitzaria itzal dezakezu. Baliteke leheneratzeko aurreko segurtasun-kopia bat behar izatea.",
  "box_status.shutdown.ready": "Segurtasunez itzal dezakezu",
  "box_status.shutdown.may_disconnect":
    "Waitron zerbitzaria automatikoki itzaltzen bada, baliteke orri honek konexioa galtzea.",
  "box_status.shutdown.power_off_requesting": "Waitron zerbitzariari itzaltzeko eskatzen ari zaio.",
  "box_status.shutdown.power_off_requested":
    "Waitronek Waitron zerbitzariari itzaltzeko eskatu dio.",
  "box_status.shutdown.power_off_unconfirmed":
    "Waitronek ezin izan du egiaztatu Waitron zerbitzaria automatikoki itzali den.",
  "box_status.shutdown.power_off_manual":
    "Waitron zerbitzariak piztuta jarraitzen badu, itzali eskuz.",
  "box_status.shutdown.older_backup":
    "Baliteke leheneratzeko aurreko segurtasun-kopia bat behar izatea.",
  "box_status.shutdown.cancel": "Utzi bertan behera eta jarraitu lanean",
  "box_status.restart.title": "Berrabiarazi Waitron zerbitzaria",
  "box_status.restart.question": "Waitron zerbitzaria berrabiarazi nahi duzu?",
  "box_status.restart.what":
    "Waitron zerbitzarian berrabiaraziko da. Salmenta-puntuko terminal guztiek saltzeari utziko diote zerbitzaria berriro prest egon arte.",
  "box_status.restart.stop": basqueServers["servers.handover_stop"],
  "box_status.restart.confirm": "Berrabiarazi",
  "box_status.restart.done": "Zerbitzaria berrabiarazten ari da.",
  "box_status.restart.read_only":
    "Waitron zerbitzari honek beste zerbitzari baten irakurtzeko soilik den kopia bat gordetzen du eta ezin da hemendik berrabiarazi.",
  "box_status.restart_help_label": "Noiz berrabiarazi Waitron zerbitzaria",
  "box_status.restart_help":
    "Berrabiarazi abisu batek hala dioenean. Salmenta-puntuko terminalek saltzeari utziko diote Waitron zerbitzaria berriro prest egon arte.",
  "box_status.restart_help_guide":
    "Waitron zerbitzaria berrabiarazteari buruzko informazio gehiago",
  "box_status.checks_unavailable":
    "Ezin izan dira egiaztapen batzuk egin. Baliteke orri honek arazo guztiak ez erakustea.",
  "box_status.other_alerts": "Beste {count} abisu",
  "box_status.other_alerts_one": "Beste abisu bat",
  "box_status.read_error": "Ezin izan da zerbitzariaren egoera kargatu.",
  "box_status.alerts_unavailable": "Ezin izan dira abisuak kargatu.",
} satisfies Partial<Record<StringKey, string>>;
