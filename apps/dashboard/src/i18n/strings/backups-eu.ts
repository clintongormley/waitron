import { basqueSignInAndShell } from "./sign-in-shell-eu.js";

export const basqueBackups = {
  "recovery_pack.title": "Berreskuratze-paketea",
  "recovery_pack.intro": "Gorde berreskuratze-paketea leku seguruan, Waitron zerbitzaritik urrun.",
  "recovery_pack.none": "Oraindik ez da berreskuratze-paketerik sortu.",
  "recovery_pack.up_to_date":
    "{number}. berreskuratze-paketea egunean dago. Sortze-data: {date}. Sortzailea: {name}.",
  "recovery_pack.up_to_date_unnamed":
    "{number}. berreskuratze-paketea egunean dago. Sortze-data: {date}.",
  "recovery_pack.keep":
    "Gorde {name} gako nagusia duen paketea eta aurreko guztiak, gako horietakoren bat behar izan dezaketen segurtasun-kopiak dituzun bitartean.",
  "recovery_pack.out_of_date_cloud":
    "{number}. berreskuratze-paketea zaharkituta dago (sortze-data: {date}). Ez du Waitron Clouden QR kodea.",
  "recovery_pack.out_of_date_copies":
    "{number}. berreskuratze-paketea zaharkituta dago (sortze-data: {date}). Ez du adierazten non dauden orain kopiak.",
  "recovery_pack.out_of_date_cloud_copies":
    "{number}. berreskuratze-paketea zaharkituta dago (sortze-data: {date}). Ez du Waitron Clouden QR kodea, ezta kopien uneko kokapena ere.",
  "recovery_pack.copies_unreadable":
    "{number}. berreskuratze-paketea (sortze-data: {date}). Waitron zerbitzariak ezin du kopien uneko kokapena irakurri.",
  "recovery_pack.make_new": "Inprimatu berreskuratze-paketea.",
  "recovery_pack.make_new_master_key": "Sortu gako nagusi berria.",
  "recovery_pack.older_key":
    "Segurtasun-kopiek azken aldaketaren aurreko gakoa erabiltzen dute oraindik, Waitron zerbitzariak ezin izan dituelako ezarpen berriak kargatu.",
  "recovery_pack.row.last": "Azken paketea",
  "recovery_pack.row.backup_key": "Segurtasun-kopien gakoa",
  "recovery_pack.last_none": "Oraindik bat ere ez",
  "recovery_pack.last_value": "{number}. paketea · {date} · Sortzailea: {name}",
  "recovery_pack.last_value_unnamed": "{number}. paketea · Sortze-data: {date}",
  "recovery_pack.backup_key_changed":
    "{number}. gakoa · Aldaketa: {date} · Hatz-marka: {fingerprint}",
  "recovery_pack.backup_key_unchanged": "{number}. gakoa · Hatz-marka: {fingerprint}",
  "recovery_pack.backup_key_none": "Oraindik bat ere ez",
  "recovery_pack.backup_key_old_master_key":
    "Segurtasun-kopiek gako nagusi zaharretik eratorritako gakoa erabiltzen dute oraindik.",
  "recovery_pack.change_backup_key": "Aldatu segurtasun-kopien gakoa",
  "recovery_pack.make": "Inprimatu berreskuratze-paketea",
  "recovery_pack.ready":
    "{number}. berreskuratze-paketea prest dago (sortze-data: {date}). Inprimatu bi ale eta gorde giltzapean, bakoitza leku batean, Waitron zerbitzaritik kanpo.",
  "recovery_pack.download": "Deskargatu PDFa",
  "recovery_pack.print": "Ireki inprimatzeko",
  "recovery_pack.load_failed": "Ezin izan da berreskuratze-paketea kargatu.",
  "recovery_pack.row.master_key": "Gako nagusia",
  "recovery_pack.master_key_in": "{name} · {number}. paketean",
  "recovery_pack.master_key_none": "Oraindik bat ere ez",
  "recovery_pack.make_master_key": "Sortu gako nagusi berria",
  "backup.title": basqueSignInAndShell["nav.backup"],
  "backup.page.scheduled": "Programatutako kopia",
  "backup.page.keys": "Gakoak eta kopia egiaztatzea",
  "backup.guide": "Segurtasun-kopien gida",
  "backup.status_load_error": "Ezin izan da segurtasun-kopien egoera kargatu.",
  "backup.configuration.title": "Ezarpenen esportazioa",
  "backup.configuration.explanation": "Salmentak ez dira esportatzen.",
  "backup.configuration.passphrase": "Esportatzeko pasaesaldia",
  "backup.configuration.confirm": "Berretsi pasaesaldia",
  "backup.configuration.download": "Deskargatu esportatutako ezarpenak",
  "backup.configuration.passphrase_error": "Erabili gutxienez 12 karaktere.",
  "backup.configuration.match_error": "Pasaesaldiek bat etorri behar dute.",
  "backup.configuration.menu_changed":
    "{menu} kartaren zirriborroa eta argitaratutako karta desberdinak dira.",
  "backup.configuration.price_changed":
    "{menu} kartan, {dish} platerak {draft} balio du zirriborroan eta {live} argitaratutako kartan.",
  "backup.configuration.request_error": "Ezin izan dira ezarpenak esportatu.",
  "backup.configuration.too_large": "Esportatutako ezarpenek 64 MB baino gehiago hartzen dute.",
  "backup.status.state": basqueSignInAndShell["nav.backup"],
  "backup.run_now": "Egin kopia orain",
  "backup.download.preparing": "Fitxategia prestatzen…",
  "backup.download.leave":
    "Kontrol-panela irekita badago, fitxategia automatikoki deskargatuko da prest dagoenean.",
  "backup.download.notice_ready": "Segurtasun-kopiaren fitxategia ez da deskargatu oraindik.",
  "backup.download.notice_failed": "Ezin izan da segurtasun-kopiaren fitxategia prestatu.",
  "backup.download.ready": "Waitron zerbitzariak {time} arte gordeko du fitxategia.",
  "backup.download.delete": "Ezabatu fitxategia",
  "backup.download.delete_question": "Fitxategia ezabatu nahi duzu?",
  "backup.download.refused.over_limit":
    "Kopiak deskargatzeko gehieneko tamaina gainditzen du (4 GB).",
  "backup.download.refused.no_room":
    "Waitron zerbitzariak ez du nahikoa leku libre segurtasun-kopiaren fitxategia prestatzeko.",
  "backup.download.refused.no_room_figures":
    "Waitron zerbitzariak ez du nahikoa leku libre segurtasun-kopiaren fitxategia prestatzeko. {needed} behar ditu eta {free} ditu libre.",
  "backup.download.refused.no_key":
    "Ez da fitxategia prestatu, Waitron zerbitzari honek ez duelako segurtasun-kopien gakorik.",
  "backup.download.refused.older_key":
    "Ez da fitxategia prestatu, Waitron zerbitzariaren segurtasun-kopiek aurreko gakoa erabiltzen dutelako oraindik.",
  "backup.download.refused.settings_changed":
    "Ez da fitxategia prestatu, segurtasun-kopien ezarpenak aldatu direlako.",
  "backup.download.refused.box_restarted":
    "Waitron zerbitzaria berrabiarazi egin da segurtasun-kopiaren fitxategia prest egon aurretik.",
  "backup.status.on": "Aktibatuta",
  "backup.status.off": "Desaktibatuta",
  "backup.status.last": "Azken segurtasun-kopia",
  "backup.status.never": "Oraindik ez da segurtasun-kopiarik egin",
  "backup.status.stale": "zaharkituta",
  "backup.status.fresh": "egunean",
  "backup.status.fingerprint": "Segurtasun-kopien gakoaren hatz-marka",
  "backup.status.rotated": "Gakoaren azken aldaketa",
  "backup.status.archive_current": "Uneko gakoarekin egindako kopia",
  "backup.status.archive_yes": "bai",
  "backup.status.archive_no": "oraindik ez",
  "backup.status.not_primary":
    "Segurtasun-kopien ezarpenak Waitron zerbitzari nagusian soilik alda daitezke.",
  "backup.status.stored_off": "Desaktibatuta · Gordetako helmuga mantenduko da",
  "backup.status.load_failed":
    "Segurtasun-kopiak desaktibatuta daude, ezin direlako gordetako ezarpenak erabili.",
  "backup.reload_failed_after_save":
    "Ezarpenak gorde dira, baina Waitron zerbitzariak ezin izan ditu kargatu.",
  "backup.reload_failed_retry":
    "Waitron zerbitzaria berriro saiatuko da hurrengo abioan eta programatutako kopiak aktibatu, aldatu edo desaktibatzen diren bakoitzean.",
  "backup.destination.local": "Zerbitzari honetan",
  "backup.destination.off_box": "Zerbitzaritik kanpo",
  "backup.destination.stored": "Uneko gakoarekin gorde da kopia bat",
  "backup.destination.failed": "Helmuga honetako azken kopiak huts egin du",
  "backup.destination.unreadable": "Ezin izan da helmuga hau egiaztatu",
  "backup.destination.prune_failed": "Ezin izan dira helmuga honetako kopia zaharrak ezabatu",
  "backup.destination.title": "Non gorde segurtasun-kopiak",
  "backup.destination.label": "Segurtasun-kopien karpeta",
  "backup.destination.folder_help":
    "Idatzi bide-izen osoa. Waitron zerbitzari honen diskoan gordetako kopiak galdu egingo dira diskoak huts egiten badu.",
  "backup.destination.bucket": "Zerbitzaritik kanpoko biltegiratzea",
  "backup.destination.bucket_none": "Bat ere ez",
  "backup.destination.nothing_chosen": "Aukeratu segurtasun-kopien helmuga.",
  "backup.destination.choice_local": "Zerbitzari honetako karpeta bat",
  "backup.destination.remove_cloud": "Kendu Waitron Cloud",
  "backup.destination.choice_cloud": "Waitron Cloud",
  "backup.destination.choice_custom": "S3rekin bateragarria den biltegiratzea",
  "backup.destination.prefix_hint":
    "Leheneratu ondoren, aukeratu karpeta berri bat kopia zaharrak mantentzeko.",
  "backup.destination.secret_keep": "Utzi hutsik gordetako gako sekretua mantentzeko.",
  "backup.destination.secret_needed":
    "Biltegia edo sarbide-gakoa aldatu da. Idatzi sarbide-gako sekretua.",
  "backup.destination.secret_characters":
    "Erabili azenturik gabeko letrak, zenbakiak, zuriuneak eta teklatuko oinarrizko ikurrak soilik. Ez erabili zuriunerik hasieran edo amaieran, ezta komatxo bakunik ere (').",
  "backup.destination.stream_location": "Hemen gordeko dira segurtasun-kopiak",
  "backup.destination.folder_required": "Adierazi segurtasun-kopiak gordetzeko karpeta.",
  "backup.destination.folder_scratch_refused":
    "Karpeta hau {folder} karpetaren barruan dago eta Waitron zerbitzariak abioan hustu egiten du azken hori.",
  "backup.destination.folder_unreadable": "Waitron zerbitzariak ezin izan du karpeta hau irakurri.",
  "backup.destination.folder_relative":
    "Karpetaren bide-izena osatu gabe dago edo ez da / ikurrarekin hasten.",
  "backup.destination.folder_refused":
    "Karpetaren bide-izenak ezin du tabulaziorik, lerro-jauzirik edo bestelako kontrol-karaktererik izan.",
  "backup.archive_test.timed_out": "Biltegiak denbora gehiegi behar izan du erantzuteko.",
  "backup.archive_test.read_mismatch":
    "Irakurritako proba-fitxategia ez dator bat idatzitakoarekin.",
  "backup.archive_test.not_listed":
    "Proba-fitxategia idatzi da, baina biltegiak ez du zerrendan erakutsi.",
  "backup.front.copy_on_spare": "Kopia ordezko zerbitzarian",
  "backup.front.not_configured": "Konfiguratu gabe",
  "backup.front.not_yet": "Oraindik ez",
  "backup.front.off": "Desaktibatuta",
  "backup.front.failed": "Huts egin du",
  "backup.front.overdue": "Epea gaindituta",
  "backup.front.stopped": "Geldituta",
  "backup.front.paused": "Etenda",
  "backup.front.behind": "Atzeratuta",
  "backup.front.unchecked": "Egiaztatu gabe",
  "backup.front.not_connected": "Konektatu gabe",
  "backup.front.change_destination": "Aldatu helmuga",
  "backup.front.change_location": "Aldatu kokapena",
  "backup.front.running": "Kopia egiten…",
  "backup.front.started": "Hasiera: {time}",
  "backup.front.print": "Inprimatu",
  "backup.front.pack_made": "Sortze-data: {date}",
  "backup.front.pack_not_made": "Oraindik sortu gabe",
  "backup.front.pack_out_of_date": "Zaharkituta",
  "backup.front.pack_keep":
    "Kopia zaharragoak data honen aurretik sortutako paketeekin soilik ireki daitezke: {date}.",
  "backup.front.more": "Gehiago",
  "backup.fault.up_to_date.first": "Segurtasun-kopiak egunean daude",
  "backup.fault.only_on_box.first": "Segurtasun-kopiak Waitron zerbitzari honetan bakarrik daude",
  "backup.fault.none_yet.first": "Oraindik ez dago segurtasun-kopiarik",
  "backup.fault.off.first": "Segurtasun-kopiak desaktibatuta daude",
  "backup.fault.not_main_box.first": "Waitron zerbitzari nagusiak egiten ditu segurtasun-kopiak",
  "backup.fault.failed.first": "Huts egin du azken segurtasun-kopia {place} bidaltzeak",
  "backup.fault.overdue.first": "Atzeratuta daude {place} bidaltzeko segurtasun-kopiak",
  "backup.fault.not_checked.first": "Ezin izan dira egiaztatu {place} bidalitako segurtasun-kopiak",
  "backup.fault.none_yet_place.first": "Oraindik ez da segurtasun-kopiarik bidali {place}",
  "backup.fault.cloud_disconnected.first":
    "Waitron zerbitzari hau jada ez dago Waitron Cloudera konektatuta",
  "backup.fault.settings_unusable.first":
    "Programatutako kopiak desaktibatuta daude ezin izan direlako gordetako ezarpenak erabili",
  "backup.fault.timed_out.reason": "Biltegiak ez du garaiz erantzun.",
  "backup.fault.key_refused.reason": "Biltegiak sarbide-gakoa ukatu du.",
  "backup.fault.disk_low.first": "Ez da segurtasun-kopiarik egin",
  "backup.fault.disk_low.reason": "{needed} behar dira libre eta diskoan {available} daude libre.",
  "backup.fault.run_stopped.first":
    "Azken segurtasun-kopia gelditu egin da ezein helmugatara iritsi aurretik",
  "backup.fault.run_stopped.reason": "Ez da kopia berririk gorde. {cause}",
  "backup.fault.stream_starting.first": "Etengabeko kopia abiarazten ari da",
  "backup.fault.stream_starting_spare.first":
    "Ordezko Waitron zerbitzarirako kopia abiarazten ari da",
  "backup.fault.stream_stopped.first": "Etengabeko kopia geldituta dago",
  "backup.fault.stream_stopped.reason":
    "Aldaketa berriak ez dira segurtasun-kopien kokapenera iristen.{cause}",
  "backup.fault.stream_stopped_spare.first": "Ordezko Waitron zerbitzarirako kopia ez dago abian",
  "backup.fault.stream_stopped_spare.reason":
    "Aldaketa berriak ez dira ordezko Waitron zerbitzarira iristen.{cause}",
  "backup.fault.stream_new_key.first":
    "Etengabeko kopiak segurtasun-kopien gako berri bat behar du",
  "backup.fault.stream_refused.first": "Etengabeko kopia ukatu da",
  "backup.fault.stream_refused.reason":
    "Baliteke beste Waitron zerbitzari bat lokal honetako kopia segurtasun-kopien kokapen berean gordetzen aritzea.",
  "backup.fault.stream_refused_spare.first": "Ordezko Waitron zerbitzarirako kopia ukatu da",
  "backup.fault.stream_settings.first": "Etengabeko kopia ez da hasi",
  "backup.fault.stream_settings.reason": "Ezin izan dira ezarpenak modu seguruan erabili.",
  "backup.fault.stream_settings_folder.reason":
    "Segurtasun-kopien kokapeneko karpetan Waitronek erabili ezin duen kopia bat dago.",
  "backup.fault.stream_settings_spare.first": "Ordezko Waitron zerbitzarirako kopia ez da hasi",
  "backup.fault.stream_settings_spare.reason":
    "Ezin izan da Waitron zerbitzari honen konfigurazioa modu seguruan erabili. Arazoa Waitronena edo zerbitzari honen instalazioarena da, eta zerbitzaria berrabiarazteak ez du konpontzen.",
  "backup.fault.location_refused.first":
    "Zure segurtasun-kopien kokapenak sarbidea ukatzen dio Waitron zerbitzari honi",
  "backup.fault.location_refused.reason":
    "Baliteke sarbide-gakoak jada ez funtzionatzea edo kokapenak jada ez onartzea bi Waitron zerbitzarik elkarren kopiak gainidatz ez ditzaten Waitronek egiten duen egiaztapena.",
  "backup.fault.location_refused_spare.first":
    "Ordezko Waitron zerbitzaria ez da jatetxeko datuak jasotzen ari",
  "backup.fault.location_refused_spare.reason":
    "Waitron zerbitzari hau ezin da ordezkoarekin konektatu edo ordezkoak sarbidea ukatzen dio.",
  "backup.fault.stream_paused.first": "Etengabeko kopia etenda dago",
  "backup.fault.stream_paused.reason":
    "Waitron zerbitzariak denbora luzea eman du zure segurtasun-kopien kokapenarekin konektatu ezinik eta kopiatzeari utzi dio diskoa babesteko.",
  "backup.fault.stream_paused_spare.first": "Ordezko Waitron zerbitzarirako kopia etenda dago",
  "backup.fault.stream_paused_spare.reason":
    "Waitron zerbitzari honek denbora luzea eman du ordezkoarekin konektatu ezinik eta kopiatzeari utzi dio diskoa babesteko.",
  "backup.fault.stream_behind.first": "Etengabeko kopiak {minutes} minutuko atzerapena du",
  "backup.fault.stream_behind.reason": "Azken salmentak ez daude oraindik kopian.",
  "backup.fault.stream_behind_spare.first":
    "Ordezko Waitron zerbitzariko kopiak {seconds} segundoko atzerapena du",
  "backup.fault.older_key.first":
    "Waitron zerbitzariko segurtasun-kopiek azken aldaketaren aurreko gakoa erabiltzen dute oraindik",
  "backup.fault.no_master_key.first": "Ez dago gako nagusirik",
  "backup.fault.pack_none.first": "Oraindik ez da berreskuratze-paketerik sortu",
  "backup.fault.pack_old.first": "Berreskuratze-paketea zaharkituta dago",
  "backup.fault.pack_copies.reason": "Ez du adierazten non dauden orain kopiak.",
  "backup.fault.pack_cloud.reason": "Ez du Waitron Clouden QR koderik.",
  "backup.fault.pack_unreadable.reason":
    "Waitron zerbitzariak ezin du irakurri non dauden orain kopiak.",
  "backup.fault.sealed_state.first":
    "Waitron zerbitzariak ezin izan du eguneratu zure datuekin batera gordetzen duen bere gakoen eta ezarpenen kopia zifratua",
  "backup.fault.old_copies_kept.first":
    "Ez dira kopia zaharrak ezabatzen ari zure segurtasun-kopien kokapenean",
  "backup.fault.old_copies_kept_spare.first":
    "Ez dira ordezko Waitron zerbitzariko kopia zaharrak ezabatzen ari",
  "backup.fault.first_start_failed.first":
    "Waitron zerbitzari honek ezin izan du bere konfigurazioa amaitu datuak leheneratu ondoren",
  "backup.schedule.title": "Noiz egin segurtasun-kopiak",
  "backup.schedule.days": "Egunak",
  "backup.schedule.days_daily": "Egunero",
  "backup.schedule.use_daily": "Egin kopia egunero",
  "backup.schedule.days_pick": "Aukeratu egunak",
  "backup.schedule.time": "Ordua",
  "backup.schedule.time_auto":
    "Utzi Waitron zerbitzariari aukeratzen (itxi eta eguneko txostenak egin ondoren)",
  "backup.schedule.time_fixed": "Ordu jakin batean",
  "backup.schedule.at": "Eguneko ordua",
  "backup.schedule.at_required": "Adierazi eguneko ordu bat.",
  "backup.retention.count": "Gorde gehienez (kopia kopurua)",
  "backup.retention.days": "Ezabatu adin hau gainditzen duten kopiak (egunetan)",
  "backup.retention_invalid": "Idatzi 1 edo handiagoa den zenbaki oso bat.",
  "backup.apply": "Aktibatu segurtasun-kopiak",
  "backup.edit.button": "Aldatu helmuga edo ordutegia",
  "backup.edit.title": "Aldatu kopien ezarpenak",
  "backup.edit.save": "Gorde aldaketak",
  "backup.edit.cancel": "Utzi",
  "backup.turn_off.button": "Desaktibatu programatutako kopiak",
  "backup.turn_off.confirm": "Programatutako kopiak desaktibatu nahi dituzu?",
  "backup.turn_off.explain":
    "Programatutako kopiak eten egingo dira. Gordetako helmuga, zifratze-gakoa eta gordetako kopia guztiak mantenduko dira.",
  "backup.turn_off.cancel": "Utzi",
  "backup.weekday.mon": "Al.",
  "backup.weekday.tue": "Ar.",
  "backup.weekday.wed": "Az.",
  "backup.weekday.thu": "Og.",
  "backup.weekday.fri": "Or.",
  "backup.weekday.sat": "Lr.",
  "backup.weekday.sun": "Ig.",
  "stream.settings_load_error": "Ezin izan dira segurtasun-kopien kokapenaren ezarpenak kargatu.",
  "stream.explanation":
    "Waitron zerbitzariak aldaketa bakoitza segundo gutxitan bidaltzen du zure segurtasun-kopien kokapenera, hau da, zurea den eta S3rekin bateragarria den biltegi batera. Zerbitzaria galduz gero, beste batean berregin dezakezu berreskuratze-paketearekin.",
  "stream.not_primary":
    "Waitron zerbitzari nagusiak soilik bidaltzen du kopia zure segurtasun-kopien kokapenera.",
  "stream.settings_incomplete":
    "Segurtasun-kopien kokapenerako gordetako ezarpenak osatu gabe daude.",
  "stream.status.state": "Etengabeko kopia",
  "stream.state.opening": "Abiarazten",
  "stream.state.streaming": "Aktibatuta",
  "stream.state.paused": "Pausatuta · Ezin da segurtasun-kopien kokapenera sartu",
  "stream.state.not_running": "Geldituta",
  "stream.status.lag": "Segurtasun-kopien kokapenera bidaltzeko dauden aldaketak",
  "stream.status.lag_none": "Bat ere ez",
  "stream.status.lag_under_minute": "Minutu bat baino gutxiagoko atzerapena",
  "stream.status.lag_minutes": "{minutes} min-ko atzerapena",
  "stream.status.last": "Berretsitako azken kopia",
  "stream.status.never": "Oraindik bat ere ez",
  "stream.status.bucket_check": "Segurtasun-kopien kokapenaren egiaztapena",
  "stream.form.endpoint": "Konexio-helbidea (utzi hutsik Amazon S3rako)",
  "stream.form.region": "Eskualdea",
  "stream.form.bucket": "Edukiontziaren izena",
  "stream.form.prefix": "Karpeta (aukerakoa)",
  "stream.form.access_key_id": "Sarbide-gakoaren identifikatzailea",
  "stream.form.secret_access_key": "Sarbide-gako sekretua",
  "stream.form.region_required": "Adierazi eskualdea.",
  "stream.form.bucket_required": "Idatzi edukiontziaren izena.",
  "stream.form.access_key_id_required": "Idatzi sarbide-gakoaren identifikatzailea.",
  "stream.form.secret_access_key_required": "Idatzi sarbide-gako sekretua.",
  "stream.form.show_secret": "Erakutsi sarbide-gako sekretua",
  "stream.form.hide_secret": "Ezkutatu sarbide-gako sekretua",
  "stream.form.endpoint_invalid":
    "Idatzi helbide osoa, https:// edo http:// hasieran duela, erabiltzaile-izenik, pasahitzik, ? edo # ikurrik gabe.",
  "stream.form.test": "Probatu",
  "stream.form.save": "Gorde eta aktibatu",
  "stream.form.encryption_setting":
    "Gordetzean baliteke segurtasun-kopien kokapenaren ezarpenetan norberaren zifratze-gakoak erabiltzea baimentzea. Aldaketak bere horretan dirau ondorengo egiaztapen batek huts egiten badu ere.",
  "stream.form.cancel": "Utzi",
  "stream.form.test_passed":
    "Segurtasun-kopien kokapenak sarbidearen, idazketa seguruaren eta zifratzearen egiaztapenak gainditu ditu.",
  "stream.field.bucket_characters":
    "Erabili letra xeheak, zenbakiak, puntuak eta marratxoak soilik.",
  "stream.field.prefix_folders":
    "Bide-izenak ezin du bi barra jarraian izan, ezta «.» edo «..» izeneko karpetarik ere.",
  "stream.field.key_characters":
    "Erabili azenturik gabeko letrak, zenbakiak, zuriuneak eta teklatuko oinarrizko ikurrak soilik. Ez erabili komatxo bakunik (').",
  "stream.field.check": "Egiaztatu balio hau.",
  "stream.error.recovery_key_too_short":
    "Waitron zerbitzari honen segurtasun-kopien gakoa laburregia da etengabeko kopiarako.",
  "stream.change": "Aldatu segurtasun-kopien kokapena",
  "stream.turn_off": "Desaktibatu",
  "stream.restart": "Hasi kopia berriro",
  "stream.turn_off_confirm": "Kopia hau desaktibatu nahi duzu?",
  "stream.probe.encryption_blocked": "Ezarpenek norberaren zifratze-gakoak blokeatzen dituzte.",
  "stream.probe.encryption_unavailable":
    "Segurtasun-kopien kokapenak zifratze-egiaztapena baztertu du.",
  "stream.probe.encryption_ignored":
    "Hornitzaile honek fitxategia zifratze-gakorik gabe irakurtzeko aukera ematen du.",
  "stream.probe.access_denied": "Segurtasun-kopien kokapenak sarbide-gako hau baztertu du.",
  "stream.probe.conditional_write_unsupported":
    "Biltegi honek ez du onartzen Waitronek behar duen idazketa seguruaren egiaztapena.",
  "stream.probe.write_failed":
    "Ezin izan da proba-fitxategirik idatzi segurtasun-kopien kokapenean.",
  "stream.probe.read_mismatch":
    "Segurtasun-kopien kokapenetik irakurritako proba-fitxategia ez dator bat idatzitakoarekin.",
  "stream.probe.list_failed":
    "Ezin izan da segurtasun-kopien kokapenaren edukia zerrendatu. Gakoak zerrendatzeko baimena behar du.",
  "stream.probe.create_only_ignored":
    "Segurtasun-kopien kokapenak babestu behar zuen fitxategi bat ordezkatu du. Ezin du eragotzi bi Waitron zerbitzarik aldi berean idaztea.",
  "stream.probe.fresh_version_refused":
    "Segurtasun-kopien kokapenak onartu behar zuen idazketa seguru bat baztertu du.",
  "stream.probe.if_match_ignored":
    "Segurtasun-kopien kokapenak aldatutako fitxategi bat gainidaztea baimendu du. Ezin du eragotzi bi Waitron zerbitzarik aldi berean idaztea.",
  "stream.probe.delete_failed":
    "Ezin izan da proba-fitxategia segurtasun-kopien kokapenetik ezabatu.",
  "stream.probe.batch_delete_refused":
    "Ezin izan da proba-fitxategia kopia zaharren eguneroko garbiketan bezala ezabatu. Garbiketa horrek hainbat fitxategi ezabatzen ditu eskaera bakarrean.",
};
