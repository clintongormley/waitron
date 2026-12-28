import type { StringKey } from "../strings.js";
import { catalanServers, valencianServers } from "./servers.js";
import { catalanSignInAndShell } from "./sign-in-shell.js";

type BoxStatusKey = Extract<StringKey, `box_status.${string}` | "clock.on_break">;

const checkThisDevice = "Comprova-ho amb l’hora d’aquest dispositiu";
const checkThisDeviceValencian = "Comprova-ho amb l’hora d’este dispositiu";

export const catalanBoxStatus = {
  "box_status.title": catalanSignInAndShell["nav.box_status"],
  "box_status.network.title": "Xarxa",
  "box_status.network.password_wpa":
    "La contrasenya ha de tenir entre 8 i 63 caràcters ASCII imprimibles (lletres sense accents, xifres, espais i signes de puntuació) o ser una clau hexadecimal de 64 dígits.",
  "box_status.network.password_sae":
    "La contrasenya ha d’ocupar entre 1 i 256 bytes en UTF-8 i no pot contenir caràcters de control.",
  "box_status.network.forget": "Oblida la Wi-Fi desada",
  "box_status.network.forget_question": "Vols oblidar {name}?",
  "box_status.network.forget_what":
    "Elimina aquesta xarxa desada del servidor. Per tornar-la a fer servir, cal cercar-la i tornar a introduir-ne la contrasenya.",
  "box_status.network.stop": catalanServers["servers.handover_stop"],
  "box_status.network.accepted":
    "El servidor ha acceptat la sol·licitud. El resultat pot trigar un parell de minuts a aparèixer aquí.",
  "box_status.network.last_change": "Últim canvi",
  "box_status.network.running": "El canvi està en curs.",
  "box_status.network.join_applied": "S’ha aplicat la Wi-Fi a la configuració activa.",
  "box_status.network.forget_applied": "S’ha eliminat la xarxa de la configuració activa.",
  "box_status.network.join_failed": "El servidor no s’ha pogut connectar a la xarxa.",
  "box_status.network.forget_failed": "El servidor no ha pogut oblidar la xarxa.",
  "box_status.network.password_rejected":
    "La connexió s’ha rebutjat. Pot ser que la contrasenya sigui incorrecta.",
  "box_status.network.not_found": "No s’ha trobat la xarxa.",
  "box_status.network.timed_out": "S’ha esgotat el temps d’espera de la connexió.",
  "box_status.network.copy_pending": "La còpia per a l’arrencada està pendent de comprovar.",
  "box_status.network.copy_current": "La còpia per a l’arrencada està al dia.",
  "box_status.network.copy_absent": "No hi ha cap còpia de la Wi-Fi per a la pròxima arrencada.",
  "box_status.network.copy_failed": "No s’ha pogut fer la còpia per a l’arrencada.",
  "box_status.network.copy_cable": "El servidor indica que s’ha configurat només per cable.",
  "box_status.network.copy_password":
    "No hi havia cap contrasenya vàlida per a la còpia d’arrencada.",
  "box_status.network.copy_security":
    "No es pot copiar la configuració de seguretat d’aquesta xarxa per a l’arrencada.",
  "box_status.network.copy_io": "No s’ha pogut escriure la còpia per a l’arrencada.",
  "box_status.network.copy_unverified":
    "No s’ha pogut comprovar la còpia escrita per a l’arrencada.",
  "box_status.network.copy_unsafe":
    "No s’ha pogut comprovar que es pugui escriure a la unitat d’arrencada o a la ubicació de la còpia.",
  "box_status.network.scan_failed": "No s’han pogut carregar les xarxes Wi‑Fi.",
  "box_status.network.cable": "Connectat per cable",
  "box_status.network.by_wifi": "Connectat a {name} per Wi-Fi",
  "box_status.network.address": "Adreça · {address}",
  "box_status.network.saved_as": "Wi-Fi desada · {name}",
  "box_status.network.after_restart":
    "És possible que el servidor no es connecti a aquesta Wi-Fi després de reiniciar-se.",
  "box_status.network.scan": "Connecta a una Wi-Fi",
  "box_status.network.scan_again": "Torna a cercar",
  "box_status.network.join": "Connecta",
  "box_status.network.password": "Contrasenya de la Wi-Fi",
  "box_status.network.empty": "No s’ha trobat cap xarxa.",
  "box_status.network.unsupported": "Seguretat no admesa",
  "box_status.network.warning":
    "Si canvies la Wi-Fi, aquesta pàgina pot perdre la connexió amb el servidor.",
  "box_status.network.recovery":
    "Si la pàgina perd la connexió amb el servidor, connecta un cable de xarxa o torna a connectar-t’hi des de la pantalla del servidor.",
  "box_status.network.unknown": "No se sap quin ha estat el resultat de la sol·licitud.",
  "box_status.network.disconnected": "Sense connexió",
  "box_status.network.failed": "No s’ha pogut carregar la xarxa.",
  "box_status.network.guide": "Guia de xarxa",
  "box_status.legend":
    "Actualitzat {time} · ambre: requereix atenció, tot continua funcionant · vermell: hi ha alguna cosa que no es pot desar o cobrar",
  "box_status.tabs": "Parts del servidor",
  "box_status.tab.selling": "Vendre",
  "box_status.tab.box": "Servidor",
  "box_status.tab.upgrades": "Actualitzacions",
  "box_status.shutting_down": "Apagant el servidor",
  "box_status.part.sales": "Vendes",
  "box_status.part.tax": "Hisenda",
  "box_status.part.bucket": "Còpia contínua",
  "box_status.part.spare": catalanServers["servers.standing.standby"],
  "box_status.spare.rebuilding": "S’està reconstruint la còpia",
  "box_status.spare.unknown": "No se sap si la còpia està al dia",
  "box_status.spare.behind": "{seconds}\u00a0s de retard",
  "box_status.spare.pending": "Actualització pendent",
  "box_status.spare.last": "Última còpia rebuda · {time}",
  "box_status.spare.switch_copy":
    "Abans de fer el canvi, es posa al dia la còpia del servidor de reserva.",
  "box_status.part.printers": "Impressores",
  "box_status.part.readers": "Lectors de targetes",
  "box_status.part.clock": "Rellotge",
  "box_status.part.disk": "Espai al disc",
  "box_status.part.upgrade": "Versió de Waitron",
  "box_status.upgrades.on": "Activades, entre les {start} i les {end}",
  "box_status.upgrades.off": "Desactivades",
  "box_status.role.spare": "Aquest és el servidor de reserva. No ven.",
  "box_status.role.replaced": "Aquest servidor s’ha substituït. No ven.",
  "box_status.upgrades.spare": "Desactivades mentre hi hagi un servidor de reserva",
  "box_status.upgrades.change": "Canvia",
  "box_status.upgrade_settings.title": "Actualitzacions automàtiques",
  "box_status.upgrade_settings.start": "Hora d’inici",
  "box_status.upgrade_settings.end": "Hora de finalització",
  "box_status.upgrade_settings.automatic": "Permet la instal·lació automàtica",
  "box_status.upgrade_settings.hours_help":
    "Fes servir l’hora del local en format HH:MM. Si deixes les dues hores en blanc, el servidor no instal·la les actualitzacions que rep.",
  "box_status.upgrade_settings.short_window": "Cal un interval d’almenys 60 minuts.",
  "box_status.upgrade_settings.read_failed":
    "No s’ha pogut llegir la configuració de les actualitzacions.",
  "box_status.upgrade_settings.save_unavailable":
    "El servidor no ha pogut confirmar que s’hagin desat els canvis.",
  "box_status.upgrade_settings.save_stale":
    "Algú ha desat una configuració d’actualització diferent.",
  "box_status.upgrade_settings.save_busy": "Ja hi ha un desament en curs.",
  "box_status.upgrade_settings.read_only":
    "En aquest servidor, la configuració de les actualitzacions és de només lectura.",
  "box_status.upgrade.allowed": "Actualització a la versió {version} permesa sense una còpia nova",
  "box_status.upgrade.by": "Permesa per {name}, {time}",
  "box_status.upgrade.allow": "Actualitza sense una còpia nova",
  "box_status.upgrade.question": "Vols actualitzar sense una còpia nova?",
  "box_status.upgrade.wait": "Espera una còpia",
  "box_status.upgrade.confirm": "Permet l’actualització",
  "box_status.upgrade.not_recorded":
    "No s’ha pogut registrar la teva sol·licitud i no s’ha canviat res.",
  "box_status.upgrade.replaced": "La versió {version} ja no s’ofereix.",
  "box_status.upgrade.when":
    "El servidor s’actualitzarà a la versió {version} a la pròxima hora permesa, entre les {start} i les {end}.",
  "box_status.upgrade.risk":
    "Si el servidor s’espatlla durant l’actualització, es poden perdre les vendes posteriors a l’última còpia fora d’aquest servidor.",
  "box_status.upgrade.risk_time":
    "Si el servidor s’espatlla durant l’actualització, es poden perdre les vendes posteriors a l’última còpia fora d’aquest servidor ({time}).",
  "box_status.upgrade.version": "Versió {version}",
  "box_status.upgrade.last": "Última còpia fora d’aquest servidor · {time}",
  "box_status.upgrade.upgraded": "S’ha passat de la versió {fromVersion} a la {toVersion}",
  "box_status.upgrade.rolled_back":
    "S’ha tornat a obrir la versió {fromVersion}. L’oferta era per a la {toVersion}.",
  "box_status.state.ok": "Correcte",
  "box_status.state.attention": "Requereix atenció",
  "box_status.state.stopped": "Hi ha alguna cosa que no es pot desar o cobrar",
  "box_status.sales.ok": "Es registren amb normalitat",
  "box_status.sales.last": "Última venda · {time}",
  "box_status.sales.none": "Encara no hi ha vendes",
  "box_status.sales.clock_waiting":
    "Els cobraments esperen que es confirmi l’hora del servidor. Consulta la fila «Rellotge».",
  "box_status.notice.disk_full": "No es pot desar res: el servidor s’ha quedat sense espai al disc",
  "box_status.notice.clock_unusable":
    "No es poden registrar vendes: l’hora del servidor és incorrecta",
  "box_status.tax.practice": "Les vendes de pràctica no s’envien",
  "box_status.tax.ok": "S’envien amb normalitat",
  "box_status.tax.not_filing": "Aquest servidor no envia registres a Hisenda",
  "box_status.tax.unsent":
    "{count} registres pendents d’enviar · el servidor ho torna a intentar tot sol",
  "box_status.tax.unsent_one":
    "1 registre pendent d’enviar · el servidor ho torna a intentar tot sol",
  "box_status.tax.unsent_held": "{count} registres pendents d’enviar · com a mínim un està aturat",
  "box_status.tax.unsent_held_one": "1 registre pendent d’enviar · està aturat",
  "box_status.tax.last_accepted": "Últim registre acceptat · {time}",
  "box_status.tax.unsent_since": "Pendents d’enviar des de · {time}",
  "box_status.tax.none_accepted": "Encara no se n’ha acceptat cap",
  "box_status.retry": "Torna-ho a provar ara",
  "box_status.retry_help_label": "Què fa «Torna-ho a provar ara»",
  "box_status.retry_help":
    "Torna a intentar l’enviament dels registres pendents després d’un enviament fallit. Pot ser que encara hagin d’esperar abans d’enviar-se. Els registres aturats continuen aturats.",
  "box_status.retry_help_guide": "Més informació sobre com tornar a provar l’enviament",
  "box_status.retried":
    "Es tornarà a provar d’enviar {count} registres tan bon punt Hisenda permeti el proper enviament.",
  "box_status.retried_one":
    "Es tornarà a provar d’enviar 1 registre tan bon punt Hisenda permeti el proper enviament.",
  "box_status.retried_none": "No hi havia cap registre pendent de tornar a enviar.",
  "box_status.retry_awaiting_certificate":
    "No es pot enviar res fins que s’instal·li el certificat d’Hisenda.",
  "box_status.bucket.off": "Sense configurar",
  "box_status.bucket.starting": "Engegant-se",
  "box_status.bucket.ok": "Al dia",
  "box_status.bucket.behind": "{minutes}\u00a0min de retard",
  "box_status.bucket.not_copying": "No s’està fent la còpia",
  "box_status.bucket.last": "Últim enviament confirmat · {time}",
  "box_status.printers.none": "No hi ha impressores configurades",
  "box_status.readers.none": "No hi ha lectors de targetes configurats",
  "box_status.readers.other": "Es cobra amb targeta a {name}",
  "box_status.no_problems": "No s’ha detectat cap problema",
  "box_status.clock.ok": "Correcte",
  "box_status.clock.unknown": "Encara no s’ha comparat amb l’hora d’Hisenda",
  "box_status.clock.compared":
    "Comparat amb l’hora d’Hisenda el dia {time} · {seconds}\u00a0s de diferència",
  "box_status.clock.compared_ahead":
    "Comparat amb l’hora d’Hisenda el dia {time} · el servidor anava {seconds}\u00a0s avançat",
  "box_status.clock.compared_behind":
    "Comparat amb l’hora d’Hisenda el dia {time} · el servidor anava {seconds}\u00a0s endarrerit",
  "box_status.clock.synced": "Sincronitzat per internet",
  "box_status.clock.not_synced": "Sense sincronització per internet",
  "box_status.clock.waiting":
    "El servidor espera que es connectin dispositius i que coincideixin amb la seva hora ({agreed} de 2 fins ara). Mentrestant, no accepta cobraments. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_jumped":
    "L’hora del servidor ha canviat de cop i el servidor no pot comprovar-la per internet. Espera que es connectin dispositius i que coincideixin amb la seva hora ({agreed} de 2 fins ara). Mentrestant, no accepta cobraments. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_future_date":
    "Hisenda ha rebutjat una venda amb data futura. No s’accepten cobraments fins que es comprovi l’hora. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_identity_change":
    "El nou productor del programari necessita una instal·lació fiscal nova, que s’obrirà quan es confirmi l’hora del servidor. Fins aleshores no s’accepten cobraments. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_host_silent":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llegeix no respon. Per això, el servidor espera així cada cop que s’engega.",
  "box_status.clock.waiting_host_silent_jumped":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llegeix no respon. Waitron no pot ajustar el rellotge fins que aquest component respongui.",
  "box_status.clock.confirm": "La data i l’hora són correctes",
  "box_status.clock.confirm_help": `Confirma-ho només si la data i l’hora de dalt coincideixen amb les d’un rellotge fiable. Si no coincideixen, tria «${checkThisDevice}».`,
  "box_status.clock.confirm_help_host_silent": `Confirma-ho només si la data i l’hora de dalt coincideixen amb les d’un rellotge fiable, o tria «${checkThisDevice}» per comparar-les. Si no coincideixen, el servidor no pot corregir el rellotge mentre el component que consulta l’hora d’internet no respon, de manera que els cobraments continuen en espera.`,
  "box_status.clock.confirm_refused_stale":
    "El rellotge del servidor ha canviat durant l’enviament.",
  "box_status.clock.confirm_refused_moved":
    "L’hora del servidor ha canviat des que s’ha mostrat aquí.",
  "box_status.clock.admin.confirmed":
    "L’hora d’aquest dispositiu coincideix. S’ha confirmat l’hora del servidor.",
  "box_status.clock.admin.open": checkThisDevice,
  "box_status.clock.admin.sign_in_hint":
    "Per confirmar o corregir la data i l’hora del servidor cal el permís «Gestiona els servidors». Si tornes a iniciar sessió, abans es tancarà la sessió actual.",
  "box_status.clock.admin.times":
    "El rellotge del servidor marca {box}. Aquest dispositiu marca {device}.",
  "box_status.clock.admin.differ":
    "El servidor no ha pogut comprovar que la diferència amb el rellotge d’aquest dispositiu sigui d’un minut com a màxim.",
  "box_status.clock.admin.differ_host_silent":
    "El servidor no ha pogut comprovar que la diferència amb el rellotge d’aquest dispositiu sigui d’un minut com a màxim. No es pot corregir l’hora fins que respongui el component que consulta l’hora d’internet. Els cobraments continuen en espera.",
  "box_status.clock.admin.set.question":
    "El rellotge del servidor marca {box}. El teu dispositiu marca {device}. Vols fer servir l’hora del teu dispositiu?",
  "box_status.clock.admin.set.confirm": "Fes servir aquesta hora",
  "box_status.clock.admin.set.done": "S’ha posat en hora el rellotge del servidor.",
  "box_status.clock.admin.set.sign_in_again": "Torna a iniciar sessió per continuar.",
  "box_status.clock.admin.set.refused.synchronised":
    "El servidor sincronitza el rellotge per internet i no adopta l’hora d’un dispositiu.",
  "box_status.clock.admin.set.refused.stale":
    "El rellotge del servidor ha canviat durant la comprovació.",
  "box_status.clock.admin.set.refused.host_unavailable":
    "Aquest servidor no pot ajustar el seu rellotge perquè el servei que ho fa no respon. Si té connexió a internet, pot ser que el servei d’hora encara corregeixi el rellotge tot sol.",
  "box_status.clock.admin.set.refused.target_invalid":
    "La data d’aquest dispositiu no és vàlida per al servidor.",
  "box_status.clock.admin.set.refused.pending_step":
    "El servidor encara no ha acabat de desar l’últim canvi d’hora.",
  "box_status.clock.admin.set.refused.same_machine":
    "Aquesta pantalla és del mateix servidor i mostra l’hora del seu propi rellotge.",
  "box_status.clock.admin.set.refused.not_stopped":
    "Ja no cal posar en hora el rellotge del servidor.",
  "box_status.clock.admin.set.refused.stopped":
    "El rellotge del servidor marca una data anterior al 28 d’octubre de 2024 i no es pot deixar així.",
  "box_status.clock.admin.set.failed.refused": "El servidor no ha pogut posar el rellotge en hora.",
  "box_status.clock.admin.set.failed.unverified":
    "El servidor ha ajustat el rellotge, però no ha pogut confirmar que coincideixi amb l’hora del teu dispositiu.",
  "box_status.clock_check_help_label": "Què fa aquesta comprovació",
  "box_status.clock_check_help":
    "Compara el rellotge del servidor amb el d’aquest dispositiu. Si els cobraments estan en espera i la diferència no supera un minut, es confirma l’hora i es reprenen els cobraments. Si el servidor pot ajustar el seu rellotge, també pots fer servir l’hora d’aquest dispositiu. Comprova abans que sigui correcta. Aquesta comprovació no funciona a la pantalla del servidor.",
  "box_status.clock_check_help_guide": "Més informació sobre com comprovar el rellotge",
  "box_status.disk.free": "{free} lliures de {total}",
  "box_status.disk.unreadable": "El servidor no pot mesurar l’espai al disc",
  "box_status.disk.database": "Base de dades {size}",
  "box_status.disk.backups": "còpies d’aquest servidor {size}",
  "box_status.disk.not_locked": "Disc sense bloquejar: qui el robi podrà llegir tot el que hi ha.",
  "box_status.disk.logs": "registres d’activitat {size}",
  "box_status.disk.other": "resta del disc {size}",
  "box_status.free": "Allibera {size}",
  "box_status.free_nothing": "No hi ha res per alliberar",
  "box_status.free_read_only":
    "Aquest servidor només conserva una còpia de lectura i no pot alliberar espai des d’aquí.",
  "box_status.free_backup_running":
    "Hi ha una còpia en curs i els seus fitxers temporals no es compten.",
  "box_status.freed": "S’han alliberat {size}.",
  "box_status.free_help_label": "Què s’elimina quan s’allibera espai",
  "box_status.free_help":
    "Elimina informes d’error i registres d’activitat antics, i fitxers de còpies interrompudes. Es conserven les vendes, la configuració i les còpies de seguretat.",
  "box_status.free_help_guide": "Més informació sobre com alliberar espai",
  "clock.on_break": "En descans",
  "box_status.shutdown.title": "Apaga aquest servidor",
  "box_status.shutdown.check_and_shut_down": "Comprova i apaga",
  "box_status.shutdown.handover": "Traspassa al servidor de reserva",
  "box_status.shutdown.spare_check":
    "Deixa encès el servidor de reserva. Waitron comprova que hagi rebut l’última actualització abans d’indicar-te que apaguis aquest servidor.",
  "box_status.shutdown.checking_pair":
    "S’està esperant que acabi la feina per comprovar la còpia de seguretat final i la còpia del servidor de reserva. Deixa els dos servidors encesos.",
  "box_status.shutdown.bucket_check":
    "Waitron comprova que l’última actualització hagi arribat a la ubicació de la còpia de seguretat abans d’indicar-te que apaguis el servidor.",
  "box_status.shutdown.checking_bucket":
    "S’està comprovant la còpia contínua després de la còpia de seguretat final. Deixa el servidor encès.",
  "box_status.shutdown.retry_check": "Torna a comprovar",
  "box_status.shutdown.download_what":
    "Waitron posa la feina en pausa i comprova una còpia de seguretat final en aquest servidor perquè la puguis descarregar.",
  "box_status.shutdown.checked": "Waitron ha comprovat la còpia de seguretat en aquest servidor.",
  "box_status.shutdown.download":
    "Waitron ha comprovat la còpia de seguretat en aquest servidor. Descarrega-la abans d’apagar-lo.",
  "box_status.shutdown.download_backup": "Descarrega la còpia comprovada",
  "box_status.shutdown.backup_saved": "He desat la còpia",
  "box_status.shutdown.saved_question": "Has desat la còpia de seguretat i la clau mestra?",
  "box_status.shutdown.check_file": "Comprova que has desat {name} ({size}) a Descàrregues.",
  "box_status.shutdown.keys": "Per restaurar aquesta còpia de seguretat necessites la clau mestra.",
  "box_status.shutdown.question": "Vols apagar aquest servidor?",
  "box_status.shutdown.clock_out_first":
    "Abans de continuar, demana al personal que encara té el torn obert que en registri la sortida.",
  "box_status.shutdown.working": "Treballant",
  "box_status.shutdown.what":
    "Waitron posa en pausa les vendes i el registre horari mentre desa i comprova una còpia de seguretat completa a cada destinació desada. Per restaurar-la necessites la còpia i la clau mestra. Quan s’engegui el servidor, un administrador ha de decidir si s’hi torna a vendre.",
  "box_status.shutdown.password_reason":
    "La teva contrasenya et permet tornar a iniciar sessió per cancel·lar o continuar quan el servidor es torni a engegar. Si encara no en tens, defineix-ne una a la configuració del compte abans de continuar.",
  "box_status.shutdown.add_password": "Necessites una contrasenya per apagar aquest servidor.",
  "box_status.shutdown.checking":
    "S’està esperant que acabi la feina i es comprovi la còpia de seguretat final. Deixa el servidor encès.",
  "box_status.shutdown.paused": "L’apagada està en pausa.",
  "box_status.shutdown.failed_destination":
    "La destinació afectada de la còpia de seguretat és {destination}.",
  "box_status.shutdown.retry": "Torna a fer la còpia",
  "box_status.shutdown.stalled":
    "L’enviament de la còpia de seguretat s’ha encallat i la feina està en pausa. Waitron pot continuar esperant fins que s’esgoti el temps límit de l’enviament.",
  "box_status.shutdown.keep_waiting": "Continua esperant",
  "box_status.shutdown.anyway": "Apaga igualment",
  "box_status.shutdown.anyway_question":
    "Vols apagar el servidor sense fer una altra còpia de seguretat?",
  "box_status.shutdown.anyway_warning":
    "Si necessites restaurar les dades, pot ser que hagis de fer servir una còpia anterior i es perdi la feina feta des d’aleshores.",
  "box_status.shutdown.unchecked":
    "Ja pots apagar el servidor. Pot ser que calgui una còpia anterior per restaurar les dades.",
  "box_status.shutdown.ready": "Ja es pot apagar",
  "box_status.shutdown.may_disconnect":
    "Aquesta pàgina pot perdre la connexió si el servidor s’apaga tot sol.",
  "box_status.shutdown.power_off_requesting": "Waitron està demanant al servidor que s’apagui.",
  "box_status.shutdown.power_off_requested": "Waitron ha demanat al servidor que s’apagui.",
  "box_status.shutdown.power_off_unconfirmed":
    "Waitron no ha pogut confirmar l’apagada automàtica.",
  "box_status.shutdown.power_off_manual": "Si el servidor continua encès, apaga’l manualment.",
  "box_status.shutdown.older_backup":
    "Pot ser que calgui una còpia anterior per restaurar les dades.",
  "box_status.shutdown.cancel": "Cancel·la i reprèn la feina",
  "box_status.restart.title": "Reinicia el servidor",
  "box_status.restart.question": "Vols reiniciar el servidor?",
  "box_status.restart.what":
    "Waitron es reinicia al servidor. Les caixes deixen de vendre fins que torni a estar en marxa.",
  "box_status.restart.stop": catalanServers["servers.handover_stop"],
  "box_status.restart.confirm": "Reinicia",
  "box_status.restart.done": "El servidor s’està reiniciant.",
  "box_status.restart.read_only":
    "Aquest servidor només conserva una còpia de lectura d’un altre servidor i no es pot reiniciar des d’aquí.",
  "box_status.restart_help_label": "Quan cal reiniciar el servidor",
  "box_status.restart_help":
    "Reinicia’l quan ho indiqui un avís. Les caixes deixen de vendre fins que torni.",
  "box_status.restart_help_guide": "Més informació sobre com reiniciar el servidor",
  "box_status.fillers":
    "Tria quants arxius vols conservar a «Còpies de seguretat». Els arxius antics només s’eliminen quan acaba bé una còpia nova o abans d’una còpia que necessita més espai. Això no allibera un disc que ja és ple. Conserva la base de dades, la clau de xifratge i les còpies desades.",
  "box_status.checks_unavailable":
    "No s’han pogut fer algunes comprovacions. Pot ser que la pàgina no mostri tots els problemes.",
  "box_status.other_alerts": "{count} avisos més",
  "box_status.other_alerts_one": "1 avís més",
  "box_status.read_error": "No s’ha pogut carregar l’estat del servidor.",
  "box_status.alerts_unavailable": "No s’han pogut carregar els avisos.",
} satisfies Partial<Record<BoxStatusKey, string>>;

