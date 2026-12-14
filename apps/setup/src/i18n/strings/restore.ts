// The restore, restore-bucket, cloud-restore, live-source, configuration-preview and fiscal-test screens.

export const restoreEn = {
  "restore.allocation_heading": "Recovery allocation",
  "restore.allocation_intro":
    "Use the current outside recovery record. An old pack cannot replace it.",
  "restore.allocation_record": "Recovery record",
  "restore.allocation_placeholder": "Paste the recovery record from your custodian or phone.",
  "restore.allocation_invalid": "The recovery record for the selected backup was not accepted.",
  "restore.allocation_key_missing": "Enter the selected backup’s master key.",
  "restore.allocation_isolated": "The old machine is offline and no other recovery is running.",
  "restore.allocation_isolation_missing": "Confirm that this is the only recovery.",
  "restore.allocation_retained": "I have kept this request with the outside recovery records.",
  "restore.allocation_retention_missing":
    "Keep the request with the outside recovery records before continuing.",
  "restore.allocation_clear": "Clear recovery details",
  "restore.allocation_review": "Keep this recovery request",
  "restore.allocation_request_warning":
    "This request does not confirm activation. Keep the resulting outside incident record too.",
  "restore.allocation_download": "Save request",

  "restore.preview_action": "Review backup",
  "restore.preview_heading": "Selected backup",
  "restore.preview_source": "Source",
  "restore.preview_business": "Business",
  "restore.preview_venue": "Venue",
  "restore.preview_date": "Backup date",
  "restore.preview_environment": "Environment",
  "restore.environment_production": "Production",
  "restore.environment_preproduction": "Preproduction",
  "restore.preview_node_key": "Master key",
  "restore.preview_node": "Node",
  "restore.facts.missing": "Sales and changes made after this will be missing.",
  "restore.facts.mode": "Mode",
  "restore.facts.more": "More about this backup",
  "restore.facts.key_note":
    "The restored venue uses this master key. Keep it with its recovery pack.",
  "restore.facts.country": "Country",
  "restore.facts.time_zone": "Time zone",
  "restore.review.heading": "Restore this backup?",
  "restore.review.replaces":
    "This box gets the menu, staff, settings and sales in this backup. Anything already on it is replaced.",
  "restore.review.before": "Before you restore",
  "restore.review.newer": "No other working box has newer sales.",
  "restore.review.newer_why": "A spare box may have them. They would be lost.",
  "restore.review.newer_missing": "Confirm that no other working box has newer sales.",
  "restore.review.off": "The old box and any spare box are switched off.",
  "restore.review.off_why": "Keep them off. If two boxes sell, it cannot be undone.",
  "restore.review.off_missing": "Confirm that the old box and any spare are switched off.",
  "restore.review.alone": "Nobody else is setting up or restoring a box for this business.",
  "restore.review.alone_why": "Two invoices could get the same number.",
  "restore.review.alone_missing":
    "Confirm that nobody else is setting up or restoring a box for this business.",
  "restore.review.other_key": "This backup needs another master key",
  "restore.cannot.heading": "This box cannot restore this backup",
  "restore.cannot.reason": "It cannot use the backup's invoicing settings.",
  "restore.cannot.another": "Choose another backup",
  "restore.wait.heading": "Getting ready to restore",
  "restore.wait.cancel": "Cancel",
  "restore.preview_no_master_key": "This backup holds no master key, so it cannot be restored.",
  "restore.preview_older_key": "An older backup brings back its older master key.",
  "restore.preview_keep_keys": "Keep older master keys until no older backup remains.",
  "restore.preview_file_error": "The backup file was not accepted.",
  "restore.preview_failed": "Couldn't review this backup.",
  "restore.heading": "Restore from backup",
  "restore.replace_warning": "Restoring replaces the database already on this box.",
  "restore.cloud_restore": "Restore from Waitron Cloud",
  "restore.intro":
    "Use cold recovery only when no other box is still running with newer restaurant data.",
  "restore.backup_file": "Backup file",
  "restore.backup_file_help_label": "Help with backup file",
  "restore.backup_file_help":
    "The list shows the backup files on USB sticks or drives plugged into this box. Choose the backup from the box you are recovering.",
  "restore.backup_file_missing": "Choose a backup file.",
  "restore.drive.look_again": "Look again",
  "restore.drive.looking": "Looking for backup files…",
  "restore.drive.none_found":
    "No backup files found. Plug the USB stick or drive with the backup into this box, then press Look again.",
  "restore.drive.none_found_spare":
    "No backup files found. Plug the USB stick or drive with the backup into this spare, then press Look again.",
  "restore.drive.busy": "This box is busy with another request.",
  "restore.drive.unavailable": "This box cannot read USB drives.",
  "restore.drive.failed": "The box could not read its USB drives.",
  "restore.drive.list_failed": "Request unsuccessful, please try again.",
  "restore.master_key_missing": "Enter the master key.",
  "restore.before": "Before you restore",
  "restore.acknowledge": "I confirm no other running box has newer restaurant data.",
  "restore.acknowledge_help": "A backup may be older than a box that is still running.",
  "restore.acknowledge_missing": "Confirm that no other running box has newer data.",
  "restore.review_first": "The backup review is incomplete.",
  "restore.check.backup_file": "The backup file was not accepted.",
  "restore.check.master_key": "The master key was not accepted.",
  "restore.back": "Back",
  "restore.submit": "Restore backup",

  "restore_bucket.heading": "Restore from my backup location",
  "restore_bucket.intro":
    "Enter your backup location's details and access keys from your storage provider, then enter the master key.",
  "restore_bucket.field.endpoint": "Storage address",
  "restore_bucket.field.bucket": "Bucket name",
  "restore_bucket.field.region": "Region",
  "restore_bucket.field.prefix": "Folder",
  "restore_bucket.field.accessKeyId": "Access key ID",
  "restore_bucket.field.secretAccessKey": "Secret access key",
  "restore_bucket.show_secret": "Show secret access key",
  "restore_bucket.hide_secret": "Hide secret access key",
  "restore_bucket.endpoint_hint": "For storage other than Amazon S3",
  "restore_bucket.choose_folder": "This folder holds several copies.",
  "restore_bucket.folder_required":
    "The box could not identify the backup without its exact folder.",
  "restore_bucket.check.bucket": "The backup location details are incomplete or invalid.",
  "restore_bucket.acknowledge": "I confirm no other running box has newer restaurant data.",
  "restore_bucket.acknowledge_missing": "Confirm that no other running box has newer data.",
  "restore_bucket.venue_owner": "The copy in the backup location belongs to",
  "restore_bucket.venue_details": "(tax id {taxId}), venue {venue}.",
  "restore_bucket.venue_confirm": "This is my business. Restore it onto this box.",
  "restore_bucket.venue_missing": "Confirm that this is your business.",
  "restore_bucket.check.old_box": "Your answer about the old box was not accepted.",
  "restore_bucket.check.venue": "The confirmation that this is your business was not accepted.",
  "restore_bucket.back": "Back",
  "restore_bucket.submit": "Restore from my backup location",

  "cloud_restore.heading": "Restore from Waitron Cloud",
  "cloud_restore.intro":
    "Use a verified snapshot for a preparation or demo venue. Stop the old box and any surviving peers before restoring. Changes after the snapshot time will be lost.",
  "cloud_restore.start": "Start Cloud recovery",
  "cloud_restore.expired": "This recovery request has expired.",
  "cloud_restore.start_again": "Start a new request",
  "cloud_restore.enter_code": "Enter this code in your Waitron Cloud account:",
  "cloud_restore.expires": "Request expires:",
  "cloud_restore.open_cloud": "Open Waitron Cloud",
  "cloud_restore.check": "Check approval",
  "cloud_restore.choose_copy": "Choose the copy to restore",
  "cloud_restore.no_checked_copies": "Waitron Cloud has no checked copy of this venue yet.",
  "cloud_restore.review_fixes_choice": "Reviewing fixes this choice.",
  "cloud_restore.selection.stale": "The copy choice is out of date.",
  "cloud_restore.selection.fixed": "The copy choice is fixed for this recovery request.",
  "cloud_restore.selection.approve_again":
    "The Waitron Cloud sign-in that approved this request no longer authorises it.",
  "cloud_restore.later_changes": "Later changes will not be in this restored venue.",
  "cloud_restore.acknowledge":
    "I confirm the old box and surviving peers are stopped, and I accept losing changes after this snapshot.",
  "cloud_restore.acknowledge_missing":
    "Confirm that the old box and surviving peers are stopped, and that you accept losing changes after this snapshot.",
  "cloud_restore.check.point": "The approved snapshot was not accepted.",
  "cloud_restore.check.old_box": "Your answer about the old box was not accepted.",
  "cloud_restore.restore": "Restore this snapshot",
  "cloud_restore.back": "Back to backup file",

  "live_source.heading": "Import a configuration",
  "live_source.intro":
    "Copy menus, layouts, staff profiles and settings from a configuration export.",
  "live_source.export": "Configuration export",
  "live_source.export_help_label": "Help with configuration export",
  "live_source.export_help":
    "Choose the encrypted configuration exported from your prepared or current restaurant.",
  "live_source.export_missing": "Choose a configuration export.",
  "live_source.passphrase": "Export passphrase",
  "live_source.passphrase_short": "Enter a passphrase of at least 12 characters.",
  "live_source.passphrase_hint": "The passphrase set when exporting",
  "live_source.show_passphrase": "Show export passphrase",
  "live_source.hide_passphrase": "Hide export passphrase",
  "live_source.import": "Review configuration",
  "live_source.start_empty": "Start empty",
  "live_source.empty_intro": "Create a fresh live restaurant and enter its configuration yourself.",
  "live_source.back": "Back",

  "config_preview.heading": "Review configuration",
  "config_preview.copy_heading": "Configuration to copy",
  "config_preview.reconnect_heading": "Reconnect after setup",
  "config_preview.no_reconnect": "No hardware reconnection is listed.",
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
  "config_preview.reconnect.core": "Printers",
  "config_preview.choice_heading": "Whose restaurant is this?",
  "config_preview.not_copied": "Sales and fiscal records are not copied.",
  "config_preview.same.heading": "Same tax ID",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "New tax ID",
  "config_preview.new.copy": "A new owner or company. You'll enter its details.",
  "config_preview.back": "Back",

  "fiscal_test.heading": "Check fiscal readiness",
  "fiscal_test.intro":
    "Waitron will file one small sample with the AEAT test service using this restaurant's tax identity and certificate. It does not file to AEAT's production service.",
  "fiscal_test.name_limit":
    "An accepted test submission does not prove the registered name matches. Check that your legal name and tax ID match your tax registration.",
  "fiscal_test.accepted": "AEAT accepted the test submission.",
  "fiscal_test.rejected": "AEAT rejected the test submission.",
  "fiscal_test.certificate_not_accepted": "AEAT did not accept this certificate.",
  "fiscal_test.uncertain": "The result is uncertain.",
  "fiscal_test.back": "Back",
  "fiscal_test.continue": "Continue",
  "fiscal_test.running": "Running test…",
  "fiscal_test.run": "Run fiscal test",
} as const;

