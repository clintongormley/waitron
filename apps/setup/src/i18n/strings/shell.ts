// setup-app.ts's own text: the page title and every refusal and outcome the shell hands a screen.

export const shellEn = {
  "shell.problem_report.title": "Report a problem",
  "shell.problem_report.cancel": "Cancel",
  "shell.problem_report.description": "What happened?",
  "shell.problem_report.scope":
    "Save only this browser's activity to a file you keep; nothing is stored on the box or sent anywhere.",
  "shell.problem_report.warning":
    "Your description may identify someone. Do not include passwords, payment details or personal information.",
  "shell.problem_report.preview": "Report preview",
  "shell.problem_report.description_invalid":
    "Use up to 2,000 characters and remove unsupported characters.",
  "shell.problem_report.download": "Download report",
  "shell.problem_report.download_failed":
    "This report wasn't downloaded. Press Download report to try again.",

  "shell.first_setup.owner_required":
    "This page no longer controls this setup, so it can't continue it. This setup may have been continued or stopped from another page or device.",
  "shell.first_setup.attempt_conflict":
    "This request wasn't carried out. This setup may have changed after this page last read it. Reload this page to see how far this setup has got.",
  "shell.first_setup.attempt_uncertain":
    "This box has an unfinished first setup. Reload this page to see how to continue.",
  "shell.setup_not_accepted":
    "This box refused this request, because it didn't come from the box's own page over a secure connection. Open this box's own address, starting with https://, then try again.",
  "shell.setup_conflict":
    "This request wasn't carried out. This setup may have changed after this page last read it. Reload this page to see how far this setup has got.",
  "shell.provisioning.first_setup_held":
    "This box has an unfinished first setup, so nothing else can be set up on it yet. Reload this page to see your choices for the unfinished setup.",
  "shell.restore.first_setup_held":
    "This box has an unfinished first setup, so this backup wasn't restored. Reload this page to see your choices for the unfinished setup.",
  "shell.reset.first_setup_held":
    "This box has an unfinished first setup, so it wasn't reset. Reload this page to see your choices for the unfinished setup.",
  "shell.first_setup.attempt_invalid":
    "This box couldn't read or save its record of this setup, so this step has stopped. Reload this page. If this message comes back, open this page in a new tab.",
  "shell.first_setup.start_again_incomplete":
    "This box hasn't finished deleting the old setup. Reload this page to see how to continue.",
  "shell.first_setup.disk_full":
    "This box's disk is full, so Waitron can't save anything. Restart the box so that it can delete old logs and crash reports, then try again. If the disk is still full, Waitron can't free more space by itself: reinstalling it erases this box's data, including sales, and only data in a backup can be restored.",
  "shell.first_setup.disk_full_restart_unknown":
    "The box's disk is full, so Waitron cannot save anything. Reinstalling Waitron erases the box's data, including sales. Only data in a backup can be restored afterwards.",
  "shell.first_setup.series_minute_taken":
    "Setup couldn't finish, because the name Waitron chose for this installation is already in use. This is a fault in Waitron. Reload this page to see how to continue.",
  "shell.first_setup.configuration_unreadable":
    "This box can no longer read the configuration export you imported, so this setup can't continue. Reload this page to see how to continue.",
  "shell.first_setup.clock_step_unsaved":
    "This box's time was set from this device, but the record of that change couldn't be saved, so setup hasn't finished. Try again.",
  "shell.clock_step_unsaved":
    "This box's time was set from this device, but the record of that change couldn't be saved, so this step hasn't finished. Try again.",

  "shell.document_title": "Waitron — set up your box",
  "shell.reload": "Reload",
  "shell.reload_open_till": "Reload to open Point of Sale",
  "shell.theme.label": "Theme",
  "shell.theme.light": "Light",
  "shell.theme.dark": "Dark",
  "shell.theme.device": "Follow device",
  "shell.about.title": "About Waitron",
  "shell.about.close": "Close",

  "shell.connection.setup_unavailable":
    "Setup isn't available at this address. This box may already be set up, or this address may belong to another site. Check the address, then reload this page.",
  "shell.connection.server_problem": "Request unsuccessful, please try again.",
  "shell.connection.provision_secure":
    "This page isn't using a secure connection, so the box can't show your master key here. Set up the secure connection, then try again.",

  "shell.not_ready": "This box isn't ready for this step yet. Wait a minute, then try again.",
  "shell.operation_conflict": "This box can't use the setup it has saved. Reload this page.",
  "shell.already_provisioning":
    "This box is busy with another setup step, so this request wasn't carried out. Wait for that step to finish, then reload this page.",
  "shell.already_provisioned": "This box is already set up.",

  "shell.venue_error.territory_country_mismatch": "The country must match the fiscal territory.",
  "shell.venue_error.invalid_locales": "Choose the default receipt language.",
  "shell.venue_error.regime_not_implemented": "That fiscal territory isn't supported yet.",
  "shell.venue_error.other":
    "This box didn't accept these venue details ({code}). Check them, then try again.",

  "shell.review.request_invalid": "This box didn't accept these details. Check them and try again.",
  "shell.review.request_invalid_field":
    "This box didn't accept one of these details ({field}). Correct it with Edit, then press Provision this box again.",
  "shell.review.email_invalid":
    "This box didn't accept the operator's email address. Correct it with Edit, then press Provision this box again.",

  "shell.fiscal_test.required":
    "This box can't take real sales yet, because it couldn't confirm that the tax agency (AEAT) accepted a test invoice for this setup. Reload this page to see how to continue.",

  "shell.provision.usb_demo_refused":
    "Demo isn't available on a box installed from the Waitron USB drive. Reload this page, then choose another option.",
  "shell.provision.throwaway_refused":
    "This box is set up for real sales, so Demo and Prepare your restaurant aren't available. Reload this page, then choose another option.",

  "shell.disk_master_key.unavailable":
    "This box couldn't prepare its disk for the master key, because its disk service wasn't available. Try again in a minute.",
  "shell.disk_master_key.retry":
    "This box couldn't prepare its disk for the master key. Try again in a minute.",
  "shell.provision.failed": "Request unsuccessful, please try again.",
  "shell.provision.no_reply":
    "The box didn't reply, so this page can't tell whether this step finished. Check that the box is switched on and connected to the network, then try again.",

  "shell.adopt.vault_not_empty":
    "This box already holds saved keys for other services, and joining would make them unreadable for good. Nothing was changed.",
  "shell.adopt.vault_key_differs":
    "This box's own settings give a WAITRON_CREDENTIALS_KEY setting a value that is not the primary box's, so after joining it could not open its saved keys. Nothing was changed.",
  "shell.adopt.setting_missing":
    "This box's own settings leave out {variable}, which it needs to start after joining this primary box. Nothing was changed.",
  "shell.adopt.setting_unusable":
    "This box's own {variable} setting has a value it could not start with after joining this primary box. Nothing was changed.",
  "shell.adopt.unreleased_build":
    "This copy of Waitron is not a released version, so it cannot run for real sales, and this primary box is for real sales. Nothing was changed.",
  "shell.adopt.environment_mismatch":
    "This box's WAITRON_ENV setting names a different mode from the primary box's: one is for real sales, the other for testing. Nothing was changed.",
  "shell.adopt.incomplete":
    "A previous attempt to join this box to a restaurant stopped partway and left it partly set up. It cannot be finished.",

  "shell.reset.resetting":
    "The box is resetting and will restart. Wait a minute, then reload this page to start setup again. If joining again says the previous join stopped partway, the reset did not run: press Reset this box again.",
  "shell.reset.unavailable": "There is no half-finished join to reset on this box.",

  "shell.restore.connection_interrupted": "The connection to the box dropped before it finished.",
  "shell.restore.space":
    "The box does not have enough free space to restore this backup, or could not measure its free space.",
  "shell.restore.archive_resource_limit":
    "The box cannot copy or open this backup within its size and free-space limits, or could not measure its free space.",
  "shell.restore.copy_changed": "The backup file changed after you reviewed it.",
  "shell.restore.successor_unconfirmed":
    "The replacement box is not confirmed as switched off for good.",
  "shell.restore.drive_file_unreadable": "The backup file could not be read.",
  "shell.restore.administrator_password_missing":
    "This backup has no active administrator with a password.",
  "shell.restore.manifest_invalid": "The backup manifest is damaged or incomplete.",
  "shell.restore.manifest_unsupported": "This backup uses an unsupported format.",
  "shell.restore.other_version":
    "This backup file was made by a different version of Waitron. This box's version cannot restore it.",

  "shell.bucket.no_answer":
    "The copy could not be restored. If an earlier restore choice is still saved, it will run when the box starts.",
  "shell.bucket.refused_code":
    "The copy could not be restored. ({code}) If an earlier restore choice is still saved, it will run when the box starts.",
  "shell.bucket.unopenable": "The live backup could not be opened.",
  "shell.bucket.other_version":
    "The copy in the backup location was made by a different version of Waitron. This box's version cannot restore it.",
  "shell.remote.copy_changed": "The backup changed after you reviewed it.",
  "shell.bucket.key_or_access": "The backup location refused this copy.",
  "shell.bucket.pointer_missing": "No copy was found at this location.",
  "shell.bucket.pointer_unverified": "The copy’s signature could not be verified.",
  "shell.bucket.venue_unconfirmed":
    "The copy in the backup location names no business tax id, so it cannot be confirmed or restored.",
  "shell.bucket.pointer_invalid":
    "The backup location's record of its newest copy is damaged, so it cannot be rebuilt from. Nothing was changed.",
  "shell.bucket.integrity_failed":
    "The downloaded copy did not pass its checks. Nothing on this box was changed.",
  "shell.bucket.state_missing":
    "The copy in the backup location does not hold the old box's locked settings, so it cannot be rebuilt from.",
  "shell.bucket.identity_unknown":
    "The copy in the backup location does not say which business it belongs to, so it cannot be restored. Nothing on this box was changed.",
  "shell.bucket.restore_failed": "The copy could not be downloaded from the backup location.",
  "shell.bucket.request_failed": "The backup location did not answer or refused access.",
  "shell.bucket.disk_full":
    "This box's disk filled while the copy was downloading. Nothing on this box was changed.",
  "shell.bucket.already_provisioning":
    "This box is busy with another setup step, so this request wasn't carried out. Wait for that step to finish, then try again.",
  "shell.bucket.request_invalid": "The box rejected the details.",

  "shell.cloud.other_version":
    "The backup was made by a different version of Waitron. This box's version cannot restore it.",
  "shell.cloud.unopenable":
    "This backup could not be opened. It is damaged, or the backup encryption key Waitron Cloud holds for it does not open it.",
  "shell.cloud.environment_mismatch": "This backup is from a venue in a different mode.",
  "shell.cloud.unavailable": "Cloud recovery is unavailable.",
  "shell.cloud.restore_unavailable":
    "Cloud recovery is unavailable. If an earlier restore choice is still saved, it will run when the box starts.",
  "shell.cloud.request_invalid": "The box rejected the details.",

  "shell.configuration.outdated":
    "This configuration export uses an older format that this box can't import. Update Waitron on the original box, then download a new configuration export.",
  "shell.configuration.newer":
    "This export comes from a newer version of Waitron. Update the software on this box then load the export again.",
  "shell.configuration.passphrase_invalid": "This passphrase does not open the export.",
  "shell.configuration.counter_tables":
    "This configuration export wasn't imported, because it assigns tables to a counter. Move those tables on the original box, then download a new configuration export.",
  "shell.configuration.failed": "Request unsuccessful, please try again.",
  "shell.configuration.request_invalid":
    "This configuration export wasn't imported, because this box didn't accept what it contains. Download a new configuration export from the original box, then try again.",
  "shell.configuration.department_deleted":
    "This configuration export wasn't imported, because it refers to a deleted department or service zone. Correct this on the original box, then download a new configuration export.",
  "shell.configuration.contract_overlaps":
    "This configuration export wasn't imported, because one person has two contracts with overlapping dates. Correct the dates on the original box, then download a new configuration export.",
  "shell.configuration.zone_deleted":
    "This configuration export wasn't imported, because it contains a deleted service zone. Correct this on the original box, then download a new configuration export.",
  "shell.configuration.file_rejected":
    "This box didn't accept this configuration export. Choose the file again, or download a new configuration export from the original box.",
  "shell.configuration.language_invalid":
    "This configuration export wasn't imported, because Waitron doesn't accept one of its language settings. Correct it on the original box, then download a new configuration export.",
  "shell.configuration.image_invalid":
    "This configuration export wasn't imported, because Waitron doesn't accept the details of one of its images. Replace that image on the original box, then download a new configuration export.",
  "shell.configuration.venue_invalid":
    "This configuration export wasn't imported, because Waitron doesn't accept some of its venue details. Correct them on the original box, then download a new configuration export.",
  "shell.configuration.duplicate_names":
    "This configuration export wasn't imported, because it contains duplicate names. Rename them on the original box, then download a new configuration export.",
  "shell.configuration.disk_full": "The box's disk is full.",
  "shell.configuration.import_limit":
    "This configuration export wasn't imported, because it's too large for this box.",
  "shell.configuration.unreadable":
    "This file isn't a configuration export that Waitron can read. Choose the file you saved with Download configuration export.",
  "shell.configuration.category_name_taken":
    "This configuration export wasn't imported, because it has two categories named “{name}” in the same place. Rename one on the original box, then download a new configuration export.",
  "shell.configuration.product_name_taken":
    "This configuration export wasn't imported, because it has two active products or variants named “{name}”. Rename one on the original box, then download a new configuration export.",
  "shell.configuration.privacy_notice_url_invalid":
    "This configuration export wasn't imported, because Waitron doesn't accept the address of its privacy notice web page. Correct the address on the original box, then download a new configuration export.",
  "shell.configuration.privacy_notice_url_too_long":
    "This configuration export wasn't imported, because the address of its privacy notice web page is too long. Shorten the address on the original box, then download a new configuration export.",
  "shell.configuration.privacy_email_invalid":
    "This configuration export wasn't imported, because Waitron doesn't accept its privacy email address. Correct the address on the original box, then download a new configuration export.",
  "shell.configuration.privacy_email_too_long":
    "This configuration export wasn't imported, because its privacy email address is too long. Shorten the address on the original box, then download a new configuration export.",
} as const;

