import type { restoreEn } from "./restore.js";

export const restoreEu: Record<keyof typeof restoreEn, string> = {
  "restore.allocation_invalid":
    "Zerbitzari honek ezin izan du fakturen zenbakitze berria sortu eta ez da ezer leheneratu. Saiatu berriro.",
  "restore.allocation_key_missing": "Idatzi hautatutako segurtasun-kopiaren gako nagusia.",
  "restore.preview_action": "Berrikusi segurtasun-kopia",
  "restore.preview_business": "Negozioa",
  "restore.preview_venue": "Lokala",
  "restore.preview_date": "Segurtasun-kopiaren data",
  "restore.preview_node_key": "Gako nagusia",
  "restore.preview_node": "Waitron zerbitzaria",
  "restore.facts.may_be_missing": "Baliteke azken salmentak eta aldaketak falta izatea.",
  "restore.facts.missing":
    "Segurtasun-kopia honetan ez daude ordu honetatik aurrerako salmentak eta aldaketak: {time}.",
  "restore.facts.keep":
    "Baliteke Zerga Agentziak ere salmenta horiek ez izatea. Gorde paperezko tiketak eta kutxako eskudirua.",
  "restore.facts.date_unknown": "Ezezaguna",
  "restore.facts.live_backup": "Zuzeneko kopia",
  "restore.facts.weekly": "Asteko kopia",
  "restore.facts.monthly": "Hileko kopia",
  "restore.facts.mode": "Modua",
  "restore.facts.more": "Kopia honi buruzko informazio gehiago",
  "restore.facts.key_note":
    "Leheneratutako lokalak gako nagusi hau erabiltzen du. Gorde berreskuratze-paketearekin batera.",
  "restore.facts.country": "Herrialdea",
  "restore.facts.time_zone": "Ordu-eremua",
  "restore.review.heading": "Segurtasun-kopia hau leheneratu nahi duzu?",
  "restore.review.replaces":
    "Waitron zerbitzari honetan kopiako kartak, langileak, ezarpenak eta salmentak jarriko dira. Hemen dagoen guztia ordeztuko da.",
  "restore.review.newer":
    "Martxan dagoen beste ezein Waitron zerbitzarik ez du salmenta berriagorik.",
  "restore.review.newer_why":
    "Baliteke ordezko Waitron zerbitzari batek izatea. Galdu egingo lirateke.",
  "restore.review.alone":
    "Beste inor ez da ari enpresa honetarako Waitron zerbitzari bat konfiguratzen edo leheneratzen.",
  "restore.review.alone_why": "Bi fakturak zenbaki bera jaso lezakete.",
  "restore.review.newer_live_copy": "Zuzeneko segurtasun-kopia aukeratu duzuna baino berriagoa da.",
  "restore.review.live_newer":
    "Zuzeneko segurtasun-kopia eguneratu da fitxategi hau sortu ondoren.",
  "restore.review.use_live": "Erabili zuzeneko kopia honen ordez",
  "restore.review.other_key": "Kopia honek beste gako nagusi bat behar du",
  "restore.cannot.heading": "Waitron zerbitzari honek ezin du kopia hau leheneratu",
  "restore.cannot.reason":
    "Zerbitzari honek ezin ditu segurtasun-kopia honetako fakturazio-ezarpenak erabili. Aukeratu beste segurtasun-kopia bat.",
  "restore.cannot.another": "Aukeratu beste kopia bat",
  "restore.wait.heading": "Leheneratzeko prestatzen",
  "restore.wait.cancel": "Utzi",
  "restore.preview_no_master_key":
    "Segurtasun-kopia honek ez du gako nagusirik eta ezin da leheneratu. Aukeratu beste segurtasun-kopia bat.",
  "restore.preview_file_error":
    "Zerbitzari honek ezin izan du segurtasun-kopiaren fitxategi hau ireki. Egiaztatu gako nagusia edo aukeratu beste fitxategi bat.",
  "restore.heading": "Leheneratu segurtasun-kopia batetik",
  "restore.replace_warning": "Leheneratzean, Waitron zerbitzari honetako datu-basea ordeztuko da.",
  "restore.cloud_restore": "Leheneratu Waitron Cloudetik",
  "restore.backup": "Segurtasun-kopia",
  "restore.show_more": "Erakutsi gehiago",
  "restore_bucket.find": "Bilatu segurtasun-kopiak",
  "restore_bucket.empty":
    "Ez da segurtasun-kopiarik aurkitu kokapen honetan. Egiaztatu goiko datuak eta sakatu berriro «Bilatu segurtasun-kopiak».",
  "restore_bucket.progress": "Segurtasun-kopia deskargatzen: {done} / {size}",
  "restore_bucket.downloading": "Segurtasun-kopia deskargatzen…",
  "restore_bucket.incomplete": "Baliteke zerrenda honetan kopia berriagoak falta izatea.",
  "restore_bucket.gone":
    "Aukeratu duzun segurtasun-kopia ez dago jada kokapen honetan. Aukeratu beste segurtasun-kopia bat.",
  "restore.backup_file": "Segurtasun-kopiaren fitxategia",
  "restore.backup_file_help_label": "Segurtasun-kopiaren fitxategiari buruzko laguntza",
  "restore.backup_file_help":
    "Zerrendan Waitron zerbitzari honetara konektatutako USB memorietako edo diskoetako segurtasun-kopiak eta igotzen duzun fitxategia ageri dira. Aukeratu berreskuratzen ari zaren Waitron zerbitzariaren kopia. 4\u00a0GB baino gehiagoko fitxategietarako USB memoria behar da.",
  "restore.drive.look_again": "Bilatu berriro",
  "restore.upload.action": "Igo fitxategi bat",
  "restore.upload.sending": "Igotzen… {total}(e)tik {sent}. Utzi orri hau irekita.",
  "restore.upload.uploaded": "Igota",
  "restore.upload.too_large":
    "Fitxategi honek 4 GB baino gehiago ditu eta ezin da igo. Kopiatu USB unitate batera eta konektatu unitatea zerbitzarira.",
  "restore.upload.not_backup":
    "Fitxategi hau ez da Waitronen segurtasun-kopia bat. Aukeratu beste fitxategi bat.",
  "restore.upload.no_space":
    "Zerbitzari honek ez du nahikoa leku libre fitxategi honetarako eta ez da igo.",
  "restore.upload.in_progress":
    "Zerbitzari hau beste fitxategi bat jasotzen ari da. Itxaron fitxategi hori igotzen amaitu arte eta saiatu berriro.",
  "restore.drive.none_found":
    "Ez da segurtasun-kopien fitxategirik aurkitu Waitron zerbitzari honetara konektatutako USB unitateetan. Konektatu segurtasun-kopia duen unitatea eta sakatu «Bilatu berriro».",
  "restore.drive.none_found_spare":
    "Ez da segurtasun-kopien fitxategirik aurkitu ordezko Waitron zerbitzari honetara konektatutako USB unitateetan. Konektatu segurtasun-kopia duen unitatea eta sakatu «Bilatu berriro».",
  "restore.drive.busy":
    "Zerbitzari hau beste eskaera batekin lanpetuta dago eta ezin izan ditu segurtasun-kopien fitxategiak bilatu. Itxaron pixka bat eta sakatu «Bilatu berriro».",
  "restore.drive.unavailable":
    "Zerbitzari honek ezin ditu USB unitateak irakurri eta ezin du erakutsi haietako segurtasun-kopien fitxategien zerrenda.",
  "restore.drive.failed":
    "Zerbitzari honek ezin izan ditu USB unitateak irakurri. Deskonektatu unitatea, konektatu berriro eta sakatu «Bilatu berriro».",
  "restore.drive.load_failed":
    "Ezin izan da segurtasun-kopien fitxategien zerrenda kargatu. Sakatu «Bilatu berriro».",
  "restore.drive.list_failed": "Eragiketak huts egin du, saiatu berriro.",
  "restore.before": "Leheneratu aurretik",
  "restore.acknowledge_help":
    "Baliteke martxan dagoen Waitron zerbitzari batek kopiak baino datu berriagoak izatea.",
  "restore.review_first": "Segurtasun-kopia ez da guztiz berrikusi.",
  "restore.check.backup_file":
    "Zerbitzari honek ez du segurtasun-kopiaren fitxategi hau onartu. Aukeratu berriro fitxategia edo aukeratu beste bat.",
  "restore.check.master_key":
    "Zerbitzari honek ez du gako nagusi hau onartu. Egiaztatu gakoa eta saiatu berriro.",
  "restore.back": "Atzera",
  "restore.submit": "Leheneratu segurtasun-kopia",
  "restore_bucket.heading": "Leheneratu nire segurtasun-kopiaren kokalekutik",
  "restore_bucket.field.endpoint": "Biltegiaren helbidea",
  "restore_bucket.field.bucket": "Edukiontziaren izena",
  "restore_bucket.field.region": "Eskualdea",
  "restore_bucket.field.prefix": "Karpeta",
  "restore_bucket.field.accessKeyId": "Sarbide-gakoaren IDa",
  "restore_bucket.saved": "Gordeta",
  "restore_bucket.field.secretAccessKey": "Sarbide-gako sekretua",
  "restore_bucket.show_secret": "Erakutsi sarbide-gako sekretua",
  "restore_bucket.hide_secret": "Ezkutatu sarbide-gako sekretua",
  "restore_bucket.endpoint_hint": "Amazon S3 ez den beste biltegi baterako",
  "restore_bucket.folder_required":
    "Zerbitzari honek ezin izan du zehaztu kokapen honetako zein segurtasun-kopia erabili. Sartu segurtasun-kopiaren karpeta zehatza.",
  "restore_bucket.check.bucket":
    "Zerbitzari honek ez ditu segurtasun-kopiaren kokapenari buruzko datu hauek onartu. Egiaztatu eremu guztiak eta saiatu berriro.",
  "restore_bucket.check.old_box":
    "Zerbitzari honek ez du aurreko zerbitzariari buruzko erantzuna onartu eta ez da ezer leheneratu. Erantzun berriro galdera horri.",
  "restore_bucket.back": "Atzera",
  "cloud_restore.check_failed":
    "Waitron Cloudek ezin izan du segurtasun-kopia honen egiaztapena amaitu; beraz, oraindik ezin da leheneratu. Aukeratu berriro egiaztapena errepikatzeko, edo aukeratu beste segurtasun-kopia bat.",
  "cloud_restore.recent":
    "Aurreko zerbitzariak duela gutxi izan du jarduera eta baliteke oraindik martxan egotea. Ziurtatu aurreko zerbitzaria itzalita dagoela, itxaron 11 minutu eta sakatu berriro «Berrikusi segurtasun-kopia».",
  "cloud_restore.heading": "Leheneratu Waitron Cloudetik",
  "cloud_restore.start": "Hasi berreskuratzea Cloudetik",
  "cloud_restore.expired":
    "Berreskuratze-eskaera hau iraungi da eta kodeak ez du balio jada. Sakatu «Hasi beste eskaera bat».",
  "cloud_restore.start_again": "Hasi beste eskaera bat",
  "cloud_restore.enter_code": "Idatzi kode hau zure Waitron Cloud kontuan:",
  "cloud_restore.expires": "Eskaeraren iraungitze-unea:",
  "cloud_restore.open_cloud": "Ireki Waitron Cloud",
  "cloud_restore.check": "Egiaztatu onarpena",
  "cloud_restore.choose_copy": "Aukeratu leheneratu nahi duzun kopia",
  "cloud_restore.checked": "Kopia egiaztatuta",
  "cloud_restore.no_checked_copies":
    "Waitron Cloudek ez du oraindik lokal honen segurtasun-kopia egiaztaturik. Sakatu «Atzera» fitxategi batetik edo segurtasun-kopiaren kokapenetik leheneratzeko.",
  "cloud_restore.selection.stale":
    "Segurtasun-kopien zerrenda aldatu da orri honek kargatu ondoren. Aukeratu berriro segurtasun-kopia bat.",
  "cloud_restore.selection.fixed":
    "Berreskuratze-eskaera honekin lehenengo aukeratutako segurtasun-kopia bakarrik lehenera daiteke.",
  "cloud_restore.selection.approve_again":
    "Eskaera hau onartu zuen Waitron Cloudeko saioak ez du balio jada eta ezin da segurtasun-kopia hau aukeratu. Sakatu «Ireki Waitron Cloud» eta onartu berriro eskaera hau. Ondoren, sakatu «Egiaztatu onarpena».",
  "cloud_restore.check.point":
    "Zerbitzari honek ez du ontzat eman onartutako segurtasun-kopia. Sakatu «Egiaztatu onarpena» eta aukeratu berriro segurtasun-kopia bat.",
  "cloud_restore.check.old_box":
    "Zerbitzari honek ez du aurreko zerbitzariari buruzko erantzuna onartu eta ez da ezer leheneratu. Erantzun berriro galdera horri.",
  "cloud_restore.back": "Atzera",
  "live_source.heading": "Inportatu konfigurazio bat",
  "live_source.export": "Ezarpenen esportazioa",
  "live_source.export_help_label": "Ezarpenak esportatzeari buruzko laguntza",
  "live_source.export_help":
    "Aukeratu prestatu duzun jatetxetik edo oraingo jatetxetik esportatutako ezarpen zifratuak.",
  "live_source.passphrase": "Esportazioaren pasaesaldia",
  "live_source.passphrase_short": "Idatzi gutxienez 12 karaktereko pasaesaldia.",
  "live_source.passphrase_hint": "Esportatzean ezarritako pasaesaldia",
  "live_source.show_passphrase": "Erakutsi esportazioaren pasaesaldia",
  "live_source.hide_passphrase": "Ezkutatu esportazioaren pasaesaldia",
  "live_source.import": "Berrikusi konfigurazioa",
  "live_source.start_empty": "Hasi hutsetik",
  "live_source.back": "Atzera",
  "config_preview.heading": "Berrikusi konfigurazioa",
  "config_preview.copy_heading": "Kopiatuko den konfigurazioa",
  "config_preview.reconnect_heading": "Konfiguratu ondoren berriro konektatu beharrekoa",
  "config_preview.stations": "Inprimagailurik eta pantailarik gabe geratuko diren partidak",
  "config_preview.previous": "{station}: hauek erabiltzen zituen: {printers}",
  "config_preview.demo": "erakustaldiko inprimagailua, praktikatzeko bakarrik",
  "config_preview.module.core":
    "Kartak, produktuak, platerak, prestaketa-partidak, planoak, inprimagailuak, gailuen profilak eta itxura",
  "config_preview.module.menu": "Atalak, gehigarriak, aukerak eta unitateak",
  "config_preview.module.venue-service": "Sailak eta eremuak, egutegia eta karten ordutegia",
  "config_preview.module.media": "Irudi-liburutegia",
  "config_preview.module.identity": "Erabiltzaileak, sarbide-rolak eta lan-rolak",
  "config_preview.module.workforce": "Lan-denboraren kontrola",
  "config_preview.module.workforce-es": "Espainiako lan-araudia",
  "config_preview.module.adjustments": "Ezeztapenak eta deskontuak",
  "config_preview.module.staffing": "Langileen plangintza",
  "config_preview.module.bookings": "Erreserbak",
  "config_preview.reconnect.core": "Inprimagailuak",
  "config_preview.choice_heading": "Norena da jatetxe hau?",
  "config_preview.not_copied": "Salmentak eta zerga-erregistroak ez dira kopiatzen.",
  "config_preview.same.heading": "IFZ bera",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "IFZ berria",
  "config_preview.new.copy": "Titular edo enpresa berri bat. Haren datuak sartuko dituzu.",
  "config_preview.back": "Atzera",
};
