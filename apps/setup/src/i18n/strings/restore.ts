// The restore, restore-bucket, cloud-restore, live-source, configuration-preview and fiscal-test screens.

export const restoreEn = {
  "restore.allocation_heading": "Recovery allocation",
  "restore.allocation_intro":
    "Use the current outside recovery record. An old pack cannot replace it.",
  "restore.allocation_record": "Recovery record",
  "restore.allocation_placeholder": "Paste the recovery record from your custodian or phone.",
  "restore.allocation_invalid": "Check the recovery record and its selected backup.",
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
  "restore.preview_node_key": "Master key",
  "restore.preview_node": "Node",
  "restore.preview_no_master_key":
    "This backup holds no master key, so it cannot be restored. Choose a newer backup.",
  "restore.preview_older_key": "An older backup brings back its older master key.",
  "restore.preview_keep_keys": "Keep older master keys until no older backup remains.",
  "restore.preview_environment_error": "Check the backup environment.",
  "restore.preview_file_error": "Check the backup file.",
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
  "restore.drive.busy": "This box is busy with another request. Press Look again in a moment.",
  "restore.drive.unavailable":
    "This box cannot read USB drives right now. Restart the box, then open this page again.",
  "restore.drive.failed":
    "The box could not read its USB drives. Unplug the stick, plug it in again, then press Look again.",
  "restore.drive.list_failed": "The box could not look for backup files. Press Look again.",
  "restore.master_key_missing": "Enter the master key.",
  "restore.environment": "Backup environment",
  "restore.environment_help_label": "Help with backup environment",
  "restore.environment_help":
    "Choose the environment the backup came from. A preparation or demo backup cannot become a Live database.",
  "restore.environment_live": "Live",
  "restore.environment_preproduction": "Preparation or demo",
  "restore.environment_followed":
    "This backup is from “{environment}”, so Backup environment now matches it.",
  "restore.acknowledge": "I confirm no other running box has newer restaurant data.",
  "restore.acknowledge_help_label": "Help with recovery confirmation",
  "restore.acknowledge_help":
    "Check every other box this restaurant still has before restoring. A backup may be older than a box that is still running.",
  "restore.acknowledge_missing": "Confirm that no other running box has newer data.",
  "restore.fix_fields": "Correct the highlighted fields to continue.",
  "restore.review_first":
    "Press Review backup and enter the recovery details it asks for before you restore.",
  "restore.check.backup_file": "Check the backup file.",
  "restore.check.master_key": "Check the master key.",
  "restore.check.environment": "Check the backup environment.",
  "restore.back": "Back",
  "restore.submit": "Restore backup",

  "restore_bucket.heading": "Restore from my bucket",
  "restore_bucket.intro":
    "Enter the bucket details and access keys from your storage provider, then enter the master key.",
  "restore_bucket.field.endpoint": "Storage address",
  "restore_bucket.field.bucket": "Bucket name",
  "restore_bucket.field.region": "Region",
  "restore_bucket.field.prefix": "Folder",
  "restore_bucket.field.accessKeyId": "Access key ID",
  "restore_bucket.field.secretAccessKey": "Secret access key",
  "restore_bucket.show_secret": "Show secret access key",
  "restore_bucket.hide_secret": "Hide secret access key",
  "restore_bucket.endpoint_hint": "For storage other than Amazon S3",
  "restore_bucket.choose_folder":
    "This folder holds several copies. Choose the folder the old box used.",
  "restore_bucket.folder_required":
    "Enter the exact folder the old box used and review the backup again.",
  "restore_bucket.check.bucket": "Check the bucket details.",
  "restore_bucket.environment": "Environment",
  "restore_bucket.environment_help_label": "Help with environment",
  "restore_bucket.environment_help":
    "Choose the environment the old box ran in. A preparation copy cannot become a Live database.",
  "restore_bucket.environment_live": "Live",
  "restore_bucket.environment_preproduction": "Preparation",
  "restore_bucket.environment_followed":
    "This copy is from “{environment}”, so Environment now matches it.",
  "restore_bucket.acknowledge": "I confirm no other running box has newer restaurant data.",
  "restore_bucket.acknowledge_missing": "Confirm that no other running box has newer data.",
  "restore_bucket.venue_owner": "The copy in the bucket belongs to",
  "restore_bucket.venue_details": "(tax id {taxId}), venue {venue}.",
  "restore_bucket.venue_confirm": "This is my business. Restore it onto this box.",
  "restore_bucket.venue_missing": "Confirm that this is your business.",
  "restore_bucket.fix_fields": "Correct the highlighted fields to continue.",
  "restore_bucket.check.environment": "Check the environment.",
  "restore_bucket.check.old_box": "Check your answer about the old box.",
  "restore_bucket.check.venue": "Check the confirmation that this is your business.",
  "restore_bucket.back": "Back",
  "restore_bucket.submit": "Restore from my bucket",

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
  "cloud_restore.selection.stale": "Choose a copy from the updated list.",
  "cloud_restore.selection.fixed":
    "To choose a different copy, use Close recovery access in Waitron Cloud and start a new request.",
  "cloud_restore.selection.approve_again":
    "Approve this same request again in Waitron Cloud, then choose the copy again.",
  "cloud_restore.later_changes": "Later changes will not be in this restored venue.",
  "cloud_restore.acknowledge":
    "I confirm the old box and surviving peers are stopped, and I accept losing changes after this snapshot.",
  "cloud_restore.acknowledge_missing":
    "Confirm that the old box and surviving peers are stopped, and that you accept losing changes after this snapshot.",
  "cloud_restore.fix_fields": "Correct the highlighted fields to continue.",
  "cloud_restore.check.point": "Check the approved snapshot.",
  "cloud_restore.check.old_box": "Check your answer about the old box.",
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
  "live_source.fix_fields": "Correct the highlighted fields to continue.",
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
  "fiscal_test.rejected":
    "AEAT rejected the test submission. Correct the certificate or restaurant details, then try again.",
  "fiscal_test.certificate_not_accepted":
    "AEAT did not accept this certificate. Select Back to choose another certificate, then run the fiscal test again.",
  "fiscal_test.uncertain":
    "The result is uncertain. Wait a moment and retry; Waitron will keep the same test record.",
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
  "restore.allocation_invalid": "Revisa el registro de recuperación y la copia elegida.",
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
  "restore.preview_node_key": "Clave maestra",
  "restore.preview_node": "Nodo",
  "restore.preview_no_master_key":
    "Esta copia no contiene clave maestra, así que no se puede restaurar. Elige una copia más reciente.",
  "restore.preview_older_key": "Una copia antigua recupera la clave maestra de entonces.",
  "restore.preview_keep_keys":
    "Conserva las claves maestras antiguas mientras queden copias que las necesiten.",
  "restore.preview_environment_error": "Revisa el entorno de la copia.",
  "restore.preview_file_error": "Revisa el archivo de copia.",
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
  "restore.drive.busy":
    "Este servidor está atendiendo otra petición. Pulsa Buscar de nuevo dentro de un momento.",
  "restore.drive.unavailable":
    "Este servidor no puede leer unidades USB ahora. Reinícialo y vuelve a abrir esta página.",
  "restore.drive.failed":
    "El servidor no ha podido leer las memorias USB. Desconecta la memoria, vuelve a conectarla y pulsa Buscar de nuevo.",
  "restore.drive.list_failed":
    "El servidor no ha podido buscar archivos de copia. Pulsa Buscar de nuevo.",
  "restore.master_key_missing": "Escribe la clave maestra.",
  "restore.environment": "Entorno de la copia",
  "restore.environment_help_label": "Ayuda sobre el entorno de la copia",
  "restore.environment_help":
    "Elige el entorno del que viene la copia. Una copia de preparación o de demostración no puede convertirse en una base de datos en vivo.",
  "restore.environment_live": "En vivo",
  "restore.environment_preproduction": "Preparación o demostración",
  "restore.environment_followed":
    "Esta copia es de «{environment}», así que «Entorno de la copia» ahora coincide con ella.",
  "restore.acknowledge":
    "Confirmo que ningún otro servidor en funcionamiento tiene datos más recientes del restaurante.",
  "restore.acknowledge_help_label": "Ayuda sobre la confirmación de la recuperación",
  "restore.acknowledge_help":
    "Antes de restaurar, revisa todos los demás servidores que siga teniendo este restaurante. Una copia puede ser más antigua que un servidor que sigue funcionando.",
  "restore.acknowledge_missing":
    "Confirma que ningún otro servidor en funcionamiento tiene datos más recientes.",
  "restore.fix_fields": "Corrige los campos marcados para continuar.",
  "restore.review_first":
    "Pulsa Revisar copia e introduce los datos de recuperación que pide antes de restaurar.",
  "restore.check.backup_file": "Revisa el archivo de copia de seguridad.",
  "restore.check.master_key": "Revisa la clave maestra.",
  "restore.check.environment": "Revisa el entorno de la copia.",
  "restore.back": "Volver",
  "restore.submit": "Restaurar la copia",

  "restore_bucket.heading": "Restaurar desde mi bucket",
  "restore_bucket.intro":
    "Introduce los datos del bucket y las claves de acceso de tu proveedor de almacenamiento. Después, introduce la clave maestra.",
  "restore_bucket.field.endpoint": "Dirección de almacenamiento",
  "restore_bucket.field.bucket": "Nombre del bucket",
  "restore_bucket.field.region": "Región",
  "restore_bucket.field.prefix": "Carpeta",
  "restore_bucket.field.accessKeyId": "ID de la clave de acceso",
  "restore_bucket.field.secretAccessKey": "Clave secreta de acceso",
  "restore_bucket.show_secret": "Mostrar clave secreta",
  "restore_bucket.hide_secret": "Ocultar clave secreta",
  "restore_bucket.endpoint_hint": "Para proveedores distintos de Amazon S3",
  "restore_bucket.choose_folder":
    "Esta carpeta contiene varias copias. Elige la carpeta que usaba el servidor anterior.",
  "restore_bucket.folder_required":
    "Introduce la carpeta exacta que usaba el servidor anterior y revisa la copia de nuevo.",
  "restore_bucket.check.bucket": "Revisa los datos del bucket.",
  "restore_bucket.environment": "Entorno",
  "restore_bucket.environment_help_label": "Ayuda sobre el entorno",
  "restore_bucket.environment_help":
    "Elige el entorno en el que funcionaba el servidor anterior. Una copia de preparación no puede convertirse en una base de datos en vivo.",
  "restore_bucket.environment_live": "En vivo",
  "restore_bucket.environment_preproduction": "Preparación",
  "restore_bucket.environment_followed":
    "Esta copia es de «{environment}», así que «Entorno» ahora coincide con ella.",
  "restore_bucket.acknowledge":
    "Confirmo que ningún otro servidor en funcionamiento tiene datos más recientes del restaurante.",
  "restore_bucket.acknowledge_missing":
    "Confirma que ningún otro servidor en funcionamiento tiene datos más recientes.",
  "restore_bucket.venue_owner": "La copia del bucket pertenece a",
  "restore_bucket.venue_details": "(NIF {taxId}), local {venue}.",
  "restore_bucket.venue_confirm": "Este es mi negocio. Restáuralo en este servidor.",
  "restore_bucket.venue_missing": "Confirma que este es tu negocio.",
  "restore_bucket.fix_fields": "Corrige los campos marcados para continuar.",
  "restore_bucket.check.environment": "Revisa el entorno.",
  "restore_bucket.check.old_box": "Revisa tu respuesta sobre el servidor anterior.",
  "restore_bucket.check.venue": "Revisa la confirmación de que este es tu negocio.",
  "restore_bucket.back": "Volver",
  "restore_bucket.submit": "Restaurar desde mi bucket",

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
  "cloud_restore.selection.stale": "Elige una copia de la lista actualizada.",
  "cloud_restore.selection.fixed":
    "Para elegir otra copia, usa Cerrar acceso de recuperación en Waitron Cloud e inicia una nueva solicitud.",
  "cloud_restore.selection.approve_again":
    "Vuelve a aprobar esta misma solicitud en Waitron Cloud y elige la copia de nuevo.",
  "cloud_restore.later_changes": "Los cambios posteriores no estarán en este local restaurado.",
  "cloud_restore.acknowledge":
    "Confirmo que el servidor anterior y los demás servidores que queden están detenidos, y acepto perder los cambios posteriores a esta instantánea.",
  "cloud_restore.acknowledge_missing":
    "Confirma que el servidor anterior y los demás servidores que queden están detenidos, y que aceptas perder los cambios posteriores a esta instantánea.",
  "cloud_restore.fix_fields": "Corrige los campos marcados para continuar.",
  "cloud_restore.check.point": "Revisa la instantánea aprobada.",
  "cloud_restore.check.old_box": "Revisa tu respuesta sobre el servidor anterior.",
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
  "live_source.fix_fields": "Corrige los campos marcados para continuar.",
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
  "fiscal_test.rejected":
    "La AEAT ha rechazado el envío de prueba. Corrige el certificado o los datos del restaurante e inténtalo de nuevo.",
  "fiscal_test.certificate_not_accepted":
    "La AEAT no ha aceptado este certificado. Pulsa Volver para elegir otro certificado y repite la prueba fiscal.",
  "fiscal_test.uncertain":
    "El resultado no es seguro. Espera un momento y vuelve a intentarlo; Waitron conservará el mismo registro de prueba.",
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
    "Comprova el registre de recuperació i la còpia que hi has seleccionat.",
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
  "restore.preview_node_key": "Clau mestra",
  "restore.preview_node": "Servidor",
  "restore.preview_no_master_key":
    "Aquesta còpia no té clau mestra i no es pot restaurar. Tria una còpia més recent.",
  "restore.preview_older_key":
    "Si restaures una còpia més antiga, en recuperaràs la clau mestra antiga.",
  "restore.preview_keep_keys":
    "Conserva les claus mestres antigues mentre quedi alguna còpia que les faci servir.",
  "restore.preview_environment_error": "Comprova l’entorn de la còpia.",
  "restore.preview_file_error": "Comprova el fitxer de còpia de seguretat.",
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
  "restore.drive.busy":
    "El servidor està atenent una altra sol·licitud. Espera un moment i prem Torna a cercar.",
  "restore.drive.unavailable":
    "Ara mateix el servidor no pot llegir les unitats USB. Reinicia’l i torna a obrir aquesta pàgina.",
  "restore.drive.failed":
    "El servidor no ha pogut llegir les unitats USB. Desconnecta la memòria, torna-la a connectar i prem Torna a cercar.",
  "restore.drive.list_failed":
    "El servidor no ha pogut cercar còpies de seguretat. Prem Torna a cercar.",
  "restore.master_key_missing": "Introdueix la clau mestra.",
  "restore.environment": "Entorn de la còpia de seguretat",
  "restore.environment_help_label": "Ajuda sobre l’entorn de la còpia de seguretat",
  "restore.environment_help":
    "Tria l’entorn d’on prové la còpia. Una còpia de preparació o de demostració no es pot convertir en una base de dades real.",
  "restore.environment_live": "Real",
  "restore.environment_preproduction": "Preparació o demostració",
  "restore.environment_followed":
    "La còpia és de l’entorn «{environment}». S’ha actualitzat el camp Entorn de la còpia de seguretat.",
  "restore.acknowledge":
    "Confirmo que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore.acknowledge_help_label": "Ajuda sobre la confirmació de la recuperació",
  "restore.acknowledge_help":
    "Comprova tots els altres servidors del restaurant abans de restaurar la còpia. Un servidor encara en funcionament pot tenir dades més recents que la còpia.",
  "restore.acknowledge_missing":
    "Confirma que no hi ha cap altre servidor en funcionament amb dades més recents.",
  "restore.fix_fields": "Corregeix els camps marcats per continuar.",
  "restore.review_first":
    "Prem Revisa la còpia i introdueix les dades de recuperació que et demani abans de restaurar-la.",
  "restore.check.backup_file": "Comprova el fitxer de còpia de seguretat.",
  "restore.check.master_key": "Comprova la clau mestra.",
  "restore.check.environment": "Comprova l’entorn de la còpia.",
  "restore.back": "Enrere",
  "restore.submit": "Restaura la còpia",

  "restore_bucket.heading": "Restaura des del meu contenidor",
  "restore_bucket.intro":
    "Introdueix les dades i les claus d’accés al contenidor que t’ha donat el proveïdor d’emmagatzematge. Després introdueix la clau mestra.",
  "restore_bucket.field.endpoint": "Adreça d’emmagatzematge",
  "restore_bucket.field.bucket": "Nom del contenidor",
  "restore_bucket.field.region": "Regió",
  "restore_bucket.field.prefix": "Carpeta",
  "restore_bucket.field.accessKeyId": "Identificador de la clau",
  "restore_bucket.field.secretAccessKey": "Clau secreta",
  "restore_bucket.show_secret": "Mostra la clau secreta",
  "restore_bucket.hide_secret": "Amaga la clau secreta",
  "restore_bucket.endpoint_hint": "Per a serveis diferents d’Amazon S3",
  "restore_bucket.choose_folder":
    "Aquesta carpeta conté diverses còpies. Tria la carpeta que feia servir el servidor antic.",
  "restore_bucket.folder_required":
    "Introdueix la carpeta exacta que feia servir el servidor antic i torna a revisar la còpia.",
  "restore_bucket.check.bucket": "Comprova les dades del contenidor.",
  "restore_bucket.environment": "Entorn",
  "restore_bucket.environment_help_label": "Ajuda sobre l’entorn",
  "restore_bucket.environment_help":
    "Tria l’entorn en què funcionava el servidor antic. Una còpia de preparació no es pot convertir en una base de dades real.",
  "restore_bucket.environment_live": "Real",
  "restore_bucket.environment_preproduction": "Preparació",
  "restore_bucket.environment_followed":
    "La còpia és de l’entorn «{environment}». S’ha actualitzat el camp Entorn.",
  "restore_bucket.acknowledge":
    "Confirmo que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore_bucket.acknowledge_missing":
    "Confirma que no hi ha cap altre servidor en funcionament amb dades més recents.",
  "restore_bucket.venue_owner": "La còpia del contenidor correspon a",
  "restore_bucket.venue_details": "(NIF {taxId}), local {venue}.",
  "restore_bucket.venue_confirm": "Aquesta és la meva empresa. Restaura-la en aquest servidor.",
  "restore_bucket.venue_missing": "Confirma que aquesta és la teva empresa.",
  "restore_bucket.fix_fields": "Corregeix els camps marcats per continuar.",
  "restore_bucket.check.environment": "Comprova l’entorn.",
  "restore_bucket.check.old_box": "Comprova la resposta sobre el servidor antic.",
  "restore_bucket.check.venue": "Comprova la confirmació que aquesta és la teva empresa.",
  "restore_bucket.back": "Enrere",
  "restore_bucket.submit": "Restaura des del meu contenidor",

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
  "cloud_restore.selection.stale": "Tria una còpia de la llista actualitzada.",
  "cloud_restore.selection.fixed":
    "Per triar una altra còpia, selecciona Tanca l’accés de recuperació a Waitron Cloud i inicia una sol·licitud nova.",
  "cloud_restore.selection.approve_again":
    "Torna a aprovar la mateixa sol·licitud a Waitron Cloud i torna a triar la còpia.",
  "cloud_restore.later_changes": "El local restaurat no inclourà els canvis posteriors.",
  "cloud_restore.acknowledge":
    "Confirmo que el servidor antic i la resta de servidors estan aturats i accepto perdre els canvis posteriors a la instantània.",
  "cloud_restore.acknowledge_missing":
    "Confirma que el servidor antic i la resta de servidors estan aturats i que acceptes perdre els canvis posteriors a la instantània.",
  "cloud_restore.fix_fields": "Corregeix els camps marcats per continuar.",
  "cloud_restore.check.point": "Comprova la instantània aprovada.",
  "cloud_restore.check.old_box": "Comprova la resposta sobre el servidor antic.",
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
  "live_source.fix_fields": "Corregeix els camps marcats per continuar.",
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
  "fiscal_test.rejected":
    "L’AEAT ha rebutjat l’enviament de prova. Corregeix el certificat o les dades del restaurant i torna-ho a provar.",
  "fiscal_test.certificate_not_accepted":
    "L’AEAT no ha acceptat el certificat. Tria Enrere per seleccionar-ne un altre i repeteix la prova fiscal.",
  "fiscal_test.uncertain":
    "El resultat és incert. Espera un moment i torna-ho a provar. Waitron conservarà el mateix registre de prova.",
  "fiscal_test.back": "Enrere",
  "fiscal_test.continue": "Continua",
  "fiscal_test.running": "Prova en curs…",
  "fiscal_test.run": "Executa la prova fiscal",
};

