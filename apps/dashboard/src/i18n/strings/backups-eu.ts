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
  "backup.guide": "Segurtasun-kopien gida",
  "backup.status_load_error": "Ezin izan da segurtasun-kopien egoera kargatu.",
  "backup.configuration.title": "Ezarpenen esportazioa",
  "backup.configuration.explanation":
    "Deskargatu karten, planoen, langileen profilen eta ezarpenen kopia zifratu bat lokal berri bat konfiguratzeko. Salmentak, zerga-erregistroak eta kredentzialak uneko lokalean geratuko dira.",
  "backup.configuration.passphrase": "Esportatzeko pasaesaldia (nahitaezkoa)",
  "backup.configuration.confirm": "Berretsi esportatzeko pasaesaldia (nahitaezkoa)",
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
  "backup.requested": "Segurtasun-kopia eskatu da",
  "backup.status.manual_running": "Eskuzko kopia abian (hasiera: {time})",
  "backup.status.scheduled_running": "Programatutako kopia abian (hasiera: {time})",
  "backup.status.stopped_space_low":
    "Azken segurtasun-kopia gelditu egin da Waitron zerbitzariaren diskoan leku gutxi zegoelako.",
  "backup.status.stopped_settings_changed":
    "Azken segurtasun-kopia gelditu egin da kopia egin bitartean ezarpenak aldatu direlako.",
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
  "stream.title": "Etengabeko kopia zure segurtasun-kopien kokapenean",
  "stream.settings_load_error": "Ezin izan dira segurtasun-kopien kokapenaren ezarpenak kargatu.",
  "stream.explanation":
    "Waitron zerbitzariak aldaketa bakoitza segundo gutxitan bidaltzen du zure segurtasun-kopien kokapenera, hau da, zurea den eta S3rekin bateragarria den biltegi batera. Zerbitzaria galduz gero, beste batean berregin dezakezu berreskuratze-paketearekin.",
  "stream.not_primary":
    "Waitron zerbitzari nagusiak soilik bidaltzen du kopia zure segurtasun-kopien kokapenera.",
  "stream.demo": "Erakustaldiko lokaletan ez dago kopiarik zure segurtasun-kopien kokapenean.",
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
