import type { ErrorCode, SupportedLocale } from "@waitron/shared";
import type { VenueHolderKind } from "@waitron/db";

/** Keyed by locale, so an entry with no Spanish fails the typecheck. */
export type OperatorWords = Readonly<
  Record<
    SupportedLocale,
    {
      /** What is wrong, in the operator's terms. */
      title: string;
      /** What they should do about it. */
      action: string;
    }
  >
>;

/** Each kind's name on the page. `script` and an unknown holder share the last row. */
const HOLDER_NAMES: Readonly<Record<VenueHolderKind, Readonly<Record<SupportedLocale, string>>>> = {
  server: { "en-GB": "the main Waitron program", "es-ES": "el programa principal de Waitron" },
  restore: {
    "en-GB": "a restore from a backup",
    "es-ES": "una restauración desde una copia de seguridad",
  },
  rejoin: {
    "en-GB": "a rejoin of this box to its venue",
    "es-ES": "la reincorporación de este servidor a su local",
  },
  provisioning: {
    "en-GB": "the Waitron setup command",
    "es-ES": "el comando de configuración de Waitron",
  },
  script: { "en-GB": "another Waitron program", "es-ES": "otro programa de Waitron" },
};

export type RecoveryDetail = readonly [label: string, value: string];

/**
 * The page's own fixed wording. `code` and `at` come from outside and are shown as recorded, the
 * trigger `names` through `redactSecrets`; `level` is shown by its internal name. Each line is
 * escaped whole where it is rendered.
 */
export const RECOVERY_PAGE_WORDS: Readonly<
  Record<
    SupportedLocale,
    {
      heading: string;
      stoppedHeading: string;
      retry: string;
      details: string;
      logTail: string;
      lastFailure: (at: string) => string;
      status: (level: string, failures: number) => RecoveryDetail;
      stoppedStatus: (level: string) => RecoveryDetail;
      uncountedStatus: (level: string) => RecoveryDetail;
      refusedAtStartStatus: (level: string) => RecoveryDetail;
      freeSpace: (amount: string) => RecoveryDetail;
      unknownSpace: string;
      missingTriggers: (names: string) => RecoveryDetail;
      changedTriggers: (names: string) => RecoveryDetail;
      lastError: (code: string, at: string) => RecoveryDetail;
      noCode: string;
      noTime: string;
      noLog: string;
      logHidden: string;
    }
  >
> = {
  "en-GB": {
    heading: "Waitron did not start",
    stoppedHeading: "Waitron stopped",
    retry: "Retry a normal boot",
    details: "Details",
    logTail: "Log tail",
    lastFailure: (at) => `Why the last start failed (${at})`,
    status: (level, failures) => ["Level", `${level}. Failed ${failures} times.`],
    stoppedStatus: (level) => ["Level", `${level}. Stopped while running.`],
    uncountedStatus: (level) => [
      "Level",
      `${level}. This start was not counted: the disk is full.`,
    ],
    refusedAtStartStatus: (level) => [
      "Level",
      `${level}. This start was refused before it began, and was not counted.`,
    ],
    freeSpace: (amount) => ["Free space on the box's disk", `${amount}.`],
    unknownSpace: "unknown",
    missingTriggers: (names) => ["Missing triggers", `${names}`],
    changedTriggers: (names) => ["Changed triggers", `${names}`],
    lastError: (code, at) => ["Last error", `${code} at ${at}`],
    noCode: "none",
    noTime: "never",
    noLog: "(no log yet)",
    logHidden:
      "The log, and why the last start failed, are hidden: a settings file on the box could not be read, or a secret value is too short to hide safely. Check that the box's settings files can be read and that every secret value is at least 8 characters long. Once that is fixed, they are shown when the box next starts: where this page offers “Retry a normal boot”, press it.",
  },
  "es-ES": {
    heading: "Waitron no ha arrancado",
    stoppedHeading: "Waitron se ha detenido",
    retry: "Reintentar un arranque normal",
    details: "Detalles",
    logTail: "Final del registro",
    lastFailure: (at) => `Por qué falló el último arranque (${at})`,
    status: (level, failures) => ["Nivel", `${level}. Intentos fallidos: ${failures}.`],
    stoppedStatus: (level) => ["Nivel", `${level}. Se detuvo mientras funcionaba.`],
    uncountedStatus: (level) => [
      "Nivel",
      `${level}. Este arranque no se ha contado: el disco está lleno.`,
    ],
    refusedAtStartStatus: (level) => [
      "Nivel",
      `${level}. Este arranque se rechazó antes de empezar y no se ha contado.`,
    ],
    freeSpace: (amount) => ["Espacio libre en el disco del servidor", `${amount}.`],
    unknownSpace: "desconocido",
    missingTriggers: (names) => ["Disparadores que faltan", `${names}`],
    changedTriggers: (names) => ["Disparadores cambiados", `${names}`],
    lastError: (code, at) => ["Último error", `${code}, fecha: ${at}`],
    noCode: "ninguno",
    noTime: "nunca",
    noLog: "(todavía no hay registro)",
    logHidden:
      "El registro y el motivo por el que falló el último arranque están ocultos: no se pudo leer un archivo de configuración del servidor, o un valor secreto es demasiado corto para ocultarlo con seguridad. Comprueba que los archivos de configuración del servidor se puedan leer y que cada valor secreto tenga al menos 8 caracteres. Una vez corregido, se muestran en el siguiente arranque del servidor: si esta página ofrece «Reintentar un arranque normal», púlsalo.",
  },
};

