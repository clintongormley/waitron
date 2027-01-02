import type { venueEn } from "./venue.js";

export const venueEu: Record<keyof typeof venueEn, string> = {
  "email.required":
    "Ezin da konfigurazioa amaitu zure posta-zerbitzariak proba-mezu bat onartu arte. Sakatu «Bidali proba-mezua».",
  "email.heading": "Konfiguratu posta elektronikoa",
  "email.cloud_checking":
    "Cloud posta egiaztatzen… Orain jarraituz gero, zure posta-zerbitzaria erabiliko da.",
  "email.cloud_expired":
    "Orri honek jada ez du zure Waitron Cloud saioa. Hasi saioa berriro Waitron Cloud-ek zure mezuak bidal ditzakeen egiaztatzeko.",
  "email.cloud_failed":
    "Zerbitzari honek ezin izan du egiaztatu Waitron Cloud-ek zure mezuak bidal ditzakeen. Saiatu berriro edo konfiguratu zure posta-zerbitzaria behean.",
  "email.cloud_imported":
    "Konfigurazio esportatu bat inportatzen duzunean, Waitron Cloud-ek ezin ditu zure mezuak bidali. Konfiguratu zure posta-zerbitzaria behean.",
  "email.cloud_not_configured":
    "Zerbitzari honek ezin du saioa hasi Waitron Cloud-en. Horregatik, Waitron Cloud-ek ezin ditu zure mezuak bidali. Konfiguratu zure posta-zerbitzaria behean.",
  "email.cloud_signed_out":
    "Hasi saioa Waitron Cloud zerbitzuak zure mezuak bidal ditzakeen ikusteko, edo konfiguratu zure posta-zerbitzaria behean. Cloud zerbitzuan saioa hasteko urratsak lokalaren datuetara eramango zaitu berriro.",
  "email.cloud_unavailable":
    "Waitron Cloud-ek ezin ditu zure mezuak bidali konfigurazio honekin. Konfiguratu zure posta-zerbitzaria behean.",
  "email.cloud_wrong_address":
    "Waitron Cloud-en saioa hasteko, zerbitzari hau {address} helbidean irekita izan behar duzu. Ireki orri hau helbide horretan edo konfiguratu zure posta-zerbitzaria behean.",
  "email.cloud_sign_in": "Hasi saioa Waitron Cloud zerbitzuan",
  "email.cloud_blank":
    "Utzi hutsik posta-zerbitzaria zure mezu elektronikoak Waitron Clouden bidez bidaltzeko.",
  "email.intro": "Jarraitu aurretik, bidali proba-mezu bat helbide honetara: {recipient}.",
  "email.intro_optional":
    "Zure posta-zerbitzaria gehitzeko, sartu ezarpenak eta bidali proba-mezu bat helbide honetara: {recipient}.",
  "email.server.label": "Posta-zerbitzaria",
  "email.server.hint": "smtp.example.com",
  "email.server.error": "Idatzi posta-zerbitzariaren ostalari-izena.",
  "email.port.label": "Ataka",
  "email.port.hint": "Adibidez, {port}",
  "email.port.error": "Idatzi 1 eta 65535 arteko zenbaki oso bat atakarako.",
  "email.encryption.label": "Zifratzea",
  "email.encryption.error": "Aukeratu STARTTLS edo TLS.",
  "email.user.label": "Erabiltzaile-izena",
  "email.user.hint": "Posta-zerbitzariko erabiltzaile-izena",
  "email.user.error": "Idatzi posta-zerbitzariko erabiltzaile-izena.",
  "email.password.label": "Pasahitza",
  "email.password.hint": "Posta-zerbitzariko pasahitza",
  "email.password.error": "Idatzi posta-zerbitzariko pasahitza.",
  "email.from.label": "Igorlearen helbide elektronikoa",
  "email.from.hint": "fakturak@example.com",
  "email.from.error": "Idatzi igorlearen baliozko helbide elektroniko bat.",
  "email.accepted": "Posta-zerbitzariak proba-mezua onartu du. Begiratu sarrerako ontzia.",
  "email.test_host_not_found":
    "Ez da izen hori duen posta-zerbitzaririk aurkitu. Egiaztatu izena eta Waitron zerbitzari honen Interneteko konexioa.",
  "email.test_connection_refused":
    "Posta-zerbitzari honek konexioa ukatu du ataka honetan. Egiaztatu ataka.",
  "email.test_starttls_refused":
    "Posta-zerbitzari honek ez du STARTTLS onartzen ataka honetan. Aukeratu TLS edo probatu beste ataka bat.",
  "email.test_tls_refused":
    "Posta-zerbitzari honek ez du TLS onartzen ataka honetan. Aukeratu STARTTLS edo probatu beste ataka bat.",
  "email.test_certificate_untrusted":
    "Posta-zerbitzari honen ziurtagiria ez da fidagarria. Horregatik, Waitronek ez dio zure pasahitza bidali. Egiaztatu zerbitzariaren izena zuzena dela.",
  "email.test_login_refused":
    "Posta-zerbitzari honek erabiltzaile-izen eta pasahitz hauek ukatu ditu. Egiaztatu biak eta bidali berriro proba-mezua.",
  "email.test_login_required":
    "Posta-zerbitzari honek ez du erabiltzaile-izenik eta pasahitzik onartzen ataka honetan. Probatu beste ataka bat.",
  "email.test_timeout":
    "Posta-zerbitzari honekin harremanetan jartzeko denbora agortu da. Egiaztatu posta-zerbitzariaren izena eta ataka, eta ziurtatu Waitron zerbitzari hau internetera konektatuta dagoela.",
  "email.test_refused":
    "Posta-zerbitzari honek ez du baieztatu proba-mezua onartu duenik. Egiaztatu ezarpen hauek eta Waitron zerbitzari honen Interneteko konexioa, eta bidali berriro proba-mezua.",
  "email.failed": "Eragiketak huts egin du, saiatu berriro.",
  "email.back": "Atzera",
  "email.next": "Jarraitu",
  "email.test": "Bidali proba-mezua",
  "email.testing": "Proba-mezua bidaltzen…",
  "email.test_help": "Probaren emaitzari buruzko laguntza",
  "venue.heading": "Zure lokala",
  "venue.cloud_account": "Saioa hasita Waitron Cloud zerbitzuan ({email}).",
  "venue.other_cloud_account": "Erabili beste kontu bat",
  "venue.intro_demo":
    "Waitronek asmatutako enpresa-datuak eta fakturazio-ezarpenak ematen ditu. Konfiguratu aurretik berrikus ditzakezu.",
  "venue.section.business": "Negozioa",
  "venue.section.venue": "Lokala",
  "venue.label.country": "Herrialdea",
  "venue.label.tax_id": "IFZ",
  "venue.label.legal_name": "Legezko izena",
  "venue.label.taxpayer_domicile": "Zerga-helbidea",
  "venue.label.registered_same": "Lokalaren helbide bera",
  "venue.hint.registered_same": "Lokalaren helbidea beherago eskatzen da, Lokala atalean.",
  "venue.label.registered_province": "Probintzia (aukerakoa)",
  "venue.hint.registered_province": "Probintzia edo eskualdea",
  "venue.error.registered_postal_code": "Idatzi baliozko posta-kode bat.",
  "venue.error.registered_same_refused":
    "Zerbitzari honek ez du lokalaren helbidea onartu negozioaren zerga-helbide gisa. Idatzi zerga-helbidea bereiz.",
  "venue.error.city_comma": "Idatzi hiria komarik gabe.",
  "venue.label.venue_name": "Lokalaren izena",
  "venue.label.invoice_locales": "Tiketen hizkuntza lehenetsia",
  "venue.label.staff_language": "Laneko hizkuntza",
  "venue.field.staff_language": "laneko hizkuntza",
  "venue.staff_language.en": "Ingelesa",
  "venue.staff_language.es": "Gaztelania",
  "venue.staff_language.ca": "Katalana",
  "venue.staff_language.ca-ES-valencia": "Valentziera",
  "venue.staff_language.gl": "Galiziera",
  "venue.staff_language.eu": "Euskara",
  "venue.staff_language.help":
    "Hasierako karta, platerak eta gainerako hasierako izenak hizkuntza honetan sortuko dira. Erakustaldian adibideko jakiei eta prestaketa-partidei izena emateko ere erabiltzen da. Aukeratu bereiz pantailako eta tiketen hizkuntzak.",
  "venue.error.staff_language": "Aukeratu erabilgarri dagoen laneko hizkuntza bat.",
  "review.staff_language": "Laneko hizkuntza",
  "venue.label.address_line1": "Helbidearen 1. lerroa",
  "venue.label.address_line2": "Helbidearen 2. lerroa (aukerakoa)",
  "venue.label.postal_code": "Posta-kodea",
  "venue.label.city": "Herria",
  "venue.label.province": "Probintzia",
  "venue.label.province_region": "Probintzia / eskualdea",
  "venue.label.day_cutover": "Negozio-eguna aldatzeko ordua",
  "venue.select_province": "Hautatu probintzia",
  "venue.combobox_search": "Bilatu",
  "venue.combobox_no_results": "Ez dago emaitzarik",
  "venue.fiscal_territory": "Zerga-lurraldea: {territory}",
  "venue.time_zone": "Ordu-eremua: {zone}",
  "venue.invoice_locales_help_label": "Tiketen hizkuntza lehenetsiari buruzko laguntza",
  "venue.invoice_locales_help":
    "Aukeratu tiketak zer hizkuntzatan inprimatuko diren lehenespenez. Langileek erabilgarri dagoen beste hizkuntza bat aukera dezakete salmenta-puntuko terminalean.",
  "venue.field.country": "herrialdea",
  "venue.field.tax_id": "IFZ",
  "venue.field.legal_name": "legezko izena",
  "venue.field.name": "lokalaren izena",
  "venue.field.address_line1": "kalearen helbidea",
  "venue.field.address_line2": "helbidearen xehetasuna",
  "venue.field.postal_code": "posta-kodea",
  "venue.field.city": "hiria",
  "venue.field.province": "probintzia",
  "venue.field.day_cutover": "negozio-eguna aldatzeko ordua",
  "venue.check_field": "Egiaztatu {field}.",
  "venue.help_with_field": "Laguntza: {field}",
  "venue.help.country":
    "Aukeratu enpresa erregistratuta dagoen herrialdea. Horren araberakoak dira helbidearen eta zergen ezarpen erabilgarriak.",
  "venue.hint.tax_id": "Fakturak jaulkitzen dituen enpresarena",
  "venue.hint.legal_name": "Enpresaren zerga-agirietan bezala",
  "venue.hint.name": "Lokal honetarako erabiltzen duzun izena",
  "venue.help.name":
    "Lokal honetarako erabiltzen duzun izena. Proposatutako izena mantendu edo aldatu dezakezu.",
  "venue.hint.address_line1": "Kalea eta eraikinaren zenbakia",
  "venue.hint.address_line2": "Solairua, atea edo beste xehetasun bat",
  "venue.address_lookup.unavailable": "Ezin izan da helbide hau automatikoki bete. Idatzi eskuz.",
  "venue.address_lookup.other_country":
    "Helbide hau ez dago herrialde honetan: {country}. Aukeratu beste helbide bat.",
  "venue.hint.postal_code": "Probintzia proposatzeko erabiltzen da",
  "venue.hint.city": "Herria edo hiria",
  "venue.help.province":
    "Probintziak bat etorri behar du posta-kodearekin. Haren araberakoak dira zerga-lurraldea eta ordu-eremua.",
  "venue.hint.imported_day_start":
    "Konfigurazioa amaitutakoan, ordu hau «Lokalaren ezarpenak» atalean alda dezakezu.",
  "venue.help.day_cutover":
    "Ordu hori baino lehenagoko salmentak aurreko negozio-egunekoak dira. Ordu horretan lokalak itxita egon beharko luke. Ordu horretan oraindik irekita dauden mahai-kontuen tiketak jaulkiko dira, inprimatu gabe.",
  "venue.error.invoice_locales": "Aukeratu tiketen hizkuntza lehenetsia.",
  "venue.error.tax_id": "Idatzi hautatutako herrialderako baliozko IFZ bat.",
  "venue.error.postal_code": "Idatzi probintziarekin bat datorren baliozko posta-kode bat.",
  "venue.error.territory_unsupported":
    "Konfigurazioa ez dago oraindik erabilgarri zerga-lurralde honetarako.",
  "venue.error.province": "Aukeratu posta-kodearekin bat datorren probintzia.",
  "venue.locale.es_es": "Gaztelania (Espainia)",
  "venue.locale.ca_es": "Katalana (Català)",
  "venue.locale.ca_es_valencia": "Valentziera (Valencià)",
  "venue.locale.gl_es": "Galiziera (Galego)",
  "venue.locale.eu_es": "Euskara",
  "venue.back": "Atzera",
  "venue.next": "Hurrengoa",
  "review.error_reports": "Bidali errore-txostenak automatikoki Waitron Cloud zerbitzura",
  "review.error_reports_detail":
    "Lagundu Waitron hobetzen errore-kodeak, jatorriak, Waitronen bertsioa, orduak eta kopuruak bidalita. Txostenak Waitron zerbitzari honek Cloud zerbitzuan duen erregistroari lotuta daude. Aukera hau «Hodeiko zerbitzuak» orrian alda dezakezu.",
  "review.error_reports_example": "Txostenaren adibidea",
  "review.error_reports_no_example": "Ez dago txostenaren adibiderik Waitronen bertsio honetarako.",
  "review.heading": "Berrikusi eta konfiguratu",
  "review.demo_defaults":
    "Beheko legezko izena eta IFZ Waitronen erakustaldiko balio finkoak dira. Asmatutakoak dira. Waitronek eman ditu beheko enpresaren eta fakturazioaren gainerako balio lehenetsiak ere. Erakustaldiak ez dio fakturarik bidaltzen Zerga Agentziari.",
  "review.country": "Herrialdea",
  "review.tax_id": "IFZ",
  "review.legal_name": "Legezko izena",
  "review.taxpayer_domicile": "Zerga-helbidea",
  "review.venue_name": "Lokala",
  "review.address": "Helbidea",
  "review.invoice_locales": "Tiketen hizkuntza lehenetsia",
  "review.day_cutover": "Negozio-eguna aldatzeko ordua",
  "review.group.business": "Negozioa",
  "review.group.venue": "Lokala",
  "review.group.account": "Zure kontua",
  "review.edit": "Editatu",
  "review.operator": "Operadorea",
  "review.operator_display_name": "Operadorearen bistaratzeko izena",
  "review.operator_email": "Operadorearen helbide elektronikoa",
  "review.cert": "AEATren ziurtagiria",
  "review.cert_attached": "erantsita",
  "review.cert_not_attached": "erantsi gabe",
  "review.back": "Atzera",
  "review.aeat_unreachable":
    "Waitron zerbitzari honek ezin izan du baieztatu AEATk probako faktura onartu duen ala ez. Baliteke AEAT erabilgarri ez egotea edo zerbitzari honek Interneteko konexiorik ez izatea. Egiaztatu zerbitzari honen Interneteko konexioa eta sakatu berriro «Konfiguratu Waitron zerbitzari hau».",
  "review.aeat_unreadable":
    "AEATk erantzun du, baina orri honetan ageri den erantzunak ez du argitzen probako faktura onartu duen ala ez. Sakatu «Konfiguratu Waitron zerbitzari hau» berriro saiatzeko.",
  "review.aeat_reply": "AEATren erantzuna",
  "review.provision": "Konfiguratu Waitron zerbitzari hau",
  "cert.heading": "AEATren ziurtagiria",
  "cert.before_venue":
    "Waitronek ziurtagiria erabiltzen du zure IFZ eta legezko izena betetzeko, eskuragarri badaude.",
  "cert.intro":
    "Espainian, benetako salmentak egiten dituen lokalak ziurtagiri bat erabiltzen du fakturak AEATri aurkezteko.",
  "cert.file_label": "Ziurtagiriaren fitxategia (.pfx edo .p12)",
  "cert.file_help_label": "Ziurtagiriaren fitxategiari buruzko laguntza",
  "cert.file_help":
    "Aukeratu esportatutako sinadura-ziurtagiria, gako pribatua barne, Waitron zerbitzari honek fakturak AEATri bidal diezazkion.",
  "cert.loaded": "Ziurtagiria kargatu da.",
  "cert.loaded_named": "Ziurtagiria kargatu da — {name}.",
  "cert.passphrase_label": "Ziurtagiriaren pasahitza",
  "cert.passphrase_hint": "Esportatzean ezarritako pasahitza",
  "cert.show_passphrase": "Erakutsi ziurtagiriaren pasahitza",
  "cert.hide_passphrase": "Ezkutatu ziurtagiriaren pasahitza",
  "cert.file_unreadable": "Ezin izan da ziurtagiriaren fitxategi hau irakurri. Aukeratu berriro.",
  "cert.refusal.passphrase_wrong": "Ziurtagiriaren pasahitza ez da zuzena.",
  "cert.refusal.unreadable": "Aukeratu baliozko .pfx edo .p12 ziurtagiri-fitxategi bat.",
  "cert.refusal.too_large":
    "Fitxategi hau handiegia da ziurtagiria izateko. Aukeratu .pfx edo .p12 fitxategi bat.",
  "cert.refusal.unavailable":
    "Zerbitzari honek ezin izan du ziurtagiri hau egiaztatu. Saiatu berriro.",
  "cert.refusal.busy":
    "Zerbitzari hau beste ziurtagiri bat egiaztatzen ari da oraindik. Itxaron pixka bat eta saiatu berriro.",
  "cert.checking": "Ziurtagiria egiaztatzen…",
  "venue.hint.certificate_tax_id": "IFZ hau zure ziurtagiritik dator.",
  "cert.refusal.setup_stopped": "Konfigurazioa gelditu da. Ez da fakturarik jaulki.",
  "cert.refusal.old_encryption":
    "Ziurtagiriaren fitxategi honek zifratze zaharra darabil eta zerbitzari honek ezin du ireki. Esportatu berriro ziurtagiria nabigatzaile edo ordenagailu berriago batetik eta aukeratu fitxategi berria.",
  "cert.refusal.no_private_key":
    "Ziurtagiriaren fitxategi honek ez du gako pribatu erabilgarririk. Horregatik, zerbitzari honek ezin du ziurtagiria erabili fakturak AEATri bidaltzeko. Esportatu berriro ziurtagiria gako pribatuarekin eta aukeratu fitxategi berria.",
  "cert.refusal.expired": "Ziurtagiri hau iraungi da. Aukeratu indarrean dagoen bat.",
  "cert.refusal.invalid_tax_id":
    "Ziurtagiri honen IFZ ez da baliozkoa. Aukeratu beste ziurtagiri bat.",
  "cert.refusal.not_yet_valid":
    "Zerbitzari honen erlojuaren arabera, ziurtagiri honek oraindik ez du balio. Egiaztatu zerbitzari honen data eta ordua edo aukeratu beste ziurtagiri bat.",
  "cert.refusal.other_taxpayer":
    "Ziurtagiri hau {certificateTaxId} IFZri dagokio, baina lokalaren IFZ {taxId} da. Aukeratu lokalaren ziurtagiria edo zuzendu lokalaren IFZ.",
  "cert.guide": "Ziurtagiriari buruzko laguntza",
  "cert.back": "Atzera",
  "cert.next": "Hurrengoa",
  "cert_help.aria_label": "Esportatu sinadura-ziurtagiria",
  "cert_help.heading": "Non aurkitu zure ziurtagiria",
  "cert_help.intro": "Esportatu sinadura-ziurtagiria instalatuta dagoen ordenagailuan.",
  "cert_help.choose": "Aukeratu behean ordenagailu edo nabigatzaile horri dagozkion jarraibideak.",
  "cert_help.transfer":
    "Ziurtagiria beste ordenagailu batean badago, esportatu han eta ekarri fitxategia gailu honetara.",
  "cert_help.other_guides": "Beste ordenagailu edo nabigatzaile batetik esportatu nahi duzu?",
  "cert_help.fnmt_link": "FNMTren jarraibideak ziurtagiria esportatzeko",
  "cert_help.windows.title": "Windows (Chrome)",
  "cert_help.windows.step1":
    "Chromeren ezarpenetan, ireki Pribatutasuna eta segurtasuna. Ondoren, aukeratu Segurtasuna, Kudeatu ziurtagiriak eta Kudeatu Windowsetik inportatutako ziurtagiriak.",
  "cert_help.windows.step2":
    "Hautatu sinadura-ziurtagiria eta aukeratu Esportatu. Windowsen morroian, aukeratu gako pribatua esportatzea eta utzi esportazio-formatu lehenetsia.",
  "cert_help.windows.step3":
    "Ezarri eta berretsi esportatzeko pasahitza, aukeratu non gorde fitxategia eta amaitu morroia. Hautatu behean sortu berri duzun .pfx edo .p12 fitxategia eta idatzi esportatzeko pasahitza.",
  "cert_help.mac.title": "macOS (Keychain Access)",
  "cert_help.mac.step1":
    "Ireki Keychain Access «Applications → Utilities» atalean. «My Certificates» atalean, hautatu sinadura-ziurtagiria.",
  "cert_help.mac.step2":
    "Aukeratu «File → Export Items». Aukeratu .p12 fitxategiaren izena eta karpeta.",
  "cert_help.mac.step3":
    "Ezarri eta berretsi esportatzeko pasahitza. Hautatu behean gordetako .p12 fitxategia eta idatzi pasahitz hori.",
  "cert_help.firefox.title": "Firefox",
  "cert_help.firefox.step1":
    "Firefoxen ezarpenetan, bilatu Ziurtagiriak. Ireki ziurtagirien kudeatzailea eta gero Zure ziurtagiriak fitxa.",
  "cert_help.firefox.step2":
    "Hautatu sinadura-ziurtagiria eta aukeratu Egin babeskopia. Aukeratu karpeta eta .p12 amaiera duen fitxategi-izena.",
  "cert_help.firefox.step3":
    "Eskatuz gero, idatzi Firefoxen pasahitz nagusia. Gero, ezarri eta berretsi esportatutako kopiaren pasahitza. Hautatu behean .p12 fitxategi hori eta idatzi esportatzeko pasahitza.",
};
