import type { shellEn } from "./shell.js";

export const shellEu: Record<keyof typeof shellEn, string> = {
  "shell.problem_report.title": "Jakinarazi arazo bat",
  "shell.problem_report.cancel": "Utzi",
  "shell.problem_report.description": "Zer gertatu da?",
  "shell.problem_report.scope":
    "Gorde nabigatzaile honen jarduera soilik, zeuk gordeko duzun fitxategi batean. Ez da ezer gordeko Waitron zerbitzarian, ezta inora bidaliko ere.",
  "shell.problem_report.warning":
    "Zure deskribapenak norbait identifika dezake. Ez idatzi pasahitzik, ordainketa-daturik edo datu pertsonalik.",
  "shell.problem_report.preview": "Txostenaren aurrebista",
  "shell.problem_report.description_invalid":
    "Erabili gehienez 2.000 karaktere eta kendu onartzen ez diren karaktereak.",
  "shell.problem_report.download": "Deskargatu txostena",
  "shell.problem_report.download_failed":
    "Txosten hau ez da deskargatu. Sakatu «Deskargatu txostena» berriro saiatzeko.",
  "shell.first_setup.owner_required":
    "Orri honek jada ez du konfigurazioa kontrolatzen eta ezin du harekin jarraitu. Baliteke beste orri edo gailu batetik konfigurazioarekin jarraitu izana edo hura gelditu izana.",
  "shell.first_setup.attempt_conflict":
    "Eskaera ez da gauzatu. Baliteke konfigurazioa aldatu izana orri honek azken aldiz irakurri zuenetik. Kargatu berriro orria konfigurazioa orain nola dagoen ikusteko.",
  "shell.first_setup.attempt_uncertain":
    "Zerbitzari honetan hasierako konfigurazioa amaitu gabe dago. Kargatu berriro orria nola jarraitu ikusteko.",
  "shell.connection_insecure":
    "Orri honek ez du konexio segururik erabiltzen eta, horregatik, zerbitzariak eskaera ukatu du. Ireki orria https:// hasiera duen helbide batean eta saiatu berriro.",
  "shell.configuration.parts_differ":
    "Zerbitzari honek eta esportazioa sortu zuenak Waitronen osagai desberdinak dituzte instalatuta. Aukeratu esportazio bateragarri bat.",
  "shell.setup_not_accepted":
    "Zerbitzari honek eskaera ukatu du, ez delako zerbitzariaren orritik konexio seguru baten bidez iritsi. Ireki https:// hasiera duen zerbitzari honen helbidea eta saiatu berriro.",
  "shell.setup_conflict":
    "Eskaera ez da gauzatu. Baliteke konfigurazioa aldatu izana orri honek azken aldiz irakurri zuenetik. Kargatu berriro orria konfigurazioa orain nola dagoen ikusteko.",
  "shell.provisioning.first_setup_held":
    "Zerbitzari honetan hasierako konfigurazioa amaitu gabe dago eta oraindik ezin da beste ezer konfiguratu. Kargatu berriro orria amaitu gabeko konfigurazioaren aukerak ikusteko.",
  "shell.restore.first_setup_held":
    "Zerbitzari honetan hasierako konfigurazioa amaitu gabe dago eta ez da segurtasun-kopia hau leheneratu. Kargatu berriro orria amaitu gabeko konfigurazioaren aukerak ikusteko.",
  "shell.reset.first_setup_held":
    "Zerbitzari honetan hasierako konfigurazioa amaitu gabe dago eta ez da zerbitzaria berrezarri. Kargatu berriro orria amaitu gabeko konfigurazioaren aukerak ikusteko.",
  "shell.first_setup.attempt_invalid":
    "Zerbitzari honek ezin izan du konfigurazioaren erregistroa irakurri edo gorde eta urrats hau gelditu egin da. Kargatu berriro orri hau. Mezu hau berriro agertzen bada, ireki orri hau beste fitxa batean.",
  "shell.first_setup.start_again_incomplete":
    "Zerbitzari honek ez du aurreko konfigurazioa ezabatzen amaitu. Kargatu berriro orria nola jarraitu ikusteko.",
  "shell.first_setup.disk_full":
    "Zerbitzariaren diskoa beteta dago eta Waitronek ezin du ezer gorde. Berrabiarazi zerbitzaria erregistro zaharrak eta hutsegite-txostenak ezaba ditzan, eta saiatu berriro. Diskoak beteta jarraitzen badu, Waitronek ezin du bere kabuz leku gehiago egin. Berriz instalatzeak zerbitzariko datuak ezabatzen ditu, salmentak barne, eta segurtasun-kopian dauden datuak soilik leheneratu ahal izango dira.",
  "shell.first_setup.disk_full_restart_unknown":
    "Waitron zerbitzariaren diskoa beteta dago eta Waitronek ezin du ezer gorde. Waitron berriz instalatzeak zerbitzariko datuak ezabatzen ditu, salmentak barne. Ondoren, segurtasun-kopian dauden datuak soilik leheneratu ahal izango dira.",
  "shell.first_setup.series_minute_taken":
    "Ezin izan da konfigurazioa amaitu, Waitronek instalazio honetarako aukeratu duen izena dagoeneko erabiltzen ari delako. Waitronen akatsa da. Kargatu berriro orria nola jarraitu ikusteko.",
  "shell.first_setup.configuration_unreadable":
    "Zerbitzari honek jada ezin du inportatu duzun konfigurazio-esportazioa irakurri eta ezin da konfigurazioarekin jarraitu. Kargatu berriro orria nola jarraitu ikusteko.",
  "shell.first_setup.clock_step_unsaved":
    "Zerbitzariaren ordua gailu honetatik ezarri da, baina ezin izan da aldaketa erregistratu eta konfigurazioa ez da amaitu. Saiatu berriro.",
  "shell.clock_step_unsaved":
    "Zerbitzariaren ordua gailu honetatik ezarri da, baina ezin izan da aldaketa erregistratu eta urrats hau ez da amaitu. Saiatu berriro.",
  "shell.document_title": "Waitron — konfiguratu zure Waitron zerbitzaria",
  "shell.reload": "Kargatu berriro",
  "shell.reload_open_till": "Kargatu berriro salmenta-puntua irekitzeko",
  "shell.theme.label": "Gaia",
  "shell.theme.light": "Argia",
  "shell.theme.dark": "Iluna",
  "shell.theme.device": "Gailuaren arabera",
  "shell.about.title": "Waitroni buruz",
  "shell.about.close": "Itxi",
  "shell.connection.setup_unavailable":
    "Ezin da konfigurazioa helbide honetan egin. Baliteke Waitron zerbitzari hau dagoeneko konfiguratuta egotea edo helbidea beste webgune batekoa izatea. Egiaztatu helbidea eta kargatu berriro orria.",
  "shell.connection.server_problem": "Eragiketak huts egin du, saiatu berriro.",
  "shell.connection.provision_secure":
    "Orri honek ez du konexio segururik erabiltzen. Horregatik, Waitron zerbitzariak ezin dizu hemen gako nagusia erakutsi. Konfiguratu konexio segurua eta saiatu berriro.",
  "shell.not_ready":
    "Zerbitzari hau ez dago prest oraindik urrats honetarako. Itxaron minutu bat eta saiatu berriro.",
  "shell.operation_conflict":
    "Zerbitzari honek ezin du gordeta duen konfigurazioa erabili. Kargatu berriro orri hau.",
  "shell.already_provisioning":
    "Zerbitzari hau beste konfigurazio-urrats batekin lanpetuta dago eta ez du eskaera gauzatu. Itxaron urratsa amaitu arte eta kargatu berriro orria.",
  "shell.already_provisioned": "Waitron zerbitzari hau dagoeneko konfiguratuta dago.",
  "shell.venue_error.territory_country_mismatch":
    "Herrialdeak bat etorri behar du zerga-lurraldearekin.",
  "shell.venue_error.invalid_locales": "Aukeratu tiketen hizkuntza lehenetsia.",
  "shell.venue_error.regime_not_implemented": "Zerga-lurralde hori ez da oraindik onartzen.",
  "shell.venue_error.other":
    "Zerbitzari honek ez ditu onartu lokalaren datu hauek ({code}). Egiaztatu datuak eta saiatu berriro.",
  "shell.review.request_invalid":
    "Zerbitzari honek ez ditu datu hauek onartu. Egiaztatu eta saiatu berriro.",
  "shell.review.request_invalid_field":
    "Waitron zerbitzari honek ez du datuetako bat onartu ({field}). Sakatu «Editatu» zuzentzeko eta, ondoren, sakatu berriro «Konfiguratu Waitron zerbitzari hau».",
  "shell.review.email_invalid":
    "Waitron zerbitzari honek ez du operadorearen helbide elektronikoa onartu. Sakatu «Editatu» zuzentzeko eta, ondoren, sakatu berriro «Konfiguratu Waitron zerbitzari hau».",
  "shell.fiscal_test.required":
    "Waitron zerbitzari honek oraindik ezin ditu benetako salmentak erregistratu, ezin izan baitu baieztatu AEATk konfigurazio honetarako probako faktura bat onartu duenik. Kargatu berriro orria nola jarraitu ikusteko.",
  "shell.provision.usb_demo_refused":
    "Erakustaldia ez dago erabilgarri Waitronen USB memoriatik instalatutako zerbitzari batean. Kargatu berriro orria eta hautatu beste aukera bat.",
  "shell.provision.throwaway_refused":
    "Zerbitzari hau benetako salmentetarako prestatuta dago. «Erakustaldia» eta «Prestatu zure lokala» ez daude erabilgarri. Kargatu berriro orria eta hautatu beste aukera bat.",
  "shell.disk_master_key.unavailable":
    "Zerbitzari honek ezin izan du diskoa gako nagusirako prestatu, disko-zerbitzua ez zegoelako erabilgarri. Saiatu berriro minutu bat barru.",
  "shell.disk_master_key.retry":
    "Zerbitzari honek ezin izan du diskoa gako nagusirako prestatu. Saiatu berriro minutu bat barru.",
  "shell.provision.failed": "Eragiketak huts egin du, saiatu berriro.",
  "shell.provision.no_reply":
    "Zerbitzariak ez du erantzun eta orri honek ezin du jakin urrats hau amaitu den. Egiaztatu zerbitzaria piztuta eta sarera konektatuta dagoela eta saiatu berriro.",
  "shell.adopt.vault_not_empty":
    "Zerbitzari honek ez du bat egin, beste zerbitzu batzuetarako gordeta dituen gakoak ezin izango liratekeelako berriro irakurri bat egin ondoren. Ez da ezer aldatu.",
  "shell.adopt.vault_key_differs":
    "Zerbitzari honek ez du bat egin, WAITRON_CREDENTIALS_KEY ezarpenak ez duelako zerbitzari nagusiko balio bera. Ezarri balio bera hemen, berrabiarazi zerbitzari hau eta egin bat berriro.",
  "shell.adopt.setting_missing":
    "Zerbitzari honek ez du bat egin, zerbitzari nagusiaren ordezko izateko behar duen {variable} ezarpena falta zaiolako. Gehitu ezarpena, berrabiarazi zerbitzari hau eta egin bat berriro.",
  "shell.adopt.setting_unusable":
    "Zerbitzari honek ez du bat egin, ezin izango litzatekeelako berrabiarazi {variable} ezarpenaren uneko balioarekin. Zuzendu ezarpena, berrabiarazi zerbitzari hau eta egin bat berriro.",
  "shell.adopt.unreleased_build":
    "Zerbitzari honek ez du bat egin, argitaratu gabeko Waitron bertsio bat duelako eta zerbitzari nagusiak benetako salmentak erregistratzen dituelako. Instalatu hemen argitaratutako Waitron bertsio bat eta egin bat berriro.",
  "shell.adopt.environment_mismatch":
    "Zerbitzari honek ez du bat egin, bata benetako salmentetarako eta bestea probetarako konfiguratuta daudelako. Ezarri hemen WAITRON_ENV ezarpenari zerbitzari nagusiko balio bera, berrabiarazi zerbitzari hau eta egin bat berriro.",
  "shell.adopt.incomplete":
    "Zerbitzari honek lokal batekin bat egiteko aurreko saiakera erdizka utzi zuen eta ezin du amaitu. Sakatu «Berrezarri Waitron zerbitzari hau» eta egin bat berriro.",
  "shell.reset.resetting":
    "Zerbitzari hau berrezartzen ari da eta berrabiarazi egingo da. Itxaron minutu bat eta sakatu «Kargatu berriro» konfigurazioa berriz hasteko. Oraindik ere bat egiteko saiakera erdizka geratu zela badio, ez da berrezarri. Sakatu berriro «Berrezarri Waitron zerbitzari hau».",
  "shell.reset.unavailable":
    "Zerbitzari honetan ez dago bat egiteko eskaerarik amaitu gabe. Ez da ezer berrezarri. Sakatu «Kargatu berriro» zerbitzariaren uneko egoera ikusteko.",
  "shell.restore.connection_interrupted":
    "Zerbitzariarekiko konexioa galdu da urrats hau amaitu aurretik. Egiaztatu zerbitzaria piztuta eta sarera konektatuta dagoela eta saiatu berriro.",
  "shell.restore.space":
    "Waitron zerbitzariak ez du nahikoa leku libre segurtasun-kopia hau leheneratzeko, edo ezin izan du leku librea neurtu.",
  "shell.restore.archive_resource_limit":
    "Segurtasun-kopia hau handiegia da zerbitzari honek irekitzeko, edo zerbitzariak ezin izan du neurtu zenbat leku libre duen. Saiatu berriro edo aukeratu beste segurtasun-kopia bat.",
  "shell.restore.copy_changed":
    "Fitxategi hau ez da berrikusi duzuna, edo berrikusi ondoren aldatu da. Ez da ezer leheneratu. Egiaztatu berriro segurtasun-kopia honen xehetasunak leheneratu aurretik.",
  "shell.restore.successor_unconfirmed":
    "Ez da ezer leheneratu, balitekeelako beste zerbitzari batek honen lekua hartu izana. Berretsi lekua hartu duen Waitron zerbitzaria behin betiko itzalita dagoela eta saiatu berriro.",
  "shell.restore.drive_file_unreadable":
    "Zerbitzari honek ezin izan du segurtasun-kopiaren fitxategi hau irakurri. Egiaztatu USB unitateak zerbitzarira konektatuta jarraitzen duela eta aukeratu berriro fitxategia.",
  "shell.restore.administrator_password_missing":
    "Segurtasun-kopia honetan ez dago pasahitza duen administratzaile aktiborik. Leheneratuz gero, inork ezingo luke saioa hasi. Aukeratu beste segurtasun-kopia bat.",
  "shell.restore.manifest_invalid":
    "Segurtasun-kopia honen eduki-zerrenda hondatuta edo osatu gabe dago eta ezin da kopia leheneratu. Aukeratu beste segurtasun-kopia bat.",
  "shell.restore.manifest_unsupported":
    "Waitron bertsio honek ezin du formatu honetako segurtasun-kopiarik leheneratu. Aukeratu beste segurtasun-kopia bat.",
  "shell.restore.other_version":
    "Waitron bertsio honek ezin du fitxategi honetako segurtasun-kopia leheneratu. Instalatu Waitronen azken bertsioa zerbitzari honetan eta saiatu berriro, edo aukeratu beste segurtasun-kopia bat.",
  "shell.bucket.no_answer":
    "Zerbitzari honek ez du berretsi segurtasun-kopia hau leheneratu duenik. Saiatu berriro. Aurreko leheneratze bat oraindik gordeta badago, zerbitzaria abiarazten den hurrengoan egingo da.",
  "shell.bucket.refused_code":
    "Ez da segurtasun-kopia hau leheneratu ({code}). Aurreko leheneratze bat oraindik gordeta badago, zerbitzaria abiarazten den hurrengoan egingo da.",
  "shell.bucket.unopenable":
    "Ezin izan da zuzeneko segurtasun-kopia hau ireki. Hondatuta dago edo hau ez da haren gako nagusia. Egiaztatu gako nagusia eta saiatu berriro.",
  "shell.bucket.other_version":
    "Waitron bertsio honek ezin du kokapen honetako segurtasun-kopia leheneratu. Instalatu Waitronen azken bertsioa zerbitzari honetan eta saiatu berriro, edo aukeratu beste segurtasun-kopia bat.",
  "shell.remote.copy_changed":
    "Segurtasun-kopia hau berrikusi ondoren aldatu da eta ez da ezer leheneratu. Egiaztatu berriro segurtasun-kopia honen xehetasunak leheneratu aurretik.",
  "shell.bucket.key_or_access":
    "Zerbitzari honek ezin izan du segurtasun-kopia hau kokapen honetatik deskargatu. Egiaztatu sarbide-gakoak eta gako nagusia, ziurtatu zerbitzaria Internetera konektatuta dagoela eta saiatu berriro.",
  "shell.bucket.pointer_missing":
    "Ez da segurtasun-kopiarik aurkitu kokapen honetan. Egiaztatu kokapenaren datuak eta saiatu berriro.",
  "shell.bucket.pointer_unverified":
    "Zerbitzari honek ezin izan du segurtasun-kopia honen sinadura egiaztatu eta ez da ezer leheneratu. Aukeratu beste segurtasun-kopia bat.",
  "shell.bucket.venue_unconfirmed":
    "Segurtasun-kopia honek ez du enpresaren identifikazio fiskaleko zenbakia. Zerbitzari honek ezin du berretsi norena den, ezta leheneratu ere. Aukeratu beste segurtasun-kopia bat.",
  "shell.bucket.pointer_invalid":
    "Kokapen honetako segurtasun-kopiarik berriena identifikatzen duen fitxategia hondatuta dago eta ez da ezer leheneratu. Aukeratu beste segurtasun-kopia bat.",
  "shell.bucket.integrity_failed":
    "Segurtasun-kopia honek ez ditu deskargatu ondorengo egiaztapenak gainditu eta ez da ezer leheneratu. Saiatu berriro edo aukeratu beste segurtasun-kopia bat.",
  "shell.bucket.state_missing":
    "Segurtasun-kopia honek ez ditu aurreko Waitron zerbitzariaren ezarpen zifratuak eta ezin da leheneratu. Aukeratu beste segurtasun-kopia bat.",
  "shell.bucket.identity_unknown":
    "Segurtasun-kopia honek ez du adierazten zein enpresarena den eta ez da ezer leheneratu. Aukeratu beste segurtasun-kopia bat.",
  "shell.bucket.restore_failed":
    "Zerbitzari honek ezin izan du segurtasun-kopia hau bere kokapenetik eskuratu. Egiaztatu zerbitzaria Internetera konektatuta dagoela eta saiatu berriro.",
  "shell.bucket.request_failed":
    "Zerbitzari honek ez du baliozko erantzunik jaso segurtasun-kopiaren kokapenetik. Egiaztatu kokapenaren datuak eta gakoak, ziurtatu zerbitzaria Internetera konektatuta dagoela eta saiatu berriro.",
  "shell.bucket.disk_full":
    "Waitron zerbitzari honen diskoa bete egin da kopia deskargatzean. Ez da ezer aldatu zerbitzari honetan.",
  "shell.bucket.already_provisioning":
    "Zerbitzari hau beste konfigurazio-urrats batekin lanpetuta dago eta ez du eskaera gauzatu. Itxaron urratsa amaitu arte eta saiatu berriro.",
  "shell.bucket.request_invalid":
    "Zerbitzari honek ez ditu datu hauek onartu. Egiaztatu datuak eta saiatu berriro.",
  "shell.cloud.other_version":
    "Waitron bertsio honek ezin du Waitron Cloudeko segurtasun-kopia hau leheneratu. Instalatu Waitronen azken bertsioa zerbitzari honetan eta saiatu berriro, edo aukeratu beste segurtasun-kopia bat.",
  "shell.cloud.unopenable":
    "Ezin izan da segurtasun-kopia hau ireki. Hondatuta dago edo Waitron Cloudek gordeta duen gakoa okerra da. Aukeratu beste segurtasun-kopia bat.",
  "shell.cloud.environment_mismatch":
    "Segurtasun-kopia hau eta zerbitzari hau ez datoz bat. Bata benetako salmentetarako da eta bestea probetarako. Aukeratu zerbitzari honekin bat datorren segurtasun-kopia bat.",
  "shell.cloud.unavailable":
    "Zerbitzari honek ezin izan du Waitron Cloudi egindako eskaera hau osatu. Egiaztatu zerbitzaria Internetera konektatuta dagoela eta saiatu berriro.",
  "shell.cloud.restore_unavailable":
    "Ezin izan da segurtasun-kopia hau Waitron Cloudetik leheneratu. Saiatu berriro. Aurreko leheneratze bat oraindik gordeta badago, zerbitzaria abiarazten den hurrengoan egingo da.",
  "shell.cloud.request_invalid":
    "Zerbitzari honek ez ditu datu hauek onartu. Egiaztatu datuak eta saiatu berriro.",
  "shell.configuration.outdated":
    "Esportatutako konfigurazio honek formatu zaharra du eta zerbitzari honek ezin du inportatu. Eguneratu Waitron jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.newer": "Esportazio hau Waitronen bertsio berriago batekoa da.",
  "shell.configuration.passphrase_invalid": "Pasaesaldi honek ez du esportazioa irekitzen.",
  "shell.configuration.counter_tables":
    "Ez da esportatutako konfigurazioa inportatu, mahaiak barra bati esleituta daudelako. Aldatu mahai horiek lekuz jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.failed": "Eragiketak huts egin du, saiatu berriro.",
  "shell.configuration.request_invalid":
    "Zerbitzari honek ez du esportatutako konfigurazioa inportatu, ez duelako haren edukia onartu. Deskargatu berriro esportatutako ezarpenak jatorrizko zerbitzaritik eta saiatu berriro.",
  "shell.configuration.department_deleted":
    "Ez da esportatutako konfigurazioa inportatu, ezabatutako sail edo zerbitzu-eremu bati egiten diolako erreferentzia. Zuzendu hori jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.contract_overlaps":
    "Ez da esportatutako konfigurazioa inportatu, pertsona batek aldi berean indarrean dauden bi kontratu dituelako. Zuzendu datak jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.zone_deleted":
    "Ez da esportatutako konfigurazioa inportatu, ezabatutako zerbitzu-eremu bat duelako. Zuzendu hori jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.file_rejected":
    "Zerbitzari honek ez du esportatutako konfigurazio hau onartu. Aukeratu fitxategia berriro edo deskargatu berriro esportatutako ezarpenak jatorrizko zerbitzaritik.",
  "shell.configuration.language_invalid":
    "Ez da esportatutako konfigurazioa inportatu, Waitronek ez duelako hizkuntza-ezarpenetako bat onartzen. Zuzendu ezarpen hori jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.image_invalid":
    "Ez da esportatutako konfigurazioa inportatu, Waitronek ez dituelako irudietako baten datuak onartzen. Ordeztu irudi hori jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.venue_invalid":
    "Ez da esportatutako konfigurazioa inportatu, Waitronek ez dituelako lokalaren datu batzuk onartzen. Zuzendu datu horiek jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.duplicate_names":
    "Ez da esportatutako konfigurazioa inportatu, izen errepikatuak dituelako. Aldatu izen horiek jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.disk_full": "Waitron zerbitzariaren diskoa beteta dago.",
  "shell.configuration.import_limit":
    "Ez da esportatutako konfigurazioa inportatu, handiegia delako zerbitzari honetarako.",
  "shell.configuration.unreadable":
    "Fitxategi hau ez da Waitronek irakur dezakeen konfigurazio-esportazio bat. Aukeratu «Deskargatu esportatutako ezarpenak» erabiliz gordetako fitxategia.",
  "shell.configuration.category_name_taken":
    "Ez da esportatutako konfigurazioa inportatu, toki berean «{name}» izeneko bi kategoria daudelako. Aldatu baten izena jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.product_name_taken":
    "Ez da esportatutako konfigurazioa inportatu, «{name}» izeneko bi produktu edo aldaera aktibo daudelako. Aldatu baten izena jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.privacy_notice_url_invalid":
    "Ez da esportatutako konfigurazioa inportatu, Waitronek ez duelako pribatutasun-oharraren web-orriaren helbidea onartzen. Zuzendu helbidea jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.privacy_notice_url_too_long":
    "Ez da esportatutako konfigurazioa inportatu, pribatutasun-oharraren web-orriaren helbidea luzeegia delako. Laburtu helbidea jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.privacy_email_invalid":
    "Ez da esportatutako konfigurazioa inportatu, Waitronek ez duelako pribatutasuneko helbide elektronikoa onartzen. Zuzendu helbidea jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
  "shell.configuration.privacy_email_too_long":
    "Ez da esportatutako konfigurazioa inportatu, pribatutasuneko helbide elektronikoa luzeegia delako. Laburtu helbidea jatorrizko zerbitzarian eta deskargatu berriro esportatutako ezarpenak.",
};