export const restoreEs: Record<keyof typeof restoreEn, string> = {
  "restore.allocation_heading": "Asignación de recuperación",
  "restore.allocation_intro":
    "Usa el registro externo actual de recuperación. Un paquete antiguo no lo sustituye.",
  "restore.allocation_record": "Registro de recuperación",
  "restore.allocation_placeholder": "Pega el registro de recuperación de tu custodio o teléfono.",
  "restore.allocation_invalid":
    "No se ha aceptado el registro de recuperación de la copia de seguridad seleccionada.",
  "restore.allocation_key_missing": "Introduce la clave maestra de la copia elegida.",
  "restore.allocation_isolated":
    "El servidor anterior está desconectado y no hay otra recuperación en curso.",
  "restore.allocation_isolation_missing": "Confirma que esta es la única recuperación.",
  "restore.allocation_retained":
    "He guardado esta solicitud con los registros externos de recuperación.",
  "restore.allocation_retention_missing":
    "Guarda la solicitud con los registros externos de recuperación antes de continuar.",
  "restore.allocation_clear": "Borrar datos de recuperación",
  "restore.allocation_review": "Guarda esta solicitud de recuperación",
  "restore.allocation_request_warning":
    "Esta solicitud no confirma la activación. Guarda también el registro externo del resultado.",
  "restore.allocation_download": "Guardar solicitud",

  "restore.preview_action": "Revisar copia",
  "restore.preview_heading": "Copia seleccionada",
  "restore.preview_source": "Origen",
  "restore.preview_business": "Negocio",
  "restore.preview_venue": "Local",
  "restore.preview_date": "Fecha de la copia",
  "restore.preview_environment": "Entorno",
  "restore.environment_production": "Producción",
  "restore.environment_preproduction": "Preproducción",
  "restore.preview_node_key": "Clave maestra",
  "restore.preview_node": "Nodo",
  "restore.facts.missing": "Faltarán las ventas y los cambios posteriores.",
  "restore.facts.mode": "Modo",
  "restore.facts.more": "Más sobre esta copia",
  "restore.facts.key_note":
    "El local restaurado usa esta clave maestra. Guárdala con su paquete de recuperación.",
  "restore.facts.country": "País",
  "restore.facts.time_zone": "Zona horaria",
  "restore.review.heading": "¿Restaurar esta copia de seguridad?",
  "restore.review.replaces":
    "Este servidor recibe la carta, el personal, la configuración y las ventas de esta copia. Lo que ya tenga se sustituye.",
  "restore.review.before": "Antes de restaurar",
  "restore.review.newer": "Ningún otro servidor que funcione tiene ventas más recientes.",
  "restore.review.newer_why": "Un servidor de reserva puede tenerlas. Se perderían.",
  "restore.review.newer_missing":
    "Confirma que ningún otro servidor que funcione tiene ventas más recientes.",
  "restore.review.off": "El servidor anterior y los de reserva están apagados.",
  "restore.review.off_why":
    "No los vuelvas a encender. Si venden dos servidores, no se puede deshacer.",
  "restore.review.off_missing":
    "Confirma que el servidor anterior y los de reserva están apagados.",
  "restore.review.alone": "Nadie más está configurando ni restaurando un servidor de esta empresa.",
  "restore.review.alone_why": "Dos facturas podrían tener el mismo número.",
  "restore.review.alone_missing":
    "Confirma que nadie más está configurando ni restaurando un servidor de esta empresa.",
  "restore.review.other_key": "Esta copia necesita otra clave maestra",
  "restore.cannot.heading": "Este servidor no puede restaurar esta copia",
  "restore.cannot.reason": "No puede usar la configuración de facturación de la copia.",
  "restore.cannot.another": "Elegir otra copia",
  "restore.wait.heading": "Preparando la restauración",
  "restore.wait.cancel": "Cancelar",
  "restore.preview_no_master_key":
    "Esta copia no contiene clave maestra, así que no se puede restaurar.",
  "restore.preview_older_key": "Una copia antigua recupera la clave maestra de entonces.",
  "restore.preview_keep_keys":
    "Conserva las claves maestras antiguas mientras queden copias que las necesiten.",
  "restore.preview_file_error": "No se ha aceptado el archivo de copia de seguridad.",
  "restore.preview_failed": "No se ha podido revisar esta copia.",
  "restore.heading": "Restaurar desde una copia de seguridad",
  "restore.replace_warning":
    "La restauración sustituye la base de datos que ya está en este servidor.",
  "restore.cloud_restore": "Restaurar desde Waitron Cloud",
  "restore.intro":
    "Usa la recuperación en frío solo cuando no quede ningún otro servidor funcionando con datos más recientes del restaurante.",
  "restore.backup_file": "Archivo de copia de seguridad",
  "restore.backup_file_help_label": "Ayuda sobre el archivo de copia de seguridad",
  "restore.backup_file_help":
    "La lista muestra los archivos de copia de seguridad de las memorias USB o discos conectados a este servidor. Elige la copia del servidor que estás recuperando.",
  "restore.backup_file_missing": "Elige un archivo de copia de seguridad.",
  "restore.drive.look_again": "Buscar de nuevo",
  "restore.drive.looking": "Buscando archivos de copia…",
  "restore.drive.none_found":
    "No se ha encontrado ningún archivo de copia. Conecta a este servidor la memoria USB o el disco con la copia y pulsa Buscar de nuevo.",
  "restore.drive.none_found_spare":
    "No se ha encontrado ningún archivo de copia. Conecta a este servidor de reserva la memoria USB o el disco con la copia y pulsa Buscar de nuevo.",
  "restore.drive.busy": "Este servidor está atendiendo otra petición.",
  "restore.drive.unavailable": "Este servidor no puede leer unidades USB.",
  "restore.drive.failed": "El servidor no ha podido leer las memorias USB.",
  "restore.drive.list_failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "restore.master_key_missing": "Escribe la clave maestra.",
  "restore.before": "Antes de restaurar",
  "restore.acknowledge":
    "Confirmo que ningún otro servidor en funcionamiento tiene datos más recientes del restaurante.",
  "restore.acknowledge_help":
    "Una copia puede ser más antigua que un servidor que sigue funcionando.",
  "restore.acknowledge_missing":
    "Confirma que ningún otro servidor en funcionamiento tiene datos más recientes.",
  "restore.review_first": "La revisión de la copia de seguridad está incompleta.",
  "restore.check.backup_file": "No se ha aceptado el archivo de copia de seguridad.",
  "restore.check.master_key": "No se ha aceptado la clave maestra.",
  "restore.back": "Volver",
  "restore.submit": "Restaurar la copia",

  "restore_bucket.heading": "Restaurar desde mi ubicación de la copia de seguridad",
  "restore_bucket.intro":
    "Introduce los datos de la ubicación de la copia de seguridad y las claves de acceso de tu proveedor de almacenamiento. Después, introduce la clave maestra.",
  "restore_bucket.field.endpoint": "Dirección de almacenamiento",
  "restore_bucket.field.bucket": "Nombre del bucket",
  "restore_bucket.field.region": "Región",
  "restore_bucket.field.prefix": "Carpeta",
  "restore_bucket.field.accessKeyId": "ID de la clave de acceso",
  "restore_bucket.field.secretAccessKey": "Clave secreta de acceso",
  "restore_bucket.show_secret": "Mostrar clave secreta",
  "restore_bucket.hide_secret": "Ocultar clave secreta",
  "restore_bucket.endpoint_hint": "Para proveedores distintos de Amazon S3",
  "restore_bucket.choose_folder": "Esta carpeta contiene varias copias.",
  "restore_bucket.folder_required":
    "El servidor no pudo identificar la copia de seguridad sin su carpeta exacta.",
  "restore_bucket.check.bucket":
    "Los datos de la ubicación de la copia de seguridad están incompletos o no son válidos.",
  "restore_bucket.acknowledge":
    "Confirmo que ningún otro servidor en funcionamiento tiene datos más recientes del restaurante.",
  "restore_bucket.acknowledge_missing":
    "Confirma que ningún otro servidor en funcionamiento tiene datos más recientes.",
  "restore_bucket.venue_owner": "La copia de la ubicación de la copia de seguridad pertenece a",
  "restore_bucket.venue_details": "(NIF {taxId}), local {venue}.",
  "restore_bucket.venue_confirm": "Este es mi negocio. Restáuralo en este servidor.",
  "restore_bucket.venue_missing": "Confirma que este es tu negocio.",
  "restore_bucket.check.old_box": "No se ha aceptado tu respuesta sobre el servidor anterior.",
  "restore_bucket.check.venue": "No se ha aceptado la confirmación de que este es tu negocio.",
  "restore_bucket.back": "Volver",
  "restore_bucket.submit": "Restaurar desde mi ubicación de la copia de seguridad",

  "cloud_restore.heading": "Restaurar desde Waitron Cloud",
  "cloud_restore.intro":
    "Usa una instantánea verificada de un local de preparación o de demostración. Antes de restaurar, detén el servidor anterior y los demás servidores que queden. Se perderán los cambios posteriores a la hora de la instantánea.",
  "cloud_restore.start": "Iniciar la recuperación desde Cloud",
  "cloud_restore.expired": "Esta solicitud de recuperación ha caducado.",
  "cloud_restore.start_again": "Iniciar una nueva solicitud",
  "cloud_restore.enter_code": "Introduce este código en tu cuenta de Waitron Cloud:",
  "cloud_restore.expires": "La solicitud caduca:",
  "cloud_restore.open_cloud": "Abrir Waitron Cloud",
  "cloud_restore.check": "Comprobar la aprobación",
  "cloud_restore.choose_copy": "Elige la copia que quieres restaurar",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud todavía no tiene ninguna copia comprobada de este local.",
  "cloud_restore.review_fixes_choice": "Al revisar, esta elección queda fijada.",
  "cloud_restore.selection.stale": "La elección de la copia está desactualizada.",
  "cloud_restore.selection.fixed":
    "La elección de la copia está fijada para esta solicitud de recuperación.",
  "cloud_restore.selection.approve_again":
    "La sesión de Waitron Cloud que aprobó esta solicitud ya no la autoriza.",
  "cloud_restore.later_changes": "Los cambios posteriores no estarán en este local restaurado.",
  "cloud_restore.acknowledge":
    "Confirmo que el servidor anterior y los demás servidores que queden están detenidos, y acepto perder los cambios posteriores a esta instantánea.",
  "cloud_restore.acknowledge_missing":
    "Confirma que el servidor anterior y los demás servidores que queden están detenidos, y que aceptas perder los cambios posteriores a esta instantánea.",
  "cloud_restore.check.point": "No se ha aceptado la instantánea aprobada.",
  "cloud_restore.check.old_box": "No se ha aceptado tu respuesta sobre el servidor anterior.",
  "cloud_restore.restore": "Restaurar esta instantánea",
  "cloud_restore.back": "Volver al archivo de copia de seguridad",

  "live_source.heading": "Importar una configuración",
  "live_source.intro":
    "Copia cartas, planos, perfiles del personal y ajustes de una exportación de configuración.",
  "live_source.export": "Exportación de configuración",
  "live_source.export_help_label": "Ayuda sobre la exportación de configuración",
  "live_source.export_help":
    "Elige la configuración cifrada que exportaste de tu restaurante preparado o actual.",
  "live_source.export_missing": "Elige una exportación de configuración.",
  "live_source.passphrase": "Contraseña de exportación",
  "live_source.passphrase_short": "Introduce una contraseña de al menos 12 caracteres.",
  "live_source.passphrase_hint": "La que se usó al exportar",
  "live_source.show_passphrase": "Mostrar la contraseña de exportación",
  "live_source.hide_passphrase": "Ocultar la contraseña de exportación",
  "live_source.import": "Revisar la configuración",
  "live_source.start_empty": "Empezar desde cero",
  "live_source.empty_intro": "Crea un restaurante en vivo nuevo y configúralo tú.",
  "live_source.back": "Volver",

  "config_preview.heading": "Revisar la configuración",
  "config_preview.copy_heading": "Configuración que se copia",
  "config_preview.reconnect_heading": "Qué reconectar después de la configuración",
  "config_preview.no_reconnect": "No hay ningún hardware que reconectar.",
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
  "config_preview.reconnect.core": "Impresoras",
  "config_preview.choice_heading": "¿De quién es este restaurante?",
  "config_preview.not_copied": "No se copian las ventas ni los registros fiscales.",
  "config_preview.same.heading": "Mismo NIF",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "NIF nuevo",
  "config_preview.new.copy": "Un nuevo titular o empresa. Introducirás sus datos.",
  "config_preview.back": "Volver",

  "fiscal_test.heading": "Comprueba la preparación fiscal",
  "fiscal_test.intro":
    "Waitron enviará un pequeño registro de muestra al servicio de pruebas de la AEAT con la identidad fiscal y el certificado de este restaurante. No se envía nada al servicio de producción de la AEAT.",
  "fiscal_test.name_limit":
    "Un envío de prueba aceptado no demuestra que el nombre coincida con el registrado. Comprueba que tu razón social y NIF coincidan con tus datos fiscales.",
  "fiscal_test.accepted": "La AEAT ha aceptado el envío de prueba.",
  "fiscal_test.rejected": "La AEAT ha rechazado el envío de prueba.",
  "fiscal_test.certificate_not_accepted": "La AEAT no ha aceptado este certificado.",
  "fiscal_test.uncertain": "El resultado no es seguro.",
  "fiscal_test.back": "Volver",
  "fiscal_test.continue": "Continuar",
  "fiscal_test.running": "Haciendo la prueba…",
  "fiscal_test.run": "Hacer la prueba fiscal",
};

