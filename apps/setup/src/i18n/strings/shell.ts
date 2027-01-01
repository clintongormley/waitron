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
  "shell.problem_report.download_failed": "Could not create the download.",

  "shell.first_setup.owner_required": "The box no longer lets this page carry this setup on.",
  "shell.first_setup.attempt_conflict": "Another setup attempt owns this venue.",
  "shell.first_setup.attempt_uncertain": "Setup was interrupted.",
  "shell.setup_not_accepted":
    "This box did not accept this request from this page, so nothing changed. Reload starts setup again from its first screen; what you typed on this page is not kept.",
  "shell.setup_conflict": "Another setup on this box is in the way, so the box did not do this.",
  "shell.provisioning.first_setup_held":
    "This box holds an unfinished first setup, so it sets nothing else up while that setup is there.",
  "shell.restore.first_setup_held":
    "This box holds an unfinished first setup, so it restores no copy while that setup is there.",
  "shell.reset.first_setup_held":
    "This box holds an unfinished first setup, so it resets nothing while that setup is there.",
  "shell.first_setup.attempt_invalid":
    "Waitron cannot read or save part of what it keeps about this setup, so this step cannot go on.",
  "shell.first_setup.start_again_incomplete": "Deletion interrupted. Reload the page to continue.",
  "shell.first_setup.disk_full":
    "The box's disk is full, so Waitron cannot save anything. The box can clear old logs and crash reports when it restarts. If the disk is still full afterwards, Waitron cannot free more space on its own. Reinstalling Waitron erases the box's data, including sales. Only data in a backup can be restored afterwards.",
  "shell.first_setup.disk_full_restart_unknown":
    "The box's disk is full, so Waitron cannot save anything. Reinstalling Waitron erases the box's data, including sales. Only data in a backup can be restored afterwards.",
  "shell.first_setup.series_minute_taken": "Setup could not finish. This is a fault in Waitron.",
  "shell.first_setup.configuration_unreadable":
    "The box can no longer read the configuration export imported earlier.",
  "shell.first_setup.clock_step_unsaved":
    "The box's time was set from this device, but the box could not save a note of that change, so setup cannot finish yet.",
  "shell.clock_step_unsaved":
    "The box's time was set from this device, but the box could not save a note of that change, so this step cannot finish yet.",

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

  "shell.not_ready": "The box isn't ready yet.",
  "shell.operation_conflict":
    "This box holds saved setup work that does not match this request, so it did not do this one.",
  "shell.already_provisioning": "Setup is already in progress on this box.",
  "shell.already_provisioned": "This box is already set up.",

  "shell.venue_error.territory_country_mismatch": "The country must match the fiscal territory.",
  "shell.venue_error.invalid_locales": "Choose the default receipt language.",
  "shell.venue_error.regime_not_implemented": "That fiscal territory isn't supported yet.",
  "shell.venue_error.other":
    "This box didn't accept these venue details ({code}). Check them, then try again.",

  "shell.review.request_invalid": "This box didn’t accept these details. Check them and try again.",
  "shell.review.request_invalid_field":
    "This box didn't accept one of these details ({field}). Correct it with Edit, then press Provision this box again.",
  "shell.review.email_invalid":
    "This box didn't accept the operator's email address. Correct it with Edit, then press Provision this box again.",

  "shell.fiscal_test.required":
    "This box can't take real sales yet, because it couldn't confirm that the tax agency (AEAT) accepted a test invoice for this setup. Reload this page to see how to continue.",

  "shell.provision.usb_demo_refused": "Demo is unavailable on this box.",
  "shell.provision.throwaway_refused":
    "This box is stamped for production, so it does not offer Demo or Prepare your restaurant.",

  "shell.disk_master_key.unavailable":
    "The box could not prepare the disk for the master key because its disk service was unavailable.",
  "shell.disk_master_key.retry": "The box could not prepare the disk for the master key.",
  "shell.provision.failed": "Request unsuccessful, please try again.",
  "shell.provision.no_reply": "Setup could not get a reply from the box.",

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
  "shell.bucket.already_provisioning": "Setup is already in progress on this box.",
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

  "shell.configuration.outdated": "This configuration export is from an older format.",
  "shell.configuration.newer":
    "This export comes from a newer version of Waitron. Update the software on this box then load the export again.",
  "shell.configuration.passphrase_invalid": "This passphrase does not open the export.",
  "shell.configuration.counter_tables": "This export assigns tables to a counter.",
  "shell.configuration.failed": "Request unsuccessful, please try again.",
  "shell.configuration.request_invalid": "The box rejected the configuration import request.",
  "shell.configuration.department_deleted": "This export refers to a deleted department.",
  "shell.configuration.contract_overlaps":
    "This export has two contracts with overlapping dates for the same person.",
  "shell.configuration.zone_deleted": "This export contains a deleted service zone.",
  "shell.configuration.file_rejected": "The box could not accept this configuration file.",
  "shell.configuration.language_invalid":
    "This export contains a language setting Waitron does not accept.",
  "shell.configuration.image_invalid":
    "This export contains image details Waitron does not accept.",
  "shell.configuration.venue_invalid":
    "This export contains venue details Waitron does not accept.",
  "shell.configuration.duplicate_names": "This export contains duplicate names.",
  "shell.configuration.disk_full": "The box's disk is full.",
  "shell.configuration.import_limit": "This export exceeds the box's import limits.",
  "shell.configuration.unreadable": "This file is not a configuration export Waitron can read.",
  "shell.configuration.category_name_taken":
    "The export has two categories named “{name}” in the same place.",
  "shell.configuration.product_name_taken":
    "The export has two active products or variants named “{name}”.",
  "shell.configuration.privacy_notice_url_invalid":
    "This export's privacy notice web page is not an address Waitron accepts.",
  "shell.configuration.privacy_notice_url_too_long":
    "This export's privacy notice web page is longer than Waitron accepts.",
  "shell.configuration.privacy_email_invalid":
    "This export's privacy email is not an address Waitron accepts.",
  "shell.configuration.privacy_email_too_long":
    "This export's privacy email is longer than Waitron accepts.",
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
  "shell.problem_report.download_failed": "No se ha podido crear la descarga.",

  "shell.first_setup.owner_required":
    "El servidor ya no deja que esta página continúe esta configuración.",
  "shell.first_setup.attempt_conflict":
    "Otro intento de configuración tiene el control de este local.",
  "shell.first_setup.attempt_uncertain": "Se interrumpió la configuración.",
  "shell.setup_not_accepted":
    "Este servidor no ha aceptado esta petición desde esta página, así que no ha cambiado nada. Recargar empieza la configuración de nuevo desde su primera pantalla; lo que has escrito en esta página no se guarda.",
  "shell.setup_conflict":
    "Otra configuración de este servidor lo impide, así que el servidor no lo ha hecho.",
  "shell.provisioning.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que no configura nada más mientras esa configuración siga ahí.",
  "shell.restore.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que no restaura ninguna copia mientras esa configuración siga ahí.",
  "shell.reset.first_setup_held":
    "Este servidor tiene una primera configuración sin terminar, así que no restablece nada mientras esa configuración siga ahí.",
  "shell.first_setup.attempt_invalid":
    "Waitron no puede leer o guardar parte de lo que conserva sobre esta configuración, así que este paso no puede seguir.",
  "shell.first_setup.start_again_incomplete":
    "Borrado interrumpido. Recarga la página para continuar.",
  "shell.first_setup.disk_full":
    "El disco del servidor está lleno, así que Waitron no puede guardar nada. Al arrancar, el servidor puede eliminar registros e informes de fallos antiguos. Si después el disco sigue lleno, Waitron no puede liberar más espacio por sí solo. Reinstalar Waitron borra los datos del servidor, incluidas las ventas. Después, solo se pueden restaurar los datos guardados en una copia de seguridad.",
  "shell.first_setup.disk_full_restart_unknown":
    "El disco del servidor está lleno, así que Waitron no puede guardar nada. Reinstalar Waitron borra los datos del servidor, incluidas las ventas. Después, solo se pueden restaurar los datos guardados en una copia de seguridad.",
  "shell.first_setup.series_minute_taken":
    "No se pudo completar la configuración. Es un fallo de Waitron.",
  "shell.first_setup.configuration_unreadable":
    "El servidor ya no puede leer la exportación de configuración importada antes.",
  "shell.first_setup.clock_step_unsaved":
    "La hora del servidor se puso desde este dispositivo, pero el servidor no pudo guardar una nota de ese cambio, así que la configuración todavía no puede terminar.",
  "shell.clock_step_unsaved":
    "La hora del servidor se puso desde este dispositivo, pero el servidor no pudo guardar una nota de ese cambio, así que este paso todavía no puede terminar.",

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

  "shell.not_ready": "El servidor aún no está listo.",
  "shell.operation_conflict":
    "Este servidor tiene guardado un trabajo de configuración que no coincide con esta solicitud, así que no ha hecho esta.",
  "shell.already_provisioning": "La configuración ya está en curso en este servidor.",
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

  "shell.provision.usb_demo_refused": "Demostración no está disponible en este servidor.",
  "shell.provision.throwaway_refused":
    "Este servidor está marcado para producción, así que no ofrece Demostración ni Prepara tu restaurante.",

  "shell.disk_master_key.unavailable":
    "El servidor no ha podido preparar el disco para la clave maestra porque su servicio de disco no estaba disponible.",
  "shell.disk_master_key.retry":
    "El servidor no ha podido preparar el disco para la clave maestra.",
  "shell.provision.failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "shell.provision.no_reply": "No se recibió respuesta del servidor durante la configuración.",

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
  "shell.bucket.already_provisioning": "La configuración ya está en curso en este servidor.",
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

  "shell.configuration.outdated": "Esta exportación de configuración usa un formato anterior.",
  "shell.configuration.newer":
    "Esta exportación viene de una versión más reciente de Waitron. Actualiza el software de este servidor y vuelve a cargar la exportación.",
  "shell.configuration.passphrase_invalid": "Esta frase de contraseña no abre la exportación.",
  "shell.configuration.counter_tables": "Esta exportación asigna mesas a un mostrador.",
  "shell.configuration.failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "shell.configuration.request_invalid":
    "El servidor ha rechazado la solicitud para importar la configuración.",
  "shell.configuration.department_deleted":
    "Esta exportación hace referencia a un departamento eliminado.",
  "shell.configuration.contract_overlaps":
    "Esta exportación contiene dos contratos de la misma persona con fechas que se solapan.",
  "shell.configuration.zone_deleted": "Esta exportación contiene una zona de servicio eliminada.",
  "shell.configuration.file_rejected": "El servidor no pudo aceptar este archivo de configuración.",
  "shell.configuration.language_invalid":
    "Esta exportación contiene un ajuste de idioma que Waitron no acepta.",
  "shell.configuration.image_invalid":
    "Esta exportación contiene datos de imagen que Waitron no acepta.",
  "shell.configuration.venue_invalid":
    "Esta exportación contiene datos del local que Waitron no acepta.",
  "shell.configuration.duplicate_names": "Esta exportación contiene nombres duplicados.",
  "shell.configuration.disk_full": "El disco del servidor está lleno.",
  "shell.configuration.import_limit":
    "Esta exportación supera los límites de importación del servidor.",
  "shell.configuration.unreadable":
    "Este archivo no es una exportación de configuración que Waitron pueda leer.",
  "shell.configuration.category_name_taken":
    "La exportación tiene dos categorías llamadas «{name}» en el mismo lugar.",
  "shell.configuration.product_name_taken":
    "La exportación tiene dos productos o variantes activos llamados «{name}».",
  "shell.configuration.privacy_notice_url_invalid":
    "La página web del aviso de privacidad de esta exportación no es una dirección que Waitron acepte.",
  "shell.configuration.privacy_notice_url_too_long":
    "La página web del aviso de privacidad de esta exportación es más larga de lo que Waitron acepta.",
  "shell.configuration.privacy_email_invalid":
    "El correo de privacidad de esta exportación no es una dirección que Waitron acepte.",
  "shell.configuration.privacy_email_too_long":
    "El correo de privacidad de esta exportación es más largo de lo que Waitron acepta.",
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
  "shell.problem_report.download_failed": "No s’ha pogut preparar la baixada.",

  "shell.first_setup.owner_required":
    "El servidor ja no permet continuar la configuració des d’aquesta pàgina.",
  "shell.first_setup.attempt_conflict":
    "Ja hi ha un altre intent de configuració en curs per al mateix local.",
  "shell.first_setup.attempt_uncertain": "La configuració s’ha interromput.",
  "shell.setup_not_accepted":
    "El servidor ha rebutjat la sol·licitud de la pàgina. No s’ha fet cap canvi. Si tornes a carregar la pàgina, la configuració tornarà a començar des de la primera pantalla i es perdrà el que hi has escrit.",
  "shell.setup_conflict":
    "El servidor té una altra configuració en curs i no ha pogut completar l’operació.",
  "shell.provisioning.first_setup_held":
    "El servidor té una configuració inicial inacabada que impedeix iniciar-ne una altra.",
  "shell.restore.first_setup_held":
    "El servidor té una configuració inicial inacabada i ara no pot restaurar cap còpia.",
  "shell.reset.first_setup_held":
    "El servidor té una configuració inicial inacabada i ara no es pot restablir.",
  "shell.first_setup.attempt_invalid":
    "Waitron no pot llegir o conservar part de les dades de la configuració i el pas no pot continuar.",
  "shell.first_setup.start_again_incomplete":
    "S’ha interromput la supressió. Torna a carregar la pàgina per continuar.",
  "shell.first_setup.disk_full":
    "El disc del servidor és ple i Waitron no pot guardar res. En arrencar, el servidor pot eliminar registres antics i informes d’errors. Si després el disc continua ple, Waitron no pot alliberar més espai tot sol. Reinstal·lar Waitron esborra les dades del servidor, incloses les vendes. Després, només es poden restaurar les dades guardades en una còpia de seguretat.",
  "shell.first_setup.disk_full_restart_unknown":
    "El disc del servidor és ple i Waitron no pot guardar res. Reinstal·lar Waitron esborra les dades del servidor, incloses les vendes. Després, només es poden restaurar les dades guardades en una còpia de seguretat.",
  "shell.first_setup.series_minute_taken":
    "No s’ha pogut completar la configuració. És un error de Waitron.",
  "shell.first_setup.configuration_unreadable":
    "El servidor ja no pot llegir el fitxer de configuració que has importat.",
  "shell.first_setup.clock_step_unsaved":
    "Has ajustat l’hora del servidor des del dispositiu, però el servidor no ha pogut registrar el canvi. Encara no es pot completar la configuració.",
  "shell.clock_step_unsaved":
    "Has ajustat l’hora del servidor des del dispositiu, però el servidor no ha pogut registrar el canvi. Encara no es pot acabar l’operació.",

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

  "shell.not_ready": "El servidor encara no està a punt.",
  "shell.operation_conflict":
    "Les dades de configuració que conserva el servidor no coincideixen amb les de la sol·licitud. El servidor no ha fet l’operació.",
  "shell.already_provisioning": "El servidor ja s’està configurant.",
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

  "shell.provision.usb_demo_refused": "La demostració no està disponible al servidor.",
  "shell.provision.throwaway_refused":
    "El servidor està marcat per a producció. No ofereix Demostració ni Prepara el teu restaurant.",

  "shell.disk_master_key.unavailable":
    "El servidor no ha pogut preparar el disc per a la clau mestra perquè el servei de disc no estava disponible.",
  "shell.disk_master_key.retry": "El servidor no ha pogut preparar el disc per a la clau mestra.",
  "shell.provision.failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "shell.provision.no_reply": "No s’ha rebut resposta del servidor durant la configuració.",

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
  "shell.bucket.already_provisioning": "El servidor ja s’està configurant.",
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

  "shell.configuration.outdated": "El fitxer de configuració té un format antic.",
  "shell.configuration.newer":
    "El fitxer prové d’una versió més nova de Waitron. Actualitza el programari del servidor i torna a carregar el fitxer.",
  "shell.configuration.passphrase_invalid": "La frase de pas no obre el fitxer exportat.",
  "shell.configuration.counter_tables": "El fitxer exportat assigna taules a una barra.",
  "shell.configuration.failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "shell.configuration.request_invalid":
    "El servidor ha rebutjat la sol·licitud per importar la configuració.",
  "shell.configuration.department_deleted":
    "El fitxer exportat fa referència a un departament eliminat.",
  "shell.configuration.contract_overlaps":
    "El fitxer exportat conté dos contractes de la mateixa persona amb dates que se solapen.",
  "shell.configuration.zone_deleted": "El fitxer exportat conté una zona de servei eliminada.",
  "shell.configuration.file_rejected":
    "El servidor no ha pogut acceptar aquest fitxer de configuració.",
  "shell.configuration.language_invalid":
    "El fitxer exportat conté un ajust de llengua que Waitron no accepta.",
  "shell.configuration.image_invalid":
    "El fitxer exportat conté dades d’imatge que Waitron no accepta.",
  "shell.configuration.venue_invalid":
    "El fitxer exportat conté dades del local que Waitron no accepta.",
  "shell.configuration.duplicate_names": "El fitxer exportat conté noms duplicats.",
  "shell.configuration.disk_full": "El disc del servidor és ple.",
  "shell.configuration.import_limit":
    "El fitxer exportat supera els límits d’importació del servidor.",
  "shell.configuration.unreadable": "Waitron no pot llegir el fitxer com a configuració exportada.",
  "shell.configuration.category_name_taken":
    "Hi ha dues categories amb el nom «{name}» al mateix lloc del fitxer exportat.",
  "shell.configuration.product_name_taken":
    "Hi ha dos productes o variants actius amb el nom «{name}» al fitxer exportat.",
  "shell.configuration.privacy_notice_url_invalid":
    "L’adreça web de l’avís de privadesa del fitxer exportat no és vàlida per a Waitron.",
  "shell.configuration.privacy_notice_url_too_long":
    "L’adreça web de l’avís de privadesa del fitxer exportat és massa llarga per a Waitron.",
  "shell.configuration.privacy_email_invalid":
    "L’adreça electrònica de privadesa del fitxer exportat no és vàlida per a Waitron.",
  "shell.configuration.privacy_email_too_long":
    "L’adreça electrònica de privadesa del fitxer exportat és massa llarga per a Waitron.",
};

