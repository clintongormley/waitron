import type { StringKey } from "../strings.js";
import { galicianServers } from "./servers-gl.js";
import { galicianSignInAndShell } from "./sign-in-shell-gl.js";
import { galicianUsersAndAccessRoles } from "./users-and-access-roles-gl.js";

const checkThisDevice = "Compara coa hora deste dispositivo";
const retryNow = "Téntao de novo agora";

export const galicianBoxStatus = {
  "box_status.title": galicianSignInAndShell["nav.box_status"],
  "box_status.network.title": "Rede",
  "box_status.network.password_wpa":
    "O contrasinal debe ter entre 8 e 63 caracteres ASCII imprimibles (letras sen acentos, números, espazos e signos de puntuación) ou ser unha chave hexadecimal de 64 díxitos.",
  "box_status.network.password_sae":
    "O contrasinal debe ocupar entre 1 e 256 bytes en UTF-8 e non pode conter caracteres de control.",
  "box_status.network.forget": "Esquece a wifi gardada",
  "box_status.network.forget_question": "Queres esquecer {name}?",
  "box_status.network.forget_what":
    "Elimina do servidor esta rede gardada. Para usala de novo, busca a rede e introduce outra vez o seu contrasinal.",
  "box_status.network.stop": galicianServers["servers.handover_stop"],
  "box_status.network.accepted":
    "O servidor aceptou a solicitude. O resultado pode tardar un par de minutos en aparecer aquí.",
  "box_status.network.last_change": "Último cambio",
  "box_status.network.running": "O cambio está en curso.",
  "box_status.network.join_applied": "A wifi quedou aplicada á configuración en uso.",
  "box_status.network.forget_applied": "Eliminouse a rede da configuración en uso.",
  "box_status.network.join_failed": "O servidor non puido conectarse a esta rede.",
  "box_status.network.forget_failed": "O servidor non puido esquecer esta rede.",
  "box_status.network.password_rejected":
    "Rexeitouse a conexión. Pode que o contrasinal sexa incorrecto.",
  "box_status.network.not_found": "Non se atopou a rede.",
  "box_status.network.timed_out": "Esgotouse o tempo para conectar coa rede.",
  "box_status.network.copy_pending": "A copia para o arranque está pendente de comprobar.",
  "box_status.network.copy_current": "A copia para o arranque está ao día.",
  "box_status.network.copy_absent": "Non hai copia da wifi para o próximo arranque.",
  "box_status.network.copy_failed": "Fallou a copia para o arranque.",
  "box_status.network.copy_cable":
    "O servidor indica que está configurado só para conectarse por cable.",
  "box_status.network.copy_password": "Non había un contrasinal válido para a copia de arranque.",
  "box_status.network.copy_security":
    "Non se pode copiar a configuración de seguridade desta rede para o arranque.",
  "box_status.network.copy_io": "Non se puido escribir a copia para o arranque.",
  "box_status.network.copy_unverified": "Non se puido comprobar a copia escrita para o arranque.",
  "box_status.network.copy_unsafe":
    "Non se puido comprobar que a unidade de arranque ou a localización da copia admitan escritura.",
  "box_status.network.scan_failed": "Non se puideron cargar as redes wifi.",
  "box_status.network.cable": "Conectado por cable",
  "box_status.network.by_wifi": "Conectado a {name} por wifi",
  "box_status.network.address": "Enderezo · {address}",
  "box_status.network.saved_as": "Wifi gardada · {name}",
  "box_status.network.after_restart":
    "É posible que o servidor non se conecte a esta wifi despois de reiniciarse.",
  "box_status.network.scan": "Conecta a unha wifi",
  "box_status.network.scan_again": "Volve buscar",
  "box_status.network.join": "Conecta",
  "box_status.network.password": "Contrasinal da wifi",
  "box_status.network.empty": "Non se atopou ningunha rede.",
  "box_status.network.unsupported": "Seguridade non compatible",
  "box_status.network.warning":
    "Ao cambiar a wifi, esta páxina pode perder a conexión co servidor.",
  "box_status.network.recovery":
    "Se a páxina perde a conexión co servidor, conecta un cable de rede ou usa a pantalla do servidor para volver conectar.",
  "box_status.network.unknown": "Non se coñece o resultado da solicitude.",
  "box_status.network.disconnected": "Sen conexión",
  "box_status.network.failed": "Non se puido cargar a rede.",
  "box_status.network.guide": "Guía da rede",
  "box_status.updated": "Última comprobación · {time}",
  "box_status.tabs": "Partes do servidor",
  "box_status.tab.selling": "Vender",
  "box_status.tab.box": "Servidor",
  "box_status.tab.upgrades": "Actualizacións",
  "box_status.shutting_down": "Apagando o servidor",
  "box_status.part.sales": "Vendas",
  "box_status.part.tax": "Axencia Tributaria",
  "box_status.part.spare": galicianServers["servers.standing.standby"],
  "box_status.spare.rebuilding": "Reconstruíndo a copia",
  "box_status.spare.unknown": "O servidor non pode saber cando se fixo a copia",
  "box_status.spare.behind": "{seconds}\u00a0s de atraso",
  "box_status.spare.pending": "Recibindo os últimos cambios",
  "box_status.spare.last": "Última copia recibida · {time}",
  "box_status.part.printers": galicianSignInAndShell["nav.printers"],
  "box_status.part.readers": galicianSignInAndShell["nav.payments"],
  "box_status.part.clock": "Reloxo",
  "box_status.part.disk": "Espazo no disco",
  "box_status.part.upgrade": "Versión de Waitron",
  "box_status.upgrades.on": "Activadas, entre as {start} e as {end}",
  "box_status.upgrades.off": "Desactivadas",
  "box_status.role.replaced": "Este servidor foi substituído. Non vende.",
  "box_status.upgrades.spare": "Desactivadas mentres haxa un servidor de reserva",
  "box_status.upgrades.change": "Cambia",
  "box_status.upgrade_settings.title": "Actualizacións automáticas",
  "box_status.upgrade_settings.start": "Hora de inicio",
  "box_status.upgrade_settings.end": "Hora de remate",
  "box_status.upgrade_settings.automatic": "Permite a instalación automática",
  "box_status.upgrade_settings.hours_help":
    "Usa a hora do local en formato HH:MM. Se deixas as dúas horas en branco, o servidor non instala as actualizacións que recibe.",
  "box_status.upgrade_settings.short_window":
    "As horas deben estar separadas polo menos 60 minutos.",
  "box_status.upgrade_settings.read_failed":
    "O servidor non puido ler a configuración das actualizacións.",
  "box_status.upgrade_settings.save_unavailable":
    "O servidor non puido confirmar que se gardasen os cambios.",
  "box_status.upgrade_settings.save_stale": "Alguén gardou outra configuración de actualizacións.",
  "box_status.upgrade_settings.save_busy": "Xa se está a gardar outro cambio.",
  "box_status.upgrade_settings.read_only":
    "Neste servidor só podes consultar a configuración das actualizacións.",
  "box_status.upgrade.allowed": "Actualización á versión {version} permitida sen unha copia nova",
  "box_status.upgrade.by": "Permitida por {name}, {time}",
  "box_status.upgrade.allow": "Actualiza sen unha copia nova",
  "box_status.upgrade.question": "Queres actualizar sen unha copia nova?",
  "box_status.upgrade.wait": "Agarda por unha copia",
  "box_status.upgrade.confirm": "Permite a actualización",
  "box_status.upgrade.not_recorded":
    "Non se puido rexistrar a túa solicitude e non se cambiou nada.",
  "box_status.upgrade.replaced": "Xa non se ofrece a versión {version}.",
  "box_status.upgrade.when":
    "O servidor actualizarase á versión {version} na próxima hora permitida, entre as {start} e as {end}.",
  "box_status.upgrade.risk":
    "Se o servidor se avaría durante a actualización, pódense perder as vendas posteriores á última copia fóra deste servidor.",
  "box_status.upgrade.risk_time":
    "Se o servidor se avaría durante a actualización, pódense perder as vendas posteriores á última copia fóra deste servidor ({time}).",
  "box_status.upgrade.version": "Versión {version}",
  "box_status.upgrade.last": "Última copia fóra deste servidor · {time}",
  "box_status.upgrade.upgraded": "Actualizouse da versión {fromVersion} á {toVersion}",
  "box_status.upgrade.rolled_back":
    "A actualización a {toVersion} non funcionou. O servidor volveu a {fromVersion}.",
  "box_status.system": "Sistema do servidor",
  "box_status.system.available": "Actualización do sistema dispoñible",
  "box_status.system.fixes": "Correccións de seguridade ata o {date}",
  "box_status.system.prepare": "Prepara a actualización",
  "box_status.system.preparing": "Preparando a actualización · paso {step} de 4",
  "box_status.system.selling": "Os puntos de venda seguen vendendo.",
  "box_status.system.ready": "A actualización está lista",
  "box_status.system.restart": "Actualiza e reinicia",
  "box_status.system.question": "Queres actualizar e reiniciar o servidor?",
  "box_status.system.what":
    "Ningún punto de venda pode vender ata que o servidor volva estar listo. Se a actualización non funciona, o servidor volve ao sistema que ten agora.",
  "box_status.system.updating": "Actualizando",
  "box_status.system.checking": "Comprobando a actualización",
  "box_status.system.may_restart": "É posible que o servidor se reinicie outra vez.",
  "box_status.system.updated": "Actualizado",
  "box_status.system.went_back": "O servidor funciona co sistema que tiña antes.",
  "box_status.system.undone": "A actualización non funcionou: {reason}.",
  "box_status.system.undone_unknown": "A actualización non funcionou.",
  "box_status.system.undone.waitron": "Waitron non arrancou",
  "box_status.system.undone.network": "o servidor non tiña rede",
  "box_status.system.undone.clock": "o servidor non puido comprobar a hora por internet",
  "box_status.system.undone.start": "o sistema novo non arrancou",
  "box_status.system.failed.fetch": "Non se puido descargar a actualización.",
  "box_status.system.failed.space": "Non hai espazo abondo no disco para a actualización.",
  "box_status.system.failed.chip":
    "Non se puido preparar a actualización: o disco abriuse coa chave mestra a última vez que arrancou o servidor.",
  "box_status.system.failed.other": "Non se puido preparar a actualización.",
  "box_status.system.failed.restart": "Non se puido reiniciar o servidor.",
  "box_status.state.ok": "Sen incidencias",
  "box_status.state.attention": "Necesita atención",
  "box_status.state.stopped": "Algo non se pode gardar ou cobrar",
  "box_status.sales.ok": "Rexístranse con normalidade",
  "box_status.sales.last": "Última venda · {time}",
  "box_status.sales.none": "Aínda non hai vendas",
  "box_status.sales.clock_waiting": "Non se pode cobrar ata que se confirme a hora do servidor",
  "box_status.sales.disk_full": "Non se poden gardar vendas: o disco está cheo",
  "box_status.disk.full": "O disco está cheo: non se pode gardar nada",
  "box_status.disk.low": "Case cheo: quedan {free} libres de {total}",
  "box_status.notice.clock_unusable":
    "Non se poden rexistrar vendas porque a hora do servidor é incorrecta",
  "box_status.tax.practice": "As vendas de práctica non se envían",
  "box_status.tax.ok": "Envíanse con normalidade",
  "box_status.tax.not_filing": "Este servidor non envía rexistros á Axencia Tributaria",
  "box_status.tax.unsent":
    "{count} rexistros pendentes de enviar · o servidor téntao de novo por si só",
  "box_status.tax.unsent_one":
    "1 rexistro pendente de enviar · o servidor téntao de novo por si só",
  "box_status.tax.unsent_held": "{count} rexistros pendentes de enviar · polo menos un está retido",
  "box_status.tax.unsent_held_one": "1 rexistro pendente de enviar · está retido",
  "box_status.tax.last_accepted": "Último rexistro aceptado · {time}",
  "box_status.tax.unsent_since": "Pendentes de enviar desde · {time}",
  "box_status.tax.nothing_yet": "Aínda non hai nada que enviar",
  "box_status.retry": retryNow,
  "box_status.retry_help_label": `Que fai «${retryNow}»`,
  "box_status.retry_help":
    "Volve tentar enviar os rexistros pendentes despois dun envío que fallou. É posible que aínda deban agardar antes de enviarse.",
  "box_status.retry_help_guide": "Máis información sobre como volver tentar o envío",
  "box_status.retried":
    "Volverase tentar o envío de {count} rexistros en canto a Axencia Tributaria permita o seguinte envío.",
  "box_status.retried_one":
    "Volverase tentar o envío de 1 rexistro en canto a Axencia Tributaria permita o seguinte envío.",
  "box_status.retried_none": "Non había ningún rexistro pendente de volver enviar.",
  "box_status.retry_awaiting_certificate":
    "Non se pode enviar nada ata que se instale o teu certificado para a Axencia Tributaria.",
  "box_status.bucket.off": "Sen configurar",
  "box_status.bucket.ok": "Ao día",
  "box_status.bucket.behind": "{minutes}\u00a0min de atraso",
  "box_status.bucket.not_copying": "Non se está a facer a copia",
  "box_status.backups.last": "Última copia · {time}",
  "box_status.not_needed": "Non necesario",
  "box_status.mark_not_needed": "Marca como non necesario",
  "box_status.mark_needed": "Marca como necesario",
  "box_status.printers.none": "Non hai impresoras configuradas",
  "box_status.readers.none": "Non hai lectores de tarxetas configurados",
  "box_status.readers.other": "Cóbrase con tarxeta en {name}",
  "box_status.no_problems": "Non se detectou ningún problema",
  "box_status.clock.synced": "Sincronizado coa hora de internet",
  "box_status.clock.not_synced": "Sen sincronizar coa hora de internet",
  "box_status.clock.not_reached": "O servidor segue intentando obter a hora de internet.",
  "box_status.clock.not_running":
    "A parte do servidor que mantén a hora non está en marcha e o seu reloxo pode estar mal.",
  "box_status.clock.unreadable": "O servidor non pode saber se o seu reloxo está sincronizado",
  "box_status.clock.sells": "Podes seguir vendendo.",
  "box_status.clock.says": "O reloxo do servidor marca {boxAt}.",
  "box_status.clock.agreed": "Dispositivos que coinciden: {agreed} de 2.",
  "box_status.clock.waiting_jumped": "O reloxo do servidor saltou.",
  "box_status.clock.waiting_future_date": "A Axencia Tributaria rexeitou unha venda pola súa hora.",
  "box_status.clock.confirm": "A data e a hora son correctas",
  "box_status.clock.confirm_help": `Confirma a data e a hora só se coinciden coas dun reloxo de confianza. Se non coinciden, escolle «${checkThisDevice}».`,
  "box_status.clock.confirm_help_host_silent": `Confirma a data e a hora só se coinciden coas dun reloxo de confianza. Para comparalas, escolle «${checkThisDevice}». Se non coinciden, o servidor non pode corrixir o reloxo mentres o compoñente que le a hora non responda e os cobramentos seguen en pausa.`,
  "box_status.clock.confirm_refused_stale":
    "O reloxo do servidor cambiou mentres se enviaba a confirmación.",
  "box_status.clock.confirm_refused_moved": "A hora do servidor cambiou desde que se amosou aquí.",
  "box_status.clock.admin.confirmed":
    "A hora deste dispositivo coincide. Confirmouse a hora do servidor.",
  "box_status.clock.admin.open": checkThisDevice,
  "box_status.clock.admin.sign_in_hint": `Para confirmar ou corrixir a data e a hora do servidor precisas «${galicianUsersAndAccessRoles["permission.node.manage"]}». Se volves iniciar sesión, pecharase primeiro a sesión actual.`,
  "box_status.clock.admin.times":
    "O reloxo do servidor marca {box}. Este dispositivo marca {device}.",
  "box_status.clock.admin.differ":
    "O servidor non puido comprobar que a diferenza entre o seu reloxo e o deste dispositivo sexa como máximo dun minuto.",
  "box_status.clock.admin.differ_host_silent":
    "O servidor non puido comprobar que a diferenza entre o seu reloxo e o deste dispositivo sexa como máximo dun minuto. Non se pode corrixir a hora ata que responda o compoñente que le a hora. Os cobramentos seguen en pausa.",
  "box_status.clock.admin.set.question":
    "O reloxo do servidor marca {box}. O teu dispositivo marca {device}. Queres usar a hora do teu dispositivo?",
  "box_status.clock.admin.set.confirm": "Usa esta hora",
  "box_status.clock.admin.set.done": "O reloxo do servidor xa está en hora.",
  "box_status.clock.admin.set.sign_in_again": "Volve iniciar sesión para continuar.",
  "box_status.clock.admin.set.refused.synchronised":
    "O servidor sincroniza o seu reloxo por internet e non adopta a hora dun dispositivo.",
  "box_status.clock.admin.set.refused.stale":
    "O reloxo do servidor cambiou durante a comprobación.",
  "box_status.clock.admin.set.refused.host_unavailable":
    "Este servidor non pode poñer en hora o seu reloxo porque o servizo que o axusta non responde. Se ten conexión a internet, é posible que o servizo de hora aínda corrixa o reloxo por si só.",
  "box_status.clock.admin.set.refused.target_invalid":
    "A data deste dispositivo non é válida para o servidor.",
  "box_status.clock.admin.set.refused.pending_step":
    "O servidor aínda non rematou de gardar o último cambio de hora.",
  "box_status.clock.admin.set.refused.same_machine":
    "Esta pantalla é do propio servidor e amosa a hora do seu reloxo.",
  "box_status.clock.admin.set.refused.not_stopped":
    "Xa non cómpre poñer en hora o reloxo do servidor.",
  "box_status.clock.admin.set.refused.stopped":
    "O reloxo do servidor marca unha data anterior ao 28 de outubro de 2024 e non pode quedar así.",
  "box_status.clock.admin.set.failed.refused": "O servidor non puido poñer en hora o seu reloxo.",
  "box_status.clock.admin.set.failed.unverified":
    "O servidor axustou o reloxo, pero non puido confirmar que coincida coa hora do teu dispositivo.",
  "box_status.clock_check_help_label": "Que fai esta comprobación",
  "box_status.clock_check_help":
    "Compara a hora do servidor coa deste dispositivo. Se os cobramentos están en pausa e hai como máximo un minuto de diferenza, confírmase a hora e retómanse os cobramentos. Se a diferenza é maior e o servidor pode axustar o seu reloxo, podes usar a hora deste dispositivo. Comproba antes que sexa correcta. A comprobación non funciona na pantalla do propio servidor.",
  "box_status.clock_check_help_guide": "Máis información sobre como comprobar a hora",
  "box_status.disk.free": "Quedan {free} libres de {total}",
  "box_status.disk.unreadable": "O servidor non pode medir o espazo no disco",
  "box_status.disk.database": "os teus datos {size}",
  "box_status.disk.backups": "copias neste servidor {size}",
  "box_status.disk.not_locked": "Disco sen bloquear: quen o roube poderá ler todo o que hai nel.",
  "box_status.disk.logs": "rexistros de actividade {size}",
  "box_status.disk.other": "todo o demais {size}",
  "box_status.free": "Libera {size}",
  "box_status.free_help": "Conserva as túas vendas, a configuración e as copias de seguridade.",
  "box_status.free_none": "O servidor non ten nada que poida eliminar por si só.",
  "box_status.free_deletes":
    "Elimina informes de erros e rexistros de actividade antigos, e ficheiros de copias interrompidas.",
  "box_status.free_read_only":
    "Este servidor só garda unha copia de só lectura e non pode liberar espazo desde aquí.",
  "box_status.free_backup_running":
    "Hai unha copia de seguridade en curso e os seus ficheiros temporais non se contan.",
  "box_status.freed": "Liberáronse {size}.",
  "box_status.free_help_label": "Que se conserva ao liberar espazo",
  "box_status.free_help_guide": "Máis información sobre como liberar espazo",
  "box_status.shutdown.title": "Apaga este servidor",
  "box_status.shutdown.check_and_shut_down": "Comproba e apaga",
  "box_status.shutdown.handover": "Traspasa ao servidor de reserva",
  "box_status.shutdown.spare_check":
    "Deixa acendido o servidor de reserva. Waitron comproba que recibiu a última actualización antes de indicarche que apagues este servidor.",
  "box_status.shutdown.checking_pair":
    "Waitron agarda a que remate o traballo para comprobar a copia de seguridade final e a copia do servidor de reserva. Deixa os dous servidores acendidos.",
  "box_status.shutdown.bucket_check":
    "Waitron comproba que a localización das copias de seguridade recibiu a última actualización antes de indicarche que apagues o servidor.",
  "box_status.shutdown.checking_bucket":
    "Comprobando que a localización das copias de seguridade o ten todo. Deixa o servidor acendido.",
  "box_status.shutdown.retry_check": galicianServers["servers.join_check_again"],
  "box_status.shutdown.download_what":
    "Waitron pon o traballo en pausa e comproba neste servidor unha última copia de seguridade que poderás descargar.",
  "box_status.shutdown.checked": "Waitron comprobou a copia de seguridade neste servidor.",
  "box_status.shutdown.download":
    "Waitron comprobou a copia de seguridade neste servidor. Descárgaa antes de apagalo.",
  "box_status.shutdown.download_backup": "Descarga a copia comprobada",
  "box_status.shutdown.backup_saved": "Gardei a copia",
  "box_status.shutdown.saved_question": "Gardaches a copia de seguridade e a chave mestra?",
  "box_status.shutdown.check_file": "Comproba que gardaches {name} ({size}) en Descargas.",
  "box_status.shutdown.keys": "Para restaurar esta copia precisas a chave mestra.",
  "box_status.shutdown.question": "Queres apagar este servidor?",
  "box_status.shutdown.clock_out_first":
    "Antes de continuar, pídelles ás persoas que seguen coa quenda aberta que rexistren a saída.",
  "box_status.shutdown.working": "Traballando",
  "box_status.shutdown.what":
    "Waitron pon en pausa as vendas e os rexistros de xornada mentres garda e comproba unha copia de seguridade completa en cada destino gardado. Para restaurala, precisas a copia e a chave mestra. Cando o servidor arranque, unha persoa administradora debe decidir se se volve vender aquí.",
  "box_status.shutdown.password_reason": `Podes usar o teu contrasinal para volver iniciar sesión e cancelar, ou para continuar cando o servidor volva arrancar. Se aínda non tes contrasinal, configura un en «${galicianSignInAndShell["action.account_settings"]}» antes de continuar.`,
  "box_status.shutdown.add_password": "Precisas un contrasinal para apagar este servidor.",
  "box_status.shutdown.checking":
    "Waitron agarda a que remate o traballo para comprobar a copia de seguridade final. Deixa o servidor acendido.",
  "box_status.shutdown.paused": "O apagado está en pausa.",
  "box_status.shutdown.failed_destination":
    "O destino afectado da copia de seguridade é {destination}.",
  "box_status.shutdown.retry": "Volve facer a copia",
  "box_status.shutdown.stalled":
    "O envío da copia de seguridade quedou bloqueado e o traballo está en pausa. Waitron pode seguir agardando ata que se esgote o tempo de envío.",
  "box_status.shutdown.keep_waiting": "Segue agardando",
  "box_status.shutdown.anyway": "Apaga igualmente",
  "box_status.shutdown.anyway_question": "Queres apagar sen facer outra copia de seguridade?",
  "box_status.shutdown.anyway_warning":
    "Para restaurar, quizais teñas que usar unha copia anterior e perdas o traballo feito desde entón.",
  "box_status.shutdown.unchecked":
    "Xa podes apagar o servidor. Para restaurar, quizais precises unha copia anterior.",
  "box_status.shutdown.ready": "Xa podes apagar o servidor",
  "box_status.shutdown.may_disconnect":
    "Esta páxina pode perder a conexión se o servidor se apaga automaticamente.",
  "box_status.shutdown.power_off_requesting": "Waitron está a solicitar o apagado do servidor.",
  "box_status.shutdown.power_off_requested": "Waitron solicitou o apagado do servidor.",
  "box_status.shutdown.power_off_unconfirmed": "Waitron non puido confirmar o apagado automático.",
  "box_status.shutdown.power_off_manual": "Se o servidor segue acendido, apágao manualmente.",
  "box_status.shutdown.older_backup": "Para restaurar, quizais precises unha copia anterior.",
  "box_status.shutdown.cancel": "Cancela e retoma o traballo",
  "box_status.restart.title": "Reinicia o servidor",
  "box_status.restart.question": "Queres reiniciar o servidor?",
  "box_status.restart.what":
    "Waitron reiníciase no servidor. Os puntos de venda deixan de vender ata que o servidor volva estar listo.",
  "box_status.restart.stop": galicianServers["servers.handover_stop"],
  "box_status.restart.confirm": "Reinicia",
  "box_status.restart.done": "O servidor estase a reiniciar.",
  "box_status.restart.read_only":
    "Este servidor só garda unha copia de só lectura doutro servidor e non se pode reiniciar desde aquí.",
  "box_status.restart_help_label": "Cando reiniciar o servidor",
  "box_status.restart_help":
    "Reiníciao cando o indique un aviso. Os puntos de venda deixan de vender ata que o servidor volva estar listo.",
  "box_status.restart_help_guide": "Máis información sobre como reiniciar o servidor",
  "box_status.checks_unavailable":
    "Non se puideron facer algunhas comprobacións. É posible que a páxina non amose todos os problemas.",
  "box_status.other_alerts": "{count} avisos máis",
  "box_status.other_alerts_one": "1 aviso máis",
  "box_status.read_error": "Non se puido cargar o estado do servidor.",
  "box_status.alerts_unavailable": "Non se puideron cargar os avisos.",
} satisfies Partial<Record<StringKey, string>>;
