import { basqueSignInAndShell } from "./sign-in-shell-eu.js";

export const basqueBackups = {
  "recovery_pack.title": "Berreskuratze-paketea",
  "recovery_pack.older_key":
    "Segurtasun-kopiek azken aldaketaren aurreko gakoa erabiltzen dute oraindik, Waitron zerbitzariak ezin izan dituelako ezarpen berriak kargatu.",
  "recovery_pack.row.made": "Sortua",
  "recovery_pack.row.maker": "Sortzailea",
  "recovery_pack.row.number": "Pakete-zenbakia",
  "recovery_pack.row.backup_key": "Segurtasun-kopien gakoa",
  "recovery_pack.backup_key_changed":
    "{number}. gakoa · Aldaketa: {date} · Hatz-marka: {fingerprint}",
  "recovery_pack.backup_key_unchanged": "{number}. gakoa · Hatz-marka: {fingerprint}",
  "recovery_pack.backup_key_none": "Oraindik bat ere ez",
  "recovery_pack.backup_key_old_master_key":
    "Segurtasun-kopiek gako nagusi zaharretik eratorritako gakoa erabiltzen dute oraindik.",
  "recovery_pack.change_backup_key": "Aldatu segurtasun-kopien gakoa",
  "recovery_pack.make": "Inprimatu berreskuratze-paketea",
  "recovery_pack.ready":
    "Inprimatu bi ale eta gorde giltzapean, bakoitza leku batean, Waitron zerbitzaritik kanpo.",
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
  "backup.configuration.no_pay":
    "Ezarpenen esportazioak ez ditu langileen soldatak jasotzen, ez duzulako horiek ikusteko baimenik.",
  "backup.configuration.passphrase": "Esportatzeko pasaesaldia",
  "backup.configuration.confirm": "Berretsi pasaesaldia",
  "backup.configuration.download": "Deskargatu esportatutako ezarpenak",
  "backup.configuration.passphrase_error": "Erabili gutxienez 12 karaktere.",
  "backup.configuration.match_error": "Pasaesaldiek bat etorri behar dute.",
  "backup.configuration.menu_changed":
    "Ez da ezarpenen esportazioa sortu, {menu} kartan oraindik argitaratu gabeko aldaketak daudelako.",
  "backup.configuration.price_changed":
    "Ez da ezarpenen esportazioa sortu, {dish} platerak {draft} balio duelako {menu} kartaren zirriborroan eta {live} argitaratutako kartan.",
  "backup.configuration.request_error":
    "Ezin izan da ezarpenen esportazioa sortu. Ez da ezer aldatu zerbitzari honetan. Sakatu «Deskargatu esportatutako ezarpenak» berriro saiatzeko.",
  "backup.configuration.too_large":
    "Ezin da ezarpenen esportazio hau deskargatu, fitxategiak 64 MB baino gehiago hartzen dituelako. Zerbitzari batek gehienez 64 MB karga ditzake.",
  "backup.run_now": "Egin kopia orain",
  "backup.download.leave":
    "Kontrol-panela irekita badago, fitxategia automatikoki deskargatuko da prest dagoenean.",
  "backup.download.preparing": "Segurtasun-kopiaren fitxategia sortzen…",
  "backup.download.page.leave":
    "Kontrol-panela irekita badago, segurtasun-kopiaren fitxategia automatikoki deskargatuko da prest dagoenean.",
  "backup.download.notice_ready":
    "Segurtasun-kopiaren fitxategia prest dago, baina oraindik ez da deskargatu.",
  "backup.download.ready":
    "Waitron zerbitzari honek {time} arte gordeko du segurtasun-kopiaren fitxategia.",
  "backup.download.delete": "Ezabatu segurtasun-kopiaren fitxategia",
  "backup.download.delete_question": "Segurtasun-kopiaren fitxategia ezabatu nahi duzu?",
  "backup.download.page.unknown":
    "Ezin izan da segurtasun-kopiaren fitxategia sortu. Horrek ez die eragiten lehendik dituzun kopiei.",
  "backup.download.page.over_limit":
    "Ezin da segurtasun-kopiaren fitxategia deskargatu, 4 GB-ko muga gaindituko lukeelako. Horrek ez die eragiten lehendik dituzun kopiei.",
  "backup.download.page.no_room":
    "Ezin izan da segurtasun-kopiaren fitxategia sortu, zerbitzari honen diskoan ez dagoelako nahikoa leku libre. Egin lekua zerbitzari honen diskoan.",
  "backup.download.page.no_room_figures":
    "Segurtasun-kopiaren fitxategiak {needed} behar ditu diskoan, baina {free} baino ez daude libre. Egin lekua zerbitzari honen diskoan.",
  "backup.download.page.no_key":
    "Ezin izan da segurtasun-kopiaren fitxategia sortu, zerbitzari honek ez duelako segurtasun-kopietarako gako erabilgarririk. Konfiguratu gakoak «Gakoak eta kopia egiaztatzea» atalean.",
  "backup.download.page.older_key":
    "Ezin izan da segurtasun-kopiaren fitxategia sortu, zerbitzari honetako kopiek aurreko gakoa erabiltzen dutelako oraindik. Eguneratu segurtasun-kopien gakoa «Gakoak eta kopia egiaztatzea» atalean.",
  "backup.download.page.settings_changed":
    "Ez da segurtasun-kopiaren fitxategia sortu, kopien ezarpenak edo gakoak aldatu direlako.",
  "backup.download.page.box_restarted":
    "Ez da segurtasun-kopiaren fitxategia sortu, zerbitzari hau berrabiarazi delako.",
  "backup.download.page.retry": "Sakatu «{button}».",
  "backup.download.page.go": "Sakatu «{button}» berriro saiatzeko.",
  "backup.status.not_primary":
    "Segurtasun-kopien ezarpenak Waitron zerbitzari nagusian soilik alda daitezke.",
  "backup.reload_failed_after_save":
    "Aldaketak gorde dira, baina zerbitzari honek ezin izan ditu kargatu. Baliteke programatutako kopiak desaktibatuta egotea ezarpen berriak kargatu arte.",
  "backup.reload_failed_retry":
    "Zerbitzari hau berrabiaraztean edo programatutako kopien ezarpenak berriro gordetzean saiatuko da berriz.",
  "backup.destination.local": "Zerbitzari honetan",
  "backup.destination.prune_failed": "Ezin izan dira helmuga honetako kopia zaharrak ezabatu",
  "backup.destination.title": "Non",
  "backup.destination.label": "Segurtasun-kopien karpeta",
  "backup.destination.bucket": "Zerbitzaritik kanpoko biltegiratzea",
  "backup.destination.bucket_none": "Bat ere ez",
  "backup.destination.choice_local": "Zerbitzari honetako karpeta bat",
  "backup.destination.remove_cloud": "Kendu Waitron Cloud",
  "backup.destination.stop_cloud_copy":
    "Ezarpen hauek gordetzean, Waitron Cloud-eko zuzeneko kopia ere geldituko da.",
  "backup.front.next_backup": "Hurrengo segurtasun-kopia",
  "backup.destination.weekly": "astero",
  "backup.destination.choice_cloud": "Waitron Cloud",
  "backup.destination.choice_custom": "S3rekin bateragarria den biltegiratzea",
  "backup.destination.secret_keep":
    "Utzi eremua hutsik gordetako sarbide-gako sekretua mantentzeko.",
  "backup.destination.secret_refused":
    "Gordetako sarbide-gako sekretua beste biltegiratze bati edo beste sarbide-gako baten IDari dagokio. Horregatik ez dira ezarpen hauek gorde. Sartu sarbide-gako sekretua.",
  "backup.destination.secret_characters":
    "Erabili azenturik gabeko letrak, zenbakiak, zuriuneak eta teklatuko oinarrizko ikurrak soilik. Ez erabili zuriunerik hasieran edo amaieran, ezta komatxo bakunik ere (').",
  "backup.destination.folder_scratch_refused":
    "Karpeta hau {folder} barruan dago. Zerbitzari hau abiarazten den bakoitzean hustu egiten da, eta bertan gordetako kopiak ezabatuko lirateke. Aukeratu beste karpeta bat.",
  "backup.destination.folder_unreadable":
    "Zerbitzari honek ezin izan du karpeta hau irakurri, eta ez dira ezarpen hauek gorde. Egiaztatu bide-izena eta diskoa.",
  "backup.destination.folder_relative":
    "Sartu karpetaren bide-izen osoa, / karakterearekin hasita.",
  "backup.destination.folder_refused":
    "Karpetaren bide-izenak ezin du tabulaziorik, lerro-jauzirik edo bestelako kontrol-karaktererik izan.",
  "backup.archive_test.timed_out":
    "Probaren denbora agortu da 30 segundo igarota. Egiaztatu zerbitzari hau eta biltegiratzea linean daudela eta elkarrekin komunikatu daitezkeela, eta gorde berriro ezarpenak.",
  "backup.archive_test.read_mismatch":
    "Probako fitxategia gorde da, baina biltegiratzeak bestelako edukia itzuli du. Egiaztatu biltegiratzearen ezarpenak edo konfiguratu beste biltegiratze bat.",
  "backup.archive_test.not_listed":
    "Probako fitxategia gorde da, baina biltegiratzeak ez du fitxategien zerrendan sartu. Egiaztatu biltegiratzearen ezarpenak edo konfiguratu beste biltegiratze bat.",
  "backup.front.last_backup": "Azken segurtasun-kopia",
  "backup.front.not_configured": "Konfiguratu gabe",
  "backup.front.not_yet": "Oraindik ez",
  "backup.front.off": "Desaktibatuta",
  "backup.front.failed": "Huts egin du",
  "backup.front.overdue": "Epea gaindituta",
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
    "{date} baino lehen gordetako segurtasun-kopiak data horren aurreko berreskuratze-pakete batekin bakarrik ireki daitezke.",
  "backup.front.more": "Gehiago",
  "backup.fault.up_to_date.first": "Segurtasun-kopiak egunean daude",
  "backup.fault.copy_up_to_date.first": "Zuzeneko kopia egunean dago",
  "backup.fault.copy_up_to_date_spare.first": "Ordezko Waitron zerbitzariko kopia egunean dago",
  "backup.fault.copy_not_configured.first": "Zuzeneko kopia konfiguratu gabe dago",
  "backup.fault.copy_off.first": "Zuzeneko kopia desaktibatuta dago",
  "backup.fault.only_on_box.first": "Segurtasun-kopiak Waitron zerbitzari honetan bakarrik daude",
  "backup.fault.none_yet.first": "Oraindik ez dago segurtasun-kopiarik",
  "backup.fault.off.first": "Segurtasun-kopiak desaktibatuta daude",
  "backup.fault.scheduled_off.first": "Programatutako kopiak desaktibatuta daude",
  "backup.fault.not_main_box.first": "Segurtasun-kopiak zerbitzari nagusian egiten dira",
  "backup.fault.failed.first": "Huts egin du azken segurtasun-kopia {place} bidaltzeak",
  "backup.fault.overdue.first": "Atzeratuta daude {place} bidaltzeko segurtasun-kopiak",
  "backup.fault.not_checked.first": "Ezin izan dira egiaztatu {place} bidalitako segurtasun-kopiak",
  "backup.fault.none_yet_place.first": "Oraindik ez da segurtasun-kopiarik bidali {place}",
  "backup.fault.cloud_not_reached.first":
    "Segurtasun-kopiak ez dira Waitron Cloud zerbitzura iristen",
  "backup.fault.cloud_disconnected.first":
    "Waitron zerbitzari hau jada ez dago Waitron Cloudera konektatuta",
  "backup.fault.cloud_disconnected.reason":
    "Zerbitzari honetako aldaketa eta segurtasun-kopia berriak ez dira Waitron Clouden gordetzen ari, baina saltzen jarrai dezakezu.",
  "backup.fault.cloud_reconnect.reason": "Sakatu «Konektatu berriro» berriz gordetzen hasteko.",
  "backup.fault.cloud_demo.reason": "Aukeratu beste helmuga bat «Aldatu helmuga» erabiliz.",
  "backup.fault.cloud_elsewhere.reason":
    "Lokal hau beste zerbitzari batean jarri da martxan. Horregatik, zerbitzari honek ezin ditu segurtasun-kopiak Waitron Clouden gorde.",
  "backup.fault.cloud_elsewhere_action.reason":
    "Konfiguratu beste kokapen edo helmuga bat zerbitzari honetarako.",
  "backup.fault.settings_unusable.first":
    "Programatutako segurtasun-kopiak desaktibatuta daude zerbitzari honek ezin izan dituelako gordetako ezarpenak erabili",
  "backup.fault.settings_unusable.reason":
    "Lehendik dituzun segurtasun-kopiek ez dute aldaketarik izan. Egiaztatu ezarpenak eta sakatu «Aktibatu segurtasun-kopiak» programatutako kopiei berriro ekiteko.",
  "backup.fault.key_refused.reason":
    "Zerbitzaritik kanpoko biltegiak zerbitzari honen sarbide-gakoa ukatu du eta kopia hau ez da han gorde. Lehendik dituzun segurtasun-kopiek ez dute aldaketarik izan.",
  "backup.fault.key_retry.reason": "Sakatu «Egin kopia orain» gordetako ezarpenak probatzeko.",
  "backup.fault.key_change.reason":
    "Konfiguratu sarbide-gako berri bat «Aldatu helmuga» aukerarekin.",
  "backup.fault.timed_out_saving.reason":
    "Denbora agortu da segurtasun-kopia hau zerbitzaritik kanpoko biltegian gordetzean. Egiaztatu zerbitzari hau eta biltegia konektatuta daudela eta elkarrekin komunikatu daitezkeela. Segurtasun-kopiak automatikoki berrabiaraziko dira programatutako hurrengo orduan.",
  "backup.fault.timed_out_saving_folder.reason":
    "Denbora agortu da segurtasun-kopia hau zerbitzari honetako karpetan gordetzean. Egiaztatu karpeta dagoen diskoa. Segurtasun-kopiak automatikoki berrabiaraziko dira programatutako hurrengo orduan.",
  "backup.fault.timed_out_listing.reason":
    "Denbora agortu da hango segurtasun-kopien zerrenda irakurtzean, eta zerbitzari honek ez daki egunean dauden. Lehendik dituzun segurtasun-kopiek ez dute aldaketarik izan. Egiaztatu zerbitzari hau eta biltegia konektatuta daudela, eta ireki berriro orri hau.",
  "backup.fault.timed_out_deleting.reason":
    "Denbora agortu da segurtasun-kopia zaharrak ezabatzean. Segurtasun-kopia berria gorde da. Zerbitzari honek hurrengo segurtasun-kopiaren ondoren ezabatuko ditu zaharrak.",
  "backup.fault.timed_out_listing_folder.reason":
    "Denbora agortu da karpeta honetako segurtasun-kopien zerrenda irakurtzean, eta zerbitzariak ez daki egunean dauden. Lehendik dituzun segurtasun-kopiek ez dute aldaketarik izan. Egiaztatu karpeta atzitu daitekeela, eta ireki berriro orri hau.",
  "backup.fault.disk_low.first":
    "Azken segurtasun-kopia ez da gorde zerbitzari honen diskoa beteegia dagoelako",
  "backup.fault.disk_low.reason":
    "Kopia honek {needed} behar zituen libre diskoan, baina {available} baino ez zeuden libre. Askatu lekua zerbitzari honen diskoan. Segurtasun-kopiak automatikoki berrabiaraziko dira programatutako hurrengo orduan.",
  "backup.fault.run_stopped.first": "Azken segurtasun-kopiak huts egin du gorde aurretik",
  "backup.fault.run_stopped.reason":
    "Kopia hau ez da inongo helmugatan gorde. Lehendik dauden kopiei ez die eragin. {cause}",
  "backup.fault.stream_starting.first": "Zuzeneko kopia abiarazten ari da",
  "backup.fault.stream_starting_spare.first":
    "Ordezko Waitron zerbitzarirako kopia abiarazten ari da",
  "backup.fault.stream_stopped_cloud.reason":
    "Aldaketa berriak ez dira Waitron Cloud zerbitzuan gordetzen ari.{cause}",
  "backup.fault.stream_stopped.first": "Zuzeneko kopia geldituta dago",
  "backup.fault.stream_stopped.reason":
    "Aldaketa berriak ez dira segurtasun-kopiaren kokapenean gordetzen ari.{cause}",
  "backup.fault.stream_stopped_spare.first": "Ordezko Waitron zerbitzarirako kopia ez dago abian",
  "backup.fault.stream_stopped_spare.reason":
    "Aldaketa berriak ez dira ordezko Waitron zerbitzarian gordetzen ari.{cause}",
  "backup.fault.stream_new_key.first":
    "Zuzeneko kopiak gelditu egin dira zerbitzari honen segurtasun-kopien gakoa mota zaharrekoa delako",
  "backup.fault.stream_new_key.reason":
    "Saltzen jarrai dezakezu. Aldatu segurtasun-kopien gakoa «Gakoak eta kopia egiaztatzea» atalean zuzeneko kopiak berrabiarazteko. Oraindik gako nagusirik ez baduzu, sortu bat lehenik.",
  "backup.fault.stream_refused.first": "Zerbitzari honek zuzeneko kopia gelditu du",
  "backup.fault.stream_refused_spare.first":
    "Zerbitzari honek ordezko zerbitzarian kopiatzeari utzi dio",
  "backup.fault.stream_settings.first": "Zuzeneko kopia ez da hasi",
  "backup.fault.stream_settings.reason":
    "Zerbitzari honek ezin izan ditu erabili zuzeneko kopiaren gordetako ezarpenak. Horregatik, aldaketa berriak ez dira han gordetzen ari. Saltzen jarrai dezakezu. Sartu berriro ezarpenak «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz zuzeneko kopiak abiarazteko.",
  "backup.fault.stream_settings_folder.reason":
    "Segurtasun-kopien kokapeneko karpetan beste lokal baten kopia bat dago, edo Waitronen bertsio honek erabili ezin duen kopia bat. Kopia hori ez da aldatu. Konfiguratu erabili gabeko karpeta bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz zuzeneko kopiak abiarazteko.",
  "backup.fault.stream_settings_spare.first": "Ordezko Waitron zerbitzarirako kopia ez da hasi",
  "backup.fault.stream_settings_cloud.reason":
    "Zerbitzari honek ezin izan ditu Waitron Cloud zerbitzutik jasotako zuzeneko kopiaren ezarpenak erabili. Horregatik, aldaketa berriak ez dira han gordetzen ari. Saltzen jarrai dezakezu.",
  "backup.fault.stream_settings_spare.reason":
    "Zerbitzari honek ezin izan ditu ordezko zerbitzarian kopiatzeko bere ezarpenak erabili. Saltzen jarrai dezakezu, baina aldaketa berriak ez dira ordezko zerbitzarian gordetzen ari. Zerbitzari hau berrabiarazteak ez du arazoa konponduko.",
  "backup.fault.location_refused_cloud.first":
    "Waitron Cloud zerbitzuak ez du zerbitzari hau onartzen",
  "backup.fault.location_refused_cloud.reason":
    "Baliteke aldaketa berriak Waitron Cloud zerbitzuan ez gordetzea, baina saltzen jarrai dezakezu. Zerbitzari honek automatikoki saiatzen jarraituko du.",
  "backup.fault.stream_refused_cloud.reason":
    "Baliteke beste zerbitzari batek fitxategi bat gorde izana lokal honetako zuzeneko kopian Waitron Cloud zerbitzuan. Zerbitzari honetako zuzeneko kopiak eten dira, beste zerbitzariaren fitxategiak ez gainidazteko. Lokal honi zerbitzari honek ematen badio oraindik zerbitzua, konfiguratu beste kokapen bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz.",
  "backup.fault.location_refused.first":
    "Zure segurtasun-kopien kokapenak sarbidea ukatzen dio Waitron zerbitzari honi",
  "backup.fault.location_refused.reason":
    "Baliteke sarbide-gakoa jada baliozkoa ez izatea edo segurtasun-kopien kokapenak segurtasun-egiaztapen bat gainditu ez izatea. Saltzen jarrai dezakezu, baina baliteke aldaketa berriak han ez gordetzea. Zerbitzari honek automatikoki jarraituko du saiatzen. Mezuak jarraitzen badu, konfiguratu sarbide-gako edo kokapen berri bat «Zuzeneko kopia» ataleko «Aldatu kokapena» erabiliz.",
  "backup.fault.location_refused_spare.first":
    "Ordezko zerbitzaria ez da lokal honetako datuak jasotzen ari",
  "backup.fault.location_refused_spare.reason":
    "Zerbitzari honek ezin du ordezko zerbitzariarekin konektatu edo ordezkoak ez du zerbitzari hau onartzen. Saltzen jarrai dezakezu. Egiaztatu bi zerbitzariak piztuta eta sarera konektatuta daudela. Kopiatzeari automatikoki ekingo zaio berriro.",
  "backup.fault.stream_paused.first": "Zuzeneko kopia etenda dago",
  "backup.fault.stream_paused.reason":
    "Zuzeneko kopiak eten dira zerbitzari honen diskoa bete ez dadin. Egiaztatu zerbitzari hau eta segurtasun-kopien kokapena linean daudela. Zuzeneko kopiak automatikoki berrabiaraziko dira.",
  "backup.fault.stream_paused_cloud.reason":
    "Waitron Cloudeko zuzeneko kopiak eten dira zerbitzari honen diskoa bete ez dadin. Egiaztatu zerbitzari hau linean dagoela. Zuzeneko kopiak automatikoki berrabiaraziko dira.",
  "backup.fault.stream_paused_spare.first": "Ordezko Waitron zerbitzarirako kopia etenda dago",
  "backup.fault.stream_paused_spare.reason":
    "Kopiatzea eten da zerbitzari honen diskoa bete ez dadin. Egiaztatu bi zerbitzariak piztuta eta sarera konektatuta daudela. Kopiatzea automatikoki berrabiaraziko da.",
  "backup.fault.stream_behind.first": "Zuzeneko kopiak {minutes} minutuko atzerapena du",
  "backup.fault.stream_behind.reason":
    "Baliteke zerbitzari honetako azken aldaketak, salmentak barne, oraindik zuzeneko kopian ez egotea. Zuzeneko kopia automatikoki eguneratuko da. Atzerapena handitzen jarraitzen badu, egiaztatu zerbitzari honen Interneteko konexioa.",
  "backup.fault.stream_behind_spare.first":
    "Ordezko Waitron zerbitzariko kopiak {seconds} segundoko atzerapena du",
  "backup.fault.older_key.first":
    "Segurtasun-kopiek aurreko gakoa erabiltzen dute oraindik, zerbitzari honek ezin izan duelako berria kargatu",
  "backup.fault.no_master_key.first": "Ez dago gako nagusirik",
  "backup.fault.pack_copies.reason":
    "Segurtasun-kopien kokapenak aldatu dira berreskuratze-pakete hau sortu zenetik. Pakete honek segurtasun-kopiak irekitzen ditu oraindik, baina baliteke egungo kokapenak ez adieraztea. Inprimatu berreskuratze-pakete eguneratu bat.",
  "backup.fault.pack_cloud.reason":
    "Berreskuratze-pakete honek ez dauka lokala Waitron Clouden abiarazteko QR kodea. Inprimatu berreskuratze-pakete eguneratu bat.",
  "backup.fault.pack_unreadable.reason":
    "Zerbitzari honek ezin izan ditu irakurri segurtasun-kopien gordetako ezarpenak. Horregatik, ezin du egiaztatu berreskuratze-pakete honek kokapen zuzenak adierazten dituen. Pakete honek segurtasun-kopiak irekitzen ditu oraindik. Gorde berriro segurtasun-kopien ezarpenak arazoa konpontzeko.",
  "backup.fault.older_key.reason":
    "Segurtasun-kopiak gordetzen jarraitzen du zerbitzariak. Gako berria kargatzeko, berrabiarazi zerbitzari hau edo gorde berriro programatutako segurtasun-kopien ezarpenak.",
  "backup.fault.pack_not_received.reason":
    "Berreskuratze-paketea behar duzu segurtasun-kopiak beste zerbitzari batean irekitzeko. Deskargatu berreskuratze-pakete berri bat Laburpena orritik.",
  "backup.go_live.pack_not_received":
    "Berreskuratze-paketea ez da deskargatu, inprimatu edo kopiatu. Berreskuratze-paketea behar duzu segurtasun-kopiak beste zerbitzari batean irekitzeko.",
  "backup.fault.pack_not_received.first":
    "Berreskuratze-paketea ez da deskargatu, inprimatu edo kopiatu",
  "backup.schedule.title": "Noiz",
  "backup.schedule.days": "Egunak",
  "backup.schedule.days_daily": "Egunero",
  "backup.schedule.use_daily": "Egin kopia egunero",
  "backup.schedule.days_pick": "Aukeratu egunak",
  "backup.schedule.time": "Ordua",
  "backup.schedule.time_auto": "Itxi ondoren",
  "backup.schedule.time_fixed": "Ordu jakin batean",
  "backup.schedule.invalid_time": "Idatzi baliozko ordu bat.",
  "backup.schedule.at": "Eguneko ordua",
  "backup.retention.count": "Gorde gehienez (kopia kopurua)",
  "backup.retention.days": "Ezabatu adin hau gainditzen duten kopiak (egunetan)",
  "backup.retention_invalid": "Idatzi 1 edo handiagoa den zenbaki oso bat.",
  "backup.apply": "Aktibatu segurtasun-kopiak",
  "backup.edit.save": "Gorde aldaketak",
  "backup.edit.cancel": "Utzi",
  "backup.turn_off.button": "Desaktibatu",
  "backup.turn_off.confirm": "Programatutako kopiak desaktibatu nahi dituzu?",
  "backup.turn_off.explain":
    "Programatutako kopiak geldituko dira. Ez dira lehendik dituzun kopiak ezabatuko.",
  "backup.turn_off.explain_cloud":
    "Programatutako kopiak eta Waitron Cloudeko zuzeneko kopiak geldituko dira. Ez da aldaketa berririk kopiatuko. Ez dira lehendik dituzun kopiak ezabatuko.",
  "backup.turn_off.cancel": "Utzi",
  "backup.weekday.mon": "Al.",
  "backup.weekday.tue": "Ar.",
  "backup.weekday.wed": "Az.",
  "backup.weekday.thu": "Og.",
  "backup.weekday.fri": "Or.",
  "backup.weekday.sat": "Lr.",
  "backup.weekday.sun": "Ig.",
  "stream.settings_load_error": "Ezin izan dira segurtasun-kopien kokapenaren ezarpenak kargatu.",
  "stream.not_primary":
    "Waitron zerbitzari nagusiak soilik bidaltzen du kopia zure segurtasun-kopien kokapenera.",
  "stream.settings_incomplete":
    "Segurtasun-kopien kokapenerako gordetako ezarpenak osatu gabe daude.",
  "stream.status.state": "Zuzeneko kopia",
  "stream.state.opening": "Abiarazten",
  "stream.state.streaming": "Aktibatuta",
  "stream.paused": "Pausatuta",
  "stream.behind": "Atzeratuta",
  "stream.state.not_running": "Geldituta",
  "stream.status.lag": "Kopiatzeko dauden aldaketak",
  "stream.status.lag_none": "Bat ere ez",
  "stream.status.lag_under_minute": "Minutu bat baino gutxiagoko atzerapena",
  "stream.status.lag_minutes": "{minutes} min-ko atzerapena",
  "stream.status.last": "Berretsitako azken kopia",
  "stream.form.endpoint": "Helbidea (hutsik Amazon S3rako)",
  "stream.form.region": "Eskualdea",
  "stream.form.bucket": "Edukiontziaren izena",
  "stream.form.prefix": "Karpeta (aukerakoa)",
  "stream.form.access_key_id": "Sarbide-gakoaren identifikatzailea",
  "stream.form.secret_access_key": "Sarbide-gako sekretua",
  "stream.form.show_secret": "Erakutsi sarbide-gako sekretua",
  "stream.form.hide_secret": "Ezkutatu sarbide-gako sekretua",
  "stream.form.endpoint_invalid":
    "Idatzi helbide osoa, https:// edo http:// hasieran duela, erabiltzaile-izenik, pasahitzik, ? edo # ikurrik gabe.",
  "stream.form.test": "Probatu",
  "stream.form.save": "Gorde eta aktibatu",
  "stream.form.encryption_setting":
    "Gordetzean baliteke biltegiratzearen ezarpenak aldatzea, ondorengo egiaztapenak huts egiten badu ere.",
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
    "Waitron zerbitzari honen segurtasun-kopien gakoa laburregia da zuzeneko kopiarako.",
  "stream.location": "Segurtasun-kopien kokapena",
  "stream.stopped": "Geldituta",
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
