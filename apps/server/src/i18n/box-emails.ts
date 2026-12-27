import { REPLACED_PAGE_WORDS } from "./waiting-page.js";

type Message = { subject: string; text: string };
type MailCopy = Record<"en" | "es" | "ca-ES", Message> & { "ca-ES-valencia"?: Partial<Message> };

function replacementMail(locale: "ca-ES" | "ca-ES-valencia") {
  const words = REPLACED_PAGE_WORDS[locale];
  return {
    subject: "{venue}: " + words.title.charAt(0).toLowerCase() + words.title.slice(1),
    text: words.body + " " + words.recovery,
  };
}

export const BOX_EMAIL_WORDS = {
  "storage.space_low": {
    en: {
      subject: "{venue}: the box is nearly out of disk space",
      text: "The box at {venue} is nearly out of disk space: it has about 2 GB left, or less. Everything still works, but if the disk fills up nothing can be saved. See what is using the space on the Box status page: in the dashboard, System → Box status.",
    },
    "ca-ES": {
      subject: "{venue}: queda poc espai al disc del servidor",
      text: "Al servidor de {venue} queden uns 2 GB lliures o menys. Tot continua funcionant, però si el disc s’omple no es podrà desar res. Al tauler, a Sistema → Estat del servidor, pots veure què ocupa espai.",
    },
    "ca-ES-valencia": {
      text: "Al servidor de {venue} queden uns 2 GB lliures o menys. Tot continua funcionant, però si el disc s’omple no es podrà guardar res. Al tauler, a Sistema → Estat del servidor, pots veure què ocupa espai.",
    },
    es: {
      subject: "{venue}: al servidor le queda poco espacio en disco",
      text: "Al servidor de {venue} le queda poco espacio en disco: unos 2 GB o menos. Todo sigue funcionando, pero si se llena no se podrá guardar nada. Mira qué ocupa espacio en Estado del servidor: en el panel de gestión, Sistema → Estado del servidor.",
    },
  },
  "storage.disk_full": {
    en: {
      subject: "{venue}: the box is out of disk space and cannot save anything",
      text: "The box at {venue} is out of disk space, so nothing can be saved: no orders, payments or clock-ins. Free space on the Box status page (in the dashboard, System → Box status): its Free button deletes only files the box no longer needs. If that is not enough, Waitron cannot free more space by itself: the rest of the disk holds the venue's data, the backups kept on this box and files that are not Waitron's.",
    },
    "ca-ES": {
      subject: "{venue}: el disc del servidor és ple i no es pot desar res",
      text: "El disc del servidor de {venue} és ple. No es poden desar comandes, cobraments ni fitxatges. Al tauler, a Sistema → Estat del servidor, el botó Allibera només elimina els fitxers que el servidor ja no necessita. Si no n’hi ha prou, Waitron no pot alliberar més espai tot sol. La resta del disc conté dades del local, còpies de seguretat locals i fitxers que no són de Waitron.",
    },
    "ca-ES-valencia": {
      subject: "{venue}: el disc del servidor està ple i no es pot guardar res",
      text: "El disc del servidor de {venue} està ple. No es poden guardar comandes, cobraments ni fitxatges. Al tauler, a Sistema → Estat del servidor, el botó Allibera només elimina els fitxers que el servidor ja no necessita. Si no n’hi ha prou, Waitron no pot alliberar més espai tot sol. La resta del disc conté dades del local, còpies de seguretat locals i fitxers que no són de Waitron.",
    },
    es: {
      subject: "{venue}: el servidor no tiene espacio en disco y no puede guardar nada",
      text: "El servidor de {venue} no tiene espacio en disco, así que no se puede guardar nada: ni pedidos, ni cobros, ni fichajes. Libera espacio en Estado del servidor (en el panel de gestión, Sistema → Estado del servidor): su botón Liberar borra solo archivos que el servidor ya no necesita. Si no basta, Waitron no puede liberar más espacio por sí solo: el resto del disco guarda los datos del local, las copias de seguridad que se guardan en este servidor y archivos que no son de Waitron.",
    },
  },
  "clock.unusable": {
    en: {
      subject: "{venue}: sales can't be recorded because the box's clock is wrong",
      text: "The box at {venue} has its clock set before 28 October 2024, so no sale can be recorded for the tax agency until the clock is right. If the box's time service is running, it puts the clock right by itself once it reaches a time server over the internet. Until then, or if the service is not running, an administrator can usually set it from their own phone or computer on the Box status page (in the dashboard, System → Box status); if the box started with its clock wrong, any staff member can do it from a till with “Check the time”.",
    },
    "ca-ES": {
      subject: "{venue}: no es poden registrar vendes perquè l’hora del servidor és incorrecta",
      text: "El rellotge del servidor de {venue} marca una data anterior al 28 d’octubre de 2024. Fins que l’hora no sigui correcta, no es poden registrar vendes a Hisenda. Si el servei d’hora funciona, corregeix l’hora quan contacta amb un servidor d’hora per internet. Mentrestant, o si el servei no funciona, normalment un administrador pot ajustar l’hora des del mòbil o l’ordinador al tauler, a Sistema → Estat del servidor. Si el servidor ha arrencat amb l’hora incorrecta, qualsevol membre del personal pot fer-ho des d’una caixa amb «Comprova l’hora».",
    },
    "ca-ES-valencia": {
      text: "El rellotge del servidor de {venue} marca una data anterior al 28 d’octubre de 2024. Fins que l’hora no siga correcta, no es poden registrar vendes a Hisenda. Si el servici d’hora funciona, corregix l’hora quan contacta amb un servidor d’hora per internet. Mentrestant, o si el servici no funciona, normalment un administrador pot ajustar l’hora des del mòbil o l’ordinador al tauler, a Sistema → Estat del servidor. Si el servidor ha arrancat amb l’hora incorrecta, qualsevol membre del personal pot fer-ho des d’una caixa amb «Comprova l’hora».",
    },
    es: {
      subject: "{venue}: no se pueden registrar ventas porque la hora del servidor es incorrecta",
      text: "El servidor de {venue} tiene la hora puesta antes del 28 de octubre de 2024, así que no se puede registrar ninguna venta en Hacienda hasta que la hora sea correcta. Si el servicio de hora del servidor funciona, corrige la hora solo en cuanto contacta con un servidor de hora por internet. Mientras tanto, o si el servicio no funciona, un administrador normalmente puede ponerla en hora desde su propio móvil u ordenador en Estado del servidor (en el panel de gestión, Sistema → Estado del servidor); si el servidor arrancó con la hora mal, cualquier empleado puede hacerlo desde una caja con «Comprobar la hora».",
    },
  },
} as const satisfies Record<string, MailCopy>;

