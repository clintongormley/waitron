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
  "shell.problem_report.invalid": "Check your description.",
  "shell.problem_report.description_invalid":
    "Use up to 2,000 characters and remove unsupported characters.",
  "shell.problem_report.download": "Download report",
  "shell.problem_report.download_failed": "Could not create the download. Try again.",

  "shell.first_setup.owner_required": "The box no longer lets this page carry this setup on.",
  "shell.first_setup.attempt_conflict": "Another setup attempt owns this venue.",
  "shell.first_setup.attempt_uncertain":
    "The setup on this box may already have used its invoice series, so the box does not repeat or replace it.",
  "shell.setup_not_accepted":
    "This box did not accept this request from this page, so nothing changed. Reload starts setup again from its first screen; what you typed on this page is not kept.",
  "shell.setup_conflict":
    "Another setup on this box is in the way, so the box did not do this. Reload shows where setup on this box stands and what can be done next.",
  "shell.provisioning.first_setup_held":
    "This box holds an unfinished first setup, so it sets nothing else up while that setup is there. Reload shows that setup and what can be done with it.",
  "shell.restore.first_setup_held":
    "This box holds an unfinished first setup, so it restores no copy while that setup is there. Reload shows that setup and what can be done with it.",
  "shell.reset.first_setup_held":
    "This box holds an unfinished first setup, so it resets nothing while that setup is there. Reload shows that setup and what can be done with it.",
  "shell.first_setup.attempt_invalid":
    "Waitron cannot read or save part of what it keeps about this setup, so this step cannot go on. Reload the page, or press Reconnect where it is shown, to try again. If this message comes back, paste this page's address into a new tab: a new tab does not use this tab's own copy of the setup. Where they are offered, Start again and Recover from backup ask before they delete anything.",
  "shell.first_setup.start_again_incomplete": "Deletion interrupted. Reload the page to continue.",
  "shell.first_setup.disk_full":
    "The box's disk is full, so Waitron cannot save anything. Restart the box: as it starts, it removes old logs and crash reports to make room. Then try again. If the disk is still full, Waitron cannot free more space by itself. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
  "shell.first_setup.disk_full_restart_unknown":
    "The box's disk is full, so Waitron cannot save anything. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
  "shell.first_setup.series_minute_taken":
    "The invoice series cannot be created: the minute this setup chose is already in this box's records. This is a fault in Waitron.",
  "shell.first_setup.configuration_unreadable":
    "The box can no longer read the configuration export imported earlier. Export it again from the box you exported from, then set up this box again and import the new export.",
  "shell.first_setup.clock_step_unsaved":
    "The box's time was set from this device, but the box could not save a note of that change, so setup cannot finish yet. Reconnect, then provision this box again: the box tries to save the note first.",
  "shell.clock_step_unsaved":
    "The box's time was set from this device, but the box could not save a note of that change, so it cannot finish yet. Try again: the box tries to save the note first.",

  "shell.document_title": "Waitron — set up your box",
  "shell.reload": "Reload",
  "shell.reload_open_till": "Reload to open Point of Sale",
  "shell.theme.label": "Theme",
  "shell.theme.light": "Light",
  "shell.theme.dark": "Dark",
  "shell.theme.device": "Follow device",
  "shell.about.title": "About Waitron",
  "shell.about.close": "Close",

  "shell.connection.already_set_up": "This box is already set up. Reload to open it.",
  "shell.connection.server_problem": "This box reported a problem. Try again in a moment.",
  "shell.connection.provision_secure":
    "Setup needs a secure connection to show your master key. Follow the instructions above before continuing.",
  "shell.connection.unreachable":
    "We could not reach the box. Check its power and your network connection.",

  "shell.not_ready": "The box isn't ready yet. Wait a moment, then try again.",
  "shell.operation_conflict":
    "This box holds saved setup work that does not match this request, so it did not do this one.",
  "shell.already_provisioning": "Setup is already in progress on this box.",
  "shell.already_provisioned": "This box is already set up.",

  "shell.venue_error.territory_country_mismatch": "The country must match the fiscal territory.",
  "shell.venue_error.invalid_locales": "Choose the receipt language.",
  "shell.venue_error.regime_not_implemented": "That fiscal territory isn't supported yet.",
  "shell.venue_error.other":
    "The venue details were rejected — please review and correct them. ({code})",

  "shell.review.request_invalid":
    "The box rejected the details. Check your entries, then provision again.",
  "shell.review.request_invalid_field":
    "The box rejected the details (field: {field}). Check your entries, then provision again.",
  "shell.review.email_invalid":
    "The admin email address is invalid. Check it, then provision again.",

  "shell.fiscal_test.required": "Run an accepted fiscal test before activating production.",
  "shell.fiscal_test.could_not_run":
    "The fiscal test could not run. Check the connection and try again.",

  "shell.provision.usb_demo_refused":
    "Demo is unavailable on this box. Reload to return to setup, then choose Prepare your restaurant, Start a new restaurant or Join or recover a restaurant.",
  "shell.provision.throwaway_refused":
    "This box is stamped for production, so it does not offer Demo or Prepare your restaurant. Reload to choose another option.",

  "shell.disk_master_key.unavailable":
    "The box could not prepare the disk for the master key. Check that the box is running the current Waitron version, then try again.",
  "shell.disk_master_key.retry":
    "The box could not prepare the disk for the master key. Wait a moment, then try again.",
  "shell.provision.failed":
    "Provisioning failed. Check that the box is on and your device is connected to its network, then try again. If you see a certificate warning, use the certificate help below.",

  "shell.adopt.vault_not_empty":
    "This box already holds saved keys for other services, and joining would make them unreadable for good. Nothing was changed. Starting again on this box would set those keys aside or delete them, with the rest of its restaurant files; to keep them, leave this box as it is.",
  "shell.adopt.vault_key_differs":
    "This box's own settings give a WAITRON_CREDENTIALS_KEY setting a value that is not the primary box's, so after joining it could not open its saved keys. Nothing was changed. Remove the WAITRON_CREDENTIALS_KEY settings from this box, or set them to the primary box's, then restart it and join again.",
  "shell.adopt.setting_missing":
    "This box's own settings leave out {variable}, which it needs to start after joining this primary box. Nothing was changed. Set {variable} on this box, then restart it and join again.",
  "shell.adopt.setting_unusable":
    "This box's own {variable} setting has a value it could not start with after joining this primary box. Nothing was changed. Correct {variable} on this box, then restart it and join again.",
  "shell.adopt.unreleased_build":
    "This copy of Waitron is not a released version, so it cannot run for real sales, and this primary box is for real sales. Nothing was changed. Install a released version on this box, then join again.",
  "shell.adopt.environment_mismatch":
    "This box's WAITRON_ENV setting names a different mode from the primary box's: one is for real sales, the other for testing. Nothing was changed. Remove WAITRON_ENV from this box, or set it to the primary box's mode, then restart it and join again.",
  "shell.adopt.generic":
    "This box could not finish joining just now. Check that it is switched on and connected, then try again.",
  "shell.adopt.incomplete":
    "A previous attempt to join this box to a restaurant stopped partway and left it partly set up. It cannot be finished. Choosing Reset this box clears what the stopped join left on this box and restarts setup from the first page. If the main box's Servers page lists this box, choose Remove from venue in its row there, then Clear from list.",

  "shell.reset.generic": "The box could not be reset. Check the connection and try again.",
  "shell.reset.resetting":
    "The box is resetting and will restart. Wait a minute, then reload this page to start setup again. If joining again says the previous join stopped partway, the reset did not run: press Reset this box again.",
  "shell.reset.unavailable":
    "There is no half-finished join to reset on this box. Reload to start setup again.",

  "shell.restore.connection_interrupted":
    "The connection to the box dropped before it finished. Keep this page open, then try again.",
  "shell.restore.archive_resource_limit":
    "The box cannot copy or open this backup within its size and free-space limits, or could not measure its free space. Free disk space on this box or choose a smaller backup, then try again.",
  "shell.restore.copy_changed":
    "The backup file changed after you reviewed it. Press Review backup again before restoring.",
  "shell.restore.drive_file_unreadable":
    "The backup file could not be read. Check that the USB stick or drive is still plugged into this box, then press Look again.",
  "shell.restore.staging_failed":
    "The backup could not be staged. Check the connection and try again. If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.",
  "shell.restore.staging_failed_code":
    "The backup could not be staged. Check the file and key. ({code}) If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.",
  "shell.restore.administrator_password_missing":
    "This backup has no active administrator with a password. Choose another backup.",
  "shell.restore.manifest_invalid":
    "The backup manifest is damaged or incomplete. Choose another complete backup.",
  "shell.restore.manifest_unsupported":
    "This backup uses an unsupported format. Install a Waitron version that supports it, then try again.",
  "shell.restore.other_version":
    "This backup file was made by a different version of Waitron. This box's version cannot restore it. Install that version on this box and try again, or choose another file.",

  "shell.bucket.no_answer":
    "The copy could not be restored. Check the connection and try again. If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.",
  "shell.bucket.refused_code":
    "The copy could not be restored. ({code}) If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.",
  "shell.bucket.unopenable":
    "The continuous copy could not be opened. Check the master key or choose Restore from backup to use a backup file.",
  "shell.bucket.other_version":
    "The copy in the backup location was made by a different version of Waitron. This box's version cannot restore it. Install that version on this box and try again, or choose another copy.",
  "shell.bucket.copy_changed":
    "The continuous copy changed after review. Review it again before restoring.",
  "shell.bucket.key_or_access":
    "The backup location refused this copy. Check the access keys and use the master key for this backup.",
  "shell.bucket.pointer_missing":
    "No copy was found here. Check the bucket name and folder, then review the backup again.",
  "shell.bucket.pointer_unverified":
    "The copy’s signature could not be verified. Check the folder or choose another backup.",
  "shell.bucket.venue_unconfirmed":
    "The copy in the backup location names no business tax id, so it cannot be confirmed or restored.",
  "shell.bucket.pointer_invalid":
    "The backup location's record of its newest copy is damaged, so it cannot be rebuilt from. Nothing was changed.",
  "shell.bucket.integrity_failed":
    "The downloaded copy did not pass its checks. Try again, or choose another backup. Nothing on this box was changed.",
  "shell.bucket.state_missing":
    "The copy in the backup location does not hold the old box's locked settings, so it cannot be rebuilt from.",
  "shell.bucket.identity_unknown":
    "The copy in the backup location does not say which business it belongs to, so it cannot be restored. Nothing on this box was changed.",
  "shell.bucket.restore_failed":
    "The copy could not be downloaded from the backup location. Check this box's internet connection and that the backup location still exists, then try again.",
  "shell.bucket.request_failed":
    "The backup location did not answer or refused access. Check the connection and the backup location’s access keys, then try again.",
  "shell.bucket.disk_full":
    "This box's disk filled while the copy was downloading. Nothing on this box was changed. Free some space and try again.",
  "shell.bucket.already_provisioning":
    "Setup is already in progress on this box. Wait for it to finish, then reload this page.",
  "shell.bucket.request_invalid":
    "The box rejected the details. Check your entries, then try again.",

  "shell.cloud.other_version":
    "The snapshot was made by a different version of Waitron. This box's version cannot restore it. Install that version on this box and try again, or choose another copy.",
  "shell.cloud.unopenable":
    "This snapshot could not be opened. It is damaged, or the backup encryption key Waitron Cloud holds for it does not open it.",
  "shell.cloud.environment_mismatch":
    "This snapshot is not from a preparation or demo venue, and Cloud recovery restores only those.",
  "shell.cloud.unavailable":
    "Cloud recovery is unavailable. Check the connection or request expiry, then try again.",
  "shell.cloud.restore_unavailable":
    "Cloud recovery is unavailable. Check the connection or request expiry, then try again. If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.",
  "shell.cloud.request_invalid":
    "The box rejected the details. Check your entries, then try again.",

  "shell.configuration.outdated":
    "This configuration export is from an older format. Export it again from a current box.",
  "shell.configuration.newer":
    "This export comes from a newer version of Waitron. Update the software on this box then load the export again.",
  "shell.configuration.passphrase_invalid":
    "This passphrase does not open the export. Check it and try again.",
  "shell.configuration.counter_tables":
    "This export assigns tables to a counter. On the original box, set each zone with tables to Table service, then export the configuration again.",
  "shell.configuration.could_not_open":
    "The configuration export could not be opened. Check the file and passphrase.",
  "shell.configuration.unreadable":
    "This file is not a configuration export Waitron can read. Export it again from the box you exported from, then load the new export.",
  "shell.configuration.category_name_taken":
    "The export has two categories named “{name}” in the same place. Rename one in the restaurant you exported from, export again, then load the new export.",
  "shell.configuration.product_name_taken":
    "The export has two active products or variants named “{name}”. Rename one in the restaurant you exported from, export again, then load the new export.",
  "shell.configuration.privacy_notice_url_invalid":
    "This export's privacy notice web page is not an address Waitron accepts. On the box you exported from, correct it on the Privacy card in Venue settings, export again, then load the new export.",
  "shell.configuration.privacy_notice_url_too_long":
    "This export's privacy notice web page is longer than Waitron accepts. On the box you exported from, shorten it on the Privacy card in Venue settings, export again, then load the new export.",
  "shell.configuration.privacy_email_invalid":
    "This export's privacy email is not an address Waitron accepts. On the box you exported from, correct it on the Privacy card in Venue settings, export again, then load the new export.",
  "shell.configuration.privacy_email_too_long":
    "This export's privacy email is longer than Waitron accepts. On the box you exported from, shorten it on the Privacy card in Venue settings, export again, then load the new export.",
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
  "shell.problem_report.invalid": "Revisa la descripción.",
  "shell.problem_report.description_invalid":
    "Usa hasta 2000 caracteres y elimina los caracteres no admitidos.",
  "shell.problem_report.download": "Descargar informe",
  "shell.problem_report.download_failed": "No se ha podido crear la descarga. Inténtalo de nuevo.",

  "shell.first_setup.owner_required":
    "El servidor ya no deja que esta página continúe esta configuración.",
  "shell.first_setup.attempt_conflict":
    "Otro intento de configuración tiene el control de este local.",
  "shell.first_setup.attempt_uncertain":
    "Puede que la configuración de este servidor ya haya usado su serie de facturas, así que el servidor no la repite ni la sustituye.",
  "shell.setup_not_accepted":
    "Este servidor no ha aceptado esta petición desde esta página, así que no ha cambiado nada. Recargar empieza la configuración de nuevo desde su primera pantalla; lo que has escrito en esta página no se guarda.",
  "shell.setup_conflict":
    "Otra configuración de este servidor lo impide, así que el servidor no lo ha hecho. Recargar muestra en qué punto está la configuración de este servidor y qué se puede hacer después.",
  "shell.provisioning.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que no configura nada más mientras esa configuración siga ahí. Recargar muestra esa configuración y lo que se puede hacer con ella.",
  "shell.restore.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que no restaura ninguna copia mientras esa configuración siga ahí. Recargar muestra esa configuración y lo que se puede hacer con ella.",
  "shell.reset.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que no restablece nada mientras esa configuración siga ahí. Recargar muestra esa configuración y lo que se puede hacer con ella.",
  "shell.first_setup.attempt_invalid":
    "Waitron no puede leer o guardar parte de lo que conserva sobre esta configuración, así que este paso no puede seguir. Recarga la página, o pulsa Reconectar donde aparezca, para intentarlo de nuevo. Si el mensaje vuelve a aparecer, pega la dirección de esta página en una pestaña nueva: una pestaña nueva no usa la copia de la configuración que guarda esta pestaña. Donde se ofrezcan, Empezar de nuevo y Recuperar desde una copia preguntan antes de borrar nada.",
  "shell.first_setup.start_again_incomplete":
    "Borrado interrumpido. Recarga la página para continuar.",
  "shell.first_setup.disk_full":
    "El disco del servidor está lleno, así que Waitron no puede guardar nada. Reinicia el servidor: al arrancar, quita registros y avisos de fallo antiguos para hacer sitio. Después, vuelve a intentarlo. Si el disco sigue lleno, Waitron no puede liberar más espacio por sí solo. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
  "shell.first_setup.disk_full_restart_unknown":
    "El disco del servidor está lleno, así que Waitron no puede guardar nada. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
  "shell.first_setup.series_minute_taken":
    "No se pueden crear las series de facturas: el minuto que eligió esta configuración ya está en los registros de este servidor. Es un fallo de Waitron.",
  "shell.first_setup.configuration_unreadable":
    "El servidor ya no puede leer la exportación de configuración importada antes. Vuelve a exportarla desde el servidor del que la exportaste, configura de nuevo este servidor e importa la nueva exportación.",
  "shell.first_setup.clock_step_unsaved":
    "La hora del servidor se puso desde este dispositivo, pero el servidor no pudo guardar una nota de ese cambio, así que la configuración todavía no puede terminar. Pulsa Reconectar y vuelve a configurar este servidor: el servidor intenta primero guardar la nota.",
  "shell.clock_step_unsaved":
    "La hora del servidor se puso desde este dispositivo, pero el servidor no pudo guardar una nota de ese cambio, así que todavía no puede terminar. Vuelve a intentarlo: el servidor intenta primero guardar la nota.",

  "shell.document_title": "Waitron — configura tu servidor",
  "shell.reload": "Recargar",
  "shell.reload_open_till": "Recargar para abrir Punto de venta",
  "shell.theme.label": "Tema",
  "shell.theme.light": "Claro",
  "shell.theme.dark": "Oscuro",
  "shell.theme.device": "Según el dispositivo",
  "shell.about.title": "Acerca de Waitron",
  "shell.about.close": "Cerrar",

  "shell.connection.already_set_up": "Este servidor ya está configurado. Recarga para abrirlo.",
  "shell.connection.server_problem":
    "Este servidor ha informado de un problema. Inténtalo de nuevo en un momento.",
  "shell.connection.provision_secure":
    "La configuración necesita una conexión segura para mostrarte la clave maestra. Sigue las instrucciones de arriba antes de continuar.",
  "shell.connection.unreachable":
    "No hemos podido contactar con el servidor. Comprueba que está encendido y tu conexión de red.",

  "shell.not_ready": "El servidor aún no está listo. Espera un momento e inténtalo de nuevo.",
  "shell.operation_conflict":
    "Este servidor tiene guardado un trabajo de configuración que no coincide con esta solicitud, así que no ha hecho esta.",
  "shell.already_provisioning": "La configuración ya está en curso en este servidor.",
  "shell.already_provisioned": "Este servidor ya está configurado.",

  "shell.venue_error.territory_country_mismatch":
    "El país debe coincidir con el territorio fiscal.",
  "shell.venue_error.invalid_locales": "Elige el idioma del recibo.",
  "shell.venue_error.regime_not_implemented": "Ese territorio fiscal aún no está disponible.",
  "shell.venue_error.other":
    "Se han rechazado los datos del local: revísalos y corrígelos. ({code})",

  "shell.review.request_invalid":
    "El servidor ha rechazado los datos. Revisa lo que has introducido y vuelve a configurar.",
  "shell.review.request_invalid_field":
    "El servidor ha rechazado los datos (campo: {field}). Revisa lo que has introducido y vuelve a configurar.",
  "shell.review.email_invalid":
    "El correo del administrador no es válido. Revísalo y vuelve a configurar.",

  "shell.fiscal_test.required": "Haz una prueba fiscal aceptada antes de activar la producción.",
  "shell.fiscal_test.could_not_run":
    "No se ha podido hacer la prueba fiscal. Comprueba la conexión e inténtalo de nuevo.",

  "shell.provision.usb_demo_refused":
    "Demostración no está disponible en este servidor. Recarga para volver a la configuración y elige Prepara tu restaurante, Empezar un restaurante nuevo o Unirse a un restaurante o recuperarlo.",
  "shell.provision.throwaway_refused":
    "Este servidor está marcado para producción, así que no ofrece Demostración ni Prepara tu restaurante. Recarga para elegir otra opción.",

  "shell.disk_master_key.unavailable":
    "El servidor no ha podido preparar el disco para la clave maestra. Comprueba que el servidor usa la versión actual de Waitron y vuelve a intentarlo.",
  "shell.disk_master_key.retry":
    "El servidor no ha podido preparar el disco para la clave maestra. Espera un momento y vuelve a intentarlo.",
  "shell.provision.failed":
    "La configuración ha fallado. Comprueba que el servidor está encendido y que tu dispositivo está conectado a su red, e inténtalo de nuevo. Si ves un aviso de certificado, usa la ayuda sobre el certificado de abajo.",

  "shell.adopt.vault_not_empty":
    "Este servidor ya guarda claves de otros servicios y, al unirlo, dejarían de poder leerse para siempre. No se ha cambiado nada. Empezar de nuevo en este servidor apartaría o borraría esas claves junto con el resto de sus archivos del restaurante; para conservarlas, deja este servidor como está.",
  "shell.adopt.vault_key_differs":
    "La configuración propia de este servidor da a un ajuste WAITRON_CREDENTIALS_KEY un valor que no es el del servidor principal, así que, tras unirse, no podría abrir sus claves guardadas. No se ha cambiado nada. Quita los ajustes WAITRON_CREDENTIALS_KEY de este servidor o pon los del servidor principal; después reinícialo y vuelve a unirlo.",
  "shell.adopt.setting_missing":
    "La configuración propia de este servidor no incluye {variable}, que necesita para arrancar después de unirse a este servidor principal. No se ha cambiado nada. Pon {variable} en este servidor; después reinícialo y vuelve a unirlo.",
  "shell.adopt.setting_unusable":
    "El ajuste {variable} de este servidor tiene un valor con el que no podría arrancar después de unirse a este servidor principal. No se ha cambiado nada. Corrige {variable} en este servidor; después reinícialo y vuelve a unirlo.",
  "shell.adopt.unreleased_build":
    "Esta copia de Waitron no es una versión publicada, así que no puede funcionar para ventas reales, y este servidor principal es para ventas reales. No se ha cambiado nada. Instala una versión publicada en este servidor y vuelve a unirlo.",
  "shell.adopt.environment_mismatch":
    "El ajuste WAITRON_ENV de este servidor indica un modo distinto del del servidor principal: uno es para ventas reales y el otro para pruebas. No se ha cambiado nada. Quita WAITRON_ENV de este servidor o ponle el modo del servidor principal; después reinícialo y vuelve a unirlo.",
  "shell.adopt.generic":
    "Este servidor no ha podido terminar la unión ahora. Comprueba que está encendido y conectado, e inténtalo de nuevo.",
  "shell.adopt.incomplete":
    "Un intento anterior de unir este servidor a un restaurante se detuvo a medias y lo dejó configurado a medias. No se puede terminar. Elegir Restablecer este servidor elimina lo que la unión detenida dejó en este servidor y vuelve a empezar la configuración desde la primera página. Si la página Servidores del servidor principal muestra este servidor, elige Retirar del local en su fila y después Quitar de la lista.",

  "shell.reset.generic":
    "No se ha podido restablecer el servidor. Comprueba la conexión e inténtalo de nuevo.",
  "shell.reset.resetting":
    "El servidor se está restableciendo y se reiniciará. Espera un minuto y recarga esta página para volver a empezar la configuración. Si al unirlo de nuevo se indica que la unión anterior se detuvo a medias, el restablecimiento no se ha hecho: vuelve a pulsar Restablecer este servidor.",
  "shell.reset.unavailable":
    "No hay ninguna unión a medias que restablecer en este servidor. Recarga para volver a empezar la configuración.",

  "shell.restore.connection_interrupted":
    "Se ha perdido la conexión con el servidor antes de terminar. Mantén esta página abierta y vuelve a intentarlo.",
  "shell.restore.archive_resource_limit":
    "El servidor no puede copiar o abrir este archivo de copia dentro de sus límites de tamaño y espacio libre, o no ha podido medir el espacio libre. Libera espacio en el disco de este servidor o elige una copia más pequeña y vuelve a intentarlo.",
  "shell.restore.copy_changed":
    "El archivo de copia ha cambiado después de revisarlo. Pulsa Revisar copia de nuevo antes de restaurarlo.",
  "shell.restore.drive_file_unreadable":
    "No se ha podido leer el archivo de copia. Comprueba que la memoria USB o el disco sigue conectado a este servidor y pulsa Buscar de nuevo.",
  "shell.restore.staging_failed":
    "No se ha podido preparar la copia de seguridad. Comprueba la conexión e inténtalo de nuevo. Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor. Elige otra restauración para sustituirla.",
  "shell.restore.staging_failed_code":
    "No se ha podido preparar la copia de seguridad. Revisa el archivo y la clave. ({code}) Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor. Elige otra restauración para sustituirla.",
  "shell.restore.administrator_password_missing":
    "Esta copia no tiene ningún administrador activo con contraseña. Elige otra copia de seguridad.",
  "shell.restore.manifest_invalid":
    "El manifiesto de la copia está dañado o incompleto. Elige otra copia completa.",
  "shell.restore.manifest_unsupported":
    "Esta copia usa un formato no compatible. Instala una versión de Waitron que lo admita y vuelve a intentarlo.",
  "shell.restore.other_version":
    "Este archivo de copia de seguridad se hizo con otra versión de Waitron. La versión de este servidor no puede restaurarlo. Instala en este servidor la versión con la que se hizo y vuelve a intentarlo, o elige otro archivo.",

  "shell.bucket.no_answer":
    "No se ha podido restaurar la copia. Comprueba la conexión e inténtalo de nuevo. Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor. Elige otra restauración para sustituirla.",
  "shell.bucket.refused_code":
    "No se ha podido restaurar la copia. ({code}) Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor. Elige otra restauración para sustituirla.",
  "shell.bucket.unopenable":
    "No se ha podido abrir la copia continua. Comprueba la clave maestra o elige Restaurar desde una copia de seguridad para usar un archivo.",
  "shell.bucket.other_version":
    "La copia de la ubicación de la copia de seguridad se hizo con otra versión de Waitron. La versión de este servidor no puede restaurarla. Instala en este servidor la versión con la que se hizo y vuelve a intentarlo, o elige otra copia.",
  "shell.bucket.copy_changed":
    "La copia continua cambió después de revisarla. Vuelve a revisarla antes de restaurarla.",
  "shell.bucket.key_or_access":
    "La ubicación de la copia de seguridad rechazó el acceso a esta copia. Comprueba las claves de acceso y usa la clave maestra de esta copia.",
  "shell.bucket.pointer_missing":
    "No se ha encontrado ninguna copia. Comprueba el nombre del bucket y la carpeta y revisa la copia de nuevo.",
  "shell.bucket.pointer_unverified":
    "No se ha podido verificar la firma de la copia. Comprueba la carpeta o elige otra copia.",
  "shell.bucket.venue_unconfirmed":
    "La copia de la ubicación de la copia de seguridad no indica ningún NIF del negocio, así que no se puede confirmar ni restaurar.",
  "shell.bucket.pointer_invalid":
    "El registro de la copia más reciente de la ubicación de la copia de seguridad está dañado, así que no se puede reconstruir a partir de él. No se ha cambiado nada.",
  "shell.bucket.integrity_failed":
    "La copia descargada no ha superado las comprobaciones. Inténtalo de nuevo o elige otra copia de seguridad. No se ha cambiado nada en este servidor.",
  "shell.bucket.state_missing":
    "La copia de la ubicación de la copia de seguridad no guarda los ajustes cifrados del servidor anterior, así que no se puede reconstruir a partir de ella.",
  "shell.bucket.identity_unknown":
    "La copia de la ubicación de la copia de seguridad no indica a qué negocio pertenece, así que no se puede restaurar. No se ha cambiado nada en este servidor.",
  "shell.bucket.restore_failed":
    "No se ha podido descargar la copia de la ubicación de la copia de seguridad. Comprueba la conexión a internet de este servidor y que la ubicación de la copia de seguridad sigue existiendo, e inténtalo de nuevo.",
  "shell.bucket.request_failed":
    "La ubicación de la copia de seguridad no ha respondido o ha rechazado el acceso. Comprueba la conexión y sus claves de acceso y vuelve a intentarlo.",
  "shell.bucket.disk_full":
    "El disco de este servidor se ha llenado mientras se descargaba la copia. No se ha cambiado nada en este servidor. Libera espacio e inténtalo de nuevo.",
  "shell.bucket.already_provisioning":
    "La configuración ya está en curso en este servidor. Espera a que termine y recarga esta página.",
  "shell.bucket.request_invalid":
    "El servidor ha rechazado los datos. Revisa lo que has introducido e inténtalo de nuevo.",

  "shell.cloud.other_version":
    "La instantánea se hizo con otra versión de Waitron. La versión de este servidor no puede restaurarla. Instala en este servidor la versión con la que se hizo y vuelve a intentarlo, o elige otra copia.",
  "shell.cloud.unopenable":
    "No se ha podido abrir esta instantánea. Está dañada, o la clave de cifrado de copias que Waitron Cloud guarda para ella no la abre.",
  "shell.cloud.environment_mismatch":
    "Esta instantánea no es de un local de preparación o de demostración, y la recuperación desde Cloud solo restaura esos.",
  "shell.cloud.unavailable":
    "La recuperación desde Cloud no está disponible. Comprueba la conexión o si la solicitud ha caducado, e inténtalo de nuevo.",
  "shell.cloud.restore_unavailable":
    "La recuperación desde Cloud no está disponible. Comprueba la conexión o si la solicitud ha caducado, e inténtalo de nuevo. Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor. Elige otra restauración para sustituirla.",
  "shell.cloud.request_invalid":
    "El servidor ha rechazado los datos. Revisa lo que has introducido e inténtalo de nuevo.",

  "shell.configuration.outdated":
    "Esta exportación de configuración usa un formato anterior. Vuelve a exportarla desde un servidor actualizado.",
  "shell.configuration.newer":
    "Esta exportación viene de una versión más reciente de Waitron. Actualiza el software de este servidor y vuelve a cargar la exportación.",
  "shell.configuration.passphrase_invalid":
    "Esta frase de contraseña no abre la exportación. Revísala e inténtalo de nuevo.",
  "shell.configuration.counter_tables":
    "Esta exportación asigna mesas a un mostrador. En el servidor de origen, elige Servicio de mesa para cada zona con mesas y vuelve a exportar la configuración.",
  "shell.configuration.could_not_open":
    "No se ha podido abrir la exportación de configuración. Revisa el archivo y la contraseña de exportación.",
  "shell.configuration.unreadable":
    "Este archivo no es una exportación de configuración que Waitron pueda leer. Vuelve a exportarla desde el servidor del que la exportaste y carga la nueva exportación.",
  "shell.configuration.category_name_taken":
    "La exportación tiene dos categorías llamadas «{name}» en el mismo lugar. Cambia el nombre de una en el restaurante de origen, vuelve a exportar y carga la nueva exportación.",
  "shell.configuration.product_name_taken":
    "La exportación tiene dos productos o variantes activos llamados «{name}». Cambia el nombre de uno en el restaurante de origen, vuelve a exportar y carga la nueva exportación.",
  "shell.configuration.privacy_notice_url_invalid":
    "La página web del aviso de privacidad de esta exportación no es una dirección que Waitron acepte. En el servidor del que exportaste, corrígela en la tarjeta Privacidad de Ajustes del local, vuelve a exportar y carga la nueva exportación.",
  "shell.configuration.privacy_notice_url_too_long":
    "La página web del aviso de privacidad de esta exportación es más larga de lo que Waitron acepta. En el servidor del que exportaste, acórtala en la tarjeta Privacidad de Ajustes del local, vuelve a exportar y carga la nueva exportación.",
  "shell.configuration.privacy_email_invalid":
    "El correo de privacidad de esta exportación no es una dirección que Waitron acepte. En el servidor del que exportaste, corrígelo en la tarjeta Privacidad de Ajustes del local, vuelve a exportar y carga la nueva exportación.",
  "shell.configuration.privacy_email_too_long":
    "El correo de privacidad de esta exportación es más largo de lo que Waitron acepta. En el servidor del que exportaste, acórtalo en la tarjeta Privacidad de Ajustes del local, vuelve a exportar y carga la nueva exportación.",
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
  "shell.problem_report.invalid": "Revisa la descripció.",
  "shell.problem_report.description_invalid":
    "Fes servir un màxim de 2.000 caràcters i treu els caràcters no admesos.",
  "shell.problem_report.download": "Baixa l’informe",
  "shell.problem_report.download_failed": "No s’ha pogut preparar la baixada. Torna-ho a provar.",

  "shell.first_setup.owner_required":
    "El servidor ja no permet continuar la configuració des d’aquesta pàgina.",
  "shell.first_setup.attempt_conflict":
    "Ja hi ha un altre intent de configuració en curs per al mateix local.",
  "shell.first_setup.attempt_uncertain":
    "La configuració del servidor pot haver fet servir la sèrie de facturació. Per això, al servidor no es pot repetir ni substituir la configuració.",
  "shell.setup_not_accepted":
    "El servidor ha rebutjat la sol·licitud de la pàgina. No s’ha fet cap canvi. Si tornes a carregar la pàgina, la configuració tornarà a començar des de la primera pantalla i es perdrà el que hi has escrit.",
  "shell.setup_conflict":
    "El servidor té una altra configuració en curs i no ha pogut completar l’operació. Torna a carregar la pàgina. Podràs veure l’estat de la configuració i què pots fer ara.",
  "shell.provisioning.first_setup_held":
    "El servidor té una configuració inicial inacabada que impedeix iniciar-ne una altra. Torna a carregar la pàgina per veure la configuració i les opcions disponibles.",
  "shell.restore.first_setup_held":
    "El servidor té una configuració inicial inacabada i ara no pot restaurar cap còpia. Torna a carregar la pàgina per veure la configuració i les opcions disponibles.",
  "shell.reset.first_setup_held":
    "El servidor té una configuració inicial inacabada i ara no es pot restablir. Torna a carregar la pàgina per veure la configuració i les opcions disponibles.",
  "shell.first_setup.attempt_invalid":
    "Waitron no pot llegir o conservar part de les dades de la configuració i el pas no pot continuar. Torna a carregar la pàgina o prem Torna a connectar si hi apareix. Si el missatge torna a sortir, obre l’adreça de la pàgina en una pestanya nova, que no farà servir la còpia de la pestanya actual. Si tens les opcions Torna a començar o Recupera una còpia de seguretat, et demanaran confirmació abans de suprimir res.",
  "shell.first_setup.start_again_incomplete":
    "S’ha interromput la supressió. Torna a carregar la pàgina per continuar.",
  "shell.first_setup.disk_full":
    "El disc del servidor és ple i Waitron no pot guardar res. Reinicia el servidor. En arrencar, elimina registres antics i informes d’errors per fer lloc. Després, torna-ho a provar. Si el disc continua ple, Waitron no pot alliberar més espai tot sol. Si reinstal·les Waitron, el servidor comença de zero i perds tot el que hi havia, incloses les vendes. Només ho podràs recuperar restaurant una còpia de seguretat.",
  "shell.first_setup.disk_full_restart_unknown":
    "El disc del servidor és ple i Waitron no pot guardar res. Si reinstal·les Waitron, el servidor comença de zero i perds tot el que hi havia, incloses les vendes. Només ho podràs recuperar restaurant una còpia de seguretat.",
  "shell.first_setup.series_minute_taken":
    "No s’ha pogut crear la sèrie de facturació perquè el minut triat per a la configuració ja consta als registres del servidor. És un error de Waitron.",
  "shell.first_setup.configuration_unreadable":
    "El servidor ja no pot llegir el fitxer de configuració que has importat. Torna a exportar-lo des del servidor d’origen, refés la configuració i importa el fitxer nou.",
  "shell.first_setup.clock_step_unsaved":
    "Has ajustat l’hora del servidor des del dispositiu, però el servidor no ha pogut registrar el canvi. Encara no es pot completar la configuració. Torna a connectar i a activar el servidor. Primer intentarà registrar el canvi.",
  "shell.clock_step_unsaved":
    "Has ajustat l’hora del servidor des del dispositiu, però el servidor no ha pogut registrar el canvi. Encara no es pot acabar l’operació. Torna-ho a provar. El servidor intentarà registrar el canvi primer.",

  "shell.document_title": "Waitron — configura el teu servidor",
  "shell.reload": "Torna a carregar",
  "shell.reload_open_till": "Torna a carregar per obrir Punt de venda",
  "shell.theme.label": "Tema",
  "shell.theme.light": "Clar",
  "shell.theme.dark": "Fosc",
  "shell.theme.device": "Segons el dispositiu",
  "shell.about.title": "Quant a Waitron",
  "shell.about.close": "Tanca",

  "shell.connection.already_set_up":
    "El servidor ja està configurat. Torna a carregar la pàgina per obrir-lo.",
  "shell.connection.server_problem":
    "El servidor ha detectat un problema. Torna-ho a provar d’aquí a un moment.",
  "shell.connection.provision_secure":
    "La configuració necessita una connexió segura per mostrar-te la clau mestra. Segueix les instruccions de més amunt abans de continuar.",
  "shell.connection.unreachable":
    "No s’ha pogut contactar amb el servidor. Comprova l’alimentació del servidor i la connexió del dispositiu a la xarxa.",

  "shell.not_ready": "El servidor encara no està a punt. Espera un moment i torna-ho a provar.",
  "shell.operation_conflict":
    "Les dades de configuració que conserva el servidor no coincideixen amb les de la sol·licitud. El servidor no ha fet l’operació.",
  "shell.already_provisioning": "El servidor ja s’està configurant.",
  "shell.already_provisioned": "El servidor ja està configurat.",

  "shell.venue_error.territory_country_mismatch":
    "El país ha de coincidir amb el territori fiscal.",
  "shell.venue_error.invalid_locales": "Tria la llengua dels tiquets.",
  "shell.venue_error.regime_not_implemented":
    "El territori fiscal indicat encara no és compatible.",
  "shell.venue_error.other":
    "S’han rebutjat les dades del local. Revisa-les i fes les correccions necessàries. ({code})",

  "shell.review.request_invalid":
    "El servidor ha rebutjat les dades. Revisa-les i torna a activar el servidor.",
  "shell.review.request_invalid_field":
    "El servidor ha rebutjat les dades (camp: {field}). Revisa-les i torna a activar el servidor.",
  "shell.review.email_invalid":
    "L’adreça electrònica d’administració no és vàlida. Revisa-la i torna a activar el servidor.",

  "shell.fiscal_test.required":
    "Fes una prova fiscal que s’accepti abans d’activar l’entorn de producció.",
  "shell.fiscal_test.could_not_run":
    "No s’ha pogut fer la prova fiscal. Comprova la connexió i torna-ho a provar.",

  "shell.provision.usb_demo_refused":
    "La demostració no està disponible al servidor. Torna a carregar la pàgina per tornar a la configuració i tria Prepara el teu restaurant, Inicia un restaurant nou o Uneix-te a un restaurant o recupera’l.",
  "shell.provision.throwaway_refused":
    "El servidor està marcat per a producció. No ofereix Demostració ni Prepara el teu restaurant. Torna a carregar la pàgina per triar una altra opció.",

  "shell.disk_master_key.unavailable":
    "El servidor no ha pogut preparar el disc per a la clau mestra. Comprova que el servidor fa servir la versió actual de Waitron i torna-ho a provar.",
  "shell.disk_master_key.retry":
    "El servidor no ha pogut preparar el disc per a la clau mestra. Espera un moment i torna-ho a provar.",
  "shell.provision.failed":
    "No s’ha pogut activar el servidor. Comprova l’alimentació del servidor i la connexió del dispositiu a la xarxa del servidor. Després, torna-ho a provar. Si veus un avís de certificat, consulta l’ajuda de més avall.",

  "shell.adopt.vault_not_empty":
    "El servidor nou ja conserva claus per a altres serveis. Si l’uneixes, les claus deixaran de ser llegibles de manera definitiva. No s’ha fet cap canvi. Si tornes a començar en el servidor nou, es guardaran a part o se suprimiran les claus juntament amb la resta de fitxers del restaurant. Si vols conservar les claus, deixa el servidor tal com està.",
  "shell.adopt.vault_key_differs":
    "Els dos servidors tenen un valor diferent per al paràmetre WAITRON_CREDENTIALS_KEY. Després de la unió, el servidor nou no podria obrir les claus que conserva. No s’ha fet cap canvi. Treu el paràmetre WAITRON_CREDENTIALS_KEY del servidor nou o fes-lo coincidir amb el del principal. Després, reinicia el servidor nou i torna a provar d’unir-lo.",
  "shell.adopt.setting_missing":
    "Falta el paràmetre {variable} al servidor nou, que el necessita per arrencar després d’unir-se al principal. No s’ha fet cap canvi. Configura {variable} al servidor, reinicia’l i torna a provar d’unir-lo.",
  "shell.adopt.setting_unusable":
    "Amb el valor de {variable}, el servidor nou no podria arrencar després d’unir-se al principal. No s’ha fet cap canvi. Canvia {variable} al servidor, reinicia’l i torna a provar d’unir-lo.",
  "shell.adopt.unreleased_build":
    "La versió instal·lada de Waitron encara no s’ha publicat i no pot gestionar vendes reals. El servidor principal sí que està destinat a vendes reals. No s’ha fet cap canvi. Instal·la una versió publicada al servidor nou i torna a provar d’unir-lo.",
  "shell.adopt.environment_mismatch":
    "El paràmetre WAITRON_ENV té un valor diferent en cada servidor. Un mode és per a vendes reals i l’altre, per a proves. No s’ha fet cap canvi. Treu WAITRON_ENV del servidor nou o fes-lo coincidir amb el mode del principal. Després, reinicia el servidor nou i torna a provar d’unir-lo.",
  "shell.adopt.generic":
    "El servidor no s’ha pogut unir ara mateix. Comprova l’alimentació i la connexió del servidor i torna-ho a provar.",
  "shell.adopt.incomplete":
    "Un intent anterior d’unir aquest servidor a un restaurant es va aturar a mig fer i el va deixar mig configurat. No es pot completar. L’opció Restableix aquest servidor esborra el que va deixar l’intent i torna a la primera pàgina de la configuració. Si el servidor apareix a la pàgina Servidors del principal, tria Treu del local a la fila corresponent i després Treu de la llista.",

  "shell.reset.generic":
    "No s’ha pogut restablir el servidor. Comprova la connexió i torna-ho a provar.",
  "shell.reset.resetting":
    "El servidor s’està restablint i es reiniciarà. Espera un minut i torna a carregar la pàgina per començar la configuració. Si quan proves d’unir-lo et diu que l’intent anterior es va aturar a mig fer, el restabliment no s’ha fet. Torna a prémer Restableix aquest servidor.",
  "shell.reset.unavailable":
    "No hi ha cap unió a mig fer per restablir en el servidor. Torna a carregar la pàgina per començar la configuració.",

  "shell.restore.connection_interrupted":
    "S’ha perdut la connexió amb el servidor abans d’acabar. Deixa la pàgina oberta i torna-ho a provar.",
  "shell.restore.archive_resource_limit":
    "El servidor no pot copiar o obrir la còpia dins els límits de mida i espai lliure, o no ha pogut mesurar l’espai lliure. Allibera espai al disc o tria una còpia més petita i torna-ho a provar.",
  "shell.restore.copy_changed":
    "El fitxer de còpia de seguretat ha canviat després de revisar-lo. Prem Revisa la còpia de nou abans de restaurar-lo.",
  "shell.restore.drive_file_unreadable":
    "No s’ha pogut llegir el fitxer de còpia de seguretat. Comprova la connexió de la memòria USB o la unitat al servidor i prem Torna a cercar.",
  "shell.restore.staging_failed":
    "No s’ha pogut preparar la còpia de seguretat. Comprova la connexió i torna-ho a provar. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per substituir-la.",
  "shell.restore.staging_failed_code":
    "No s’ha pogut preparar la còpia de seguretat. Revisa el fitxer i la clau. ({code}) Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per substituir-la.",
  "shell.restore.administrator_password_missing":
    "La còpia no té cap compte d’administració actiu amb contrasenya. Tria una altra còpia.",
  "shell.restore.manifest_invalid":
    "El manifest de la còpia de seguretat està malmès o incomplet. Tria una altra còpia completa.",
  "shell.restore.manifest_unsupported":
    "La còpia de seguretat té un format no admès. Instal·la una versió de Waitron compatible i torna-ho a provar.",
  "shell.restore.other_version":
    "El fitxer prové d’una altra versió de Waitron i la versió instal·lada al servidor no el pot restaurar. Instal·la-hi la versió d’origen i torna-ho a provar o tria un altre fitxer.",

  "shell.bucket.no_answer":
    "No s’ha pogut restaurar la còpia. Comprova la connexió i torna-ho a provar. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per substituir-la.",
  "shell.bucket.refused_code":
    "No s’ha pogut restaurar la còpia. ({code}) Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per substituir-la.",
  "shell.bucket.unopenable":
    "No s’ha pogut obrir la còpia contínua. Comprova la clau mestra o tria Restaura des d’una còpia de seguretat per fer servir un fitxer.",
  "shell.bucket.other_version":
    "La còpia de la ubicació de la còpia de seguretat prové d’una altra versió de Waitron i la versió instal·lada al servidor no la pot restaurar. Instal·la-hi la versió d’origen i torna-ho a provar o tria una altra còpia.",
  "shell.bucket.copy_changed":
    "La còpia contínua ha canviat després de la revisió. Revisa-la un altre cop abans de restaurar-la.",
  "shell.bucket.key_or_access":
    "La ubicació de la còpia de seguretat ha rebutjat la còpia. Comprova les claus d’accés i fes servir la clau mestra d’aquesta còpia de seguretat.",
  "shell.bucket.pointer_missing":
    "No s’hi ha trobat cap còpia. Revisa el nom del contenidor i la carpeta, i torna a revisar la còpia de seguretat.",
  "shell.bucket.pointer_unverified":
    "No s’ha pogut verificar la signatura de la còpia. Comprova la carpeta o tria una altra còpia de seguretat.",
  "shell.bucket.venue_unconfirmed":
    "La còpia de la ubicació de la còpia de seguretat no indica cap identificador fiscal de l’empresa. No es pot confirmar ni restaurar.",
  "shell.bucket.pointer_invalid":
    "El registre de la còpia més recent de la ubicació de la còpia de seguretat està malmès i no permet reconstruir-la. No s’ha fet cap canvi.",
  "shell.bucket.integrity_failed":
    "La còpia descarregada no ha superat les comprovacions. Torna-ho a provar o tria una altra còpia de seguretat. No s’ha fet cap canvi al servidor.",
  "shell.bucket.state_missing":
    "La còpia de la ubicació de la còpia de seguretat no conté la configuració bloquejada del servidor antic. No es pot fer servir per reconstruir el servidor.",
  "shell.bucket.identity_unknown":
    "La còpia de la ubicació de la còpia de seguretat no indica a quina empresa pertany i no es pot restaurar. No s’ha fet cap canvi al servidor.",
  "shell.bucket.restore_failed":
    "No s’ha pogut descarregar la còpia de la ubicació de la còpia de seguretat. Comprova la connexió del servidor a internet i que la ubicació de la còpia de seguretat encara existeix. Torna-ho a provar.",
  "shell.bucket.request_failed":
    "La ubicació de la còpia de seguretat no ha respost o ha denegat l’accés. Comprova la connexió i les seves claus d’accés, i torna-ho a provar.",
  "shell.bucket.disk_full":
    "El disc del servidor s’ha omplert durant la descàrrega de la còpia. No s’ha fet cap canvi al servidor. Allibera espai i torna-ho a provar.",
  "shell.bucket.already_provisioning":
    "El servidor ja s’està configurant. Espera fins al final i torna a carregar la pàgina.",
  "shell.bucket.request_invalid":
    "El servidor ha rebutjat les dades. Revisa-les i torna-ho a provar.",

  "shell.cloud.other_version":
    "La instantània prové d’una altra versió de Waitron i la versió instal·lada al servidor no la pot restaurar. Instal·la-hi la versió d’origen i torna-ho a provar o tria una altra còpia.",
  "shell.cloud.unopenable":
    "No s’ha pogut obrir la instantània. Està malmesa o no es pot obrir amb la clau de xifratge que Waitron Cloud en conserva.",
  "shell.cloud.environment_mismatch":
    "La instantània no prové d’un local en preparació ni d’un de demostració. Cloud només pot restaurar aquests locals.",
  "shell.cloud.unavailable":
    "La recuperació des de Cloud no està disponible. Comprova la connexió o si la sol·licitud ha caducat, i torna-ho a provar.",
  "shell.cloud.restore_unavailable":
    "La recuperació des de Cloud no està disponible. Comprova la connexió o si la sol·licitud ha caducat, i torna-ho a provar. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per substituir-la.",
  "shell.cloud.request_invalid":
    "El servidor ha rebutjat les dades. Revisa-les i torna-ho a provar.",

  "shell.configuration.outdated":
    "El fitxer de configuració té un format antic. Torna a exportar-lo des d’un servidor actualitzat.",
  "shell.configuration.newer":
    "El fitxer prové d’una versió més nova de Waitron. Actualitza el programari del servidor i torna a carregar el fitxer.",
  "shell.configuration.passphrase_invalid":
    "La frase de pas no obre el fitxer exportat. Comprova-la i torna-ho a provar.",
  "shell.configuration.counter_tables":
    "El fitxer exportat assigna taules a una barra. Al servidor d’origen, assigna Servei de taula a cada zona amb taules i torna a exportar la configuració.",
  "shell.configuration.could_not_open":
    "No s’ha pogut obrir el fitxer de configuració. Comprova el fitxer i la frase de pas.",
  "shell.configuration.unreadable":
    "Waitron no pot llegir el fitxer com a configuració exportada. Torna a exportar-lo des del servidor d’origen i carrega el fitxer nou.",
  "shell.configuration.category_name_taken":
    "Hi ha dues categories amb el nom «{name}» al mateix lloc del fitxer exportat. Canvia el nom d’una al restaurant d’origen, torna a exportar la configuració i carrega el fitxer nou.",
  "shell.configuration.product_name_taken":
    "Hi ha dos productes o variants actius amb el nom «{name}» al fitxer exportat. Canvia el nom d’un al restaurant d’origen, torna a exportar la configuració i carrega el fitxer nou.",
  "shell.configuration.privacy_notice_url_invalid":
    "L’adreça web de l’avís de privadesa del fitxer exportat no és vàlida per a Waitron. Canvia-la a la targeta Privadesa de la configuració del local al servidor d’origen, torna a exportar i carrega el fitxer nou.",
  "shell.configuration.privacy_notice_url_too_long":
    "L’adreça web de l’avís de privadesa del fitxer exportat és massa llarga per a Waitron. Escurça-la a la targeta Privadesa de la configuració del local al servidor d’origen, torna a exportar i carrega el fitxer nou.",
  "shell.configuration.privacy_email_invalid":
    "L’adreça electrònica de privadesa del fitxer exportat no és vàlida per a Waitron. Canvia-la a la targeta Privadesa de la configuració del local al servidor d’origen, torna a exportar i carrega el fitxer nou.",
  "shell.configuration.privacy_email_too_long":
    "L’adreça electrònica de privadesa del fitxer exportat és massa llarga per a Waitron. Escurça-la a la targeta Privadesa de la configuració del local al servidor d’origen, torna a exportar i carrega el fitxer nou.",
};

