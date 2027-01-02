// The restore, restore-bucket, cloud-restore, live-source and configuration-preview screens.

export const restoreEn = {
  "restore.allocation_invalid":
    "This box couldn't generate the new invoice numbering, so nothing was restored. Try again.",
  "restore.allocation_key_missing": "Enter the selected backup’s master key.",

  "restore.preview_action": "Review backup",
  "restore.preview_business": "Business",
  "restore.preview_venue": "Venue",
  "restore.preview_date": "Backup date",
  "restore.preview_node_key": "Master key",
  "restore.preview_node": "Box",
  "restore.facts.may_be_missing": "Recent sales and changes may be missing.",
  "restore.facts.missing": "Sales and changes after {time} aren't in this backup.",
  "restore.facts.keep":
    "The tax agency may not have those sales either. Keep the paper receipts and the cash in the drawer.",
  "restore.facts.date_unknown": "Unknown",
  "restore.facts.live_backup": "Live backup",
  "restore.facts.weekly": "Weekly backup",
  "restore.facts.monthly": "Monthly backup",
  "restore.facts.mode": "Mode",
  "restore.facts.more": "More about this backup",
  "restore.facts.key_note":
    "The restored venue uses this master key. Keep it with its recovery pack.",
  "restore.facts.country": "Country",
  "restore.facts.time_zone": "Time zone",
  "restore.review.heading": "Restore this backup?",
  "restore.review.replaces":
    "This box gets the menu, staff, settings and sales in this backup. Anything already on it is replaced.",
  "restore.review.newer": "No other working box has newer sales.",
  "restore.review.newer_why": "A spare box may have them. They would be lost.",
  "restore.review.alone": "Nobody else is setting up or restoring a box for this business.",
  "restore.review.alone_why": "Two invoices could get the same number.",
  "restore.review.newer_live_copy": "The live backup is newer than the backup you chose.",
  "restore.review.live_newer":
    "The live backup has been updated since this backup file was generated.",
  "restore.review.use_live": "Use the live backup instead",
  "restore.review.other_key": "This backup needs another master key",
  "restore.cannot.heading": "This box cannot restore this backup",
  "restore.cannot.reason":
    "This box can't use the invoicing settings in this backup. Choose another backup.",
  "restore.cannot.another": "Choose another backup",
  "restore.wait.heading": "Getting ready to restore",
  "restore.wait.cancel": "Cancel",
  "restore.preview_no_master_key":
    "This backup doesn't include a master key, so it can't be restored. Choose another backup.",
  "restore.preview_file_error":
    "This box couldn't open this backup file. Check the master key, or choose another file.",
  "restore.heading": "Restore from backup",
  "restore.replace_warning": "Restoring replaces the database already on this box.",
  "restore.cloud_restore": "Restore from Waitron Cloud",
  "restore.backup_file": "Backup file",
  "restore.backup_file_help_label": "Help with backup file",
  "restore.backup_file_help":
    "The list shows the backup files on USB sticks or drives plugged into this box, and the file you upload. Choose the backup from the box you are recovering. A file over 4\u00a0GB needs a USB stick.",
  "restore.backup": "Backup",
  "restore.show_more": "Show more",
  "restore.drive.look_again": "Look again",
  "restore.drive.none_found":
    "No backup files were found on USB drives plugged into this box. Plug in the drive with the backup, then press Look again.",
  "restore.drive.none_found_spare":
    "No backup files were found on USB drives plugged into this spare box. Plug in the drive with the backup, then press Look again.",
  "restore.drive.busy":
    "This box is busy with another request, so it couldn't look for backup files. Wait a moment, then press Look again.",
  "restore.drive.unavailable":
    "This box can't read USB drives, so it can't list the backup files on them.",
  "restore.drive.failed":
    "This box couldn't read its USB drives. Unplug the drive, plug it in again, then press Look again.",
  "restore.drive.load_failed": "The list of backup files couldn't be loaded. Press Look again.",
  "restore.drive.list_failed": "Request unsuccessful, please try again.",
  "restore.upload.action": "Upload a file",
  "restore.upload.sending": "Uploading… {sent} of {total}. Keep this page open.",
  "restore.upload.uploaded": "Uploaded",
  "restore.upload.too_large":
    "This file is over 4 GB, so it can't be uploaded. Copy it to a USB drive and plug the drive into the box instead.",
  "restore.upload.not_backup": "This file isn't a Waitron backup. Choose another file.",
  "restore.upload.no_space":
    "This box doesn't have enough free space for this file, so it wasn't uploaded.",
  "restore.upload.in_progress":
    "This box is already receiving another file. Wait for that upload to finish, then try again.",
  "restore.before": "Before you restore",
  "restore.acknowledge_help": "A backup may be older than a box that is still running.",
  "restore.review_first": "The backup review is incomplete.",
  "restore.check.backup_file":
    "This box didn't accept this backup file. Choose the file again, or choose another one.",
  "restore.check.master_key": "This box didn't accept this master key. Check it, then try again.",
  "restore.back": "Back",
  "restore.submit": "Restore backup",

  "restore_bucket.find": "Find backups",
  "restore_bucket.empty":
    "No backups were found at this location. Check the details above, then press Find backups again.",
  "restore_bucket.progress": "Downloading backup: {done} of {size}",
  "restore_bucket.downloading": "Downloading backup…",
  "restore_bucket.incomplete": "Newer backups may be missing from this list.",
  "restore_bucket.gone":
    "The backup you selected is no longer in this backup location. Choose another backup.",
  "restore_bucket.heading": "Restore from my backup location",
  "restore_bucket.field.endpoint": "Storage address",
  "restore_bucket.field.bucket": "Bucket name",
  "restore_bucket.field.region": "Region",
  "restore_bucket.field.prefix": "Folder",
  "restore_bucket.field.accessKeyId": "Access key ID",
  "restore_bucket.saved": "Saved",
  "restore_bucket.field.secretAccessKey": "Secret access key",
  "restore_bucket.show_secret": "Show secret access key",
  "restore_bucket.hide_secret": "Hide secret access key",
  "restore_bucket.endpoint_hint": "For storage other than Amazon S3",
  "restore_bucket.folder_required":
    "This box couldn't tell which backup to use in this backup location. Enter the backup's exact folder.",
  "restore_bucket.check.bucket":
    "This box didn't accept these backup location details. Check every field, then try again.",
  "restore_bucket.check.old_box":
    "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
  "restore_bucket.back": "Back",

  "cloud_restore.check_failed":
    "Waitron Cloud couldn't finish checking this backup, so it can't be restored yet. Choose this backup again to repeat the check, or choose another backup.",
  "cloud_restore.recent":
    "The old box was active recently, so it may still be working. Ensure that the old box is switched off, wait 11 minutes, then press Review backup again.",
  "cloud_restore.heading": "Restore from Waitron Cloud",
  "cloud_restore.start": "Start Cloud recovery",
  "cloud_restore.expired":
    "This recovery request has expired, so its code no longer works. Press Start a new request.",
  "cloud_restore.start_again": "Start a new request",
  "cloud_restore.enter_code": "Enter this code in your Waitron Cloud account:",
  "cloud_restore.expires": "Request expires:",
  "cloud_restore.open_cloud": "Open Waitron Cloud",
  "cloud_restore.check": "Check approval",
  "cloud_restore.choose_copy": "Choose the copy to restore",
  "cloud_restore.checked": "Copy checked",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud has no checked backup of this venue yet. Press Back to restore from a backup file or from your backup location instead.",
  "cloud_restore.selection.stale":
    "The list of backups changed after this page loaded it. Choose a backup again.",
  "cloud_restore.selection.fixed":
    "This recovery request can only restore the backup that was chosen first.",
  "cloud_restore.selection.approve_again":
    "The Waitron Cloud sign-in that approved this request is no longer valid, so this backup can't be chosen. Press Open Waitron Cloud and approve this request again, then press Check approval.",
  "cloud_restore.check.point":
    "This box didn't accept the backup that was approved. Press Check approval, then choose a backup again.",
  "cloud_restore.check.old_box":
    "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
  "cloud_restore.back": "Back",

  "live_source.heading": "Import a configuration",
  "live_source.export": "Configuration export",
  "live_source.export_help_label": "Help with configuration export",
  "live_source.export_help":
    "Choose the encrypted configuration exported from your prepared or current restaurant.",
  "live_source.passphrase": "Export passphrase",
  "live_source.passphrase_short": "Enter a passphrase of at least 12 characters.",
  "live_source.passphrase_hint": "The passphrase set when exporting",
  "live_source.show_passphrase": "Show export passphrase",
  "live_source.hide_passphrase": "Hide export passphrase",
  "live_source.import": "Review configuration",
  "live_source.start_empty": "Start empty",
  "live_source.back": "Back",

  "config_preview.heading": "Review configuration",
  "config_preview.copy_heading": "Configuration to copy",
  "config_preview.reconnect_heading": "Reconnect after setup",
  "config_preview.stations": "Stations left without a printer or screen",
  "config_preview.previous": "{station}: used {printers}",
  "config_preview.demo": "the demo printer, for practice only",
  "config_preview.module.core":
    "Menus, products, courses, prep stations, floor plans, printers, device profiles and appearance",
  "config_preview.module.menu": "Sections, extras, options and units",
  "config_preview.module.venue-service": "Departments and zones, calendar and menu timetable",
  "config_preview.module.media": "Image library",
  "config_preview.module.identity": "Users, access roles and staff roles",
  "config_preview.module.workforce": "Workforce",
  "config_preview.module.workforce-es": "Spanish workforce rules",
  "config_preview.module.adjustments": "Cancellations and discounts",
  "config_preview.module.staffing": "Staffing",
  "config_preview.module.bookings": "Bookings",
  "config_preview.reconnect.core": "Printers",
  "config_preview.choice_heading": "Whose restaurant is this?",
  "config_preview.not_copied": "Sales and fiscal records are not copied.",
  "config_preview.same.heading": "Same tax ID",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "New tax ID",
  "config_preview.new.copy": "A new owner or company. You'll enter its details.",
  "config_preview.back": "Back",
} as const;

