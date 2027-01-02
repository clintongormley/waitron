import type { handoverEn } from "./handover.js";

export const handoverEu: Record<keyof typeof handoverEn, string> = {
  "handover.heading": "Eskualdatu lokala",
  "handover.copy":
    "Waitron zerbitzari nagusitik azken kopia eskuratzen. Eduki bi zerbitzariak konektatuta. Salmentek etenda jarraituko dute berria prest egon arte.",
  "handover.read_failed":
    "Orri honek ezin izan du egiaztatu nola doan eskualdatzea. Saiatu berriro.",
  "handover.wait":
    "Eskualdatzea zain dago, azken urratsa amaitu ez delako. Orri honek automatikoki egiaztatuko du berriro.",
  "handover.check_failed":
    "Zerbitzari nagusitik jasotako kopiak ez ditu egiaztapenak gainditu eta zerbitzari honek ez du lekukoa hartu. Zerbitzari hau automatikoki saiatuko da berriro.",
  "handover.check_help":
    "Egiaztapenek huts egiten jarraitzen badute, irakurri nola aldatu ordezko Waitron zerbitzarira",
  "handover.space":
    "Zerbitzari honek ez du nahikoa leku libre eskualdatzeko eta eskualdatzea zain dago. Orri honek automatikoki egiaztatuko du berriro.",
  "handover.source":
    "Zerbitzari honek ez du baliozko erantzunik jaso zerbitzari nagusitik. Ziurtatu bi zerbitzariak konektatuta daudela eta elkarrekin komunika daitezkeela. Eskualdatzeak automatikoki jarraituko du.",
  "handover.done": "Waitron zerbitzari honek lekukoa hartu du.",
  "handover.restarting": "Lokala hemen abiarazi da. Waitron zerbitzari hau berrabiarazten ari da.",
  "handover.continue": "Jarraitu Waitron zerbitzari honetan",
  "handover.closed":
    "Eskualdatzea zerbitzari honek lekukoa hartu aurretik amaitu da. Lokala ez dago martxan zerbitzari honetan.",
  "handover.sign_in":
    "Hasi saioa administratzaile gisa datuak berresteko eta lokala hemen abiarazteko. Erabili autentifikazio-aplikazioaren kode berri bat.",
  "handover.preparation_mismatch":
    "Eskualdatzea berretsi ondoren aldatu da eta lokala ez da zerbitzari honetan abiarazi. Hasi saioa berriro uneko xehetasunak berresteko.",
  "handover.email": "Administratzailearen helbide elektronikoa",
  "handover.password": "Pasahitza",
  "handover.code": "Autentifikazio-aplikazioaren kodea, konfiguratuta badago",
  "handover.compare": "Jarraitu erlojua egiaztatzera",
  "handover.starting": "Lokala Waitron zerbitzari honetan abiarazten…",
  "handover.try_again": "Saiatu berriro",
  "handover.email_invalid": "Idatzi baliozko helbide elektroniko bat.",
  "handover.zone": "Beheko orduak lokalaren ordu-eremukoak dira.",
  "handover.emergency.sign_in_heading": "Hasi saioa Waitron zerbitzariz aldatzeko",
  "handover.emergency.sign_in": "Administratzaile batek hasi behar du saioa.",
  "handover.emergency.change_email": "Aldatu",
  "handover.emergency.change_email_label": "Aldatu helbide elektronikoa",
  "handover.emergency.sign_in_with": "Saioa hasteko modua",
  "handover.emergency.use_password": "Erabili zure pasahitza",
  "handover.emergency.use_passkey": "Erabili zure sarbide-gakoa",
  "handover.emergency.sign_in_password": "Hasi saioa pasahitzarekin",
  "handover.emergency.passkey_failed":
    "Ezin izan duzu sarbide-gako honekin saioa hasi. Saiatu berriro edo erabili pasahitza.",
  "handover.emergency.passkey_wrong_address":
    "Zure sarbide-gakoak zerbitzari hau {address} helbidean irekita dagoenean bakarrik funtzionatzen du. Ireki orri hau han edo erabili pasahitza.",
  "handover.emergency.passkey_again":
    "Zerbitzari honek jarraitu aurretik, zure sarbide-gakoa berriro egiaztatu behar da. Erabili berriro sarbide-gakoa edo erabili pasahitza.",
  "handover.emergency.passkey_lapsed":
    "Ordezko zerbitzari honetan sarbide-gakoarekin hasitako saioa iraungi da. Hasi saioa berriro.",
  "handover.emergency.held_passkey_refused":
    "Ordezko zerbitzari honetako kopiak ez du zure sarbide-gakoa onartu. Hasi saioa pasahitzarekin.",
  "handover.emergency.copy": "Ordezko Waitron zerbitzari honetan gordetako kopia",
  "handover.emergency.selected_backup": "Hautatutako segurtasun-kopia",
  "handover.emergency.followed": "Waitron zerbitzari nagusiaren azken kopia",
  "handover.emergency.still_catching_up":
    "Baliteke luze jotzea. Jarraitu itxaroten edo sakatu «Erabili ordezko Waitron zerbitzari honetako kopia».",
  "handover.emergency.followed_restarting":
    "Kopia eguneratua ezartzen. Eduki orri hau zabalik Waitron zerbitzaria berrabiarazi arte.",
  "handover.emergency.followed_not_admitted":
    "Zerbitzari nagusiaren azken kopian zerbitzari hau ez da ordezko gisa agertzen eta ezin du kopia hori erabili. Erabili ordezko zerbitzari honetan gordetako kopia edo segurtasun-kopiaren fitxategi bat.",
  "handover.emergency.followed_ahead":
    "Zerbitzari nagusiaren azken kopiak ordezko zerbitzari honek duena baino Waitron bertsio berriagoa behar du. Erabili ordezko zerbitzari honetan gordetako kopia edo segurtasun-kopiaren fitxategi bat.",
  "handover.emergency.followed_failed":
    "Zerbitzari nagusiaren azken kopiak ez ditu ordezko zerbitzari honen egiaztapenak gainditu eta ezin da hemen erabili. Erabili ordezko zerbitzari honetan gordetako kopia edo segurtasun-kopiaren fitxategi bat.",
  "handover.emergency.use_held": "Erabili ordezko Waitron zerbitzari honetako kopia",
  "handover.emergency.held_waiting":
    "Ordezko Waitron zerbitzari hau berrabiarazten ari da. Eduki orri hau zabalik.",
  "handover.emergency.held_joined":
    "Ordezko Waitron zerbitzari hau gehitu zeneko kopia da ({joined}). Ez du datu berriagorik.",
  "handover.emergency.held_undated":
    "Ordezko Waitron zerbitzari hau gehitu zeneko kopia da. Ez du datu berriagorik.",
  "handover.emergency.spare_joined": "Ordezko Waitron zerbitzari hau gehitu zen eguna: {joined}.",
  "handover.emergency.backup_intro":
    "Konektatu segurtasun-kopia duen USB memoria edo diskoa ordezko Waitron zerbitzari honetara eta aukeratu fitxategia. Ordezkoaren kopia ordeztuko du eta zerbitzaria berrabiaraziko da aurrera egin aurretik.",
  "handover.emergency.use_backup": "Erabili kopia hau",
  "handover.emergency.choose_another_file": "Aukeratu beste fitxategi bat",
  "handover.emergency.backup_needs_master_key":
    "Kopia honek data honetako gako nagusia behar du: {name}.",
  "handover.emergency.backup_restarting":
    "Hautatutako segurtasun-kopia ezartzen. Eduki orri hau zabalik Waitron zerbitzaria berrabiarazi arte.",
  "handover.emergency.backup_too_old":
    "Segurtasun-kopia honetan zerbitzari hau ez da uneko zerbitzari nagusiaren ordezko gisa agertzen eta ezin du kopia hau erabili. Aukeratu segurtasun-kopia berriago bat.",
  "handover.emergency.backup_invalid":
    "Ezin izan da segurtasun-kopia hau ireki. Aukeratu beste segurtasun-kopia bat.",
  "handover.emergency.copy_changed":
    "Kopia hau xehetasunak irakurtzen ari zinela aldatu da eta ez da zerbitzariz aldatu. Egiaztatu xehetasun berriak eta jarraitu.",
  "handover.emergency.latest_activity": "Kopia honetako azken salmenta edo eskaera",
  "handover.emergency.no_date": "Kopia honetan ez dago data duen salmentarik edo eskaerarik.",
  "handover.emergency.servers":
    "Ireki aurreko Waitron zerbitzari nagusiko «Waitron zerbitzariak» orria",
  "handover.emergency.sourceSwitchedOff": "Aurreko Waitron zerbitzari nagusia itzalita dago.",
  "handover.emergency.noParallelRecovery":
    "Une honetan beste inor ez da ari lokala Waitron zerbitzari nagusi berri batera aldatzen.",
  "handover.emergency.missingTailAccepted": "Onartzen dut azken jarduera falta daitekeela.",
  "handover.emergency.reason": "Zergatik aldatuko duzu Waitron zerbitzaria?",
  "handover.emergency.reason_long": "Erabili gehienez 500 karaktere.",
  "handover.emergency.continue": "Jarraitu",
  "handover.emergency.declare": "Aldatu Waitron zerbitzari honetara",
  "handover.emergency.leave": "Atzera",
  "handover.emergency.leave_till": "Itzuli salmenta-puntura",
  "handover.emergency.progress": "Ikusi eskualdatzearen egoera",
  "handover.emergency.controlled_link": "Ireki amaitu gabeko eskualdatzea",
  "handover.emergency.code_expired":
    "Baliteke autentifikazio-aplikazioaren kodea iraungi izana. Idatzi beste kode bat eta hasi saioa berriro.",
  "handover.emergency.sign_in_failed":
    "Ezin izan duzu zerbitzari honetan saioa hasi. Egiaztatu helbide elektronikoa, pasahitza eta autentifikazio-aplikazioaren kodea eta saiatu berriro.",
  "handover.emergency.connection":
    "Orri honek ez du konexio segururik erabiltzen eta ezin da hemendik zerbitzari honetara aldatu. Ireki zerbitzari honen orria https:// hasiera duen helbide batean eta saiatu berriro.",
  "handover.emergency.permission":
    "Kontu honek ez du lokala zerbitzari honetan abiarazteko baimenik. Hasi saioa beste kontu batekin.",
  "handover.emergency.throttled":
    "Saioa hasteko saiakera gehiegi egin dira. Itxaron minutu bat eta saiatu berriro.",
  "handover.emergency.source_answered":
    "Aurreko zerbitzari nagusiak erantzuten jarraitzen du eta zerbitzari honek ezin du oraindik lekukoa hartu. Itzali aurreko zerbitzari nagusia eta saiatu berriro.",
  "handover.emergency.controlled":
    "Aurreikusitako eskualdatze bat ez da amaitu eta zerbitzari honek ezin du oraindik lekukoa hartu. Ireki eta amaitu eskualdatze hori lehenik.",
  "handover.emergency.copy_failed":
    "Zerbitzari honek ezin izan du berretsi bere kopia erregistratutako aldaketarekin bat datorrenik eta ez du lekukoa hartu. Baliteke zerbitzari bakoitzak besteak ez dituen datuak izatea.",
  "handover.emergency.copy_unchecked":
    "Kopia honek ez ditu egiaztapenak gainditu eta zerbitzari honek ezin du erabili. Saiatu berriro edo erabili segurtasun-kopiaren fitxategi bat.",
  "handover.emergency.copy_unchecked_only":
    "Kopia honek ez ditu egiaztapenak gainditu eta zerbitzari honek ezin du erabili.",
  "handover.emergency.changed":
    "Lokala edo aldaketa hau aldatu egin da orri honek datuak irakurri ondoren. Urrats hau ez da egin. Kargatu berriro orria uneko egoera ikusteko.",
  "handover.emergency.trust":
    "Zerbitzari honek ezin izan du berretsi aurreko zerbitzari nagusia itzalita dagoenik eta ezin du oraindik lekukoa hartu. Itzali aurreko zerbitzari nagusia, egiaztatu zerbitzari hau lokalaren sarera konektatuta dagoela eta saiatu berriro.",
  "handover.emergency.disk_full": "Waitron zerbitzari honen diskoa beteta dago.",
  "handover.emergency.failed": "Eragiketak huts egin du, saiatu berriro.",
  "handover.emergency.checking_heading": "Waitron zerbitzari nagusia egiaztatzen",
  "handover.emergency.spare_intro":
    "Hau lokalaren ordezko Waitron zerbitzaria da. Lokalaren kopia gordetzen du eta zerbitzari nagusiaren lekua har dezake hark huts egiten badu.",
  "handover.emergency.main_checking": "Waitron zerbitzari nagusiak erantzuten duen egiaztatzen…",
  "handover.emergency.main_answering": "Waitron zerbitzari nagusiak erantzuten du",
  "handover.emergency.main_answering_body":
    "Gailu honi erantzun dio. Ez dago Waitron zerbitzariz aldatu beharrik. Sakatu «Atzera» eta jarraitu lanean.",
  "handover.emergency.still_move": "Hala ere, lokala Waitron zerbitzari honetara aldatu behar dut",
  "handover.emergency.still_move_body":
    "Ireki Waitron zerbitzari nagusiko «Waitron zerbitzariak» orria lokala eskualdatzeko. Matxuratuta badago, itzali eta egiaztatu berriro.",
  "handover.emergency.main_servers":
    "Ireki Waitron zerbitzari nagusiko «Waitron zerbitzariak» orria",
  "handover.emergency.main_check_again": "Egiaztatu berriro",
  "handover.emergency.silent_heading": "Waitron zerbitzari nagusiak ez du erantzuten",
  "handover.emergency.silent_for": "{duration} darama erantzun gabe.",
  "handover.emergency.silent_copy":
    "Ordezko Waitron zerbitzari honek lokalaren kopia gordetzen du eta aurreko zerbitzariaren lekua har dezake.",
  "handover.emergency.before_heading": "Aldatu aurretik",
  "handover.emergency.before_body":
    "Egiaztatu Waitron zerbitzari nagusia entxufatuta dagoela eta sareko kablea konektatuta dagoela. Berriro martxan jartzen bada, erabili berriz zerbitzari nagusi gisa.",
  "handover.emergency.what_heading": "Zer dakar aldaketak?",
  "handover.emergency.what_body":
    "Ordezko Waitron zerbitzari hau izango da nagusi berria. Itzali aurreko zerbitzari nagusia aldaketa egin aurretik. Ezin da atzera egin.",
  "handover.emergency.start": "Hasi aldaketa",
  "handover.emergency.preparing_heading": "Lokala prestatzen",
  "handover.emergency.step_follow":
    "Waitron zerbitzari honek nagusitik jaso dituen aldaketak aplikatzen",
  "handover.emergency.step_check": "Kopia egiaztatzen",
  "handover.emergency.proceed": "Jarraitu",
  "handover.emergency.use_backup_file": "Erabili segurtasun-kopiaren fitxategi bat horren ordez",
  "handover.emergency.keep_open":
    "Eduki orri hau zabalik. Baliteke Waitron zerbitzaria berrabiaraztea. Orriak berez jarraituko du.",
  "handover.emergency.ready_heading": "Aldatzeko prest",
  "handover.emergency.switching_heading": "Ordezko Waitron zerbitzari hau nagusi bihurtzen ari da",
  "handover.emergency.switching_body":
    "Aldaketa erregistratu da, baina ez da amaitu. Hasi saioa amaitzeko.",
  "handover.emergency.switching_to": "Waitron zerbitzari honetara aldatzen",
  "handover.emergency.step_switch":
    "Aldaketa erregistratu da: Waitron zerbitzari honek hartzen du orain lekukoa",
  "handover.emergency.step_clock": "Waitron zerbitzari honen ordua egiaztatzen",
  "handover.emergency.step_clock_internet":
    "Waitron zerbitzariaren erlojua Interneteko orduarekin sinkronizatuta dago",
  "handover.emergency.step_clock_confirmed": "Waitron zerbitzariaren ordua berretsi da",
  "handover.emergency.keep_open_restart":
    "Eduki orri hau zabalik Waitron zerbitzaria berrabiarazi arte.",
  "handover.emergency.done_heading": "Waitron zerbitzari honek kudeatzen du orain lokala",
  "handover.emergency.done_warning": "Ez berrezarri aurreko Waitron zerbitzari nagusia!",
  "handover.emergency.done_old_box":
    "Baliteke aurreko Waitron zerbitzariak honek oraindik behar dituen datuak izatea. Berriro piztean, fakturazio-erregistroak eta lanorduak zerbitzari honetara bidaliko ditu eta gero nagusi izateari utziko dio.",
  "handover.emergency.done_afterwards":
    "Ondoren, «{action}» aukera dezakezu kontrol-paneleko orri honetan: {page}.",
  "handover.emergency.done_action": "Ezabatu eta kendu",
  "handover.emergency.done_servers": "Waitron zerbitzariak orria",
  "handover.emergency.open_till": "Ireki salmenta-puntua",
};
