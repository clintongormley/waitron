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
    "Zerbitzari honek ezin izan du konfigurazioaren erregistroa irakurri edo gorde eta urrats hau gelditu egin da. Kargatu berriro orria konfigurazioa berriz egiaztatzeko.",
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
    "Zerbitzari honek beste konfigurazio bat gordeta du eta ez da hau aplikatu. Kargatu berriro orria gordetako konfigurazioa nola dagoen ikusteko.",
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
    "Zerbitzari hau benetako salmentetarako prestatuta dago. «Erakustaldia» eta «Prestatu zure jatetxea» ez daude erabilgarri. Kargatu berriro orria eta hautatu beste aukera bat.",
  "shell.disk_master_key.unavailable":
    "Zerbitzari honek ezin izan du diskoa gako nagusirako prestatu, disko-zerbitzua ez zegoelako erabilgarri. Saiatu berriro minutu bat barru.",
  "shell.disk_master_key.retry":
    "Zerbitzari honek ezin izan du diskoa gako nagusirako prestatu. Saiatu berriro minutu bat barru.",
  "shell.provision.failed": "Eragiketak huts egin du, saiatu berriro.",
  "shell.provision.no_reply":
    "Zerbitzariak ez du erantzun eta orri honek ezin du jakin urrats hau amaitu den. Egiaztatu zerbitzaria piztuta eta sarera konektatuta dagoela eta saiatu berriro.",
  "shell.adopt.vault_not_empty":
    "Waitron zerbitzari honek beste zerbitzu batzuen gakoak gordetzen ditu dagoeneko. Bat eginez gero, betiko galduko litzateke gako horiek irakurtzeko aukera. Ez da ezer aldatu.",
  "shell.adopt.vault_key_differs":
    "Waitron zerbitzari honen WAITRON_CREDENTIALS_KEY ezarpenaren balioa ez dator bat zerbitzari nagusiarenarekin. Bat egin ondoren ezingo lituzke gordetako gakoak ireki. Ez da ezer aldatu.",
  "shell.adopt.setting_missing":
    "Waitron zerbitzari honen ezarpenetan {variable} falta da. Beharrezkoa da zerbitzari nagusi honekin bat egin ondoren abiarazteko. Ez da ezer aldatu.",
  "shell.adopt.setting_unusable":
    "Waitron zerbitzari honen {variable} ezarpenaren balioarekin ezin izango litzateke abiarazi zerbitzari nagusi honekin bat egin ondoren. Ez da ezer aldatu.",
  "shell.adopt.unreleased_build":
    "Waitronen bertsio hau argitaratu gabe dago eta ezin da benetako salmentetarako erabili. Waitron zerbitzari nagusi hau benetako salmentetarako da. Ez da ezer aldatu.",
  "shell.adopt.environment_mismatch":
    "Waitron zerbitzari honen WAITRON_ENV ezarpenak eta zerbitzari nagusiarenak modu desberdinak adierazten dituzte. Bata benetako salmentetarako da, bestea probetarako. Ez da ezer aldatu.",
  "shell.adopt.incomplete":
    "Waitron zerbitzari honek jatetxe batekin bat egiteko aurreko saiakera erdibidean eten zen. Konfigurazioa erdizka geratu da eta ezin da amaitu.",
  "shell.reset.resetting":
    "Waitron zerbitzaria berrezartzen ari da eta berrabiarazi egingo da. Itxaron minutu bat eta kargatu berriro orria konfigurazioa berriz hasteko. Berriro bat egitean, aurreko saiakera erdizka geratu zela adierazten badu, ez da berrezarri. Sakatu berriro «Berrezarri Waitron zerbitzari hau».",
  "shell.reset.unavailable":
    "Waitron zerbitzari honetan ez dago erdizka geratutako bat egiteko prozesurik berrezartzeko.",
  "shell.restore.connection_interrupted":
    "Eragiketa amaitu aurretik eten da Waitron zerbitzariarekiko konexioa.",
  "shell.restore.space":
    "Waitron zerbitzariak ez du nahikoa leku libre segurtasun-kopia hau leheneratzeko, edo ezin izan du leku librea neurtu.",
  "shell.restore.archive_resource_limit":
    "Waitron zerbitzariak ezin du segurtasun-kopia hau kopiatu edo ireki tamainaren edo leku librearen mugengatik, edo ezin izan du leku librea neurtu.",
  "shell.restore.copy_changed":
    "Segurtasun-kopiaren fitxategia aldatu egin da berrikusi duzunetik.",
  "shell.restore.successor_unconfirmed":
    "Ez dago baieztatuta lekua hartu duen Waitron zerbitzaria behin betiko itzalita dagoenik.",
  "shell.restore.drive_file_unreadable": "Ezin izan da segurtasun-kopiaren fitxategia irakurri.",
  "shell.restore.administrator_password_missing":
    "Segurtasun-kopia honetan ez dago pasahitza duen administratzaile aktiborik.",
  "shell.restore.manifest_invalid": "Segurtasun-kopiaren manifestua hondatuta edo osatu gabe dago.",
  "shell.restore.manifest_unsupported": "Segurtasun-kopia honen formatua ez da onartzen.",
  "shell.restore.other_version":
    "Waitronen beste bertsio batek sortu zuen segurtasun-kopiaren fitxategi hau. Waitron zerbitzari honetako bertsioak ezin du leheneratu.",
  "shell.bucket.no_answer":
    "Ezin izan da kopia leheneratu. Aurreko leheneratze-aukera bat gordeta badago oraindik, Waitron zerbitzaria abiaraztean gauzatuko da.",
  "shell.bucket.refused_code":
    "Ezin izan da kopia leheneratu. ({code}) Aurreko leheneratze-aukera bat gordeta badago oraindik, Waitron zerbitzaria abiaraztean gauzatuko da.",
  "shell.bucket.unopenable": "Ezin izan da zuzeneko kopia ireki.",
  "shell.bucket.other_version":
    "Waitronen beste bertsio batek sortu zuen segurtasun-kopiaren kokalekuko kopia. Waitron zerbitzari honetako bertsioak ezin du leheneratu.",
  "shell.remote.copy_changed": "Segurtasun-kopia aldatu egin da berrikusi duzunetik.",
  "shell.bucket.key_or_access": "Segurtasun-kopiaren kokalekuak ez du kopia hau onartu.",
  "shell.bucket.pointer_missing": "Ez da kopiarik aurkitu kokaleku honetan.",
  "shell.bucket.pointer_unverified": "Ezin izan da kopiaren sinadura egiaztatu.",
  "shell.bucket.venue_unconfirmed":
    "Segurtasun-kopiaren kokalekuko kopiak ez du enpresaren IFZrik adierazten. Ezin da berretsi edo leheneratu.",
  "shell.bucket.pointer_invalid":
    "Segurtasun-kopiaren kokalekuan azken kopiaren erregistroa hondatuta dago eta ezin da handik berreraiki. Ez da ezer aldatu.",
  "shell.bucket.integrity_failed":
    "Deskargatutako kopiak ez ditu egiaztapenak gainditu. Ez da ezer aldatu Waitron zerbitzari honetan.",
  "shell.bucket.state_missing":
    "Segurtasun-kopiaren kokalekuko kopiak ez ditu aurreko Waitron zerbitzariaren ezarpen blokeatuak. Ezin da kopia horretatik berreraiki.",
  "shell.bucket.identity_unknown":
    "Segurtasun-kopiaren kokalekuko kopiak ez du adierazten zein enpresarena den eta ezin da leheneratu. Ez da ezer aldatu Waitron zerbitzari honetan.",
  "shell.bucket.restore_failed": "Ezin izan da kopia segurtasun-kopiaren kokalekutik deskargatu.",
  "shell.bucket.request_failed":
    "Segurtasun-kopiaren kokalekuak ez du erantzun edo sarbidea ukatu du.",
  "shell.bucket.disk_full":
    "Waitron zerbitzari honen diskoa bete egin da kopia deskargatzean. Ez da ezer aldatu zerbitzari honetan.",
  "shell.bucket.already_provisioning":
    "Zerbitzari hau beste konfigurazio-urrats batekin lanpetuta dago eta ez du eskaera gauzatu. Itxaron urratsa amaitu arte eta saiatu berriro.",
  "shell.bucket.request_invalid": "Waitron zerbitzariak ez ditu datuak onartu.",
  "shell.cloud.other_version":
    "Waitronen beste bertsio batek sortu zuen segurtasun-kopia. Waitron zerbitzari honetako bertsioak ezin du leheneratu.",
  "shell.cloud.unopenable":
    "Ezin izan da segurtasun-kopia hau ireki. Hondatuta dago edo Waitron Cloudek kopia honetarako gordetzen duen zifratze-gakoak ez du irekitzen.",
  "shell.cloud.environment_mismatch":
    "Segurtasun-kopia hau beste modu batean dagoen lokal batekoa da.",
  "shell.cloud.unavailable": "Cloudetik berreskuratzea ez dago erabilgarri.",
  "shell.cloud.restore_unavailable":
    "Cloudetik berreskuratzea ez dago erabilgarri. Aurreko leheneratze-aukera bat gordeta badago oraindik, Waitron zerbitzaria abiaraztean gauzatuko da.",
  "shell.cloud.request_invalid": "Waitron zerbitzariak ez ditu datuak onartu.",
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