export const restoreEs: Record<keyof typeof restoreEn, string> = {
  "restore.allocation_invalid":
    "Este servidor no ha podido generar la nueva numeración de facturas, así que no se ha restaurado nada. Vuelve a intentarlo.",
  "restore.allocation_key_missing": "Introduce la clave maestra de la copia elegida.",

  "restore.preview_action": "Revisar copia",
  "restore.preview_business": "Empresa",
  "restore.preview_venue": "Local",
  "restore.preview_date": "Fecha de la copia",
  "restore.preview_node_key": "Clave maestra",
  "restore.preview_node": "Servidor",
  "restore.facts.may_be_missing": "Pueden faltar ventas y cambios recientes.",
  "restore.facts.missing": "Las ventas y los cambios posteriores al {time} no están en esta copia.",
  "restore.facts.keep":
    "Puede que la AEAT tampoco tenga esas ventas. Conserva los tickets en papel y el dinero del cajón.",
  "restore.facts.date_unknown": "Desconocida",
  "restore.facts.live_backup": "Copia en directo",
  "restore.facts.weekly": "Copia semanal",
  "restore.facts.monthly": "Copia mensual",
  "restore.facts.mode": "Modo",
  "restore.facts.more": "Más sobre esta copia",
  "restore.facts.key_note":
    "El local restaurado usa esta clave maestra. Guárdala con su paquete de recuperación.",
  "restore.facts.country": "País",
  "restore.facts.time_zone": "Zona horaria",
  "restore.review.heading": "¿Restaurar esta copia de seguridad?",
  "restore.review.replaces":
    "Este servidor recibe la carta, el personal, la configuración y las ventas de esta copia. Lo que ya tenga se sustituye.",
  "restore.review.newer": "Ningún otro servidor que funcione tiene ventas más recientes.",
  "restore.review.newer_why": "Un servidor de reserva puede tenerlas. Se perderían.",
  "restore.review.alone": "Nadie más está configurando ni restaurando un servidor de esta empresa.",
  "restore.review.alone_why": "Dos facturas podrían tener el mismo número.",
  "restore.review.newer_live_copy":
    "La copia en directo es más reciente que la copia que has elegido.",
  "restore.review.live_newer":
    "La copia en directo se ha actualizado desde que se generó este archivo de copia de seguridad.",
  "restore.review.use_live": "Usar la copia en directo",
  "restore.review.other_key": "Esta copia necesita otra clave maestra",
  "restore.cannot.heading": "Este servidor no puede restaurar esta copia",
  "restore.cannot.reason":
    "Este servidor no puede usar la configuración de facturación de esta copia. Elige otra copia.",
  "restore.cannot.another": "Elegir otra copia",
  "restore.wait.heading": "Preparando la restauración",
  "restore.wait.cancel": "Cancelar",
  "restore.preview_no_master_key":
    "Esta copia de seguridad no incluye ninguna clave maestra, así que no se puede restaurar. Elige otra copia.",
  "restore.preview_file_error":
    "Este servidor no ha podido abrir este archivo de copia de seguridad. Comprueba la clave maestra o elige otro archivo.",
  "restore.heading": "Restaurar desde una copia de seguridad",
  "restore.replace_warning":
    "La restauración sustituye la base de datos que ya está en este servidor.",
  "restore.cloud_restore": "Restaurar desde Waitron Cloud",
  "restore.backup_file": "Archivo de copia de seguridad",
  "restore.backup_file_help_label": "Ayuda sobre el archivo de copia de seguridad",
  "restore.backup_file_help":
    "La lista muestra los archivos de copia de seguridad de las memorias USB o discos conectados a este servidor, y el archivo que subas. Elige la copia del servidor que estás recuperando. Un archivo de más de 4\u00a0GB necesita una memoria USB.",
  "restore.backup": "Copia de seguridad",
  "restore.show_more": "Mostrar más",
  "restore.drive.look_again": "Buscar de nuevo",
  "restore.drive.none_found":
    "No se ha encontrado ningún archivo de copia en las memorias USB o discos conectados a este servidor. Conecta la memoria o el disco con la copia y pulsa «Buscar de nuevo».",
  "restore.drive.none_found_spare":
    "No se ha encontrado ningún archivo de copia en las memorias USB o discos conectados a este servidor de reserva. Conecta la memoria o el disco con la copia y pulsa «Buscar de nuevo».",
  "restore.drive.busy":
    "Este servidor está atendiendo otra petición, así que no ha podido buscar archivos de copia. Espera un momento y pulsa «Buscar de nuevo».",
  "restore.drive.unavailable":
    "Este servidor no puede leer memorias USB, así que no puede mostrar los archivos de copia que contienen.",
  "restore.drive.failed":
    "Este servidor no ha podido leer las memorias USB. Desconecta la memoria, vuelve a conectarla y pulsa «Buscar de nuevo».",
  "restore.drive.load_failed":
    "No se ha podido cargar la lista de archivos de copia. Pulsa «Buscar de nuevo».",
  "restore.drive.list_failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "restore.upload.action": "Subir un archivo",
  "restore.upload.sending": "Subiendo… {sent} de {total}. No cierres esta página.",
  "restore.upload.uploaded": "Subido",
  "restore.upload.too_large":
    "Este archivo supera los 4 GB, así que no se puede subir. Cópialo en una memoria USB y conéctala al servidor.",
  "restore.upload.not_backup":
    "Este archivo no es una copia de seguridad de Waitron. Elige otro archivo.",
  "restore.upload.no_space":
    "Este servidor no tiene espacio libre suficiente para este archivo, así que no se ha subido.",
  "restore.upload.in_progress":
    "Este servidor ya está recibiendo otro archivo. Espera a que termine esa subida y vuelve a intentarlo.",
  "restore.before": "Antes de restaurar",
  "restore.acknowledge_help":
    "Una copia puede ser más antigua que un servidor que sigue funcionando.",
  "restore.review_first": "La revisión de la copia de seguridad está incompleta.",
  "restore.check.backup_file":
    "Este servidor no ha aceptado este archivo de copia de seguridad. Vuelve a elegirlo o elige otro.",
  "restore.check.master_key":
    "Este servidor no ha aceptado esta clave maestra. Compruébala y vuelve a intentarlo.",
  "restore.back": "Volver",
  "restore.submit": "Restaurar la copia",

  "restore_bucket.find": "Buscar copias",
  "restore_bucket.empty":
    "No se ha encontrado ninguna copia de seguridad en esta ubicación. Comprueba los datos de arriba y vuelve a pulsar «Buscar copias».",
  "restore_bucket.progress": "Descargando la copia: {done} de {size}",
  "restore_bucket.downloading": "Descargando la copia…",
  "restore_bucket.incomplete": "Pueden faltar copias más recientes en esta lista.",
  "restore_bucket.gone":
    "La copia que elegiste ya no está en esta ubicación de la copia de seguridad. Elige otra copia.",
  "restore_bucket.heading": "Restaurar desde mi ubicación de la copia de seguridad",
  "restore_bucket.field.endpoint": "Dirección de almacenamiento",
  "restore_bucket.field.bucket": "Nombre del bucket",
  "restore_bucket.field.region": "Región",
  "restore_bucket.field.prefix": "Carpeta",
  "restore_bucket.field.accessKeyId": "ID de la clave de acceso",
  "restore_bucket.saved": "Guardada",
  "restore_bucket.field.secretAccessKey": "Clave secreta de acceso",
  "restore_bucket.show_secret": "Mostrar clave secreta",
  "restore_bucket.hide_secret": "Ocultar clave secreta",
  "restore_bucket.endpoint_hint": "Para proveedores distintos de Amazon S3",
  "restore_bucket.folder_required":
    "Este servidor no ha podido saber qué copia usar en esta ubicación de la copia de seguridad. Introduce la carpeta exacta de la copia.",
  "restore_bucket.check.bucket":
    "Este servidor no ha aceptado estos datos de la ubicación de la copia de seguridad. Comprueba todos los campos y vuelve a intentarlo.",
  "restore_bucket.check.old_box":
    "Este servidor no ha aceptado tu respuesta sobre el servidor anterior, así que no se ha restaurado nada. Responde de nuevo a esa pregunta.",
  "restore_bucket.back": "Volver",

  "cloud_restore.check_failed":
    "Waitron Cloud no ha podido terminar de comprobar esta copia, así que todavía no se puede restaurar. Vuelve a elegirla para repetir la comprobación, o elige otra copia.",
  "cloud_restore.recent":
    "El servidor anterior ha estado activo hace poco, así que puede que siga funcionando. Asegúrate de que el servidor anterior esté apagado, espera 11 minutos y vuelve a pulsar «Revisar copia».",
  "cloud_restore.heading": "Restaurar desde Waitron Cloud",
  "cloud_restore.start": "Iniciar la recuperación desde Cloud",
  "cloud_restore.expired":
    "Esta solicitud de recuperación ha caducado, así que su código ya no sirve. Pulsa «Iniciar una nueva solicitud».",
  "cloud_restore.start_again": "Iniciar una nueva solicitud",
  "cloud_restore.enter_code": "Introduce este código en tu cuenta de Waitron Cloud:",
  "cloud_restore.expires": "La solicitud caduca:",
  "cloud_restore.open_cloud": "Abrir Waitron Cloud",
  "cloud_restore.check": "Comprobar la aprobación",
  "cloud_restore.choose_copy": "Elige la copia que quieres restaurar",
  "cloud_restore.checked": "Copia comprobada",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud todavía no tiene ninguna copia comprobada de este local. Pulsa «Volver» para restaurar desde un archivo o desde tu ubicación de la copia de seguridad.",
  "cloud_restore.selection.stale":
    "La lista de copias ha cambiado después de que esta página la cargara. Vuelve a elegir una copia.",
  "cloud_restore.selection.fixed":
    "Esta solicitud de recuperación solo puede restaurar la copia que se eligió primero.",
  "cloud_restore.selection.approve_again":
    "La sesión de Waitron Cloud que aprobó esta solicitud ya no es válida, así que esta copia no se puede elegir. Pulsa «Abrir Waitron Cloud», vuelve a aprobar esta solicitud y pulsa «Comprobar la aprobación».",
  "cloud_restore.check.point":
    "Este servidor no ha aceptado la copia que se aprobó. Pulsa «Comprobar la aprobación» y vuelve a elegir una copia.",
  "cloud_restore.check.old_box":
    "Este servidor no ha aceptado tu respuesta sobre el servidor anterior, así que no se ha restaurado nada. Responde de nuevo a esa pregunta.",
  "cloud_restore.back": "Volver",

  "live_source.heading": "Importar una configuración",
  "live_source.export": "Exportación de configuración",
  "live_source.export_help_label": "Ayuda sobre la exportación de configuración",
  "live_source.export_help":
    "Elige la configuración cifrada que exportaste de tu restaurante preparado o actual.",
  "live_source.passphrase": "Contraseña de exportación",
  "live_source.passphrase_short": "Introduce una contraseña de al menos 12 caracteres.",
  "live_source.passphrase_hint": "La que se usó al exportar",
  "live_source.show_passphrase": "Mostrar la contraseña de exportación",
  "live_source.hide_passphrase": "Ocultar la contraseña de exportación",
  "live_source.import": "Revisar la configuración",
  "live_source.start_empty": "Empezar desde cero",
  "live_source.back": "Volver",

  "config_preview.heading": "Revisar la configuración",
  "config_preview.copy_heading": "Configuración que se copia",
  "config_preview.reconnect_heading": "Qué reconectar después de la configuración",
  "config_preview.stations": "Estaciones que se quedan sin impresora ni pantalla",
  "config_preview.previous": "{station}: usaba {printers}",
  "config_preview.demo": "la impresora de demostración, solo para practicar",
  "config_preview.module.core":
    "Cartas, productos, orden de platos, estaciones de preparación, planos de sala, impresoras, perfiles de dispositivo y apariencia",
  "config_preview.module.menu": "Secciones, extras, opciones y unidades",
  "config_preview.module.venue-service": "Departamentos y zonas, calendario y horario de cartas",
  "config_preview.module.media": "Biblioteca de imágenes",
  "config_preview.module.identity": "Usuarios, roles de acceso y roles de personal",
  "config_preview.module.workforce": "Control horario",
  "config_preview.module.workforce-es": "Normativa laboral española",
  "config_preview.module.adjustments": "Cancelaciones y descuentos",
  "config_preview.module.staffing": "Planificación de personal",
  "config_preview.module.bookings": "Reservas",
  "config_preview.reconnect.core": "Impresoras",
  "config_preview.choice_heading": "¿De quién es este restaurante?",
  "config_preview.not_copied": "No se copian las ventas ni los registros fiscales.",
  "config_preview.same.heading": "Mismo NIF",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "NIF nuevo",
  "config_preview.new.copy": "Un nuevo titular o empresa. Introducirás sus datos.",
  "config_preview.back": "Volver",
};

