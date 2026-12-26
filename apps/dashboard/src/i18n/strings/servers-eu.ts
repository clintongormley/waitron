import { RESET_BOX } from "@waitron/shared";
import { basqueSignInAndShell } from "./sign-in-shell-eu.js";

export const basqueServers = {
  "servers.title": basqueSignInAndShell["nav.servers"],
  "servers.hand_over": "Eskualdatu lokala",
  "servers.switch_label": "Inprimatu QR kodea",
  "servers.switch_label_title": "{name} · QR kodea",
  "servers.switch_label_qr_alt":
    "Zerbitzari honen larrialdiko eskualdatze-orria irekitzeko QR kodea",
  "servers.switch_label_words":
    "Zerbitzari nagusiak huts egiten badu, eskaneatu kode hau lokaleko sarera konektatutako terminal edo mugikor batekin",
  "servers.handover_intro":
    "Zerbitzari honetan salmentak eten egingo dira azken kopia transferitu bitartean. Ordezko zerbitzarian, hasi berriro saioa, berretsi datuak eta jarri lokala martxan. Erregistratutako ordainketak kopian geratuko dira. Mantendu bi zerbitzariak konektatuta.",
  "servers.handover_no_password":
    "Kontu honek ez du ordezko zerbitzarian saioa hasteko behar den pasahitza.",
  "servers.handover_password":
    "Ordezko zerbitzarian administratzailearen pasahitza eta, autentifikazio-aplikazioa konfiguratuta baduzu, aplikazioaren uneko kodea beharko dituzu. Sarbide-gakoekin eta berreskuratze-kodeekin ezin da eskualdatzea osatu.",
  "servers.handover_reconnect": "Ezin izan da eskualdatzea nola doan ikusi.",
  "servers.handover_check": "Egiaztatu nola doan",
  ...RESET_BOX.eu,
  "servers.handover_sent":
    "Eskaera bidali da. Leiho hau ixteak ez du eskaera bertan behera uzten. Egiaztatu nola doan beste eskualdatze bat hasi aurretik.",
  "servers.server": "Zerbitzaria",
  "servers.actions": "Ekintzak",
  "servers.loading": "Zerbitzariak kargatzen…",
  "servers.load_failed": "Ezin izan dira zerbitzariak kargatu.",
  "servers.empty": "Zerbitzari honek ez du lokaleko zerbitzarien zerrendarik.",
  "servers.joins_heading": "Bat egiteko eskaerak",
  "servers.join_asking": "{address} helbideko zerbitzari batek bat egin nahi du",
  "servers.join_started_again":
    "Zerbitzari hau berrabiarazi egin da. Alderatu orain erakusten duen kodea soilik.",
  "servers.join_check": "Egiaztatu",
  "servers.join_check_again": "Egiaztatu berriro",
  "servers.join_dismiss": "Baztertu",
  "servers.join_dialog_title": "Gehitu zerbitzari hau ordezko gisa",
  "servers.join_checking": "Eskaera egiaztatzen…",
  "servers.join_match_prompt": "Zerbitzari berriak kode hau erakusten du?",
  "servers.join_no": "Ez",
  "servers.join_add": "Gehitu ordezko gisa",
  "servers.join_waiting": "Orain hautatu «Egin bat» zerbitzari berrian.",
  "servers.join_approved":
    "Gehitu da. Zerbitzari berriak bat egiteko prozesua amaituko du horretarako orria irekita dagoen bitartean.",
  "servers.join_recovery_key_missing":
    "Zerbitzari honek ez du ordezko zerbitzariak behar duen segurtasun-kopien gakoa.",
  "servers.join_module_config_invalid":
    "Ezin izan dira modulu baten ezarpenak irakurri zerbitzari honetan. Ez da zerbitzari berrirako kopiarik prestatu eta ez da ezer bidali.",
  "servers.no_address": "Helbiderik gabe",
  "servers.not_primary":
    "Zerbitzari nagusiak soilik ken ditzake zerbitzariak lokaletik edo zerrendatik.",
  "servers.this_server": "Zerbitzari hau",
  "servers.standing.primary": "Zerbitzari nagusia",
  "servers.standing.standby": "Ordezko zerbitzaria",
  "servers.standing.sell_only": "Ordezkatuta, salmentarik gabe",
  "servers.replaced_note": "Utzi piztuta fakturazio-erregistroak eta lanorduak itzuli bitartean.",
  "servers.standing.removed": "Kenduta",
  "servers.remove": "Kendu lokaletik",
  "servers.remove_title": "Zerbitzari hau lokaletik kendu nahi duzu?",
  "servers.remove_explanation":
    "Zerbitzari hau lokaletik kenduko da. Zerbitzariaren beraren datuak eta ezarpenak bere horretan geratuko dira.",
  "servers.declare_explanation":
    "Berretsi ordezko zerbitzari hau itzalita dagoela eta oraintxe inor ez dela ari lokala segurtasun-kopia batetik leheneratzen edo beste zerbitzari batera aldatzen.",
  "servers.declare_switched_off": "Ordezko zerbitzari hau itzalita dago",
  "servers.declare_no_recovery":
    "Oraintxe inor ez da ari lokala segurtasun-kopia batetik leheneratzen edo beste zerbitzari batera aldatzen",
  "servers.remove_former_title": "Zerbitzari hau lokaletik kendu nahi duzu?",
  "servers.reset_warning":
    "Aurreko zerbitzari nagusiak oraindik ez ditu fakturazio-erregistroak eta lanorduak itzuli. Bere datuekin berriz piztuz gero, honekin batera sal lezake. Berriro funtzionatzen badu, ezabatu datuak eta ez hautatu inoiz «Jarraitu zerbitzari nagusi gisa» bertan.",
  "servers.reset_statement":
    "Aurreko zerbitzari nagusiaren datuak ezabatu dira edo zerbitzaria ez da inoiz berriro piztuko",
  "servers.return_waiting":
    "Aurreko zerbitzari nagusiak fakturazio-erregistroak eta lanorduak itzultzeko zain",
  "servers.abandon": "Ez da itzuliko",
  "servers.abandon_title":
    "Aurreko zerbitzari nagusiaren fakturazio-erregistroen eta lanorduen zain egoteari utzi nahi diozu?",
  "servers.abandon_explanation":
    "Hautatu aukera hau aurreko zerbitzari nagusia bere datuekin berriro piztuko ez bada soilik, adibidez datuak ezabatu direlako. Azken eskualdatzeak ez du haren fakturazio-erregistroen eta lanorduen zain jarraituko. Zerbitzari hau abiarazteko erabilitako kopia egin ondoren aurrekoak erregistratutako datuak bertan bakarrik geratuko dira. Kendu aurretik pizten baduzu, bidali egingo ditu oraindik. Planifikatutako eskualdatze baten ondoren ez dago bidali gabeko daturik, saltzeari utzi ondoren egin baitzen kopia.",
  "servers.abandon_confirm": "Utzi haren fakturazio-erregistroen eta lanorduen zain egoteari",
  "servers.self_reset_export": "Esportatu lehenik ezarpenak hemendik",
  "servers.self_reset_pending": "Berrezartze bat abian da dagoeneko.",
  "servers.reset_spare": "Ezabatu eta kendu",
  "servers.reset_asked":
    "Ezabatzea eskatu da. Aurreko zerbitzari nagusia piztuta dagoen eta honekin harremanetan jar daitekeen hurrengo aldian, datuak ezabatu eta lokaletik irtengo da. Ondoren ordezko gisa gehi dezakezu berriro. Datuak eskuz ezabatu badituzu, hautatu «Kendu lokaletik».",
  "servers.reset_spare_title":
    "Aurreko zerbitzari nagusiaren datuak ezabatu eta zerbitzaria kendu nahi duzu?",
  "servers.reset_spare_explanation":
    "Datuak ezabatzean, zerbitzari hau lokaletik kenduko da. Ondoren ordezko gisa gehi dezakezu berriro.",
  "servers.reset_download":
    "Baliteke aurreko zerbitzari nagusiak honek ez dituen datuak izatea. Deskargatu {address} helbidetik datuak ezabatu eta zerbitzaria berrerabili aurretik.",
  "servers.reset_download_no_address":
    "Baliteke aurreko zerbitzari nagusiak honek ez dituen datuak izatea. Deskargatu aurreko zerbitzari nagusiaren orritik datuak ezabatu eta zerbitzaria berrerabili aurretik.",
  "servers.reset_download_button": "Deskargatu aurreko zerbitzari nagusiaren datuak",
  "servers.reset_loss_warning":
    "Aurreko zerbitzari nagusiak oraindik ez ditu fakturazio-erregistro eta lanordu guztiak itzuli. Datuak ezabatu aurretik, beste behin saiatuko da horiek bidaltzen. Datu-baseak zerbitzarian bertan gordeko dira aparte eta ez dira gehiago erabiliko.",
  "servers.reset_loss_confirm":
    "Aurreko zerbitzari nagusiaren datuak deskargatu ditut edo onartzen dut itzuli gabeko datuak bertan aparte gordetzea eta gehiago ez erabiltzea.",
  "servers.reset_caution_label": "KONTUZ:",
  "servers.reset_caution_awaiting":
    "Aurreko zerbitzari nagusitik berreskuratutako erregistroak zerbitzari nagusi berrian soilik egongo dira beste segurtasun-kopia bat egin arte.",
  "servers.reset_caution_no_backups":
    "Ez dago segurtasun-kopiarik konfiguratuta. Aurreko zerbitzari nagusitik berreskuratutako erregistroak zerbitzari nagusi berrian soilik egongo dira.",
  "servers.clear": "Kendu zerrendatik",
  "servers.clear_title": "Lokaletik kendutako zerbitzari hau zerrendatik kendu nahi duzu?",
  "servers.clear_explanation":
    "Zerrendatik kenduta, haren tokia libre geratuko da. Identitate berarekin itzultzen saiatzen bada, zerbitzari nagusi honek ez du onartuko. Berriro erabiltzeko, berrezarri eta gehitu ordezko zerbitzari berri gisa.",
};
