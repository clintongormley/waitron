import { galicianSignInAndShell } from "./sign-in-shell-gl.js";

export const galicianBackups = {
  "recovery_pack.title": "Paquete de recuperación",
  "recovery_pack.intro": "Garda o paquete de recuperación nun lugar seguro, lonxe do servidor.",
  "recovery_pack.none": "Aínda non se creou ningún paquete de recuperación.",
  "recovery_pack.up_to_date":
    "O paquete de recuperación {number}, creado o {date} por {name}, está ao día.",
  "recovery_pack.up_to_date_unnamed":
    "O paquete de recuperación {number}, creado o {date}, está ao día.",
  "recovery_pack.keep":
    "Conserva o paquete coa chave mestra {name} e todos os anteriores mentres gardes copias de seguridade que poidan precisar algunha desas chaves.",
  "recovery_pack.out_of_date_cloud":
    "O paquete de recuperación {number}, creado o {date}, quedou desactualizado. Non ten o código QR de Waitron Cloud.",
  "recovery_pack.out_of_date_copies":
    "O paquete de recuperación {number}, creado o {date}, quedou desactualizado. Non di onde están agora as túas copias.",
  "recovery_pack.out_of_date_cloud_copies":
    "O paquete de recuperación {number}, creado o {date}, quedou desactualizado. Non ten o código QR de Waitron Cloud nin di onde están agora as túas copias.",
  "recovery_pack.copies_unreadable":
    "Paquete de recuperación {number}, creado o {date}: o servidor non pode ler onde están agora as túas copias.",
  "recovery_pack.make_new": "Imprime o paquete de recuperación.",
  "recovery_pack.make_new_master_key": "Crea unha chave mestra nova.",
  "recovery_pack.older_key":
    "As copias de seguridade seguen usando a chave anterior ao último cambio porque o servidor non puido cargar a nova configuración.",
  "recovery_pack.row.last": "Último paquete",
  "recovery_pack.row.backup_key": "Chave das copias de seguridade",
  "recovery_pack.last_none": "Aínda ningún",
  "recovery_pack.last_value": "Paquete {number}, creado o {date} por {name}",
  "recovery_pack.last_value_unnamed": "Paquete {number}, creado o {date}",
  "recovery_pack.backup_key_changed": "Número {number}, cambiada o {date} · pegada {fingerprint}",
  "recovery_pack.backup_key_unchanged": "Número {number} · pegada {fingerprint}",
  "recovery_pack.backup_key_none": "Aínda ningunha",
  "recovery_pack.backup_key_old_master_key":
    "As copias de seguridade aínda usan unha chave derivada da chave mestra antiga.",
  "recovery_pack.change_backup_key": "Cambia a chave das copias de seguridade",
  "recovery_pack.make": "Imprime o paquete de recuperación",
  "recovery_pack.ready":
    "O paquete de recuperación {number}, creado o {date}, está listo. Imprímeo dúas veces e garda cada un baixo chave nun lugar distinto, fóra do servidor.",
  "recovery_pack.download": "Descarga o PDF",
  "recovery_pack.print": "Abre para imprimir",
  "recovery_pack.load_failed": "Non se puido cargar o paquete de recuperación.",
  "recovery_pack.row.master_key": "Chave mestra",
  "recovery_pack.master_key_in": "{name}, no paquete {number}",
  "recovery_pack.master_key_none": "Aínda ningunha",
  "recovery_pack.make_master_key": "Crea unha chave mestra nova",
  "backup.title": galicianSignInAndShell["nav.backup"],
  "backup.page.scheduled": "Copia programada",
  "backup.page.keys": "Chaves e comprobación",
  "backup.guide": "Guía das copias de seguridade",
  "backup.status_load_error": "Non se puido cargar o estado das copias de seguridade.",
  "backup.configuration.title": "Exportación da configuración",
  "backup.configuration.explanation": "As vendas non se inclúen.",
  "backup.configuration.passphrase": "Frase de acceso da exportación",
  "backup.configuration.confirm": "Confirma a frase de acceso",
  "backup.configuration.download": "Descarga a configuración",
  "backup.configuration.passphrase_error": "Usa polo menos 12 caracteres.",
  "backup.configuration.match_error": "As frases de acceso deben coincidir.",
  "backup.configuration.menu_changed": "O borrador de {menu} difire da carta publicada.",
  "backup.configuration.price_changed":
    "En {menu}, {dish} custa {draft} no borrador e {live} na carta publicada.",
  "backup.configuration.request_error": "Non se puido crear a exportación da configuración.",
  "backup.configuration.too_large": "A exportación da configuración ocupa máis de 64 MB.",
  "backup.status.state": galicianSignInAndShell["nav.backup"],
  "backup.run_now": "Fai unha copia agora",
  "backup.download.preparing": "Preparando o ficheiro…",
  "backup.download.leave":
    "O ficheiro descargarase automaticamente cando estea listo se o panel segue aberto.",
  "backup.download.notice_ready": "O ficheiro da copia de seguridade aínda non se descargou.",
  "backup.download.notice_failed": "Non se puido preparar o ficheiro da copia de seguridade.",
  "backup.download.ready": "O servidor conserva o ficheiro ata as {time}.",
  "backup.download.delete": "Elimina o ficheiro",
  "backup.download.delete_question": "Queres eliminar o ficheiro?",
  "backup.download.refused.over_limit":
    "A copia supera os 4\u00a0GB, o máximo que se pode descargar.",
  "backup.download.refused.no_room":
    "O servidor non ten espazo libre suficiente para preparar o ficheiro da copia.",
  "backup.download.refused.no_room_figures":
    "O servidor non ten espazo libre suficiente para preparar o ficheiro da copia: precisa {needed} e ten {free} libres.",
  "backup.download.refused.no_key":
    "O ficheiro non se preparou porque este servidor non ten chave das copias.",
  "backup.download.refused.older_key":
    "O ficheiro non se preparou porque as copias do servidor seguen usando a chave anterior.",
  "backup.download.refused.settings_changed":
    "O ficheiro non se preparou porque cambiaron os axustes das copias.",
  "backup.download.refused.box_restarted":
    "O servidor reiniciouse antes de que o ficheiro da copia de seguridade estivese listo.",
  "backup.status.on": "Activadas",
  "backup.status.off": "Desactivadas",
  "backup.status.last": "Última copia de seguridade",
  "backup.status.never": "Aínda non se fixo ningunha copia de seguridade",
  "backup.status.stale": "desactualizada",
  "backup.status.fresh": "ao día",
  "backup.status.fingerprint": "Pegada da chave das copias de seguridade",
  "backup.status.rotated": "Último cambio da chave",
  "backup.status.archive_current": "Copia feita coa chave actual",
  "backup.status.archive_yes": "si",
  "backup.status.archive_no": "aínda non",
  "backup.status.not_primary":
    "A configuración das copias de seguridade só se pode cambiar no servidor principal.",
  "backup.status.stored_off": "Desactivadas · consérvase o destino gardado",
  "backup.status.load_failed":
    "As copias de seguridade están desactivadas porque non se pode usar a configuración gardada.",
  "backup.reload_failed_after_save": "Gardouse a configuración, pero o servidor non puido cargala.",
  "backup.reload_failed_retry":
    "O servidor volverá tentalo no próximo arranque e cada vez que se activen, se cambien ou se desactiven as copias programadas.",
  "backup.destination.local": "Neste servidor",
  "backup.destination.off_box": "Fóra do servidor",
  "backup.destination.stored": "Gardouse unha copia coa chave actual",
  "backup.destination.failed": "Fallou a última copia neste destino",
  "backup.destination.unreadable": "Non se puido comprobar este destino",
  "backup.destination.prune_failed": "Non se puideron eliminar as copias antigas deste destino",
  "backup.destination.title": "Onde gardar as copias de seguridade",
  "backup.destination.label": "Cartafol das copias de seguridade",
  "backup.destination.folder_help":
    "Escribe unha ruta completa. As copias gardadas no disco deste servidor pérdense se falla ese disco.",
  "backup.destination.bucket": "Almacenamento fóra do servidor",
  "backup.destination.bucket_none": "Ningún",
  "backup.destination.nothing_chosen": "Escolle un destino para as copias de seguridade.",
  "backup.destination.choice_local": "Un cartafol neste servidor",
  "backup.destination.remove_cloud": "Retira Waitron Cloud",
  "backup.destination.choice_cloud": "Waitron Cloud",
  "backup.destination.choice_custom": "Almacenamento compatible con S3",
  "backup.destination.prefix_hint": "Tras restaurar, garda noutro cartafol",
  "backup.destination.secret_keep": "Déixao en branco para conservar a chave secreta gardada.",
  "backup.destination.secret_needed":
    "Cambiou o almacenamento ou a chave de acceso. Introduce a chave de acceso secreta.",
  "backup.destination.secret_characters":
    "Usa só letras sen acentos, cifras, espazos e símbolos básicos do teclado. Non uses espazos ao principio ou ao final nin comiñas simples (').",
  "backup.destination.stream_location": "As copias de seguridade gardaranse en",
  "backup.destination.folder_required": "Indica o cartafol onde gardar as copias de seguridade.",
  "backup.destination.folder_scratch_refused":
    "Este cartafol está dentro de {folder}, que o servidor baleira ao arrancar.",
  "backup.destination.folder_unreadable": "O servidor non puido ler este cartafol.",
  "backup.destination.folder_relative": "A ruta deste cartafol non é completa ou non comeza por /.",
  "backup.destination.folder_refused":
    "A ruta do cartafol non pode conter tabulacións, saltos de liña nin outros caracteres de control.",
  "backup.archive_test.timed_out": "O almacenamento tardou demasiado en responder.",
  "backup.archive_test.read_mismatch": "O ficheiro de proba lido non coincide co que se escribiu.",
  "backup.archive_test.not_listed":
    "Escribiuse o ficheiro de proba, pero o almacenamento non o mostrou na lista.",
  "backup.front.copy_on_spare": "Copia no servidor de reserva",
  "backup.front.not_configured": "Sen configurar",
  "backup.front.not_yet": "Aínda non",
  "backup.front.off": "Desactivada",
  "backup.front.failed": "Fallou",
  "backup.front.overdue": "Con atraso",
  "backup.front.stopped": "Detida",
  "backup.front.paused": "En pausa",
  "backup.front.behind": "Con atraso",
  "backup.front.unchecked": "Sen comprobar",
  "backup.front.not_connected": "Sen conexión",
  "backup.front.change_destination": "Cambia o destino",
  "backup.front.change_location": "Cambia a localización",
  "backup.front.running": "Facendo a copia…",
  "backup.front.started": "Inicio: {time}",
  "backup.front.print": "Imprime",
  "backup.front.pack_made": "Creado o {date}",
  "backup.front.pack_not_made": "Aínda non hai",
  "backup.front.pack_out_of_date": "Non está ao día",
  "backup.front.pack_keep": "As copias máis antigas só se abren cos paquetes anteriores ao {date}.",
  "backup.front.more": "Máis",
  "backup.fault.up_to_date.first": "Copias ao día",
  "backup.fault.only_on_box.first": "Copias só neste servidor",
  "backup.fault.none_yet.first": "Aínda non hai copias",
  "backup.fault.off.first": "Copias desactivadas",
  "backup.fault.not_main_box.first": "As copias fainas o servidor principal",
  "backup.fault.failed.first": "Fallou a última copia de seguridade {place}",
  "backup.fault.overdue.first": "As copias de seguridade {place} van con atraso",
  "backup.fault.not_checked.first": "Non se puideron comprobar as copias de seguridade {place}",
  "backup.fault.none_yet_place.first": "Aínda non hai copias de seguridade {place}",
  "backup.fault.cloud_disconnected.first": "Este servidor xa non está conectado a Waitron Cloud",
  "backup.fault.settings_unusable.first":
    "As copias de seguridade programadas están desactivadas porque non se puideron usar os axustes gardados",
  "backup.fault.timed_out.reason": "O almacenamento non respondeu a tempo.",
  "backup.fault.key_refused.reason": "O almacenamento rexeitou a chave de acceso.",
  "backup.fault.disk_low.first": "Non se fixo a copia de seguridade",
  "backup.fault.disk_low.reason": "Precisa {needed} de espazo libre e no disco quedan {available}.",
  "backup.fault.run_stopped.first":
    "A última copia de seguridade detívose antes de chegar a ningún destino",
  "backup.fault.run_stopped.reason": "Non se gardou ningunha copia nova. {cause}",
  "backup.fault.stream_starting.first": "Estase a iniciar a copia continua",
  "backup.fault.stream_starting_spare.first": "Estase a iniciar a copia no servidor de reserva",
  "backup.fault.stream_stopped.first": "A copia continua está detida",
  "backup.fault.stream_stopped.reason":
    "Os cambios novos non chegan á localización das copias de seguridade.{cause}",
  "backup.fault.stream_stopped_spare.first": "A copia no servidor de reserva non funciona",
  "backup.fault.stream_stopped_spare.reason":
    "Os cambios novos non chegan ao servidor de reserva.{cause}",
  "backup.fault.stream_new_key.first":
    "A copia continua precisa unha nova chave de copia de seguridade",
  "backup.fault.stream_refused.first": "Rexeitouse a copia continua",
  "backup.fault.stream_refused.reason":
    "Pode que outro servidor estea a gardar a copia deste local na mesma localización das copias de seguridade.",
  "backup.fault.stream_refused_spare.first": "Rexeitouse a copia no servidor de reserva",
  "backup.fault.stream_settings.first": "A copia continua non se iniciou",
  "backup.fault.stream_settings.reason": "Non se puideron usar con seguridade os seus axustes.",
  "backup.fault.stream_settings_folder.reason":
    "O cartafol da localización das copias de seguridade contén unha copia que Waitron non pode usar.",
  "backup.fault.stream_settings_spare.first": "A copia no servidor de reserva non se iniciou",
  "backup.fault.stream_settings_spare.reason":
    "Non se puido usar con seguridade a configuración deste servidor. É un fallo de Waitron ou da instalación deste servidor. Reinicialo non resolve o fallo.",
  "backup.fault.location_refused.first":
    "A localización das copias de seguridade está a rexeitar este servidor",
  "backup.fault.location_refused.reason":
    "Pode que a súa chave de acceso xa non funcione ou que a localización xa non admita a comprobación coa que Waitron impide que dous servidores sobrescriban as súas copias.",
  "backup.fault.location_refused_spare.first": "O servidor de reserva non recibe os datos do local",
  "backup.fault.location_refused_spare.reason":
    "Este servidor non pode contactar con el, ou o servidor de reserva rexeita este servidor.",
  "backup.fault.stream_paused.first": "A copia continua está en pausa",
  "backup.fault.stream_paused.reason":
    "O servidor leva tanto tempo sen poder acceder á localización das copias de seguridade que deixou de copiar para protexer o seu disco.",
  "backup.fault.stream_paused_spare.first": "A copia no servidor de reserva está en pausa",
  "backup.fault.stream_paused_spare.reason":
    "Este servidor leva tanto tempo sen poder contactar co de reserva que deixou de copiar para protexer o seu disco.",
  "backup.fault.stream_behind.first": "A copia continua leva {minutes} minutos de atraso",
  "backup.fault.stream_behind.reason": "Aínda non inclúe as vendas máis recentes.",
  "backup.fault.stream_behind_spare.first":
    "A copia no servidor de reserva leva {seconds} segundos de atraso",
  "backup.fault.older_key.first":
    "As copias de seguridade seguen usando a chave anterior ao último cambio",
  "backup.fault.no_master_key.first": "Non hai chave mestra",
  "backup.fault.pack_none.first": "Falta o paquete de recuperación",
  "backup.fault.pack_old.first": "O paquete de recuperación non está ao día",
  "backup.fault.pack_copies.reason": "Non di onde están agora as túas copias.",
  "backup.fault.pack_cloud.reason": "Fáltalle o código QR de Waitron Cloud.",
  "backup.fault.pack_unreadable.reason": "O servidor non pode ler onde están agora as túas copias.",
  "backup.fault.sealed_state.first":
    "O servidor non puido actualizar a copia cifrada das súas chaves e dos seus axustes que garda cos teus datos",
  "backup.fault.old_copies_kept.first":
    "Non se eliminan as copias antigas da localización das copias de seguridade",
  "backup.fault.old_copies_kept_spare.first":
    "Non se eliminan as copias antigas do servidor de reserva",
  "backup.fault.first_start_failed.first":
    "Este servidor non puido acabar de se configurar despois da restauración",
  "backup.schedule.title": "Cando facer as copias de seguridade",
  "backup.schedule.days": "Días",
  "backup.schedule.days_daily": "Todos os días",
  "backup.schedule.use_daily": "Fai unha copia todos os días",
  "backup.schedule.days_pick": "Escolle os días",
  "backup.schedule.time": "Hora",
  "backup.schedule.time_auto": "Deixa que escolla o servidor (tras o peche e os informes do día)",
  "backup.schedule.time_fixed": "A unha hora fixa",
  "backup.schedule.at": "Hora do día",
  "backup.schedule.at_required": "Indica unha hora do día.",
  "backup.retention.count": "Conserva como máximo (copias)",
  "backup.retention.days": "Elimina as copias de máis de (días)",
  "backup.retention_invalid": "Escribe un número enteiro a partir de 1.",
  "backup.apply": "Activa as copias de seguridade",
  "backup.edit.button": "Cambia o destino ou o horario",
  "backup.edit.title": "Cambia a configuración das copias",
  "backup.edit.save": "Garda os cambios",
  "backup.edit.cancel": "Cancela",
  "backup.turn_off.button": "Desactiva as copias programadas",
  "backup.turn_off.confirm": "Queres desactivar as copias programadas?",
  "backup.turn_off.explain":
    "As copias programadas detéñense. Consérvanse o destino gardado, a chave de cifrado e todas as copias xa gardadas.",
  "backup.turn_off.cancel": "Cancela",
  "backup.weekday.mon": "Lun",
  "backup.weekday.tue": "Mar",
  "backup.weekday.wed": "Mér",
  "backup.weekday.thu": "Xov",
  "backup.weekday.fri": "Ven",
  "backup.weekday.sat": "Sáb",
  "backup.weekday.sun": "Dom",
  "stream.settings_load_error":
    "Non se puido cargar a configuración da localización das copias de seguridade.",
  "stream.explanation":
    "O servidor envía cada cambio en poucos segundos á túa localización das copias de seguridade, un almacenamento compatible con S3 que che pertence. Se perdes o servidor, podes reconstruílo noutro co paquete de recuperación.",
  "stream.not_primary":
    "Só o servidor principal envía a copia á túa localización das copias de seguridade.",
  "stream.settings_incomplete":
    "A configuración gardada da localización das copias de seguridade está incompleta.",
  "stream.status.state": "Copia continua",
  "stream.state.opening": "Iniciando",
  "stream.state.streaming": "Activada",
  "stream.state.paused": "En pausa · non se pode acceder á localización das copias de seguridade",
  "stream.state.not_running": "Detida",
  "stream.status.lag": "Cambios pendentes na localización das copias de seguridade",
  "stream.status.lag_none": "Ningún",
  "stream.status.lag_under_minute": "Menos dun minuto de espera",
  "stream.status.lag_minutes": "{minutes} min de espera",
  "stream.status.last": "Última copia confirmada",
  "stream.status.never": "Aínda ningunha",
  "stream.status.bucket_check": "Comprobación da localización das copias de seguridade",
  "stream.form.endpoint": "Enderezo de conexión (en branco para Amazon S3)",
  "stream.form.region": "Rexión",
  "stream.form.bucket": "Nome do depósito",
  "stream.form.prefix": "Cartafol (opcional)",
  "stream.form.access_key_id": "Identificador da chave de acceso",
  "stream.form.secret_access_key": "Chave de acceso secreta",
  "stream.form.region_required": "Indica a rexión.",
  "stream.form.bucket_required": "Indica o nome do depósito.",
  "stream.form.access_key_id_required": "Introduce o identificador da chave de acceso.",
  "stream.form.secret_access_key_required": "Introduce a chave de acceso secreta.",
  "stream.form.show_secret": "Mostra a chave de acceso secreta",
  "stream.form.hide_secret": "Agocha a chave de acceso secreta",
  "stream.form.endpoint_invalid":
    "Escribe o enderezo completo, comezando por https:// ou http://, sen nome de usuario, contrasinal, ? nin #.",
  "stream.form.test": "Proba",
  "stream.form.save": "Garda e activa",
  "stream.form.encryption_setting":
    "Ao gardar, é posible que se permita usar chaves de cifrado propias na configuración da localización das copias de seguridade. O cambio mantense se falla unha comprobación posterior.",
  "stream.form.cancel": "Cancela",
  "stream.form.test_passed":
    "A localización das copias de seguridade superou as comprobacións de acceso, escritura segura e cifrado.",
  "stream.field.bucket_characters": "Usa só letras minúsculas, cifras, puntos e guións.",
  "stream.field.prefix_folders":
    "A ruta non pode ter dúas barras seguidas nin cartafoles chamados «.» ou «..».",
  "stream.field.key_characters":
    "Usa só letras sen acentos, cifras, espazos e símbolos básicos do teclado. Non uses comiñas simples (').",
  "stream.field.check": "Comproba este valor.",
  "stream.error.recovery_key_too_short":
    "A chave das copias de seguridade deste servidor é demasiado curta para a copia continua.",
  "stream.change": "Cambia a localización das copias de seguridade",
  "stream.turn_off": "Desactiva",
  "stream.restart": "Volve iniciar a copia",
  "stream.turn_off_confirm": "Queres desactivar esta copia?",
  "stream.probe.encryption_blocked": "A súa configuración bloquea as chaves de cifrado propias.",
  "stream.probe.encryption_unavailable":
    "A localización das copias de seguridade rexeitou a comprobación de cifrado.",
  "stream.probe.encryption_ignored":
    "Este provedor permite ler un ficheiro sen a súa chave de cifrado.",
  "stream.probe.access_denied":
    "A localización das copias de seguridade rexeitou esta chave de acceso.",
  "stream.probe.conditional_write_unsupported":
    "Este almacenamento non admite a comprobación de escritura segura que precisa Waitron.",
  "stream.probe.write_failed":
    "Non se puido escribir un ficheiro de proba na localización das copias de seguridade.",
  "stream.probe.read_mismatch":
    "O ficheiro de proba lido na localización das copias de seguridade non coincide co que se escribiu.",
  "stream.probe.list_failed":
    "Non se puido listar o contido da localización das copias de seguridade. A chave precisa permiso para facer a listaxe.",
  "stream.probe.create_only_ignored":
    "A localización das copias de seguridade substituíu un ficheiro que debía protexer. Non pode impedir que dous servidores escriban ao mesmo tempo.",
  "stream.probe.fresh_version_refused":
    "A localización das copias de seguridade rexeitou unha escritura segura que debía aceptar.",
  "stream.probe.if_match_ignored":
    "A localización das copias de seguridade permitiu sobrescribir un ficheiro que cambiara. Non pode impedir que dous servidores escriban ao mesmo tempo.",
  "stream.probe.delete_failed":
    "Non se puido eliminar o ficheiro de proba da localización das copias de seguridade.",
  "stream.probe.batch_delete_refused":
    "Non se puido eliminar o ficheiro de proba como na limpeza diaria das copias antigas, que elimina varios ficheiros nunha soa solicitude.",
};