export const restoreCa: Record<keyof typeof restoreEn, string> = {
  "restore.allocation_invalid":
    "Aquest servidor no ha pogut generar la nova numeració de les factures i no s’ha restaurat res. Torna-ho a provar.",
  "restore.allocation_key_missing": "Introdueix la clau mestra de la còpia seleccionada.",

  "restore.preview_action": "Revisa la còpia",
  "restore.preview_business": "Empresa",
  "restore.preview_venue": "Local",
  "restore.preview_date": "Data de la còpia de seguretat",
  "restore.preview_node_key": "Clau mestra",
  "restore.preview_node": "Servidor",
  "restore.facts.may_be_missing": "Hi poden faltar vendes i canvis recents.",
  "restore.facts.missing":
    "Aquesta còpia de seguretat no inclou les vendes ni els canvis posteriors al {time}.",
  "restore.facts.keep":
    "Potser l’AEAT tampoc no té aquestes vendes. Conserva els tiquets en paper i els diners del calaix.",
  "restore.facts.date_unknown": "Desconeguda",
  "restore.facts.live_backup": "Còpia en directe",
  "restore.facts.weekly": "Còpia setmanal",
  "restore.facts.monthly": "Còpia mensual",
  "restore.facts.mode": "Mode",
  "restore.facts.more": "Més sobre aquesta còpia",
  "restore.facts.key_note":
    "El local restaurat fa servir aquesta clau mestra. Guarda-la amb el seu paquet de recuperació.",
  "restore.facts.country": "País",
  "restore.facts.time_zone": "Fus horari",
  "restore.review.heading": "Vols restaurar aquesta còpia de seguretat?",
  "restore.review.replaces":
    "Aquest servidor rep la carta, el personal, la configuració i les vendes d’aquesta còpia. El que ja tingui se substitueix.",
  "restore.review.newer": "Cap altre servidor en funcionament té vendes més recents.",
  "restore.review.newer_why": "Un servidor de reserva les pot tenir. Es perdrien.",
  "restore.review.alone": "Ningú més està configurant ni restaurant un servidor d’aquesta empresa.",
  "restore.review.alone_why": "Dues factures podrien tenir el mateix número.",
  "restore.review.newer_live_copy":
    "La còpia en directe és més recent que la còpia de seguretat que has triat.",
  "restore.review.live_newer":
    "La còpia en directe s’ha actualitzat després de generar aquest fitxer de còpia de seguretat.",
  "restore.review.use_live": "Fes servir la còpia en directe",
  "restore.review.other_key": "Aquesta còpia necessita una altra clau mestra",
  "restore.cannot.heading": "Aquest servidor no pot restaurar aquesta còpia",
  "restore.cannot.reason":
    "Aquest servidor no pot utilitzar la configuració de facturació d’aquesta còpia de seguretat. Tria una altra còpia.",
  "restore.cannot.another": "Tria una altra còpia",
  "restore.wait.heading": "S’està preparant la restauració",
  "restore.wait.cancel": "Cancel·la",
  "restore.preview_no_master_key":
    "Aquesta còpia de seguretat no inclou cap clau mestra i no es pot restaurar. Tria una altra còpia.",
  "restore.preview_file_error":
    "Aquest servidor no ha pogut obrir aquest fitxer de còpia de seguretat. Comprova la clau mestra o tria un altre fitxer.",
  "restore.heading": "Restaura des d’una còpia de seguretat",
  "restore.replace_warning":
    "La restauració substitueix la base de dades que ja hi ha al servidor.",
  "restore.cloud_restore": "Restaura des de Waitron Cloud",
  "restore.backup_file": "Fitxer de còpia de seguretat",
  "restore.backup_file_help_label": "Ajuda sobre el fitxer de còpia de seguretat",
  "restore.backup_file_help":
    "La llista mostra les còpies de les memòries USB o les unitats connectades a aquest servidor, i el fitxer que pugis. Tria la còpia del servidor que vols recuperar. Un fitxer de més de 4\u00a0GB necessita una memòria USB.",
  "restore.backup": "Còpia de seguretat",
  "restore.show_more": "Mostra’n més",
  "restore.drive.look_again": "Torna a cercar",
  "restore.drive.none_found":
    "No s’ha trobat cap fitxer de còpia de seguretat a les unitats USB connectades a aquest servidor. Connecta la unitat que conté la còpia i prem «Torna a cercar».",
  "restore.drive.none_found_spare":
    "No s’ha trobat cap fitxer de còpia de seguretat a les unitats USB connectades a aquest servidor de reserva. Connecta la unitat que conté la còpia i prem «Torna a cercar».",
  "restore.drive.busy":
    "Aquest servidor està atenent una altra sol·licitud i no ha pogut cercar fitxers de còpia de seguretat. Espera un moment i prem «Torna a cercar».",
  "restore.drive.unavailable":
    "Aquest servidor no pot llegir les unitats USB i no pot mostrar la llista de fitxers de còpia de seguretat que contenen.",
  "restore.drive.failed":
    "Aquest servidor no ha pogut llegir les unitats USB. Desconnecta la unitat, torna-la a connectar i prem «Torna a cercar».",
  "restore.drive.load_failed":
    "No s’ha pogut carregar la llista de fitxers de còpia de seguretat. Prem «Torna a cercar».",
  "restore.drive.list_failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "restore.upload.action": "Puja un fitxer",
  "restore.upload.sending": "S’està pujant… {sent} de {total}. No tanquis aquesta pàgina.",
  "restore.upload.uploaded": "Pujat",
  "restore.upload.too_large":
    "Aquest fitxer supera els 4 GB i no es pot pujar. Copia’l en una unitat USB i connecta-la al servidor.",
  "restore.upload.not_backup":
    "Aquest fitxer no és una còpia de seguretat de Waitron. Tria un altre fitxer.",
  "restore.upload.no_space":
    "Aquest servidor no té prou espai lliure per a aquest fitxer i no s’ha pujat.",
  "restore.upload.in_progress":
    "Aquest servidor ja està rebent un altre fitxer. Espera que s’acabi de pujar i torna-ho a provar.",
  "restore.before": "Abans de restaurar",
  "restore.acknowledge_help":
    "Un servidor encara en funcionament pot tenir dades més recents que la còpia.",
  "restore.review_first": "La revisió de la còpia de seguretat està incompleta.",
  "restore.check.backup_file":
    "Aquest servidor no ha acceptat aquest fitxer de còpia de seguretat. Torna a triar el fitxer o tria’n un altre.",
  "restore.check.master_key":
    "Aquest servidor no ha acceptat aquesta clau mestra. Comprova-la i torna-ho a provar.",
  "restore.back": "Enrere",
  "restore.submit": "Restaura la còpia",

  "restore_bucket.find": "Cerca còpies",
  "restore_bucket.empty":
    "No s’ha trobat cap còpia de seguretat en aquesta ubicació. Comprova les dades de més amunt i torna a prémer «Cerca còpies».",
  "restore_bucket.progress": "S’està baixant la còpia: {done} de {size}",
  "restore_bucket.downloading": "S’està baixant la còpia…",
  "restore_bucket.incomplete": "En aquesta llista hi poden faltar còpies més recents.",
  "restore_bucket.gone":
    "La còpia de seguretat que has triat ja no és en aquesta ubicació. Tria una altra còpia.",
  "restore_bucket.heading": "Restaura des de la meva ubicació de la còpia de seguretat",
  "restore_bucket.field.endpoint": "Adreça d’emmagatzematge",
  "restore_bucket.field.bucket": "Nom del contenidor",
  "restore_bucket.field.region": "Regió",
  "restore_bucket.field.prefix": "Carpeta",
  "restore_bucket.field.accessKeyId": "Identificador de la clau",
  "restore_bucket.saved": "Desada",
  "restore_bucket.field.secretAccessKey": "Clau secreta",
  "restore_bucket.show_secret": "Mostra la clau secreta",
  "restore_bucket.hide_secret": "Amaga la clau secreta",
  "restore_bucket.endpoint_hint": "Per a serveis diferents d’Amazon S3",
  "restore_bucket.folder_required":
    "Aquest servidor no ha pogut determinar quina còpia de seguretat ha de fer servir en aquesta ubicació. Introdueix la carpeta exacta de la còpia.",
  "restore_bucket.check.bucket":
    "Aquest servidor no ha acceptat les dades de la ubicació de la còpia de seguretat. Comprova tots els camps i torna-ho a provar.",
  "restore_bucket.check.old_box":
    "Aquest servidor no ha acceptat la resposta sobre el servidor anterior i no s’ha restaurat res. Torna a respondre la pregunta.",
  "restore_bucket.back": "Enrere",

  "cloud_restore.check_failed":
    "Waitron Cloud no ha pogut acabar de comprovar aquesta còpia de seguretat, així que encara no es pot restaurar. Torna-la a triar per repetir la comprovació o tria’n una altra.",
  "cloud_restore.recent":
    "El servidor anterior ha tingut activitat fa poc i pot ser que encara funcioni. Assegura’t que el servidor anterior estigui apagat, espera 11 minuts i torna a prémer «Revisa la còpia».",
  "cloud_restore.heading": "Restaura des de Waitron Cloud",
  "cloud_restore.start": "Inicia la recuperació de Cloud",
  "cloud_restore.expired":
    "Aquesta sol·licitud de recuperació ha caducat i el codi ja no és vàlid. Prem «Inicia una sol·licitud nova».",
  "cloud_restore.start_again": "Inicia una sol·licitud nova",
  "cloud_restore.enter_code": "Introdueix aquest codi al compte de Waitron Cloud:",
  "cloud_restore.expires": "La sol·licitud caduca:",
  "cloud_restore.open_cloud": "Obre Waitron Cloud",
  "cloud_restore.check": "Comprova l’aprovació",
  "cloud_restore.choose_copy": "Tria la còpia que vols restaurar",
  "cloud_restore.checked": "Còpia comprovada",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud encara no té cap còpia de seguretat comprovada d’aquest local. Prem «Enrere» per restaurar una còpia des d’un fitxer o des de la ubicació de la còpia de seguretat.",
  "cloud_restore.selection.stale":
    "La llista de còpies de seguretat ha canviat després que aquesta pàgina l’hagi carregat. Torna a triar una còpia.",
  "cloud_restore.selection.fixed":
    "Aquesta sol·licitud de recuperació només permet restaurar la còpia de seguretat que es va triar primer.",
  "cloud_restore.selection.approve_again":
    "La sessió de Waitron Cloud amb què s’ha aprovat aquesta sol·licitud ja no és vàlida i no es pot triar la còpia. Prem «Obre Waitron Cloud», torna a aprovar la sol·licitud i prem «Comprova l’aprovació».",
  "cloud_restore.check.point":
    "Aquest servidor no ha acceptat la còpia de seguretat aprovada. Prem «Comprova l’aprovació» i torna a triar una còpia.",
  "cloud_restore.check.old_box":
    "Aquest servidor no ha acceptat la resposta sobre el servidor anterior i no s’ha restaurat res. Torna a respondre la pregunta.",
  "cloud_restore.back": "Enrere",

  "live_source.heading": "Importa una configuració",
  "live_source.export": "Exportació de configuració",
  "live_source.export_help_label": "Ajuda sobre l’exportació de configuració",
  "live_source.export_help":
    "Tria la configuració xifrada que vas exportar del restaurant en preparació o en funcionament.",
  "live_source.passphrase": "Frase de pas de l’exportació",
  "live_source.passphrase_short": "Introdueix una frase de pas de 12 caràcters com a mínim.",
  "live_source.passphrase_hint": "La frase de pas que vas establir en exportar",
  "live_source.show_passphrase": "Mostra la frase de pas de l’exportació",
  "live_source.hide_passphrase": "Amaga la frase de pas de l’exportació",
  "live_source.import": "Revisa la configuració",
  "live_source.start_empty": "Comença de zero",
  "live_source.back": "Enrere",

  "config_preview.heading": "Revisa la configuració",
  "config_preview.copy_heading": "Configuració que es copiarà",
  "config_preview.reconnect_heading": "Torna a connectar després de la configuració",
  "config_preview.stations": "Estacions que queden sense impressora ni pantalla",
  "config_preview.previous": "{station}: feia servir {printers}",
  "config_preview.demo": "la impressora de demostració, només per practicar",
  "config_preview.module.core":
    "Menús, productes, ordre dels plats, estacions de preparació, plànols de sala, impressores, perfils de dispositiu i aparença",
  "config_preview.module.menu": "Seccions, extres, opcions i unitats",
  "config_preview.module.venue-service": "Departaments, zones, calendari i horaris dels menús",
  "config_preview.module.media": "Biblioteca d’imatges",
  "config_preview.module.identity": "Usuaris, rols d’accés i rols del personal",
  "config_preview.module.workforce": "Gestió del personal",
  "config_preview.module.workforce-es": "Normativa laboral espanyola",
  "config_preview.module.adjustments": "Anul·lacions i descomptes",
  "config_preview.module.staffing": "Planificació del personal",
  "config_preview.module.bookings": "Reserves",
  "config_preview.reconnect.core": "Impressores",
  "config_preview.choice_heading": "Qui és el titular del restaurant?",
  "config_preview.not_copied": "Les vendes i els registres fiscals no es copien.",
  "config_preview.same.heading": "Mateix NIF",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "NIF nou",
  "config_preview.new.copy": "Un titular o una empresa nous. N’introduiràs les dades.",
  "config_preview.back": "Enrere",
};