export const shellValencia = {
  "shell.problem_report.scope":
    "Guarda només l’activitat d’este navegador en un fitxer que et quedes tu. No es guarda res al servidor ni s’envia enlloc.",
  "shell.problem_report.warning":
    "La descripció pot identificar algú. No hi inclogues contrasenyes, dades de pagament ni informació personal.",
  "shell.problem_report.download": "Descarrega l’informe",
  "shell.problem_report.download_failed":
    "No s’ha pogut preparar la descàrrega. Torna-ho a provar.",
  "shell.first_setup.owner_required":
    "El servidor ja no permet continuar la configuració des d’esta pàgina.",
  "shell.provisioning.first_setup_held":
    "El servidor té una configuració inicial inacabada que impedix iniciar-ne una altra. Torna a carregar la pàgina per a veure la configuració i les opcions disponibles.",
  "shell.restore.first_setup_held":
    "El servidor té una configuració inicial inacabada i ara no pot restaurar cap còpia. Torna a carregar la pàgina per a veure la configuració i les opcions disponibles.",
  "shell.reset.first_setup_held":
    "El servidor té una configuració inicial inacabada i ara no es pot restablir. Torna a carregar la pàgina per a veure la configuració i les opcions disponibles.",
  "shell.first_setup.start_again_incomplete":
    "S’ha interromput la supressió. Torna a carregar la pàgina per a continuar.",
  "shell.first_setup.disk_full":
    "El disc del servidor és ple i Waitron no pot guardar res. Reinicia el servidor. En arrencar, elimina registres antics i informes d’errors per a fer lloc. Després, torna-ho a provar. Si el disc continua ple, Waitron no pot alliberar més espai tot sol. Si reinstal·les Waitron, el servidor comença de zero i perds tot el que hi havia, incloses les vendes. Només ho podràs recuperar restaurant una còpia de seguretat.",
  "shell.reload_open_till": "Torna a carregar per a obrir Punt de venda",
  "shell.connection.already_set_up":
    "El servidor ja està configurat. Torna a carregar la pàgina per a obrir-lo.",
  "shell.connection.server_problem":
    "El servidor ha detectat un problema. Torna-ho a provar d’ací a un moment.",
  "shell.connection.provision_secure":
    "La configuració necessita una connexió segura per a mostrar-te la clau mestra. Seguix les instruccions de més amunt abans de continuar.",
  "shell.operation_conflict":
    "Les dades de configuració que conserva el servidor no coincidixen amb les de la sol·licitud. El servidor no ha fet l’operació.",
  "shell.fiscal_test.required":
    "Fes una prova fiscal que s’accepte abans d’activar l’entorn de producció.",
  "shell.provision.usb_demo_refused":
    "La demostració no està disponible al servidor. Torna a carregar la pàgina per a tornar a la configuració i tria Prepara el teu restaurant, Inicia un restaurant nou o Unix-te a un restaurant o recupera’l.",
  "shell.provision.throwaway_refused":
    "El servidor està marcat per a producció. No oferix Demostració ni Prepara el teu restaurant. Torna a carregar la pàgina per a triar una altra opció.",
  "shell.adopt.vault_not_empty":
    "El servidor nou ja conserva claus per a altres serveis. Si l’unixes, les claus deixaran de ser llegibles de manera definitiva. No s’ha fet cap canvi. Si tornes a començar en el servidor nou, es guardaran a part o se suprimiran les claus juntament amb la resta de fitxers del restaurant. Si vols conservar les claus, deixa el servidor tal com està.",
  "shell.adopt.setting_missing":
    "Falta el paràmetre {variable} al servidor nou, que el necessita per a arrencar després d’unir-se al principal. No s’ha fet cap canvi. Configura {variable} al servidor, reinicia’l i torna a provar d’unir-lo.",
  "shell.adopt.incomplete":
    "Un intent anterior d’unir este servidor a un restaurant es va parar a mitjan procés i el va deixar mig configurat. No es pot completar. L’opció Restablix este servidor esborra el que va deixar l’intent i torna a la primera pàgina de la configuració. Si el servidor apareix a la pàgina Servidors del principal, tria Trau del local en la fila corresponent i després Trau de la llista.",
  "shell.reset.resetting":
    "El servidor s’està restablint i es reiniciarà. Espera un minut i torna a carregar la pàgina per a començar la configuració. Si el nou intent d’unir el servidor indica que l’anterior es va parar a mitjan procés, el restabliment no s’ha fet. Torna a prémer Restablix este servidor.",
  "shell.reset.unavailable":
    "No hi ha cap unió a mig fer per a restablir en el servidor. Torna a carregar la pàgina per a començar la configuració.",
  "shell.restore.staging_failed":
    "No s’ha pogut preparar la còpia de seguretat. Comprova la connexió i torna-ho a provar. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per a substituir-la.",
  "shell.restore.staging_failed_code":
    "No s’ha pogut preparar la còpia de seguretat. Revisa el fitxer i la clau. ({code}) Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per a substituir-la.",
  "shell.bucket.no_answer":
    "No s’ha pogut restaurar la còpia. Comprova la connexió i torna-ho a provar. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per a substituir-la.",
  "shell.bucket.refused_code":
    "No s’ha pogut restaurar la còpia. ({code}) Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per a substituir-la.",
  "shell.bucket.unopenable":
    "No s’ha pogut obrir la còpia contínua. Comprova la clau mestra o tria Restaura des d’una còpia de seguretat per a fer servir un fitxer.",
  "shell.bucket.key_or_access":
    "La ubicació de la còpia de seguretat ha rebutjat la còpia. Comprova les claus d’accés i fes servir la clau mestra d’esta còpia de seguretat.",
  "shell.bucket.state_missing":
    "La còpia de la ubicació de la còpia de seguretat no conté la configuració bloquejada del servidor antic. No es pot fer servir per a reconstruir el servidor.",
  "shell.bucket.restore_failed":
    "No s’ha pogut descarregar la còpia de la ubicació de la còpia de seguretat. Comprova la connexió del servidor a internet i que la ubicació de la còpia de seguretat encara existix. Torna-ho a provar.",
  "shell.bucket.request_failed":
    "La ubicació de la còpia de seguretat no ha respost o ha denegat l’accés. Comprova la connexió i les seues claus d’accés, i torna-ho a provar.",
  "shell.cloud.environment_mismatch":
    "La instantània no prové d’un local en preparació ni d’un de demostració. Cloud només pot restaurar estos locals.",
  "shell.cloud.restore_unavailable":
    "La recuperació des de Cloud no està disponible. Comprova la connexió o si la sol·licitud ha caducat, i torna-ho a provar. Si encara hi ha una restauració pendent, s’executarà en arrencar el servidor. Tria una altra restauració per a substituir-la.",
} satisfies Partial<typeof shellCa>;