export const SHUTDOWN_PAUSED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: shutdown paused during the final backup check",
    text: "The box at {venue} could not finish checking the final backup. If shutdown is still paused, use an account with Manage the system and Manage boxes to see the reason and choose what to do in Box status.",
  },
  "ca-ES": {
    subject: "{venue}: apagada en pausa durant la comprovació de l’última còpia",
    text: "No s’ha acabat de comprovar l’última còpia de seguretat de {venue}. Si l’apagada continua en pausa, amb els permisos Gestiona el sistema i Gestiona els servidors pots consultar el motiu i decidir què fer a Estat del servidor.",
  },
  es: {
    subject: "{venue}: apagado en pausa durante la comprobación de la última copia",
    text: "La comprobación de la última copia de seguridad de {venue} no terminó. Si el apagado sigue en pausa, usa una cuenta con Gestionar el sistema y Gestionar servidores para consultar el motivo y decidir qué hacer en Estado del servidor.",
  },
} as const;

export const SHUTDOWN_UPLOAD_STALLED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: the final backup upload stalled",
    text: "The final backup upload at {venue} timed out and the box paused shutdown. If it is still paused, use an account with Manage the system and Manage boxes to decide what to do in Box status.",
  },
  "ca-ES": {
    subject: "{venue}: s’ha interromput l’enviament de l’última còpia de seguretat",
    text: "S’ha esgotat el temps per enviar l’última còpia de seguretat de {venue} i el servidor ha posat l’apagada en pausa. Si continua en pausa, amb els permisos Gestiona el sistema i Gestiona els servidors pots decidir què fer a Estat del servidor.",
  },
  "ca-ES-valencia": {
    text: "S’ha esgotat el temps per a enviar l’última còpia de seguretat de {venue} i el servidor ha posat l’apagada en pausa. Si continua en pausa, amb els permisos Gestiona el sistema i Gestiona els servidors pots decidir què fer a Estat del servidor.",
  },
  es: {
    subject: "{venue}: se detuvo el envío de la última copia de seguridad",
    text: "Se agotó el tiempo de espera al enviar la última copia de seguridad de {venue} y el servidor pausó el apagado. Si sigue en pausa, usa una cuenta con Gestionar el sistema y Gestionar servidores y decide en Estado del servidor.",
  },
} as const;