export const restoreCa: Record<keyof typeof restoreEn, string> = {
  "restore.allocation_heading": "Assignació de recuperació",
  "restore.allocation_intro":
    "Fes servir el registre extern de recuperació vigent. Un paquet antic no el pot substituir.",
  "restore.allocation_record": "Registre de recuperació",
  "restore.allocation_placeholder": "Enganxa el registre de recuperació del custodi o del mòbil.",
  "restore.allocation_invalid":
    "No s'ha acceptat el registre de recuperació de la còpia de seguretat seleccionada.",
  "restore.allocation_key_missing": "Introdueix la clau mestra de la còpia seleccionada.",
  "restore.allocation_isolated":
    "El servidor antic està desconnectat i no hi ha cap altra recuperació en curs.",
  "restore.allocation_isolation_missing": "Confirma que aquesta és l’única recuperació en curs.",
  "restore.allocation_retained":
    "He guardat aquesta sol·licitud amb els registres externs de recuperació.",
  "restore.allocation_retention_missing":
    "Guarda la sol·licitud amb els registres externs de recuperació abans de continuar.",
  "restore.allocation_clear": "Esborra les dades de recuperació",
  "restore.allocation_review": "Guarda aquesta sol·licitud de recuperació",
  "restore.allocation_request_warning":
    "Aquesta sol·licitud no confirma l’activació. Guarda també el registre extern de la incidència que se’n generi.",
  "restore.allocation_download": "Desa la sol·licitud",

  "restore.preview_action": "Revisa la còpia",
  "restore.preview_heading": "Còpia de seguretat seleccionada",
  "restore.preview_source": "Origen",
  "restore.preview_business": "Empresa",
  "restore.preview_venue": "Local",
  "restore.preview_date": "Data de la còpia",
  "restore.preview_environment": "Entorn",
  "restore.environment_production": "Producció",
  "restore.environment_preproduction": "Preproducció",
  "restore.preview_node_key": "Clau mestra",
  "restore.preview_node": "Servidor",
  "restore.facts.missing": "Hi faltaran les vendes i els canvis posteriors.",
  "restore.facts.mode": "Mode",
  "restore.facts.more": "Més sobre aquesta còpia",
  "restore.facts.key_note":
    "El local restaurat fa servir aquesta clau mestra. Guarda-la amb el seu paquet de recuperació.",
  "restore.facts.country": "País",
  "restore.facts.time_zone": "Fus horari",
  "restore.review.heading": "Vols restaurar aquesta còpia de seguretat?",
  "restore.review.replaces":
    "Aquest servidor rep la carta, el personal, la configuració i les vendes d’aquesta còpia. El que ja tingui se substitueix.",
  "restore.review.before": "Abans de restaurar",
  "restore.review.newer": "Cap altre servidor en funcionament té vendes més recents.",
  "restore.review.newer_why": "Un servidor de reserva les pot tenir. Es perdrien.",
  "restore.review.newer_missing":
    "Confirma que cap altre servidor en funcionament té vendes més recents.",
  "restore.review.off": "El servidor anterior i els de reserva estan apagats.",
  "restore.review.off_why": "No els tornis a engegar. Si venen dos servidors, no es pot desfer.",
  "restore.review.off_missing": "Confirma que el servidor anterior i els de reserva estan apagats.",
  "restore.review.alone": "Ningú més està configurant ni restaurant un servidor d’aquesta empresa.",
  "restore.review.alone_why": "Dues factures podrien tenir el mateix número.",
  "restore.review.alone_missing":
    "Confirma que ningú més està configurant ni restaurant un servidor d’aquesta empresa.",
  "restore.review.other_key": "Aquesta còpia necessita una altra clau mestra",
  "restore.cannot.heading": "Aquest servidor no pot restaurar aquesta còpia",
  "restore.cannot.reason": "No pot fer servir la configuració de facturació de la còpia.",
  "restore.cannot.another": "Tria una altra còpia",
  "restore.wait.heading": "S’està preparant la restauració",
  "restore.wait.cancel": "Cancel·la",
  "restore.preview_no_master_key": "Aquesta còpia no té clau mestra i no es pot restaurar.",
  "restore.preview_older_key":
    "Si restaures una còpia més antiga, en recuperaràs la clau mestra antiga.",
  "restore.preview_keep_keys":
    "Conserva les claus mestres antigues mentre quedi alguna còpia que les faci servir.",
  "restore.preview_file_error": "No s’ha acceptat el fitxer de còpia de seguretat.",
  "restore.preview_failed": "No s’ha pogut revisar aquesta còpia.",
  "restore.heading": "Restaura des d’una còpia de seguretat",
  "restore.replace_warning":
    "La restauració substitueix la base de dades que ja hi ha al servidor.",
  "restore.cloud_restore": "Restaura des de Waitron Cloud",
  "restore.intro":
    "Restaura una còpia només si no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore.backup_file": "Fitxer de còpia de seguretat",
  "restore.backup_file_help_label": "Ajuda sobre el fitxer de còpia de seguretat",
  "restore.backup_file_help":
    "La llista mostra les còpies de les memòries USB o les unitats connectades a aquest servidor. Tria la còpia del servidor que vols recuperar.",
  "restore.backup_file_missing": "Tria un fitxer de còpia de seguretat.",
  "restore.drive.look_again": "Torna a cercar",
  "restore.drive.looking": "S’estan cercant còpies de seguretat…",
  "restore.drive.none_found":
    "No s’ha trobat cap còpia de seguretat. Connecta la memòria USB o la unitat amb la còpia a aquest servidor i prem Torna a cercar.",
  "restore.drive.none_found_spare":
    "No s’ha trobat cap còpia de seguretat. Connecta la memòria USB o la unitat amb la còpia a aquest servidor de reserva i prem Torna a cercar.",
  "restore.drive.busy": "El servidor està atenent una altra sol·licitud.",
  "restore.drive.unavailable": "El servidor no pot llegir les unitats USB.",
  "restore.drive.failed": "El servidor no ha pogut llegir les unitats USB.",
  "restore.drive.list_failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "restore.master_key_missing": "Introdueix la clau mestra.",
  "restore.before": "Abans de restaurar",
  "restore.acknowledge":
    "Confirmo que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore.acknowledge_help":
    "Un servidor encara en funcionament pot tenir dades més recents que la còpia.",
  "restore.acknowledge_missing":
    "Confirma que no hi ha cap altre servidor en funcionament amb dades més recents.",
  "restore.review_first": "La revisió de la còpia de seguretat està incompleta.",
  "restore.check.backup_file": "No s’ha acceptat el fitxer de còpia de seguretat.",
  "restore.check.master_key": "No s’ha acceptat la clau mestra.",
  "restore.back": "Enrere",
  "restore.submit": "Restaura la còpia",

  "restore_bucket.heading": "Restaura des de la meva ubicació de la còpia de seguretat",
  "restore_bucket.intro":
    "Introdueix les dades de la ubicació de la còpia de seguretat i les claus d’accés que t’ha donat el proveïdor d’emmagatzematge. Després introdueix la clau mestra.",
  "restore_bucket.field.endpoint": "Adreça d’emmagatzematge",
  "restore_bucket.field.bucket": "Nom del contenidor",
  "restore_bucket.field.region": "Regió",
  "restore_bucket.field.prefix": "Carpeta",
  "restore_bucket.field.accessKeyId": "Identificador de la clau",
  "restore_bucket.field.secretAccessKey": "Clau secreta",
  "restore_bucket.show_secret": "Mostra la clau secreta",
  "restore_bucket.hide_secret": "Amaga la clau secreta",
  "restore_bucket.endpoint_hint": "Per a serveis diferents d’Amazon S3",
  "restore_bucket.choose_folder": "Aquesta carpeta conté diverses còpies.",
  "restore_bucket.folder_required":
    "El servidor no ha pogut identificar la còpia de seguretat sense la seva carpeta exacta.",
  "restore_bucket.check.bucket":
    "Les dades de la ubicació de la còpia de seguretat són incompletes o no són vàlides.",
  "restore_bucket.acknowledge":
    "Confirmo que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore_bucket.acknowledge_missing":
    "Confirma que no hi ha cap altre servidor en funcionament amb dades més recents.",
  "restore_bucket.venue_owner": "La còpia de la ubicació de la còpia de seguretat correspon a",
  "restore_bucket.venue_details": "(NIF {taxId}), local {venue}.",
  "restore_bucket.venue_confirm": "Aquesta és la meva empresa. Restaura-la en aquest servidor.",
  "restore_bucket.venue_missing": "Confirma que aquesta és la teva empresa.",
  "restore_bucket.check.old_box": "No s’ha acceptat la resposta sobre el servidor antic.",
  "restore_bucket.check.venue": "No s’ha acceptat la confirmació que és la teva empresa.",
  "restore_bucket.back": "Enrere",
  "restore_bucket.submit": "Restaura des de la meva ubicació de la còpia de seguretat",

  "cloud_restore.heading": "Restaura des de Waitron Cloud",
  "cloud_restore.intro":
    "Fes servir una instantània verificada d’un local en preparació o de demostració. Atura el servidor antic i els altres servidors que continuïn en funcionament abans de restaurar-la. Es perdran els canvis posteriors a la instantània.",
  "cloud_restore.start": "Inicia la recuperació de Cloud",
  "cloud_restore.expired": "La sol·licitud de recuperació ha caducat.",
  "cloud_restore.start_again": "Inicia una sol·licitud nova",
  "cloud_restore.enter_code": "Introdueix aquest codi al compte de Waitron Cloud:",
  "cloud_restore.expires": "La sol·licitud caduca:",
  "cloud_restore.open_cloud": "Obre Waitron Cloud",
  "cloud_restore.check": "Comprova l’aprovació",
  "cloud_restore.choose_copy": "Tria la còpia que vols restaurar",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud encara no té cap còpia verificada d’aquest local.",
  "cloud_restore.review_fixes_choice": "Quan revisis la còpia, la tria quedarà fixada.",
  "cloud_restore.selection.stale": "La tria de la còpia ha quedat desactualitzada.",
  "cloud_restore.selection.fixed":
    "La tria de la còpia ha quedat fixada per a aquesta sol·licitud de recuperació.",
  "cloud_restore.selection.approve_again":
    "La sessió de Waitron Cloud que va aprovar aquesta sol·licitud ja no l’autoritza.",
  "cloud_restore.later_changes": "El local restaurat no inclourà els canvis posteriors.",
  "cloud_restore.acknowledge":
    "Confirmo que el servidor antic i la resta de servidors estan aturats i accepto perdre els canvis posteriors a la instantània.",
  "cloud_restore.acknowledge_missing":
    "Confirma que el servidor antic i la resta de servidors estan aturats i que acceptes perdre els canvis posteriors a la instantània.",
  "cloud_restore.check.point": "No s’ha acceptat la instantània aprovada.",
  "cloud_restore.check.old_box": "No s’ha acceptat la resposta sobre el servidor antic.",
  "cloud_restore.restore": "Restaura la instantània",
  "cloud_restore.back": "Torna al fitxer de còpia de seguretat",

  "live_source.heading": "Importa una configuració",
  "live_source.intro":
    "Copia menús, plànols, perfils de personal i ajustos des d’una exportació de configuració.",
  "live_source.export": "Exportació de configuració",
  "live_source.export_help_label": "Ajuda sobre l’exportació de configuració",
  "live_source.export_help":
    "Tria la configuració xifrada que vas exportar del restaurant en preparació o en funcionament.",
  "live_source.export_missing": "Tria una exportació de configuració.",
  "live_source.passphrase": "Frase de pas de l’exportació",
  "live_source.passphrase_short": "Introdueix una frase de pas de 12 caràcters com a mínim.",
  "live_source.passphrase_hint": "La frase de pas que vas establir en exportar",
  "live_source.show_passphrase": "Mostra la frase de pas de l’exportació",
  "live_source.hide_passphrase": "Amaga la frase de pas de l’exportació",
  "live_source.import": "Revisa la configuració",
  "live_source.start_empty": "Comença de zero",
  "live_source.empty_intro":
    "Crea un restaurant nou en funcionament i introdueix-ne la configuració.",
  "live_source.back": "Enrere",

  "config_preview.heading": "Revisa la configuració",
  "config_preview.copy_heading": "Configuració que es copiarà",
  "config_preview.reconnect_heading": "Torna a connectar després de la configuració",
  "config_preview.no_reconnect": "No hi ha cap aparell a la llista per tornar a connectar.",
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
  "config_preview.reconnect.core": "Impressores",
  "config_preview.choice_heading": "Qui és el titular del restaurant?",
  "config_preview.not_copied": "Les vendes i els registres fiscals no es copien.",
  "config_preview.same.heading": "Mateix NIF",
  "config_preview.same.copy": "{legalName} ({taxId})",
  "config_preview.new.heading": "NIF nou",
  "config_preview.new.copy": "Un titular o una empresa nous. N’introduiràs les dades.",
  "config_preview.back": "Enrere",

  "fiscal_test.heading": "Comprova la configuració fiscal",
  "fiscal_test.intro":
    "Waitron enviarà un petit registre de mostra al servei de proves de l’AEAT amb les dades fiscals i el certificat del restaurant. No l’enviarà al servei de producció de l’AEAT.",
  "fiscal_test.name_limit":
    "Que l’enviament de prova s’accepti no demostra que el nom coincideixi. Comprova que el nom legal i el NIF coincideixen amb els del registre fiscal.",
  "fiscal_test.accepted": "L’AEAT ha acceptat l’enviament de prova.",
  "fiscal_test.rejected": "L’AEAT ha rebutjat l’enviament de prova.",
  "fiscal_test.certificate_not_accepted": "L’AEAT no ha acceptat el certificat.",
  "fiscal_test.uncertain": "El resultat és incert.",
  "fiscal_test.back": "Enrere",
  "fiscal_test.continue": "Continua",
  "fiscal_test.running": "Prova en curs…",
  "fiscal_test.run": "Executa la prova fiscal",
};

