// English and Spanish sentences for every alert code. `{name}` slots are filled from the alert's
// params; `AlertMessageTable` in `@waitron/dashboard-kit` lists the slot kinds. Kept free of imports
// so the root guard (`scripts/alert-codes.test.ts`) can load it.

// An open payment incident swallows later detections for the same till and code, so its figures
// are from when it was raised, and a bill payment's alert may stand for more than one payment.
const MORE_EN = " Later checks do not add to this alert while it is open, so there may be more.";
const MORE_ES =
  " Mientras esta alerta esté abierta, las comprobaciones posteriores no la amplían, así que puede haber más.";
const NOT_FIXED_EN = " Marking it handled does not fix it.";
const NOT_FIXED_ES = " Marcarla como resuelta no lo soluciona.";

type Words = {
  readonly en: string;
  readonly es: string;
  readonly "ca-ES"?: string;
};

const COPY_DIAGNOSTICS: Words = { en: "Open Diagnostics.", es: "Abre Diagnóstico." };
const COPY_NEWER_CLAIM: Words = {
  en: "The destination shows that another box may have taken over the copy. Restarting this box will not resume it.",
  es: "El destino indica que otro servidor puede haber tomado el relevo de la copia. La copia seguirá detenida aunque reinicies el servidor.",
};
const COPY_PROGRAM: Words = {
  en: "The box could not run the copy program.",
  es: "El servidor no ha podido ejecutar el programa de copia.",
};
const COPY_NO_MEMBERSHIP: Words = {
  en: "The box has no record linking it to this venue. Open Diagnostics.",
  es: "Este servidor no tiene un registro que lo vincule a este local. Abre Diagnóstico.",
};
const COPY_RECOVERY_DATA: Words = {
  en: "The box could not prepare the recovery data.",
  es: "El servidor no ha podido preparar los datos de recuperación.",
};
const COPY_MARKER_MISSING: Words = {
  en: "The box could not find or create the copy marker.",
  es: "El servidor no ha podido encontrar ni crear el marcador de la copia.",
};
const COPY_RETRY_STANDBY: Words = {
  en: "When the restaurant is not serving, choose “Restart the box” on Box status to try again. If the copy stops again, open Diagnostics.",
  es: "Cuando no haya servicio, elige «Reiniciar el servidor» en Estado del servidor para volver a intentarlo. Si la copia vuelve a detenerse, abre Diagnóstico.",
};
const COPY_FAILED: Words = {
  en: "“Start the copy again” retries with the saved settings. If it stops again, open Diagnostics.",
  es: "«Volver a iniciar la copia» usa los ajustes guardados. Si vuelve a detenerse, abre Diagnóstico.",
};

const HOST_SILENT_AFTER_START: Words = {
  en: "It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.",
  es: "No puede ver su hora de internet porque la parte del servidor que la lee no responde, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.",
};

export const ALERT_MESSAGES: Readonly<
  Record<
    string,
    Words & {
      readonly items?: Words & { readonly param: string };
      readonly one?: Words & { readonly param: string };
      readonly variants?: Readonly<Record<string, Words & { readonly mode: "replace" | "append" }>>;
    }
  >