export const restoreValencia = {
  "restore_bucket.incomplete": "En esta llista hi poden faltar còpies més recents.",
  "restore.facts.keep":
    "Potser l’AEAT tampoc no té estes vendes. Conserva els tiquets en paper i els diners del calaix.",
  "restore.facts.more": "Més sobre esta còpia",
  "restore.facts.key_note":
    "El local restaurat fa servir esta clau mestra. Guarda-la amb el seu paquet de recuperació.",
  "restore.allocation_key_missing": "Introduïx la clau mestra de la còpia seleccionada.",
  "restore.replace_warning": "La restauració substituïx la base de dades que ja hi ha al servidor.",
  "restore.backup_file_help":
    "La llista mostra les còpies de les memòries USB o les unitats connectades a este servidor, i el fitxer que puges. Tria la còpia del servidor que vols recuperar. Un fitxer de més de 4\u00a0GB necessita una memòria USB.",
  "restore.upload.sending": "S’està pujant… {sent} de {total}. No tanques esta pàgina.",
  "restore.acknowledge_help":
    "Un servidor encara en funcionament pot tindre dades més recents que la còpia.",
  "restore_bucket.find": "Cerca còpies",
  "restore_bucket.heading": "Restaura des de la meua ubicació de la còpia de seguretat",
  "cloud_restore.enter_code": "Introduïx este codi en el compte de Waitron Cloud:",
  "cloud_restore.open_cloud": "Obri Waitron Cloud",
  "cloud_restore.checked": "Còpia comprovada",
  "live_source.passphrase_short": "Introduïx una frase de pas de 12 caràcters com a mínim.",
  "config_preview.stations": "Estacions que queden sense impressora ni pantalla",
  "config_preview.previous": "{station}: usava {printers}",
  "config_preview.demo": "la impressora de demostració, només per a practicar",
  "restore.review.heading": "Vols restaurar esta còpia de seguretat?",
  "restore.review.replaces":
    "Este servidor rep la carta, el personal, la configuració i les vendes d’esta còpia. El que ja tinga se substituïx.",
  "restore.review.alone": "Ningú més està configurant ni restaurant un servidor d’esta empresa.",
  "restore.review.other_key": "Esta còpia necessita una altra clau mestra",
  "restore.cannot.heading": "Este servidor no pot restaurar esta còpia",
  "restore.allocation_invalid":
    "Este servidor no ha pogut generar la nova numeració de les factures i no s’ha restaurat res. Torna-ho a provar.",
  "restore.facts.missing":
    "Esta còpia de seguretat no inclou les vendes ni els canvis posteriors al {time}.",
  "restore.review.live_newer":
    "La còpia en directe s’ha actualitzat després de generar este fitxer de còpia de seguretat.",
  "restore.cannot.reason":
    "Este servidor no pot utilitzar la configuració de facturació d’esta còpia de seguretat. Tria una altra còpia.",
  "restore.preview_no_master_key":
    "Esta còpia de seguretat no inclou cap clau mestra i no es pot restaurar. Tria una altra còpia.",
  "restore.preview_file_error":
    "Este servidor no ha pogut obrir este fitxer de còpia de seguretat. Comprova la clau mestra o tria un altre fitxer.",
  "restore.drive.none_found":
    "No s’ha trobat cap fitxer de còpia de seguretat a les unitats USB connectades a este servidor. Connecta la unitat que conté la còpia i prem «Torna a cercar».",
  "restore.drive.none_found_spare":
    "No s’ha trobat cap fitxer de còpia de seguretat a les unitats USB connectades a este servidor de reserva. Connecta la unitat que conté la còpia i prem «Torna a cercar».",
  "restore.drive.busy":
    "Este servidor està atenent una altra sol·licitud i no ha pogut cercar fitxers de còpia de seguretat. Espera un moment i prem «Torna a cercar».",
  "restore.drive.unavailable":
    "Este servidor no pot llegir les unitats USB i no pot mostrar la llista de fitxers de còpia de seguretat que contenen.",
  "restore.drive.failed":
    "Este servidor no ha pogut llegir les unitats USB. Desconnecta la unitat, torna-la a connectar i prem «Torna a cercar».",
  "restore.upload.too_large":
    "Este fitxer supera els 4 GB i no es pot pujar. Copia’l en una unitat USB i connecta-la al servidor.",
  "restore.upload.not_backup":
    "Este fitxer no és una còpia de seguretat de Waitron. Tria un altre fitxer.",
  "restore.upload.no_space":
    "Este servidor no té prou espai lliure per a este fitxer i no s’ha pujat.",
  "restore.upload.in_progress":
    "Este servidor ja està rebent un altre fitxer. Espera que s’acabe de pujar i torna-ho a provar.",
  "restore.check.backup_file":
    "Este servidor no ha acceptat este fitxer de còpia de seguretat. Torna a triar el fitxer o tria’n un altre.",
  "restore.check.master_key":
    "Este servidor no ha acceptat esta clau mestra. Comprova-la i torna-ho a provar.",
  "restore_bucket.empty":
    "No s’ha trobat cap còpia de seguretat en esta ubicació. Comprova les dades de més amunt i torna a prémer «Cerca còpies».",
  "restore_bucket.gone":
    "La còpia de seguretat que has triat ja no és en esta ubicació. Tria una altra còpia.",
  "restore_bucket.folder_required":
    "Este servidor no ha pogut determinar quina còpia de seguretat ha de fer servir en esta ubicació. Introduïx la carpeta exacta de la còpia.",
  "restore_bucket.check.bucket":
    "Este servidor no ha acceptat les dades de la ubicació de la còpia de seguretat. Comprova tots els camps i torna-ho a provar.",
  "restore_bucket.check.old_box":
    "Este servidor no ha acceptat la resposta sobre el servidor anterior i no s’ha restaurat res. Torna a respondre la pregunta.",
  "cloud_restore.check_failed":
    "Waitron Cloud no ha pogut acabar de comprovar esta còpia de seguretat, així que encara no es pot restaurar. Torna-la a triar per a repetir la comprovació o tria’n una altra.",
  "cloud_restore.recent":
    "El servidor anterior ha tingut activitat fa poc i pot ser que encara funcione. Assegura’t que el servidor anterior estiga apagat, espera 11 minuts i torna a prémer «Revisa la còpia».",
  "cloud_restore.expired":
    "Esta sol·licitud de recuperació ha caducat i el codi ja no és vàlid. Prem «Inicia una sol·licitud nova».",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud encara no té cap còpia de seguretat comprovada d’este local. Prem «Enrere» per a restaurar una còpia des d’un fitxer o des de la ubicació de la còpia de seguretat.",
  "cloud_restore.selection.stale":
    "La llista de còpies de seguretat ha canviat després que esta pàgina l’haja carregat. Torna a triar una còpia.",
  "cloud_restore.selection.fixed":
    "Esta sol·licitud de recuperació només permet restaurar la còpia de seguretat que es va triar primer.",
  "cloud_restore.selection.approve_again":
    "La sessió de Waitron Cloud amb què s’ha aprovat esta sol·licitud ja no és vàlida i no es pot triar la còpia. Prem «Obri Waitron Cloud», torna a aprovar la sol·licitud i prem «Comprova l’aprovació».",
  "cloud_restore.check.point":
    "Este servidor no ha acceptat la còpia de seguretat aprovada. Prem «Comprova l’aprovació» i torna a triar una còpia.",
  "cloud_restore.check.old_box":
    "Este servidor no ha acceptat la resposta sobre el servidor anterior i no s’ha restaurat res. Torna a respondre la pregunta.",
} satisfies Partial<typeof restoreCa>;