export const shellEs: Record<keyof typeof shellEn, string> = {
  "shell.problem_report.title": "Informar de un problema",
  "shell.problem_report.cancel": "Cancelar",
  "shell.problem_report.description": "¿Qué ha pasado?",
  "shell.problem_report.scope":
    "Guarda solo la actividad de este navegador en un archivo que conservas; no se guarda nada en el servidor ni se envía a ningún sitio.",
  "shell.problem_report.warning":
    "Tu descripción puede identificar a alguien. No incluyas contraseñas, datos de pago ni información personal.",
  "shell.problem_report.preview": "Vista previa del informe",
  "shell.problem_report.description_invalid":
    "Usa hasta 2000 caracteres y elimina los caracteres no admitidos.",
  "shell.problem_report.download": "Descargar informe",
  "shell.problem_report.download_failed":
    "Este informe no se ha descargado. Pulsa «Descargar informe» para volver a intentarlo.",

  "shell.first_setup.owner_required":
    "Esta página ya no controla esta configuración, así que no puede continuarla. Puede que se haya continuado o detenido desde otra página o dispositivo.",
  "shell.first_setup.attempt_conflict":
    "Esta petición no se ha llevado a cabo. Puede que esta configuración haya cambiado después de que esta página la leyera por última vez. Recarga esta página para ver en qué punto está.",
  "shell.first_setup.attempt_uncertain":
    "Este servidor tiene una primera configuración sin terminar. Recarga esta página para ver cómo continuar.",
  "shell.setup_not_accepted":
    "Este servidor ha rechazado esta petición, porque no venía de la página del propio servidor con una conexión segura. Abre la dirección de este servidor que empieza por https:// y vuelve a intentarlo.",
  "shell.setup_conflict":
    "Esta petición no se ha llevado a cabo. Puede que esta configuración haya cambiado después de que esta página la leyera por última vez. Recarga esta página para ver en qué punto está.",
  "shell.provisioning.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que todavía no se puede configurar nada más. Recarga esta página para ver qué puedes hacer con ella.",
  "shell.restore.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que esta copia no se ha restaurado. Recarga esta página para ver qué puedes hacer con ella.",
  "shell.reset.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que no se ha restablecido. Recarga esta página para ver qué puedes hacer con ella.",
  "shell.first_setup.attempt_invalid":
    "Este servidor no ha podido leer o guardar su registro de esta configuración, así que este paso se ha detenido. Recarga esta página. Si vuelve a aparecer este mensaje, abre esta página en una pestaña nueva.",
  "shell.first_setup.start_again_incomplete":
    "Este servidor no ha terminado de borrar la configuración anterior. Recarga esta página para ver cómo continuar.",
  "shell.first_setup.disk_full":
    "El disco de este servidor está lleno, así que Waitron no puede guardar nada. Reinicia el servidor para que pueda eliminar registros e informes de fallos antiguos y vuelve a intentarlo. Si el disco sigue lleno, Waitron no puede liberar más espacio por sí solo: reinstalarlo borra los datos de este servidor, incluidas las ventas, y solo se pueden restaurar los datos de una copia de seguridad.",
  "shell.first_setup.disk_full_restart_unknown":
    "El disco del servidor está lleno, así que Waitron no puede guardar nada. Reinstalar Waitron borra los datos del servidor, incluidas las ventas. Después, solo se pueden restaurar los datos guardados en una copia de seguridad.",
  "shell.first_setup.series_minute_taken":
    "La configuración no ha podido terminar, porque el nombre que Waitron eligió para esta instalación ya está en uso. Es un fallo de Waitron. Recarga esta página para ver cómo continuar.",
  "shell.first_setup.configuration_unreadable":
    "Este servidor ya no puede leer la exportación de configuración que importaste, así que esta configuración no puede continuar. Recarga esta página para ver qué puedes hacer.",
  "shell.first_setup.clock_step_unsaved":
    "La hora de este servidor se ha puesto desde este dispositivo, pero no se ha podido guardar el registro de ese cambio, así que la configuración no ha terminado. Vuelve a intentarlo.",
  "shell.clock_step_unsaved":
    "La hora de este servidor se ha puesto desde este dispositivo, pero no se ha podido guardar el registro de ese cambio, así que este paso no ha terminado. Vuelve a intentarlo.",

  "shell.document_title": "Waitron — configura tu servidor",
  "shell.reload": "Recargar",
  "shell.reload_open_till": "Recargar para abrir Punto de venta",
  "shell.theme.label": "Tema",
  "shell.theme.light": "Claro",
  "shell.theme.dark": "Oscuro",
  "shell.theme.device": "Según el dispositivo",
  "shell.about.title": "Acerca de Waitron",
  "shell.about.close": "Cerrar",

  "shell.connection.setup_unavailable":
    "La configuración no está disponible en esta dirección. Puede que este servidor ya esté configurado o que la dirección sea de otro sitio web. Comprueba la dirección y recarga esta página.",
  "shell.connection.server_problem": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "shell.connection.provision_secure":
    "Esta página no usa una conexión segura, así que el servidor no puede mostrarte aquí la clave maestra. Configura la conexión segura y vuelve a intentarlo.",

  "shell.not_ready":
    "Este servidor todavía no está listo para este paso. Espera un minuto y vuelve a intentarlo.",
  "shell.operation_conflict":
    "Este servidor no puede usar la configuración que tiene guardada. Recarga esta página.",
  "shell.already_provisioning":
    "Este servidor está ocupado con otro paso de la configuración, así que esta petición no se ha llevado a cabo. Espera a que termine ese paso y recarga esta página.",
  "shell.already_provisioned": "Este servidor ya está configurado.",

  "shell.venue_error.territory_country_mismatch":
    "El país debe coincidir con el territorio fiscal.",
  "shell.venue_error.invalid_locales": "Elige el idioma predeterminado del recibo.",
  "shell.venue_error.regime_not_implemented": "Ese territorio fiscal aún no está disponible.",
  "shell.venue_error.other":
    "Este servidor no ha aceptado estos datos del local ({code}). Revísalos y vuelve a intentarlo.",

  "shell.review.request_invalid":
    "Este servidor no ha aceptado estos datos. Revísalos y vuelve a intentarlo.",
  "shell.review.request_invalid_field":
    "Este servidor no ha aceptado uno de estos datos ({field}). Corrígelo con «Editar» y vuelve a pulsar «Configurar este servidor».",
  "shell.review.email_invalid":
    "Este servidor no ha aceptado el correo del operador. Corrígelo con «Editar» y vuelve a pulsar «Configurar este servidor».",

  "shell.fiscal_test.required":
    "Este servidor todavía no puede registrar ventas reales, porque no ha podido confirmar que la AEAT haya aceptado una factura de prueba para esta configuración. Recarga esta página para ver cómo continuar.",

  "shell.provision.usb_demo_refused":
    "Demostración no está disponible en un servidor instalado desde la memoria USB de Waitron. Recarga esta página y elige otra opción.",
  "shell.provision.throwaway_refused":
    "Este servidor está preparado para ventas reales, así que Demostración y Prepara tu restaurante no están disponibles. Recarga esta página y elige otra opción.",

  "shell.disk_master_key.unavailable":
    "Este servidor no ha podido preparar su disco para la clave maestra, porque su servicio de disco no estaba disponible. Vuelve a intentarlo en un minuto.",
  "shell.disk_master_key.retry":
    "Este servidor no ha podido preparar su disco para la clave maestra. Vuelve a intentarlo en un minuto.",
  "shell.provision.failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "shell.provision.no_reply":
    "El servidor no ha respondido, así que esta página no puede saber si este paso ha terminado. Comprueba que el servidor esté encendido y conectado a la red, y vuelve a intentarlo.",

  "shell.adopt.vault_not_empty":
    "Este servidor ya guarda claves de otros servicios y, al unirlo, dejarían de poder leerse para siempre. No se ha cambiado nada.",
  "shell.adopt.vault_key_differs":
    "La configuración propia de este servidor da a un ajuste WAITRON_CREDENTIALS_KEY un valor que no es el del servidor principal, así que, tras unirse, no podría abrir sus claves guardadas. No se ha cambiado nada.",
  "shell.adopt.setting_missing":
    "La configuración propia de este servidor no incluye {variable}, que necesita para arrancar después de unirse a este servidor principal. No se ha cambiado nada.",
  "shell.adopt.setting_unusable":
    "El ajuste {variable} de este servidor tiene un valor con el que no podría arrancar después de unirse a este servidor principal. No se ha cambiado nada.",
  "shell.adopt.unreleased_build":
    "Esta copia de Waitron no es una versión publicada, así que no puede funcionar para ventas reales, y este servidor principal es para ventas reales. No se ha cambiado nada.",
  "shell.adopt.environment_mismatch":
    "El ajuste WAITRON_ENV de este servidor indica un modo distinto del del servidor principal: uno es para ventas reales y el otro para pruebas. No se ha cambiado nada.",
  "shell.adopt.incomplete":
    "Un intento anterior de unir este servidor a un restaurante se detuvo y lo dejó configurado a medias. No se puede terminar.",

  "shell.reset.resetting":
    "El servidor se está restableciendo y se reiniciará. Espera un minuto y recarga esta página para volver a empezar la configuración. Si al unirlo de nuevo se indica que la unión anterior se detuvo a medias, el restablecimiento no se ha hecho: vuelve a pulsar Restablecer este servidor.",
  "shell.reset.unavailable": "No hay ninguna unión a medias que restablecer en este servidor.",

  "shell.restore.connection_interrupted":
    "Se ha perdido la conexión con el servidor antes de terminar.",
  "shell.restore.space":
    "El servidor no tiene espacio libre suficiente para restaurar esta copia, o no ha podido medir el espacio libre.",
  "shell.restore.archive_resource_limit":
    "El servidor no puede copiar o abrir este archivo de copia dentro de sus límites de tamaño y espacio libre, o no ha podido medir el espacio libre.",
  "shell.restore.copy_changed": "El archivo de copia ha cambiado después de revisarlo.",
  "shell.restore.successor_unconfirmed":
    "No se ha confirmado que el servidor de sustitución esté apagado para siempre.",
  "shell.restore.drive_file_unreadable": "No se ha podido leer el archivo de copia.",
  "shell.restore.administrator_password_missing":
    "Esta copia no tiene ningún administrador activo con contraseña.",
  "shell.restore.manifest_invalid": "El manifiesto de la copia está dañado o incompleto.",
  "shell.restore.manifest_unsupported": "Esta copia usa un formato no compatible.",
  "shell.restore.other_version":
    "Este archivo de copia de seguridad se hizo con otra versión de Waitron. La versión de este servidor no puede restaurarlo.",

  "shell.bucket.no_answer":
    "No se ha podido restaurar la copia. Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor.",
  "shell.bucket.refused_code":
    "No se ha podido restaurar la copia. ({code}) Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor.",
  "shell.bucket.unopenable": "No se ha podido abrir la copia en directo.",
  "shell.bucket.other_version":
    "La copia de la ubicación de la copia de seguridad se hizo con otra versión de Waitron. La versión de este servidor no puede restaurarla.",
  "shell.remote.copy_changed": "La copia ha cambiado después de revisarla.",
  "shell.bucket.key_or_access":
    "La ubicación de la copia de seguridad rechazó el acceso a esta copia.",
  "shell.bucket.pointer_missing": "No se ha encontrado ninguna copia en esta ubicación.",
  "shell.bucket.pointer_unverified": "No se ha podido verificar la firma de la copia.",
  "shell.bucket.venue_unconfirmed":
    "La copia de la ubicación de la copia de seguridad no indica ningún NIF del negocio, así que no se puede confirmar ni restaurar.",
  "shell.bucket.pointer_invalid":
    "El registro de la copia más reciente de la ubicación de la copia de seguridad está dañado, así que no se puede reconstruir a partir de él. No se ha cambiado nada.",
  "shell.bucket.integrity_failed":
    "La copia descargada no ha superado las comprobaciones. No se ha cambiado nada en este servidor.",
  "shell.bucket.state_missing":
    "La copia de la ubicación de la copia de seguridad no guarda los ajustes cifrados del servidor anterior, así que no se puede reconstruir a partir de ella.",
  "shell.bucket.identity_unknown":
    "La copia de la ubicación de la copia de seguridad no indica a qué negocio pertenece, así que no se puede restaurar. No se ha cambiado nada en este servidor.",
  "shell.bucket.restore_failed":
    "No se ha podido descargar la copia de la ubicación de la copia de seguridad.",
  "shell.bucket.request_failed":
    "La ubicación de la copia de seguridad no ha respondido o ha rechazado el acceso.",
  "shell.bucket.disk_full":
    "El disco de este servidor se ha llenado mientras se descargaba la copia. No se ha cambiado nada en este servidor.",
  "shell.bucket.already_provisioning":
    "Este servidor está ocupado con otro paso de la configuración, así que esta petición no se ha llevado a cabo. Espera a que termine ese paso y vuelve a intentarlo.",
  "shell.bucket.request_invalid": "El servidor ha rechazado los datos.",

  "shell.cloud.other_version":
    "La copia se hizo con otra versión de Waitron. La versión de este servidor no puede restaurarla.",
  "shell.cloud.unopenable":
    "No se ha podido abrir esta copia. Está dañada, o la clave de cifrado de copias que Waitron Cloud guarda para ella no la abre.",
  "shell.cloud.environment_mismatch": "Esta copia es de un local en otro modo.",
  "shell.cloud.unavailable": "La recuperación desde Cloud no está disponible.",
  "shell.cloud.restore_unavailable":
    "La recuperación desde Cloud no está disponible. Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor.",
  "shell.cloud.request_invalid": "El servidor ha rechazado los datos.",

  "shell.configuration.outdated":
    "Esta exportación de configuración usa un formato anterior que este servidor no puede importar. Actualiza Waitron en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.newer":
    "Esta exportación viene de una versión más reciente de Waitron. Actualiza el software de este servidor y vuelve a cargar la exportación.",
  "shell.configuration.passphrase_invalid": "Esta frase de contraseña no abre la exportación.",
  "shell.configuration.counter_tables":
    "Esta exportación de configuración no se ha importado, porque asigna mesas a un mostrador. Mueve esas mesas en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "shell.configuration.request_invalid":
    "Esta exportación de configuración no se ha importado, porque este servidor no ha aceptado su contenido. Descarga una nueva del servidor original y vuelve a intentarlo.",
  "shell.configuration.department_deleted":
    "Esta exportación de configuración no se ha importado, porque hace referencia a un departamento o una zona de servicio eliminados. Corrígelo en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.contract_overlaps":
    "Esta exportación de configuración no se ha importado, porque una persona tiene dos contratos con fechas que se solapan. Corrige las fechas en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.zone_deleted":
    "Esta exportación de configuración no se ha importado, porque contiene una zona de servicio eliminada. Corrígelo en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.file_rejected":
    "Este servidor no ha aceptado esta exportación de configuración. Vuelve a elegir el archivo o descarga una nueva exportación de configuración del servidor original.",
  "shell.configuration.language_invalid":
    "Esta exportación de configuración no se ha importado, porque Waitron no acepta uno de sus ajustes de idioma. Corrígelo en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.image_invalid":
    "Esta exportación de configuración no se ha importado, porque Waitron no acepta los datos de una de sus imágenes. Sustituye esa imagen en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.venue_invalid":
    "Esta exportación de configuración no se ha importado, porque Waitron no acepta algunos de sus datos del local. Corrígelos en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.duplicate_names":
    "Esta exportación de configuración no se ha importado, porque contiene nombres duplicados. Cámbialos en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.disk_full": "El disco del servidor está lleno.",
  "shell.configuration.import_limit":
    "Esta exportación de configuración no se ha importado, porque es demasiado grande para este servidor.",
  "shell.configuration.unreadable":
    "Este archivo no es una exportación de configuración que Waitron pueda leer. Elige el archivo que guardaste con «Descargar configuración».",
  "shell.configuration.category_name_taken":
    "Esta exportación de configuración no se ha importado, porque tiene dos categorías llamadas «{name}» en el mismo lugar. Cambia el nombre de una en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.product_name_taken":
    "Esta exportación de configuración no se ha importado, porque tiene dos productos o variantes activos llamados «{name}». Cambia el nombre de uno en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.privacy_notice_url_invalid":
    "Esta exportación de configuración no se ha importado, porque Waitron no acepta la dirección de la página web de su aviso de privacidad. Corrige la dirección en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.privacy_notice_url_too_long":
    "Esta exportación de configuración no se ha importado, porque la dirección de la página web de su aviso de privacidad es demasiado larga. Acórtala en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.privacy_email_invalid":
    "Esta exportación de configuración no se ha importado, porque Waitron no acepta su correo de privacidad. Corrige el correo en el servidor original y descarga una nueva exportación de configuración.",
  "shell.configuration.privacy_email_too_long":
    "Esta exportación de configuración no se ha importado, porque su correo de privacidad es demasiado largo. Acórtalo en el servidor original y descarga una nueva exportación de configuración.",
};