> = {
  "venue.time_zone_repaired": {
    en: "A manager confirmed the venue time zone: {timeZone}.",
    es: "Un responsable ha confirmado la zona horaria del local: {timeZone}.",
  },
  "fiscal.clock_drift": {
    en: "The box's last clock comparison with AEAT differed by {seconds} seconds. Check its date and time; you can continue selling.",
    es: "La última comparación del reloj del servidor con la AEAT mostró una diferencia de {seconds} segundos. Comprueba su fecha y hora; puedes seguir vendiendo.",
  },
  "job.failing": {
    en: "The box keeps failing at {job:job_name}. It keeps trying by itself.",
    es: "El servidor sigue fallando en {job:job_name}. Lo sigue intentando por sí solo.",
  },
  "alert.source_unavailable": {
    en: "One of Waitron's checks could not run. It will try again in a minute.",
    es: "Una de las comprobaciones de Waitron no se ha podido ejecutar. Lo volverá a intentar en un minuto.",
  },
  "fiscal.taxpayer_domicile_missing": {
    en: "A full invoice could not be issued because the business's registered address is missing. Add it in Venue settings → Business, then retry the sale.",
    es: "No se ha podido emitir una factura completa porque falta el domicilio fiscal del negocio. Añádelo en Ajustes del local → Negocio y reintenta la venta.",
  },
  "station.printer_down": {
    en: "{station}'s printer {printer} has printed nothing since something sent to it got stuck, so {station}'s tickets may not be reaching it. Fix the printer; while {station} is open, closing it on the Prep stations page sends its new work elsewhere (the page shows where).",
    es: "La impresora {printer} de {station} no ha impreso nada desde que se atascó algo que se le envió, así que puede que las comandas de {station} no le lleguen. Arregla la impresora; mientras {station} esté abierta, cerrarla en la página de Estaciones de preparación envía su trabajo nuevo a otro sitio (la página indica adónde).",
  },
  "station.default_printer_down": {
    en: "{printer}, the printer of the default station {station}, has printed nothing since something sent to it got stuck. The default station cannot be closed: fix the printer, and until then read {station}'s tickets on its station screen or on the till's station view.",
    es: "La impresora {printer} de la estación predeterminada {station} no ha impreso nada desde que se atascó algo que se le envió. La estación predeterminada no se puede cerrar: arregla la impresora y, mientras tanto, consulta las comandas de {station} en su pantalla de estación o en la vista de estación del TPV.",
  },
  "station.screens_dark": {
    en: "{station} has dishes waiting, and none of its station screens has checked in for over three minutes. Check the screen; until then, read its tickets on the till's station view. Closing {station} on the Prep stations page sends new work elsewhere, but does not move the dishes already waiting.",
    es: "{station} tiene platos pendientes y ninguna de sus pantallas de estación se ha conectado en más de tres minutos. Revisa la pantalla; mientras tanto, consulta sus comandas en la vista de estación del TPV. Cerrar {station} en la página de Estaciones de preparación envía el trabajo nuevo a otro sitio, pero no mueve los platos que ya esperan.",
  },
  "station.default_screens_dark": {
    en: "{station}, the default station, has dishes waiting, and none of its station screens has checked in for over three minutes. Check the screen; until then, read its tickets on the till's station view.",
    es: "{station}, la estación predeterminada, tiene platos pendientes y ninguna de sus pantallas de estación se ha conectado en más de tres minutos. Revisa la pantalla; mientras tanto, consulta sus comandas en la vista de estación del TPV.",
  },
  "kitchen_screen.pass_dark": {
    en: "Pass {device} has dishes waiting and has not checked in for over three minutes. Check it; until then, use the till's Pass view.",
    es: "El pase {device} tiene platos pendientes y lleva más de tres minutos sin conectarse. Revísalo; mientras tanto, usa la vista de pase del TPV.",
  },
  "kitchen_screen.pass_monitor_dark": {
    en: "Pass display (view only) {device} has dishes waiting and has not checked in for over three minutes. Check it; until then, use the till's Pass view.",
    es: "La pantalla de pase (solo lectura) {device} tiene platos pendientes y lleva más de tres minutos sin conectarse. Revísala; mientras tanto, usa la vista de pase del TPV.",
  },
  "backup.destination_overdue": {
    en: "Backups to “{destination}” are overdue, or the destination could not be checked. Check it on the Backups page.",
    es: "Las copias de seguridad en «{destination}» están atrasadas o no se ha podido comprobar el destino. Revísalo en la página de Copias.",
  },
  "backup.destination_failed": {
    en: "The last backup to “{destination}” failed. Open the Backups page to retry.",
    es: "La última copia de seguridad en «{destination}» falló. Abre la página de Copias para reintentar.",
  },
  "backup.run_stopped": {
    en: "The last backup stopped before reaching any destination, so no new copy was saved. Sales continue. {errorCode:backup_stop}",
    es: "La última copia de seguridad se detuvo antes de llegar a ningún destino, así que no se ha guardado ninguna copia nueva. Las ventas continúan. {errorCode:backup_stop}",
    variants: {
      spaceLow: {
        mode: "replace",
        en: "Backup not made: it needs {neededBytes:bytes} free and the disk has {availableBytes:bytes}.",
        es: "Copia no hecha: necesita {neededBytes:bytes} libres y el disco tiene {availableBytes:bytes}.",
      },
    },
  },
  "start.shutdown_paused": {
    en: "The final backup check failed during shutdown. If shutdown is still paused, you can see the reason in Box status with Manage the system and Manage boxes.",
    es: "Falló la comprobación de la última copia durante el apagado. Si el apagado sigue en pausa, puedes consultar el motivo en Estado del servidor con los permisos Gestionar el sistema y Gestionar servidores.",
  },
  "start.shutdown_upload_stalled": {
    en: "The final backup upload timed out. If shutdown is still paused, open Box status to choose what to do.",
    es: "Se agotó el tiempo de espera al enviar la última copia de seguridad. Si el apagado sigue en pausa, abre Estado del servidor para decidir qué hacer.",
  },
  "start.unplanned_stop": {
    en: "The box stopped without warning.",
    es: "El servidor se detuvo sin aviso.",
  },
  "start.selling_unconfirmed": {
    en: "The box started without confirming from its backup that it was still the main box.",
    es: "El servidor arrancó sin confirmar en su copia de seguridad que seguía siendo el principal.",
  },
  "start.replaced": {
    en: "This box has been replaced. Leave it switched off.",
    es: "Este servidor se ha sustituido. Déjalo apagado.",
  },
  "backup.archives_deleted": {
    en: "Low disk space: the box deleted its {count} oldest backups ({date:date}).",
    es: "Poco espacio en disco: el servidor borró sus {count} copias más antiguas ({date:date}).",
    one: {
      param: "count",
      en: "Low disk space: the box deleted its oldest backup ({date:date}).",
      es: "Poco espacio en disco: el servidor borró su copia de seguridad más antigua ({date:date}).",
    },
    variants: {
      severalDays: {
        mode: "replace",
        en: "Low disk space: the box deleted its {count} oldest backups ({date:date} to {lastDate:date}).",
        es: "Poco espacio en disco: el servidor borró sus {count} copias más antiguas (del {date:date} al {lastDate:date}).",
      },
    },
  },
  "backup.disabled": {
    en: "No copy of your data is being kept: there are no scheduled backups, and the continuous copy is off or not up to date. Set one up on the Backups page.",
    es: "No se está guardando ninguna copia de tus datos: no hay copias de seguridad programadas, y la copia continua está desactivada o no está al día. Configura una en la página de Copias.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "No up-to-date copy of your data is being kept: there are no scheduled backups, and the standby box is not receiving the restaurant's data. Check that the standby box is switched on and connected to the restaurant's network, or set up scheduled backups on the Backups page.",
        es: "No se está guardando ninguna copia al día de tus datos: no hay copias de seguridad programadas, y el servidor en espera no está recibiendo los datos del restaurante. Comprueba que el servidor en espera esté encendido y conectado a la red del restaurante, o configura copias programadas en la página de Copias.",
      },
    },
  },
  "backup.archive_settings_unusable": {
    en: "Scheduled backups are off because their saved settings could not be used. Open Backups to read the error; its What the box recorded button shows what the box found and what each choice does. Choose the settings again there. Turn on backups replaces the saved choices; leave without applying to keep them. Sales continue.",
    es: "Las copias programadas están desactivadas porque no se han podido usar sus ajustes guardados. Abre Copias de seguridad para leer el error; su botón Lo que ha registrado el servidor muestra lo que encontró el servidor y qué hace cada opción. Elige allí los ajustes de nuevo. Activar las copias sustituye los ajustes guardados; sal sin aplicarlos para conservarlos. Las ventas continúan.",
  },
  "backup.stream_behind": {
    en: "The continuous copy is {minutes} minutes behind: your most recent sales are not in it yet. Sales continue. Check the box's internet connection, and your backup location on the Backups page.",
    es: "La copia continua lleva {minutes} minutos de retraso: tus ventas más recientes aún no están en ella. Las ventas continúan. Revisa la conexión a internet del servidor y la ubicación de la copia de seguridad en la página de Copias.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The spare copy is {seconds} seconds behind while {phase:spare_copy_phase}. Sales continue. Check that the standby box is switched on and connected to the restaurant's network.",
        es: "La copia de reserva lleva {seconds} segundos de retraso mientras {phase:spare_copy_phase}. Las ventas continúan. Comprueba que el servidor en espera esté encendido y conectado a la red del restaurante.",
      },
    },
  },
  "backup.stream_retention_blocked": {
    en: "Your backup location is not being tidied: its marker could not be found, so old copies are being kept. Waitron tries again daily while the copy is running normally. After service, open Box status and press Restart the box to request a fresh marker.",
    es: "No se está limpiando la ubicación de la copia de seguridad: no se ha encontrado su marcador, así que se conservan las copias antiguas. Waitron lo intenta de nuevo cada día mientras la copia funciona con normalidad. Tras el servicio, abre Estado del servidor y pulsa Reiniciar el servidor para pedir un marcador nuevo.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "Old copies on the standby box are not being tidied because their marker could not be found. Waitron tries again daily while the copy is running normally. After service, open Box status and press Restart the box to request a fresh marker.",
        es: "No se están limpiando las copias antiguas del servidor en espera porque no se ha encontrado su marcador. Waitron lo intenta de nuevo cada día mientras la copia funciona con normalidad. Tras el servicio, abre Estado del servidor y pulsa Reiniciar el servidor para pedir un marcador nuevo.",
      },
    },
  },
  "backup.stream_paused": {
    en: "The continuous copy is paused: your backup location could not be reached for so long that the box stopped copying to protect its disk. Sales continue. Check the box's internet connection, and your backup location on the Backups page.",
    es: "La copia continua está en pausa: no se ha podido contactar con la ubicación de la copia de seguridad durante tanto tiempo que el servidor ha dejado de copiar para proteger su disco. Las ventas continúan. Revisa la conexión a internet del servidor y la ubicación de la copia de seguridad en la página de Copias.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box is paused: this box could not reach the standby for so long that it stopped copying to protect its disk. Sales continue. Check that the standby box is switched on and connected to the restaurant's network.",
        es: "La copia en el servidor en espera está en pausa: este servidor no ha podido contactar con él durante tanto tiempo que ha dejado de copiar para proteger su disco. Las ventas continúan. Comprueba que el servidor en espera esté encendido y conectado a la red del restaurante.",
      },
    },
  },
  "backup.stream_refused": {
    en: "The continuous copy was refused. {reason:bucket_copy_refusal} If another box replaced this one, switch this box off.",
    es: "Se ha rechazado la copia continua. {reason:bucket_copy_refusal} Si otro servidor sustituyó a este, apaga este servidor.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box was refused. {reason:standby_copy_refusal} If another box replaced this one, switch this box off.",
        es: "Se ha rechazado la copia en el servidor en espera. {reason:standby_copy_refusal} Si otro servidor sustituyó a este, apaga este servidor.",
      },
    },
  },
  "backup.stream_settings_unusable": {
    en: "{reason:bucket_copy_settings}",
    es: "{reason:bucket_copy_settings}",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box has not started because this box's own configuration could not be used safely. Sales continue. This is a fault in Waitron or this box's installation, and restarting the box does not change it. Scheduled backups on the Backups page can still keep copies of your data.",
        es: "La copia en el servidor en espera no se ha iniciado porque no se ha podido usar de forma segura la configuración del propio servidor. Las ventas continúan. Es un fallo de Waitron o de la instalación de este servidor, y reiniciar el servidor no lo cambia. Las copias programadas de la página de Copias de seguridad pueden seguir guardando copias de tus datos.",
      },
    },
  },
  "backup.stream_bucket_unusable": {
    en: "Your backup location is refusing this box: its access key may no longer work, or it may no longer support the check Waitron uses to stop two boxes overwriting each other's copy. Check your backup location's settings on the Backups page.",
    es: "Tu ubicación de la copia de seguridad está rechazando este servidor: puede que su clave de acceso ya no funcione, o que ya no admita la comprobación que usa Waitron para evitar que dos servidores sobrescriban la copia del otro. Revisa los ajustes de la ubicación de la copia de seguridad en la página de Copias.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The standby box is not receiving the restaurant's data: this box cannot reach it, or the standby is refusing this box. Sales continue. Check that the standby box is switched on and connected to the restaurant's network.",
        es: "El servidor en espera no está recibiendo los datos del restaurante: este servidor no consigue contactar con él, o el servidor en espera está rechazando este servidor. Las ventas continúan. Comprueba que el servidor en espera esté encendido y conectado a la red del restaurante.",
      },
    },
  },
  "backup.stream_stopped": {
    en: "The continuous copy is stopped. New changes are not reaching it. Sales continue. {reason:bucket_copy_stop}",
    es: "La copia continua está detenida. Los cambios nuevos no llegan a la ubicación de la copia de seguridad. Las ventas continúan. {reason:bucket_copy_stop}",
    variants: {
      numberedKeyRequired: {
        mode: "replace",
        en: "The continuous copy needs a new backup key. In Backups, open the Recovery pack card and choose “Change the backup key”. If the card offers only “Make a new master key”, choose that instead.",
        es: "La copia continua necesita una nueva clave de las copias. En Copias de seguridad, abre la tarjeta del paquete de recuperación y elige «Cambiar la clave de las copias». Si la tarjeta solo ofrece «Crear una clave maestra nueva», elige esa opción.",
      },
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box is not running, so new changes are not reaching the standby box. Sales continue. {reason:standby_copy_stop}",
        es: "La copia en el servidor en espera no está en marcha, así que los cambios nuevos no llegan al servidor en espera. Las ventas continúan. {reason:standby_copy_stop}",
      },
    },
  },
  "backup.sealed_state_failed": {
    en: "The box could not update the locked copy of its own keys and settings that it keeps with your data. A box rebuilt from your backup location might come back with out-of-date keys and settings, or without them if none were ever saved. {errorCode:sealed_state}",
    es: "El servidor no ha podido actualizar la copia cifrada de sus propias claves y ajustes que guarda junto con tus datos. Un servidor reconstruido desde tu ubicación de la copia de seguridad podría volver con claves y ajustes desactualizados, o sin ellos si nunca se llegaron a guardar. {errorCode:sealed_state}",
  },
  "storage.space_low": {
    en: "The box has {freeBytes:bytes} of disk space left. Everything still works, but if it fills up nothing can be saved. See what is using it on the Box status page.",
    es: "Al servidor le quedan {freeBytes:bytes} de espacio en disco. Todo sigue funcionando, pero si se llena no se podrá guardar nada. Mira qué ocupa espacio en Estado del servidor.",
  },
  "storage.disk_full": {
    en: "The box is out of disk space: nothing can be saved.",
    es: "El servidor no tiene espacio en disco: no se puede guardar nada.",
  },
  "append_only.triggers_restored": {
    en: "A record protection was missing at start and was put back.",
    es: "Faltaba una protección de registros al arrancar y se ha restablecido.",
  },
  "restore.first_start_failed": {
    en: "This box could not finish setting itself up after the restore. Sales continue, but it will not copy to your backup location until it does. Each start tries again, so open Box status and press Restart the box. If this message stays and a continuous copy is set up, check the box's internet connection and your backup location on the Backups page, because that start reads it, then press Restart the box again.",
    es: "Este servidor no ha podido terminar de configurarse después de la restauración. Las ventas continúan, pero no copiará a la ubicación de la copia de seguridad hasta que lo consiga. Cada arranque lo vuelve a intentar, así que abre Estado del servidor y pulsa Reiniciar el servidor. Si el mensaje sigue y hay una copia continua configurada, revisa la conexión a internet del servidor y la ubicación de la copia de seguridad en la página de Copias de seguridad, porque ese arranque la lee, y después vuelve a pulsar Reiniciar el servidor.",
  },
  "chain.verification_failed": {
    en: "When an invoice record was written, Waitron's check of the previous invoice record found a problem. The new record was still written, and sales and sending to the tax agency (AEAT) carry on. Keep the box running and note when this appeared.",
    es: "Al escribir un registro de facturación, la comprobación de Waitron del registro anterior ha encontrado un problema. El registro nuevo se ha escrito igualmente, y las ventas y los envíos a la AEAT continúan. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
  },
  "chain.set_aside_on_reset": {
    en: "The old main box holds invoice records or working hours that differ from this box's, so it was told to set its databases aside when it wipes, instead of deleting them. Keep that box rather than throwing it away. After the wipe, its data can no longer be downloaded from its page.",
    es: "El servidor principal anterior tiene registros de facturación u horas trabajadas que difieren de los de este servidor, así que se le ha indicado que, al borrarse, aparte sus bases de datos en lugar de eliminarlas. Conserva ese servidor en lugar de deshacerte de él. Después del borrado, ya no se pueden descargar sus datos desde su página.",
    variants: {
      recordsMissing: {
        mode: "replace",
        en: "The old main box holds invoice records or working hours that this box does not have, so it was told to set its databases aside when it wipes itself, instead of deleting them. They stay on that box but are no longer used; its local backups are removed. Keep that box rather than throwing it away. After the wipe, its data can no longer be downloaded from its page.",
        es: "El servidor principal anterior tiene registros de facturación u horas trabajadas que este servidor no tiene, así que se le ha indicado que, al borrarse, aparte sus bases de datos en lugar de eliminarlas. Se quedan en ese servidor, pero ya no se usan; sus copias de seguridad locales se eliminan. Conserva ese servidor en lugar de deshacerte de él. Después del borrado, ya no se pueden descargar sus datos desde su página.",
      },
    },
  },
  "clock.degraded": {
    en: "This device's clock has not been checked against a trusted time source for {anchorAgeSeconds} seconds.",
    es: "La hora de este servidor no se ha comprobado con una fuente de hora fiable desde hace {anchorAgeSeconds} segundos.",
  },
  "clock.corrected": {
    en: "The box's clock was set from {person}'s device: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
    es: "El reloj del servidor se puso con la hora del dispositivo de {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
    variants: {
      unverified: {
        mode: "replace",
        en: "The box tried to set its clock but could not confirm the change took. Before: {before:minute}. After: {after:minute} ({direction:clock_step_direction} {stepMs:duration}). Check the box's clock on the Box status page.",
        es: "El servidor intentó poner su reloj, pero no ha podido confirmar que el cambio se aplicara. Antes: {before:minute}. Después: {after:minute} ({direction:clock_step_direction} {stepMs:duration}). Comprueba la hora del servidor en Estado del servidor.",
      },
      byStaff: {
        mode: "replace",
        en: "The box's clock was set from till {device}, confirmed by {person}: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso con la hora de la caja {device}, confirmada por {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
      },
      bySetupAdmin: {
        mode: "replace",
        en: "The box's clock was set from the device showing the setup or restore page, by {person}: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración, por {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
      },
      bySetup: {
        mode: "replace",
        en: "The box's clock was set from the device showing the setup or restore page: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
      },
    },
  },
  "clock.unusable": {
    en: "The box's clock reads {clockAt:minute}, before 28 October 2024, so no sale can be recorded for the tax agency. If the box's time service is running, it puts the clock right by itself once it reaches a time server over the internet. Until then, or if the service is not running, an administrator can usually set it on the Box status page.",
    es: "El servidor marca {clockAt:minute}, antes del 28 de octubre de 2024, así que no se puede registrar ninguna venta en Hacienda. Si el servicio de hora del servidor funciona, corrige la hora solo en cuanto contacta con un servidor de hora por internet. Mientras tanto, o si el servicio no funciona, un administrador normalmente puede ponerla en hora en Estado del servidor.",
  },
  "clock.peer_disagrees": {
    en: "A connected device's clock and this box's clock differ by {differenceMs:duration}. Check the date and time on this box and the connected devices.",
    es: "El reloj de un dispositivo conectado y el reloj de este servidor difieren en {differenceMs:duration}. Comprueba la fecha y la hora de este servidor y de los dispositivos conectados.",
    variants: {
      peer: {
        mode: "replace",
        en: "The spare box's clock and this box's clock differ by {differenceMs:duration}. Check the date and time on both boxes.",
        es: "El reloj del servidor de reserva y el reloj de este servidor difieren en {differenceMs:duration}. Comprueba la fecha y la hora de ambos servidores.",
      },
    },
  },
  "clock.disagrees": {
    en: "{count} devices agree that the time is {deviceAt:minute}, but the box's clock reads {boxAt:minute}. Check the box's date and time on the Box status page.",
    es: "{count} dispositivos coinciden en que marcan {deviceAt:minute}, pero el servidor marca {boxAt:minute}. Comprueba la fecha y la hora del servidor en Estado del servidor.",
  },
  "clock.unconfirmed": {
    en: "{cause:clock_unconfirmed}",
    es: "{cause:clock_unconfirmed}",
    variants: {
      hostSilent: {
        mode: "append",
        en: "{cause:clock_unconfirmed_host_silent}",
        es: "{cause:clock_unconfirmed_host_silent}",
      },
    },
  },
  "sif.identity_change_blocked": {
    en: "The box could not open its new fiscal installation for the new software producer, so it is not taking payments. It keeps trying. If this stays, open Box status and press Restart the box.",
    es: "El servidor no ha podido abrir su nueva instalación fiscal para el productor del software nuevo, así que no acepta cobros. Lo sigue intentando. Si sigue así, abre Estado del servidor y pulsa Reiniciar el servidor.",
  },
  "clock.sync_off": {
    en: "{reason:clock_sync_off}",
    es: "{reason:clock_sync_off}",
  },
  "clock.jump_detected": {
    en: "This device's clock went backwards: it changed by {wallClockDeltaSeconds} seconds. Check its date and time.",
    es: "La hora de este servidor ha retrocedido: ha cambiado {wallClockDeltaSeconds} segundos. Revisa su fecha y hora.",
  },
  "fiscal.registro_rechazado": {
    en: "The tax agency (AEAT) rejected an invoice record: {mensaje} (code {codigo}). The record and AEAT's answer are on Fiscal filing. Waitron keeps sending later records unless AEAT refuses several in a row with the same code, other than a date in the future.",
    es: "La AEAT ha rechazado un registro de facturación: {mensaje} (código {codigo}). El registro y la respuesta de la AEAT están en Remisión a la AEAT. Waitron sigue enviando los registros posteriores salvo que la AEAT rechace varios seguidos con el mismo código, que no sea por una fecha futura.",
  },
  "fiscal.aceptado_con_errores": {
    en: "The tax agency (AEAT) accepted an invoice record but reported a problem: {mensaje} (code {codigo}).",
    es: "La AEAT ha aceptado un registro de facturación, pero ha indicado un problema: {mensaje} (código {codigo}).",
  },
  "fiscal.estado_desconocido": {
    en: "The tax agency (AEAT) answered for an invoice record without a status Waitron recognises, said it already holds a record for this invoice and Waitron could not confirm it is this one, or gave no answer Waitron could be sure belongs to this record, so it is not known whether AEAT kept it. Waitron will send it again unless an earlier record on its chain is on hold. AEAT's message, if any: {mensaje} (code {codigo}).",
    es: "La AEAT ha respondido sobre un registro de facturación sin un estado que Waitron reconozca, ha dicho que ya tiene un registro para esta factura y Waitron no ha podido confirmar que sea este, o no ha dado ninguna respuesta que Waitron pueda asegurar que corresponde a este registro, así que no se sabe si la AEAT lo ha guardado. Waitron lo volverá a enviar salvo que esté en espera un registro anterior de su cadena. Mensaje de la AEAT, si lo hay: {mensaje} (código {codigo}).",
  },
  "fiscal.respuesta_descuadrada": {
    en: "The tax agency (AEAT) answered a submission with a different number of lines than the invoice records Waitron sent, so Waitron applied none of them and put each record back to be sent again, except any already on hold, which stayed on hold. The records sent and AEAT's lines are on Fiscal filing.",
    es: "La AEAT ha respondido a un envío con un número de líneas distinto del de registros de facturación que Waitron envió, así que Waitron no ha aplicado ninguna y ha vuelto a dejar cada registro pendiente de enviar, salvo los que ya estaban detenidos, que siguen detenidos. Los registros enviados y las líneas de la AEAT están en Remisión a la AEAT.",
  },
  "fiscal.duplicado_anulado": {
    en: "The tax agency (AEAT) already holds this invoice record as cancelled. The record and AEAT's answer are on Fiscal filing.",
    es: "La AEAT ya tiene este registro de facturación como anulado. El registro y la respuesta de la AEAT están en Remisión a la AEAT.",
  },
  "fiscal.anulacion_retenida": {
    en: "A cancellation was not sent because the tax agency (AEAT) refused the original invoice. The cancellation is on Fiscal filing, and Waitron keeps sending later records.",
    es: "No se ha enviado una anulación porque la AEAT rechazó la factura original. La anulación está en Remisión a la AEAT y Waitron sigue enviando los registros posteriores.",
  },
  "fiscal.huella_divergente": {
    en: "An invoice record's fingerprint does not match the copy the tax agency (AEAT) holds. The record and AEAT's answer are on Fiscal filing.",
    es: "La huella de un registro de facturación no coincide con la copia de la AEAT. El registro y la respuesta de la AEAT están en Remisión a la AEAT.",
  },
  "fiscal.environment_mismatch": {
    en: "An invoice record was made for the tax agency's {recordEnvironment} service, but this box sends to {hostEnvironment}. That record and the later ones on its chain are kept on this box and not sent; sales carry on. Keep the box running and note when this appeared.",
    es: "Un registro de facturación se creó para el servicio de {recordEnvironment} de la AEAT, pero este servidor envía a {hostEnvironment}. Ese registro y los posteriores de su cadena se guardan en este servidor y no se envían; las ventas continúan. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
  },
  "fiscal.environment_unknown": {
    en: "An invoice record does not say which tax agency service it was made for. That record and the later ones on its chain are kept on this box and not sent; sales carry on. Keep the box running and note when this appeared.",
    es: "Un registro de facturación no indica para qué servicio de la AEAT se creó. Ese registro y los posteriores de su cadena se guardan en este servidor y no se envían; las ventas continúan. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
  },
  "fiscal.record_totals_disagree": {
    en: "An invoice's totals do not match its tax lines. The tax agency accepts it, but check that sale's prices. The invoice is on Fiscal filing.",
    es: "Los totales de una factura no coinciden con sus líneas de impuestos. La AEAT la acepta, pero revisa los precios de esa venta. La factura está en Remisión a la AEAT.",
  },
  "fiscal.fingerprint_mismatch": {
    en: "Invoice action refused: fingerprint check failed.",
    es: "Operación de factura rechazada: ha fallado la comprobación de la huella.",
  },
  "fiscal.record_already_corrected": {
    en: "This invoice record already has a correction. Review that correction before submitting another.",
    es: "Este registro de facturación ya tiene una subsanación. Revísala antes de enviar otra.",
  },
  "fiscal.remedy_invalid": {
    en: "The correction was refused because its invoice reference or correction flag is invalid. Check the selected invoice and correction details.",
    es: "La subsanación se ha rechazado porque la referencia de la factura o la marca de subsanación no es válida. Comprueba la factura seleccionada y los datos de la subsanación.",
  },
  "fiscal.record_flagged": {
    en: "An invoice record has something the tax agency (AEAT) accepts, though it may point it out. It is sent to AEAT like any other record; the invoice and the fields involved are on Fiscal filing.",
    es: "Un registro de facturación tiene algo que la AEAT acepta, aunque puede señalarlo. Se envía a la AEAT como cualquier otro; la factura y los campos afectados están en Remisión a la AEAT.",
  },
  "fiscal.reconcile_no_trace": {
    en: "Invoice {numSerieFactura} was sent, but the tax agency (AEAT) has no record of it. Waitron has already queued it to be sent once more, so it will not send it again by itself; it asks AEAT about it again every day. Keep the box running and note when this appeared.",
    es: "La factura {numSerieFactura} se envió, pero la AEAT no tiene constancia de ella. Waitron ya la ha vuelto a poner en cola para enviarla una vez más, así que no la volverá a enviar por su cuenta; cada día vuelve a consultarla a la AEAT. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
  },
  "fiscal.reconcile_drift_errores": {
    en: "The tax agency (AEAT) now lists invoice {numSerieFactura} as accepted with errors, though it was recorded here as accepted. Waitron has updated its own record to match.",
    es: "La AEAT indica ahora que la factura {numSerieFactura} se aceptó con errores, aunque aquí constaba como aceptada. Waitron ha actualizado su registro para que coincida.",
  },
  "fiscal.reconcile_drift_anulada": {
    en: "The tax agency (AEAT) lists invoice {numSerieFactura} as cancelled, but it was not voided here. Waitron leaves its own record of the invoice as it is and asks AEAT about it again every day. Keep the box running and note when this appeared.",
    es: "La AEAT indica que la factura {numSerieFactura} está anulada, pero aquí no se anuló. Waitron deja su propio registro de la factura tal como está y cada día vuelve a consultarla a la AEAT. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
  },
  "fiscal.submission_delayed": {
    en: "{count} fiscal record(s) have been waiting {hours}h to reach the tax agency. If this persists, check that the fiscal certificate is valid.",
    es: "{count} registro(s) fiscal(es) llevan {hours} h esperando para llegar a la Agencia Tributaria. Si continúa, comprueba que el certificado fiscal sea válido.",
  },
  "fiscal.submission_stopped": {
    en: "{count} fiscal record(s) have stopped submitting and need attention.",
    es: "{count} registro(s) fiscal(es) han detenido su envío y requieren atención.",
  },
  "fiscal.filing_cases_open": {
    en: "{count} fiscal record(s) need someone to decide what to do. They are on Fiscal filing, with any answer from AEAT.",
    es: "{count} registro(s) fiscal(es) necesitan que alguien decida qué hacer. Están en Remisión a la AEAT, con la respuesta de la AEAT si la hay.",
  },
  "fiscal.refusals_repeated": {
    en: "AEAT rejected {count} fiscal records in a row with code {codigo}. Waitron retries the first eligible stopped record hourly. An accept or a different refusal can restart sending. The records and AEAT's answers are on Fiscal filing.",
    es: "La AEAT ha rechazado {count} registros fiscales seguidos con el código {codigo}. Waitron reintenta cada hora el primer registro detenido que puede enviar. Una aceptación o un rechazo distinto puede reanudar el envío. Los registros y las respuestas de la AEAT están en Remisión a la AEAT.",
  },
  "fiscal.awaiting_certificate": {
    en: "Fiscal records are waiting because no AEAT certificate is installed. Install it in Venue settings.",
    es: "Hay registros fiscales en espera porque no hay ningún certificado de la AEAT instalado. Instálalo en Ajustes del local.",
  },
  "fiscal.certificate_expiring": {
    en: "The AEAT certificate expires on {date:date}, in {days} day(s). Install the new one in Venue settings before then, or fiscal records will wait.",
    es: "El certificado de la AEAT caduca el {date:date}, dentro de {days} día(s). Instala el nuevo en Ajustes del local antes de esa fecha o los registros fiscales quedarán en espera.",
  },
  "fiscal.certificate_not_accepted": {
    en: "AEAT did not accept the installed AEAT certificate on {date:date}. Sales continue, but fiscal records wait. Install a new one in Venue settings.",
    es: "La AEAT no aceptó el certificado de la AEAT instalado el {date:date}. Las ventas continúan, pero los registros fiscales esperan. Instala uno nuevo en Ajustes del local.",
  },
  "fiscal.certificate_expired": {
    en: "The AEAT certificate expired on {date:date}. Sales continue, but fiscal records wait until you install a new one in Venue settings.",
    es: "El certificado de la AEAT caducó el {date:date}. Las ventas continúan, pero los registros fiscales esperan hasta que instales uno nuevo en Ajustes del local.",
  },
  "payment.capture_mismatch": {
    en: "The card amount differs. Check the charge in the card provider's dashboard.",
    es: "El importe de la tarjeta no coincide. Comprueba el cobro en el panel del proveedor de pagos.",
    items: {
      param: "payments",
      en: "Order {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron requested {requestedAmount:money}; the card provider reported {reportedAmount:money}.",
      es: "Pedido {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron solicitó {requestedAmount:money}; el proveedor de pagos indicó {reportedAmount:money}.",
    },
  },
  "payment.affiliate_rejected": {
    en: "SumUp rejected Waitron's partner key for payment {paymentRef}. Waitron retried without it. Check the payment in SumUp's dashboard before charging again.",
    es: "SumUp rechazó la clave de socio de Waitron para el pago {paymentRef}. Waitron volvió a intentarlo sin ella. Comprueba el pago en el panel de SumUp antes de volver a cobrar.",
  },
  "payment.pending_outcome_unactionable": {
    en: `Check card payment {paymentRef} and any refunds in the provider's own dashboard before charging again. If it is listed on Check card payments in Sales and tax, review it there.${MORE_EN}`,
    es: `Comprueba el pago con tarjeta {paymentRef} y sus devoluciones en el panel del proveedor antes de volver a cobrar. Si aparece en Comprobar pagos con tarjeta, en Ventas e impuestos, revísalo allí.${MORE_ES}`,
  },
  "payment.bill_settle_failed": {
    en: `A card payment of {amount:money} towards a bill was charged, but Waitron could not record it or issue the bill's invoice. Until it is recorded, the bill cannot be invoiced and what it charges cannot be changed. Waitron tries again by itself; to try now, open Check card payments in Sales and tax and, under Bill payments and refunds awaiting a card provider, press Check with provider. If recording keeps failing, this is a fault in Waitron or this box. Keep the order and payment details. Do not charge the card again.${MORE_EN}`,
    es: `Se cobró con tarjeta un pago de {amount:money} a cuenta de una cuenta, pero Waitron no ha podido registrarlo ni emitir la factura de la cuenta. Hasta que se registre, la cuenta no se puede facturar y no se puede cambiar su importe. Waitron lo vuelve a intentar por sí solo; para intentarlo ya, abre Comprobar pagos con tarjeta en Ventas e impuestos y, en Pagos de cuentas y devoluciones pendientes del proveedor de tarjetas, pulsa Consultar al proveedor. Si el registro sigue fallando, es un fallo de Waitron o de este servidor. Conserva los datos del pedido y del cobro. No vuelvas a cobrar la tarjeta.${MORE_ES}`,
  },
  "payment.tender_refund_unresolved": {
    en: `A card refund of {amount:money} has been waiting for over an hour for the card provider to show what happened. Check the refund in the provider's own dashboard, and record the outcome it confirms. The original invoice is unchanged.${MORE_EN}`,
    es: `Una devolución de {amount:money} lleva más de una hora esperando a que el proveedor de pagos muestre qué pasó. Comprueba la devolución en el panel del proveedor y registra el resultado que confirme. La factura original no cambia.${MORE_ES}`,
  },
  "payment.tender_refund_outcome_conflict": {
    en: `The card provider's evidence for a refund of {amount:money} conflicts with a refund already recorded here. Check the payment and refund in the provider's own dashboard before resolving it.${MORE_EN}`,
    es: `La información del proveedor sobre una devolución de {amount:money} contradice una devolución ya registrada aquí. Comprueba el pago y la devolución en el panel del proveedor antes de resolverla.${MORE_ES}`,
  },
  "payment.refund_outcome_conflict": {
    en: `The card provider shows a refund of {amount:money} as made, which Waitron had already recorded as not made. Waitron has changed nothing: the money went back to the payer, so check the bill's payments against the provider's own dashboard.${MORE_EN}`,
    es: `El proveedor de pagos muestra como hecha una devolución de {amount:money} que Waitron ya había registrado como no hecha. Waitron no ha cambiado nada: el dinero se devolvió al cliente, así que revisa los pagos de la cuenta en el panel del proveedor.${MORE_ES}`,
  },
  "payment.refund_unresolved": {
    en: `A card refund of {amount:money} has been waiting for over an hour for the card provider to show what happened. Until then its bill cannot take payments or be invoiced, and what it charges cannot be changed. Check the refund in the provider's own dashboard, and record the outcome it confirms.${MORE_EN}`,
    es: `Una devolución con tarjeta de {amount:money} lleva más de una hora esperando a que el proveedor de pagos muestre qué pasó. Hasta entonces, su cuenta no admite cobros ni se puede facturar, y no se puede cambiar su importe. Comprueba la devolución en el panel del proveedor y registra el resultado que confirme.${MORE_ES}`,
  },
  "payment.reconcile_unsettled": {
    en: `A check found {count} card payments not confirmed in the card provider's records.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta que no constan en los registros del proveedor.${MORE_ES}${NOT_FIXED_ES}`,
  },
  "payment.reconcile_lost_settlement": {
    en: `A check found {count} payments the card provider says were paid, but that never finished here. Check those orders.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos que el proveedor de pagos indica como cobrados, pero que aquí no se completaron. Revisa esos pedidos.${MORE_ES}${NOT_FIXED_ES}`,
  },
  "payment.reconcile_orphan": {
    en: `A check found {count} card payments taken for orders that were already closed or abandoned. Some may not be refunded automatically; check each payment.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta de pedidos ya cerrados o abandonados. Algunos pueden no devolverse automáticamente; revisa cada pago.${MORE_ES}${NOT_FIXED_ES}`,
  },
  "payment.reconcile_missing_local": {
    en: `A check found {count} payments reported by the card provider with no matching completed payment here.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos indicados por el proveedor sin un pago completado correspondiente aquí.${MORE_ES}${NOT_FIXED_ES}`,
  },
  "payment.reconcile_drift": {
    en: `A check found {count} card payments with a different amount in the card provider's records than recorded here.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta con un importe distinto en los registros del proveedor y aquí.${MORE_ES}${NOT_FIXED_ES}`,
  },
  "payment.reconcile_held": {
    one: {
      param: "count",
      en: "1 card payment for a closed order has a different amount in the card provider's records than recorded here. Waitron will not refund it. Record what was done on Check card payments in Sales and tax.",
      es: "1 pago con tarjeta de un pedido cerrado tiene un importe distinto en los registros del proveedor y aquí. Waitron no lo devolverá. Registra qué se hizo en Comprobar pagos con tarjeta, en Ventas e impuestos.",
    },
    en: "{count} card payments for closed orders have a different amount in the card provider's records than recorded here. Waitron will not refund them. Record what was done with each on Check card payments in Sales and tax.",
    es: "{count} pagos con tarjeta de pedidos cerrados tienen un importe distinto en los registros del proveedor y aquí. Waitron no los devolverá. Registra qué se hizo con cada uno en Comprobar pagos con tarjeta, en Ventas e impuestos.",
  },
  "payment.reconcile_remediation_failed": {
    en: `Automatic refunds failed for {count} card payments. Waitron will not try them again; refund them in the card provider's own dashboard.${MORE_EN}`,
    es: `Las devoluciones automáticas han fallado en {count} pagos con tarjeta. Waitron no las volverá a intentar; devuélvelos desde el panel del proveedor.${MORE_ES}`,
  },
  "invoice_correction.unfinished": {
    en: `{moneyBack:money} was refunded to a customer over an hour ago, but that refund is not finished, so its corrective receipt has not been issued. On a till, open Find a bill, tap the refunds strip at the top and choose it: refund the rest, or press Stop here or Finish. If none of these can be pressed, follow what it says, then press Check again there.${MORE_EN}`,
    es: `Hace más de una hora se devolvieron {moneyBack:money} a un cliente, pero esa devolución no está terminada, así que no se ha emitido su ticket rectificativo. En una caja, abre Buscar cuenta, toca la franja de devoluciones de arriba y elígela: devuelve el resto, o pulsa Parar aquí o Terminar. Si no se puede pulsar ninguna de estas opciones, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
    variants: {
      fullInvoice: {
        mode: "replace",
        en: `{moneyBack:money} was refunded to a customer over an hour ago, but that refund is not finished, so its corrective invoice has not been issued. On a till, open Find a bill, tap the refunds strip at the top and choose it: refund the rest, or press Stop here or Finish. If none of these can be pressed, follow what it says, then press Check again there.${MORE_EN}`,
        es: `Hace más de una hora se devolvieron {moneyBack:money} a un cliente, pero esa devolución no está terminada, así que no se ha emitido su factura rectificativa. En una caja, abre Buscar cuenta, toca la franja de devoluciones de arriba y elígela: devuelve el resto, o pulsa Parar aquí o Terminar. Si no se puede pulsar ninguna de estas opciones, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
      },
    },
  },
  "invoice_correction.filing_refused": {
    en: `{moneyBack:money} was refunded to a customer, but its corrective receipt could not be issued. Do not refund it again. On a till, open Find a bill, tap the refunds strip at the top and choose it. If it offers Finish, press it. If not, follow what it says, then press Check again there.${MORE_EN}`,
    es: `Se devolvieron {moneyBack:money} a un cliente, pero no se ha podido emitir su ticket rectificativo. No vuelvas a devolver el dinero. En una caja, abre Buscar cuenta, toca la franja de devoluciones de arriba y elígela. Si ofrece Terminar, púlsalo. Si no, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
    variants: {
      fullInvoice: {
        mode: "replace",
        en: `{moneyBack:money} was refunded to a customer, but its corrective invoice could not be issued. Do not refund it again. On a till, open Find a bill, tap the refunds strip at the top and choose it. If it offers Finish, press it. If not, follow what it says, then press Check again there.${MORE_EN}`,
        es: `Se devolvieron {moneyBack:money} a un cliente, pero no se ha podido emitir su factura rectificativa. No vuelvas a devolver el dinero. En una caja, abre Buscar cuenta, toca la franja de devoluciones de arriba y elígela. Si ofrece Terminar, púlsalo. Si no, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
      },
    },
  },
  "route.dish_not_sent": {
    en: "Paid order {orderNumber} has dishes no prep station could take: {dishes}. They were not sent to the station. Tell the staff preparing these dishes directly, and check the Prep stations page: a closed station with no replacement, or no active default station, leaves a dish nowhere to go.",
    es: "El pedido pagado {orderNumber} tiene platos que ninguna estación de preparación podía recibir: {dishes}. No se han enviado a la estación. Avisa directamente al personal que prepara estos platos y revisa la página de Estaciones de preparación: una estación cerrada sin sustituta, o ninguna estación predeterminada activa, deja un plato sin destino.",
    variants: {
      allergyUnanswered: {
        mode: "replace",
        en: "The dishes on paid order {orderNumber} were held because the table's allergy question was unanswered: {dishes}. Check with the guests about allergies, then tell the prep staff about the dishes and any allergies in person.",
        es: "Los platos del pedido pagado {orderNumber} quedaron pendientes porque faltaba responder a la pregunta sobre alergias de la mesa: {dishes}. Consulta con los clientes si tienen alergias y avisa en persona al personal de preparación sobre los platos y las alergias.",
      },
    },
  },
  "route.released_at_closed_station": {
    en: "Order {orderNumber}: {dishes} went to {station}, which is closed or disabled, and the prep station rules sent them nowhere else. If nobody is making them there, move them to another station from the till (Move to station…), or open {station} for today on the Prep stations page. Dishes left at a closed station later do not add to this alert while it is open, so there may be more.",
    es: "Pedido {orderNumber}: {dishes} se enviaron a {station}, que está cerrada o deshabilitada, y las reglas de las estaciones de preparación no los enviaron a ningún otro sitio. Si nadie los está preparando allí, pásalos a otra estación desde el TPV (Cambiar de estación…) o abre {station} por hoy en la página de Estaciones de preparación. Los platos que queden más tarde en una estación cerrada no se añaden a esta alerta mientras esté abierta, así que puede haber más.",
  },
  "route.waiting_at_closed_station": {
    en: "Order {orderNumber}: {dishes} are waiting for the pass at {station}, which is closed or disabled, and the prep station rules sent them nowhere else. Before the pass fires them, move the dishes to another station from the till (Move to station…), or open {station} for today on the Prep stations page. Sides that go with a dish cannot be moved: the pass's Fire sends them to {station}. Dishes left at a closed station later do not add to this alert while it is open, so there may be more.",
    es: "Pedido {orderNumber}: {dishes} están esperando al pase en {station}, que está cerrada o deshabilitada, y las reglas de las estaciones de preparación no los enviaron a ningún otro sitio. Antes de que el pase los marche, pasa los platos a otra estación desde el TPV (Cambiar de estación…) o abre {station} por hoy en la página de Estaciones de preparación. Las guarniciones que acompañan a un plato no se pueden mover: al marcharlas, el pase las envía a {station}. Los platos que queden más tarde en una estación cerrada no se añaden a esta alerta mientras esté abierta, así que puede haber más.",
  },
  "agent.silent": {
    en: "Print agent “{agent}” has gone quiet — it has not checked in for several minutes. Printing may be affected.",
    es: "El agente de impresión «{agent}» está en silencio: lleva varios minutos sin dar señales. La impresión puede verse afectada.",
    "ca-ES":
      "Fa uns minuts que l’agent d’impressió «{agent}» no es comunica amb Waitron. Pot afectar la impressió.",
  },
  "bill.refund_due_issued": {
    en: "{table}'s {billLabel:bill_label} was overpaid by {amount:money}. Its receipt was issued when the day closed.",
    es: "Se pagaron {amount:money} de más en la {billLabel:bill_label} de {table}. Su ticket se emitió al cerrar el día.",
  },
  "bill.refund_due_open": {
    en: "{table}'s {billLabel:bill_label} was overpaid by {amount:money}.",
    es: "Se pagaron {amount:money} de más en la {billLabel:bill_label} de {table}.",
  },
  "drawer.close_overdue": {
    en: "The drawer “{drawer}” needs a close. Choose Close drawer on its till.",
    es: "Falta cerrar el cajón «{drawer}». Elige Cerrar cajón en su TPV.",
  },
  "drawer.close_overdue_unassigned": {
    en: "The drawer “{drawer}” needs a close. In Devices, assign it to a till so staff can close it.",
    es: "Falta cerrar el cajón «{drawer}». En Dispositivos, asígnalo a un TPV para que el personal pueda cerrarlo.",
  },
  "printer.jobs_waiting": {
    en: "{count} print job(s) are stuck at “{printer}”. Check the printer on the Printers page.",
    es: "{count} trabajo(s) de impresión atascado(s) en «{printer}». Revisa la impresora en la página de Impresoras.",
    "ca-ES": "Treballs d’impressió encallats a «{printer}»: {count}.",
  },
  "invoice_delivery.failed": {
    en: "Full invoice {invoice} has not reached its customer: the last attempt to send or print it failed. Send it again from the order, on the till or on the Orders page.",
    es: "La factura completa {invoice} no ha llegado a su cliente: el último intento de enviarla o imprimirla ha fallado. Vuelve a enviarla desde el pedido, en el TPV o en la página de Pedidos.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Corrective invoice {invoice} has not reached its customer: the last attempt to send or print it failed. On a till, open it in Find a bill to print it or send it by email.",
        es: "La factura rectificativa {invoice} no ha llegado a su cliente: el último intento de enviarla o imprimirla ha fallado. En un TPV, ábrela en Buscar cuenta para imprimirla o enviarla por correo electrónico.",
      },
    },
  },
  "invoice_delivery.uncertain": {
    en: "Full invoice {invoice} may not have reached its customer. Check before sending it again.",
    es: "Puede que la factura completa {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Corrective invoice {invoice} may not have reached its customer. Check before sending it again.",
        es: "Puede que la factura rectificativa {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
      },
    },
  },
  "invoice_delivery.office_printer_unclaimed": {
    en: "Full invoice {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
    es: "La factura completa {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Corrective invoice {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
        es: "La factura rectificativa {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
      },
    },
  },
  "invoice_delivery.held": {
    en: "Full invoice {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
    es: "La factura completa {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Corrective invoice {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
        es: "La factura rectificativa {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
      },
    },
  },
  "invoice_delivery.uncertain_held": {
    en: "Full invoice {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it. Check the printer first. If it did not print, check that the customer does not already have it before sending it again from the order, on the till or on the Orders page.",
    es: "Puede que la factura completa {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro. Comprueba primero la impresora. Si no se ha imprimido, comprueba que el cliente no la tenga ya antes de volver a enviarla desde el pedido, en el TPV o en la página de Pedidos.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Corrective invoice {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it. Check the printer first. If it did not print, check that the customer does not already have it before sending it again from Find a bill on a till.",
        es: "Puede que la factura rectificativa {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro. Comprueba primero la impresora. Si no se ha imprimido, comprueba que el cliente no la tenga ya antes de volver a enviarla desde Buscar cuenta en un TPV.",
      },
    },
  },
  "invoice_delivery.queued_behind_hold": {
    en: "Full invoice {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open the order on the till.",
    es: "La factura completa {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, abre el pedido en el TPV.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Corrective invoice {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Find a bill on a till.",
        es: "La factura rectificativa {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Buscar cuenta en un TPV.",
      },
    },
  },
  "device.battery_low": {
    en: "Device “{device}” battery is low ({percent}%). Charge it.",
    es: "La batería del dispositivo «{device}» está baja ({percent} %). Cárgalo.",
    "ca-ES": "Queda poca bateria al dispositiu «{device}» ({percent}\u00a0%). Carrega’l.",
  },
  "reader.battery_low": {
    en: "Card reader “{reader}” battery is low ({percent}%). Charge it to avoid interruptions at the till.",
    es: "La batería del lector de tarjetas «{reader}» está baja ({percent} %). Cárgalo para evitar interrupciones en la caja.",
  },
  "reader.status_unavailable": {
    en: "Waitron could not check card reader “{reader}”. Check it on the Payments page.",
    es: "Waitron no ha podido comprobar el lector de tarjetas «{reader}». Revísalo en la página de Pagos.",
  },
  "reader.offline": { en: "“{reader}” is offline.", es: "«{reader}» está sin conexión." },
  "content.suggestions_ready": {
    en: "Translations ready: {count:count} suggestions are waiting for review.",
    es: "Traducciones listas: {count:count} sugerencias pendientes de revisar.",
  },
  "content.suggestions_ready_partly": {
    en: "Translations ready: {count:count} suggestions are waiting for review. {failed:count} couldn't be done this time.",
    es: "Traducciones listas: {count:count} sugerencias pendientes de revisar. {failed:count} no se han podido hacer esta vez.",
  },
};