export const UNPLANNED_STOP_EMAIL_WORDS = {
  en: {
    subject: "{venue}: the box stopped without warning",
    text: "The box was last running at {lastRunningAt}. A power cut, a crash or a forced stop can cause this.",
  },
  "ca-ES": {
    subject: "{venue}: el servidor s’ha aturat sense avisar",
    text: "L’última vegada que el servidor funcionava era el {lastRunningAt}. La causa pot ser un tall de corrent, una avaria o una aturada forçada.",
  },
  es: {
    subject: "{venue}: el servidor se detuvo sin aviso",
    text: "La última vez que el servidor estuvo en marcha fue el {lastRunningAt}. Un corte de luz, un fallo o una parada forzada pueden causar esto.",
  },
} as const;

export const REPLACED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: this box was replaced",
    text: "The replacement is now this venue’s main box. Leave this box switched off. To move service back here, shut down the replacement and restore its latest backup onto this box.",
  },
  "ca-ES": replacementMail("ca-ES"),
  "ca-ES-valencia": replacementMail("ca-ES-valencia"),
  es: {
    subject: "{venue}: se ha sustituido este servidor",
    text: "El servidor de sustitución es ahora el principal del local. Deja este servidor apagado. Para volver a usar este servidor, apaga el servidor de sustitución y restaura aquí su copia de seguridad más reciente.",
  },
} as const;

/** By what set the clock, `unverified` (with its own subject) instead of any when the box could
 * not confirm the step took; `{step}` is `forward`, `back` or `moved` with the step's length. */
export const CLOCK_CORRECTED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: the box's clock was set",
    admin: "The box's clock was set from {person}'s device: {step}, from {before} to {after}.",
    setup:
      "The box's clock was set from the device showing the setup or restore page{person}: {step}, from {before} to {after}.",
    setupPerson: ", by {name}",
    staff:
      "The box's clock was set from the time on {till}, confirmed by {person}, a staff member: {step}, from {before} to {after}.",
    unverifiedSubject: "{venue}: the box could not confirm it set its clock",
    unverified:
      "The box tried to set its clock but could not confirm the change took. Its clock read {before} before and {after} after ({step}).",
    forward: "moved forward {duration}",
    back: "moved back {duration}",
    moved: "moved {duration}",
    namedTill: "till {device}",
    unnamedTill: "a till",
  },
  "ca-ES": {
    subject: "{venue}: s’ha ajustat l’hora del servidor",
    admin:
      "S’ha ajustat el rellotge del servidor amb l’hora del dispositiu de {person}. {step}, de {before} a {after}.",
    setup:
      "S’ha ajustat el rellotge del servidor des del dispositiu que mostrava la pàgina de configuració o restauració{person}. {step}, de {before} a {after}.",
    setupPerson: ", per part de {name}",
    staff:
      "S’ha ajustat el rellotge del servidor amb l’hora de {till}, confirmada per {person}, membre del personal. {step}, de {before} a {after}.",
    unverifiedSubject: "{venue}: el servidor no ha pogut confirmar l’ajust del rellotge",
    unverified:
      "El servidor ha intentat ajustar el rellotge però no ha pogut confirmar el canvi. Abans marcava {before} i després, {after}. {step}.",
    forward: "S’ha avançat {duration}",
    back: "S’ha endarrerit {duration}",
    moved: "Ha variat {duration}",
    namedTill: "la caixa {device}",
    unnamedTill: "una caixa",
  },
  es: {
    subject: "{venue}: se puso la hora del servidor",
    admin:
      "El reloj del servidor se puso con la hora del dispositivo de {person}: {step}, de {before} a {after}.",
    setup:
      "El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración{person}: {step}, de {before} a {after}.",
    setupPerson: ", por {name}",
    staff:
      "El reloj del servidor se puso con la hora de {till}, confirmada por {person}, miembro del personal: {step}, de {before} a {after}.",
    unverifiedSubject: "{venue}: el servidor no pudo confirmar que puso en hora su reloj",
    unverified:
      "El servidor intentó poner en hora su reloj, pero no ha podido confirmar que el cambio se aplicara. Su reloj marcaba {before} antes y {after} después ({step}).",
    forward: "adelantado {duration}",
    back: "atrasado {duration}",
    moved: "cambiado {duration}",
    namedTill: "la caja {device}",
    unnamedTill: "una caja",
  },
} as const;