export const valencianBoxStatus = {
  "box_status.role.spare": "Este és el servidor de reserva. No ven.",
  "box_status.role.replaced": "Este servidor s’ha substituït. No ven.",
  "box_status.upgrades.spare": "Desactivades mentre hi haja un servidor de reserva",
  "box_status.readers.other": "Es cobra amb targeta en {name}",
  "box_status.upgrade.not_recorded":
    "No s’ha pogut registrar la teua sol·licitud i no s’ha canviat res.",
  "box_status.upgrade.risk":
    "Si el servidor s’espatlla durant l’actualització, es poden perdre les vendes posteriors a l’última còpia fora d’este servidor.",
  "box_status.upgrade.risk_time":
    "Si el servidor s’espatlla durant l’actualització, es poden perdre les vendes posteriors a l’última còpia fora d’este servidor ({time}).",
  "box_status.upgrade.last": "Última còpia fora d’este servidor · {time}",
  "box_status.network.password_wpa":
    "La contrasenya ha de tindre entre 8 i 63 caràcters ASCII imprimibles (lletres sense accents, xifres, espais i signes de puntuació) o ser una clau hexadecimal de 64 dígits.",
  "box_status.network.password_sae":
    "La contrasenya ha d’ocupar entre 1 i 256 bytes en UTF-8 i no pot contindre caràcters de control.",
  "box_status.network.forget": "Oblida la Wi-Fi guardada",
  "box_status.network.forget_what":
    "Elimina esta xarxa guardada del servidor. Per a tornar-la a usar, cal buscar-la i tornar a introduir-ne la contrasenya.",
  "box_status.network.stop": valencianServers["servers.handover_stop"],
  "box_status.network.accepted":
    "El servidor ha acceptat la sol·licitud. El resultat pot tardar un parell de minuts a aparéixer ací.",
  "box_status.network.password_rejected":
    "La connexió s’ha rebutjat. Pot ser que la contrasenya siga incorrecta.",
  "box_status.network.copy_security":
    "No es pot copiar la configuració de seguretat d’esta xarxa per a l’arrancada.",
  "box_status.network.copy_unsafe":
    "No s’ha pogut comprovar que es puga escriure a la unitat d’arrancada o a la ubicació de la còpia.",
  "box_status.network.copy_pending": "La còpia per a l’arrancada està pendent de comprovar.",
  "box_status.network.copy_current": "La còpia per a l’arrancada està al dia.",
  "box_status.network.copy_absent": "No hi ha cap còpia de la Wi-Fi per a la pròxima arrancada.",
  "box_status.network.copy_failed": "No s’ha pogut fer la còpia per a l’arrancada.",
  "box_status.network.copy_password":
    "No hi havia cap contrasenya vàlida per a la còpia d’arrancada.",
  "box_status.network.copy_io": "No s’ha pogut escriure la còpia per a l’arrancada.",
  "box_status.network.copy_unverified":
    "No s’ha pogut comprovar la còpia escrita per a l’arrancada.",
  "box_status.network.saved_as": "Wi-Fi guardada · {name}",
  "box_status.network.after_restart":
    "És possible que el servidor no es connecte a esta Wi-Fi després de reiniciar-se.",
  "box_status.network.scan": "Connecta a una Wi-Fi",
  "box_status.network.scan_again": "Torna a buscar",
  "box_status.network.warning":
    "Si canvies la Wi-Fi, esta pàgina pot perdre la connexió amb el servidor.",
  "box_status.upgrade_settings.hours_help":
    "Usa l’hora del local en format HH:MM. Si deixes les dos hores en blanc, el servidor no instal·la les actualitzacions que rep.",
  "box_status.upgrade_settings.save_unavailable":
    "El servidor no ha pogut confirmar que s’hagen guardat els canvis.",
  "box_status.upgrade_settings.save_stale":
    "Algú ha guardat una configuració d’actualització diferent.",
  "box_status.upgrade_settings.save_busy": "Ja s’està guardant una configuració.",
  "box_status.upgrade_settings.read_only":
    "En este servidor, la configuració de les actualitzacions és de només lectura.",
  "box_status.shutdown.title": "Apaga este servidor",
  "box_status.shutdown.spare_check":
    "Deixa encés el servidor de reserva. Waitron comprova que haja rebut l’última actualització abans d’indicar-te que apagues este servidor.",
  "box_status.shutdown.checking_pair":
    "S’està esperant que acabe la faena per a comprovar la còpia de seguretat final i la còpia del servidor de reserva. Deixa els dos servidors encesos.",
  "box_status.shutdown.bucket_check":
    "Waitron comprova que l’última actualització haja arribat a la ubicació de la còpia de seguretat abans d’indicar-te que apagues el servidor.",
  "box_status.shutdown.checking_bucket":
    "S’està comprovant la còpia contínua després de la còpia de seguretat final. Deixa el servidor encés.",
  "box_status.shutdown.download_what":
    "Waitron posa la faena en pausa i comprova una còpia de seguretat final en este servidor perquè la pugues descarregar.",
  "box_status.shutdown.checked": "Waitron ha comprovat la còpia de seguretat en este servidor.",
  "box_status.shutdown.download":
    "Waitron ha comprovat la còpia de seguretat en este servidor. Descarrega-la abans d’apagar-lo.",
  "box_status.shutdown.backup_saved": "He guardat la còpia",
  "box_status.shutdown.saved_question": "Has guardat la còpia de seguretat i la clau mestra?",
  "box_status.shutdown.check_file": "Comprova que has guardat {name} ({size}) en Descàrregues.",
  "box_status.shutdown.keys": "Per a restaurar esta còpia de seguretat necessites la clau mestra.",
  "box_status.shutdown.question": "Vols apagar este servidor?",
  "box_status.shutdown.clock_out_first":
    "Abans de continuar, demana al personal que encara té el torn obert que en registre l’eixida.",
  "box_status.shutdown.what":
    "Waitron posa en pausa les vendes i el registre horari mentres guarda i comprova una còpia de seguretat completa en cada destinació guardada. Per a restaurar-la necessites la còpia i la clau mestra. Quan s’engegue el servidor, un administrador ha de decidir si s’hi torna a vendre.",
  "box_status.shutdown.password_reason":
    "La teua contrasenya et permet tornar a iniciar sessió per a cancel·lar o continuar quan el servidor es torne a engegar. Si encara no en tens, definix-ne una en la configuració del compte abans de continuar.",
  "box_status.shutdown.add_password": "Necessites una contrasenya per a apagar este servidor.",
  "box_status.shutdown.checking":
    "S’està esperant que acabe la faena i es comprove la còpia de seguretat final. Deixa el servidor encés.",
  "box_status.shutdown.stalled":
    "L’enviament de la còpia de seguretat s’ha encallat i la faena està en pausa. Waitron pot continuar esperant fins que s’esgote el temps límit de l’enviament.",
  "box_status.shutdown.anyway_warning":
    "Si necessites restaurar les dades, pot ser que hages d’usar una còpia anterior i es perda la faena feta des d’aleshores.",
  "box_status.shutdown.unchecked":
    "Ja pots apagar el servidor. Pot ser que calga una còpia anterior per a restaurar les dades.",
  "box_status.shutdown.may_disconnect":
    "Esta pàgina pot perdre la connexió si el servidor s’apaga tot sol.",
  "box_status.shutdown.power_off_requesting": "Waitron està demanant al servidor que s’apague.",
  "box_status.shutdown.power_off_requested": "Waitron ha demanat al servidor que s’apague.",
  "box_status.shutdown.power_off_manual": "Si el servidor continua encés, apaga’l manualment.",
  "box_status.shutdown.older_backup":
    "Pot ser que calga una còpia anterior per a restaurar les dades.",
  "box_status.shutdown.cancel": "Cancel·la i reprén la faena",
  "box_status.legend":
    "Actualitzat {time} · ambre: requerix atenció, tot continua funcionant · roig: hi ha alguna cosa que no es pot guardar o cobrar",
  "box_status.state.attention": "Requerix atenció",
  "box_status.state.stopped": "Hi ha alguna cosa que no es pot guardar o cobrar",
  "box_status.sales.clock_waiting":
    "Els cobraments esperen que es confirme l’hora del servidor. Consulta la fila «Rellotge».",
  "box_status.notice.disk_full":
    "No es pot guardar res: el servidor s’ha quedat sense espai al disc",
  "box_status.tax.not_filing": "Este servidor no envia registres a Hisenda",
  "box_status.retry_help":
    "Torna a intentar l’enviament dels registres pendents després d’un enviament fallit. Pot ser que encara hagen d’esperar abans d’enviar-se. Els registres parats continuen parats.",
  "box_status.tax.unsent_held": "{count} registres pendents d’enviar · com a mínim un està parat",
  "box_status.tax.unsent_held_one": "1 registre pendent d’enviar · està parat",
  "box_status.retried":
    "Es tornarà a provar d’enviar {count} registres tan prompte com Hisenda permeta el pròxim enviament.",
  "box_status.retried_one":
    "Es tornarà a provar d’enviar 1 registre tan prompte com Hisenda permeta el pròxim enviament.",
  "box_status.retry_awaiting_certificate":
    "No es pot enviar res fins que s’instal·le el certificat d’Hisenda.",
  "box_status.bucket.starting": "Arrancant",
  "box_status.clock.compared_behind":
    "Comparat amb l’hora d’Hisenda el dia {time} · el servidor anava {seconds}\u00a0s retardat",
  "box_status.clock.waiting":
    "El servidor espera que es connecten dispositius i que coincidisquen amb la seua hora ({agreed} de 2 fins ara). Mentrestant, no accepta cobraments. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_jumped":
    "L’hora del servidor ha canviat de colp i el servidor no pot comprovar-la per internet. Espera que es connecten dispositius i que coincidisquen amb la seua hora ({agreed} de 2 fins ara). Mentrestant, no accepta cobraments. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_future_date":
    "Hisenda ha rebutjat una venda amb data futura. No s’accepten cobraments fins que es comprove l’hora. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_identity_change":
    "El nou productor del programari necessita una instal·lació fiscal nova, que s’obrirà quan es confirme l’hora del servidor. Fins aleshores no s’accepten cobraments. El rellotge del servidor marca {boxAt}.",
  "box_status.clock.waiting_host_silent":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llig no respon. Per això, el servidor espera així cada vegada que arranca.",
  "box_status.clock.waiting_host_silent_jumped":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llig no respon. Waitron no pot ajustar el rellotge fins que este component responga.",
  "box_status.clock.confirm_help": `Confirma-ho només si la data i l’hora de dalt coincidixen amb les d’un rellotge fiable. Si no coincidixen, tria «${checkThisDeviceValencian}».`,
  "box_status.clock.confirm_help_host_silent": `Confirma-ho només si la data i l’hora de dalt coincidixen amb les d’un rellotge fiable, o tria «${checkThisDeviceValencian}» per a comparar-les. Si no coincidixen, el servidor no pot corregir el rellotge mentre el component que consulta l’hora d’internet no respon, de manera que els cobraments continuen en espera.`,
  "box_status.clock.confirm_refused_moved":
    "L’hora del servidor ha canviat des que s’ha mostrat ací.",
  "box_status.clock.admin.confirmed":
    "L’hora d’este dispositiu coincidix. S’ha confirmat l’hora del servidor.",
  "box_status.clock.admin.open": checkThisDeviceValencian,
  "box_status.clock.admin.sign_in_hint":
    "Per a confirmar o corregir la data i l’hora del servidor cal el permís «Gestiona els servidors». Si tornes a iniciar sessió, abans es tancarà la sessió actual.",
  "box_status.clock.admin.times":
    "El rellotge del servidor marca {box}. Este dispositiu marca {device}.",
  "box_status.clock.admin.differ":
    "El servidor no ha pogut comprovar que la diferència amb el rellotge d’este dispositiu siga d’un minut com a màxim.",
  "box_status.clock.admin.differ_host_silent":
    "El servidor no ha pogut comprovar que la diferència amb el rellotge d’este dispositiu siga d’un minut com a màxim. No es pot corregir l’hora fins que responga el component que consulta l’hora d’internet. Els cobraments continuen en espera.",
  "box_status.clock.admin.set.confirm": "Usa esta hora",
  "box_status.clock.admin.set.sign_in_again": "Torna a iniciar sessió per a continuar.",
  "box_status.clock.admin.set.refused.host_unavailable":
    "Este servidor no pot ajustar el seu rellotge perquè el servici que ho fa no respon. Si té connexió a internet, pot ser que el servici d’hora encara corregisca el rellotge tot sol.",
  "box_status.clock.admin.set.refused.target_invalid":
    "La data d’este dispositiu no és vàlida per al servidor.",
  "box_status.clock.admin.set.refused.pending_step":
    "El servidor encara no ha acabat de guardar l’últim canvi d’hora.",
  "box_status.clock.admin.set.refused.same_machine":
    "Esta pantalla és del mateix servidor i mostra l’hora del seu propi rellotge.",
  "box_status.clock.admin.set.failed.unverified":
    "El servidor ha ajustat el rellotge, però no ha pogut confirmar que coincidisca amb l’hora del teu dispositiu.",
  "box_status.clock_check_help_label": "Què fa esta comprovació",
  "box_status.clock_check_help":
    "Compara el rellotge del servidor amb el d’este dispositiu. Si els cobraments estan en espera i la diferència no supera un minut, es confirma l’hora i es reprenen els cobraments. Si el servidor pot ajustar el seu rellotge, també pots usar l’hora d’este dispositiu. Comprova abans que siga correcta. Esta comprovació no funciona a la pantalla del servidor.",
  "box_status.disk.backups": "còpies d’este servidor {size}",
  "box_status.disk.not_locked": "Disc sense bloquejar: qui el robe podrà llegir tot el que hi ha.",
  "box_status.free_nothing": "No hi ha res per a alliberar",
  "box_status.free_read_only":
    "Este servidor només conserva una còpia de lectura i no pot alliberar espai des d’ací.",
  "box_status.restart.what":
    "Waitron es reinicia al servidor. Les caixes deixen de vendre fins que torne a estar en marxa.",
  "box_status.restart.stop": valencianServers["servers.handover_stop"],
  "box_status.restart.done": "El servidor s’està reiniciant.",
  "box_status.restart.read_only":
    "Este servidor només conserva una còpia de lectura d’un altre servidor i no es pot reiniciar des d’ací.",
  "box_status.restart_help":
    "Reinicia’l quan ho indique un avís. Les caixes deixen de vendre fins que torne.",
  "box_status.fillers":
    "Tria quants arxius vols conservar a «Còpies de seguretat». Els arxius antics només s’eliminen quan acaba bé una còpia nova o abans d’una còpia que necessita més espai. Això no allibera un disc que ja està ple. Conserva la base de dades, la clau de xifratge i les còpies guardades.",
  "box_status.checks_unavailable":
    "No s’han pogut fer algunes comprovacions. Pot ser que la pàgina no mostre tots els problemes.",
  "box_status.alerts_unavailable": "No s’han pogut carregar els avisos.",
} satisfies Partial<Record<BoxStatusKey, string>>;