export const ALERT_WORDS: Readonly<
  Record<
    string,
    {
      readonly words: Readonly<Record<string, { readonly en: string; readonly es: string }>>;
      readonly otherwise: { readonly en: string; readonly es: string };
    }
  >
> = {
  bill_label: {
    words: {
      named: { en: 'bill "{billName}"', es: "cuenta «{billName}»" },
      numbered: { en: 'bill "Bill {billNumber}"', es: "cuenta «Cuenta {billNumber}»" },
    },
    otherwise: { en: "bill", es: "cuenta" },
  },
  bucket_copy_refusal: {
    words: {
      pointer_changed: {
        en: "Another box may be writing this venue's copy to the same backup location. Use “Change backup location” in Backups only if you know this box is serving the venue.",
        es: "Puede que otro servidor esté guardando la copia de este local en la misma ubicación de la copia de seguridad. Usa «Cambiar la ubicación de la copia de seguridad» en Copias de seguridad solo si sabes que este servidor atiende al local.",
      },
      pointer_newer_term: {
        en: `${COPY_NEWER_CLAIM.en} Choose a new folder under “Change backup location” only if you know this box is serving the venue.`,
        es: `${COPY_NEWER_CLAIM.es} Elige una carpeta nueva en «Cambiar la ubicación de la copia de seguridad» solo si sabes que este servidor atiende al local.`,
      },
    },
    otherwise: { en: "Open Diagnostics to see why.", es: "Abre Diagnóstico para ver el motivo." },
  },
  standby_copy_refusal: {
    words: {
      pointer_changed: {
        en: "Another box may be writing the copy to the standby. Leave “Restart the box” alone until you know this box is serving the venue. It starts a new copy attempt.",
        es: "Puede que otro servidor esté copiando los datos al servidor en espera. Evita «Reiniciar el servidor» hasta saber que este servidor atiende al local. Esa opción hace que vuelva a intentar la copia.",
      },
      pointer_newer_term: COPY_NEWER_CLAIM,
    },
    otherwise: { en: "Open Diagnostics to see why.", es: "Abre Diagnóstico para ver el motivo." },
  },
  bucket_copy_settings: {
    words: {
      folder_in_use: {
        en: "This folder in your backup location holds a copy Waitron cannot use. Choose an unused folder under “Change backup location”.",
        es: "Esta carpeta de la ubicación de la copia de seguridad contiene una copia que Waitron no puede usar. Elige una carpeta sin usar en «Cambiar la ubicación de la copia de seguridad».",
      },
    },
    otherwise: {
      en: "The continuous copy has not started because its settings could not be used safely. In Backups, Change backup location lets you edit them. Test checks your backup location without saving settings; Save and turn on applies them; Cancel keeps the saved settings. This form cannot diagnose faults in the box's own configuration.",
      es: "La copia continua no se ha iniciado porque no se han podido usar sus ajustes de forma segura. En Copias de seguridad, Cambiar la ubicación de la copia de seguridad permite editarlos. Probar comprueba la ubicación de la copia de seguridad sin guardar ajustes; Guardar y activar los aplica; Cancelar conserva los ajustes guardados. Este formulario no puede diagnosticar fallos de configuración del propio servidor.",
    },
  },
  bucket_copy_stop: {
    words: {
      supervisor_failed: COPY_FAILED,
      start_failed: COPY_FAILED,
      litestream_unavailable: {
        en: `${COPY_PROGRAM.en} Choose “Start the copy again”. If it stops again, open Diagnostics.`,
        es: `${COPY_PROGRAM.es} Elige «Volver a iniciar la copia». Si vuelve a detenerse, abre Diagnóstico.`,
      },
      reseal_required: {
        en: `${COPY_RECOVERY_DATA.en} Choose “Start the copy again” to check again. If it stops again, open Diagnostics.`,
        es: `${COPY_RECOVERY_DATA.es} Elige «Volver a iniciar la copia» para volver a comprobarlos. Si vuelve a detenerse, abre Diagnóstico.`,
      },
      no_membership: COPY_NO_MEMBERSHIP,
      pointer_missing: {
        en: `${COPY_MARKER_MISSING.en} Try “Start the copy again”. If it stops again, open Diagnostics.`,
        es: `${COPY_MARKER_MISSING.es} Prueba «Volver a iniciar la copia». Si vuelve a detenerse, abre Diagnóstico.`,
      },
    },
    otherwise: COPY_DIAGNOSTICS,
  },
  standby_copy_stop: {
    words: {
      start_failed: COPY_RETRY_STANDBY,
      supervisor_failed: COPY_RETRY_STANDBY,
      litestream_unavailable: {
        en: `${COPY_PROGRAM.en} ${COPY_RETRY_STANDBY.en}`,
        es: `${COPY_PROGRAM.es} ${COPY_RETRY_STANDBY.es}`,
      },
      no_membership: COPY_NO_MEMBERSHIP,
      reseal_required: {
        en: `${COPY_RECOVERY_DATA.en} ${COPY_RETRY_STANDBY.en}`,
        es: `${COPY_RECOVERY_DATA.es} ${COPY_RETRY_STANDBY.es}`,
      },
      pointer_missing: {
        en: `${COPY_MARKER_MISSING.en} ${COPY_RETRY_STANDBY.en}`,
        es: `${COPY_MARKER_MISSING.es} ${COPY_RETRY_STANDBY.es}`,
      },
    },
    otherwise: COPY_DIAGNOSTICS,
  },
  spare_copy_phase: {
    words: {
      upload: {
        en: "changes wait to be sent to the spare",
        es: "hay cambios pendientes de enviar al servidor de reserva",
      },
      apply: {
        en: "received changes wait to be applied",
        es: "hay cambios recibidos pendientes de aplicar",
      },
    },
    otherwise: { en: "the copy is pending", es: "la copia está pendiente" },
  },
  job_name: {
    words: {
      "fiscal.drain": {
        en: "sending invoices to the tax agency",
        es: "el envío de facturas a la Agencia Tributaria",
      },
      "payments.reconcile": {
        en: "checking card provider records",
        es: "la comprobación de los registros del proveedor de pagos",
      },
      "card.follow_up": {
        en: "following up card payments and refunds",
        es: "el seguimiento de pagos y devoluciones con tarjeta",
      },
      "attendance.end_of_day": {
        en: "closing staff working days",
        es: "el cierre de las jornadas del personal",
      },
      "mail.send": { en: "sending emails", es: "el envío de correos" },
      "fiscal.certificate_reminders": {
        en: "reminders about the tax certificate",
        es: "los avisos sobre el certificado digital",
      },
      "box.alert_mail": {
        en: "alert emails to managers",
        es: "los correos de aviso a los responsables",
      },
      "box.name_tag": {
        en: "updating the venue name on the disk",
        es: "la actualización del nombre del local en el disco",
      },
      "menu.activation": {
        en: "putting scheduled menus live",
        es: "la publicación de las cartas programadas",
      },
      "receipt.owed": {
        en: "retrying receipts that did not print",
        es: "el reintento de los tickets que no se imprimieron",
      },
      "bills.close_of_day": {
        en: "issuing the receipts of bills left open at the end of the business day",
        es: "la emisión de los tickets de las cuentas abiertas al terminar el día de trabajo",
      },
      "fiscal.tamper_watch": {
        en: "checking the invoice record's protections",
        es: "la comprobación de las protecciones del registro de facturas",
      },
      "clock.watch": {
        en: "checking the box's clock",
        es: "la comprobación del reloj del servidor",
      },
      "storage.free_space": {
        en: "checking disk space",
        es: "la comprobación del espacio en disco",
      },
      "backups.scheduled": { en: "scheduled backups", es: "las copias de seguridad programadas" },
      "backups.sealed_state": {
        en: "saving the box's locked keys with its data",
        es: "el guardado de las claves cifradas del servidor con sus datos",
      },
      "spare.disk_slot": {
        en: "updating the spare box's disk recovery key",
        es: "la actualización de la clave de recuperación del disco del servidor de reserva",
      },
      stream: { en: "the continuous copy", es: "la copia continua" },
      "cloud.connection": {
        en: "the connection to Waitron Cloud",
        es: "la conexión con Waitron Cloud",
      },
      housekeeping: { en: "the daily tidy-up", es: "la limpieza diaria" },
      "cloud.error_reports": {
        en: "sending automatic error reports",
        es: "el envío de informes automáticos de errores",
      },
      "cloud.problem_reports": {
        en: "sending problem reports",
        es: "el envío de informes de problemas",
      },
      "cloud.suggestions": {
        en: "translation suggestions from Waitron Cloud",
        es: "las sugerencias de traducción de Waitron Cloud",
      },
      "demo.printer": { en: "the practice printer", es: "la impresora de prácticas" },
      "fiscal.reconciliation": {
        en: "checking what the tax agency holds",
        es: "la comprobación de lo que tiene la Agencia Tributaria",
      },
      "tax_office.month_zip": {
        en: "preparing invoice downloads",
        es: "la preparación de descargas de facturas",
      },
    },
    otherwise: { en: "one of its background tasks", es: "una de sus tareas de fondo" },
  },
  card_provider: {
    words: { stripe: { en: "Stripe", es: "Stripe" }, sumup: { en: "SumUp", es: "SumUp" } },
    otherwise: { en: "Card provider", es: "Proveedor de pagos" },
  },
  // What an office printer holding a job needs, by the hold code an alert's `hold` param carries
  // (`a4HoldCodes`, `@waitron/db`). The server shows these alerts with `report.view`, which a
  // supervisor holds without `hardware.manage`, so each asks only for something done at the printer.
  printer_hold: {
    words: {
      paper_out: { en: "It is out of paper: load paper.", es: "No tiene papel: carga papel." },
      paper_jam: {
        en: "Paper is jammed in it: clear the jam.",
        es: "Tiene un atasco de papel: retira el papel atascado.",
      },
      cover_open: {
        en: "A cover or door is open: close it.",
        es: "Tiene una tapa o una puerta abierta: ciérrala.",
      },
      tray_missing: {
        en: "A paper tray is missing: put it back.",
        es: "Le falta una bandeja de papel: vuelve a colocarla.",
      },
      ink_or_toner_out: {
        en: "It is out of ink or toner: replace the cartridge.",
        es: "Se ha quedado sin tinta o sin tóner: cambia el cartucho.",
      },
      output_full: {
        en: "Its output tray is full or missing: empty it or put it back.",
        es: "Su bandeja de salida está llena o no está puesta: vacíala o vuelve a colocarla.",
      },
      paused: {
        en: "It is paused: resume it on the printer itself.",
        es: "Está en pausa: reanúdala en la propia impresora.",
      },
      stopped: {
        en: "It has stopped: check the printer for what it needs.",
        es: "Se ha detenido: revisa qué necesita la impresora.",
      },
    },
    otherwise: {
      en: "It is waiting for something: check the printer for what it needs.",
      es: "Está esperando algo: revisa qué necesita la impresora.",
    },
  },
  backup_stop: {
    words: {
      "recovery.state_incomplete": {
        en: "Some of the box's own files that every backup must include are missing. This is a fault in Waitron or this box's disk, or a program other than Waitron removed them.",
        es: "Faltan algunos archivos propios del servidor que toda copia debe incluir. Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron los ha quitado.",
      },
    },
    otherwise: {
      en: "Waitron tries again at the next scheduled backup. If this message stays, this is a fault in Waitron or this box.",
      es: "Waitron lo vuelve a intentar en la próxima copia programada. Si el mensaje sigue, es un fallo de Waitron o de este servidor.",
    },
  },
  sealed_state: {
    words: {
      "storage.disk_full": {
        en: "The box's disk is full. Free space on the Box status page, then press Restart the box there: each start updates the copy again.",
        es: "El disco del servidor está lleno. Libera espacio en Estado del servidor y después pulsa allí Reiniciar el servidor: cada arranque vuelve a actualizar la copia.",
      },
      "recovery.state_incomplete": {
        en: "Sales continue. Some of the box's own files that the copy must include are missing. This is a fault in Waitron or this box's disk, or a program other than Waitron removed them.",
        es: "Las ventas continúan. Faltan algunos archivos propios del servidor que la copia debe incluir. Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron los ha quitado.",
      },
    },
    otherwise: {
      en: "Sales continue. Each start tries again, so open Box status and press Restart the box.",
      es: "Las ventas continúan. Cada arranque lo vuelve a intentar, así que abre Estado del servidor y pulsa Reiniciar el servidor.",
    },
  },
  // Why the box's time service is not keeping its clock right, by the `reason` param of
  // `clock.sync_off`. `unreachable` names no install step: the person reading it has no terminal.
  clock_sync_off: {
    words: {
      off: {
        en: "The box's time service is switched off, so nothing keeps its clock right. Check its date and time on the Box status page.",
        es: "El servicio de hora del servidor está desactivado, así que nada mantiene su reloj en hora. Comprueba su fecha y hora en Estado del servidor.",
      },
      stopped: {
        en: "The box's time service is on but not running, so nothing keeps its clock right. Check its date and time on the Box status page.",
        es: "El servicio de hora del servidor está activado pero no funciona, así que nada mantiene su reloj en hora. Comprueba su fecha y hora en Estado del servidor.",
      },
      unsynchronised: {
        en: "The box's time service has not reached a time server, so its clock may drift. Check that the box can reach the internet and look at its date and time on the Box status page.",
        es: "El servicio de hora del servidor no ha contactado con ningún servidor de hora, así que su reloj puede desviarse. Comprueba que el servidor tiene conexión a internet y revisa su fecha y hora en Estado del servidor.",
      },
      unreachable: {
        en: "This box cannot see or control its time service: the part of the box that does that is not answering. If the box can reach the internet, its time service may still keep the clock right by itself. Check its date and time on the Box status page.",
        es: "Este servidor no puede ver ni controlar su servicio de hora: la parte del servidor que lo hace no responde. Si el servidor tiene conexión a internet, puede que su servicio de hora aún mantenga el reloj en hora por sí solo. Comprueba su fecha y hora en Estado del servidor.",
      },
    },
    otherwise: {
      en: "The box's clock is not being kept right. Check its date and time on the Box status page.",
      es: "El reloj del servidor no se mantiene en hora. Comprueba su fecha y hora en Estado del servidor.",
    },
  },
  clock_unconfirmed: {
    words: {
      clock_jumped: {
        en: "The box's clock jumped and it cannot check the time over the internet, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time ({agreed} of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet. You can confirm or correct the date and time now on the Box status page; staff can use “Check the time” on a till.",
        es: "El reloj del servidor ha saltado y no puede comprobar la hora por internet, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora ({agreed} de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet. Puedes confirmar o corregir la fecha y la hora ahora en Estado del servidor; el personal puede usar «Comprobar la hora» en una caja.",
      },
      future_date_refused: {
        en: "The tax agency refused a sale dated {refusedOn:date} because that date was in the future when it was sent, so the box has stopped taking payments until its time is checked. Confirm or correct the date and time on the Box status page; staff can use “Check the time” on a till.",
        es: "Hacienda rechazó una venta con fecha {refusedOn:date} porque esa fecha era futura cuando se envió, así que el servidor ha dejado de aceptar cobros hasta que se compruebe su hora. Confirma o corrige la fecha y la hora en Estado del servidor; el personal puede usar «Comprobar la hora» en una caja.",
      },
      identity_change: {
        en: "This version of Waitron has a new software producer, so the box opens a new fiscal installation, with new invoice numbers, as soon as its time is confirmed. Until then it is not taking payments. It confirms by itself once its time service reaches a time server over the internet; tills and handhelds agreeing with its time are not enough for this. You can confirm or correct the date and time now on the Box status page; staff can use “Check the time” on a till.",
        es: "Esta versión de Waitron tiene un productor del software nuevo, así que el servidor abre una nueva instalación fiscal, con una numeración de facturas nueva, en cuanto se confirme su hora. Hasta entonces no acepta cobros. La confirma por sí solo en cuanto su servicio de hora contacta con un servidor de hora por internet; para esto no basta con que las cajas o terminales coincidan con su hora. Puedes confirmar o corregir la fecha y la hora ahora en Estado del servidor; el personal puede usar «Comprobar la hora» en una caja.",
      },
    },
    otherwise: {
      en: "The box has not confirmed its time since it started, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time ({agreed} of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet. You can confirm or correct the date and time now on the Box status page; staff can use “Check the time” on a till.",
      es: "El servidor no ha confirmado su hora desde que arrancó, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora ({agreed} de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet. Puedes confirmar o corregir la fecha y la hora ahora en Estado del servidor; el personal puede usar «Comprobar la hora» en una caja.",
    },
  },
  clock_unconfirmed_host_silent: {
    words: {
      clock_jumped: HOST_SILENT_AFTER_START,
      future_date_refused: HOST_SILENT_AFTER_START,
      identity_change: HOST_SILENT_AFTER_START,
    },
    otherwise: {
      en: "It cannot see its internet time, because the part of the box that reads it is not answering, so it waits like this at every start, and its clock cannot be corrected from Waitron until that part answers.",
      es: "No puede ver su hora de internet porque la parte del servidor que la lee no responde, así que espera así en cada arranque, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.",
    },
  },
  // `clock.corrected`'s direction; the reloj (masculine) is what moved, in Spanish.
  clock_step_direction: {
    words: {
      forward: { en: "moved forward", es: "adelantado" },
      back: { en: "moved back", es: "atrasado" },
    },
    otherwise: { en: "moved", es: "cambiado" },
  },
};