export const restoreValencia = {
  "restore.allocation_placeholder": "Apega el registre de recuperació del custodi o del mòbil.",
  "restore.allocation_key_missing": "Introduïx la clau mestra de la còpia seleccionada.",
  "restore.allocation_isolation_missing": "Confirma que esta és l’única recuperació en curs.",
  "restore.allocation_retained":
    "He guardat esta sol·licitud amb els registres externs de recuperació.",
  "restore.allocation_review": "Guarda esta sol·licitud de recuperació",
  "restore.allocation_request_warning":
    "Esta sol·licitud no confirma l’activació. Guarda també el registre extern de la incidència que se’n genere.",
  "restore.allocation_download": "Guarda la sol·licitud",
  "restore.preview_no_master_key":
    "Esta còpia no té clau mestra i no es pot restaurar. Tria una còpia més recent.",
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
  "restore.drive.unavailable":
    "Ara mateix el servidor no pot llegir les unitats USB. Reinicia’l i torna a obrir esta pàgina.",
  "restore.master_key_missing": "Introduïx la clau mestra.",
  "restore.acknowledge":
    "Confirme que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore.acknowledge_help":
    "Comprova tots els altres servidors del restaurant abans de restaurar la còpia. Un servidor encara en funcionament pot tindre dades més recents que la còpia.",
  "restore.fix_fields": "Corregix els camps marcats per a continuar.",
  "restore.review_first":
    "Prem Revisa la còpia i introduïx les dades de recuperació que et demane abans de restaurar-la.",
  "restore_bucket.intro":
    "Introduïx les dades i les claus d’accés al contenidor que t’ha donat el proveïdor d’emmagatzematge. Després introduïx la clau mestra.",
  "restore_bucket.choose_folder":
    "Esta carpeta conté diverses còpies. Tria la carpeta que feia servir el servidor antic.",
  "restore_bucket.folder_required":
    "Introduïx la carpeta exacta que feia servir el servidor antic i torna a revisar la còpia.",
  "restore_bucket.acknowledge":
    "Confirme que no hi ha cap altre servidor en funcionament amb dades més recents del restaurant.",
  "restore_bucket.venue_confirm": "Esta és la meua empresa. Restaura-la en este servidor.",
  "restore_bucket.venue_missing": "Confirma que esta és la teua empresa.",
  "restore_bucket.fix_fields": "Corregix els camps marcats per a continuar.",
  "restore_bucket.check.venue": "Comprova la confirmació que esta és la teua empresa.",
  "cloud_restore.intro":
    "Fes servir una instantània verificada d’un local en preparació o de demostració. Para el servidor antic i els altres servidors que continuen en funcionament abans de restaurar-la. Es perdran els canvis posteriors a la instantània.",
  "cloud_restore.enter_code": "Introduïx este codi en el compte de Waitron Cloud:",
  "cloud_restore.open_cloud": "Obri Waitron Cloud",
  "cloud_restore.no_checked_copies":
    "Waitron Cloud encara no té cap còpia verificada d’este local.",
  "cloud_restore.review_fixes_choice": "Quan revises la còpia, la tria quedarà fixada.",
  "cloud_restore.selection.fixed":
    "Per a triar una altra còpia, selecciona Tanca l’accés de recuperació en Waitron Cloud i inicia una sol·licitud nova.",
  "cloud_restore.selection.approve_again":
    "Torna a aprovar la mateixa sol·licitud en Waitron Cloud i torna a triar la còpia.",
  "cloud_restore.acknowledge":
    "Confirme que el servidor antic i la resta de servidors estan parats i accepte perdre els canvis posteriors a la instantània.",
  "cloud_restore.acknowledge_missing":
    "Confirma que el servidor antic i la resta de servidors estan parats i que acceptes perdre els canvis posteriors a la instantània.",
  "cloud_restore.fix_fields": "Corregix els camps marcats per a continuar.",
  "live_source.passphrase_short": "Introduïx una frase de pas de 12 caràcters com a mínim.",
  "live_source.fix_fields": "Corregix els camps marcats per a continuar.",
  "live_source.empty_intro":
    "Crea un restaurant nou en funcionament i introduïx-ne la configuració.",
  "config_preview.no_reconnect": "No hi ha cap aparell en la llista per a tornar a connectar.",
  "fiscal_test.name_limit":
    "Que s’accepte l’enviament de prova no demostra que el nom coincidisca. Comprova que el nom legal i el NIF coincidixen amb els del registre fiscal.",
  "fiscal_test.rejected":
    "L’AEAT ha rebutjat l’enviament de prova. Corregix el certificat o les dades del restaurant i torna-ho a provar.",
  "fiscal_test.certificate_not_accepted":
    "L’AEAT no ha acceptat el certificat. Tria Enrere per a seleccionar-ne un altre i repetix la prova fiscal.",
} satisfies Partial<typeof restoreCa>;