/** `one` for a single deleted backup, `text` for several taken on one day, `severalDays` for
 * several taken on different days. */
export const BACKUP_DELETED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: Old backups deleted: low disk space",
    one: "Low disk space: the box deleted its oldest backup ({date}).",
    text: "Low disk space: the box deleted its {count} oldest backups ({date}).",
    severalDays:
      "Low disk space: the box deleted its {count} oldest backups ({date} to {lastDate}).",
  },
  "ca-ES": {
    subject: "{venue}: s’han esborrat còpies antigues per falta d’espai al disc",
    one: "Poc espai al disc: el servidor ha esborrat la còpia de seguretat més antiga ({date}).",
    text: "Poc espai al disc: el servidor ha esborrat les {count} còpies més antigues ({date}).",
    severalDays:
      "Poc espai al disc: el servidor ha esborrat les {count} còpies més antigues (entre els dies {date} i {lastDate}).",
  },
  es: {
    subject: "{venue}: Copias antiguas borradas: poco espacio en disco",
    one: "Poco espacio en disco: el servidor borró su copia de seguridad más antigua ({date}).",
    text: "Poco espacio en disco: el servidor borró sus {count} copias más antiguas ({date}).",
    severalDays:
      "Poco espacio en disco: el servidor borró sus {count} copias más antiguas (del {date} al {lastDate}).",
  },
} as const;

export const BACKUP_REFUSED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: Backup not made: low disk space",
    text: "Backup not made: it needs {needed} free and the disk has {available}.",
  },
  "ca-ES": {
    subject: "{venue}: no s’ha fet la còpia per falta d’espai al disc",
    text: "Còpia no feta: calen {needed} lliures i el disc en té {available}.",
  },
  es: {
    subject: "{venue}: Copia no hecha: poco espacio en disco",
    text: "Copia no hecha: necesita {needed} libres y el disco tiene {available}.",
  },
} as const satisfies MailCopy;

/** The English and Spanish are also Waitron Cloud's: `backupNotice` in its `relay-staff-notices.ts`,
 * and the link's words in its `relay-smtp.ts`. */
