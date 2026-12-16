// English and Spanish sentences for every alert code. `{name}` slots are filled from the alert's
// params; `AlertMessageTable` in `@waitron/dashboard-kit` lists the slot kinds. Kept free of imports
// so the root guard (`scripts/alert-codes.test.ts`) can load it.

// An open payment incident swallows later detections for the same till and code, so its figures
// are from when it was raised, and a bill payment's alert may stand for more than one payment.
const MORE_EN = " Later checks do not add to this alert while it is open, so there may be more.";
const MORE_ES =
  " Mientras esta alerta esté abierta, las comprobaciones posteriores no la amplían, así que puede haber más.";
const MORE_CA =
  " Les comprovacions posteriors no amplien l’avís mentre està obert. Pot haver-n’hi més.";
const NOT_FIXED_EN = " Marking it handled does not fix it.";
const NOT_FIXED_ES = " Marcarla como resuelta no lo soluciona.";
const NOT_FIXED_CA = " Marcar l’avís com a resolt no resol la incidència.";

type Words = {
  readonly en: string;
  readonly es: string;
  readonly "ca-ES"?: string;
  readonly "ca-ES-valencia"?: string;
};

const COPY_NEWER_CLAIM: Words = {
  en: "The destination shows that another box may have taken over the copy. Restarting this box will not resume it.",
  es: "El destino indica que otro servidor puede haber tomado el relevo de la copia. La copia seguirá detenida aunque reinicies el servidor.",
  "ca-ES":
    "La destinació indica que un altre servidor pot haver pres el relleu de la còpia. La còpia continuarà aturada encara que reiniciïs el servidor.",
  "ca-ES-valencia":
    "La destinació indica que un altre servidor pot haver pres el relleu de la còpia. La còpia continuarà parada encara que reinicies el servidor.",
};
const COPY_REFUSED: Words = {
  en: "No new changes from this box are reaching it.",
  es: "No le llegan cambios nuevos de este servidor.",
  "ca-ES": "No hi arriben canvis nous d’aquest servidor.",
  "ca-ES-valencia": "No hi arriben canvis nous d’este servidor.",
};

const HOST_SILENT_AFTER_START: Words = {
  en: "It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.",
  es: "No puede ver su hora de internet porque la parte del servidor que la lee no responde, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.",
  "ca-ES":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llegeix no respon. Waitron no pot ajustar el rellotge fins que aquest component respongui.",
  "ca-ES-valencia":
    "El servidor no pot consultar l’hora d’internet perquè el component que la llig no respon. Waitron no pot ajustar el rellotge fins que este component responga.",
};

/** Each receipt document by the variant that marks it, named as Find a bill and Orders name it. */
const RECEIPT_DOCUMENTS: Readonly<Record<string, readonly [string, string, string]>> = {
  receipt: ["Receipt", "El ticket", "El tiquet"],
  receiptCorrection: ["Receipt correction", "La corrección de ticket", "La correcció de tiquet"],
  receiptCancellation: ["Cancellation receipt", "El ticket de anulación", "El tiquet d’anul·lació"],
  receiptReplacement: [
    "Replacement receipt correction",
    "La corrección de ticket por sustitución",
    "La correcció de tiquet per substitució",
  ],
  receiptCredit: ["Credit of a receipt", "El abono de un ticket", "L’abonament d’un tiquet"],
};