/**
 * "Two minutes" is the holder's watchdog bound (`WATCHDOG_KILL_MS`,
 * `packages/store/src/venue-liveness.ts`).
 */
export function holderStalledText(kind: VenueHolderKind | undefined): OperatorWords {
  const name = HOLDER_NAMES[kind ?? "script"];
  return {
    "en-GB": {
      title: `The box's database is held by ${name["en-GB"]}, which appears to have stopped responding.`,
      action:
        "Wait two minutes, then press Retry: Waitron normally ends a program of its own that stops responding within that time. If it fails again, switch the box off and on: that ends any program holding the database.",
    },
    "es-ES": {
      title: `La base de datos de este servidor está ocupada por ${name["es-ES"]}, que parece haber dejado de responder.`,
      action:
        "Espera dos minutos y pulsa «Reintentar un arranque normal»: Waitron normalmente cierra en ese tiempo un programa propio que deja de responder. Si vuelve a fallar, apaga y enciende el servidor: así se cierra cualquier programa que tenga ocupada la base de datos.",
    },
  };
}

/**
 * Recorded before the server starts, so a boot that hangs still leaves the page something true to
 * say. Not an `AppError` code: nothing throws it.
 *
 * It lives in the module whose computed key below reads it, not in `node-entry.ts` which writes
 * it: exported from there it closes an import cycle, and in the esbuild bundle the key then
 * evaluates to `undefined`.
 */
export const BOOT_INCOMPLETE = "server.boot_incomplete";

/** Like `BOOT_INCOMPLETE`: nothing throws it, and it lives here for the same reason. */
export const HOLDER_STALLED = "provisioning.database_holder_stalled";

/** Typed so a misspelled code below fails the typecheck rather than rendering the generic line. */
type RecoveryCode = ErrorCode | typeof BOOT_INCOMPLETE | typeof HOLDER_STALLED;

const MALFORMED_PRODUCER_EN =
  "This copy of Waitron was built with its producer's details incomplete or in the wrong form, so it cannot be used.";
const MALFORMED_PRODUCER_ES =
  "Esta copia de Waitron se creó con los datos de quien la produce incompletos o mal escritos, así que no puede usarse.";
const PRODUCER_ACTION_EN =
  "Install an official Waitron update on this box. If you build Waitron yourself, build it with your own producer's details.";
const PRODUCER_ACTION_ES =
  "Instala en este servidor una actualización oficial de Waitron. Si creas Waitron tú mismo, créalo con los datos de tu propio productor.";

/**
 * Every string in this table is fixed and chosen by code. The strings on the page that are not —
 * the error code, `lastFailureAt`, the log tail, the last failed start's detail, the recorded
 * trigger names and, on the Start again page, the found files' paths and the set-aside folder's
 * name — are HTML-escaped, in either language, as is the line carrying `level` and
 * `failures`.
 *
 * The tail and the detail carry caught errors' own words, stacks and `AppError` params: the
 * operator's only window on why the box did not start (owner decision, 2026-09-26). What bounds
 * them: the rule in `.claude/rules/data.md` and `apps/server/src/recovery-secrets.ts`.
 *
 * The wording never suggests wiping or resetting anything: a real venue's database holds fiscal
 * records that cannot be re-created, so the action is always restore or reinstall (owner decision,
 * 2026-09-10).
 */