export const shellValencia = {
  "shell.restore.space":
    "El servidor no té prou espai lliure per a restaurar la còpia, o no ha pogut mesurar l'espai lliure.",
  "shell.restore.successor_unconfirmed":
    "No s’ha confirmat que el servidor de substitució estiga apagat definitivament.",
  "shell.problem_report.scope":
    "Guarda només l’activitat d’este navegador en un fitxer que et quedes tu. No es guarda res al servidor ni s’envia enlloc.",
  "shell.problem_report.warning":
    "La descripció pot identificar algú. No hi inclogues contrasenyes, dades de pagament ni informació personal.",
  "shell.problem_report.download": "Descarrega l’informe",
  "shell.problem_report.download_failed": "No s’ha pogut preparar la descàrrega.",
  "shell.first_setup.owner_required":
    "El servidor ja no permet continuar la configuració des d’esta pàgina.",
  "shell.provisioning.first_setup_held":
    "El servidor té una configuració inicial inacabada que impedix iniciar-ne una altra.",
  "shell.first_setup.start_again_incomplete":
    "S’ha interromput la supressió. Torna a carregar la pàgina per a continuar.",
  "shell.first_setup.disk_full":
    "El disc del servidor és ple i Waitron no pot guardar res. En arrencar, el servidor pot eliminar registres antics i informes d’errors. Si després el disc continua ple, Waitron no pot alliberar més espai tot sol. Reinstal·lar Waitron esborra les dades del servidor, incloses les vendes. Després, només es poden restaurar les dades guardades en una còpia de seguretat.",
  "shell.reload_open_till": "Torna a carregar per a obrir Punt de venda",
  "shell.connection.setup_unavailable":
    "La configuració no està disponible en esta adreça. Pot ser que este servidor ja estiga configurat o que l’adreça siga d’un altre lloc web. Comprova l’adreça i torna a carregar la pàgina.",
  "shell.connection.server_problem": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "shell.connection.provision_secure":
    "Esta pàgina no usa una connexió segura i per això el servidor no et pot mostrar ací la clau mestra. Configura la connexió segura i torna-ho a provar.",
  "shell.operation_conflict":
    "Les dades de configuració que conserva el servidor no coincidixen amb les de la sol·licitud. El servidor no ha fet l’operació.",
  "shell.provision.usb_demo_refused": "La demostració no està disponible al servidor.",
  "shell.provision.throwaway_refused":
    "El servidor està marcat per a producció. No oferix Demostració ni Prepara el teu restaurant.",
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
    "Este servidor encara no pot registrar vendes reals perquè no ha pogut confirmar que l’AEAT haja acceptat una factura de prova per a esta configuració. Torna a carregar la pàgina per veure com continuar.",
} satisfies Partial<typeof shellCa>;