export const shellCa: Record<keyof typeof shellEn, string> = {
  "shell.problem_report.title": "Informa d’un problema",
  "shell.problem_report.cancel": "Cancel·la",
  "shell.problem_report.description": "Què ha passat?",
  "shell.problem_report.scope":
    "Desa només l’activitat d’aquest navegador en un fitxer que et quedes tu. No es desa res al servidor ni s’envia enlloc.",
  "shell.problem_report.warning":
    "La descripció pot identificar algú. No hi incloguis contrasenyes, dades de pagament ni informació personal.",
  "shell.problem_report.preview": "Previsualització de l’informe",
  "shell.problem_report.description_invalid":
    "Fes servir un màxim de 2.000 caràcters i treu els caràcters no admesos.",
  "shell.problem_report.download": "Baixa l’informe",
  "shell.problem_report.download_failed":
    "No s’ha baixat l’informe. Prem «Baixa l’informe» per tornar-ho a provar.",

  "shell.first_setup.owner_required":
    "Aquesta pàgina ja no controla la configuració i no la pot continuar. Pot ser que s’hagi continuat o aturat des d’una altra pàgina o dispositiu.",
  "shell.first_setup.attempt_conflict":
    "No s’ha fet el que has demanat. Pot ser que la configuració hagi canviat des de l’última consulta d’aquesta pàgina. Torna a carregar la pàgina per veure com està ara.",
  "shell.first_setup.attempt_uncertain":
    "El servidor té una configuració inicial inacabada. Torna a carregar la pàgina per veure com continuar.",
  "shell.setup_not_accepted":
    "El servidor ha rebutjat la petició perquè no venia de la seva pròpia pàgina per una connexió segura. Obre l’adreça del servidor que comença per https:// i torna-ho a provar.",
  "shell.setup_conflict":
    "No s’ha fet el que has demanat. Pot ser que la configuració hagi canviat des de l’última consulta d’aquesta pàgina. Torna a carregar la pàgina per veure com està ara.",
  "shell.provisioning.first_setup_held":
    "El servidor té una configuració inicial inacabada i encara no se’n pot iniciar cap altra. Torna a carregar la pàgina per veure les opcions de la configuració inacabada.",
  "shell.restore.first_setup_held":
    "El servidor té una configuració inicial inacabada i no s’ha restaurat la còpia de seguretat. Torna a carregar la pàgina per veure les opcions de la configuració inacabada.",
  "shell.reset.first_setup_held":
    "El servidor té una configuració inicial inacabada i no s’ha restablert. Torna a carregar la pàgina per veure les opcions de la configuració inacabada.",
  "shell.first_setup.attempt_invalid":
    "El servidor no ha pogut llegir o desar el registre de la configuració i aquest pas s’ha aturat. Torna a carregar aquesta pàgina. Si torna a aparèixer aquest missatge, obre aquesta pàgina en una pestanya nova.",
  "shell.first_setup.start_again_incomplete":
    "El servidor no ha acabat d’esborrar la configuració anterior. Torna a carregar la pàgina per veure com continuar.",
  "shell.first_setup.disk_full":
    "El disc del servidor és ple i Waitron no pot guardar res. Reinicia el servidor perquè pugui esborrar registres antics i informes d’errors i torna-ho a provar. Si el disc continua ple, Waitron no pot alliberar més espai tot sol. Reinstal·lar-lo esborra les dades del servidor, incloses les vendes, i només es poden restaurar les dades d’una còpia de seguretat.",
  "shell.first_setup.disk_full_restart_unknown":
    "El disc del servidor és ple i Waitron no pot guardar res. Reinstal·lar Waitron esborra les dades del servidor, incloses les vendes. Després, només es poden restaurar les dades guardades en una còpia de seguretat.",
  "shell.first_setup.series_minute_taken":
    "No s’ha pogut acabar la configuració perquè el nom que Waitron ha triat per a la instal·lació ja està en ús. És un error de Waitron. Torna a carregar la pàgina per veure com continuar.",
  "shell.first_setup.configuration_unreadable":
    "El servidor ja no pot llegir l’exportació de configuració que has importat i la configuració no pot continuar. Torna a carregar la pàgina per veure com continuar.",
  "shell.first_setup.clock_step_unsaved":
    "S’ha ajustat l’hora del servidor des del dispositiu, però no s’ha pogut registrar el canvi i la configuració no ha acabat. Torna-ho a provar.",
  "shell.clock_step_unsaved":
    "S’ha ajustat l’hora del servidor des del dispositiu, però no s’ha pogut registrar el canvi i el pas no ha acabat. Torna-ho a provar.",

  "shell.document_title": "Waitron — configura el teu servidor",
  "shell.reload": "Torna a carregar",
  "shell.reload_open_till": "Torna a carregar per obrir Punt de venda",
  "shell.theme.label": "Tema",
  "shell.theme.light": "Clar",
  "shell.theme.dark": "Fosc",
  "shell.theme.device": "Segons el dispositiu",
  "shell.about.title": "Quant a Waitron",
  "shell.about.close": "Tanca",

  "shell.connection.setup_unavailable":
    "La configuració no està disponible en aquesta adreça. Pot ser que aquest servidor ja estigui configurat o que l’adreça sigui d’un altre lloc web. Comprova l’adreça i torna a carregar la pàgina.",
  "shell.connection.server_problem": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "shell.connection.provision_secure":
    "Aquesta pàgina no fa servir una connexió segura i per això el servidor no et pot mostrar aquí la clau mestra. Configura la connexió segura i torna-ho a provar.",

  "shell.not_ready":
    "El servidor encara no està a punt per a aquest pas. Espera un minut i torna-ho a provar.",
  "shell.operation_conflict":
    "Aquest servidor no pot fer servir la configuració que té desada. Torna a carregar aquesta pàgina.",
  "shell.already_provisioning":
    "El servidor està ocupat amb un altre pas de configuració i no ha atès la petició. Espera que acabi i torna a carregar la pàgina.",
  "shell.already_provisioned": "El servidor ja està configurat.",

  "shell.venue_error.territory_country_mismatch":
    "El país ha de coincidir amb el territori fiscal.",
  "shell.venue_error.invalid_locales": "Tria la llengua predeterminada dels tiquets.",
  "shell.venue_error.regime_not_implemented":
    "El territori fiscal indicat encara no és compatible.",
  "shell.venue_error.other":
    "Aquest servidor no ha acceptat aquestes dades del local ({code}). Revisa-les i torna-ho a provar.",

  "shell.review.request_invalid":
    "Aquest servidor no ha acceptat aquestes dades. Revisa-les i torna-ho a provar.",
  "shell.review.request_invalid_field":
    "Aquest servidor no ha acceptat una de les dades ({field}). Corregeix-la amb «Edita» i torna a prémer «Activa aquest servidor».",
  "shell.review.email_invalid":
    "Aquest servidor no ha acceptat el correu de l’operador. Corregeix-lo amb «Edita» i torna a prémer «Activa aquest servidor».",

  "shell.fiscal_test.required":
    "Aquest servidor encara no pot registrar vendes reals perquè no ha pogut confirmar que l’AEAT hagi acceptat una factura de prova per a aquesta configuració. Torna a carregar la pàgina per veure com continuar.",

  "shell.provision.usb_demo_refused":
    "Demostració no està disponible en un servidor instal·lat des de la memòria USB de Waitron. Torna a carregar la pàgina i tria una altra opció.",
  "shell.provision.throwaway_refused":
    "El servidor està preparat per a vendes reals i no hi ha disponibles les opcions Demostració i Prepara el teu restaurant. Torna a carregar la pàgina i tria una altra opció.",

  "shell.disk_master_key.unavailable":
    "El servidor no ha pogut preparar el disc per a la clau mestra perquè el servei de disc no estava disponible. Torna-ho a provar d’aquí a un minut.",
  "shell.disk_master_key.retry":
    "El servidor no ha pogut preparar el disc per a la clau mestra. Torna-ho a provar d’aquí a un minut.",
  "shell.provision.failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "shell.provision.no_reply":
    "El servidor no ha respost i la pàgina no pot saber si el pas ha acabat. Comprova que el servidor està encès i connectat a la xarxa i torna-ho a provar.",

  "shell.adopt.vault_not_empty":
    "El servidor nou ja conserva claus per a altres serveis. Si l’uneixes, les claus deixaran de ser llegibles de manera definitiva. No s’ha fet cap canvi.",
  "shell.adopt.vault_key_differs":
    "Els dos servidors tenen un valor diferent per al paràmetre WAITRON_CREDENTIALS_KEY. Després de la unió, el servidor nou no podria obrir les claus que conserva. No s’ha fet cap canvi.",
  "shell.adopt.setting_missing":
    "Falta el paràmetre {variable} al servidor nou, que el necessita per arrencar després d’unir-se al principal. No s’ha fet cap canvi.",
  "shell.adopt.setting_unusable":
    "Amb el valor de {variable}, el servidor nou no podria arrencar després d’unir-se al principal. No s’ha fet cap canvi.",
  "shell.adopt.unreleased_build":
    "La versió instal·lada de Waitron encara no s’ha publicat i no pot gestionar vendes reals. El servidor principal sí que està destinat a vendes reals. No s’ha fet cap canvi.",
  "shell.adopt.environment_mismatch":
    "El paràmetre WAITRON_ENV té un valor diferent en cada servidor. Un mode és per a vendes reals i l’altre, per a proves. No s’ha fet cap canvi.",
  "shell.adopt.incomplete":
    "Un intent anterior d’unir aquest servidor a un restaurant es va aturar a mig fer i el va deixar mig configurat. No es pot completar.",

  "shell.reset.resetting":
    "El servidor s’està restablint i es reiniciarà. Espera un minut i torna a carregar la pàgina per començar la configuració. Si quan proves d’unir-lo et diu que l’intent anterior es va aturar a mig fer, el restabliment no s’ha fet. Torna a prémer Restableix aquest servidor.",
  "shell.reset.unavailable": "No hi ha cap unió a mig fer per restablir en el servidor.",

  "shell.restore.connection_interrupted": "S’ha perdut la connexió amb el servidor abans d’acabar.",
  "shell.restore.space":
    "El servidor no té prou espai lliure per restaurar la còpia, o no ha pogut mesurar l'espai lliure.",
  "shell.restore.archive_resource_limit":
    "El servidor no pot copiar o obrir la còpia dins els límits de mida i espai lliure, o no ha pogut mesurar l’espai lliure.",
  "shell.restore.copy_changed": "El fitxer de còpia de seguretat ha canviat després de revisar-lo.",
  "shell.restore.successor_unconfirmed":
    "No s’ha confirmat que el servidor de substitució estigui apagat definitivament.",
  "shell.restore.drive_file_unreadable": "No s’ha pogut llegir el fitxer de còpia de seguretat.",
  "shell.restore.administrator_password_missing":
    "La còpia no té cap compte d’administració actiu amb contrasenya.",
  "shell.restore.manifest_invalid": "El manifest de la còpia de seguretat està malmès o incomplet.",
  "shell.restore.manifest_unsupported": "La còpia de seguretat té un format no admès.",
  "shell.restore.other_version":
    "El fitxer prové d’una altra versió de Waitron i la versió instal·lada al servidor no el pot restaurar.",

  "shell.bucket.no_answer":
    "No s’ha pogut restaurar la còpia. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor.",
  "shell.bucket.refused_code":
    "No s’ha pogut restaurar la còpia. ({code}) Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor.",
  "shell.bucket.unopenable": "No s’ha pogut obrir la còpia en directe.",
  "shell.bucket.other_version":
    "La còpia de la ubicació de la còpia de seguretat prové d’una altra versió de Waitron i la versió instal·lada al servidor no la pot restaurar.",
  "shell.remote.copy_changed": "La còpia ha canviat després de revisar-la.",
  "shell.bucket.key_or_access": "La ubicació de la còpia de seguretat ha rebutjat la còpia.",
  "shell.bucket.pointer_missing": "No s’ha trobat cap còpia en aquesta ubicació.",
  "shell.bucket.pointer_unverified": "No s’ha pogut verificar la signatura de la còpia.",
  "shell.bucket.venue_unconfirmed":
    "La còpia de la ubicació de la còpia de seguretat no indica cap identificador fiscal de l’empresa. No es pot confirmar ni restaurar.",
  "shell.bucket.pointer_invalid":
    "El registre de la còpia més recent de la ubicació de la còpia de seguretat està malmès i no permet reconstruir-la. No s’ha fet cap canvi.",
  "shell.bucket.integrity_failed":
    "La còpia descarregada no ha superat les comprovacions. No s’ha fet cap canvi al servidor.",
  "shell.bucket.state_missing":
    "La còpia de la ubicació de la còpia de seguretat no conté la configuració bloquejada del servidor antic. No es pot fer servir per reconstruir el servidor.",
  "shell.bucket.identity_unknown":
    "La còpia de la ubicació de la còpia de seguretat no indica a quina empresa pertany i no es pot restaurar. No s’ha fet cap canvi al servidor.",
  "shell.bucket.restore_failed":
    "No s’ha pogut descarregar la còpia de la ubicació de la còpia de seguretat.",
  "shell.bucket.request_failed":
    "La ubicació de la còpia de seguretat no ha respost o ha denegat l’accés.",
  "shell.bucket.disk_full":
    "El disc del servidor s’ha omplert durant la descàrrega de la còpia. No s’ha fet cap canvi al servidor.",
  "shell.bucket.already_provisioning":
    "El servidor està ocupat amb un altre pas de configuració i no ha atès la petició. Espera que acabi i torna-ho a provar.",
  "shell.bucket.request_invalid": "El servidor ha rebutjat les dades.",

  "shell.cloud.other_version":
    "La còpia prové d’una altra versió de Waitron i la versió instal·lada al servidor no la pot restaurar.",
  "shell.cloud.unopenable":
    "No s’ha pogut obrir la còpia. Està malmesa o no es pot obrir amb la clau de xifratge que Waitron Cloud en conserva.",
  "shell.cloud.environment_mismatch": "Aquesta còpia és d’un local en un altre mode.",
  "shell.cloud.unavailable": "La recuperació des de Cloud no està disponible.",
  "shell.cloud.restore_unavailable":
    "La recuperació des de Cloud no està disponible. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor.",
  "shell.cloud.request_invalid": "El servidor ha rebutjat les dades.",

  "shell.configuration.outdated":
    "Aquesta exportació de configuració fa servir un format antic que aquest servidor no pot importar. Actualitza Waitron al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.newer":
    "El fitxer prové d’una versió més nova de Waitron. Actualitza el programari del servidor i torna a carregar el fitxer.",
  "shell.configuration.passphrase_invalid": "La frase de pas no obre el fitxer exportat.",
  "shell.configuration.counter_tables":
    "No s’ha importat aquesta exportació de configuració perquè assigna taules a un taulell. Mou aquestes taules al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "shell.configuration.request_invalid":
    "Aquest servidor no ha acceptat el contingut de l’exportació de configuració i no l’ha importada. Descarrega una nova exportació de configuració del servidor original i torna-ho a provar.",
  "shell.configuration.department_deleted":
    "No s’ha importat aquesta exportació de configuració perquè fa referència a un departament o una zona de servei eliminats. Corregeix-ho al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.contract_overlaps":
    "No s’ha importat aquesta exportació de configuració perquè una persona té dos contractes amb dates que se superposen. Corregeix les dates al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.zone_deleted":
    "No s’ha importat aquesta exportació de configuració perquè conté una zona de servei eliminada. Corregeix-ho al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.file_rejected":
    "Aquest servidor no ha acceptat aquesta exportació de configuració. Torna a triar el fitxer o descarrega una nova exportació de configuració del servidor original.",
  "shell.configuration.language_invalid":
    "No s’ha importat aquesta exportació de configuració perquè Waitron no accepta un dels ajustos d’idioma. Corregeix-lo al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.image_invalid":
    "No s’ha importat aquesta exportació de configuració perquè Waitron no accepta les dades d’una de les imatges. Substitueix la imatge al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.venue_invalid":
    "No s’ha importat aquesta exportació de configuració perquè Waitron no accepta algunes dades del local. Corregeix-les al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.duplicate_names":
    "No s’ha importat aquesta exportació de configuració perquè conté noms duplicats. Canvia’ls al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.disk_full": "El disc del servidor és ple.",
  "shell.configuration.import_limit":
    "No s’ha importat aquesta exportació de configuració perquè és massa gran per a aquest servidor.",
  "shell.configuration.unreadable":
    "Aquest fitxer no és una exportació de configuració que Waitron pugui llegir. Tria el fitxer que vas desar amb «Descarrega la configuració».",
  "shell.configuration.category_name_taken":
    "No s’ha importat aquesta exportació de configuració perquè hi ha dues categories amb el nom «{name}» al mateix lloc. Canvia el nom d’una al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.product_name_taken":
    "No s’ha importat aquesta exportació de configuració perquè hi ha dos productes o variants actius amb el nom «{name}». Canvia el nom d’un al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.privacy_notice_url_invalid":
    "No s’ha importat aquesta exportació de configuració perquè Waitron no accepta l’adreça de la pàgina web de l’avís de privadesa. Corregeix l’adreça al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.privacy_notice_url_too_long":
    "No s’ha importat aquesta exportació de configuració perquè l’adreça de la pàgina web de l’avís de privadesa és massa llarga. Escurça-la al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.privacy_email_invalid":
    "No s’ha importat aquesta exportació de configuració perquè Waitron no accepta l’adreça electrònica de privadesa. Corregeix l’adreça al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.privacy_email_too_long":
    "No s’ha importat aquesta exportació de configuració perquè l’adreça electrònica de privadesa és massa llarga. Escurça-la al servidor original i descarrega una nova exportació de configuració.",
};