export const BACKUP_STOPPED_EMAIL_WORDS = {
  en: {
    overdueSubject: "{venue}: a backup has stopped working",
    resumedSubject: "{venue}: a backup is working again",
    heading: ["Not working:", "Not working:"],
    lastGood: "last good backup {date}",
    failingSince: "failing since at least {date}",
    refused: "Access was refused.",
    others: "Other backups: {places}.",
    upToDate: "up to date",
    working: ["Working again: {places}.", "Working again: {places}."],
    failing: ["Still failing: {places}.", "Still failing: {places}."],
    places: {
      folder: "Backup folder",
      off_box: "Off-box storage",
      cloud: "Waitron Cloud",
      spare: "Copy on the spare box",
      stream: "Continuous copy",
    },
    link: "Open Backups:",
  },
  "ca-ES": {
    overdueSubject: "{venue}: una còpia de seguretat ha deixat de funcionar",
    resumedSubject: "{venue}: una còpia de seguretat torna a funcionar",
    heading: ["No funciona:", "No funcionen:"],
    lastGood: "última còpia correcta el dia {date}",
    failingSince: "falla com a mínim des del dia {date}",
    refused: "S’ha denegat l’accés.",
    others: "Altres còpies: {places}.",
    upToDate: "al dia",
    working: ["Torna a funcionar: {places}.", "Tornen a funcionar: {places}."],
    failing: ["Continua fallant: {places}.", "Continuen fallant: {places}."],
    places: {
      folder: "Carpeta de còpies de seguretat",
      off_box: "Emmagatzematge fora del servidor",
      cloud: "Waitron Cloud",
      spare: "Còpia al servidor de reserva",
      stream: "Còpia contínua",
    },
    link: "Obre Còpies de seguretat:",
  },
  "ca-ES-valencia": { link: "Obri Còpies de seguretat:" },
  es: {
    overdueSubject: "{venue}: una copia de seguridad ha dejado de funcionar",
    resumedSubject: "{venue}: una copia de seguridad vuelve a funcionar",
    heading: ["No funciona:", "No funcionan:"],
    lastGood: "última copia correcta el {date}",
    failingSince: "falla al menos desde el {date}",
    refused: "Se rechazó el acceso.",
    others: "Otras copias: {places}.",
    upToDate: "al día",
    working: ["Vuelve a funcionar: {places}.", "Vuelven a funcionar: {places}."],
    failing: ["Sigue fallando: {places}.", "Siguen fallando: {places}."],
    places: {
      folder: "Carpeta de copias",
      off_box: "Almacenamiento fuera del servidor",
      cloud: "Waitron Cloud",
      spare: "Copia en el servidor de reserva",
      stream: "Copia continua",
    },
    link: "Abre Copias de seguridad:",
  },
} as const;

export const SELLING_UNCONFIRMED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: the box started without backup confirmation",
    text: "At startup, the box could not confirm from your backup location that it was still the main box. It started after waiting a minute and will keep checking. If you moved service to another box, use that box and leave this one switched off.",
  },
  "ca-ES": {
    subject: "{venue}: el servidor ha arrencat sense confirmació de la còpia",
    text: "En arrencar, el servidor no ha pogut confirmar a la ubicació de la còpia de seguretat que encara era el principal. Ha arrencat després d’esperar un minut i continuarà fent comprovacions. Si has traslladat el servei a un altre servidor, fes servir l’altre i deixa aquest apagat.",
  },
  "ca-ES-valencia": {
    subject: "{venue}: el servidor ha arrancat sense confirmació de la còpia",
    text: "En arrancar, el servidor no ha pogut confirmar a la ubicació de la còpia de seguretat que encara era el principal. Ha arrancat després d’esperar un minut i continuarà fent comprovacions. Si has traslladat el servici a un altre servidor, fes servir l’altre i deixa este apagat.",
  },
  es: {
    subject: "{venue}: el servidor arrancó sin confirmación de la copia",
    text: "Al arrancar, el servidor no pudo confirmar en la ubicación de la copia de seguridad que seguía siendo el principal. Arrancó tras esperar un minuto y seguirá comprobándolo. Si trasladaste el servicio a otro servidor, usa ese servidor y deja este apagado.",
  },
} as const;

export const UPGRADE_ROLLBACK_EMAIL_WORDS = {
  en: {
    subject: "{venue}: the box rolled back an upgrade",
    text: "The upgrade to {toVersion} did not complete. The box is back on {fromVersion}. Open System → Box status to review the result.",
  },
  "ca-ES": {
    subject: "{venue}: el servidor ha tornat a la versió anterior",
    text: "L’actualització a {toVersion} no s’ha completat. El servidor ha tornat a la versió {fromVersion}. Pots consultar el resultat a Sistema → Estat del servidor.",
  },
  es: {
    subject: "{venue}: el servidor ha revertido una actualización",
    text: "La actualización a {toVersion} no se completó. El servidor ha vuelto a la versión {fromVersion}. Abre Sistema → Estado del servidor para consultar el resultado.",
  },
} as const satisfies MailCopy;

