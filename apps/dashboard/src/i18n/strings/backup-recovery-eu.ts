import {
  PACK_DOWNLOADED,
  PACK_WARNING,
  PACK_KEY_LABEL,
  SETUP_PACK_LEAD,
} from "@waitron/recovery-pack/src/i18n/pack-words.js";
export const basqueBackupRecovery = {
  "action.decrease": "Txikitu {label}",
  "action.increase": "Handitu {label}",
  "problem_report.title": "Jakinarazi arazo bat",
  "recovery_pack_dialog.heading": "Inprimatu berreskuratze-paketea",
  "recovery_pack_dialog.make": "Inprimatu berreskuratze-paketea",
  "recovery_pack_dialog.limited":
    "Berreskuratze-eskaera gehiegi daude abian edo iritsi berri dira.",
  "recovery_pack_dialog.lost_new_key":
    "Gako nagusi berria ez da nabigatzaile honetara iritsi. Waitron zerbitzariak uneko gakoa mantendu du.",
  "recovery_pack_dialog.not_kept":
    "Waitron zerbitzariak ez du gako nagusi berria onartu eta unekoa mantendu du.",
  "recovery_pack_dialog.disk_host_unavailable":
    "Waitron zerbitzariak ezin izan du diskoa gako nagusi honetarako prestatu, disko-zerbitzua ez zegoelako erabilgarri. Baliteke oraindik bi gako nagusietako edozein behar izatea.",
  "recovery_pack_dialog.disk_host_retry":
    "Waitron zerbitzariak ezin izan du diskoa gako nagusi honetarako prestatu. Baliteke oraindik bi gako nagusietako edozein behar izatea.",
  "recovery_pack_dialog.not_known":
    "Baliteke Waitron zerbitzaria gako nagusi berri hau erabiltzen aritzea. Nabigatzaileak ezin izan du berretsi.",
  "recovery_pack_dialog.lost":
    "Arakatzaile honek ez du berreskuratze-paketea jaso. Sakatu Saiatu berriro beste kopia bat eskatzeko.",
  "recovery_pack_dialog.try_again": "Saiatu berriro",
  "recovery_pack_dialog.stop": "Gelditu",
  "backup_check.heading": "Egiaztatu segurtasun-kopia bat",
  "backup_check.intro": "Ez da ezer leheneratuko.",
  "backup_check.submit": "Egiaztatu segurtasun-kopia",
  "backup_check.working": "Segurtasun-kopia egiaztatzen…",
  "backup_check.success": "Segurtasun-kopia gako nagusiarekin irekitzen da (data: {date}).",
  "backup_check.no_archive": "Oraindik ez dago segurtasun-kopiarik.",
  "backup_check.older_key":
    "Azken segurtasun-kopiak data honetako gako nagusia behar du: {keyName}.",
  "backup_check.secrets": "Ezin izan dira segurtasun-kopiaren datu sekretuak ireki.",
  "backup_check.wrong_key": "Gako nagusi honek ez du segurtasun-kopia ireki.",
  "backup_check.keys": "Gakoak",
  "backup_check.last": "Azken egiaztapena",
  "backup_key_dialog.text":
    "Segurtasun-kopia berriek {number}. gakoa erabiliko dute, Waitron Clouden izan ezik. Kendu dituzun Waitron zerbitzariek ezin izango dituzte irakurri. Kopia zaharrak zure gako nagusiarekin irekiko dira aurrerantzean ere.",
  "backup_key_dialog.done":
    "Segurtasun-kopia berriek dagoeneko {number}. gakoa erabiltzen dute, Waitron Clouden izan ezik.",
  "master_key_refusal.no_master_key": "Lokal honek oraindik ez du gako nagusirik.",
  "backup_key_dialog.saved_not_loaded":
    "Ezarpenak gorde dira, baina Waitron zerbitzariak ezin izan ditu kargatu.",
  "backup_key_dialog.unconfirmed":
    "{number}. gakoa gorde da, baina Waitron zerbitzariak ezin izan du berretsi segurtasun-kopiek hori erabiltzen dutenik.",
  "master_key_dialog.heading": "Gako nagusi berria sortu nahi duzu?",
  "todo.dismissed": "Abisua baztertu da: {name}",
  "todo.title": "Egiteke",
  "todo.tills_title": "Kutxak",
  "todo.pack": "Ez da deskargatu, inprimatu edo kopiatu. Segurtasun-kopiak irekitzeko behar duzu.",
  "todo.pack_action": "Sortu berreskuratze-paketea",
  "todo.tills": "Oraindik ez da kutxarik gehitu.",
  "todo.tills_action": "Gehitu kutxa bat",
  "todo.cards": "Oraindik ezin da txartel-irakurgailurik erabili.",
  "todo.cards_action": "Konektatu hornitzaile bat",
  "todo.stripe": "Txartel-irakurgailuek ez dute funtzionatuko Stripe konektatu arte.",
  "todo.stripe_action": "Konektatu Stripe",
  "todo.email": "Waitron zerbitzariak ezin ditu tiketak posta elektronikoz bidali.",
  "todo.email_action": "Konfiguratu posta elektronikoa",
  "todo.email_unprinted":
    "Waitron zerbitzariak ezin ditu tiketak posta elektronikoz bidali, eta kutxa batek ere ez du tiket-inprimagailurik.",
  "todo.contact":
    "«{department}» sailaren tiketak ezin dira posta elektronikoz bidali, harremanetarako helbide elektronikoa falta delako.",
  "todo.contact_unprinted":
    "«{department}» sailaren tiketak ezin dira posta elektronikoz bidali, harremanetarako helbide elektronikoa falta delako, eta kutxa batek ere ez du tiket-inprimagailurik.",
  "todo.contact_action": "Gehitu harremanetarako helbide elektronikoa",
  "todo.backups": "Ez dago segurtasun-kopiarik Waitron zerbitzari honetatik kanpo.",
  "todo.backups_action": "Konfiguratu segurtasun-kopiak",
  "master_key_dialog.taken":
    "Norbaitek berreskuratze-pakete bat deskargatu, inprimatu edo kopiatu du dagoeneko.",
  "master_key_dialog.text":
    "Egin hau gako nagusia galdu baduzu edo baimenik gabeko norbaitek ikusi ahal izan badu soilik. Aurreko segurtasun-kopiek gako zaharra behar dute oraindik. Gorde pakete zaharra eta aurreko guztiak, gako horietakoren bat behar izan dezaketen kopiak dituzun bitartean. Gako berria behin bakarrik erakutsiko da, berreskuratze-pakete berri batean.",
  "master_key_dialog.make": "Sortu gako nagusi berria",
  "master_key_dialog.stop": "Gelditu",
  "master_key_shown.heading": "Berreskuratze-paketea",
  "master_key_shown.lead": SETUP_PACK_LEAD["eu-ES"],
  "master_key_shown.earlier":
    "Aurreko berreskuratze-pakete bat baduzu, gorde ezazu: aurreko segurtasun-kopiak irekitzen ditu.",
  "master_key_shown.warning": PACK_WARNING["eu-ES"],
  "master_key_shown.downloaded": PACK_DOWNLOADED["eu-ES"],
  "master_key_shown.backup_key_unchanged":
    "Waitron zerbitzariak gako nagusi berria onartu du, baina segurtasun-kopiek kopien gako zaharra erabiltzen dute oraindik.",
  "master_key_shown.key_name": PACK_KEY_LABEL["eu-ES"],
  "master_key_shown.download": "Deskargatu",
  "master_key_shown.print": "Inprimatu",
  "master_key_shown.copy": "Kopiatu",
  "master_key_shown.copied": "Kopiatu da.",
  "master_key_shown.copy_failed":
    "Gako nagusi hau ez da kopiatu. Hautatu gako nagusia orri honetan eta kopiatu zeuk.",
  "master_key_shown.print_failed":
    "Nabigatzaileak berreskuratze-pakete hau inprimatzea blokeatu du. Sakatu «Deskargatu» eta inprimatu fitxategia.",
  "master_key_shown.continue": "Jarraitu",
  "backup_evidence.heading": "Waitron zerbitzariak erregistratutakoa",
  "backup_evidence.happened": "Zer gertatu den",
  "backup_evidence.no_failures":
    "Waitron zerbitzariaren azken abiotik ez da akatsik erregistratu segurtasun-kopien gordetako ezarpenak erabiltzean.",
  "backup_evidence.again_rewritten": "Berriro gertatu da ezarpenak berriz gorde ondoren ({time}).",
  "backup_evidence.again_changed": "Berriro gertatu da gordetako ezarpenak aldatu ondoren.",
  "backup_evidence.written_then": "Irakurritako ezarpenak une honetan gorde ziren: {time}.",
  "backup_evidence.cause.key_version_unknown":
    "Gordetako ezarpenak {n}. gakoarekin zifratu ziren. Waitron zerbitzari honek {m}. gakoa du eta ezin ditu ireki.",
  "backup_evidence.cause.key_version_unknown_two":
    "Gordetako ezarpenak {n}. gakoarekin zifratu ziren. Waitron zerbitzari honek {m}. eta {p}. gakoak ditu eta ezin ditu ireki.",
  "backup_evidence.cause.decrypt_failed":
    "Gordetako ezarpenek Waitron zerbitzari honen {n}. gakoa adierazten dute, baina zenbaki horretako gakoak ez ditu irekitzen. Baliteke gakoa ordezkatu izana, gordetako erregistroa aldatu izana edo beste zerbitzari batetik etortzea. Waitronek ezin du jakin zein den arrazoia.",
  "backup_evidence.cause.decrypt_failed_plain":
    "Irakurritako ezarpenek Waitron zerbitzariak duen gako baten zenbakia adierazten zuten, baina zenbaki horretako gakoak ez zituen ireki. Baliteke gakoa ordezkatu izana, erregistroa aldatu izana edo beste zerbitzari batetik etortzea. Waitronek ezin du jakin zein den arrazoia.",
  "backup_evidence.cause.malformed":
    "Gordetako erregistroa ireki da, baina ez du segurtasun-kopien ezarpenik.",
  "backup_evidence.cause.settings_invalid":
    "Gordetako ezarpenak ireki dira, baina arazo bat dago zati honetan: {part}.",
  "backup_evidence.cause.recovery_key_missing":
    "Gordetako ezarpenak ondo irakurri dira, baina Waitron zerbitzariak ez du segurtasun-kopiak zifratzeko behar den gakoa.",
  "backup_evidence.cause.recovery_key_too_short":
    "Gordetako ezarpenak ondo irakurri dira, baina Waitron zerbitzari honen segurtasun-kopiak zifratzeko gakoak {min} karaktere baino gutxiago ditu.",
  "backup_evidence.cause.unknown":
    "Waitron zerbitzariak ezin izan ditu segurtasun-kopien ezarpenak erabili ({code}). Waitronek ez du akatsari buruzko xehetasun gehiagorik.",
  "backup_evidence.part.not_json": "formatua",
  "backup_evidence.part.fields": "eremuak",
  "backup_evidence.part.revision": "bertsioa",
  "backup_evidence.part.enabled": "aktibazio-egoera",
  "backup_evidence.part.destinations": "helmugen zerrenda",
  "backup_evidence.part.destination": "helmuga",
  "backup_evidence.part.bucket": "edukiontziaren izena",
  "backup_evidence.part.duplicate_id": "helmugak (bik identifikatzaile bera dute)",
  "backup_evidence.part.duplicate_dir": "karpetak (bik karpeta bera adierazten dute)",
  "backup_evidence.part.buckets": "edukiontzien izenak",
  "backup_evidence.part.retention": "kopien kontserbazioa",
  "backup_evidence.part.destinationTimeoutMs": "helmuga baten denbora-muga",
  "backup_evidence.part.schedule": "ordutegia",
  "backup_evidence.part.contents": "edukia",
  "backup_evidence.now_heading": "Orain gordeta dagoen erregistroa",
  "backup_evidence.rewritten":
    "Ezarpenak berriro gorde dira azken akatsaren ondoren. Beheko datuak erregistro berriarenak dira.",
  "backup_evidence.removed": "Huts egin zuen erregistroa ezabatu da eta jada ez dago gordeta.",
  "backup_evidence.absent":
    "Waitron zerbitzari honetan ez dago segurtasun-kopien ezarpenik gordeta.",
  "backup_evidence.written": "Azken idazketa: {time}. Zifratze-gakoa: {n}.",
  "backup_evidence.box_keys": "Waitron zerbitzari honek {m}. gakoa du.",
  "backup_evidence.box_keys_two": "Waitron zerbitzari honek {m}. eta {p}. gakoak ditu.",
  "backup_evidence.cannot_tell":
    "Waitronek ezin du identifikatu ezarpen horiek adierazten zuten karpeta edo biltegia.",
  "backup_evidence.folder": "Karpeta",
  "backup_evidence.look.folder": "Badago eta karpeta bat da.",
  "backup_evidence.look.missing": "Ez dago.",
  "backup_evidence.look.not_a_folder": "Badago, baina ez da karpeta bat.",
  "backup_evidence.look.unknown": "Ezin izan da egiaztatu.",
  "backup_evidence.address": "Helbidea",
  "backup_evidence.region": "Eskualdea",
  "backup_evidence.bucket": "Edukiontziaren izena",
  "backup_evidence.access_key_id": "Sarbide-gakoaren identifikatzailea",
  "backup_evidence.archive_folder": "Artxiboaren karpeta",
  "backup_evidence.key_heading": "Segurtasun-kopiak zifratzeko gakoa",
  "backup_evidence.key.missing":
    "Waitron zerbitzari honek ez du segurtasun-kopiak zifratzeko gakorik.",
  "backup_evidence.key.too_short":
    "Waitron zerbitzari honen segurtasun-kopiak zifratzeko gakoa laburregia da.",
  "backup_evidence.key.usable":
    "Waitron zerbitzari honek baliozko gakoa du segurtasun-kopiak zifratzeko. Hatz-marka: {fingerprint}.",
  "backup_evidence.key.usable_plain":
    "Waitron zerbitzari honek baliozko gakoa du segurtasun-kopiak zifratzeko.",
  "backup_evidence.reads_now":
    "Orain gordetako ezarpenak ondo irakurtzen dira. Segurtasun-kopiek desaktibatuta jarraituko dute ezarpenak berriz gorde, zifratze-gakoa ordezkatu edo Waitron zerbitzaria berrabiarazi arte. Ez da ezer aldatu.",
  "backup_evidence.turn_on":
    "Beheko formularioan helmugak berriro aukeratu eta «{apply}» sakatuz gero, gordetako erregistroa ordezkatuko da.",
  "backup_evidence.turn_on_new":
    "Beheko formularioan helmugak aukeratu eta «{apply}» sakatuz gero, ezarpen berriak gordeko dira.",
  "backup_evidence.choices":
    "«{read_again}» sakatuta, datuak berriro irakurriko dira ezer aldatu edo segurtasun-kopiak aktibatu gabe. «{stop}» sakatuta, panela itxiko da ezer bidali gabe.",
  "backup_evidence.failed": "Ezin izan da Waitron zerbitzariak erregistratutakoa kargatu.",
  "backup_evidence.not_permitted":
    "Kontu honek jada ezin du Waitron zerbitzaria kudeatu. Ezin dira datuak erakutsi. Administratzaile gisa saioa hastean, uneko saioa amaituko da lehenik.",
  "backup_evidence.read_again": "Irakurri berriro",
  "backup_evidence.stop": "Gelditu",
};