export const restoreValencia = {
  "restore.facts.more": "Més sobre esta còpia",
  "restore.facts.key_note":
    "El local restaurat fa servir esta clau mestra. Guarda-la amb el seu paquet de recuperació.",
  "restore.allocation_placeholder": "Apega el registre de recuperació del custodi o del mòbil.",
  "restore.allocation_key_missing": "Introduïx la clau mestra de la còpia seleccionada.",
  "restore.allocation_isolation_missing": "Confirma que esta és l’única recuperació en curs.",
  "restore.allocation_retained":
    "He guardat esta sol·licitud amb els registres externs de recuperació.",
  "restore.allocation_review": "Guarda esta sol·licitud de recuperació",
  "restore.allocation_request_warning":
    "Esta sol·licitud no confirma l’activació. Guarda també el registre extern de la incidència que se’n genere.",
  "restore.allocation_download": "Guarda la sol·licitud",
  "restore.preview_no_master_key": "Esta còpia no té clau mestra i no es pot restaurar.",
  "restore.replace_warning": "La restauració substituïx la base de dades que ja hi ha al servidor.",
  "restore.preview_keep_keys":
    "Conserva les claus mestres antigues mentres quede alguna còpia que les faça servir.",
  "restore.preview_failed": "No s’ha pogut revisar esta còpia.",
  "restore.backup_file_help":
    "La llista mostra les còpies de les memòries USB o les unitats connectades a este servidor. Tria la còpia del servidor que vols recuperar.",
  "restore.drive.none_found":
    "No s’ha trobat cap còpia de seguretat. Connecta la memòria USB o la unitat amb la còpia a este servidor i prem Torna a cercar.",
  "restore.drive.none_found_spare":
    "No s’ha trobat cap còpia de seguretat. Connecta la memòria USB o la unitat amb la còpia a este servidor de reserva i prem Torna a cercar.",
  "restore.master_key_missing": "Introduïx la clau mestra.",
  "restore.acknowledge":
    "Confirme que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore.acknowledge_help":
    "Un servidor encara en funcionament pot tindre dades més recents que la còpia.",
  "restore_bucket.intro":
    "Introduïx les dades de la ubicació de la còpia de seguretat i les claus d’accés que t’ha donat el proveïdor d’emmagatzematge. Després introduïx la clau mestra.",
  "restore_bucket.choose_folder": "Esta carpeta conté diverses còpies.",
  "restore_bucket.folder_required":
    "El servidor no ha pogut identificar la còpia de seguretat sense la seua carpeta exacta.",
  "restore_bucket.acknowledge":
    "Confirme que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore_bucket.heading": "Restaura des de la meua ubicació de la còpia de seguretat",
  "restore_bucket.submit": "Restaura des de la meua ubicació de la còpia de seguretat",
  "restore_bucket.venue_confirm": "Esta és la meua empresa. Restaura-la en este servidor.",
  "restore_bucket.venue_missing": "Confirma que esta és la teua empresa.",
  "restore_bucket.check.venue": "No s’ha acceptat la confirmació que és la teua empresa.",
  "cloud_restore.intro":
    "Fes servir una instantània verificada d’un local en preparació o de demostració. Para el servidor antic i els altres servidors que continuen en funcionament abans de restaurar-la. Es perdran els canvis posteriors a la instantània.",
  "cloud_restore.enter_code": "Introduïx este codi en el compte de Waitron Cloud:",
  "cloud_restore.open_cloud": "Obri Waitron Cloud",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud encara no té cap còpia verificada d’este local.",
  "cloud_restore.review_fixes_choice": "Quan revises la còpia, la tria quedarà fixada.",
  "cloud_restore.selection.fixed":
    "La tria de la còpia ha quedat fixada per a esta sol·licitud de recuperació.",
  "cloud_restore.selection.approve_again":
    "La sessió de Waitron Cloud que va aprovar esta sol·licitud ja no l’autoritza.",
  "cloud_restore.acknowledge":
    "Confirme que el servidor antic i la resta de servidors estan parats i accepte perdre els canvis posteriors a la instantània.",
  "cloud_restore.acknowledge_missing":
    "Confirma que el servidor antic i la resta de servidors estan parats i que acceptes perdre els canvis posteriors a la instantània.",
  "live_source.passphrase_short": "Introduïx una frase de pas de 12 caràcters com a mínim.",
  "live_source.empty_intro":
    "Crea un restaurant nou en funcionament i introduïx-ne la configuració.",
  "config_preview.no_reconnect": "No hi ha cap aparell en la llista per a tornar a connectar.",
  "fiscal_test.name_limit":
    "Que s’accepte l’enviament de prova no demostra que el nom coincidisca. Comprova que el nom legal i el NIF coincidixen amb els del registre fiscal.",
  "restore.review.heading": "Vols restaurar esta còpia de seguretat?",
  "restore.review.replaces":
    "Este servidor rep la carta, el personal, la configuració i les vendes d’esta còpia. El que ja tinga se substituïx.",
  "restore.review.off_why": "No els tornes a engegar. Si venen dos servidors, no es pot desfer.",
  "restore.review.alone": "Ningú més està configurant ni restaurant un servidor d’esta empresa.",
  "restore.review.alone_missing":
    "Confirma que ningú més està configurant ni restaurant un servidor d’esta empresa.",
  "restore.review.other_key": "Esta còpia necessita una altra clau mestra",
  "restore.cannot.heading": "Este servidor no pot restaurar esta còpia",
} satisfies Partial<typeof restoreCa>;