const receiptVariants = (words: (en: string, es: string, ca: string) => Words) =>
  Object.fromEntries(
    Object.entries(RECEIPT_DOCUMENTS).map(([variant, names]) => [
      variant,
      { mode: "replace" as const, ...words(...names) },
    ]),
  );

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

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
    en: "A manager confirmed the venue time zone: {timeZone:zone}.",
    es: "Un responsable ha confirmado la zona horaria del local: {timeZone:zone}.",
  },
  "fiscal.clock_drift": {
    en: "The box's last clock comparison with AEAT differed by {seconds} seconds. Check its date and time; you can continue selling.",
    es: "La última comparación del reloj del servidor con la AEAT mostró una diferencia de {seconds} segundos. Comprueba su fecha y hora; puedes seguir vendiendo.",
    "ca-ES":
      "L’última comparació entre el rellotge del servidor i el de l’AEAT ha mostrat una diferència de {seconds} segons. Comprova la data i l’hora del servidor.",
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
    "ca-ES":
      "La impressora {printer} de {station} no ha tornat a imprimir des que s’hi va encallar una feina. Pot ser que no li arribin les comandes de {station}. Repara la impressora. Si {station} està oberta, tancar-la a Estacions de preparació envia les comandes noves a la destinació que indica la pàgina.",
    "ca-ES-valencia":
      "La impressora {printer} de {station} no ha tornat a imprimir des que s’hi va encallar una faena. Pot ser que no li arriben les comandes de {station}. Repara la impressora. Si {station} està oberta, tancar-la a Estacions de preparació envia les comandes noves a la destinació que indica la pàgina.",
  },
  "station.default_printer_down": {
    en: "{printer}, the printer of the default station {station}, has printed nothing since something sent to it got stuck. The default station cannot be closed: fix the printer, and until then read {station}'s tickets on its station screen or on the till's station view.",
    es: "La impresora {printer} de la estación predeterminada {station} no ha impreso nada desde que se atascó algo que se le envió. La estación predeterminada no se puede cerrar: arregla la impresora y, mientras tanto, consulta las comandas de {station} en su pantalla de estación o en la vista de estación del TPV.",
    "ca-ES":
      "La impressora {printer} de l’estació predeterminada {station} no ha tornat a imprimir des que s’hi va encallar una feina. L’estació predeterminada no es pot tancar. Repara la impressora i, mentrestant, consulta les comandes de {station} a la pantalla de l’estació o a la vista d’estació de la caixa.",
    "ca-ES-valencia":
      "La impressora {printer} de l’estació predeterminada {station} no ha tornat a imprimir des que s’hi va encallar una faena. L’estació predeterminada no es pot tancar. Repara la impressora i, mentrestant, consulta les comandes de {station} a la pantalla de l’estació o a la vista d’estació de la caixa.",
  },
  "station.screens_dark": {
    en: "{station} has dishes waiting and no active kitchen display is controlling it.",
    es: "{station} tiene platos pendientes y ninguna pantalla de cocina activa la controla.",
    "ca-ES": "{station} té plats pendents i cap pantalla de cuina activa la controla.",
    "ca-ES-valencia": "{station} té plats pendents i cap pantalla de cuina activa la controla.",
  },
  "station.default_screens_dark": {
    en: "{station}, the default station, has dishes waiting and no active kitchen display is controlling it.",
    es: "{station}, la estación predeterminada, tiene platos pendientes y ninguna pantalla de cocina activa la controla.",
    "ca-ES":
      "{station}, l’estació predeterminada, té plats pendents i cap pantalla de cuina activa la controla.",
    "ca-ES-valencia":
      "{station}, l’estació predeterminada, té plats pendents i cap pantalla de cuina activa la controla.",
  },
  "kitchen_screen.pass_dark": {
    en: "Pass {device} has dishes waiting and has not checked in for over three minutes. Check it; until then, use the till's Pass view.",
    es: "El pase {device} tiene platos pendientes y lleva más de tres minutos sin conectarse. Revísalo; mientras tanto, usa la vista de pase del TPV.",
    "ca-ES":
      "El passe {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa’l. Mentrestant, fes servir la vista del passe de la caixa.",
    "ca-ES-valencia":
      "El passe {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa’l. Mentrestant, usa la vista del passe de la caixa.",
  },
  "kitchen_screen.pass_monitor_dark": {
    en: "Pass display (view only) {device} has dishes waiting and has not checked in for over three minutes. Check it; until then, use the till's Pass view.",
    es: "La pantalla de pase (solo lectura) {device} tiene platos pendientes y lleva más de tres minutos sin conectarse. Revísala; mientras tanto, usa la vista de pase del TPV.",
    "ca-ES":
      "La pantalla del passe (només consulta) {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa-la. Mentrestant, fes servir la vista del passe de la caixa.",
    "ca-ES-valencia":
      "La pantalla del passe (només consulta) {device} té plats pendents i fa més de tres minuts que no es connecta. Revisa-la. Mentrestant, usa la vista del passe de la caixa.",
  },
  "backup.destination_overdue": {
    en: "Backups to “{destination}” are overdue, or the destination could not be checked.",
    es: "Las copias de seguridad en «{destination}» están atrasadas o no se ha podido comprobar el destino.",
    "ca-ES":
      "Les còpies de seguretat a «{destination}» van amb retard o no s’ha pogut comprovar la destinació.",
  },
  "backup.destination_failed": {
    en: "The last backup to “{destination}” failed.",
    es: "La última copia de seguridad en «{destination}» falló.",
    "ca-ES": "Ha fallat l’última còpia de seguretat a «{destination}».",
  },
  "backup.run_stopped": {
    en: "The last backup stopped before reaching any destination, so no new copy was saved. Sales continue. {errorCode:backup_stop}",
    es: "La última copia de seguridad se detuvo antes de llegar a ningún destino, así que no se ha guardado ninguna copia nueva. Las ventas continúan. {errorCode:backup_stop}",
    "ca-ES":
      "L’última còpia de seguretat es va aturar abans d’arribar a cap destinació. No s’ha desat cap còpia nova. Les vendes continuen. {errorCode:backup_stop}",
    "ca-ES-valencia":
      "L’última còpia de seguretat es va parar abans d’arribar a cap destinació. No s’ha guardat cap còpia nova. Les vendes continuen. {errorCode:backup_stop}",
    variants: {
      spaceLow: {
        mode: "replace",
        en: "Backup not made: it needs {neededBytes:bytes} free and the disk has {availableBytes:bytes}.",
        es: "Copia no hecha: necesita {neededBytes:bytes} libres y el disco tiene {availableBytes:bytes}.",
        "ca-ES":
          "Còpia no feta: calen {neededBytes:bytes} lliures i el disc en té {availableBytes:bytes}.",
      },
    },
  },
  "start.shutdown_paused": {
    en: "The final backup check failed during shutdown.",
    es: "Falló la comprobación de la última copia durante el apagado.",
    "ca-ES": "Ha fallat la comprovació de l’última còpia mentre s’apagava el servidor.",
  },
  "start.shutdown_upload_stalled": {
    en: "The final backup upload timed out.",
    es: "Se agotó el tiempo de espera al enviar la última copia de seguridad.",
    "ca-ES": "S’ha esgotat el temps d’espera en enviar l’última còpia de seguretat.",
  },
  "start.unplanned_stop": {
    en: "The box stopped without warning.",
    es: "El servidor se detuvo sin aviso.",
    "ca-ES": "El servidor es va aturar sense avís.",
    "ca-ES-valencia": "El servidor es va parar sense avís.",
  },
  "start.selling_unconfirmed": {
    en: "The box started without confirming from its backup that it was still the main box.",
    es: "El servidor arrancó sin confirmar en su copia de seguridad que seguía siendo el principal.",
    "ca-ES":
      "El servidor s’ha engegat sense confirmar amb la còpia de seguretat que encara era el principal.",
    "ca-ES-valencia":
      "El servidor ha arrancat sense confirmar amb la còpia de seguretat que encara era el principal.",
  },
  "start.replaced": {
    en: "This box has been replaced. Leave it switched off.",
    es: "Este servidor se ha sustituido. Déjalo apagado.",
    "ca-ES": "Aquest servidor s’ha substituït. Deixa’l apagat.",
    "ca-ES-valencia": "Este servidor s’ha substituït. Deixa’l apagat.",
  },
  "backup.archives_deleted": {
    en: "Low disk space: the box deleted its {count} oldest backups ({date:date}).",
    es: "Poco espacio en disco: el servidor borró sus {count} copias más antiguas ({date:date}).",
    "ca-ES":
      "Poc espai al disc: el servidor ha esborrat les {count} còpies més antigues ({date:date}).",
    one: {
      param: "count",
      en: "Low disk space: the box deleted its oldest backup ({date:date}).",
      es: "Poco espacio en disco: el servidor borró su copia de seguridad más antigua ({date:date}).",
      "ca-ES":
        "Poc espai al disc: el servidor ha esborrat la còpia de seguretat més antiga ({date:date}).",
    },
    variants: {
      severalDays: {
        mode: "replace",
        en: "Low disk space: the box deleted its {count} oldest backups ({date:date} to {lastDate:date}).",
        es: "Poco espacio en disco: el servidor borró sus {count} copias más antiguas (del {date:date} al {lastDate:date}).",
        "ca-ES":
          "Poc espai al disc: el servidor ha esborrat les {count} còpies més antigues (entre {date:date} i {lastDate:date}).",
      },
    },
  },
  "backup.disabled": {
    en: "No copy of your data is being kept: there are no scheduled backups, and the continuous copy is off or not up to date.",
    es: "No se está guardando ninguna copia de tus datos: no hay copias de seguridad programadas, y la copia continua está desactivada o no está al día.",
    "ca-ES":
      "No es desa cap còpia de les teves dades: no hi ha còpies de seguretat programades i la còpia contínua està desactivada o no està al dia.",
    "ca-ES-valencia":
      "No es guarda cap còpia de les teues dades: no hi ha còpies de seguretat programades i la còpia contínua està desactivada o no està al dia.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "No up-to-date copy of your data is being kept: there are no scheduled backups, and the standby box is not receiving the restaurant's data.",
        es: "No se está guardando ninguna copia al día de tus datos: no hay copias de seguridad programadas, y el servidor en espera no está recibiendo los datos del restaurante.",
        "ca-ES":
          "No es desa cap còpia al dia de les teves dades: no hi ha còpies de seguretat programades i el servidor en espera no rep les dades del restaurant.",
        "ca-ES-valencia":
          "No es guarda cap còpia al dia de les teues dades: no hi ha còpies de seguretat programades i el servidor en espera no rep les dades del restaurant.",
      },
    },
  },
  "backup.archive_settings_unusable": {
    en: "Scheduled backups are off because their saved settings could not be used. Sales continue.",
    es: "Las copias programadas están desactivadas porque no se han podido usar sus ajustes guardados. Las ventas continúan.",
    "ca-ES":
      "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos desats. Les vendes continuen.",
    "ca-ES-valencia":
      "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos guardats. Les vendes continuen.",
  },
  "backup.stream_behind": {
    en: "The continuous copy is {minutes} minutes behind: your most recent sales are not in it yet. Sales continue.",
    es: "La copia continua lleva {minutes} minutos de retraso: tus ventas más recientes aún no están en ella. Las ventas continúan.",
    "ca-ES":
      "La còpia contínua porta {minutes} minuts de retard: encara no inclou les vendes més recents. Les vendes continuen.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The spare copy is {seconds} seconds behind while {phase:spare_copy_phase}. Sales continue.",
        es: "La copia de reserva lleva {seconds} segundos de retraso mientras {phase:spare_copy_phase}. Las ventas continúan.",
        "ca-ES":
          "La còpia al servidor en espera porta {seconds} segons de retard mentre {phase:spare_copy_phase}. Les vendes continuen.",
      },
    },
  },
  "backup.stream_retention_blocked": {
    en: "Your backup location is not being tidied: its marker could not be found, so old copies are being kept. Waitron tries again daily while the copy is running normally.",
    es: "No se está limpiando la ubicación de la copia de seguridad: no se ha encontrado su marcador, así que se conservan las copias antiguas. Waitron lo intenta de nuevo cada día mientras la copia funciona con normalidad.",
    "ca-ES":
      "Es conserven les còpies antigues a la ubicació de la còpia de seguretat perquè no s’ha trobat el marcador. Waitron ho torna a provar cada dia mentre la còpia funciona amb normalitat.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "Old copies on the standby box are not being tidied because their marker could not be found. Waitron tries again daily while the copy is running normally.",
        es: "No se están limpiando las copias antiguas del servidor en espera porque no se ha encontrado su marcador. Waitron lo intenta de nuevo cada día mientras la copia funciona con normalidad.",
        "ca-ES":
          "Es conserven les còpies antigues al servidor en espera perquè no s’ha trobat el marcador. Waitron ho torna a provar cada dia mentre la còpia funciona amb normalitat.",
      },
    },
  },
  "backup.stream_paused": {
    en: "The continuous copy is paused: your backup location could not be reached for so long that the box stopped copying to protect its disk. Sales continue.",
    es: "La copia continua está en pausa: no se ha podido contactar con la ubicación de la copia de seguridad durante tanto tiempo que el servidor ha dejado de copiar para proteger su disco. Las ventas continúan.",
    "ca-ES":
      "La còpia contínua està en pausa: ha passat tant de temps sense poder accedir a la ubicació de la còpia de seguretat que el servidor ha deixat de copiar per protegir el disc. Les vendes continuen.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box is paused: this box could not reach the standby for so long that it stopped copying to protect its disk. Sales continue.",
        es: "La copia en el servidor en espera está en pausa: este servidor no ha podido contactar con él durante tanto tiempo que ha dejado de copiar para proteger su disco. Las ventas continúan.",
        "ca-ES":
          "La còpia al servidor en espera està en pausa: ha passat tant de temps sense que aquest servidor hi pogués contactar que ha deixat de copiar per protegir el disc. Les vendes continuen.",
        "ca-ES-valencia":
          "La còpia al servidor en espera està en pausa: ha passat tant de temps sense que este servidor hi poguera contactar que ha deixat de copiar per protegir el disc. Les vendes continuen.",
      },
    },
  },
  "backup.stream_refused": {
    en: "The continuous copy was refused. {reason:bucket_copy_refusal} If another box replaced this one, switch this box off.",
    es: "Se ha rechazado la copia continua. {reason:bucket_copy_refusal} Si otro servidor sustituyó a este, apaga este servidor.",
    "ca-ES":
      "S’ha rebutjat la còpia contínua. {reason:bucket_copy_refusal} Si un altre servidor ha substituït aquest servidor, apaga aquest servidor.",
    "ca-ES-valencia":
      "S’ha rebutjat la còpia contínua. {reason:bucket_copy_refusal} Si un altre servidor ha substituït este servidor, apaga este servidor.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box was refused. {reason:standby_copy_refusal}",
        es: "Se ha rechazado la copia en el servidor en espera. {reason:standby_copy_refusal}",
        "ca-ES": "S’ha rebutjat la còpia al servidor en espera. {reason:standby_copy_refusal}",
      },
    },
  },
  "backup.stream_settings_unusable": {
    en: "{reason:bucket_copy_settings}",
    es: "{reason:bucket_copy_settings}",
    "ca-ES": "{reason:bucket_copy_settings}",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box has not started because this box's own configuration could not be used safely. Sales continue. This is a fault in Waitron or this box's installation, and restarting the box does not change it.",
        es: "La copia en el servidor en espera no se ha iniciado porque no se ha podido usar de forma segura la configuración del propio servidor. Las ventas continúan. Es un fallo de Waitron o de la instalación de este servidor, y reiniciar el servidor no lo cambia.",
        "ca-ES":
          "La còpia al servidor en espera no s’ha iniciat perquè no s’ha pogut fer servir amb seguretat la configuració del servidor mateix. Les vendes continuen. És una fallada de Waitron o de la instal·lació d’aquest servidor. Reiniciar-lo no ho resol.",
        "ca-ES-valencia":
          "La còpia al servidor en espera no s’ha iniciat perquè no s’ha pogut fer servir amb seguretat la configuració del servidor mateix. Les vendes continuen. És una fallada de Waitron o de la instal·lació d’este servidor. Reiniciar-lo no ho resol.",
      },
    },
  },
  "backup.stream_bucket_unusable": {
    en: "Your backup location is refusing this box: its access key may no longer work, or it may no longer support the check Waitron uses to stop two boxes overwriting each other's copy.",
    es: "Tu ubicación de la copia de seguridad está rechazando este servidor: puede que su clave de acceso ya no funcione, o que ya no admita la comprobación que usa Waitron para evitar que dos servidores sobrescriban la copia del otro.",
    "ca-ES":
      "La ubicació de la còpia de seguretat rebutja aquest servidor. Pot ser que la clau d’accés ja no funcioni o que la ubicació ja no admeti la comprovació amb què Waitron evita que dos servidors sobreescriguin la còpia de l’altre.",
    "ca-ES-valencia":
      "La ubicació de la còpia de seguretat rebutja este servidor. Pot ser que la clau d’accés ja no funcione o que la ubicació ja no admeta la comprovació amb què Waitron evita que dos servidors sobreescriguen la còpia de l’altre.",
    variants: {
      toSpare: {
        mode: "replace",
        en: "The standby box is not receiving the restaurant's data: this box cannot reach it, or the standby is refusing this box. Sales continue.",
        es: "El servidor en espera no está recibiendo los datos del restaurante: este servidor no consigue contactar con él, o el servidor en espera está rechazando este servidor. Las ventas continúan.",
        "ca-ES":
          "El servidor en espera no rep les dades del restaurant: aquest servidor no hi pot contactar o el servidor en espera el rebutja. Les vendes continuen.",
        "ca-ES-valencia":
          "El servidor en espera no rep les dades del restaurant: este servidor no hi pot contactar o el servidor en espera el rebutja. Les vendes continuen.",
      },
    },
  },
  "backup.stream_stopped": {
    en: "The continuous copy is stopped. New changes are not reaching it. Sales continue.{reason:bucket_copy_stop}",
    es: "La copia continua está detenida. Los cambios nuevos no llegan a la ubicación de la copia de seguridad. Las ventas continúan.{reason:bucket_copy_stop}",
    "ca-ES":
      "La còpia contínua està aturada. Els canvis nous no hi arriben. Les vendes continuen.{reason:bucket_copy_stop}",
    "ca-ES-valencia":
      "La còpia contínua està parada. Els canvis nous no hi arriben. Les vendes continuen.{reason:bucket_copy_stop}",
    variants: {
      numberedKeyRequired: {
        mode: "replace",
        en: "The continuous copy needs a new backup key.",
        es: "La copia continua necesita una nueva clave de las copias.",
        "ca-ES": "La còpia contínua necessita una clau nova de les còpies.",
      },
      toSpare: {
        mode: "replace",
        en: "The copy to the standby box is not running, so new changes are not reaching the standby box. Sales continue.{reason:bucket_copy_stop}",
        es: "La copia en el servidor en espera no está en marcha, así que los cambios nuevos no llegan al servidor en espera. Las ventas continúan.{reason:bucket_copy_stop}",
        "ca-ES":
          "La còpia al servidor en espera no funciona i els canvis nous no hi arriben. Les vendes continuen.{reason:bucket_copy_stop}",
      },
    },
  },
  "backup.sealed_state_failed": {
    en: "The box could not update the locked copy of its own keys and settings that it keeps with your data. A box rebuilt from your backup location might come back with out-of-date keys and settings, or without them if none were ever saved. {errorCode:sealed_state}",
    es: "El servidor no ha podido actualizar la copia cifrada de sus propias claves y ajustes que guarda junto con tus datos. Un servidor reconstruido desde tu ubicación de la copia de seguridad podría volver con claves y ajustes desactualizados, o sin ellos si nunca se llegaron a guardar. {errorCode:sealed_state}",
    "ca-ES":
      "El servidor no ha pogut actualitzar la còpia xifrada de les seves claus i ajustos que desa amb les teves dades. Un servidor reconstruït des de la ubicació de la còpia de seguretat podria tornar amb claus i ajustos desactualitzats, o sense si no s’han desat mai. {errorCode:sealed_state}",
    "ca-ES-valencia":
      "El servidor no ha pogut actualitzar la còpia xifrada de les seues claus i ajustos que guarda amb les teues dades. Un servidor reconstruït des de la ubicació de la còpia de seguretat podria tornar amb claus i ajustos desactualitzats, o sense si no s’han guardat mai. {errorCode:sealed_state}",
  },
  "storage.space_low": {
    en: "The box has {freeBytes:bytes} of disk space left. Everything still works, but if it fills up nothing can be saved. See what is using it on the Box status page.",
    es: "Al servidor le quedan {freeBytes:bytes} de espacio en disco. Todo sigue funcionando, pero si se llena no se podrá guardar nada. Mira qué ocupa espacio en Estado del servidor.",
    "ca-ES":
      "Al servidor li queden {freeBytes:bytes} d’espai al disc. Tot continua funcionant, però si el disc s’omple no es podrà desar res. Pots veure què ocupa espai a Estat del servidor.",
    "ca-ES-valencia":
      "Al servidor li queden {freeBytes:bytes} d’espai al disc. Tot continua funcionant, però si el disc s’omple no es podrà guardar res. Pots veure què ocupa espai a Estat del servidor.",
  },
  "storage.disk_full": {
    en: "The box is out of disk space: nothing can be saved.",
    es: "El servidor no tiene espacio en disco: no se puede guardar nada.",
    "ca-ES": "El disc del servidor és ple: no es pot desar res.",
    "ca-ES-valencia": "El disc del servidor està ple: no es pot guardar res.",
  },
  "append_only.triggers_restored": {
    en: "A record protection was missing at start and was put back.",
    es: "Faltaba una protección de registros al arrancar y se ha restablecido.",
    "ca-ES": "En engegar-se el servidor, faltava una protecció dels registres i s’ha restablert.",
    "ca-ES-valencia":
      "En arrancar el servidor, faltava una protecció dels registres i s’ha restablit.",
  },
  "restore.first_start_failed": {
    en: "This box could not finish setting itself up after the restore. Sales continue, but it will not copy to your backup location until it does. Each start tries again.",
    es: "Este servidor no ha podido terminar de configurarse después de la restauración. Las ventas continúan, pero no copiará a la ubicación de la copia de seguridad hasta que lo consiga. Cada arranque lo vuelve a intentar.",
    "ca-ES":
      "Aquest servidor no s’ha pogut acabar de configurar després de la restauració. Les vendes continuen, però el servidor no copiarà a la ubicació de la còpia de seguretat fins que no estigui configurat. Ho torna a provar cada cop que s’engega.",
    "ca-ES-valencia":
      "Este servidor no s’ha pogut acabar de configurar després de la restauració. Les vendes continuen, però el servidor no copiarà a la ubicació de la còpia de seguretat fins que no estiga configurat. Ho torna a provar cada vegada que arranca.",
  },
  "chain.verification_failed": {
    en: "When an invoice record was written, Waitron's check of the previous invoice record found a problem. The new record was still written, and sales and sending to the tax agency (AEAT) carry on. Keep the box running and note when this appeared.",
    es: "Al escribir un registro de facturación, la comprobación de Waitron del registro anterior ha encontrado un problema. El registro nuevo se ha escrito igualmente, y las ventas y los envíos a la AEAT continúan. Mantén el servidor encendido y anota cuándo ha aparecido esto.",
    "ca-ES":
      "En escriure un registre de facturació, la comprovació de Waitron ha detectat un problema en el registre anterior. El registre nou s’ha escrit igualment. Les vendes i els enviaments a l’AEAT continuen. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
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
    "ca-ES":
      "Fa {anchorAgeSeconds} segons que no es comprova el rellotge d’aquest servidor amb una font horària fiable.",
    "ca-ES-valencia":
      "Fa {anchorAgeSeconds} segons que no es comprova el rellotge d’este servidor amb una font horària fiable.",
  },
  "clock.corrected": {
    en: "The box's clock was set from {person}'s device: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
    es: "El reloj del servidor se puso con la hora del dispositivo de {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
    "ca-ES":
      "{person} ha ajustat el rellotge del servidor amb l’hora del seu dispositiu: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
    variants: {
      unverified: {
        mode: "replace",
        en: "The box tried to set its clock but could not confirm the change took. Before: {before:minute}. After: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        es: "El servidor intentó poner su reloj, pero no ha podido confirmar que el cambio se aplicara. Antes: {before:minute}. Después: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        "ca-ES":
          "El servidor ha intentat ajustar el rellotge, però no ha pogut confirmar que s’apliqués el canvi. Abans: {before:minute}. Després: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
        "ca-ES-valencia":
          "El servidor ha intentat ajustar el rellotge, però no ha pogut confirmar que s’aplicara el canvi. Abans: {before:minute}. Després: {after:minute} ({direction:clock_step_direction} {stepMs:duration}).",
      },
      byStaff: {
        mode: "replace",
        en: "The box's clock was set from till {device}, confirmed by {person}: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso con la hora de la caja {device}, confirmada por {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
        "ca-ES":
          "S’ha ajustat el rellotge del servidor amb l’hora de la caixa {device}, confirmada per {person}: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
      },
      bySetupAdmin: {
        mode: "replace",
        en: "The box's clock was set from the device showing the setup or restore page, by {person}: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración, por {person}: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
        "ca-ES":
          "{person} ha ajustat el rellotge del servidor amb l’hora del dispositiu que mostrava la pàgina de configuració o de restauració: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
      },
      bySetup: {
        mode: "replace",
        en: "The box's clock was set from the device showing the setup or restore page: {direction:clock_step_direction} {stepMs:duration} (before: {before:minute}, after: {after:minute}).",
        es: "El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración: {direction:clock_step_direction} {stepMs:duration} (antes: {before:minute}, después: {after:minute}).",
        "ca-ES":
          "S’ha ajustat el rellotge del servidor amb l’hora del dispositiu que mostrava la pàgina de configuració o de restauració: {direction:clock_step_direction} {stepMs:duration} (abans: {before:minute}, després: {after:minute}).",
      },
    },
  },
  "clock.unusable": {
    en: "The box's clock reads {clockAt:minute}, before 28 October 2024, so no sale can be recorded for the tax agency. If the box's time service is running, it puts the clock right by itself once it reaches a time server over the internet. Until then, or if the service is not running, an administrator can usually set it on the Box status page.",
    es: "El servidor marca {clockAt:minute}, antes del 28 de octubre de 2024, así que no se puede registrar ninguna venta en Hacienda. Si el servicio de hora del servidor funciona, corrige la hora solo en cuanto contacta con un servidor de hora por internet. Mientras tanto, o si el servicio no funciona, un administrador normalmente puede ponerla en hora en Estado del servidor.",
    "ca-ES":
      "El rellotge del servidor marca {clockAt:minute}, una data anterior al 28 d’octubre de 2024. Per això, no es pot registrar cap venda per a l’Agència Tributària. Si el servei d’hora funciona, posa el rellotge en hora tot sol quan contacta amb un servidor d’hora per internet. Mentrestant, o si el servei no funciona, normalment el pot posar en hora un administrador a Estat del servidor.",
    "ca-ES-valencia":
      "El rellotge del servidor marca {clockAt:minute}, una data anterior al 28 d’octubre de 2024. Per això, no es pot registrar cap venda per a l’Agència Tributària. Si el servici d’hora funciona, posa el rellotge en hora tot sol quan contacta amb un servidor d’hora per internet. Mentrestant, o si el servici no funciona, normalment el pot posar en hora un administrador a Estat del servidor.",
  },
  "clock.peer_disagrees": {
    en: "A connected device's clock and this box's clock differ by {differenceMs:duration}. Check the date and time on this box and the connected devices.",
    es: "El reloj de un dispositivo conectado y el reloj de este servidor difieren en {differenceMs:duration}. Comprueba la fecha y la hora de este servidor y de los dispositivos conectados.",
    "ca-ES":
      "Hi ha una diferència de {differenceMs:duration} entre el rellotge d’un dispositiu connectat i el d’aquest servidor. Comprova la data i l’hora del servidor i dels dispositius connectats.",
    "ca-ES-valencia":
      "Hi ha una diferència de {differenceMs:duration} entre el rellotge d’un dispositiu connectat i el d’este servidor. Comprova la data i l’hora del servidor i dels dispositius connectats.",
    variants: {
      peer: {
        mode: "replace",
        en: "The spare box's clock and this box's clock differ by {differenceMs:duration}. Check the date and time on both boxes.",
        es: "El reloj del servidor de reserva y el reloj de este servidor difieren en {differenceMs:duration}. Comprueba la fecha y la hora de ambos servidores.",
        "ca-ES":
          "Hi ha una diferència de {differenceMs:duration} entre el rellotge del servidor en espera i el d’aquest servidor. Comprova la data i l’hora de tots dos servidors.",
        "ca-ES-valencia":
          "Hi ha una diferència de {differenceMs:duration} entre el rellotge del servidor en espera i el d’este servidor. Comprova la data i l’hora dels dos servidors.",
      },
    },
  },
  "clock.disagrees": {
    en: "{count} devices agree that the time is {deviceAt:minute}, but the box's clock reads {boxAt:minute}. Check the box's date and time on the Box status page.",
    es: "{count} dispositivos coinciden en que marcan {deviceAt:minute}, pero el servidor marca {boxAt:minute}. Comprueba la fecha y la hora del servidor en Estado del servidor.",
    "ca-ES":
      "{count} dispositius coincideixen que l’hora és {deviceAt:minute}, però el servidor marca {boxAt:minute}. Comprova la data i l’hora a Estat del servidor.",
    "ca-ES-valencia":
      "{count} dispositius coincidixen que l’hora és {deviceAt:minute}, però el servidor marca {boxAt:minute}. Comprova la data i l’hora a Estat del servidor.",
  },
  "clock.unconfirmed": {
    en: "{cause:clock_unconfirmed}",
    es: "{cause:clock_unconfirmed}",
    "ca-ES": "{cause:clock_unconfirmed}",
    variants: {
      hostSilent: {
        mode: "append",
        en: "{cause:clock_unconfirmed_host_silent}",
        es: "{cause:clock_unconfirmed_host_silent}",
        "ca-ES": "{cause:clock_unconfirmed_host_silent}",
      },
    },
  },
  "sif.identity_change_blocked": {
    en: "The box could not open its new fiscal installation for the new software producer, so it is not taking payments. It keeps trying.",
    es: "El servidor no ha podido abrir su nueva instalación fiscal para el productor del software nuevo, así que no acepta cobros. Lo sigue intentando.",
    "ca-ES":
      "El servidor no ha pogut obrir la nova instal·lació fiscal del nou productor del programari. Els cobraments estan en espera. Ho continua intentant.",
  },
  "clock.sync_off": {
    en: "{reason:clock_sync_off}",
    es: "{reason:clock_sync_off}",
    "ca-ES": "{reason:clock_sync_off}",
  },
  "clock.jump_detected": {
    en: "This device's clock went backwards: it changed by {wallClockDeltaSeconds} seconds. Check its date and time.",
    es: "La hora de este servidor ha retrocedido: ha cambiado {wallClockDeltaSeconds} segundos. Revisa su fecha y hora.",
    "ca-ES":
      "El rellotge d’aquest servidor ha anat enrere: l’hora ha canviat {wallClockDeltaSeconds} segons. Comprova’n la data i l’hora.",
    "ca-ES-valencia":
      "El rellotge d’este servidor ha anat arrere: l’hora ha canviat {wallClockDeltaSeconds} segons. Comprova’n la data i l’hora.",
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
    en: "The correction was refused because its invoice reference or correction flag is invalid.",
    es: "La subsanación se ha rechazado porque la referencia de la factura o la marca de subsanación no es válida.",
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
    en: "{count} fiscal records need someone to decide what to do. They are on Fiscal filing, with any answer from AEAT.",
    es: "{count} registros fiscales necesitan que alguien decida qué hacer. Están en Remisión a la AEAT, con la respuesta de la AEAT si la hay.",
    "ca-ES":
      "{count} registres fiscals necessiten una decisió. Són a «Enviament fiscal», amb la resposta de l’AEAT si n’hi ha.",
    one: {
      param: "count",
      en: "1 fiscal record needs someone to decide what to do. It is on Fiscal filing, with any answer from AEAT.",
      es: "1 registro fiscal necesita que alguien decida qué hacer. Está en Remisión a la AEAT, con la respuesta de la AEAT si la hay.",
      "ca-ES":
        "1 registre fiscal necessita una decisió. És a «Enviament fiscal», amb la resposta de l’AEAT si n’hi ha.",
    },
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
    en: "The card amount differs.",
    es: "El importe de la tarjeta no coincide.",
    "ca-ES": "L’import de la targeta no coincideix.",
    "ca-ES-valencia": "L’import de la targeta no coincidix.",
    items: {
      param: "payments",
      en: "Order {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron requested {requestedAmount:money}; the card provider reported {reportedAmount:money}.",
      es: "Pedido {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron solicitó {requestedAmount:money}; el proveedor de pagos indicó {reportedAmount:money}.",
      "ca-ES":
        "Comanda {orderNumber}, {provider:card_provider} {externalRef} (Waitron {paymentRef}): Waitron va sol·licitar {requestedAmount:money} i el proveïdor va indicar {reportedAmount:money}.",
    },
  },
  "payment.affiliate_rejected": {
    en: "SumUp rejected Waitron's partner key for payment {paymentRef}. Waitron retried without it.",
    es: "SumUp rechazó la clave de socio de Waitron para el pago {paymentRef}. Waitron volvió a intentarlo sin ella.",
    "ca-ES":
      "SumUp ha rebutjat la clau de soci de Waitron per al pagament {paymentRef}. Waitron ho ha tornat a intentar sense la clau.",
  },
  "payment.pending_outcome_unactionable": {
    en: `Check card payment {paymentRef} and any refunds in the provider's own dashboard before charging again. If it is listed on Check card payments in Sales and tax, review it there.${MORE_EN}`,
    es: `Comprueba el pago con tarjeta {paymentRef} y sus devoluciones en el panel del proveedor antes de volver a cobrar. Si aparece en Comprobar pagos con tarjeta, en Ventas e impuestos, revísalo allí.${MORE_ES}`,
    "ca-ES": `Comprova el pagament amb targeta {paymentRef} i les possibles devolucions al tauler del proveïdor abans de tornar a cobrar. Si apareix a «Comprova els pagaments amb targeta», dins de «Vendes i impostos», revisa’l allà.${MORE_CA}`,
  },
  "payment.bill_settle_failed": {
    en: `A card payment of {amount:money} towards a bill was charged, but Waitron could not record it or issue the bill's invoice. Until it is recorded, the bill cannot be invoiced and what it charges cannot be changed. Waitron tries again by itself; to try now, open Check card payments in Sales and tax and, under Bill payments and refunds awaiting a card provider, press Check with provider. If recording keeps failing, this is a fault in Waitron or this box. Keep the order and payment details. Do not charge the card again.${MORE_EN}`,
    es: `Se cobró con tarjeta un pago de {amount:money} a cuenta de una cuenta, pero Waitron no ha podido registrarlo ni emitir la factura de la cuenta. Hasta que se registre, la cuenta no se puede facturar y no se puede cambiar su importe. Waitron lo vuelve a intentar por sí solo; para intentarlo ya, abre Comprobar pagos con tarjeta en Ventas e impuestos y, en Pagos de cuentas y devoluciones pendientes del proveedor de tarjetas, pulsa Consultar al proveedor. Si el registro sigue fallando, es un fallo de Waitron o de este servidor. Conserva los datos del pedido y del cobro. No vuelvas a cobrar la tarjeta.${MORE_ES}`,
    "ca-ES": `S’ha fet un cobrament amb targeta de {amount:money} per pagar un compte, però Waitron no ha pogut registrar el pagament ni emetre la factura del compte. Fins que es registri, no es pot facturar el compte ni canviar-ne l’import. Waitron ho torna a intentar automàticament. Per tornar-ho a intentar ara, obre «Comprova els pagaments amb targeta» dins de «Vendes i impostos» i prem «Comprova amb el proveïdor» a «Pagaments i devolucions de comptes pendents del proveïdor». Si el registre continua fallant, hi ha un problema amb Waitron o amb aquest servidor. Conserva les dades de la comanda i del pagament. No tornis a cobrar la targeta.${MORE_CA}`,
    "ca-ES-valencia": `S’ha fet un cobrament amb targeta de {amount:money} per pagar un compte, però Waitron no ha pogut registrar el pagament ni emetre la factura del compte. Fins que es registre, no es pot facturar el compte ni canviar-ne l’import. Waitron ho torna a intentar automàticament. Per tornar-ho a intentar ara, obri «Comprova els pagaments amb targeta» dins de «Vendes i impostos» i prem «Comprova amb el proveïdor» a «Pagaments i devolucions de comptes pendents del proveïdor». Si el registre continua fallant, hi ha un problema amb Waitron o amb este servidor. Conserva les dades de la comanda i del pagament. No tornes a cobrar la targeta.${MORE_CA}`,
  },
  "payment.tender_refund_unresolved": {
    en: `A card refund of {amount:money} has been waiting for over an hour for the card provider to show what happened. Check the refund in the provider's own dashboard, and record the outcome it confirms. The original invoice is unchanged.${MORE_EN}`,
    es: `Una devolución de {amount:money} lleva más de una hora esperando a que el proveedor de pagos muestre qué pasó. Comprueba la devolución en el panel del proveedor y registra el resultado que confirme. La factura original no cambia.${MORE_ES}`,
    "ca-ES": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indiqui el resultat. Comprova la devolució al tauler del proveïdor i registra el resultat que et confirmi. La factura original es manté.${MORE_CA}`,
    "ca-ES-valencia": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indique el resultat. Comprova la devolució al tauler del proveïdor i registra el resultat que et confirme. La factura original es manté.${MORE_CA}`,
  },
  "payment.tender_refund_outcome_conflict": {
    en: `The card provider's evidence for a refund of {amount:money} conflicts with a refund already recorded here. Check the payment and refund in the provider's own dashboard before resolving it.${MORE_EN}`,
    es: `La información del proveedor sobre una devolución de {amount:money} contradice una devolución ya registrada aquí. Comprueba el pago y la devolución en el panel del proveedor antes de resolverla.${MORE_ES}`,
    "ca-ES": `Les dades del proveïdor sobre una devolució de {amount:money} contradiuen una devolució que Waitron ja té registrada. Comprova el pagament i la devolució al tauler del proveïdor abans de resoldre el cas.${MORE_CA}`,
  },
  "payment.refund_outcome_conflict": {
    en: `The card provider shows a refund of {amount:money} as made, which Waitron had already recorded as not made. Waitron has changed nothing: the money was refunded to the payer, so check the bill's payments against the provider's own dashboard.${MORE_EN}`,
    es: `El proveedor de pagos muestra como hecha una devolución de {amount:money} que Waitron ya había registrado como no hecha. Waitron no ha cambiado nada: el dinero se devolvió al cliente, así que revisa los pagos de la cuenta en el panel del proveedor.${MORE_ES}`,
    "ca-ES": `El proveïdor indica que s’ha fet una devolució de {amount:money} que Waitron ja havia registrat com a no feta. Waitron no ha canviat res. Els diners s’han retornat a qui va pagar. Compara els pagaments del compte amb els del tauler del proveïdor.${MORE_CA}`,
  },
  "payment.refund_unresolved": {
    en: `A card refund of {amount:money} has been waiting for over an hour for the card provider to show what happened. Until then its bill cannot take payments or be invoiced, and what it charges cannot be changed.${MORE_EN}`,
    es: `Una devolución con tarjeta de {amount:money} lleva más de una hora esperando a que el proveedor de pagos muestre qué pasó. Hasta entonces, su cuenta no admite cobros ni se puede facturar, y no se puede cambiar su importe.${MORE_ES}`,
    "ca-ES": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indiqui el resultat. Fins aleshores, el compte no admet cobraments, no es pot facturar i no se’n pot canviar l’import.${MORE_CA}`,
    "ca-ES-valencia": `Fa més d’una hora que una devolució amb targeta de {amount:money} espera que el proveïdor n’indique el resultat. Fins aleshores, el compte no admet cobraments, no es pot facturar i no se’n pot canviar l’import.${MORE_CA}`,
  },
  "payment.reconcile_unsettled": {
    en: `A check found {count} card payments not confirmed in the card provider's records.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta que no constan en los registros del proveedor.${MORE_ES}${NOT_FIXED_ES}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments amb targeta que el proveïdor no té confirmats als seus registres.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_lost_settlement": {
    en: `A check found {count} payments the card provider says were paid, but that never finished here. Check those orders.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos que el proveedor de pagos indica como cobrados, pero que aquí no se completaron. Revisa esos pedidos.${MORE_ES}${NOT_FIXED_ES}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments que el proveïdor dona per cobrats però que no s’han completat a Waitron. Revisa les comandes corresponents.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_orphan": {
    en: `A check found {count} card payments taken for orders that were already closed or abandoned. Some may not be refunded automatically; check each payment.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta de pedidos ya cerrados o abandonados. Algunos pueden no devolverse automáticamente; revisa cada pago.${MORE_ES}${NOT_FIXED_ES}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments amb targeta de comandes que ja estaven tancades o abandonades quan es van cobrar. Pot ser que alguns no es retornin automàticament. Revisa cada pagament.${MORE_CA}${NOT_FIXED_CA}`,
    "ca-ES-valencia": `Una comprovació ha trobat {count} pagaments amb targeta de comandes que ja estaven tancades o abandonades quan es van cobrar. Pot ser que alguns no es retornen automàticament. Revisa cada pagament.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_missing_local": {
    en: `A check found {count} payments reported by the card provider with no matching completed payment here.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos indicados por el proveedor sin un pago completado correspondiente aquí.${MORE_ES}${NOT_FIXED_ES}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments indicats pel proveïdor sense cap pagament completat que hi correspongui aquí.${MORE_CA}${NOT_FIXED_CA}`,
    "ca-ES-valencia": `Una comprovació ha trobat {count} pagaments indicats pel proveïdor sense cap pagament completat que hi corresponga ací.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_drift": {
    en: `A check found {count} card payments with a different amount in the card provider's records than recorded here.${MORE_EN}${NOT_FIXED_EN}`,
    es: `Una comprobación encontró {count} pagos con tarjeta con un importe distinto en los registros del proveedor y aquí.${MORE_ES}${NOT_FIXED_ES}`,
    "ca-ES": `Una comprovació ha trobat {count} pagaments amb targeta amb un import diferent als registres del proveïdor i als de Waitron.${MORE_CA}${NOT_FIXED_CA}`,
  },
  "payment.reconcile_held": {
    one: {
      param: "count",
      en: "1 card payment for a closed order has a different amount in the card provider's records than recorded here. Waitron will not refund it. Record what was done on Check card payments in Sales and tax.",
      es: "1 pago con tarjeta de un pedido cerrado tiene un importe distinto en los registros del proveedor y aquí. Waitron no lo devolverá. Registra qué se hizo en Comprobar pagos con tarjeta, en Ventas e impuestos.",
      "ca-ES":
        "1 pagament amb targeta d’una comanda tancada té un import diferent als registres del proveïdor i als de Waitron. Waitron no el retornarà. Registra què s’ha fet a «Comprova els pagaments amb targeta», dins de «Vendes i impostos».",
    },
    en: "{count} card payments for closed orders have a different amount in the card provider's records than recorded here. Waitron will not refund them. Record what was done with each on Check card payments in Sales and tax.",
    es: "{count} pagos con tarjeta de pedidos cerrados tienen un importe distinto en los registros del proveedor y aquí. Waitron no los devolverá. Registra qué se hizo con cada uno en Comprobar pagos con tarjeta, en Ventas e impuestos.",
    "ca-ES":
      "{count} pagaments amb targeta de comandes tancades tenen un import diferent als registres del proveïdor i als de Waitron. Waitron no els retornarà. Registra què s’ha fet amb cadascun a «Comprova els pagaments amb targeta», dins de «Vendes i impostos».",
  },
  "payment.reconcile_remediation_failed": {
    en: `Automatic refunds failed for {count} card payments. Waitron will not try them again; refund them in the card provider's own dashboard.${MORE_EN}`,
    es: `Las devoluciones automáticas han fallado en {count} pagos con tarjeta. Waitron no las volverá a intentar; devuélvelos desde el panel del proveedor.${MORE_ES}`,
    "ca-ES": `Han fallat les devolucions automàtiques de {count} pagaments amb targeta. Waitron no les tornarà a intentar. Fes les devolucions al tauler del proveïdor.${MORE_CA}`,
  },
  "invoice_correction.unfinished": {
    en: `{moneyBack:money} was refunded to a customer over an hour ago, but that refund is not finished, so nothing has been issued for it. On a till, open Find a bill, tap the refunds strip at the top and choose it: refund the rest, or press Stop here or Finish. If none of these can be pressed, follow what it says, then press Check again there.${MORE_EN}`,
    es: `Hace más de una hora se devolvieron {moneyBack:money} a un cliente, pero esa devolución no está terminada, así que no se ha emitido el documento de esa devolución. En una caja, abre Buscar cuenta, toca la franja de devoluciones de arriba y elígela: devuelve el resto, o pulsa Parar aquí o Terminar. Si no se puede pulsar ninguna de estas opciones, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
  },
  "invoice_correction.filing_refused": {
    en: `{moneyBack:money} was refunded to a customer, but the document for it could not be issued. Do not refund it again. On a till, open Find a bill, tap the refunds strip at the top and choose it. If it offers Finish, press it. If not, follow what it says, then press Check again there.${MORE_EN}`,
    es: `Se devolvieron {moneyBack:money} a un cliente, pero no se ha podido emitir el documento de esa devolución. No vuelvas a devolver el dinero. En una caja, abre Buscar cuenta, toca la franja de devoluciones de arriba y elígela. Si ofrece Terminar, púlsalo. Si no, sigue lo que indica y pulsa allí Comprobar de nuevo.${MORE_ES}`,
  },
  "route.dish_not_sent": {
    en: "Dishes from paid order {orderNumber} could not be sent to a prep station: {dishes}. Dishes can be left without a destination if a station is closed without a replacement or no default station is active.",
    es: "No se pudieron enviar a una estación de preparación estos platos del pedido pagado {orderNumber}: {dishes}. Los platos pueden quedarse sin destino si una estación está cerrada sin sustituta o no hay ninguna estación predeterminada activa.",
    "ca-ES":
      "No s’han pogut enviar a cap estació de preparació aquests plats de la comanda pagada {orderNumber}: {dishes}. Els plats poden quedar-se sense destinació si una estació està tancada i no té substituta o si no hi ha cap estació predeterminada activa.",
    "ca-ES-valencia":
      "No s’han pogut enviar a cap estació de preparació estos plats de la comanda pagada {orderNumber}: {dishes}. Els plats poden quedar-se sense destinació si una estació està tancada i no té substituta o si no hi ha cap estació predeterminada activa.",
    variants: {
      allergyUnanswered: {
        mode: "replace",
        en: "The dishes on paid order {orderNumber} were held because the table's allergy question was unanswered: {dishes}.",
        es: "Los platos del pedido pagado {orderNumber} quedaron pendientes porque faltaba responder a la pregunta sobre alergias de la mesa: {dishes}.",
        "ca-ES":
          "Els plats de la comanda pagada {orderNumber} han quedat en espera perquè faltava respondre a la pregunta sobre al·lèrgies de la taula: {dishes}.",
      },
    },
  },
  "route.released_at_closed_station": {
    en: "Order {orderNumber}: Waitron sent {dishes} to {station}, which is closed or disabled. Later affected dishes may be missing from this alert.",
    es: "Pedido {orderNumber}: Waitron envió {dishes} a {station}, que está cerrada o deshabilitada. Puede haber más platos afectados que no aparezcan en esta alerta.",
    "ca-ES":
      "Comanda {orderNumber}: Waitron ha enviat {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguin en aquest avís.",
    "ca-ES-valencia":
      "Comanda {orderNumber}: Waitron ha enviat {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguen en este avís.",
  },
  "route.waiting_at_closed_station": {
    en: "Order {orderNumber}: the pass is still waiting to send {dishes} to {station}, which is closed or disabled. Later affected dishes may be missing from this alert. The pass’s Fire sends side dishes to {station}.",
    es: "Pedido {orderNumber}: el pase aún tiene pendiente enviar {dishes} a {station}, que está cerrada o deshabilitada. Puede haber más platos afectados que no aparezcan en esta alerta. La acción «Marchar» del pase envía las guarniciones a {station}.",
    "ca-ES":
      "Comanda {orderNumber}: el passe encara ha d’enviar {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguin en aquest avís. Al passe, «Envia ara» envia les guarnicions a {station}.",
    "ca-ES-valencia":
      "Comanda {orderNumber}: el passe encara ha d’enviar {dishes} a {station}, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguen en este avís. Al passe, «Envia ara» envia les guarnicions a {station}.",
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
    en: "{count:count} print jobs are stuck at “{printer}”.",
    es: "{count:count} trabajos de impresión atascados en «{printer}».",
    "ca-ES": "Treballs d’impressió encallats a «{printer}»: {count:count}.",
    one: {
      param: "count",
      en: "1 print job is stuck at “{printer}”.",
      es: "1 trabajo de impresión atascado en «{printer}».",
      "ca-ES": "1 treball d’impressió encallat a «{printer}».",
    },
  },
  "invoice_delivery.failed": {
    en: "Full invoice {invoice} has not reached its customer: it has not been emailed or printed.",
    es: "La factura completa {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
    variants: {
      ...receiptVariants((en, es, ca) => ({
        en: `${en} {invoice} has not reached its customer: it has not been emailed or printed.`,
        es: `${es} {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.`,
        "ca-ES": `${ca} {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.`,
        "ca-ES-valencia": `${ca} {invoice} no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.`,
      })),
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} has not reached its customer: it has not been emailed or printed.",
        es: "La corrección de factura {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} has not reached its customer: it has not been emailed or printed.",
        es: "La corrección de factura por sustitución {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} has not reached its customer: it has not been emailed or printed.",
        es: "La factura de anulación {invoice} no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      },
    },
  },
  "invoice_delivery.uncertain": {
    en: "Full invoice {invoice} may not have reached its customer. Check before sending it again.",
    es: "Puede que la factura completa {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
    variants: {
      ...receiptVariants((en, es, ca) => ({
        en: `${en} {invoice} may not have reached its customer.`,
        es: `Puede que ${lowerFirst(es)} {invoice} no haya llegado a su cliente.`,
        "ca-ES": `Pot ser que ${lowerFirst(ca)} {invoice} no hagi arribat al client.`,
        "ca-ES-valencia": `Pot ser que ${lowerFirst(ca)} {invoice} no haja arribat al client.`,
      })),
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} may not have reached its customer. Check before sending it again.",
        es: "Puede que la corrección de factura {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} may not have reached its customer. Check before sending it again.",
        es: "Puede que la corrección de factura por sustitución {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} may not have reached its customer. Check before sending it again.",
        es: "Puede que la factura de anulación {invoice} no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
      },
    },
  },
  "invoice_delivery.office_printer_unclaimed": {
    en: "Full invoice {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
    es: "La factura completa {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
        es: "La corrección de factura {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
        es: "La corrección de factura por sustitución {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} is waiting for office printer “{printer}”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
        es: "La factura de anulación {invoice} está esperando a la impresora de oficina «{printer}» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
      },
    },
  },
  "invoice_delivery.held": {
    en: "Full invoice {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
    es: "La factura completa {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
        es: "La corrección de factura {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
        es: "La corrección de factura por sustitución {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} is waiting at office printer “{printer}”. {hold:printer_hold} The invoice will then print by itself: do not print it again.",
        es: "La factura de anulación {invoice} está esperando en la impresora de oficina «{printer}». {hold:printer_hold} Después la factura se imprimirá sola: no la vuelvas a imprimir.",
      },
    },
  },
  "invoice_delivery.uncertain_held": {
    en: "Full invoice {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
    es: "Puede que la factura completa {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
        es: "Puede que la corrección de factura {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
        es: "Puede que la corrección de factura por sustitución {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} may still print on office printer “{printer}”: the printer was holding it when Waitron lost track of it.",
        es: "Puede que la factura de anulación {invoice} aún se imprima en la impresora de oficina «{printer}»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
      },
    },
  },
  "invoice_delivery.queued_behind_hold": {
    en: "Full invoice {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open the order on the till.",
    es: "La factura completa {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, abre el pedido en el TPV.",
    variants: {
      corrective: {
        mode: "replace",
        en: "Invoice correction {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Find a bill on a till.",
        es: "La corrección de factura {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Buscar cuenta en un TPV.",
      },
      replacement: {
        mode: "replace",
        en: "Replacement invoice correction {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Find a bill on a till.",
        es: "La corrección de factura por sustitución {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Buscar cuenta en un TPV.",
      },
      cancellation: {
        mode: "replace",
        en: "Cancellation invoice {invoice} is waiting for office printer “{printer}”, which is holding an earlier job. {hold:printer_hold} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Find a bill on a till.",
        es: "La factura de anulación {invoice} está esperando a la impresora de oficina «{printer}», que tiene retenido un trabajo anterior. {hold:printer_hold} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Buscar cuenta en un TPV.",
      },
    },
  },
  "device.battery_low": {
    en: "Device “{device}” battery is low ({percent:percent}). Charge it.",
    es: "La batería del dispositivo «{device}» está baja ({percent:percent}). Cárgalo.",
    "ca-ES": "Queda poca bateria al dispositiu «{device}» ({percent:percent}). Carrega’l.",
  },
  "reader.battery_low": {
    en: "Card reader “{reader}” battery is low ({percent:percent}). Charge it to avoid interruptions at the till.",
    es: "La batería del lector de tarjetas «{reader}» está baja ({percent:percent}). Cárgalo para evitar interrupciones en la caja.",
    "ca-ES":
      "Queda poca bateria al lector de targetes «{reader}» ({percent:percent}). Carrega’l per evitar interrupcions a la caixa.",
    "ca-ES-valencia":
      "Queda poca bateria al lector de targetes «{reader}» ({percent:percent}). Carrega’l per a evitar interrupcions en la caixa.",
  },
  "reader.status_unavailable": {
    en: "Waitron could not check card reader “{reader}”.",
    es: "Waitron no ha podido comprobar el lector de tarjetas «{reader}».",
    "ca-ES": "Waitron no ha pogut comprovar el lector de targetes «{reader}».",
  },
  "reader.offline": {
    en: "“{reader}” is offline.",
    es: "«{reader}» está sin conexión.",
    "ca-ES": "«{reader}» està sense connexió.",
  },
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
      readonly words: Readonly<Record<string, Words>>;
      readonly otherwise: Words;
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
        "ca-ES":
          "Un altre servidor pot estar desant la còpia d’aquest local a la mateixa ubicació de la còpia de seguretat. Fes servir «Canvia la ubicació de la còpia de seguretat» a Còpies de seguretat només si saps que aquest servidor dona servei al local.",
        "ca-ES-valencia":
          "Un altre servidor pot estar guardant la còpia d’este local a la mateixa ubicació de la còpia de seguretat. Fes servir «Canvia la ubicació de la còpia de seguretat» a Còpies de seguretat només si saps que este servidor dona servei al local.",
      },
      pointer_newer_term: COPY_NEWER_CLAIM,
    },
    otherwise: COPY_REFUSED,
  },
  standby_copy_refusal: {
    words: {
      pointer_changed: {
        en: "Another box may be writing the copy to the standby. If this box restarts, it can take over the copy from the other box.",
        es: "Puede que otro servidor esté copiando los datos al servidor en espera. Si este servidor se reinicia, puede tomar el relevo de la copia del otro servidor.",
        "ca-ES":
          "Un altre servidor pot estar copiant les dades al servidor en espera. Si aquest servidor es reinicia, pot prendre el relleu de la còpia de l’altre servidor.",
        "ca-ES-valencia":
          "Un altre servidor pot estar copiant les dades al servidor en espera. Si este servidor es reinicia, pot prendre el relleu de la còpia de l’altre servidor.",
      },
      pointer_newer_term: COPY_NEWER_CLAIM,
    },
    otherwise: COPY_REFUSED,
  },
  bucket_copy_settings: {
    words: {
      folder_in_use: {
        en: "The continuous copy has not started because this folder in your backup location holds a copy Waitron cannot use.",
        es: "La copia continua no se ha iniciado porque esta carpeta de la ubicación de la copia de seguridad contiene una copia que Waitron no puede usar.",
        "ca-ES":
          "La còpia contínua no s’ha iniciat perquè aquesta carpeta de la ubicació de la còpia de seguretat conté una còpia que Waitron no pot fer servir.",
        "ca-ES-valencia":
          "La còpia contínua no s’ha iniciat perquè esta carpeta de la ubicació de la còpia de seguretat conté una còpia que Waitron no pot fer servir.",
      },
    },
    otherwise: {
      en: "The continuous copy has not started because its settings could not be used safely.",
      es: "La copia continua no se ha iniciado porque no se han podido usar sus ajustes de forma segura.",
      "ca-ES":
        "La còpia contínua no s’ha iniciat perquè no s’han pogut fer servir els seus ajustos amb seguretat.",
    },
  },
  // These sentences extend the stopped-copy message only for a recognised reason.
  bucket_copy_stop: {
    words: {
      supervisor_failed: {
        en: " The copy service failed.",
        es: " Ha fallado el servicio de copia.",
        "ca-ES": " Ha fallat el servei de còpia.",
      },
      start_failed: {
        en: " The box could not start the copy.",
        es: " El servidor no ha podido iniciar la copia.",
        "ca-ES": " El servidor no ha pogut iniciar la còpia.",
      },
      litestream_unavailable: {
        en: " The box could not run the copy program.",
        es: " El servidor no ha podido ejecutar el programa de copia.",
        "ca-ES": " El servidor no ha pogut executar el programa de còpia.",
      },
      reseal_required: {
        en: " The box could not prepare the recovery data.",
        es: " El servidor no ha podido preparar los datos de recuperación.",
        "ca-ES": " El servidor no ha pogut preparar les dades de recuperació.",
      },
      no_membership: {
        en: " The box has no record linking it to this venue.",
        es: " El servidor no tiene un registro que lo vincule a este local.",
        "ca-ES": " El servidor no té cap registre que el vinculi amb aquest local.",
        "ca-ES-valencia": " El servidor no té cap registre que el vincule amb este local.",
      },
      pointer_missing: {
        en: " The box could not find or create the copy marker.",
        es: " El servidor no ha podido encontrar ni crear el marcador de la copia.",
        "ca-ES": " El servidor no ha pogut trobar ni crear el marcador de la còpia.",
      },
    },
    otherwise: { en: "", es: "" },
  },
  spare_copy_phase: {
    words: {
      upload: {
        en: "changes wait to be sent to the spare",
        es: "hay cambios pendientes de enviar al servidor de reserva",
        "ca-ES": "hi ha canvis pendents d’enviar al servidor en espera",
      },
      apply: {
        en: "received changes wait to be applied",
        es: "hay cambios recibidos pendientes de aplicar",
        "ca-ES": "hi ha canvis rebuts pendents d’aplicar",
      },
    },
    otherwise: {
      en: "the copy is pending",
      es: "la copia está pendiente",
      "ca-ES": "la còpia està pendent",
    },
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
    otherwise: { en: "Card provider", es: "Proveedor de pagos", "ca-ES": "Proveïdor de pagaments" },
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
        "ca-ES":
          "Falten fitxers del servidor que tota còpia ha d’incloure. És una fallada de Waitron o del disc d’aquest servidor, o bé els ha eliminat un altre programa.",
        "ca-ES-valencia":
          "Falten fitxers del servidor que tota còpia ha d’incloure. És una fallada de Waitron o del disc d’este servidor, o bé els ha eliminat un altre programa.",
      },
    },
    otherwise: {
      en: "Waitron tries again at the next scheduled backup. If this message stays, this is a fault in Waitron or this box.",
      es: "Waitron lo vuelve a intentar en la próxima copia programada. Si el mensaje sigue, es un fallo de Waitron o de este servidor.",
      "ca-ES":
        "Waitron ho torna a provar amb la pròxima còpia programada. Si el missatge continua apareixent, és una fallada de Waitron o d’aquest servidor.",
      "ca-ES-valencia":
        "Waitron ho torna a provar amb la pròxima còpia programada. Si el missatge continua apareixent, és una fallada de Waitron o d’este servidor.",
    },
  },
  sealed_state: {
    words: {
      "storage.disk_full": {
        en: "The box's disk is full.",
        es: "El disco del servidor está lleno.",
        "ca-ES": "El disc del servidor és ple.",
        "ca-ES-valencia": "El disc del servidor està ple.",
      },
      "recovery.state_incomplete": {
        en: "Sales continue. Some of the box's own files that the copy must include are missing. This is a fault in Waitron or this box's disk, or a program other than Waitron removed them.",
        es: "Las ventas continúan. Faltan algunos archivos propios del servidor que la copia debe incluir. Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron los ha quitado.",
        "ca-ES":
          "Les vendes continuen. Falten fitxers del servidor que la còpia ha d’incloure. És una fallada de Waitron o del disc d’aquest servidor, o bé els ha eliminat un altre programa.",
        "ca-ES-valencia":
          "Les vendes continuen. Falten fitxers del servidor que la còpia ha d’incloure. És una fallada de Waitron o del disc d’este servidor, o bé els ha eliminat un altre programa.",
      },
    },
    otherwise: {
      en: "Sales continue. Each start tries again.",
      es: "Las ventas continúan. Cada arranque lo vuelve a intentar.",
      "ca-ES": "Les vendes continuen. El servidor ho torna a provar cada cop que s’engega.",
      "ca-ES-valencia":
        "Les vendes continuen. El servidor ho torna a provar cada vegada que arranca.",
    },
  },
  // Why the box's time service is not keeping its clock right, by the `reason` param of
  // `clock.sync_off`. `unreachable` names no install step: the person reading it has no terminal.
  clock_sync_off: {
    words: {
      off: {
        en: "The box's time service is switched off, so nothing keeps its clock right.",
        es: "El servicio de hora del servidor está desactivado, así que nada mantiene su reloj en hora.",
        "ca-ES": "El servei d’hora del servidor està desactivat. Res no manté el rellotge en hora.",
        "ca-ES-valencia":
          "El servici d’hora del servidor està desactivat. Res no manté el rellotge en hora.",
      },
      stopped: {
        en: "The box's time service is on but not running, so nothing keeps its clock right.",
        es: "El servicio de hora del servidor está activado pero no funciona, así que nada mantiene su reloj en hora.",
        "ca-ES":
          "El servei d’hora del servidor està activat però no funciona. Res no manté el rellotge en hora.",
        "ca-ES-valencia":
          "El servici d’hora del servidor està activat però no funciona. Res no manté el rellotge en hora.",
      },
      unsynchronised: {
        en: "The box's time service has not reached a time server, so its clock may drift.",
        es: "El servicio de hora del servidor no ha contactado con ningún servidor de hora, así que su reloj puede desviarse.",
        "ca-ES":
          "El servei d’hora no ha contactat amb cap servidor d’hora. El rellotge es pot desajustar.",
        "ca-ES-valencia":
          "El servici d’hora no ha contactat amb cap servidor d’hora. El rellotge es pot desajustar.",
      },
      unreachable: {
        en: "This box cannot see or control its time service: the part of the box that does that is not answering. If the box can reach the internet, its time service may still keep the clock right by itself.",
        es: "Este servidor no puede ver ni controlar su servicio de hora: la parte del servidor que lo hace no responde. Si el servidor tiene conexión a internet, puede que su servicio de hora aún mantenga el reloj en hora por sí solo.",
        "ca-ES":
          "Aquest servidor no pot consultar ni controlar el servei d’hora perquè el component que ho fa no respon. Si té connexió a internet, és possible que el servei encara mantingui el rellotge en hora tot sol.",
        "ca-ES-valencia":
          "Este servidor no pot consultar ni controlar el servici d’hora perquè el component que ho fa no respon. Si té connexió a internet, és possible que el servici encara mantinga el rellotge en hora tot sol.",
      },
    },
    otherwise: {
      en: "The box's clock is not being kept right.",
      es: "El reloj del servidor no se mantiene en hora.",
      "ca-ES": "El rellotge del servidor no es manté en hora.",
    },
  },
  clock_unconfirmed: {
    words: {
      clock_jumped: {
        en: "The box's clock jumped and it cannot check the time over the internet, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time ({agreed} of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet.",
        es: "El reloj del servidor ha saltado y no puede comprobar la hora por internet, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora ({agreed} de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet.",
        "ca-ES":
          "El rellotge del servidor ha canviat de cop i el servidor no pot comprovar l’hora per internet. Per això, no accepta cobraments. El servidor espera que es connectin caixes o dispositius de mà i que coincideixin amb la seva hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincideixin dos dispositius o quan el servei d’hora contacti amb un servidor d’hora per internet.",
        "ca-ES-valencia":
          "El rellotge del servidor ha canviat de colp i el servidor no pot comprovar l’hora per internet. Per això, no accepta cobraments. El servidor espera que es connecten caixes o dispositius de mà i que coincidisquen amb la seua hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincidisquen dos dispositius o quan el servici d’hora contacte amb un servidor d’hora per internet.",
      },
      future_date_refused: {
        en: "The tax agency refused a sale dated {refusedOn:date} because that date was in the future when it was sent, so the box has stopped taking payments until its time is checked.",
        es: "Hacienda rechazó una venta con fecha {refusedOn:date} porque esa fecha era futura cuando se envió, así que el servidor ha dejado de aceptar cobros hasta que se compruebe su hora.",
        "ca-ES":
          "L’Agència Tributària ha rebutjat una venda amb data de {refusedOn:date} perquè era una data futura quan es va enviar. El servidor ha deixat d’acceptar cobraments fins que se’n comprovi l’hora.",
        "ca-ES-valencia":
          "L’Agència Tributària ha rebutjat una venda amb data de {refusedOn:date} perquè era una data futura quan es va enviar. El servidor ha deixat d’acceptar cobraments fins que se’n comprove l’hora.",
      },
      identity_change: {
        en: "This version of Waitron has a new software producer, so the box opens a new fiscal installation, with new invoice numbers, as soon as its time is confirmed. Until then it is not taking payments. It confirms by itself once its time service reaches a time server over the internet; tills and handhelds agreeing with its time are not enough for this.",
        es: "Esta versión de Waitron tiene un productor del software nuevo, así que el servidor abre una nueva instalación fiscal, con una numeración de facturas nueva, en cuanto se confirme su hora. Hasta entonces no acepta cobros. La confirma por sí solo en cuanto su servicio de hora contacta con un servidor de hora por internet; para esto no basta con que las cajas o terminales coincidan con su hora.",
        "ca-ES":
          "El productor del programari d’aquesta versió de Waitron ha canviat. Quan es confirmi l’hora, el servidor obrirà una instal·lació fiscal nova amb una numeració nova per a les factures. Fins aleshores no accepta cobraments. Confirmarà l’hora tot sol quan el servei d’hora contacti amb un servidor d’hora per internet. Que l’hora coincideixi amb la de les caixes i els dispositius de mà no és suficient.",
        "ca-ES-valencia":
          "El productor del programari d’esta versió de Waitron ha canviat. Quan es confirme l’hora, el servidor obrirà una instal·lació fiscal nova amb una numeració nova per a les factures. Fins aleshores no accepta cobraments. Confirmarà l’hora tot sol quan el servici d’hora contacte amb un servidor d’hora per internet. Que l’hora coincidisca amb la de les caixes i els dispositius de mà no és suficient.",
      },
    },
    otherwise: {
      en: "The box has not confirmed its time since it started, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time ({agreed} of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet.",
      es: "El servidor no ha confirmado su hora desde que arrancó, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora ({agreed} de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet.",
      "ca-ES":
        "El servidor encara no ha confirmat l’hora des que s’ha engegat. Per això, no accepta cobraments. El servidor espera que es connectin caixes o dispositius de mà i que coincideixin amb la seva hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincideixin dos dispositius o quan el servei d’hora contacti amb un servidor d’hora per internet.",
      "ca-ES-valencia":
        "El servidor encara no ha confirmat l’hora des que ha arrancat. Per això, no accepta cobraments. El servidor espera que es connecten caixes o dispositius de mà i que coincidisquen amb la seua hora ({agreed} de 2 fins ara). La confirmarà tot sol quan hi coincidisquen dos dispositius o quan el servici d’hora contacte amb un servidor d’hora per internet.",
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
      "ca-ES":
        "El servidor no pot consultar l’hora d’internet perquè el component que la llegeix no respon. Per això, el servidor espera així cada cop que s’engega. Waitron no pot ajustar el rellotge fins que aquest component respongui.",
      "ca-ES-valencia":
        "El servidor no pot consultar l’hora d’internet perquè el component que la llig no respon. Per això, el servidor espera així cada vegada que arranca. Waitron no pot ajustar el rellotge fins que este component responga.",
    },
  },
  // `clock.corrected`'s direction; the reloj (masculine) is what moved, in Spanish.
  clock_step_direction: {
    words: {
      forward: { en: "moved forward", es: "adelantado", "ca-ES": "avançat" },
      back: {
        en: "moved back",
        es: "atrasado",
        "ca-ES": "endarrerit",
        "ca-ES-valencia": "retardat",
      },
    },
    otherwise: { en: "moved", es: "cambiado", "ca-ES": "ajustat" },
  },
};
