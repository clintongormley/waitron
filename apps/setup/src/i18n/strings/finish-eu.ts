import {
  PACK_DOWNLOADED,
  PACK_WARNING,
  PACK_KEY_LABEL,
  SETUP_PACK_LEAD,
} from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { DASHBOARD_NAMES, NEW_TAB_LINK_LABELS } from "@waitron/shared";
import type { finishEn } from "./finish.js";

export const finishEu: Record<keyof typeof finishEn, string> = {
  "mode_pill.demo": "Erakustaldia",
  "mode_pill.prepare": "Prestaketa",
  "mode_pill.live": "Zerbitzuan",
  "mode_pill.not_live": "Prestaketa edo erakustaldia",
  "provisioning.heading": "Waitron zerbitzari hau konfiguratzen",
  "provisioning.setting_up": "{legalName} konfiguratzen",
  "provisioning.keep_open": "Eduki orri hau irekita.",
  "provisioning.busy": "Konfiguratzen…",
  "provisioning.failed_heading": "Konfigurazioa",
  "provisioning.trust_help_link": "Ziurtagiriari eta konexioari buruzko laguntza",
  "provisioning.trust_help_after":
    "fitxa berri batean irekiko da. Sartutako datuak fitxa honetan geratuko dira itxi edo berriro kargatu arte.",
  "provisioning.reset": "Berrezarri Waitron zerbitzari hau",
  "provisioning.retry": "Saiatu berriro",
  "reset.heading": "Berrezarri Waitron zerbitzari hau",
  "reset.heading_resetting": "Waitron zerbitzari hau berrezartzen",
  "reset.explanation":
    "Waitron zerbitzari hau bakarrik berrezarriko da. Erdibidean geratutako bat egiteko prozesuaren aztarnak ezabatu eta zerbitzaria berrabiaraziko da, konfigurazioa hutsetik hasteko. Baliteke zerbitzari nagusiaren zerrendan agertzen jarraitzea.",
  "reset.remove_plain":
    "Zerrenda horretatik kentzeko, ireki Waitron zerbitzari nagusiaren kontrol-panela eta joan Sistema → Waitron zerbitzariak atalera. Ireki zerbitzari honen errenkadako menua eta aukeratu «Kendu lokaletik». Ireki berriro menua eta aukeratu «Kendu zerrendatik». Errenkadan «Kenduta» badio, «Kendu zerrendatik» aukeratzea nahikoa da. Egin hori zerbitzari honek berriro bat egin aurretik. Bestela, bereizten zaila den bigarren errenkada bat gehituko da edo, zerrenda beteta badago, bat egiteko eskaera ukatuko da.",
  "reset.remove_before": "Zerrenda horretatik kentzeko, ireki Waitron zerbitzari nagusiko",
  "reset.servers_link": "Waitron zerbitzariak orria",
  "reset.remove_after":
    "eta, Waitron zerbitzari honen errenkadako menuan, aukeratu «Kendu lokaletik» eta gero «Kendu zerrendatik» (azken hori bakarrik errenkadan «Kenduta» badio). Egin hori zerbitzari honek berriro bat egin aurretik. Bestela, bereizten zaila den bigarren errenkada bat gehituko da edo, zerrenda beteta badago, bat egiteko eskaera ukatuko da.",
  "reset.find_address":
    "Waitron zerbitzari nagusiko «Waitron zerbitzariak» orrian, zerbitzari honen errenkadak helbide hau erakusten du:",
  "reset.back": "Atzera",
  "reset.submit": "Berrezarri Waitron zerbitzari hau",
  "reset.busy": "Berrezartzen…",
  "reset.reload": "Kargatu berriro",
  "done.heading": "Konfigurazioa amaitu da",
  "done.cloud_email_on": "Waitron Cloudek zure mezu elektronikoak bidaltzen ditu.",
  "done.cloud_email_off":
    "Waitron Cloud ez da lokal honetako mezu elektronikoak bidaltzen ari. Konfiguratu zure posta-zerbitzaria mezuak bidaltzeko.",
  "done.cloud_email_link": "Ireki Sistema → Posta elektronikoa",
  "done.cloud_connected.connecting": "Waitron Cloudekin konektatzen…",
  "done.cloud_connected.yes": "Waitron Cloudi konektatuta.",
  "done.cloud_connected.no":
    "Zerbitzari hau ezin izan da Waitron Cloudekin konektatu. Orri honek automatikoki egiaztatuko du berriro.",
  "done.heading_rebuilt": "Zure segurtasun-kopiatik berreraikita",
  "done.heading_restored": "Zure segurtasun-kopiatik leheneratuta",
  "done.restored_open":
    "Baliteke Waitron zerbitzaria prest egotea dagoeneko. Ireki hemen. Baliteke nabigatzaileak berriz abisatzea. Irekitzen ez bada, saiatu berriro minutu batzuk barru.",
  "done.restored_not_found":
    "Orri honek oraindik ez du Waitron zerbitzaria aurkitzen. Ireki hemen. Irekitzen ez bada, egiaztatu piztuta eta sarera konektatuta dagoela.",
  "done.new_tab": NEW_TAB_LINK_LABELS.eu,
  "done.restarting":
    "Waitron zerbitzaria berrabiarazten ari da. Orri honek zerbitzaria bilatzen jarraituko du eta, berriro erabilgarri dagoenean, kontrol-panela eta salmenta-puntua erakutsiko ditu. Eduki orria irekita.",
  "provisioning.slow":
    "Ohi baino gehiago luzatzen ari da. Eduki orri hau irekita, egiaztatzen jarrai dezan.",
  "provisioning.attention":
    "Zerbitzaria berrabiarazi da, baina oraindik ezin du salmentarik egin. Utzi orri hau irekita. Egiaztapena automatikoki errepikatuko da.",
  "done.slow_restart":
    "Ohi baino gehiago luzatzen ari da. Segurtasun-kopia handi bat leheneratzeak hainbat minutu behar izan ditzake. Eduki orri hau irekita, egiaztatzen jarrai dezan.",
  "done.extended_restart":
    "Waitron zerbitzaria ez dago oraindik berriz martxan. Egiaztatu piztuta eta sarera konektatuta dagoela. Ondoren, ireki {address} fitxa berri batean. Orri honek egiaztatzen jarraituko du.",
  "done.needs_attention":
    "Waitron zerbitzaria berriz martxan dago, baina oraindik ezin du salmentarik erregistratu. Orri honek egiaztatzen jarraituko du eta, ahal duenean, kontrol-panela eta salmenta-puntua erakutsiko ditu.",
  "done.ready": "Waitron zerbitzaria prest dago. Ireki hemen:",
  "done.start_failed":
    "Waitron zerbitzaria ez da abiarazi. Ireki beheko «Waitron zerbitzaria» arrazoia eta zer egin dezakezun ikusteko.",
  "done.clock_needed": "Zerbitzaria norbaitek ordua berretsi zain dago aurrera jarraitzeko.",
  "done.waiting_for_clock":
    "Waitron zerbitzariaren ordua berriro berretsi behar duzu. Egiaztatu beheko bi orduak zuzenak direla eta sakatu «Berretsi ordua». Zerbitzariaren ordua okerra bada, sakatu «Gailu hau» gailu honen ordua ezartzeko.",
  "done.clock_confirmed":
    "Ordua berretsi da. Orri honek adieraziko dizu Waitron zerbitzaria prest dagoenean.",
  "done.clock.server_time": "Waitron zerbitzariaren ordua:",
  "done.clock.device_time": "Gailu honen ordua:",
  "done.clock.confirm": "Berretsi ordua",
  "done.clock.this_device": "Gailu hau",
  "done.clock.on_box":
    "Orri hau zerbitzarian bertan dago irekita eta ezin du zerbitzariaren ordua egiaztatu. Ireki orri hau telefono batean, tableta batean edo beste ordenagailu batean.",
  "done.clock.set_refused":
    "Zerbitzariak ezin izan du ordua gailu honetatik ezarri. Egiaztatu bi orduak eta saiatu berriro.",
  "done.clock.key_refused":
    "Zerbitzariak ez du orri honetan gordetako gako nagusia onartu eta ezin da hemen ordua berretsi. Ireki zerbitzariaren helbidea beste fitxa batean eta berretsi ordua han.",
  "done.clock.unanswered":
    "Orri honek ezin izan ditu bi orduak zerbitzaritik eskuratu eta oraindik ezin duzu zerbitzariaren ordua berretsi. Orri honek automatikoki egiaztatuko du berriro.",
  "done.link.till": "Salmenta-puntua",
  "done.link.dashboard": DASHBOARD_NAMES.eu,
  "done.link.server": "Waitron zerbitzaria",
  "done.link.email": "Sarrerako ontzia",
  "done.devices.intro": "Gailuak berriro konektatzeko modua:",
  "done.devices.local":
    "https://waitron.local helbidean irekitako salmenta-puntuko gailuak eta sukaldeko partidetako pantailak berez konektatuko dira berriro.",
  "done.devices.ip":
    "IP helbide batean irekitakoak (adibidez, QR kode bat eskaneatuta) berriro ireki behar dira. Joan Waitron zerbitzari honetako {trust} helbidera, eskaneatu QR kodea eta konfiguratu berriro gailua.",
  "done.devices.print_agent":
    "Waitron zerbitzari honetako inprimatze-agentea berez konektatuko da berriro. Beste ordenagailu bateko agente bati IP helbide bat eman badiozu, aldatu zerbitzariaren helbidea ordenagailu horretako agentearen orrian, 9110 atakan.",
  "done.pack.replace":
    "Idatzi {email} kontuaren pasahitza gako nagusi berri bat eta berreskuratze-pakete berri bat sortzeko.",
  "done.pack.make": "Sortu berreskuratze-paketea",
  "done.pack.invalid": "Pasahitza okerra da",
  "done.pack.sign_out_failed":
    "Ezin izan da saioa amaitu. Baliteke nabigatzaile honetan saioa oraindik irekita egotea. Sakatu «Amaitu saioa» berriro saiatzeko.",
  "done.pack.expired":
    "Zure saioa iraungi da eta ez da berreskuratze-paketea sortu. Idatzi pasahitza berriro.",
  "done.pack.permission": "Kontu honek ez du berreskuratze-paketea sortzeko baimenik.",
  "done.pack.heading": "Berreskuratze-paketea",
  "done.pack.lead": SETUP_PACK_LEAD["eu-ES"],
  "done.pack.warning": PACK_WARNING["eu-ES"],
  "done.pack.downloaded": PACK_DOWNLOADED["eu-ES"],
  "done.pack.key_name": PACK_KEY_LABEL["eu-ES"],
  "done.pack.download": "Deskargatu",
  "done.pack.print": "Inprimatu",
  "done.pack.copy": "Kopiatu",
  "done.pack.copied": "Kopiatu da.",
  "done.pack.copy_failed":
    "Gako nagusi hau ez da kopiatu. Hautatu gako nagusia orri honetan eta kopiatu zeuk.",
  "done.pack.print_failed":
    "Nabigatzaileak berreskuratze-pakete hau inprimatzea blokeatu du. Sakatu «Deskargatu» eta inprimatu fitxategia.",
  "done.pack.continue": "Jarraitu",
  "done.joining.heading": "Waitron zerbitzari hau bat egiten ari da",
  "done.joined.heading": "Waitron zerbitzari honek bat egin du",
  "done.joining.status": "Bat egiten. Minutu batzuk behar izan ditzake.",
  "done.joining.copy_waiting":
    "Bat egiten. Waitron zerbitzari nagusiak jatetxearen datuen kopia bidali zain.",
  "done.joining.copy_restoring":
    "Bat egiten. Jatetxearen datuak Waitron zerbitzari nagusitik kopiatzen. Zerbitzari nagusiak saltzen jarraitzen du.",
  "done.joining.copy_ready":
    "Bat egiten. Kopia osatu da eta Waitron zerbitzari hau berrabiarazten ari da.",
  "done.joining.copy_older":
    "Zerbitzari honen Waitron bertsioa zerbitzari nagusiarena baino zaharragoa da, eta ezin du bat egin. Instalatu hemen zerbitzari nagusiaren Waitron bertsioa eta egin bat berriro.",
  "done.joining.older_heading": "Waitron zerbitzari honek ezin du bat egin",
  "done.joining.older_guide": "Nola instalatu Waitron",
  "done.joining.ended_heading": "Waitron zerbitzari nagusiak zerbitzari hau kendu du",
  "done.joining.ended_status":
    "Norbaitek «Kendu lokaletik» aukeratu du Waitron zerbitzari nagusian jatetxearen datuen lehen kopia iritsi aurretik. Zerbitzari honek itxaroteari utzi dio eta ez da ordezko zerbitzari bihurtuko.",
  "done.joining.ended_help": "Ireki Waitron zerbitzariak orria zerbitzari nagusian.",
  "done.joining.lost_before":
    "Orri honek ezin du jada Waitron zerbitzari honekin konektatu. Bat egiteko berrabiarazi ondoren gertatu ohi da hori. Orduan jatetxearen segurtasun-ziurtagiria erabiltzen du, eta nabigatzaile honek ez du onartu. Ireki zerbitzari nagusiko",
  "done.joining.lost_link": "Waitron zerbitzariak orria",
  "done.joining.lost_after": "Waitron zerbitzari honen egoera ikusteko, zerrendan badago.",
  "done.task.done": "Eginda",
  "done.task.in_progress": "Abian",
  "done.task.ended": "Amaituta",
  "done.task.to_do": "Egiteko",
  "done.task.join": "Egin bat jatetxearekin",
  "done.task.label": "Inprimatu Waitron zerbitzari honen QR kodea",
  "done.task.label_why":
    "Inprimatu QR kodea eta itsatsi Waitron zerbitzari honetan. Zerbitzari nagusiak huts egiten badu, eskaneatu QR kodea lokalaren sarera konektatutako salmenta-puntuko terminal edo mugikor batekin, ordezko zerbitzari hau zerbitzari nagusi bihurtzeko.",
  "done.label.why":
    "Inprimatu QR kodea eta itsatsi Waitron zerbitzari honetan. Jatetxeko zerbitzari bakoitzak berea du. Nagusiak huts egiten badu, eskaneatu ordezko zerbitzari baten QR kodea lokalaren sarera konektatutako salmenta-puntuko terminal edo mugikor batekin, ordezko horretara aldatzeko.",
  "done.label.print": "Inprimatu QR kodea",
  "done.label.words":
    "Waitron zerbitzari nagusiak huts egiten badu, eskaneatu hau lokalaren sarera konektatutako edozein salmenta-puntuko terminal edo mugikorrekin",
  "done.label.qr_alt": "Waitron zerbitzari honen larrialdiko aldaketaren orria irekitzeko QR kodea",
};