/** `text` joins `changed`, `previous`, `current` and `check`; `none` stands for no account. */
export const BANK_ACCOUNT_CHANGED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: the bank account was changed",
    changed:
      "{editorName} changed the bank account shown on deferred-payment invoices on {changedAt}.",
    changedWithoutName:
      "The bank account shown on deferred-payment invoices was changed on {changedAt}.",
    previous: "Before: {previousAccount}",
    current: "Now: {newAccount}",
    none: "none",
    check:
      "If you do not recognise this change, check it in Venue settings → Business before issuing any more invoices.",
  },
  "ca-ES": {
    subject: "{venue}: s’ha canviat el compte bancari",
    changed:
      "{editorName} ha canviat el compte bancari de les factures de pagament ajornat el {changedAt}.",
    changedWithoutName:
      "S’ha canviat el compte bancari de les factures de pagament ajornat el {changedAt}.",
    previous: "Abans: {previousAccount}",
    current: "Ara: {newAccount}",
    none: "cap",
    check:
      "Si no reconeixes aquest canvi, revisa’l a Ajustos del local → Negoci abans d’emetre més factures.",
  },
  "ca-ES-valencia": {
    check:
      "Si no reconeixes este canvi, revisa’l a Ajustos del local → Negoci abans d’emetre més factures.",
  },
  es: {
    subject: "{venue}: se ha cambiado la cuenta bancaria",
    changed:
      "{editorName} cambió la cuenta bancaria que aparece en las facturas de pago aplazado el {changedAt}.",
    changedWithoutName:
      "Se cambió la cuenta bancaria que aparece en las facturas de pago aplazado el {changedAt}.",
    previous: "Antes: {previousAccount}",
    current: "Ahora: {newAccount}",
    none: "ninguna",
    check:
      "Si no reconoces este cambio, revísalo en Ajustes del local → Negocio antes de emitir más facturas.",
  },
} as const;

export const BACKUP_DOWNLOADED_EMAIL_WORDS = {
  en: {
    subject: "{venue}: a backup was downloaded",
    text: "{editorName} downloaded a backup on {downloadedAt}. It holds your sales and staff data.",
  },
  "ca-ES": {
    subject: "{venue}: s’ha descarregat una còpia de seguretat",
    text: "{editorName} ha descarregat una còpia de seguretat el {downloadedAt}. Conté les dades de vendes i personal.",
  },
  es: {
    subject: "{venue}: se ha descargado una copia de seguridad",
    text: "{editorName} ha descargado una copia de seguridad el {downloadedAt}. Contiene los datos de ventas y personal.",
  },
} as const satisfies MailCopy;

export const FILING_WARNING_WORDS = {
  en: {
    link: "Open Alerts",
    subject: "{venue}: the tax agency may not have some invoices",
    text: "Some invoices from {venue} may not be registered with the tax agency (AEAT). The reason is in Alerts, in the dashboard.",
  },
  es: {
    link: "Abre Avisos",
    subject: "{venue}: puede que la Agencia Tributaria no tenga algunas facturas",
    text: "Puede que algunas facturas de {venue} no consten en la Agencia Tributaria (AEAT). El motivo está en Avisos, en el panel de gestión.",
  },
  "ca-ES": {
    link: "Obre Avisos",
    subject: "{venue}: pot ser que l’Agència Tributària no tingui algunes factures",
    text: "Pot ser que algunes factures de {venue} no constin a l’Agència Tributària (AEAT). El motiu és a Avisos, al tauler.",
  },
  "ca-ES-valencia": {
    link: "Obri Avisos",
    subject: "{venue}: pot ser que l’Agència Tributària no tinga algunes factures",
    text: "Pot ser que algunes factures de {venue} no consten a l’Agència Tributària (AEAT). El motiu està en Avisos, al tauler.",
  },
  "gl-ES": {
    link: "Abre Avisos",
    subject: "{venue}: pode que a Axencia Tributaria non teña algunhas facturas",
    text: "Pode que algunhas facturas de {venue} non consten na Axencia Tributaria (AEAT). O motivo está en Avisos, no panel.",
  },
};
