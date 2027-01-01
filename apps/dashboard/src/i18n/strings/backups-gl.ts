import { galicianSignInAndShell } from "./sign-in-shell-gl.js";

export const galicianBackups = {
  "recovery_pack.title": "Paquete de recuperación",
  "recovery_pack.older_key":
    "As copias de seguridade seguen usando a chave anterior ao último cambio porque o servidor non puido cargar a nova configuración.",
  "recovery_pack.row.made": "Creado",
  "recovery_pack.row.maker": "Creado por",
  "recovery_pack.row.number": "Número do paquete",
  "recovery_pack.row.backup_key": "Chave das copias de seguridade",
  "recovery_pack.backup_key_changed": "Número {number}, cambiada o {date} · pegada {fingerprint}",
  "recovery_pack.backup_key_unchanged": "Número {number} · pegada {fingerprint}",
  "recovery_pack.backup_key_none": "Aínda ningunha",
  "recovery_pack.backup_key_old_master_key":
    "As copias de seguridade aínda usan unha chave derivada da chave mestra antiga.",
  "recovery_pack.change_backup_key": "Cambia a chave das copias de seguridade",
  "recovery_pack.make": "Imprime o paquete de recuperación",
  "recovery_pack.ready":
    "Imprímeo dúas veces e garda cada un baixo chave nun lugar distinto, fóra do servidor.",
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
  "backup.configuration.no_pay":
    "A exportación da configuración non inclúe os salarios porque non tes permiso para velos.",
  "backup.configuration.passphrase": "Frase de acceso da exportación",
  "backup.configuration.confirm": "Confirma a frase de acceso",
  "backup.configuration.download": "Descarga a configuración",
  "backup.configuration.passphrase_error": "Usa polo menos 12 caracteres.",
  "backup.configuration.match_error": "As frases de acceso deben coincidir.",
  "backup.configuration.menu_changed":
    "Non se xerou a exportación da configuración porque {menu} ten cambios pendentes que aínda non se publicaron.",
  "backup.configuration.price_changed":
    "Non se xerou a exportación da configuración porque {dish} custa {draft} no borrador de {menu}, pero {live} na carta publicada.",
  "backup.configuration.request_error":
    "Non se puido xerar a exportación da configuración. Non se cambiou nada neste servidor. Preme «Descarga a configuración» para tentalo de novo.",
  "backup.configuration.too_large":
    "Non se pode descargar esta exportación da configuración porque o ficheiro supera os 64 MB, o máximo que pode cargar un servidor.",
  "backup.run_now": "Fai unha copia agora",
  "backup.download.leave":
    "O ficheiro descargarase automaticamente cando estea listo se o panel segue aberto.",
  "backup.download.preparing": "Xerando o ficheiro da copia…",
  "backup.download.page.leave":
    "O ficheiro da copia descargarase automaticamente cando estea listo se o panel segue aberto.",
  "backup.download.notice_ready":
    "O ficheiro da copia de seguridade está listo, pero aínda non se descargou.",
  "backup.download.ready": "Este servidor conserva o ficheiro da copia ata as {time}.",
  "backup.download.delete": "Elimina o ficheiro da copia",
  "backup.download.delete_question": "Queres eliminar o ficheiro da copia?",
  "backup.download.page.unknown":
    "Non se puido xerar o ficheiro da copia de seguridade. As copias que xa tes non se ven afectadas.",
  "backup.download.page.over_limit":
    "Non se pode descargar o ficheiro da copia de seguridade porque superaría os 4 GB, o máximo. As copias que xa tes non se ven afectadas.",
  "backup.download.page.no_room":
    "Non se puido xerar o ficheiro da copia porque este servidor non ten espazo libre abondo no disco. Libera espazo no disco deste servidor.",
  "backup.download.page.no_room_figures":
    "O ficheiro da copia precisa {needed} libres no disco, pero só hai {free}. Libera espazo no disco deste servidor.",
  "backup.download.page.no_key":
    "Non se puido xerar o ficheiro da copia porque este servidor non ten unha chave das copias que poida usar. Configura as chaves en «Chaves e comprobación».",
  "backup.download.page.older_key":
    "Non se puido xerar o ficheiro da copia porque as copias deste servidor aínda usan a chave anterior. Actualiza a chave das copias en «Chaves e comprobación».",
  "backup.download.page.settings_changed":
    "Non se xerou o ficheiro da copia porque se cambiaron os axustes ou as chaves das copias.",
  "backup.download.page.box_restarted":
    "Non se xerou o ficheiro da copia porque este servidor se reiniciou.",
  "backup.download.page.retry": "Preme «{button}».",
  "backup.download.page.go": "Preme «{button}» para tentalo de novo.",
  "backup.status.not_primary":
    "A configuración das copias de seguridade só se pode cambiar no servidor principal.",
  "backup.reload_failed_after_save":
    "Gardáronse os cambios, pero este servidor non os puido cargar. As copias programadas poden estar desactivadas ata que se cargue a nova configuración.",
  "backup.reload_failed_retry":
    "Este servidor volverá tentalo cando se reinicie ou cando se garde de novo a configuración das copias programadas.",
  "backup.destination.local": "Neste servidor",
  "backup.destination.prune_failed": "Non se puideron eliminar as copias antigas deste destino",
  "backup.destination.title": "Onde",
  "backup.destination.label": "Cartafol das copias de seguridade",
  "backup.destination.bucket": "Almacenamento fóra do servidor",
  "backup.destination.bucket_none": "Ningún",
  "backup.destination.choice_local": "Un cartafol neste servidor",
  "backup.destination.remove_cloud": "Retira Waitron Cloud",
  "backup.destination.stop_cloud_copy":
    "Ao gardar esta configuración tamén se detén a copia en directo en Waitron Cloud.",
  "backup.front.next_backup": "Próxima copia",
  "backup.destination.weekly": "semanal",
  "backup.destination.choice_cloud": "Waitron Cloud",
  "backup.destination.choice_custom": "Almacenamento compatible con S3",
  "backup.destination.secret_keep":
    "Deixa o campo baleiro para conservar a chave de acceso secreta gardada.",
  "backup.destination.secret_refused":
    "A chave de acceso secreta gardada é doutro almacenamento ou doutro ID de chave de acceso, polo que non se gardou esta configuración. Introduce a chave de acceso secreta.",
  "backup.destination.secret_characters":
    "Usa só letras sen acentos, cifras, espazos e símbolos básicos do teclado. Non uses espazos ao principio ou ao final nin comiñas simples (').",
  "backup.destination.folder_scratch_refused":
    "Este cartafol está dentro de {folder}, que se baleira cada vez que arranca este servidor, polo que se borrarían as copias gardadas alí. Escolle outro cartafol.",
  "backup.destination.folder_unreadable":
    "Este servidor non puido ler este cartafol, polo que non se gardou esta configuración. Comproba a ruta e o disco.",
  "backup.destination.folder_relative": "Introduce a ruta completa do cartafol, comezando por /.",
  "backup.destination.folder_refused":
    "A ruta do cartafol non pode conter tabulacións, saltos de liña nin outros caracteres de control.",
  "backup.archive_test.timed_out":
    "A proba esgotou o tempo tras 30 segundos. Comproba que este servidor e o almacenamento estean en liña e poidan comunicarse e volve gardar a configuración.",
  "backup.archive_test.read_mismatch":
    "Gardouse o ficheiro de proba, pero o almacenamento devolveu un contido distinto. Revisa a configuración do almacenamento ou configura outro.",
  "backup.archive_test.not_listed":
    "Gardouse o ficheiro de proba, pero o almacenamento non o incluíu na lista de ficheiros. Revisa a configuración do almacenamento ou configura outro.",
  "backup.front.last_backup": "Última copia",
  "backup.front.not_configured": "Sen configurar",
  "backup.front.not_yet": "Aínda non",
  "backup.front.off": "Desactivada",
  "backup.front.failed": "Fallou",
  "backup.front.overdue": "Con atraso",
  "backup.front.unchecked": "Sen comprobar",
  "backup.front.not_connected": "Sen conexión",
  "backup.front.change_destination": "Cambia o destino",
  "backup.front.change_location": "Cambia a localización",
  "backup.front.running": "Facendo a copia…",
  "backup.front.started": "Inicio: {time}",
  "backup.front.print": "Imprime",
  "backup.front.pack_made": "Xerado o {date}",
  "backup.front.pack_not_made": "Aínda non se xerou",
  "backup.front.pack_out_of_date": "Non está ao día",
  "backup.front.pack_keep":
    "As copias gardadas antes do {date} só se abren cun paquete de recuperación anterior a esa data.",
  "backup.front.more": "Máis",
  "backup.fault.up_to_date.first": "Copias ao día",
  "backup.fault.copy_up_to_date.first": "Copia en directo ao día",
  "backup.fault.copy_up_to_date_spare.first": "Copia no servidor de reserva ao día",
  "backup.fault.copy_not_configured.first": "Copia en directo sen configurar",
  "backup.fault.copy_off.first": "Copia en directo desactivada",
  "backup.fault.only_on_box.first": "Copias só neste servidor",
  "backup.fault.none_yet.first": "Aínda non hai copias",
  "backup.fault.off.first": "Copias desactivadas",
  "backup.fault.scheduled_off.first": "Copias programadas desactivadas",
  "backup.fault.not_main_box.first": "As copias fanse no servidor principal",
  "backup.fault.failed.first": "Fallou a última copia de seguridade {place}",
  "backup.fault.overdue.first": "As copias de seguridade {place} van con atraso",
  "backup.fault.not_checked.first": "Non se puideron comprobar as copias de seguridade {place}",
  "backup.fault.none_yet_place.first": "Aínda non hai copias de seguridade {place}",
  "backup.fault.cloud_not_reached.first": "As copias non chegan a Waitron Cloud",
  "backup.fault.cloud_disconnected.first": "Este servidor xa non está conectado a Waitron Cloud",
  "backup.fault.cloud_disconnected.reason":
    "Os cambios e as copias novas deste servidor non se están a gardar en Waitron Cloud, pero podes seguir vendendo.",
  "backup.fault.cloud_reconnect.reason": "Preme «Volve conectar» para retomalos.",
  "backup.fault.cloud_demo.reason": "Escolle outro destino con «Cambia o destino».",
  "backup.fault.cloud_elsewhere.reason":
    "Este local púxose en marcha noutro servidor, polo que este non pode gardar copias en Waitron Cloud.",
  "backup.fault.cloud_elsewhere_action.reason":
    "Configura outra localización ou outro destino para este servidor.",
  "backup.fault.settings_unusable.first":
    "As copias de seguridade programadas están desactivadas porque este servidor non puido usar os axustes gardados",
  "backup.fault.settings_unusable.reason":
    "As copias que xa tes non se ven afectadas. Revisa os axustes e preme «Activa as copias de seguridade» para retomar as copias programadas.",
  "backup.fault.key_refused.reason":
    "O almacenamento fóra do servidor rexeitou a chave de acceso deste servidor, polo que esta copia non se gardou alí. As copias que xa tes non se ven afectadas.",
  "backup.fault.key_retry.reason": "Preme «Fai unha copia agora» para probar os axustes gardados.",
  "backup.fault.key_change.reason": "Configura unha chave de acceso nova con «Cambia o destino».",
  "backup.fault.timed_out_saving.reason":
    "Esgotouse o tempo para gardar esta copia no almacenamento fóra do servidor. Comproba que tanto este servidor como o almacenamento estean en liña e poidan comunicarse. As copias retomaranse automaticamente á seguinte hora programada.",
  "backup.fault.timed_out_saving_folder.reason":
    "Esgotouse o tempo para gardar esta copia no cartafol deste servidor. Comproba o disco onde está o cartafol. As copias retomaranse automaticamente á seguinte hora programada.",
  "backup.fault.timed_out_listing.reason":
    "Esgotouse o tempo para ler a lista de copias que hai alí e este servidor non sabe se están ao día. As copias que xa tes non se ven afectadas. Comproba que tanto este servidor como o almacenamento estean en liña e volve abrir esta páxina.",
  "backup.fault.timed_out_deleting.reason":
    "Esgotouse o tempo para borrar as copias antigas. Gardouse a copia nova. Este servidor borrará as antigas despois da seguinte copia.",
  "backup.fault.timed_out_listing_folder.reason":
    "Esgotouse o tempo para ler a lista de copias deste cartafol e o servidor non sabe se están ao día. As copias existentes non se ven afectadas. Comproba que se pode acceder ao cartafol e volve abrir esta páxina.",
  "backup.fault.disk_low.first":
    "A última copia de seguridade non se gardou porque o disco deste servidor está demasiado cheo",
  "backup.fault.disk_low.reason":
    "Esta copia precisaba {needed} libres no disco, pero só había {available}. Libera espazo no disco deste servidor. As copias retomaranse automaticamente á seguinte hora programada.",
  "backup.fault.run_stopped.first": "A última copia de seguridade fallou antes de gardarse",
  "backup.fault.run_stopped.reason":
    "Esta copia non se gardou en ningún destino. As copias que xa tes non se ven afectadas. {cause}",
  "backup.fault.stream_starting.first": "Estase a iniciar a copia en directo",
  "backup.fault.stream_starting_spare.first": "Estase a iniciar a copia no servidor de reserva",
  "backup.fault.stream_stopped_cloud.reason":
    "Os cambios novos non se están a gardar en Waitron Cloud.{cause}",
  "backup.fault.stream_stopped.first": "A copia en directo está detida",
  "backup.fault.stream_stopped.reason":
    "Os cambios novos non se están a gardar na localización da copia de seguridade.{cause}",
  "backup.fault.stream_stopped_spare.first": "A copia no servidor de reserva non funciona",
  "backup.fault.stream_stopped_spare.reason":
    "Os cambios novos non se están a gardar no servidor de reserva.{cause}",
  "backup.fault.stream_new_key.first":
    "As copias en directo detivéronse porque a chave das copias deste servidor é dun tipo antigo",
  "backup.fault.stream_new_key.reason":
    "Podes seguir vendendo. Cambia a chave das copias en «Chaves e comprobación» para retomar as copias en directo. Se aínda non tes unha chave mestra, crea unha primeiro.",
  "backup.fault.stream_refused.first": "Este servidor detivo a súa copia en directo",
  "backup.fault.stream_refused_spare.first":
    "Este servidor deixou de copiar no servidor de reserva",
  "backup.fault.stream_settings.first": "A copia en directo non se iniciou",
  "backup.fault.stream_settings.reason":
    "Este servidor non puido usar os axustes gardados da copia en directo, polo que os cambios novos non se están a gardar alí. Podes seguir vendendo. Volve introducir os axustes con «Cambia a localización» en Copia en directo para iniciar as copias en directo.",
  "backup.fault.stream_settings_folder.reason":
    "O cartafol da localización da copia de seguridade contén unha copia doutro local ou unha copia que esta versión de Waitron non pode usar. Esa copia non se modificou. Configura un cartafol sen usar con «Cambia a localización» en Copia en directo para iniciar as copias en directo.",
  "backup.fault.stream_settings_spare.first": "A copia no servidor de reserva non se iniciou",
  "backup.fault.stream_settings_cloud.reason":
    "Este servidor non puido usar os axustes da copia en directo que recibiu de Waitron Cloud, polo que os cambios novos non se están a gardar alí. Podes seguir vendendo.",
  "backup.fault.stream_settings_spare.reason":
    "Este servidor non puido usar os seus propios axustes para copiar no servidor de reserva. Podes seguir vendendo, pero os cambios novos non se están a gardar no servidor de reserva. Reiniciar este servidor non resolverá o problema.",
  "backup.fault.location_refused_cloud.first": "Waitron Cloud está a rexeitar este servidor",
  "backup.fault.location_refused_cloud.reason":
    "Pode que os cambios novos non se garden en Waitron Cloud, pero podes seguir vendendo. Este servidor seguirá tentándoo automaticamente.",
  "backup.fault.stream_refused_cloud.reason":
    "Pode que outro servidor gardase un ficheiro na copia en directo deste local en Waitron Cloud. As copias en directo deste servidor puxéronse en pausa para non sobrescribir os ficheiros do outro. Se este servidor segue atendendo o local, configura outra localización con «Cambia a localización» en Copia en directo.",
  "backup.fault.location_refused.first":
    "A localización das copias de seguridade está a rexeitar este servidor",
  "backup.fault.location_refused.reason":
    "Pode que a chave de acceso xa non sexa válida ou que a localización da copia de seguridade non superase unha comprobación de seguridade. Podes seguir vendendo, pero pode que os cambios novos non se garden alí. Este servidor seguirao intentando automaticamente. Se a mensaxe persiste, configura unha nova chave de acceso ou localización con «Cambia a localización» en Copia en directo.",
  "backup.fault.location_refused_spare.first":
    "O servidor de reserva non está a recibir os datos deste local",
  "backup.fault.location_refused_spare.reason":
    "Este servidor non pode contactar co servidor de reserva ou o de reserva rexéitao. Podes seguir vendendo. Comproba que os dous servidores estean acendidos e conectados á rede. A copia retomarase automaticamente.",
  "backup.fault.stream_paused.first": "A copia en directo está en pausa",
  "backup.fault.stream_paused.reason":
    "As copias en directo puxéronse en pausa para evitar que se encha o disco deste servidor. Comproba que tanto este servidor como a localización das copias de seguridade estean en liña. As copias en directo retomaranse automaticamente.",
  "backup.fault.stream_paused_cloud.reason":
    "As copias en directo en Waitron Cloud puxéronse en pausa para evitar que se encha o disco deste servidor. Comproba que este servidor estea en liña. As copias en directo retomaranse automaticamente.",
  "backup.fault.stream_paused_spare.first": "A copia no servidor de reserva está en pausa",
  "backup.fault.stream_paused_spare.reason":
    "A copia púxose en pausa para evitar que se encha o disco deste servidor. Comproba que os dous servidores estean acendidos e conectados á rede. A copia retomarase automaticamente.",
  "backup.fault.stream_behind.first": "A copia en directo leva {minutes} minutos de atraso",
  "backup.fault.stream_behind.reason":
    "Pode que os últimos cambios deste servidor, incluídas as vendas, aínda non estean na copia en directo. A copia en directo poñerase ao día automaticamente. Se o atraso segue a medrar, comproba a conexión a internet deste servidor.",
  "backup.fault.stream_behind_spare.first":
    "A copia no servidor de reserva leva {seconds} segundos de atraso",
  "backup.fault.older_key.first":
    "As copias seguen usando a chave anterior porque este servidor non puido cargar a nova",
  "backup.fault.no_master_key.first": "Non hai chave mestra",
  "backup.fault.pack_copies.reason":
    "As localizacións das copias cambiaron desde que se xerou este paquete de recuperación. Este paquete segue abrindo as túas copias, pero pode que non indique as localizacións actuais. Imprime un paquete de recuperación actualizado.",
  "backup.fault.pack_cloud.reason":
    "Este paquete de recuperación non contén o código QR para poñer en marcha o local en Waitron Cloud. Imprime un paquete de recuperación actualizado.",
  "backup.fault.pack_unreadable.reason":
    "Este servidor non puido ler os axustes gardados das copias e non pode comprobar se este paquete de recuperación indica as localizacións correctas. Este paquete segue abrindo as túas copias. Volve gardar os axustes das copias para solucionalo.",
  "backup.fault.older_key.reason":
    "As copias séguense gardando. Reinicia este servidor ou volve gardar os axustes das copias programadas para cargar a chave nova.",
  "backup.fault.pack_not_received.reason":
    "Necesitas o paquete de recuperación para abrir as copias noutro servidor. Descarga un paquete de recuperación novo desde Resumo.",
  "backup.go_live.pack_not_received":
    "O paquete de recuperación non se descargou, imprimiu nin copiou. Necesitas o paquete de recuperación para abrir as copias noutro servidor.",
  "backup.fault.pack_not_received.first":
    "O paquete de recuperación non se descargou, imprimiu nin copiou",
  "backup.schedule.title": "Cando",
  "backup.schedule.days": "Días",
  "backup.schedule.days_daily": "Todos os días",
  "backup.schedule.use_daily": "Fai unha copia todos os días",
  "backup.schedule.days_pick": "Escolle os días",
  "backup.schedule.time": "Hora",
  "backup.schedule.time_auto": "Tras o peche",
  "backup.schedule.time_fixed": "A unha hora fixa",
  "backup.schedule.invalid_time": "Introduce unha hora válida.",
  "backup.schedule.at": "Hora do día",
  "backup.retention.count": "Conserva como máximo (copias)",
  "backup.retention.days": "Elimina as copias de máis de (días)",
  "backup.retention_invalid": "Escribe un número enteiro a partir de 1.",
  "backup.apply": "Activa as copias de seguridade",
  "backup.edit.save": "Garda os cambios",
  "backup.edit.cancel": "Cancela",
  "backup.turn_off.button": "Desactiva",
  "backup.turn_off.confirm": "Queres desactivar as copias programadas?",
  "backup.turn_off.explain":
    "Deteranse as copias programadas. Non se borrarán as copias que xa tes.",
  "backup.turn_off.explain_cloud":
    "Deteranse as copias programadas e as copias en directo en Waitron Cloud, polo que non se copiará ningún cambio novo. Non se borrarán as copias que xa tes.",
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
  "stream.not_primary":
    "Só o servidor principal envía a copia á túa localización das copias de seguridade.",
  "stream.settings_incomplete":
    "A configuración gardada da localización das copias de seguridade está incompleta.",
  "stream.status.state": "Copia en directo",
  "stream.state.opening": "Iniciando",
  "stream.state.streaming": "Activada",
  "stream.paused": "En pausa",
  "stream.behind": "Con atraso",
  "stream.state.not_running": "Detida",
  "stream.status.lag": "Cambios por copiar",
  "stream.status.lag_none": "Ningún",
  "stream.status.lag_under_minute": "Menos dun minuto de espera",
  "stream.status.lag_minutes": "{minutes} min de espera",
  "stream.status.last": "Última copia confirmada",
  "stream.form.endpoint": "Enderezo (en branco para Amazon S3)",
  "stream.form.region": "Rexión",
  "stream.form.bucket": "Nome do depósito",
  "stream.form.prefix": "Cartafol (opcional)",
  "stream.form.access_key_id": "Identificador da chave de acceso",
  "stream.form.secret_access_key": "Chave de acceso secreta",
  "stream.form.show_secret": "Mostra a chave de acceso secreta",
  "stream.form.hide_secret": "Agocha a chave de acceso secreta",
  "stream.form.endpoint_invalid":
    "Escribe o enderezo completo, comezando por https:// ou http://, sen nome de usuario, contrasinal, ? nin #.",
  "stream.form.test": "Proba",
  "stream.form.save": "Garda e activa",
  "stream.form.encryption_setting":
    "Gardar pode cambiar os axustes do teu almacenamento, aínda que despois falle a comprobación.",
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
    "A chave das copias de seguridade deste servidor é demasiado curta para a copia en directo.",
  "stream.location": "Localización das copias de seguridade",
  "stream.stopped": "Detida",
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
