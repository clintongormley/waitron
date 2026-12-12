import type { StringKey } from "../strings.js";
import { catalanServers, valencianServers } from "./servers.js";
import { catalanSignInAndShell } from "./sign-in-shell.js";

type BoxStatusKey = Extract<StringKey, `box_status.${string}`>;

const checkThisDevice = "Comprova-ho amb l’hora d’aquest dispositiu";
const checkThisDeviceValencian = "Comprova-ho amb l’hora d’este dispositiu";

export const catalanBoxStatus = {
  "box_status.title": catalanSignInAndShell["nav.box_status"],
  "box_status.legend":
    "Actualitzat {time} · ambre: requereix atenció, tot continua funcionant · vermell: hi ha alguna cosa que no es pot desar o cobrar",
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
  "box_status.part.upgrade": "Última actualització oferta",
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
  "box_status.restart.title": "Reinicia el servidor",
  "box_status.restart.question": "Vols reiniciar el servidor?",
  "box_status.restart.what":
    "Waitron es reinicia al servidor. Les caixes deixen de vendre fins que torni a estar en marxa.",
  "box_status.restart.stop": catalanServers["servers.handover_stop"],
  "box_status.restart.confirm": "Reinicia",
  "box_status.restart.done":
    "El servidor s’està reiniciant. Aquesta pàgina s’actualitza tota sola quan torna a estar disponible.",
  "box_status.restart.read_only":
    "Aquest servidor només conserva una còpia de lectura d’un altre servidor i no es pot reiniciar des d’aquí.",
  "box_status.restart_help_label": "Quan cal reiniciar el servidor",
  "box_status.restart_help":
    "Reinicia’l quan ho indiqui un avís. Les caixes deixen de vendre fins que torni.",
  "box_status.restart_help_guide": "Més informació sobre com reiniciar el servidor",
  "box_status.fillers":
    "Tria quants arxius vols conservar a «Còpies de seguretat». Els arxius antics només s’eliminen quan acaba bé una còpia nova o abans d’una còpia que necessita més espai. Això no allibera un disc que ja és ple. Per aturar-te, surt sense fer canvis. Conserva la base de dades, la clau de xifratge i les còpies desades.",
  "box_status.checks_unavailable":
    "No s’han pogut fer algunes comprovacions. Pot ser que la pàgina no mostri tots els problemes.",
  "box_status.other_alerts": "{count} avisos més",
  "box_status.other_alerts_one": "1 avís més",
  "box_status.read_error": "No s’ha pogut llegir l’estat del servidor.",
  "box_status.alerts_unavailable":
    "No s’han pogut llegir els avisos. Pot ser que una part sembli correcta encara que hi hagi un problema.",
} satisfies Partial<Record<BoxStatusKey, string>>;

export const valencianBoxStatus = {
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
  "box_status.free_nothing": "No hi ha res per a alliberar",
  "box_status.free_read_only":
    "Este servidor només conserva una còpia de lectura i no pot alliberar espai des d’ací.",
  "box_status.restart.what":
    "Waitron es reinicia al servidor. Les caixes deixen de vendre fins que torne a estar en marxa.",
  "box_status.restart.stop": valencianServers["servers.handover_stop"],
  "box_status.restart.done":
    "El servidor s’està reiniciant. Esta pàgina s’actualitza tota sola quan torna a estar disponible.",
  "box_status.restart.read_only":
    "Este servidor només conserva una còpia de lectura d’un altre servidor i no es pot reiniciar des d’ací.",
  "box_status.restart_help":
    "Reinicia’l quan ho indique un avís. Les caixes deixen de vendre fins que torne.",
  "box_status.fillers":
    "Tria quants arxius vols conservar a «Còpies de seguretat». Els arxius antics només s’eliminen quan acaba bé una còpia nova o abans d’una còpia que necessita més espai. Això no allibera un disc que ja està ple. Per a parar, ix sense fer canvis. Conserva la base de dades, la clau de xifratge i les còpies guardades.",
  "box_status.checks_unavailable":
    "No s’han pogut fer algunes comprovacions. Pot ser que la pàgina no mostre tots els problemes.",
  "box_status.alerts_unavailable":
    "No s’han pogut llegir els avisos. Pot ser que una part parega correcta encara que hi haja un problema.",
} satisfies Partial<Record<BoxStatusKey, string>>;