export const shellValencia = {
  "shell.disk_master_key.unavailable":
    "El servidor no ha pogut preparar el disc per a la clau mestra perquè el servei de disc no estava disponible. Torna-ho a provar d’ací a un minut.",
  "shell.disk_master_key.retry":
    "El servidor no ha pogut preparar el disc per a la clau mestra. Torna-ho a provar d’ací a un minut.",
  "shell.venue_error.import_hours":
    "L’horari d’obertura {day} d’esta configuració no encaixa amb la nova hora de canvi de dia comercial. Tria una altra hora a «Hora de canvi de dia comercial».",
  "shell.venue_error.import_week":
    "L’horari d’obertura de {weekday} ({season}) d’esta configuració no encaixa amb la nova hora de canvi de dia comercial. Tria una altra hora a «Hora de canvi de dia comercial».",
  "shell.venue_error.other":
    "Este servidor no ha acceptat estes dades del local ({code}). Revisa-les i torna-ho a provar.",
  "shell.bucket.already_provisioning":
    "El servidor està ocupat amb un altre pas de configuració i no ha atès la petició. Espera que acabe i torna-ho a provar.",
  "shell.already_provisioning":
    "El servidor està ocupat amb un altre pas de configuració i no ha atès la petició. Espera que acabe i torna a carregar la pàgina.",
  "shell.not_ready":
    "El servidor encara no està a punt per a este pas. Espera un minut i torna-ho a provar.",
  "shell.first_setup.configuration_unreadable":
    "El servidor ja no pot llegir l’exportació de configuració que has importat i la configuració no pot continuar. Torna a carregar la pàgina per a veure com continuar.",
  "shell.first_setup.series_minute_taken":
    "No s’ha pogut acabar la configuració perquè el nom que Waitron ha triat per a la instal·lació ja està en ús. És un error de Waitron. Torna a carregar la pàgina per a veure com continuar.",
  "shell.first_setup.attempt_invalid":
    "El servidor no ha pogut llegir o guardar el registre de la configuració i este pas s’ha aturat. Torna a carregar esta pàgina. Si torna a aparéixer este missatge, obri esta pàgina en una pestanya nova.",
  "shell.first_setup.attempt_uncertain":
    "El servidor té una configuració inicial inacabada. Torna a carregar la pàgina per a veure com continuar.",
  "shell.first_setup.attempt_conflict":
    "No s’ha fet el que has demanat. Pot ser que la configuració haja canviat des de l’última consulta d’esta pàgina. Torna a carregar la pàgina per a veure com està ara.",
  "shell.reset.first_setup_held":
    "El servidor té una configuració inicial inacabada i no s’ha restablert. Torna a carregar la pàgina per a veure les opcions de la configuració inacabada.",
  "shell.restore.first_setup_held":
    "El servidor té una configuració inicial inacabada i no s’ha restaurat la còpia de seguretat. Torna a carregar la pàgina per a veure les opcions de la configuració inacabada.",
  "shell.setup_conflict":
    "No s’ha fet el que has demanat. Pot ser que la configuració haja canviat des de l’última consulta d’esta pàgina. Torna a carregar la pàgina per a veure com està ara.",
  "shell.setup_not_accepted":
    "El servidor ha rebutjat la petició perquè no venia de la seua pròpia pàgina per una connexió segura. Obri l’adreça del servidor que comença per https:// i torna-ho a provar.",
  "shell.configuration.outdated":
    "Esta exportació de configuració fa servir un format antic que este servidor no pot importar. Actualitza Waitron al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.counter_tables":
    "No s’ha importat esta exportació de configuració perquè assigna taules a un taulell. Mou estes taules al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.request_invalid":
    "Este servidor no ha acceptat el contingut de l’exportació de configuració i no l’ha importada. Descarrega una nova exportació de configuració del servidor original i torna-ho a provar.",
  "shell.configuration.department_deleted":
    "No s’ha importat esta exportació de configuració perquè fa referència a un departament o una zona de servei eliminats. Corregix-ho al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.contract_overlaps":
    "No s’ha importat esta exportació de configuració perquè una persona té dos contractes amb dates que se superposen. Corregix les dates al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.zone_deleted":
    "No s’ha importat esta exportació de configuració perquè conté una zona de servei eliminada. Corregix-ho al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.file_rejected":
    "Este servidor no ha acceptat esta exportació de configuració. Torna a triar el fitxer o descarrega una nova exportació de configuració del servidor original.",
  "shell.configuration.language_invalid":
    "No s’ha importat esta exportació de configuració perquè Waitron no accepta un dels ajustos d’idioma. Corregix-lo al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.image_invalid":
    "No s’ha importat esta exportació de configuració perquè Waitron no accepta les dades d’una de les imatges. Substituïx la imatge al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.venue_invalid":
    "No s’ha importat esta exportació de configuració perquè Waitron no accepta algunes dades del local. Corregix-les al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.duplicate_names":
    "No s’ha importat esta exportació de configuració perquè conté noms duplicats. Canvia’ls al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.category_name_taken":
    "No s’ha importat esta exportació de configuració perquè hi ha dos categories amb el nom «{name}» al mateix lloc. Canvia el nom d’una al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.product_name_taken":
    "No s’ha importat esta exportació de configuració perquè hi ha dos productes o variants actius amb el nom «{name}». Canvia el nom d’un al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.import_limit":
    "No s’ha importat esta exportació de configuració perquè és massa gran per a este servidor.",
  "shell.configuration.unreadable":
    "Este fitxer no és una exportació de configuració que Waitron puga llegir. Tria el fitxer que vas guardar amb «Descarrega la configuració».",
  "shell.configuration.privacy_notice_url_invalid":
    "No s’ha importat esta exportació de configuració perquè Waitron no accepta l’adreça de la pàgina web de l’avís de privadesa. Corregix l’adreça al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.privacy_notice_url_too_long":
    "No s’ha importat esta exportació de configuració perquè l’adreça de la pàgina web de l’avís de privadesa és massa llarga. Escurça-la al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.privacy_email_invalid":
    "No s’ha importat esta exportació de configuració perquè Waitron no accepta l’adreça electrònica de privadesa. Corregix l’adreça al servidor original i descarrega una nova exportació de configuració.",
  "shell.configuration.privacy_email_too_long":
    "No s’ha importat esta exportació de configuració perquè l’adreça electrònica de privadesa és massa llarga. Escurça-la al servidor original i descarrega una nova exportació de configuració.",
  "shell.restore.space":
    "El servidor no té prou espai lliure per a restaurar la còpia, o no ha pogut mesurar l'espai lliure.",
  "shell.restore.successor_unconfirmed":
    "No s’ha confirmat que el servidor de substitució estiga apagat definitivament.",
  "shell.problem_report.scope":
    "Guarda només l’activitat d’este navegador en un fitxer que et quedes tu. No es guarda res al servidor ni s’envia enlloc.",
  "shell.problem_report.warning":
    "La descripció pot identificar algú. No hi inclogues contrasenyes, dades de pagament ni informació personal.",
  "shell.problem_report.download": "Descarrega l’informe",
  "shell.problem_report.download_failed":
    "No s’ha descarregat l’informe. Prem «Descarrega l’informe» per a tornar-ho a provar.",
  "shell.first_setup.owner_required":
    "Esta pàgina ja no controla la configuració i no la pot continuar. Pot ser que s’haja continuat o aturat des d’una altra pàgina o dispositiu.",
  "shell.provisioning.first_setup_held":
    "El servidor té una configuració inicial inacabada i encara no se’n pot iniciar cap altra. Torna a carregar la pàgina per a veure les opcions de la configuració inacabada.",
  "shell.first_setup.start_again_incomplete":
    "El servidor no ha acabat d’esborrar la configuració anterior. Torna a carregar la pàgina per a veure com continuar.",
  "shell.first_setup.disk_full":
    "El disc del servidor és ple i Waitron no pot guardar res. Reinicia el servidor perquè puga esborrar registres antics i informes d’errors i torna-ho a provar. Si el disc continua ple, Waitron no pot alliberar més espai tot sol. Reinstal·lar-lo esborra les dades del servidor, incloses les vendes, i només es poden restaurar les dades d’una còpia de seguretat.",
  "shell.reload_open_till": "Torna a carregar per a obrir Punt de venda",
  "shell.connection.setup_unavailable":
    "La configuració no està disponible en esta adreça. Pot ser que este servidor ja estiga configurat o que l’adreça siga d’un altre lloc web. Comprova l’adreça i torna a carregar la pàgina.",
  "shell.connection.server_problem": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "shell.connection.provision_secure":
    "Esta pàgina no usa una connexió segura i per això el servidor no et pot mostrar ací la clau mestra. Configura la connexió segura i torna-ho a provar.",
  "shell.operation_conflict":
    "Este servidor no pot usar la configuració que té guardada. Torna a carregar esta pàgina.",
  "shell.provision.usb_demo_refused":
    "Demostració no està disponible en un servidor instal·lat des de la memòria USB de Waitron. Torna a carregar la pàgina i tria una altra opció.",
  "shell.provision.throwaway_refused":
    "El servidor està preparat per a vendes reals i no hi ha disponibles les opcions Demostració i Prepara el teu restaurant. Torna a carregar la pàgina i tria una altra opció.",
  "shell.adopt.vault_not_empty":
    "El servidor nou ja conserva claus per a altres serveis. Si l’unixes, les claus deixaran de ser llegibles de manera definitiva. No s’ha fet cap canvi.",
  "shell.adopt.setting_missing":
    "Falta el paràmetre {variable} al servidor nou, que el necessita per a arrencar després d’unir-se al principal. No s’ha fet cap canvi.",
  "shell.adopt.incomplete":
    "Un intent anterior d’unir este servidor a un restaurant es va parar a mitjan procés i el va deixar mig configurat. No es pot completar.",
  "shell.reset.resetting":
    "El servidor s’està restablint i es reiniciarà. Espera un minut i torna a carregar la pàgina per a començar la configuració. Si el nou intent d’unir el servidor indica que l’anterior es va parar a mitjan procés, el restabliment no s’ha fet. Torna a prémer Restablix este servidor.",
  "shell.reset.unavailable": "No hi ha cap unió a mig fer per a restablir en el servidor.",
  "shell.bucket.state_missing":
    "La còpia de la ubicació de la còpia de seguretat no conté la configuració bloquejada del servidor antic. No es pot fer servir per a reconstruir el servidor.",
  "shell.cloud.environment_mismatch": "Esta còpia és d’un local en un altre mode.",
  "shell.bucket.pointer_missing": "No s’ha trobat cap còpia en esta ubicació.",
  "shell.review.request_invalid":
    "Este servidor no ha acceptat estes dades. Revisa-les i torna-ho a provar.",
  "shell.review.request_invalid_field":
    "Este servidor no ha acceptat una de les dades ({field}). Corregix-la amb «Edita» i torna a prémer «Activa este servidor».",
  "shell.review.email_invalid":
    "Este servidor no ha acceptat el correu de l’operador. Corregix-lo amb «Edita» i torna a prémer «Activa este servidor».",
  "shell.fiscal_test.required":
    "Este servidor encara no pot registrar vendes reals perquè no ha pogut confirmar que l’AEAT haja acceptat una factura de prova per a esta configuració. Torna a carregar la pàgina per a veure com continuar.",
} satisfies Partial<typeof shellCa>;
