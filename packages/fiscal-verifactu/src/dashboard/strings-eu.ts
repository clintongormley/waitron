import type { AeatCertificateKey } from "./strings.js";

export const eu: Record<AeatCertificateKey, string> = {
  "aeat_certificate.diagnosis.title": "Egin konexioaren diagnostikoa",
  "aeat_certificate.diagnosis.source": "Aztertu beharreko ziurtagiria",
  "aeat_certificate.diagnosis.installed": "Instalatutako ziurtagiria",
  "aeat_certificate.diagnosis.candidate": "Ordezko ziurtagiria hautatuta, instalatu gabe",
  "aeat_certificate.diagnosis.confirm": "Erabili ziurtagiri hau",
  "aeat_certificate.diagnosis.inspect": "Irakurri berriro",
  "aeat_certificate.diagnosis.check": "Egiaztatu",
  "aeat_certificate.diagnosis.again": "Egiaztatu berriro",
  "aeat_certificate.diagnosis.stop": "Gelditu",
  "aeat_certificate.diagnosis.revision_changed":
    "Instalatutako ziurtagiria aldatu egin da. Egiaztapen honek ez du ezer aldatu.",
  "aeat_certificate.diagnosis.reload_card": "Gelditu eta kargatu berriro gordetako fitxa",
  "aeat_certificate.diagnosis.edit": "Aldatu hautatutako fitxategia",
  "aeat_certificate.diagnosis.sign_in": "Hasi saioa sistema kudeatzeko baimenarekin",
  "aeat_certificate.diagnosis.authority":
    "Hasi saioa ziurtagiri hau aztertzeko. Saioa hastean, kontrol-paneleko kontua alda daiteke. Berriro aukeratu beharko duzu fitxategia eta berriro sartu haren pasahitza.",
  "aeat_certificate.diagnosis.missing_authority": "Kontu honek ezin ditu ziurtagiriak aztertu.",
  "aeat_certificate.diagnosis.unread": "Oraindik irakurri gabe",
  "aeat_certificate.diagnosis.environment": "Konfiguratutako ingurunea",
  "aeat_certificate.diagnosis.destination": "Konfiguratutako helmuga",
  "aeat_certificate.diagnosis.kind": "Ziurtagiriaren fitxategi mota",
  "aeat_certificate.diagnosis.saved": "Instalazioaren erregistro gordea",
  "aeat_certificate.diagnosis.unverified":
    "Oraindik ez da egiaztatu gordetako erregistro hau ziurtagiriaren fitxategiarekin bat datorren.",
  "aeat_certificate.diagnosis.verified":
    "Ziurtagiriaren fitxategia bat dator gordetako instalazio-erregistroarekin.",
  "aeat_certificate.diagnosis.no_saved": "Ez dago instalazio-erregistrorik gordeta.",
  "aeat_certificate.diagnosis.observed": "Behatutakoa",
  "aeat_certificate.diagnosis.cause": "Arrazoia",
  "aeat_certificate.diagnosis.choices": "Aukerak",
  "aeat_certificate.diagnosis.cause_unknown": "Ez da arrazoia zehaztu. Ez da ezer aldatu.",
  "aeat_certificate.diagnosis.http":
    "Egiaztapenean HTTP {status} jaso da. Ez da arrazoia zehaztu. Ez da ezer aldatu.",
  "aeat_certificate.diagnosis.query":
    "Hautatutako ziurtagiriaren fitxategiarekin egindako kontsulta amaitu da ({time}). Ez da ezer instalatu. Horrek ez du bermatzen hurrengo bidalketa ondo joango denik.",
  "aeat_certificate.diagnosis.repair": "Panel honetan ezin da konponketarik egin.",
  "aeat_certificate.diagnosis.intro":
    "Panel hau irekitzean ez zaio ezer bidaltzen AEATri. «Irakurri berriro» aukerak hautatutako fitxategia egiaztatzen du AEATrekin harremanetan jarri gabe. «Egiaztatu» aukerak irakurtzeko soilik den kontsulta bat bidaltzen dio AEATri. Ez du erregistrorik bidaltzen eta ez du ezer instalatzen.",
  "aeat_certificate.diagnosis.busy": "Ziurtagiriaren fitxategia egiaztatzen…",
  "aeat_certificate.diagnosis.unavailable": "Eragiketak huts egin du, saiatu berriro.",
  "aeat_certificate.diagnosis.copy": "Kopiatu behatutako datuak",
  "aeat_certificate.diagnosis.copied": "Datuak kopiatu dira.",
  "aeat_certificate.diagnosis.copy_failed": "Nabigatzaileak ezin izan ditu datuak kopiatu.",
  "aeat_certificate.diagnosis.preproduction": "Aurreprodukzioa",
  "aeat_certificate.diagnosis.production": "Produkzioa",
  "aeat_certificate.diagnosis.no_candidate":
    "Aukeratu ordezko fitxategia eta sartu haren pasahitza. Instalatutako ziurtagiria ez da inoiz haren ordez erabiliko.",
  "aeat_certificate.diagnosis.local-ready":
    "Hautatutako ziurtagiriaren fitxategiak tokiko egiaztapenak gainditu ditu. Ez da kontsultarik bidali sare bidez.",
  "aeat_certificate.diagnosis.local-finding":
    "Tokiko egiaztapenek arazo bat aurkitu dute hautatutako ziurtagiriaren fitxategian.",
  "aeat_certificate.diagnosis.other_taxpayer": "Ziurtagiri hau beste IFZ batena da.",
  "aeat_certificate.diagnosis.name-lookup-failed": "Ezin izan da helmugaren izena ebatzi.",
  "aeat_certificate.diagnosis.connection-refused": "Konexioa ukatu da.",
  "aeat_certificate.diagnosis.deadline-elapsed": "Egiaztatzeko denbora agortu da.",
  "aeat_certificate.diagnosis.connection-closed": "Konexioa itxi da egiaztapena amaitu aurretik.",
  "aeat_certificate.diagnosis.tls-protocol-failed": "Konexio seguruak huts egin du.",
  "aeat_certificate.diagnosis.http-response": "HTTP erantzun bat jaso da.",
  "aeat_certificate.diagnosis.soap-fault": "SOAP bidezko ezespen egituratu bat jaso da.",
  "aeat_certificate.diagnosis.reply-unparseable": "Ezin izan da erantzuna irakurri.",
  "aeat_certificate.diagnosis.reply-too-large": "Erantzunak tamaina-muga gainditu du.",
  "aeat_certificate.diagnosis.cancelled": "Egiaztapena bertan behera utzi da.",
  "aeat_certificate.diagnosis.unknown": "Egiaztapenak ez du emaitza zehatzik eman.",
  "aeat_certificate.title": "AEATren ziurtagiria",
  "aeat_certificate.load_error": "Ezin izan da AEATren ziurtagiria kargatu.",
  "aeat_certificate.help_label": "Laguntza: AEATren ziurtagiria",
  "aeat_certificate.help_guide": "AEATren ziurtagiriaren gida",
  "aeat_certificate.help":
    "Erabili «Egin konexioaren diagnostikoa» ziurtagiriaren fitxategia egiaztatzeko edo AEATri irakurtzeko soilik den kontsulta bat bidaltzeko.",
  "aeat_certificate.issued_to": "Titularra",
  "aeat_certificate.tax_id": "IFZ",
  "aeat_certificate.type": "Mota",
  "aeat_certificate.issued_by": "Jaulkitzailea",
  "aeat_certificate.valid_from": "Balioaldiaren hasiera",
  "aeat_certificate.valid_until": "Balioaldiaren amaiera",
  "aeat_certificate.installed": "Instalazioa",
  "aeat_certificate.last_accepted": "Onartutako azken bidalketa",
  "aeat_certificate.matches": "bat dator enpresarenarekin",
  "aeat_certificate.does_not_match": "ez dator bat enpresarenarekin",
  "aeat_certificate.no_tax_id": "ez da ziurtagirian ageri",
  "aeat_certificate.days_left": "{days} egun falta dira",
  "aeat_certificate.not_accepted_on": "AEATk ez zuen ziurtagiri hau onartu. Data: {date}.",
  "aeat_certificate.expires_tomorrow": "Bihar iraungiko da ({time})",
  "aeat_certificate.expires_today": "Gaur iraungiko da ({time})",
  "aeat_certificate.expired_on": "Iraungita · {date}",
  "aeat_certificate.during_setup": "konfigurazioan",
  "aeat_certificate.not_recorded": "erregistratu gabe",
  "aeat_certificate.none_since_installed": "Bat ere ez instalatu zenetik",
  "aeat_certificate.replace": "Ordeztu ziurtagiria",
  "aeat_certificate.install": "Instalatu ziurtagiria",
  "aeat_certificate.none_installed":
    "Ez dago ziurtagiririk instalatuta. Zerga-erregistroak zain geratuko dira bat instalatu arte.",
  "aeat_certificate.not_filing":
    "Waitron zerbitzari honek ez dio erregistrorik bidaltzen AEATri, eta ez du ziurtagiririk behar.",
  "aeat_certificate.warning_sello":
    "Ziurtagiri hau iraungitzear dago. Iraungitze-data: {date}. Eskatu orain berria FNMTri, zigilu elektroniko berria lortzeko asteak behar izan baitaitezke.",
  "aeat_certificate.warning_representante":
    "Ziurtagiri honen iraungitze-data {date} da. Eskuratu berria FNMTn ordurako.",
  "aeat_certificate.urgent": "Ziurtagiri hau {days} egun barru iraungiko da.",
  "aeat_certificate.urgent_tomorrow": "Ziurtagiri hau bihar iraungiko da ({time}).",
  "aeat_certificate.urgent_today": "Ziurtagiri hau gaur iraungiko da ({time}).",
  "aeat_certificate.urgent_waits":
    "Hortik aurrera, zerga-erregistroak zain geratuko dira ziurtagiri berri bat instalatu arte. Salmentek bere horretan jarraituko dute.",
  "aeat_certificate.expired":
    "Ziurtagiri hau iraungita dago. Iraungitze-data: {date}. Salmentek aurrera jarraitzen dute, baina zerga-erregistroak zain geratuko dira ziurtagiri berri bat instalatu arte.",
  "aeat_certificate.installed_line":
    "Ziurtagiria instalatu da. AEATk ziurtagiri honekin egindako egiaztapenari erantzun dio ({time}). Hurrengo bidalketan ziurtagiri hau erabiliko da.",
  "aeat_certificate.practice.none_installed": "Ez dago ziurtagiririk instalatuta.",
  "aeat_certificate.practice.installed_line":
    "Ziurtagiria instalatu da. AEATk ziurtagiri hau onartu du.",
  "aeat_certificate.practice.not_accepted_on":
    "AEATk ez zuen ziurtagiri hau onartu ({date}). Ez zuen arrazoirik eman.",
  "aeat_certificate.practice.refused_for":
    "AEATk ziurtagiri hau baztertu zuen {taxId} IFZrako ({date}).",
  "aeat_certificate.practice.accepted": "AEATk onartua",
  "aeat_certificate.kind.sello": "Enpresaren zigilu elektronikoa (sello)",
  "aeat_certificate.kind.representante": "Ordezkaria (representante)",
  "aeat_certificate.dialog.title": "Ordeztu AEATren ziurtagiria",
  "aeat_certificate.dialog.intro":
    "Waitronek ziurtagiri berria AEATrekin egiaztatzen du oraingoa ordeztu aurretik. Horrek ez die salmentei eragiten.",
  "aeat_certificate.dialog.file_label": "Ziurtagiriaren fitxategia (.pfx edo .p12)",
  "aeat_certificate.dialog.file_drop": "Jaregin hemen ziurtagiriaren fitxategia",
  "aeat_certificate.dialog.file_choose": "Aukeratu fitxategia",
  "aeat_certificate.dialog.file_replace": "Aukeratu beste fitxategi bat",
  "aeat_certificate.dialog.file_preview": "Ziurtagiriaren fitxategia",
  "aeat_certificate.dialog.passphrase_label": "Ziurtagiriaren pasahitza",
  "aeat_certificate.dialog.show_passphrase": "Erakutsi ziurtagiriaren pasahitza",
  "aeat_certificate.dialog.hide_passphrase": "Ezkutatu ziurtagiriaren pasahitza",
  "aeat_certificate.dialog.passphrase_shown": "Pasahitza ikusgai",
  "aeat_certificate.dialog.passphrase_hidden": "Pasahitza ezkutatuta",
  "aeat_certificate.dialog.cancel": "Utzi",
  "aeat_certificate.dialog.save": "Gorde",
  "aeat_certificate.dialog.busy": "AEATrekin egiaztatzen…",
  "aeat_certificate.refused.too_large": "Fitxategi hau handiegia da ziurtagiria izateko.",
  "aeat_certificate.refused.unavailable":
    "Waitron zerbitzariak ezin izan du ziurtagiri hau egiaztatu.",
  "aeat_certificate.refused.unreadable": "Waitronek ezin du ziurtagiriaren fitxategi hau irakurri.",
  "aeat_certificate.refused.old_encryption": "Fitxategi honek zifratze zaharra erabiltzen du.",
  "aeat_certificate.refused.no_private_key": "Fitxategi honek ez du gako pribaturik.",
  "aeat_certificate.go_live.valid_until": "Balioaldiaren amaiera: {date}",
  "aeat_certificate.go_live.expires_on": "Iraungitze-data: {date} · {days} egun falta dira",
  "aeat_certificate.go_live.after_expiry":
    "Hortik aurrera, salmentek jarraituko dute, baina ez dira Zerga Agentziari bidaliko ziurtagiri berri bat instalatu arte.",
  "aeat_certificate.go_live.not_accepted":
    "Zerga Agentziak ez zuen onartu ({date}). Ez zuen arrazoirik eman.",
  "aeat_certificate.go_live.other_taxpayer": "{nif} IFZrena da, ez {taxId} IFZrena",
  "aeat_certificate.go_live.not_for_tax_id": "Ez du balio {taxId} IFZrako",
  "aeat_certificate.go_live.unusable": "Ziurtagiri hau ezin da erabili",
  "aeat_certificate.go_live.valid_from": "Balioaldiaren hasiera: {date}",
  "aeat_certificate.go_live.new": "Ziurtagiri berria",
  "aeat_certificate.go_live.another": "Erabili beste ziurtagiri bat",
  "aeat_certificate.go_live.needed":
    "Waitron zerbitzariak {name} negozioaren ziurtagiria behar du zure salmentak Zerga Agentziari bidaltzeko.",
  "aeat_certificate.go_live.refused_expired": "Ziurtagiri hau iraungi da.",
  "aeat_certificate.go_live.refused_not_yet_valid": "Ziurtagiri hau oraindik ez da baliozkoa.",
  "aeat_certificate.refused.passphrase_wrong": "Pasahitz honek ez du fitxategia irekitzen.",
  "aeat_certificate.refused.expired": "Ziurtagiri hau iraungita dago. Iraungitze-data: {date}.",
  "aeat_certificate.refused.not_yet_valid":
    "Ziurtagiri honen balioaldia ez da hasi. Hasiera-data {date} da.",
  "aeat_certificate.refused.same": "Ziurtagiri hau instalatuta dago jada.",
  "aeat_certificate.refused.other_taxpayer":
    "Ziurtagiri honen IFZa {nif} da, eta ez {taxpayerNif}.",
  "aeat_certificate.refused.unreachable": "Waitron ezin izan da AEATrekin harremanetan jarri.",
  "aeat_certificate.refused.closed":
    "AEATk konexioa itxi du. Baliteke ziurtagiri hau baztertu izana.",
  "aeat_certificate.refused.not_accepted": "AEATk ez du ziurtagiri hau onartu.",
  "aeat_certificate.refused.aeat_refused":
    "AEATk ziurtagiri hau baztertu du {taxpayerNif} IFZrako ({codigo}).",
  "aeat_certificate.refused.aeat_fault":
    "AEATk errore batekin erantzun du: {faultCode} {faultReason}.",
  "aeat_certificate.refused.aeat_http": "AEATk HTTP {status} errorearekin erantzun du.",
  "aeat_certificate.refused.check_failed": "Eragiketak huts egin du, saiatu berriro.",
  "nav.fiscal_filing": "AEATri bidaltzea",
  "fiscal_filing.title": "AEATri bidaltzea",
  "fiscal_filing.load_error": "Ezin izan da kargatu AEATri egindako bidalketen txostena.",
  "fiscal_filing.read_at": "Azken irakurketa: {time}",
  "fiscal_filing.refresh": "Freskatu",
  "fiscal_filing.export": "Esportatu kasu hauek zure zerga-aholkulariarentzat",
  "fiscal_filing.practice":
    "Praktikako salmentak ez zaizkio inoiz bidaltzen Zerga Agentziari. Txosten honetan onartuta ageri dira.",
  "fiscal_filing.practice_accepted": "Praktika: onartuta ageri da.",
  "fiscal_filing.not_filing":
    "Waitron zerbitzari honek ez dio fakturazio-erregistrorik bidaltzen AEATri.",
  "fiscal_filing.awaiting_certificate": "Ezin da ezer bidali AEATren ziurtagiria instalatu arte.",
  "fiscal_filing.conflict.stopped":
    "Waitron zerbitzari honek fakturak jaulkitzeari utzi dio identitate-gatazka batengatik.",
  "fiscal_filing.conflict.open": "Ireki gatazka konpontzeko orria",
  "fiscal_filing.conflict.reply.fiscal.huella_divergente":
    "AEATk dagoeneko badu {number} fakturaren beste erregistro bat. Horregatik baztertu du Waitron zerbitzari honena.",
  "fiscal_filing.conflict.reply.fiscal.duplicado_anulado":
    "AEATk baliogabetuta dauka {number} faktura. Horregatik baztertu du Waitron zerbitzari honen erregistroa.",
  "fiscal_filing.conflict.lookup":
    "AEATk {state} dauka {number} faktura, eta datuak ez datoz bat Waitron zerbitzari honen erregistroarekin.",
  "fiscal_filing.conflict.lookup_unknown":
    "AEATk badu {number} faktura, eta datuak ez datoz bat Waitron zerbitzari honen erregistroarekin.",
  "fiscal_filing.conflict.state.Correcto": "onartuta",
  "fiscal_filing.conflict.state.AceptadoConErrores": "erroreekin onartuta",
  "fiscal_filing.conflict.state.Anulado": "baliogabetuta",
  "fiscal_filing.conflict.status": "Egoera AEATn",
  "fiscal_filing.conflict.reply_words": "AEATren erantzuna",
  "fiscal_filing.conflict.fingerprint": "AEATren hatz-marka",
  "fiscal_filing.conflict.series":
    "AEATk badu {number} faktura. Waitron zerbitzari honek ez zuen jaulki.",
  "fiscal_filing.conflict.cancelled": "{number} faktura: AEATk baliogabetuta dauka.",
  "fiscal_filing.conflict.no_evidence": "{number} faktura: ez zen gorde AEATren erantzuna.",
  "fiscal_filing.conflict.seen": "Hautemana: {time}",
  "fiscal_filing.progress": "Bidalketen egoera",
  "fiscal_filing.state.pendiente": "Zain",
  "fiscal_filing.state.enviando": "Bidaltzen",
  "fiscal_filing.state.aceptado": "Onartuta",
  "fiscal_filing.state.aceptado_con_errores": "Erroreekin onartuta",
  "fiscal_filing.state.rechazado": "Baztertuta",
  "fiscal_filing.state.retenido": "Alde batera utzita",
  "fiscal_filing.oldest_waiting": "Zain dagoen zaharrena",
  "fiscal_filing.last_accepted": "Onartutako azkena",
  "fiscal_filing.none": "Bat ere ez",
  "fiscal_filing.cases": "Bidalketa-kasuak",
  "fiscal_filing.warnings": "Abisuak",
  "fiscal_filing.warnings.none": "Ez dago abisu irekirik.",
  "fiscal_filing.warnings.bounded":
    "Guztira {total} abisu daude. Berrienak ageri dira ({shown}). Esportatu guztiak ikusteko.",
  "fiscal_filing.warnings.reply": "Bidalitakoarekin bat ez datozen AEATren erantzunak",
  "fiscal_filing.warnings.reply.line":
    "Batera bidalitako {sent} erregistroei AEATk emandako erantzunean lerro kopurua ez zetorren bat ({lines}). Horregatik, Waitronek ez zuen lerro bakar bat ere aplikatu.",
  "fiscal_filing.warnings.reply.seen": "Ikusia: {time}",
  "fiscal_filing.warnings.reply.now":
    "Erantzuna iritsi zenean, Waitronek erregistroak berriro bidaltzeko zain utzi zituen. Bakoitzaren uneko egoera «Xehetasun teknikoak» atalean dago.",
  "fiscal_filing.warnings.reply.csv": "Bidalketaren kodea (CSV)",
  "fiscal_filing.warnings.reply.sent": "Bidalitako erregistroak",
  "fiscal_filing.warnings.reply.lines": "AEATren lerroak",
  "fiscal_filing.warnings.reply.first":
    "Abisu hau ireki zenetik AEATk lehen aldiz emandako lerroak dira. Baliteke geroko erantzun bat desberdina izatea.",
  "fiscal_filing.warnings.record": "Waitronek egiaztatzean abisua eragin duten fakturak",
  "fiscal_filing.warnings.record.totals":
    "{number} fakturaren ({date}) guztizkoak ez datoz bat zerga-lerroekin.",
  "fiscal_filing.warnings.record.flagged":
    "{number} fakturak ({date}) badu AEATk onartzen duen baina ohartarazpena eragin dezakeen zerbait.",
  "fiscal_filing.warnings.record.totals_unknown":
    "Faktura baten guztizkoak ez datoz bat zerga-lerroekin. Erregistroa: {time}.",
  "fiscal_filing.warnings.record.flagged_unknown":
    "Faktura batek badu AEATk onartzen duen baina ohartarazpena eragin dezakeen zerbait. Erregistroa: {time}.",
  "fiscal_filing.warnings.record.fields": "Eremuak eta egiaztapen-kodeak",
  "fiscal_filing.history": "Historian falta daitezkeen datuak",
  "fiscal_filing.history.not_issued":
    "AEATk dituen eta Waitron zerbitzari honek jaulki ez dituen fakturak",
  "fiscal_filing.history.not_issued.line":
    "AEATk badu {number} faktura ({date}). Waitron zerbitzari honek ez zuen jaulki.",
  "fiscal_filing.history.not_issued.system": "Fakturazio-sistema, AEATren arabera",
  "fiscal_filing.history.not_issued.none": "Ez da bat ere aurkitu.",
  "fiscal_filing.history.identity": "Eskualdaketarik gabeko identitate-aldaketak",
  "fiscal_filing.history.identity.line":
    "Fakturazio-identitatea eskualdaketarik gabe aldatu zen: {earlier} → {new}. Waitron zerbitzari honek {earlier} identitatearekin duen azken faktura {number} da. Baliteke {earlier} identitatearekin beste faktura batzuk egotea zerbitzari honetan gorde gabe.",
  "fiscal_filing.history.identity.line_none_held":
    "Fakturazio-identitatea eskualdaketarik gabe aldatu zen: {earlier} → {new}. Waitron zerbitzari honek ez du fakturarik {earlier} identitatearekin. Baliteke {earlier} identitatearekin fakturak egotea zerbitzari honetan gorde gabe.",
  "fiscal_filing.history.identity.invoice": "{number} ({date})",
  "fiscal_filing.history.identity.changed": "Aldaketa: {time}",
  "fiscal_filing.history.identity.none": "Ez da bat ere aurkitu.",
  "fiscal_filing.cases.none": "Ez dago erabakirik behar duen kasurik.",
  "fiscal_filing.case_unavailable": "Bidalketa-kasu hau jada ez dago erabilgarri.",
  "fiscal_filing.cases.bounded": "Azken {shown} kasuak, {total} guztira",
  "fiscal_filing.cases.range": "{from}–{to}, {total} guztira",
  "fiscal_filing.cases.previous": "Aurreko orria",
  "fiscal_filing.cases.next": "Hurrengo orria",
  "fiscal_filing.column.opened": "Irekiera",
  "fiscal_filing.column.invoice": "Faktura",
  "fiscal_filing.column.reason": "Arrazoia",
  "fiscal_filing.column.code": "AEATren kodea",
  "fiscal_filing.view": "Ikusi kasua",
  "fiscal_filing.close": "Itxi",
  "fiscal_filing.put_right.heading": "Zuzendu deskribapena",
  "fiscal_filing.put_right.intro":
    "AEATk erregistro honetako eragiketaren deskribapena baztertu du. Deskribapena berridatzi eta zuzenketa-erregistroa bidaltzean, fakturak zenbaki eta zenbateko berak gordeko ditu.",
  "fiscal_filing.put_right.aeat": "AEATren erantzuna",
  "fiscal_filing.put_right.description": "Eragiketaren deskribapena",
  "fiscal_filing.put_right.description_too_long": "Deskribapenak 500 karaktere baino gehiago ditu.",
  "fiscal_filing.put_right.description_control":
    "Deskribapenak AEATk onartzen ez duen karaktere ikusezin bat du. Baliteke itsatsitako testuarekin batera sartu izana.",
  "fiscal_filing.put_right.send": "Bidali zuzenketa",
  "fiscal_filing.put_right.stop": "Gelditu",
  "fiscal_filing.put_right.sign_in": "Hasi saioa administratzaile gisa hau zuzentzeko",
  "fiscal_filing.put_right.resend.confirm":
    "Waitronek berriro bidaliko dio AEATri {number} ({date}), zenbaki, data eta zenbateko berberekin.",
  "fiscal_filing.put_right.resend.send": "Bidali berriro",
  "fiscal_filing.again.line": "AEATren {code} kodearekin baztertutako {count} faktura",
  "fiscal_filing.again.send": "Bidali {count} berriro",
  "fiscal_filing.again.ask": "{count} faktura berriro bidali nahi dituzu?",
  "fiscal_filing.again.ask_one": "Faktura 1 berriro bidali nahi duzu?",
  "fiscal_filing.again.said": "AEATk {code} kodearekin baztertu ditu",
  "fiscal_filing.again.said_one": "AEATk {code} kodearekin baztertu du",
  "fiscal_filing.again.same": "Zenbaki, data eta zenbateko berberak dituzte.",
  "fiscal_filing.again.same_one": "Zenbaki, data eta zenbateko berberak ditu.",
  "fiscal_filing.again.may": "AEATk berriro bazter ditzake, arrazoiak hor jarraitzen badu.",
  "fiscal_filing.again.may_one": "AEATk berriro bazter dezake, arrazoiak hor jarraitzen badu.",
  "fiscal_filing.again.preparing": "Prestatzen: {done}/{total}…",
  "fiscal_filing.again.left": "{total} fakturetatik {left} ez dira berriro bidali.",
  "fiscal_filing.again.left_one": "{total} fakturetatik 1 ez da berriro bidali.",
  "fiscal_filing.again.done": "{count} faktura berriro bidaliko zaizkio AEATri.",
  "fiscal_filing.again.done_one": "Faktura 1 berriro bidaliko zaio AEATri.",
  "fiscal_filing.again.gone":
    "Faktura hauek dagoeneko berriro bidali dira edo aldatu egin dira. Ez da beste ezer bidali.",
  "fiscal_filing.put_right.replace.heading": "Zuzendu",
  "fiscal_filing.put_right.replace.intro":
    "AEATk faktura sinplifikatu hau baztertu du etorkizuneko data zuelako. Salmenta benetan noiz egin zen adieraztean, Waitronek ordezko tiket zuzentzaile bat jaulkiko du.",
  "fiscal_filing.put_right.replace.intro_full":
    "AEATk faktura oso hau baztertu du etorkizuneko data zuelako. Salmenta benetan noiz egin zen adieraztean, Waitronek ordezko faktura zuzentzaile bat jaulkiko du bezero beraren izenean.",
  "fiscal_filing.put_right.replace.intro_correction":
    "AEATk zuzenketa hau baztertu du etorkizuneko data zuelako.",
  "fiscal_filing.put_right.replace.confirm_correction":
    "Waitronek berriro jaulkiko du {number} zuzenketa ({date}), gaurko datarekin ({today}).",
  "fiscal_filing.put_right.replace.day": "Salmenta benetan egin zen eguna",
  "fiscal_filing.put_right.replace.day_after_today":
    "Salmenta-eguna ezin da gaur baino geroagokoa izan.",
  "fiscal_filing.put_right.replace.day_after_invoice":
    "Egunak ezin du fakturaren data ({date}) baino geroagokoa izan.",
  "fiscal_filing.put_right.replace.confirm":
    "Waitronek tiket zuzentzaile bat jaulkiko du {number} fakturaren ordez (data: {date}, guztira: {total}). Tiketaren data: {today}.",
  "fiscal_filing.put_right.replace.confirm_full":
    "Waitronek faktura zuzentzaile bat jaulkiko du {number} fakturaren ordez (data: {date}, guztira: {total}). Faktura berriaren data: {today}.",
  "fiscal_filing.put_right.replace.undated":
    "Waitron zerbitzariak ezin dio orain datarik jarri ordezko tiketari. Ezin da ezer bidali.",
  "fiscal_filing.put_right.replace.undated_full":
    "Waitron zerbitzariak ezin dio orain datarik jarri ordezko fakturari. Ezin da ezer bidali.",
  "fiscal_filing.put_right.replace.order": "Baztertutako faktura bere horretan geratuko da.",
  "fiscal_filing.put_right.replace.order_correction":
    "Baztertutako zuzenketa bere horretan geratuko da.",
  "fiscal_filing.put_right.replace.day_differs":
    "Waitron zerbitzariaren data ({server}) eta gailu honen erlojuaren araberako lokalaren data ({device}) ez datoz bat.",
  "fiscal_filing.put_right.replace.send": "Bidali ordezko tiketa",
  "fiscal_filing.put_right.replace.send_full": "Bidali ordezko faktura",
  "fiscal_filing.put_right.replace.issued":
    "Ordezko tiketa jaulki da. Inprimatzeko, ireki salmenta-puntuko terminal batean, «Kontuak» atalean.",
  "fiscal_filing.put_right.replace.issued_emailed":
    "Ordezko tiketa jaulki da. Bezeroari posta elektronikoz bidaltzen ari zaio.",
  "fiscal_filing.put_right.replace.issued_emailed_full":
    "Ordezko faktura jaulki da. Bezeroari posta elektronikoz bidaltzen ari zaio.",
  "fiscal_filing.put_right.replace.issued_printed":
    "Ordezko tiketa jaulki eta inprimagailura bidali da.",
  "fiscal_filing.put_right.replace.issued_printed_full":
    "Ordezko faktura jaulki eta inprimagailura bidali da.",
  "fiscal_filing.put_right.replace.issued_not_emailed":
    "Ordezko faktura jaulki da, baina ez da inprimatu, ezta posta elektronikoz bidali ere. Inprimatzeko edo posta elektronikoz bidaltzeko, ireki salmenta-puntuko terminal batean, «Kontuak» atalean.",
  "fiscal_filing.put_right.none.not-yet":
    "Waitronek oraindik ezin du kasu hau zuzendu. Kasuak irekita jarraitzen du.",
  "fiscal_filing.put_right.none.full-invoice":
    "Waitronek oraindik ezin du kasu hau zuzendu. Faktura osoa zuzentzeko faktura zuzentzaile bat behar da, eta Waitronek oraindik ezin du jaulki.",
  "fiscal_filing.put_right.none.voided":
    "Faktura hau Waitronen baliogabetu zen eta AEATk ez du inoiz izan. Ez dago zer bidali edo zuzendu. Kasuak irekita jarraitzen du.",
  "fiscal_filing.put_right.none.set-aside":
    "AEATk ez du inoiz izan erregistro honek baliogabetzen duen faktura. Ez dago zer bidali edo zuzendu. Kasuak irekita jarraitzen du.",
  "fiscal_filing.put_right.none.credit":
    "Abonu honek {receipt} tiketa baliogabetu zuen {invoice} faktura oso bihurtzean. Waitronek ez du jaso Zerga Agentziak bi agiriak dituela dioen baieztapenik.",
  "fiscal_filing.put_right.none.credit_unnamed":
    "Abonu honek tiket bat baliogabetu zuen faktura oso bihurtzean. Waitronek ez du jaso Zerga Agentziak bi agiriak dituela dioen baieztapenik.",
  "fiscal_filing.put_right.none.reissued":
    "Zerga Agentziak baztertu egin du {receipt} tiketetik sortutako {invoice} faktura osoa. Waitronek ezin du zuzendu.",
  "fiscal_filing.refused.signed_out": "Ez duzu saioa hasi.",
  "fiscal_filing.refused.admin": "Administratzaile batek bakarrik zuzen dezake hau.",
  "fiscal_filing.refused.fresh_sign_in":
    "Denbora gehiegi igaro da saioa hasi zenuenetik. Ez da ezer bidali.",
  "fiscal_filing.refused.clock_unconfirmed":
    "Waitron zerbitzaria bere ordua baieztatzeko zain dago.",
  "fiscal_filing.refused.clock_unusable":
    "Waitron zerbitzariaren ordua okerra da. Ez da ezer bidali.",
  "fiscal_filing.refused.time_zone":
    "Waitron zerbitzariak ezin izan du lokalaren ordu-eremua egiaztatu. Ez da ezer bidali.",
  "fiscal_filing.refused.zone_missing": "Lokalak ez du ordu-eremurik ezarrita. Ez da ezer bidali.",
  "fiscal_filing.refused.zone_invalid":
    "Waitron zerbitzariak ez du ezagutzen lokalerako gordetako ordu-eremua. Ez da ezer bidali.",
  "fiscal_filing.refused.zone_restart":
    "Waitron zerbitzaria berrabiarazi behar da gordetako ordu-eremua erabiltzeko. Ez da ezer bidali.",
  "fiscal_filing.refused.zone_unchecked":
    "Waitron zerbitzariak oraindik ez du lokalaren ordu-eremua egiaztatu. Ez da ezer bidali.",
  "fiscal_filing.refused.zone_box":
    "Waitron zerbitzari hau ez dago lokalaren zerbitzarien zerrendan. Ez da ezer bidali.",
  "fiscal_filing.refused.set_zone": "Ezarri ordu-eremua",
  "fiscal_filing.refused.not_main":
    "Waitron zerbitzari honek jada ez ditu lokalaren fakturak aurkezten.",
  "fiscal_filing.refused.changed":
    "Kasu hau dagoeneko zuzendu da, aldatu egin da edo dagokion faktura Waitronen baliogabetu da. Ez da beste ezer bidali.",
  "fiscal_filing.refused.not_sent":
    "Waitronek ezin izan du eskaera hau onartu. Ez da ezer bidali. Waitronen akatsa da. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.disk_full":
    "Waitron zerbitzariaren diskoa beteta dago. Ez da ezer bidali.",
  "fiscal_filing.refused.record_invalid":
    "Waitronek sortutako erregistroak ez du Waitronen egiaztapena gainditu. Ez da ezer bidali. Waitronen akatsa da. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.fingerprint":
    "Waitron zerbitzariko fakturazio-erregistroen hatz-marka egiaztatzeak huts egin du. Ez da ezer bidali. Waitronen akatsa da. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.try_again":
    "Oraingoan Waitron zerbitzariak ezin izan du erregistro berria fakturazio-erregistroei gehitu. Ez da ezer bidali.",
  "fiscal_filing.refused.setup":
    "Waitron zerbitzariak arazo bat aurkitu du bere fakturazio-konfigurazioan. Ez da ezer bidali. Waitronen akatsa da. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.operation_date":
    "Waitron zerbitzariak egun hau ukatu du. Ezin da izan gaur baino geroagokoa, fakturaren data baino geroagokoa edo duela hogei urte baino lehenagokoa.",
  "fiscal_filing.refused.replacement_not_first":
    "Faktura hau dagoeneko ordezkatu da. Ez da ezer bidali. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.bill_reopened":
    "Faktura honen kontua berriro irekita dago. Ez da ezer bidali. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.correction_unsupported":
    "AEATk badu faktura honen beste erregistro bat, edo oraindik jaso dezake. Ordezko bat jaulkiz gero, baliteke salmenta bitan zenbatzea. Ez da ezer bidali eta hemen ezin da ezer egin. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.corrects_a_correction":
    "Erregistro honetako salmentak beste bat zuzentzen du dagoeneko, eta ordezkoak bakarrik zuzen daitezke berriro. Ez da ezer bidali eta hemen ezin da ezer egin. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.no_corrective_series":
    "Waitronek ezin izan du tiket zuzentzailea jaulki. Ez da ezer bidali. Waitronen akatsa da. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.no_full_corrective_series":
    "Waitronek ezin izan du faktura zuzentzailea jaulki. Ez da ezer bidali. Waitronen akatsa da. Kasuak irekita jarraitzen du.",
  "fiscal_filing.refused.correction_breakdown":
    "Tiket zuzentzailearen zerga-oinarriak eta BEZa tasa bakoitzeko batuta, batura ez dator bat tiketaren guztizkoarekin. Ez da ezer bidali.",
  "fiscal_filing.refused.taxpayer_domicile":
    "Enpresak ez du zerga-helbiderik, eta faktura osoan agertu behar du. Ez da ezer bidali. Faktura helbidearekin jaulki zen, beraz, Waitronen akatsa da. Kasuak irekita jarraitzen du.",
  "fiscal_filing.cause.fiscal.registro_rechazado": "Baztertua",
  "fiscal_filing.cause.fiscal.aceptado_con_errores": "Erroreekin onartua",
  "fiscal_filing.cause.fiscal.anulacion_retenida": "Baliogabetzea alde batera utzita",
  "fiscal_filing.cause.fiscal.huella_divergente": "AEATk beste erregistro bat du",
  "fiscal_filing.cause.fiscal.duplicado_anulado": "AEATn baliogabetua",
  "fiscal_filing.now.fiscal.registro_rechazado": "Ondorengo erregistroak bidaltzen jarraitzen da.",
  "fiscal_filing.now.fiscal.aceptado_con_errores":
    "AEATk erregistro hau gorde eta onartutzat jo du, goian adierazitako errorearekin.",
  "fiscal_filing.now.fiscal.anulacion_retenida":
    "Baliogabetze hau ez da bidaliko, AEATk baztertu egin zuelako baliogabetzen duen faktura.",
  "fiscal_filing.now.fiscal.huella_divergente":
    "Erregistro hau baztertu da eta ez da berriro bidaliko.",
  "fiscal_filing.now.fiscal.duplicado_anulado":
    "AEATn faktura hau baliogabetuta dago. Horregatik, erregistro hau baztertu da eta ez da berriro bidaliko.",
  "fiscal_filing.now.lookup":
    "Faktura AEATn kontsultatzean aurkitu da. Kontsultak ez du aldatzen erregistro hau bidaltzeko modua.",
  "fiscal_filing.now.stopped":
    "Gatazkak dirauen bitartean, Waitron zerbitzari honek ez du fakturarik jaulkitzen.",
  "fiscal_filing.detail.invoice": "Faktura",
  "fiscal_filing.detail.issuer": "Jaulkitzailearen IFZ",
  "fiscal_filing.detail.kind": "Zer da?",
  "fiscal_filing.kind.F1": "Bezeroa identifikatzen duen faktura osoa.",
  "fiscal_filing.kind.F2": "Faktura sinplifikatua, hau da, bezeroa identifikatzen ez duen tiketa.",
  "fiscal_filing.kind.F3": "Aurreko faktura sinplifikatuak ordezkatzen dituen faktura osoa.",
  "fiscal_filing.kind.R5": "Aurreko tiket bat zuzentzen duen tiket zuzentzailea.",
  "fiscal_filing.kind.corrective": "Aurreko faktura oso bat zuzentzen duen faktura zuzentzailea.",
  "fiscal_filing.kind.anulacion": "Aurreko faktura baten baliogabetzea.",
  "fiscal_filing.kind.other": "Faktura baten erregistroa.",
  "fiscal_filing.detail.state": "Egoera",
  "fiscal_filing.record_state.pendiente": "AEATri bidaltzeko zain.",
  "fiscal_filing.record_state.enviando": "Une honetan AEATri bidaltzen ari zaio.",
  "fiscal_filing.record_state.aceptado": "AEATk onartu du.",
  "fiscal_filing.record_state.aceptado_con_errores": "AEATk onartu du eta errore bat adierazi du.",
  "fiscal_filing.record_state.rechazado": "AEATk baztertu du.",
  "fiscal_filing.record_state.retenido": "Alde batera utzi da. Ez da bidaliko.",
  "fiscal_filing.detail.recorded": "Erregistratuta",
  "fiscal_filing.technical": "Xehetasun teknikoak",
  "fiscal_filing.detail.record_code": "Erregistro mota (AEATren kodea)",
  "fiscal_filing.detail.invoice_code": "Faktura mota (AEATren kodea)",
  "fiscal_filing.detail.then_code": "AEATren kodea kasua ireki zenean",
  "fiscal_filing.detail.latest_code": "AEATren azken kodea",
  "fiscal_filing.detail.total": "Guztira",
  "fiscal_filing.detail.total_value": "{total}, BEZa barne ({tax})",
  "fiscal_filing.detail.generated": "Sortuta",
  "fiscal_filing.detail.installation": "Instalazioa",
  "fiscal_filing.detail.fingerprint": "Hatz-marka",
  "fiscal_filing.detail.previous": "Aurreko hatz-marka",
  "fiscal_filing.detail.then": "AEATren erantzuna kasua ireki zenean",
  "fiscal_filing.detail.latest": "AEATren azken erantzuna",
  "fiscal_filing.detail.sent": "Bidalita: {time}",
  "fiscal_filing.detail.observations": "AEATk faktura honi buruz esandakoa",
  "fiscal_filing.detail.observation": "{attempt}. saiakera, {time}: {state} {code} {description}",
  "fiscal_filing.detail.lookup": "Kontsulta, {time}. Egoera AEATn: {state}",
  "fiscal_filing.detail.theirs": "AEATren hatz-marka: {fingerprint}",
  "fiscal_filing.detail.ours": "Waitron zerbitzari honen hatz-marka: {fingerprint}",
  "fiscal_filing.detail.now": "Zer gertatuko da orain?",
};
