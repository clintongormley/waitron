import type { handoverEn } from "./handover.js";

export const handoverEu: Record<keyof typeof handoverEn, string> = {
  "handover.heading": "Eskualdatu lokala",
  "handover.loading": "Eskualdatzearen egoera irakurtzen…",
  "handover.copy":
    "Waitron zerbitzari nagusitik azken kopia eskuratzen. Eduki bi zerbitzariak konektatuta. Salmentek etenda jarraituko dute berria prest egon arte.",
  "handover.read_failed": "Ezin izan da eskualdatzearen egoera irakurri.",
  "handover.wait":
    "Azken saiakeran ezin izan da aurrera egin. Orri honek automatikoki egiaztatuko du berriro.",
  "handover.check_failed":
    "Kopiaren egiaztapenak huts egin du. Waitron zerbitzari honek ez du lekukoa hartu. Automatikoki saiatuko da berriro.",
  "handover.check_help":
    "Egiaztapenek huts egiten jarraitzen badute, irakurri nola aldatu ordezko Waitron zerbitzarira",
  "handover.space":
    "Azken saiakeran ez zegoen nahikoa leku Waitron zerbitzari honetan. Orri honek automatikoki egiaztatuko du berriro.",
  "handover.source": "Azken saiakeran ezin izan da eskualdatzearen urrats hau osatu.",
  "handover.done": "Waitron zerbitzari honek lekukoa hartu du.",
  "handover.restarting": "Lokala hemen abiarazi da. Waitron zerbitzari hau berrabiarazten ari da.",
  "handover.continue": "Jarraitu Waitron zerbitzari honetan",
  "handover.closed": "Eskualdatzea Waitron zerbitzari hau aktibatu gabe amaitu da.",
  "handover.sign_in":
    "Hasi saioa administratzaile gisa datuak berresteko eta lokala hemen abiarazteko. Erabili autentifikazio-aplikazioaren kode berri bat.",
  "handover.preparation_mismatch":
    "Prestatutako eskualdatzea jada ez dator bat zure saioarekin edo uneko datuekin.",
  "handover.email": "Administratzailearen helbide elektronikoa",
  "handover.password": "Pasahitza",
  "handover.code": "Autentifikazio-aplikazioaren kodea, konfiguratuta badago",
  "handover.compare": "Jarraitu erlojua egiaztatzera",
  "handover.starting": "Lokala Waitron zerbitzari honetan abiarazten…",
  "handover.try_again": "Saiatu berriro",
  "handover.required": "Bete eremu hau.",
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
  "handover.emergency.passkey_failed": "Ezin izan da saioa hasi zure sarbide-gakoarekin.",
  "handover.emergency.passkey_wrong_address":
    "Ezin dira hemen erabili helbide honetako Waitron zerbitzariaren sarbide-gakoak: {address}.",
  "handover.emergency.passkey_again":
    "Berriro egiaztatu behar da sarbide-gakoarekin hasitako saioa.",
  "handover.emergency.passkey_lapsed":
    "Ordezko Waitron zerbitzarian sarbide-gakoarekin hasi duzun saioa iraungi da.",
  "handover.emergency.held_passkey_refused":
    "Ordezko Waitron zerbitzari honen kopiak ez du zure sarbide-gakoa onartu.",
  "handover.emergency.copy": "Ordezko Waitron zerbitzari honetan gordetako kopia",
  "handover.emergency.selected_backup": "Hautatutako segurtasun-kopia",
  "handover.emergency.followed": "Waitron zerbitzari nagusiaren azken kopia",
  "handover.emergency.still_catching_up":
    "Baliteke luze jotzea. Jarraitu itxaroten, erabili ordezko Waitron zerbitzari honetako kopia edo aukeratu segurtasun-kopia bat.",
  "handover.emergency.followed_restarting":
    "Kopia eguneratua ezartzen. Eduki orri hau zabalik Waitron zerbitzaria berrabiarazi arte.",
  "handover.emergency.followed_not_admitted":
    "Waitron zerbitzari nagusiaren azken kopiak ez du ordezko hau onartzen.",
  "handover.emergency.followed_ahead":
    "Waitron zerbitzari nagusiaren azken kopiak ordezko honek darabilena baino software berriagoa behar du.",
  "handover.emergency.followed_failed":
    "Waitron zerbitzari nagusiaren azken kopiak ez ditu ordezko honen egiaztapenak gainditu.",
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
    "Kopia honek ez du ordezko Waitron zerbitzari hau onartzen oraingo zerbitzari nagusiarekin.",
  "handover.emergency.backup_invalid": "Ezin izan da segurtasun-kopia ireki.",
  "handover.emergency.copy_changed": "Kopia aldatu egin da irakurtzen ari zinela.",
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
  "handover.emergency.code_expired": "Baliteke autentifikazio-aplikazioaren kodea iraungi izana.",
  "handover.emergency.sign_in_failed": "Ezin izan da saio-hasiera berretsi.",
  "handover.emergency.connection":
    "Eragiketa honek konexio zifratua behar du Waitron zerbitzari honen orritik bertatik.",
  "handover.emergency.permission": "Kontu honekin ezin da lokala abiarazi.",
  "handover.emergency.throttled": "Saioa hasteko saiakera gehiegi.",
  "handover.emergency.source_answered": "Aurreko Waitron zerbitzari nagusiak erantzun du.",
  "handover.emergency.controlled": "Eskualdatze kontrolatu bat amaitu gabe dago.",
  "handover.emergency.copy_failed":
    "Ezin izan da kopia hau gordetako aldaketarekin alderatuta egiaztatu. Baliteke Waitron zerbitzari bakoitzak besteak ez dituen datuak izatea.",
  "handover.emergency.copy_unchecked": "Ezin izan da kopia hau egiaztatu.",
  "handover.emergency.copy_unchecked_only": "Ezin izan da kopia hau egiaztatu.",
  "handover.emergency.changed": "Lokala edo eskualdatzea aldatu egin da.",
  "handover.emergency.trust":
    "Ezin izan da aurreko Waitron zerbitzari nagusiaren identitatea edo helbidea egiaztatu.",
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
  "handover.emergency.step_done": "Eginda:",
  "handover.emergency.step_working": "Abian:",
  "handover.emergency.step_waiting": "Hasi gabe:",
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