export const OPERATOR_WORDS: Readonly<Partial<Record<RecoveryCode, OperatorWords>>> = {
  "provisioning.database_ahead": {
    "en-GB": {
      title:
        "This box's database was set up by a different version of Waitron than the one installed.",
      action:
        "Restore it from a backup, or reinstall. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    },
    "es-ES": {
      title:
        "La base de datos de este servidor la configuró una versión de Waitron distinta de la instalada.",
      action:
        "Restáurala desde una copia de seguridad, o reinstala. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    },
  },
  "provisioning.schema_mismatch": {
    "en-GB": {
      title: "The box's database does not match the installed software.",
      action:
        "Restore it from a backup, or reinstall. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    },
    "es-ES": {
      title: "La base de datos del servidor no coincide con el software instalado.",
      action:
        "Restáurala desde una copia de seguridad, o reinstala. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    },
  },
  "provisioning.database_unreachable": {
    // The engine could not open the file (`boot-failure.ts`, SQLITE_CANTOPEN).
    "en-GB": {
      title: "Waitron could not open the box's database.",
      action:
        "Press Retry. If it fails again, restart the box — that can fix a disk or a volume that did not come up. If it still fails, this is a fault in Waitron or this box's disk: the box's database is a file on its disk, and the software cannot read it.",
    },
    "es-ES": {
      title: "Waitron no ha podido abrir la base de datos del servidor.",
      action:
        "Pulsa «Reintentar un arranque normal». Si vuelve a fallar, reinicia el servidor: eso puede arreglar un disco o un volumen que no se activó. Si sigue fallando, es un fallo de Waitron o del disco de este servidor: la base de datos del servidor es un archivo en su disco, y el software no puede leerlo.",
    },
  },
  "restore.manifest_invalid": {
    "en-GB": {
      title: "Waitron could not read this backup's manifest.",
      action:
        "Choose another complete backup, or install a Waitron version that can read this backup if it uses a different format. Then retry the restore.",
    },
    "es-ES": {
      title: "Waitron no ha podido leer el manifiesto de esta copia.",
      action:
        "Elige otra copia completa o instala una versión compatible de Waitron si esta copia usa un formato diferente. Después, reintenta la restauración.",
    },
  },
  "restore.archive_resource_limit": {
    "en-GB": {
      title: "The box could not make enough temporary space to open this backup.",
      action:
        "It ran out of temporary disk space, or could not measure the space available. Free disk space on this box, then press “Retry a normal boot”.",
    },
    "es-ES": {
      title: "El servidor no ha podido reservar suficiente espacio temporal para abrir esta copia.",
      action:
        "Se ha agotado el espacio temporal del disco, o no se ha podido medir el espacio disponible. Libera espacio en el disco de este servidor y pulsa «Reintentar un arranque normal».",
    },
  },
  "storage.disk_full": {
    "en-GB": {
      title: "The box's disk is full, so Waitron cannot save anything.",
      action:
        "The box has deleted the files it no longer needs, and the disk is still full. Your sales and the venue's database are not touched. Waitron cannot free more space by itself: the rest of the disk holds the venue's data, the backups kept on this box and files that are not Waitron's. Once more space is free, press “Retry a normal boot”. If you reinstall Waitron instead, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    },
    "es-ES": {
      title: "El disco del servidor está lleno, así que Waitron no puede guardar nada.",
      action:
        "El servidor ha quitado los archivos que ya no necesita, y el disco sigue lleno. Tus ventas y la base de datos del local no se tocan. Waitron no puede liberar más espacio por sí solo: el resto del disco guarda los datos del local, las copias de seguridad que se guardan en este servidor y archivos que no son de Waitron. Cuando haya más espacio libre, pulsa «Reintentar un arranque normal». Si en cambio reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    },
  },
  "migrations.incomplete": {
    // Deliberately no restore: a restore runs the migrations itself, so it can raise this code.
    "en-GB": {
      title: "The box's database was only partly updated.",
      action:
        "This is a fault in Waitron. Restoring a backup may not help: a restore runs the same update, and it can stop in the same place.",
    },
    "es-ES": {
      title: "La base de datos del servidor solo se actualizó en parte.",
      action:
        "Es un fallo de Waitron. Restaurar una copia de seguridad puede no servir: una restauración ejecuta la misma actualización, y puede detenerse en el mismo punto.",
    },
  },
  "setup.environment_move_unfinished": {
    "en-GB": {
      title: "Start again has not finished.",
      action:
        "Some files may already be set aside. Each time this box starts, it tries to finish the recorded move before first setup. Keep these files on the box, unchanged.",
    },
    "es-ES": {
      title: "Empezar de nuevo no ha terminado.",
      action:
        "Puede que algunos archivos ya estén apartados. Cada vez que este servidor arranca, intenta terminar el traslado registrado antes de la configuración inicial. Conserva estos archivos en el servidor, sin cambios.",
    },
  },
  "deployment.environment_mismatch": {
    "en-GB": {
      title:
        "This box and its database do not belong to the same system: one is set up for real sales, the other for testing.",
      action:
        "If the host settings are wrong, leave these files as they are, correct the settings and retry. Otherwise, choose Start again over the secure connection to move this database aside and start fresh or choose another backup.",
    },
    "es-ES": {
      title:
        "Este servidor y su base de datos no pertenecen al mismo sistema: uno está configurado para ventas reales y el otro para pruebas.",
      action:
        "Si la configuración del servidor es incorrecta, conserva estos archivos tal como están, corrige la configuración y reintenta. Si no, elige Empezar de nuevo con la conexión segura para apartar esta base de datos y empezar de cero o elegir otra copia de seguridad.",
    },
  },
  "sif.producer_unset": {
    "en-GB": {
      title:
        "This copy of Waitron was built without the name, tax number and address of its producer, so it cannot be used for real sales.",
      action: PRODUCER_ACTION_EN,
    },
    "es-ES": {
      title:
        "Esta copia de Waitron se creó sin el nombre, el NIF y la dirección de quien la produce, así que no puede usarse para ventas reales.",
      action: PRODUCER_ACTION_ES,
    },
  },
  "software_producer.invalid": {
    "en-GB": { title: MALFORMED_PRODUCER_EN, action: PRODUCER_ACTION_EN },
    "es-ES": { title: MALFORMED_PRODUCER_ES, action: PRODUCER_ACTION_ES },
  },
  "sif.producer_invalid": {
    "en-GB": { title: MALFORMED_PRODUCER_EN, action: PRODUCER_ACTION_EN },
    "es-ES": { title: MALFORMED_PRODUCER_ES, action: PRODUCER_ACTION_ES },
  },
  "sif.producer_changed": {
    "en-GB": {
      title:
        "This box has been given a different software producer from the one its invoices were recorded under, without the upgrade that opens a new fiscal installation for it, so the box will not sell.",
      action:
        "Install a Waitron version that names the same producer as this box's invoices. A version with a new producer opens its new fiscal installation by itself when it is installed as an upgrade.",
    },
    "es-ES": {
      title:
        "Este servidor tiene un productor del software distinto del de sus facturas registradas, sin la actualización que le abre una nueva instalación fiscal, así que el servidor no venderá.",
      action:
        "Instala una versión de Waitron que indique el mismo productor que las facturas de este servidor. Una versión con un productor nuevo abre su nueva instalación fiscal por sí sola cuando se instala como actualización.",
    },
  },
  "node.membership_missing": {
    "en-GB": {
      title: "This box has lost its list of boxes",
      action:
        "The missing list points to a fault in Waitron or this box’s storage. If another box is already serving as the main box, keep taking sales there and check this box’s entry on the Servers page. Use “Retry a normal boot” to check the list again. This box stays out of sales and tax filing while the list is missing.",
    },
    "es-ES": {
      title: "Este servidor ha perdido su lista de servidores",
      action:
        "La falta de la lista indica un fallo en Waitron o en el almacenamiento de este servidor. Si otro servidor ya funciona como servidor principal, sigue cobrando allí y comprueba la ficha de este servidor en Servidores. Pulsa «Reintentar un arranque normal» para volver a comprobar la lista. Mientras falte, este servidor no tramita ventas ni envía registros a Hacienda.",
    },
  },
  "node.state_missing": {
    "en-GB": {
      title: "This box has lost its record of which box it is",
      action:
        "It holds a copy of the venue's data but not its own role, so it does not sell or send anything to the tax agency, in case it is the venue's spare. The main box keeps selling. “Retry a normal boot” starts this box once more, and stops here again while the record is missing. While this box is stopped, the main box waits for it each time the main box starts, until an administrator chooses “Carry on as the main box” there. An administrator can remove this box from the Servers page on the main box, so the main box stops waiting for it. The venue's data stays on the main box.",
    },
    "es-ES": {
      title: "Este servidor ha perdido el registro de qué servidor es",
      action:
        "Guarda una copia de los datos del local, pero no su propio papel, así que no vende ni envía nada a Hacienda, por si es el servidor de reserva del local. El servidor principal sigue vendiendo. «Reintentar un arranque normal» vuelve a arrancar este servidor y se detiene aquí de nuevo mientras falte el registro. Mientras este servidor esté parado, el servidor principal lo espera cada vez que arranca, hasta que un administrador elige allí «Seguir como servidor principal». Un administrador puede retirar este servidor en la página Servidores del servidor principal, para que el servidor principal deje de esperarlo. Los datos del local siguen en el servidor principal.",
    },
  },
  "node.emergency_copy_unactivated": {
    "en-GB": {
      title: "This box holds an emergency copy of the venue that this start cannot use",
      action:
        "The copy has not been activated yet, or this start does not use the copy's own identity. This box does not sell or send anything to the tax agency. “Retry a normal boot” starts this box once more, and stops here again until the copy is activated and started under its own identity.",
    },
    "es-ES": {
      title:
        "Este servidor guarda una copia de emergencia del local que este arranque no puede usar",
      action:
        "La copia aún no se ha activado, o este arranque no usa la identidad propia de la copia. Este servidor no vende ni envía nada a Hacienda. «Reintentar un arranque normal» vuelve a arrancar este servidor y se detiene aquí de nuevo hasta que la copia se active y arranque con su propia identidad.",
    },
  },
  "sif.allocation_invalid": {
    // Chosen by code alone. Three of a restore's clock refusals wait in `runEntry` instead. The
    // discard choice is drawn only when the restore holds administrator verifiers, over HTTPS
    // (`renderRestoreDiscard`).
    "en-GB": {
      title: "The box could not make its new invoice series.",
      action:
        "Press “Retry a normal boot” to try again. Where this page offers “Throw this restore away”, that throws this restore away instead, so you can restore again or set up this box.",
    },
    "es-ES": {
      title: "El servidor no pudo crear sus nuevas series de facturas.",
      action:
        "Pulsa «Reintentar un arranque normal» para volver a intentarlo. Donde esta página ofrece «Descartar esta restauración», con ella se descarta esta restauración, para que puedas restaurar otra copia o configurar este servidor.",
    },
  },
  "server.config_missing": {
    "en-GB": {
      title: "The box's configuration is incomplete.",
      action:
        "This is a fault in Waitron's installation on this box: a setting the box needs is missing.",
    },
    "es-ES": {
      title: "La configuración del servidor está incompleta.",
      action:
        "Es un fallo de la instalación de Waitron en este servidor: falta un ajuste que el servidor necesita.",
    },
  },
  "server.unreleased_build": {
    "en-GB": {
      title: "This box is running a test build.",
      action: "Install a release.",
    },
    "es-ES": {
      title: "Este servidor ejecuta una versión de prueba.",
      action: "Instala una versión publicada.",
    },
  },
  "server.config_invalid": {
    "en-GB": {
      title: "The box's configuration is invalid.",
      action:
        "This is a fault in Waitron's installation on this box: a setting the box needs is not valid.",
    },
    "es-ES": {
      title: "La configuración del servidor no es válida.",
      action:
        "Es un fallo de la instalación de Waitron en este servidor: un ajuste que el servidor necesita no es válido.",
    },
  },
  [BOOT_INCOMPLETE]: {
    "en-GB": {
      title: "Waitron did not finish starting.",
      action: "Press Retry. If it keeps failing, this is a fault in Waitron or this box.",
    },
    "es-ES": {
      title: "Waitron no terminó de arrancar.",
      action:
        "Pulsa «Reintentar un arranque normal». Si sigue fallando, es un fallo de Waitron o de este servidor.",
    },
  },
  // These four name no next step beyond the retry: Waitron's own steps should not produce them.
  "handover.accepted_copy_missing": {
    "en-GB": {
      title: "The copy of the venue this box accepted is no longer on its disk.",
      action:
        "This is a fault in Waitron or this box's disk. This box cannot take over without that copy. The old box has given up filing and stays stopped. Press “Retry a normal boot” if the file has been put back.",
    },
    "es-ES": {
      title: "La copia del local que este servidor aceptó ya no está en su disco.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. Este servidor no puede hacerse cargo sin esa copia. El servidor antiguo ha cedido el envío de registros y sigue detenido. Pulsa «Reintentar un arranque normal» si el archivo ha vuelto a su sitio.",
    },
  },
  "handover.copy_mismatch": {
    "en-GB": {
      title: "The copy of the venue this box accepted has changed on its disk.",
      action:
        "This is a fault in Waitron or this box's disk. This box did not put it in place, and its own database is unchanged. The old box has given up filing and stays stopped. Press “Retry a normal boot” if the file has been put back as it was.",
    },
    "es-ES": {
      title: "La copia del local que este servidor aceptó ha cambiado en su disco.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. Este servidor no la ha puesto en su sitio, y su propia base de datos no ha cambiado. El servidor antiguo ha cedido el envío de registros y sigue detenido. Pulsa «Reintentar un arranque normal» si el archivo ha vuelto a su sitio tal como estaba.",
    },
  },
  "handover.preparation_state_unusable": {
    "en-GB": {
      title: "This box cannot record the old box's selections, so it did not take over.",
      action:
        "This is a fault in Waitron or this box's disk: its module preparation file is unreadable or too full. Without those selections this box could reuse a name the old box already used. The old box has given up filing and stays stopped. Press “Retry a normal boot” if the file has been repaired.",
    },
    "es-ES": {
      title:
        "Este servidor no puede guardar las selecciones del servidor antiguo, así que no se ha hecho cargo.",
      action:
        "Es un fallo de Waitron o del disco de este servidor: su archivo de preparación de módulos no se puede leer o está demasiado lleno. Sin esas selecciones, este servidor podría repetir un nombre que el servidor antiguo ya usó. El servidor antiguo ha cedido el envío de registros y sigue detenido. Pulsa «Reintentar un arranque normal» si el archivo se ha reparado.",
    },
  },
  "handover.placement_failed": {
    "en-GB": {
      title: "This box could not put the copy of the venue it accepted in place.",
      action:
        "This is a fault in Waitron or this box's disk. The copy is kept. The old box has given up filing and stays stopped. Press “Retry a normal boot” to try again.",
    },
    "es-ES": {
      title: "Este servidor no pudo poner en su sitio la copia del local que aceptó.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. La copia se conserva. El servidor antiguo ha cedido el envío de registros y sigue detenido. Pulsa «Reintentar un arranque normal» para volver a intentarlo.",
    },
  },
  "handover.placement_no_room": {
    "en-GB": {
      title: "This box's disk has no room for the copy of the venue it accepted.",
      action:
        "It needs room for one more whole copy of the venue, and the details below say how many bytes. Waitron cannot free more space by itself. The copy is kept. The old box has given up filing and stays stopped. Press “Retry a normal boot” to try again.",
    },
    "es-ES": {
      title: "El disco de este servidor no tiene sitio para la copia del local que aceptó.",
      action:
        "Necesita sitio para otra copia entera del local, y los detalles de abajo indican cuántos bytes. Waitron no puede liberar más espacio por sí solo. La copia se conserva. El servidor antiguo ha cedido el envío de registros y sigue detenido. Pulsa «Reintentar un arranque normal» para volver a intentarlo.",
    },
  },
  "restore.flow_unreadable": {
    "en-GB": {
      title: "The unfinished restore request cannot be read.",
      action: "The box cannot finish this restore.",
    },
    "es-ES": {
      title: "No se puede leer la solicitud de restauración sin terminar.",
      action: "El servidor no puede terminar esta restauración.",
    },
  },
  "restore.placement_failed": {
    "en-GB": {
      title: "A restore could not put the restored database in place.",
      action:
        "This is a fault in Waitron or this box's disk. The details under “Why the last start failed” below describe the failed step. A restore started from setup runs again from its backup when you retry. Use the restore choice below to abandon it.",
    },
    "es-ES": {
      title: "Una restauración no pudo poner en su sitio la base de datos restaurada.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. Los detalles de «Por qué falló el último arranque», más abajo, describen el paso que falló. Una restauración iniciada desde la configuración vuelve a ejecutarse desde su copia cuando reintentas. La opción de abajo permite descartar esta restauración.",
    },
  },
  "restore.database_set_aside": {
    "en-GB": {
      title: "This box's database was moved aside by a restore that did not finish.",
      action:
        "This is a fault in Waitron or this box's disk. The database is in a folder inside the venue folder, named under “Why the last start failed” below and in the box's own output. It must be moved back, or the restore run again, before the box can start.",
    },
    "es-ES": {
      title:
        "La base de datos de este servidor quedó apartada por una restauración que no terminó.",
      action:
        "Es un fallo de Waitron o del disco de este servidor. La base de datos está en una carpeta dentro de la carpeta del local, cuyo nombre aparece más abajo, en «Por qué falló el último arranque», y en la salida del propio servidor. Hay que devolverla a su sitio, o volver a hacer la restauración, antes de que el servidor pueda arrancar.",
    },
  },
  "append_only.triggers_changed": {
    "en-GB": {
      title: "A safeguard on the box's permanent records was removed or changed.",
      action:
        "This is a fault in Waitron or this box's disk, or a program other than Waitron changed the box's database.",
    },
    "es-ES": {
      title: "Se ha quitado o cambiado una protección de los registros permanentes del servidor.",
      action:
        "Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron ha cambiado la base de datos del servidor.",
    },
  },
  "restore.membership_invalid": {
    "en-GB": {
      title: "The saved list of boxes is damaged or has an invalid signature.",
      action:
        "Retrying reads the same list. It may have changed after it was saved, or there may be a fault in Waitron or this box's disk.",
    },
    "es-ES": {
      title: "La lista de servidores guardada está dañada o tiene una firma no válida.",
      action:
        "Si vuelves a intentarlo, el servidor leerá la misma lista. Puede que la lista haya cambiado después de guardarse o que haya un fallo en Waitron o en el disco de este servidor.",
    },
  },
  "migrations.apply_failed": {
    // "Undone" and "can start again": `packages/migrations/src/apply-failed.test.ts`. Only the
    // refused set is undone; a set that finished earlier in the same start stays applied.
    "en-GB": {
      title: "The box's database could not be updated for the installed version of Waitron.",
      action:
        "This is a fault in Waitron. The step that failed was undone, so the box can start once a version of Waitron that fixes it is installed. Restoring a backup may not help: a restore runs the same update, and it can fail in the same place.",
    },
    "es-ES": {
      title:
        "No se ha podido actualizar la base de datos del servidor para la versión de Waitron instalada.",
      action:
        "Es un fallo de Waitron. El paso que falló se deshizo, así que el servidor podrá arrancar cuando se instale una versión de Waitron que lo corrija. Restaurar una copia de seguridad puede no servir: una restauración ejecuta la misma actualización, y puede fallar en el mismo punto.",
    },
  },
  "migrations.set_missing": {
    "en-GB": {
      title: "The installed software is incomplete.",
      action: "Reinstall Waitron on this box.",
    },
    "es-ES": {
      title: "El software instalado está incompleto.",
      action: "Reinstala Waitron en este servidor.",
    },
  },
  "setup.start_again_incomplete": {
    "en-GB": {
      title:
        "Start again did not finish: the box found files it did not expect, or could not read or delete one.",
      action:
        "The box has not changed files it did not expect, because they may be a venue restored from a backup. If you reinstall Waitron, the box starts fresh, but everything on it is lost.",
    },
    "es-ES": {
      title:
        "«Empezar de nuevo» no terminó: el servidor encontró archivos que no esperaba, o no pudo leer o borrar uno.",
      action:
        "El servidor no ha cambiado los archivos que no esperaba, porque pueden ser un local recuperado desde una copia de seguridad. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que hay en él.",
    },
  },
  "setup.start_again_files_found": {
    "en-GB": {
      title: "Start again did not finish, and the box found files it did not expect.",
      action:
        "An earlier Start again was cut off. Since then, files have appeared on this box that Start again did not create. They may be a venue restored from a backup. The box has not changed them.",
    },
    "es-ES": {
      title: "«Empezar de nuevo» no terminó y el servidor encontró archivos que no esperaba.",
      action:
        "Un «Empezar de nuevo» anterior se interrumpió. Desde entonces han aparecido en este servidor archivos que «Empezar de nuevo» no creó. Pueden ser un local recuperado desde una copia de seguridad. El servidor no los ha cambiado.",
    },
  },
  "setup.start_again_kept": {
    "en-GB": {
      title: "Start again did not finish, and everything on this box was kept.",
      action:
        "Nothing was moved. This page stays until Waitron is reinstalled on this box. If Waitron is reinstalled, everything on this box is lost, the kept files included.",
    },
    "es-ES": {
      title: "«Empezar de nuevo» no terminó y se ha conservado todo lo que hay en este servidor.",
      action:
        "No se ha movido nada. Esta página sigue hasta que se reinstale Waitron en este servidor. Si se reinstala Waitron, se pierde todo lo que hay en el servidor, también los archivos conservados.",
    },
  },
  "setup.start_again_move_unfinished": {
    "en-GB": {
      title: "Start again was moving files aside and has not finished.",
      action:
        "Some of the files may already be in the set-aside folder; none has been deleted. Press “Retry a normal boot” to finish moving them, and the box then starts a new first setup. If you reinstall Waitron instead, the box starts fresh, but everything on it is lost, including the files moved aside.",
    },
    "es-ES": {
      title: "«Empezar de nuevo» estaba apartando archivos y no ha terminado.",
      action:
        "Puede que algunos archivos ya estén en la carpeta apartada; todos siguen en el servidor. Pulsa «Reintentar un arranque normal» para terminar de moverlos, y después el servidor empieza una configuración inicial nueva. Si en cambio reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, también los archivos apartados.",
    },
  },
  // The holder's own name, when `recovery.json` recorded one, replaces this row's in
  // `operatorText` (`recovery-surface.ts`).
  [HOLDER_STALLED]: holderStalledText(undefined),
};

/**
 * Promises no recorded reason: a failure reading or counting the recovery state reaches
 * `node-entry.ts`'s outer handler, which logs its code and no detail.
 */
export const GENERIC_WORDS: OperatorWords = {
  "en-GB": {
    title: "Waitron could not start.",
    action:
      "Press “Retry a normal boot”. If it fails again, this is a fault in Waitron or this box.",
  },
  "es-ES": {
    title: "Waitron no ha podido arrancar.",
    action:
      "Pulsa «Reintentar un arranque normal». Si vuelve a fallar, es un fallo de Waitron o de este servidor.",
  },
};

export const ENVIRONMENT_RECOVERY_WORDS: Readonly<
  Record<
    SupportedLocale,
    {
      move: string;
      stop: string;
      stopped: string;
      detail: string;
      wrong: string;
      unavailable: string;
    }
  >
> = {
  "en-GB": {
    unavailable:
      "These files cannot be moved aside on this box. Nothing was changed. You can Stop and keep them as they are.",
    move: "Start again",
    stop: "Stop",
    stopped: "Nothing was changed. You can correct the host settings and retry.",
    detail:
      "Move this venue's files aside, unchanged. The box then starts first setup, where you can start fresh or choose another backup.",
    wrong:
      "The administrator password could not be verified. Nothing was moved. Check it and try again.",
  },
  "es-ES": {
    unavailable:
      "Estos archivos no se pueden apartar en este servidor. No se ha cambiado nada. Puedes parar y conservarlos tal como están.",
    move: "Empezar de nuevo",
    stop: "Parar",
    stopped: "No se ha cambiado nada. Puedes corregir la configuración del servidor y reintentar.",
    detail:
      "Apartar los archivos de este local, sin cambios. El servidor empieza la configuración inicial, donde puedes empezar de cero o elegir otra copia de seguridad.",
    wrong:
      "No se ha podido verificar la contraseña de administrador. No se ha movido nada. Revísala y vuelve a intentarlo.",
  },
};

export const RESTORE_DISCARD_WORDS = {
  "en-GB": {
    move: "Throw this restore away",
    stop: "Stop",
    before:
      "This restore has not begun copying. Throwing it away keeps the database already on this box.",
    after:
      "Throwing this restore away removes the destination database, including any previous database put back after a failed attempt. It does not recover the old data. You can restore again or set up this box.",
    wrong: "The password does not match an active administrator in the selected backup.",
    unavailable: "This restore cannot be thrown away now.",
    notFinished:
      "The restore could not be thrown away completely. The box remains stopped. Try this action again.",
    done: "This restore has been thrown away. You can restore again or set up this box.",
    stopped: "Nothing changed. This restore is still waiting.",
  },
  "es-ES": {
    move: "Descartar esta restauración",
    stop: "Parar",
    before:
      "La copia de esta restauración aún no ha comenzado. Descartarla conserva la base de datos que ya está en este servidor.",
    after:
      "Descartar esta restauración elimina la base de datos de destino, incluida cualquier base de datos anterior que se haya devuelto tras un intento fallido. No recupera los datos anteriores. Puedes restaurar otra copia o configurar este servidor.",
    wrong: "La contraseña no coincide con la de un administrador activo de la copia seleccionada.",
    unavailable: "Ahora no se puede descartar esta restauración.",
    notFinished:
      "No se ha podido descartar por completo la restauración. El servidor sigue detenido. Vuelve a intentarlo.",
    done: "Se ha descartado esta restauración. Puedes restaurar otra copia o configurar este servidor.",
    stopped: "Nada ha cambiado. Esta restauración sigue pendiente.",
  },
} as const;

export const BOOKINGS_RECOVERY_WORDS = {
  "en-GB": {
    detail:
      "You can switch Bookings off and try starting Waitron again. Saved bookings stay on this box. Use an active administrator's password; an administrator without a password cannot use this action.",
    move: "Switch Bookings off and start again",
    stop: "Stop",
    wrong: "That password does not belong to an active administrator.",
    unavailable: "This recovery action is not available. Waitron has not restarted.",
    notFinished: "This action did not finish. Waitron has not restarted. Try again.",
    done: "Bookings is off. Waitron is starting again; reload this page shortly.",
    stopped: "Nothing was changed. Bookings stays as it was.",
  },
  "es-ES": {
    detail:
      "Puedes desactivar Reservas e intentar arrancar Waitron de nuevo. Las reservas guardadas permanecen en este servidor. Usa la contraseña de un administrador activo; un administrador sin contraseña no puede usar esta acción.",
    move: "Desactivar Reservas y volver a arrancar",
    stop: "Parar",
    wrong: "Esa contraseña no pertenece a un administrador activo.",
    unavailable: "Esta acción de recuperación no está disponible. Waitron no se ha reiniciado.",
    notFinished: "Esta acción no ha terminado. Waitron no se ha reiniciado. Inténtalo de nuevo.",
    done: "Reservas está desactivado. Waitron está arrancando de nuevo; recarga esta página en unos instantes.",
    stopped: "No se ha cambiado nada. Reservas sigue como estaba.",
  },
} as const;
