import type { restoreEn } from "./restore.js";

export const restoreGl: Record<keyof typeof restoreEn, string> = {
  "restore.allocation_invalid":
    "Este servidor non puido xerar a nova numeración das facturas, polo que non se restaurou nada. Téntao de novo.",
  "restore.allocation_key_missing": "Introduce a chave mestra da copia elixida.",
  "restore.preview_action": "Revisa a copia",
  "restore.preview_business": "Empresa",
  "restore.preview_venue": "Local",
  "restore.preview_date": "Data da copia de seguridade",
  "restore.preview_node_key": "Chave mestra",
  "restore.preview_node": "Servidor",
  "restore.facts.may_be_missing": "Poden faltar vendas e cambios recentes.",
  "restore.facts.missing":
    "Esta copia de seguridade non inclúe as vendas nin os cambios posteriores ao {time}.",
  "restore.facts.keep":
    "Quizais a AEAT tampouco teña esas vendas. Conserva os tíckets en papel e o diñeiro do caixón.",
  "restore.facts.date_unknown": "Descoñecida",
  "restore.facts.live_backup": "Copia en directo",
  "restore.facts.weekly": "Copia semanal",
  "restore.facts.monthly": "Copia mensual",
  "restore.facts.mode": "Modo",
  "restore.facts.more": "Máis sobre esta copia",
  "restore.facts.key_note":
    "O local restaurado usa esta chave mestra. Gárdaa co seu paquete de recuperación.",
  "restore.facts.country": "País",
  "restore.facts.time_zone": "Fuso horario",
  "restore.review.heading": "Restaurar esta copia de seguridade?",
  "restore.review.replaces":
    "Este servidor recibe a carta, o persoal, a configuración e as vendas desta copia. O que xa teña substitúese.",
  "restore.review.newer": "Ningún outro servidor activo ten vendas máis recentes.",
  "restore.review.newer_why": "Un servidor de reserva pode telo. Perderíanse.",
  "restore.review.alone":
    "Ninguén máis está configurando nin restaurando un servidor desta empresa.",
  "restore.review.alone_why": "Duas facturas poderían ter o mesmo número.",
  "restore.review.newer_live_copy":
    "A copia de seguridade en directo é máis recente ca a que escolliches.",
  "restore.review.live_newer":
    "A copia de seguridade en directo actualizouse despois de se xerar este ficheiro de copia de seguridade.",
  "restore.review.use_live": "Usa a copia en directo",
  "restore.review.other_key": "Esta copia necesita outra chave mestra",
  "restore.cannot.heading": "Este servidor non pode restaurar esta copia",
  "restore.cannot.reason":
    "Este servidor non pode usar a configuración de facturación desta copia de seguridade. Escolle outra copia.",
  "restore.cannot.another": "Escolle outra copia",
  "restore.wait.heading": "Preparando a restauración",
  "restore.wait.cancel": "Cancela",
  "restore.preview_no_master_key":
    "Esta copia de seguridade non inclúe unha chave mestra, polo que non se pode restaurar. Escolle outra copia.",
  "restore.preview_file_error":
    "Este servidor non puido abrir este ficheiro de copia de seguridade. Comproba a chave mestra ou escolle outro ficheiro.",
  "restore.heading": "Restaura desde unha copia de seguridade",
  "restore.replace_warning": "A restauración substitúe a base de datos que xa está neste servidor.",
  "restore.cloud_restore": "Restaura desde Waitron Cloud",
  "restore.backup_file": "Ficheiro de copia de seguridade",
  "restore.backup_file_help_label": "Axuda sobre o ficheiro de copia de seguridade",
  "restore.backup_file_help":
    "A lista amosa os ficheiros de copia de seguridade das memorias USB ou discos conectados a este servidor, e o ficheiro que subas. Escolle a copia do servidor que estás recuperando. Un ficheiro de máis de 4\u00a0GB necesita unha memoria USB.",
  "restore.backup": "Copia de seguridade",
  "restore.show_more": "Amosa máis",
  "restore.drive.look_again": "Busca de novo",
  "restore.drive.none_found":
    "Non se atoparon ficheiros de copia de seguridade nas unidades USB conectadas a este servidor. Conecta a unidade coa copia e preme «Busca de novo».",
  "restore.drive.none_found_spare":
    "Non se atoparon ficheiros de copia de seguridade nas unidades USB conectadas a este servidor de reserva. Conecta a unidade coa copia e preme «Busca de novo».",
  "restore.drive.busy":
    "Este servidor está ocupado con outra solicitude e non puido buscar ficheiros de copia de seguridade. Agarda un momento e preme «Busca de novo».",
  "restore.drive.unavailable":
    "Este servidor non pode ler unidades USB, polo que non pode amosar a lista dos ficheiros de copia de seguridade que conteñen.",
  "restore.drive.failed":
    "Este servidor non puido ler as unidades USB. Desconecta a unidade, volve conectala e preme «Busca de novo».",
  "restore.drive.load_failed":
    "Non se puido cargar a lista de ficheiros de copia de seguridade. Preme «Busca de novo».",
  "restore.drive.list_failed": "Non se puido completar a solicitude. Téntao de novo.",
  "restore.upload.action": "Sube un ficheiro",
  "restore.upload.sending": "Subindo… {sent} de {total}. Non peches esta páxina.",
  "restore.upload.uploaded": "Subido",
  "restore.upload.too_large":
    "Este ficheiro supera os 4 GB e non se pode subir. Cópiao nunha unidade USB e conéctaa ao servidor.",
  "restore.upload.not_backup":
    "Este ficheiro non é unha copia de seguridade de Waitron. Escolle outro ficheiro.",
  "restore.upload.no_space":
    "Este servidor non ten espazo libre abondo para este ficheiro, polo que non se subiu.",
  "restore.upload.in_progress":
    "Este servidor xa está a recibir outro ficheiro. Agarda a que remate a subida e téntao de novo.",
  "restore.before": "Antes de restaurar",
  "restore.acknowledge_help":
    "Unha copia pode ser máis antiga que un servidor que segue funcionando.",
  "restore.review_first": "A revisión da copia de seguridade está incompleta.",
  "restore.check.backup_file":
    "Este servidor non aceptou este ficheiro de copia de seguridade. Volve escoller o ficheiro ou escolle outro.",
  "restore.check.master_key":
    "Este servidor non aceptou esta chave mestra. Compróbaa e téntao de novo.",
  "restore.back": "Volve",
  "restore.submit": "Restaura a copia",
  "restore_bucket.find": "Busca copias",
  "restore_bucket.empty":
    "Non se atoparon copias de seguridade nesta localización. Comproba os datos de arriba e volve premer «Busca copias».",
  "restore_bucket.progress": "Descargando a copia: {done} de {size}",
  "restore_bucket.downloading": "Descargando a copia…",
  "restore_bucket.incomplete": "Poden faltar copias máis recentes nesta lista.",
  "restore_bucket.gone":
    "A copia de seguridade que escolliches xa non está nesta localización. Escolle outra copia.",
  "restore_bucket.heading": "Restaura desde a miña localización das copias de seguridade",
  "restore_bucket.field.endpoint": "Enderezo de almacenamento",
  "restore_bucket.field.bucket": "Nome do depósito",
  "restore_bucket.field.region": "Rexión",
  "restore_bucket.field.prefix": "Cartafol",
  "restore_bucket.field.accessKeyId": "Identificador da chave de acceso",
  "restore_bucket.saved": "Gardada",
  "restore_bucket.field.secretAccessKey": "Chave de acceso secreta",
  "restore_bucket.show_secret": "Mostra a chave secreta",
  "restore_bucket.hide_secret": "Oculta a chave secreta",
  "restore_bucket.endpoint_hint": "Para provedores distintos de Amazon S3",
  "restore_bucket.folder_required":
    "Este servidor non puido determinar que copia usar nesta localización. Introduce o cartafol exacto da copia.",
  "restore_bucket.check.bucket":
    "Este servidor non aceptou os datos da localización das copias de seguridade. Comproba todos os campos e téntao de novo.",
  "restore_bucket.check.old_box":
    "Este servidor non aceptou a túa resposta sobre o servidor anterior, polo que non se restaurou nada. Volve responder á pregunta.",
  "restore_bucket.back": "Volve",
  "cloud_restore.check_failed":
    "Waitron Cloud non puido rematar a comprobación desta copia de seguridade, polo que aínda non se pode restaurar. Volve escollela para repetir a comprobación ou escolle outra copia.",
  "cloud_restore.recent":
    "O servidor anterior estivo activo hai pouco e pode que siga funcionando. Asegúrate de que o servidor anterior estea apagado, agarda 11 minutos e volve premer «Revisa a copia».",
  "cloud_restore.heading": "Restaura desde Waitron Cloud",
  "cloud_restore.start": "Inicia a recuperación desde Cloud",
  "cloud_restore.expired":
    "Esta solicitude de recuperación caducou, polo que o código xa non funciona. Preme «Inicia unha nova solicitude».",
  "cloud_restore.start_again": "Inicia unha nova solicitude",
  "cloud_restore.enter_code": "Introduce este código na túa conta de Waitron Cloud:",
  "cloud_restore.expires": "A solicitude caduca:",
  "cloud_restore.open_cloud": "Abre Waitron Cloud",
  "cloud_restore.check": "Comproba a aprobación",
  "cloud_restore.choose_copy": "Escolle a copia que queres restaurar",
  "cloud_restore.checked": "Copia comprobada",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud aínda non ten ningunha copia comprobada deste local. Preme «Volve» para restaurar desde un ficheiro de copia de seguridade ou desde a localización das copias de seguridade.",
  "cloud_restore.selection.stale":
    "A lista de copias de seguridade cambiou despois de cargarse nesta páxina. Volve escoller unha copia.",
  "cloud_restore.selection.fixed":
    "Con esta solicitude de recuperación só podes restaurar a copia de seguridade que se escolleu primeiro.",
  "cloud_restore.selection.approve_again":
    "A sesión de Waitron Cloud coa que se aprobou esta solicitude xa non é válida, polo que non podes escoller esta copia. Preme «Abre Waitron Cloud», volve aprobar a solicitude e despois preme «Comproba a aprobación».",
  "cloud_restore.check.point":
    "Este servidor non aceptou a copia de seguridade aprobada. Preme «Comproba a aprobación» e volve escoller unha copia.",
  "cloud_restore.check.old_box":
    "Este servidor non aceptou a túa resposta sobre o servidor anterior, polo que non se restaurou nada. Volve responder á pregunta.",
  "cloud_restore.back": "Volve",
  "live_source.heading": "Importa unha configuración",
  "live_source.export": "Exportación de configuración",
  "live_source.export_help_label": "Axuda sobre a exportación de configuración",
  "live_source.export_help":
    "Escolle a configuración cifrada que exportaste do teu restaurante preparado ou actual.",
  "live_source.passphrase": "Contrasinal de exportación",
  "live_source.passphrase_short": "Introduce un contrasinal de polo menos 12 caracteres.",
  "live_source.passphrase_hint": "A que se usou ao exportar",
  "live_source.show_passphrase": "Amosa o contrasinal de exportación",
  "live_source.hide_passphrase": "Oculta o contrasinal de exportación",
  "live_source.import": "Revisa a configuración",
  "live_source.start_empty": "Comeza desde cero",
  "live_source.back": "Volve",
  "config_preview.heading": "Revisa a configuración",
  "config_preview.copy_heading": "Configuración que se copia",
  "config_preview.reconnect_heading": "Que reconectar despois da configuración",
  "config_preview.stations": "Estacións que quedan sen impresora nin pantalla",
  "config_preview.previous": "{station}: usaba {printers}",
  "config_preview.demo": "a impresora de demostración, só para practicar",
  "config_preview.module.core":
    "Cartas, produtos, orde de pratos, estacións de preparación, planos de sala, impresoras, perfis de dispositivo e apariencia",
  "config_preview.module.menu": "Seccións, extras, opcións e unidades",
  "config_preview.module.venue-service": "Departamentos e zonas, calendario e horario de cartas",
  "config_preview.module.media": "Biblioteca de imaxes",
  "config_preview.module.identity": "Usuarios, roles de acceso e roles de persoal",
  "config_preview.module.workforce": "Control horario",
  "config_preview.module.workforce-es": "Normativa laboral española",
  "config_preview.module.adjustments": "Cancelacións e descontos",
  "config_preview.module.staffing": "Planificación de persoal",
  "config_preview.module.bookings": "Reservas",
  "config_preview.reconnect.core": "Impresoras",
  "config_preview.choice_heading": "De quen é este restaurante?",
  "config_preview.not_copied": "Non se copian as vendas nin os rexistros fiscais.",
  "config_preview.same.heading": "Mismo NIF",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "NIF novo",
  "config_preview.new.copy": "Un novo titular ou empresa. Introducirás os seus datos.",
  "config_preview.back": "Volve",
};
