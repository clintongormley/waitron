import { BOX_CANNOT_START } from "@waitron/shared";

const shared = (locale: keyof typeof BOX_CANNOT_START) => {
  const { settingsFault, restartTitle, restartSlow, dataClosed, technicalDetails } =
    BOX_CANNOT_START[locale];
  return {
    settingsFault,
    restartTitle,
    settingsSlow: restartSlow,
    restaurantClosed: dataClosed,
    technicalDetails,
    setupStopped: BOX_CANNOT_START[locale].setupStopped,
  };
};

export const initialOwnerStrings = {
  en: {
    secureSetup: "Setup needs a secure connection.",
    cannotContinue: "Waitron cannot use what was entered so far, so setup cannot carry on.",
    startOptions:
      "Start again. You can then set up a new restaurant, or recover yours from a backup.",
    settingsUnusable: "This box's settings are damaged or missing, and could not be restored.",
    reportSent: "A report has been sent to Waitron.",
    settingsSecure: "Restoring them needs a secure connection.",
    ...shared("en-GB"),
    settingsUntil: "This box cannot be used until they are restored.",
    settingsNothingLost: "No sales, menu or invoices are lost by restoring the settings.",
    settingsRestoreHeading: "Restore the settings",
    settingsNeedKey: "You need the master key. It is on the first page of the recovery pack.",
    settingsUntilChoice:
      "This box cannot be used until you recover from backup or set it up again.",
    settingsNoOther: "No other box is taking sales for this restaurant.",
    settingsRestore: "Restore settings",
    didNotStart: "Waitron did not start",
    spareOne: "A spare will not send it. The old files stay on this box if there is room.",
    spareMany: "A spare will not send them. The old files stay on this box if there is room.",
    unsentOne: "1 invoice record on this box has not been sent to the tax agency.",
    unsentMany: "{count} invoice records on this box have not been sent to the tax agency.",
    salesWarning: "Sales made after the last backup may be lost.",
    withoutBackup: "Only if there is no backup. The restaurant starts without its data.",
    setupAgain: "Set up again",
    anotherBox: "Is this the main box or a spare?",
    tookOver: "Box {id} was set up to replace this one",
    onlyOne: "Only one Waitron box should be allowed to take sales at a time.",
    eitherOr:
      "If another box is running Waitron, either (a) add this box as a spare or (b) shut down the other box to set up this box as the main Waitron server.",
    addSpare: "Add this box as a spare",
    beMain: "Set up this box as the main Waitron server",
    continues: "This page will continue when the box is ready.",
    boxMissing:
      "This page can't find the box. Check that the box is switched on and connected to the network, then try again.",
    heading: "First setup",
    recoverBackup: "Recover from backup",
    waiting: "Reserving this setup for this page…",
    interrupted: "First setup was interrupted",
    missingDatabase: "This setup's database is missing, so this setup can't continue.",
    missingAsk:
      "This box cannot check whether this setup filed anything to AEAT or made a sale. Its record says it:",
    reachedNotStarted: "did not start activation",
    reachedFiscalStarted: "started activation, with no record that it finished",
    reachedFiscalFinished: "finished activation",
    missingBackup: "If you have a backup, recover from it.",
    missingConfirm: "Nothing was filed to AEAT and nothing was sold.",
    startAgain: "Start again",
    setupRecordDamaged:
      "This setup's record is damaged. Waitron cannot tell whether it reached AEAT. Deleting this setup also deletes its database, including any menu or staff details. Cancel keeps everything as it is.",
    recoveryRecordDamaged: "This setup's recovery-key record is damaged and cannot be read.",
    retireConfirmed: "Delete the old attempt and start again.",
    cancel: "Cancel",
    restarting: "The old attempt is deleted. Reconnect to continue.",
    stopAsk:
      "First this setup must be stopped. Stopping cannot be undone: it ends the setup for whoever is doing it, but deletes nothing. Cancel keeps everything as it is.",
    stopConfirm: "Stop this setup",
    stopped: "This setup is stopped, and nothing is deleted.",
    stopNotAccepted:
      "The box didn't stop this setup, because the request didn't come from the box's own page over a secure connection. Nothing was changed. Set up the secure connection, then try again.",
    stopUnanswered:
      "The box's reply couldn't be read, so this setup may or may not have stopped. Press Reconnect to check.",
    stopReadUnanswered:
      "The box's reply couldn't be read, so this page didn't stop this setup. Press Reconnect to try again.",
    wipeReadUnanswered:
      "This page could not read what would be deleted. No deletion request was sent.",
    wipeUnanswered:
      "The box did not confirm the deletion. It is unclear whether the setup was deleted.",
    heldLost: "Start again deletes what was entered in the setup that stopped part way.",
    noInvoiceSent: "No invoice was sent to AEAT.",
    recoverDeletes:
      "Recover from backup first deletes what was entered in the setup that stopped part way.",
    recoverThen: "Then you choose the backup.",
    retireRecover: "Delete the old attempt and recover from a backup.",
    heldChanged:
      "This request wasn't carried out. This setup may have changed after this page last read it. Press Reconnect to see how far this setup has got.",
    keptFault:
      "This setup's database holds records that must never be deleted, so this setup can't be deleted. An unfinished setup shouldn't have any: this is a fault in Waitron.",
    wipeUnavailable:
      "This box couldn't confirm that deleting this setup is safe, so nothing was deleted. Press Reconnect to check again.",
    wipeMayHaveFiled:
      "This setup may have sent an invoice to AEAT, so it can't be deleted. Nothing was changed.",
    wipeUnexpected:
      "This box holds files or data that this setup shouldn't have, so this setup can't be deleted. Nothing was changed.",
    wipeTooLarge:
      "This setup holds more data than the box can check, so it can't be deleted. Nothing was changed.",
    wipeUnreadable:
      "This box couldn't read some of this setup's files, so nothing was deleted. Press Reconnect to check again.",
    wipeFault: "This setup can't be deleted, because of a fault in Waitron. Nothing was changed.",
    wipeInsecure:
      "This setup can only be deleted over a secure connection. Set up the secure connection, then try again.",
    setupDatabaseUnreadable: "The previous setup process was unsuccessful.",
    setupFinished:
      "This setup has already finished, so it can't be deleted. Press Reconnect to continue.",
    abandon: "Abandon this attempt",
    replace: "Enter new setup details",
    retired: "This attempt is abandoned. Its history is retained.",
    complete: "Setup is complete. Reconnect to the box.",
    reconnect: "Reconnect",
    secureConnection: "Set up secure connection",
    statusUnreadable: "This page couldn't check how far this setup has got. Try again.",
    requestUnconfirmed:
      "The box didn't confirm whether it carried out this request. Reload this page to check.",
    scope: "This setup has already started, so its details can't be changed.",
    scopeCarryOn: "This setup has already started, so its details can't be changed.",
    carryOnFailed: "This page couldn't read the next step of this setup. Try again.",
  },
  es: {
    secureSetup: "La configuración necesita una conexión segura.",
    cannotContinue:
      "Waitron no puede usar los datos introducidos hasta ahora y la configuración no puede continuar.",
    startOptions:
      "Empieza de nuevo. Podrás configurar un restaurante nuevo o recuperar el tuyo desde una copia de seguridad.",
    settingsUnusable:
      "Los ajustes de este servidor están dañados o faltan, y no se han podido restaurar.",
    reportSent: "Se ha enviado un informe a Waitron.",
    settingsSecure: "Para restaurarlos se necesita una conexión segura.",
    ...shared("es-ES"),
    settingsUntil: "Este servidor no se puede usar hasta que se restauren.",
    settingsNothingLost:
      "No se pierden las ventas, la carta ni las facturas al restaurar los ajustes.",
    settingsRestoreHeading: "Restaura los ajustes",
    settingsNeedKey:
      "Necesitas la clave maestra. Está en la primera página del paquete de recuperación.",
    settingsUntilChoice:
      "Este servidor no se puede usar hasta que recuperes desde una copia de seguridad o lo configures de nuevo.",
    settingsNoOther: "Ningún otro servidor registra ventas de este restaurante.",
    settingsRestore: "Restaurar los ajustes",
    didNotStart: "Waitron no ha arrancado",
    spareOne:
      "Un servidor de reserva no lo enviará. Los archivos antiguos se conservan en este servidor si hay espacio.",
    spareMany:
      "Un servidor de reserva no los enviará. Los archivos antiguos se conservan en este servidor si hay espacio.",
    unsentOne:
      "En este servidor hay 1 registro de facturación que no se ha enviado a la Agencia Tributaria.",
    unsentMany:
      "En este servidor hay {count} registros de facturación que no se han enviado a la Agencia Tributaria.",
    salesWarning: "Las ventas posteriores a la última copia de seguridad se pueden perder.",
    withoutBackup: "Solo si no hay copia de seguridad. El restaurante empieza sin sus datos.",
    setupAgain: "Configurar de nuevo",
    anotherBox: "¿Es este el servidor principal o uno de reserva?",
    tookOver: "El servidor {id} se configuró para sustituir a este",
    onlyOne: "Solo un servidor Waitron debe poder registrar ventas a la vez.",
    eitherOr:
      "Si hay otro servidor con Waitron en marcha, puedes (a) añadir este servidor como reserva o (b) apagar el otro para configurar este como servidor Waitron principal.",
    addSpare: "Añadir este servidor como reserva",
    beMain: "Configurar este como servidor Waitron principal",
    continues: "Esta página continuará cuando el servidor esté listo.",
    boxMissing:
      "Esta página no encuentra el servidor. Comprueba que el servidor esté encendido y conectado a la red, y vuelve a intentarlo.",
    heading: "Primera configuración",
    recoverBackup: "Recuperar desde una copia de seguridad",
    waiting: "Reservando esta configuración para esta página…",
    interrupted: "La configuración inicial se interrumpió",
    missingDatabase:
      "Falta la base de datos de esta configuración, así que esta configuración no puede continuar.",
    missingAsk:
      "Este servidor no puede comprobar si esta configuración envió algo a la AEAT o hizo alguna venta. Su registro dice que:",
    reachedNotStarted: "no empezó la activación",
    reachedFiscalStarted: "empezó la activación, sin constancia de que terminara",
    reachedFiscalFinished: "terminó la activación",
    missingBackup: "Si tienes una copia, recupera desde ella.",
    missingConfirm: "No se envió nada a la AEAT ni se vendió nada.",
    startAgain: "Empezar de nuevo",
    setupRecordDamaged:
      "El registro de esta configuración está dañado. Waitron no puede saber si llegó a la AEAT. Borrar esta configuración también borra su base de datos, incluidos los datos de menús o personal. Cancelar conserva todo como está.",
    recoveryRecordDamaged:
      "El registro de la clave de recuperación de esta configuración está dañado y no se puede leer.",
    retireConfirmed: "Borrar el intento anterior y empezar de nuevo.",
    cancel: "Cancelar",
    restarting: "El intento anterior se ha borrado. Reconecta para continuar.",
    stopAsk:
      "Primero hay que detener esta configuración. Detenerla no se puede deshacer: termina la configuración para quien la esté haciendo, pero no borra nada. Cancelar lo deja todo como está.",
    stopConfirm: "Detener esta configuración",
    stopped: "Esta configuración está detenida y no se ha borrado nada.",
    stopNotAccepted:
      "El servidor no ha detenido esta configuración, porque la petición no venía de la página del propio servidor con una conexión segura. No se ha cambiado nada. Configura la conexión segura y vuelve a intentarlo.",
    stopUnanswered:
      "No se ha podido leer la respuesta del servidor, así que esta configuración puede haberse detenido o no. Pulsa «Reconectar» para comprobarlo.",
    stopReadUnanswered:
      "No se ha podido leer la respuesta del servidor, así que esta página no ha detenido esta configuración. Pulsa «Reconectar» para volver a intentarlo.",
    wipeReadUnanswered:
      "Esta página no ha podido leer qué se iba a borrar. No se ha enviado ninguna solicitud de borrado.",
    wipeUnanswered:
      "El servidor no ha confirmado el borrado. No se sabe si se ha borrado la configuración.",
    heldLost:
      "Empezar de nuevo borra lo que se introdujo en la configuración que se detuvo a medias.",
    noInvoiceSent: "No se envió ninguna factura a la AEAT.",
    recoverDeletes:
      "Recuperar desde una copia primero borra lo que se introdujo en la configuración que se detuvo a medias.",
    recoverThen: "Después eliges la copia.",
    retireRecover: "Borrar el intento anterior y recuperar desde una copia.",
    heldChanged:
      "Esta petición no se ha llevado a cabo. Puede que esta configuración haya cambiado después de que esta página la leyera por última vez. Pulsa «Reconectar» para ver en qué punto está.",
    keptFault:
      "La base de datos de esta configuración contiene registros que nunca se deben borrar, así que esta configuración no se puede borrar. Una configuración sin terminar no debería tener ninguno: es un fallo de Waitron.",
    wipeUnavailable:
      "Este servidor no ha podido confirmar que borrar esta configuración sea seguro, así que no se ha borrado nada. Pulsa «Reconectar» para volver a comprobarlo.",
    wipeMayHaveFiled:
      "Puede que esta configuración haya enviado una factura a la AEAT, así que no se puede borrar. No se ha cambiado nada.",
    wipeUnexpected:
      "Este servidor tiene archivos o datos que esta configuración no debería tener, así que no se puede borrar. No se ha cambiado nada.",
    wipeTooLarge:
      "Esta configuración tiene más datos de los que el servidor puede comprobar, así que no se puede borrar. No se ha cambiado nada.",
    wipeUnreadable:
      "Este servidor no ha podido leer algunos archivos de esta configuración, así que no se ha borrado nada. Pulsa «Reconectar» para volver a comprobarlo.",
    wipeFault:
      "Esta configuración no se puede borrar por un fallo de Waitron. No se ha cambiado nada.",
    wipeInsecure:
      "Esta configuración solo se puede borrar con una conexión segura. Configura la conexión segura y vuelve a intentarlo.",
    setupDatabaseUnreadable: "El proceso de configuración anterior no tuvo éxito.",
    setupFinished:
      "Esta configuración ya ha terminado, así que no se puede borrar. Pulsa «Reconectar» para continuar.",
    abandon: "Abandonar este intento",
    replace: "Introducir nuevos datos",
    retired: "Intento abandonado. Su historial se conserva.",
    complete: "Configuración completa. Reconecta con el servidor.",
    reconnect: "Reconectar",
    secureConnection: "Configurar conexión segura",
    statusUnreadable:
      "Esta página no ha podido comprobar en qué punto está esta configuración. Vuelve a intentarlo.",
    requestUnconfirmed:
      "El servidor no ha confirmado si ha llevado a cabo esta petición. Recarga esta página para comprobarlo.",
    scope: "Esta configuración ya ha empezado, así que sus datos no se pueden cambiar.",
    scopeCarryOn: "Esta configuración ya ha empezado, así que sus datos no se pueden cambiar.",
    carryOnFailed:
      "Esta página no ha podido leer el siguiente paso de esta configuración. Vuelve a intentarlo.",
  },
} as const;

export const initialOwnerCa: Record<keyof typeof initialOwnerStrings.en, string> = {
  secureSetup: "La configuració necessita una connexió segura.",
  cannotContinue:
    "Waitron no pot fer servir les dades introduïdes fins ara i la configuració no pot continuar.",
  startOptions:
    "Torna a començar. Podràs configurar un restaurant nou o recuperar el teu des d’una còpia de seguretat.",
  settingsUnusable:
    "La configuració d’aquest servidor està malmesa o falta i no s’ha pogut restaurar.",
  reportSent: "S’ha enviat un informe a Waitron.",
  settingsSecure: "Per restaurar-la cal una connexió segura.",
  ...shared("ca-ES"),
  settingsUntil: "Aquest servidor no es pot fer servir fins que es restauri la configuració.",
  settingsNothingLost:
    "En restaurar la configuració no es perden les vendes, la carta ni les factures.",
  settingsRestoreHeading: "Restaura la configuració",
  settingsNeedKey: "Necessites la clau mestra. És a la primera pàgina del paquet de recuperació.",
  settingsUntilChoice:
    "Aquest servidor no es pot fer servir fins que el recuperis des d’una còpia de seguretat o el tornis a configurar.",
  settingsNoOther: "Cap altre servidor registra vendes d’aquest restaurant.",
  settingsRestore: "Restaura la configuració",
  didNotStart: "Waitron no s’ha iniciat",
  spareOne:
    "Un servidor de reserva no l’enviarà. Els fitxers antics es conserven en aquest servidor si hi ha espai.",
  spareMany:
    "Un servidor de reserva no els enviarà. Els fitxers antics es conserven en aquest servidor si hi ha espai.",
  unsentOne:
    "En aquest servidor hi ha 1 registre de facturació que no s’ha enviat a l’Agència Tributària.",
  unsentMany:
    "En aquest servidor hi ha {count} registres de facturació que no s’han enviat a l’Agència Tributària.",
  salesWarning: "Es poden perdre les vendes posteriors a l’última còpia de seguretat.",
  withoutBackup:
    "Només si no hi ha cap còpia de seguretat. El restaurant comença sense les seves dades.",
  setupAgain: "Torna a configurar",
  anotherBox: "Aquest servidor és el principal o un de reserva?",
  tookOver: "El servidor {id} es va configurar per substituir aquest",
  onlyOne: "Només un servidor Waitron ha de poder registrar vendes alhora.",
  eitherOr:
    "Si hi ha un altre servidor amb Waitron en marxa, pots (a) afegir aquest servidor com a reserva o (b) apagar l’altre per configurar aquest com a servidor Waitron principal.",
  addSpare: "Afegeix aquest servidor com a reserva",
  beMain: "Configura aquest com a servidor Waitron principal",
  continues: "Aquesta pàgina continuarà quan el servidor estigui a punt.",
  boxMissing:
    "Aquesta pàgina no troba el servidor. Comprova que el servidor estigui encès i connectat a la xarxa i torna-ho a provar.",
  heading: "Primera configuració",
  recoverBackup: "Recupera una còpia de seguretat",
  waiting: "S’està reservant aquesta configuració per a aquesta pàgina…",
  interrupted: "La primera configuració s’ha interromput",
  missingDatabase: "Falta la base de dades d’aquesta configuració, així que no es pot continuar.",
  missingAsk:
    "El servidor no pot comprovar si la configuració va enviar res a l’AEAT o va registrar cap venda. Segons el registre:",
  reachedNotStarted: "L’activació no va començar",
  reachedFiscalStarted: "L’activació va començar, però no consta que acabés",
  reachedFiscalFinished: "L’activació va acabar",
  missingBackup: "Si tens una còpia de seguretat, recupera-la.",
  missingConfirm: "No es va enviar res a l’AEAT ni es va fer cap venda.",
  startAgain: "Torna a començar",
  setupRecordDamaged:
    "El registre de la configuració està malmès. Waitron no pot saber si la configuració va arribar a l’AEAT. Si l’esborres, també se n’esborra la base de dades, inclosos els menús i les dades del personal. Tria Cancel·la per deixar-ho tot com està.",
  recoveryRecordDamaged:
    "El registre de la clau de recuperació de la configuració està malmès i no es pot llegir.",
  retireConfirmed: "Esborra l’intent anterior i torna a començar.",
  cancel: "Cancel·la",
  restarting: "S’ha esborrat l’intent anterior. Tria Torna a connectar per continuar.",
  stopAsk:
    "Primer has d’aturar la configuració. No es pot desfer: tanca la configuració a la persona que l’està fent i no esborra res. Tria Cancel·la per deixar-ho tot com està.",
  stopConfirm: "Atura la configuració",
  stopped: "La configuració s’ha aturat i no s’ha esborrat res. Tria Torna a connectar.",
  stopNotAccepted:
    "El servidor no ha aturat la configuració perquè la petició no venia de la seva pàgina amb una connexió segura. No s’ha canviat res. Configura la connexió segura i torna-ho a provar.",
  stopUnanswered:
    "No s’ha pogut llegir la resposta del servidor i no se sap si la configuració s’ha aturat. Prem «Torna a connectar» per comprovar-ho.",
  stopReadUnanswered:
    "No s’ha pogut llegir la resposta del servidor i aquesta pàgina no ha aturat la configuració. Prem «Torna a connectar» per tornar-ho a provar.",
  wipeReadUnanswered:
    "Aquesta pàgina no ha pogut llegir què s’esborraria. No s’ha enviat cap sol·licitud d’esborrament.",
  wipeUnanswered:
    "El servidor no ha confirmat l’esborrament. No se sap si s’ha esborrat la configuració.",
  heldLost:
    "L’opció Torna a començar esborra les dades que vas introduir abans que s’aturés la configuració.",
  noInvoiceSent: "No es va enviar cap factura a l’AEAT.",
  recoverDeletes:
    "L’opció Recupera una còpia de seguretat esborra primer les dades que vas introduir abans que s’aturés la configuració.",
  recoverThen: "Després podràs triar la còpia de seguretat.",
  retireRecover: "Esborra l’intent anterior i recupera una còpia de seguretat.",
  heldChanged:
    "No s’ha executat aquesta petició. Pot ser que la configuració hagi canviat des de l’última lectura. Prem «Torna a connectar» per veure en quin punt es troba.",
  keptFault:
    "La base de dades d’aquesta configuració conté registres que no s’han d’esborrar mai i per això no es pot esborrar la configuració. Una configuració inacabada no n’hauria de tenir cap: és un error de Waitron.",
  wipeUnavailable:
    "El servidor no ha pogut confirmar que sigui segur esborrar aquesta configuració. No s’ha esborrat res. Prem «Torna a connectar» per tornar-ho a comprovar.",
  wipeMayHaveFiled:
    "Pot ser que aquesta configuració hagi enviat una factura a l’AEAT i per això no es pot esborrar. No s’ha canviat res.",
  wipeUnexpected:
    "El servidor conté fitxers o dades que aquesta configuració no hauria de tenir i per això no es pot esborrar. No s’ha canviat res.",
  wipeTooLarge:
    "Aquesta configuració conté més dades de les que el servidor pot comprovar i no es pot esborrar. No s’ha canviat res.",
  wipeUnreadable:
    "El servidor no ha pogut llegir alguns fitxers d’aquesta configuració. No s’ha esborrat res. Prem «Torna a connectar» per tornar-ho a comprovar.",
  wipeFault: "Un error de Waitron impedeix esborrar aquesta configuració. No s’ha canviat res.",
  wipeInsecure:
    "Aquesta configuració només es pot esborrar amb una connexió segura. Configura la connexió segura i torna-ho a provar.",
  setupDatabaseUnreadable: "La configuració anterior no es va completar correctament.",
  setupFinished:
    "Aquesta configuració ja ha acabat i no es pot esborrar. Prem «Torna a connectar» per continuar.",
  abandon: "Abandona aquest intent",
  replace: "Introdueix les noves dades de configuració",
  retired: "S’ha abandonat l’intent i se n’ha conservat l’historial.",
  complete: "La configuració s’ha completat. Torna a connectar amb el servidor.",
  reconnect: "Torna a connectar",
  secureConnection: "Configura la connexió segura",
  statusUnreadable:
    "Aquesta pàgina no ha pogut comprovar en quin punt es troba la configuració. Torna-ho a provar.",
  requestUnconfirmed:
    "El servidor no ha confirmat si ha atès aquesta petició. Torna a carregar la pàgina per comprovar-ho.",
  scope: "Aquesta configuració ja ha començat i no se’n poden canviar les dades.",
  scopeCarryOn: "Aquesta configuració ja ha començat i no se’n poden canviar les dades.",
  carryOnFailed:
    "Aquesta pàgina no ha pogut llegir el pas següent de la configuració. Torna-ho a provar.",
};

export const initialOwnerValencia = {
  keptFault:
    "La base de dades d’esta configuració conté registres que no s’han d’esborrar mai i per això no es pot esborrar la configuració. Una configuració inacabada no n’hauria de tenir cap: és un error de Waitron.",
  wipeMayHaveFiled:
    "Pot ser que esta configuració haja enviat una factura a l’AEAT i per això no es pot esborrar. No s’ha canviat res.",
  requestUnconfirmed:
    "El servidor no ha confirmat si ha atès esta petició. Torna a carregar la pàgina per a comprovar-ho.",
  missingDatabase: "Falta la base de dades d’esta configuració, així que no es pot continuar.",
  withoutBackup:
    "Només si no hi ha cap còpia de seguretat. El restaurant comença sense les seues dades.",
  settingsNeedKey:
    "Necessites la clau mestra. Està en la primera pàgina del paquet de recuperació.",
  settingsUnusable:
    "La configuració d’este servidor està malmesa o falta i no s’ha pogut restaurar.",
  reportSent: "S’ha enviat un informe a Waitron.",
  settingsSecure: "Per a restaurar-la cal una connexió segura.",
  ...shared("ca-ES-valencia"),
  settingsUntil: "Este servidor no es pot fer servir fins que es restaure la configuració.",
  settingsUntilChoice:
    "Este servidor no es pot fer servir fins que el recuperes des d’una còpia de seguretat o el tornes a configurar.",
  settingsNoOther: "Cap altre servidor registra vendes d’este restaurant.",
  didNotStart: "Waitron no s’ha iniciat",
  spareOne:
    "Un servidor de reserva no l’enviarà. Els fitxers antics es conserven en este servidor si hi ha espai.",
  spareMany:
    "Un servidor de reserva no els enviarà. Els fitxers antics es conserven en este servidor si hi ha espai.",
  unsentOne:
    "En este servidor hi ha 1 registre de facturació que no s’ha enviat a l’Agència Tributària.",
  unsentMany:
    "En este servidor hi ha {count} registres de facturació que no s’han enviat a l’Agència Tributària.",
  salesWarning: "Es poden perdre les vendes posteriors a l’última còpia de seguretat.",
  anotherBox: "Este servidor és el principal o un de reserva?",
  tookOver: "El servidor {id} es va configurar per a substituir este",
  eitherOr:
    "Si hi ha un altre servidor amb Waitron en marxa, pots (a) afegir este servidor com a reserva o (b) apagar l’altre per a configurar este com a servidor Waitron principal.",
  addSpare: "Afig este servidor com a reserva",
  beMain: "Configura este com a servidor Waitron principal",
  continues: "Esta pàgina continuarà quan el servidor estiga a punt.",
  boxMissing:
    "Esta pàgina no troba el servidor. Comprova que el servidor estiga encés i connectat a la xarxa i torna-ho a provar.",
  waiting: "S’està reservant esta configuració per a esta pàgina…",
  reachedFiscalStarted: "L’activació va començar, però no consta que acabara",
  setupRecordDamaged:
    "El registre de la configuració està danyat. Waitron no pot saber si la configuració va arribar a l’AEAT. Si l’esborres, també se n’esborra la base de dades, inclosos els menús i les dades del personal. Tria Cancel·la per a deixar-ho tot com està.",
  recoveryRecordDamaged:
    "El registre de la clau de recuperació de la configuració està danyat i no es pot llegir.",
  restarting: "S’ha esborrat l’intent anterior. Tria Torna a connectar per a continuar.",
  stopAsk:
    "Primer has de parar la configuració. No es pot desfer: tanca la configuració a la persona que l’està fent i no esborra res. Tria Cancel·la per a deixar-ho tot com està.",
  stopConfirm: "Para la configuració",
  stopped: "La configuració s’ha parat i no s’ha esborrat res. Tria Torna a connectar.",
  stopNotAccepted:
    "El servidor no ha parat la configuració perquè la petició no venia de la seua pàgina amb una connexió segura. No s’ha canviat res. Configura la connexió segura i torna-ho a provar.",
  stopUnanswered:
    "No s’ha pogut llegir la resposta del servidor i no se sap si la configuració s’ha parat. Prem «Torna a connectar» per a comprovar-ho.",
  stopReadUnanswered:
    "No s’ha pogut llegir la resposta del servidor i esta pàgina no ha parat la configuració. Prem «Torna a connectar» per a tornar-ho a provar.",
  wipeReadUnanswered:
    "Esta pàgina no ha pogut llegir què s’esborraria. No s’ha enviat cap sol·licitud d’esborrament.",
  heldLost:
    "L’opció Torna a començar esborra les dades que vas introduir abans que es parara la configuració.",
  recoverDeletes:
    "L’opció Recupera una còpia de seguretat esborra primer les dades que vas introduir abans que es parara la configuració.",
  heldChanged:
    "No s’ha executat esta petició. Pot ser que la configuració haja canviat des de l’última lectura. Prem «Torna a connectar» per a veure en quin punt es troba.",
  wipeUnavailable:
    "El servidor no ha pogut confirmar que siga segur esborrar esta configuració. No s’ha esborrat res. Prem «Torna a connectar» per a tornar-ho a comprovar.",
  wipeUnexpected:
    "El servidor conté fitxers o dades que esta configuració no hauria de tenir i per això no es pot esborrar. No s’ha canviat res.",
  wipeTooLarge:
    "Esta configuració conté més dades de les que el servidor pot comprovar i no es pot esborrar. No s’ha canviat res.",
  wipeUnreadable:
    "El servidor no ha pogut llegir alguns fitxers d’esta configuració. No s’ha esborrat res. Prem «Torna a connectar» per a tornar-ho a comprovar.",
  wipeFault: "Un error de Waitron impedix esborrar esta configuració. No s’ha canviat res.",
  wipeInsecure:
    "Esta configuració només es pot esborrar amb una connexió segura. Configura la connexió segura i torna-ho a provar.",
  setupFinished:
    "Esta configuració ja ha acabat i no es pot esborrar. Prem «Torna a connectar» per a continuar.",
  abandon: "Abandona este intent",
  replace: "Introduïx les noves dades de configuració",
  statusUnreadable:
    "Esta pàgina no ha pogut comprovar en quin punt es troba la configuració. Torna-ho a provar.",
  scope: "Esta configuració ja ha començat i no se’n poden canviar les dades.",
  scopeCarryOn: "Esta configuració ja ha començat i no se’n poden canviar les dades.",
  carryOnFailed:
    "Esta pàgina no ha pogut llegir el pas següent de la configuració. Torna-ho a provar.",
} satisfies Partial<typeof initialOwnerCa>;

const galicianOwnerWords: typeof initialOwnerCa = {
  secureSetup: "A configuración precisa dunha conexión segura.",
  cannotContinue:
    "Waitron non pode usar os datos introducidos ata agora e a configuración non pode continuar.",
  startOptions:
    "Comeza de novo. Poderás configurar un restaurante novo ou recuperar o teu desde unha copia de seguridade.",
  settingsUnusable: "Falta a configuración deste servidor ou está danada e non se puido restaurar.",
  reportSent: "Enviouse un informe a Waitron.",
  settingsSecure: "Para restaurala cómpre unha conexión segura.",
  ...shared("gl-ES"),
  settingsUntil: "Este servidor non se pode usar ata que se restaure a configuración.",
  settingsNothingLost:
    "Ao restaurar a configuración non se perden as vendas, a carta nin as facturas.",
  settingsRestoreHeading: "Restaura a configuración",
  settingsNeedKey: "Precisas a chave mestra. Está na primeira páxina do paquete de recuperación.",
  settingsUntilChoice:
    "Este servidor non se pode usar ata que o recuperes desde unha copia de seguridade ou o configures de novo.",
  settingsNoOther: "Ningún outro servidor rexistra vendas deste restaurante.",
  settingsRestore: "Restaurar a configuración",
  didNotStart: "Waitron non se iniciou",
  spareOne:
    "Un servidor de reserva non o enviará. Os ficheiros antigos consérvanse neste servidor se hai espazo.",
  spareMany:
    "Un servidor de reserva non os enviará. Os ficheiros antigos consérvanse neste servidor se hai espazo.",
  unsentOne: "Neste servidor hai 1 rexistro de facturación que non se enviou á Axencia Tributaria.",
  unsentMany:
    "Neste servidor hai {count} rexistros de facturación que non se enviaron á Axencia Tributaria.",
  salesWarning: "Pódense perder as vendas posteriores á última copia de seguridade.",
  withoutBackup: "Só se non hai copia de seguridade. O restaurante empeza sen os seus datos.",
  setupAgain: "Configurar de novo",
  anotherBox: "É este o servidor principal ou un de reserva?",
  tookOver: "O servidor {id} configurouse para substituír este",
  onlyOne: "Só un servidor Waitron debe poder rexistrar vendas á vez.",
  eitherOr:
    "Se hai outro servidor con Waitron en marcha, podes (a) engadir este servidor como reserva ou (b) apagar o outro para configurar este como servidor Waitron principal.",
  addSpare: "Engadir este servidor como reserva",
  beMain: "Configurar este como servidor Waitron principal",
  continues: "Esta páxina continuará cando o servidor estea listo.",
  boxMissing:
    "Esta páxina non atopa o servidor. Comproba que o servidor estea acendido e conectado á rede e téntao de novo.",
  heading: "Primeira configuración",
  recoverBackup: "Recupera unha copia de seguridade",
  waiting: "Reservando esta configuración para esta páxina…",
  interrupted: "Interrompeuse a primeira configuración",
  missingDatabase: "Falta a base de datos desta configuración, polo que non se pode continuar.",
  missingAsk:
    "O servidor non pode comprobar se a configuración enviou algo á AEAT ou rexistrou algunha venda. Segundo o rexistro:",
  reachedNotStarted: "A activación non comezou",
  reachedFiscalStarted: "A activación comezou, pero non consta que rematase",
  reachedFiscalFinished: "A activación rematou",
  missingBackup: "Se tes unha copia de seguridade, recupéraa.",
  missingConfirm: "Non se enviou nada á AEAT nin se fixo ningunha venda.",
  startAgain: "Comeza de novo",
  setupRecordDamaged:
    "O rexistro da configuración está danado. Waitron non pode saber se a configuración chegou á AEAT. Se o borras, tamén se borra a base de datos, incluídos os menús e os datos do persoal. Escolle Cancela para deixar todo como está.",
  recoveryRecordDamaged:
    "O rexistro da chave de recuperación da configuración está danado e non se pode ler.",
  retireConfirmed: "Borra o intento anterior e comeza de novo.",
  cancel: "Cancela",
  restarting: "Borrouse o intento anterior. Escolle Volve conectar para continuar.",
  stopAsk:
    "Primeiro tes que deter a configuración. Non se pode desfacer. Péchalle a configuración á persoa que a está a facer e non borra nada. Escolle Cancela para deixar todo como está.",
  stopConfirm: "Detén a configuración",
  stopped: "Detívose a configuración e non se borrou nada. Escolle Volve conectar.",
  stopNotAccepted:
    "O servidor non detivo a configuración porque a petición non viña da súa propia páxina cunha conexión segura. Non se cambiou nada. Configura a conexión segura e téntao de novo.",
  stopUnanswered:
    "Non se puido ler a resposta do servidor e non se sabe se a configuración se detivo. Preme «Volve conectar» para comprobalo.",
  stopReadUnanswered:
    "Non se puido ler a resposta do servidor, polo que esta páxina non detivo a configuración. Preme «Volve conectar» para tentalo de novo.",
  wipeReadUnanswered:
    "Esta páxina non puido ler que se borraría. Non se enviou ningunha solicitude de borrado.",
  wipeUnanswered: "O servidor non confirmou o borrado. Non se sabe se se borrou a configuración.",
  heldLost:
    "A opción Comeza de novo borra os datos que introduciches antes de que se detivese a configuración.",
  noInvoiceSent: "Non se enviou ningunha factura á AEAT.",
  recoverDeletes:
    "A opción Recupera unha copia de seguridade borra primeiro os datos que introduciches antes de que se detivese a configuración.",
  recoverThen: "Despois poderás escoller a copia de seguridade.",
  retireRecover: "Borra o intento anterior e recupera unha copia de seguridade.",
  heldChanged:
    "Non se levou a cabo esta petición. Pode que a configuración cambiase desde a última vez que esta páxina a leu. Preme «Volve conectar» para ver en que punto está.",
  keptFault:
    "A base de datos desta configuración contén rexistros que nunca se deben borrar, polo que non se pode borrar a configuración. Unha configuración sen rematar non debería ter ningún: é un fallo de Waitron.",
  wipeUnavailable:
    "O servidor non puido confirmar que sexa seguro borrar esta configuración. Non se borrou nada. Preme «Volve conectar» para comprobalo de novo.",
  wipeMayHaveFiled:
    "Pode que esta configuración enviase unha factura á AEAT, polo que non se pode borrar. Non se cambiou nada.",
  wipeUnexpected:
    "O servidor ten ficheiros ou datos que esta configuración non debería ter, polo que non se pode borrar. Non se cambiou nada.",
  wipeTooLarge:
    "Esta configuración ten máis datos dos que o servidor pode comprobar, polo que non se pode borrar. Non se cambiou nada.",
  wipeUnreadable:
    "O servidor non puido ler algúns ficheiros desta configuración. Non se borrou nada. Preme «Volve conectar» para comprobalo de novo.",
  wipeFault: "Un fallo de Waitron impide borrar esta configuración. Non se cambiou nada.",
  wipeInsecure:
    "Esta configuración só se pode borrar cunha conexión segura. Configura a conexión segura e téntao de novo.",
  setupDatabaseUnreadable: "A configuración anterior non se completou correctamente.",
  setupFinished:
    "Esta configuración xa rematou e non se pode borrar. Preme «Volve conectar» para continuar.",
  abandon: "Abandona este intento",
  replace: "Introduce os novos datos de configuración",
  retired: "Abandonouse o intento e conservouse o historial.",
  complete: "Completouse a configuración. Volve conectar co servidor.",
  reconnect: "Volve conectar",
  secureConnection: "Configura a conexión segura",
  statusUnreadable:
    "Esta páxina non puido comprobar en que punto está a configuración. Téntao de novo.",
  requestUnconfirmed:
    "O servidor non confirmou se levou a cabo esta petición. Carga de novo a páxina para comprobalo.",
  scope: "Esta configuración xa comezou e non se poden cambiar os seus datos.",
  scopeCarryOn: "Esta configuración xa comezou e non se poden cambiar os seus datos.",
  carryOnFailed: "Esta páxina non puido ler o seguinte paso da configuración. Téntao de novo.",
};

const valencianOwnerWords = { ...initialOwnerCa, ...initialOwnerValencia };

export function initialOwnerWords(locale: string): typeof initialOwnerCa {
  if (locale === "eu-ES") return basqueOwnerWords;
  if (locale === "gl-ES") return galicianOwnerWords;
  if (locale === "ca-ES-valencia") return valencianOwnerWords;
  if (locale === "ca-ES") return initialOwnerCa;
  return initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
}

const basqueOwnerWords: typeof initialOwnerCa = {
  secureSetup: "Konfigurazioak konexio segurua behar du.",
  cannotContinue:
    "Waitronek ezin ditu orain arte sartutako datuak erabili eta konfigurazioak ezin du aurrera egin.",
  startOptions:
    "Hasi berriro. Jatetxe berri bat konfiguratu edo zurea segurtasun-kopia batetik leheneratu ahal izango duzu.",
  settingsUnusable:
    "Zerbitzari honen ezarpenak hondatuta daude edo falta dira, eta ezin izan dira leheneratu.",
  reportSent: "Txosten bat bidali da Waitronera.",
  settingsSecure: "Leheneratzeko konexio segurua behar da.",
  ...shared("eu-ES"),
  settingsUntil: "Ezin da zerbitzari hau erabili ezarpenak leheneratu arte.",
  settingsNothingLost:
    "Ezarpenak leheneratzean ez da salmentarik, kartarik edo fakturarik galtzen.",
  settingsRestoreHeading: "Leheneratu ezarpenak",
  settingsNeedKey: "Gako nagusia behar duzu. Berreskuratze-paketearen lehen orrian dago.",
  settingsUntilChoice:
    "Ezin da zerbitzari hau erabili segurtasun-kopia batetik leheneratu edo berriro konfiguratu arte.",
  settingsNoOther: "Beste zerbitzaririk ez da ari jatetxe honetako salmentak erregistratzen.",
  settingsRestore: "Leheneratu ezarpenak",
  didNotStart: "Waitron ez da abiarazi",
  spareOne:
    "Ordezko zerbitzari batek ez du bidaliko. Fitxategi zaharrak zerbitzari honetan gordetzen dira, lekurik badago.",
  spareMany:
    "Ordezko zerbitzari batek ez ditu bidaliko. Fitxategi zaharrak zerbitzari honetan gordetzen dira, lekurik badago.",
  unsentOne:
    "Waitron zerbitzari honetan, fakturazio-erregistro bat ez zaio bidali Zerga Agentziari.",
  unsentMany:
    "Waitron zerbitzari honetan, {count} fakturazio-erregistro ez zaizkio bidali Zerga Agentziari.",
  salesWarning: "Baliteke azken segurtasun-kopiaren ondorengo salmentak galtzea.",
  withoutBackup: "Segurtasun-kopiarik ez badago bakarrik. Jatetxea bere daturik gabe hasten da.",
  setupAgain: "Konfiguratu berriro",
  anotherBox: "Hau zerbitzari nagusia da ala ordezkoa?",
  tookOver: "{id} zerbitzaria hau ordezkatzeko konfiguratu zen",
  onlyOne: "Waitron zerbitzari bakar batek erregistratu behar ditu salmentak aldi berean.",
  eitherOr:
    "Beste zerbitzari batean Waitron martxan badago, (a) gehitu zerbitzari hau ordezko gisa edo (b) itzali bestea hau Waitron zerbitzari nagusi gisa konfiguratzeko.",
  addSpare: "Gehitu zerbitzari hau ordezko gisa",
  beMain: "Konfiguratu hau Waitron zerbitzari nagusi gisa",
  continues: "Zerbitzaria prest dagoenean, orri honek aurrera egingo du.",
  boxMissing:
    "Orri honek ezin du Waitron zerbitzaria aurkitu. Egiaztatu zerbitzaria piztuta eta sarera konektatuta dagoela eta saiatu berriro.",
  heading: "Hasierako konfigurazioa",
  recoverBackup: "Leheneratu segurtasun-kopiatik",
  waiting: "Konfigurazio hau orri honetarako gordetzen…",
  interrupted: "Hasierako konfigurazioa eten egin da",
  missingDatabase: "Konfigurazio honen datu-basea falta da eta ezin da aurrera egin.",
  missingAsk:
    "Waitron zerbitzari honek ezin du egiaztatu konfigurazio honetan AEATri ezer bidali edo salmentarik egin den. Erregistroaren arabera:",
  reachedNotStarted: "aktibazioa ez da hasi",
  reachedFiscalStarted: "aktibazioa hasi da, baina ez dago amaitu den berririk",
  reachedFiscalFinished: "aktibazioa amaitu da",
  missingBackup: "Segurtasun-kopia baduzu, leheneratu hortik.",
  missingConfirm: "Ez da ezer bidali AEATri eta ez da ezer saldu.",
  startAgain: "Hasi berriro",
  setupRecordDamaged:
    "Konfigurazioaren erregistroa hondatuta dago. Waitronek ezin du jakin datuak AEATera iritsi diren. Konfigurazioa ezabatzean, datu-basea ere ezabatuko da, karta eta langileen datuak barne. Utzi sakatuz gero, dena bere horretan geratuko da.",
  recoveryRecordDamaged:
    "Konfigurazioaren berreskuratze-gakoaren erregistroa hondatuta dago eta ezin da irakurri.",
  retireConfirmed: "Ezabatu aurreko saiakera eta hasi berriro.",
  cancel: "Utzi",
  restarting: "Aurreko saiakera ezabatu da. Konektatu berriro jarraitzeko.",
  stopAsk:
    "Lehenik, konfigurazioa gelditu behar da. Ezin da atzera egin. Konfigurazioa egiten ari denari saioa amaituko zaio, baina ez da ezer ezabatuko. Utzi sakatuz gero, dena bere horretan geratuko da.",
  stopConfirm: "Gelditu konfigurazio hau",
  stopped: "Konfigurazioa gelditu da eta ez da ezer ezabatu. Konektatu berriro.",
  stopNotAccepted:
    "Zerbitzariak ez du konfigurazioa gelditu, eskaera ez delako zerbitzariaren orritik konexio seguru baten bidez iritsi. Ez da ezer aldatu. Konfiguratu konexio segurua eta saiatu berriro.",
  stopUnanswered:
    "Ezin izan da zerbitzariaren erantzuna irakurri eta ez dakigu konfigurazioa gelditu den. Sakatu «Konektatu berriro» egiaztatzeko.",
  stopReadUnanswered:
    "Ezin izan da zerbitzariaren erantzuna irakurri eta orri honek ez du konfigurazioa gelditu. Sakatu «Konektatu berriro» berriz saiatzeko.",
  wipeReadUnanswered:
    "Orri honek ezin izan du irakurri zer ezabatuko litzatekeen. Ez da ezabatzeko eskaerarik bidali.",
  wipeUnanswered:
    "Waitron zerbitzariak ez du ezabatzea berretsi. Ez dago argi konfigurazioa ezabatu den.",
  heldLost:
    "«Hasi berriro» aukerak erdibidean etendako konfigurazioan sartutako datuak ezabatuko ditu.",
  noInvoiceSent: "Ez da fakturarik bidali AEATri.",
  recoverDeletes:
    "«Leheneratu segurtasun-kopiatik» aukerak erdibidean etendako konfigurazioan sartutako datuak ezabatuko ditu lehenik.",
  recoverThen: "Ondoren, aukeratu segurtasun-kopia.",
  retireRecover: "Ezabatu aurreko saiakera eta leheneratu segurtasun-kopiatik.",
  heldChanged:
    "Ez da eskaera bete. Baliteke konfigurazioa aldatu izana orri honek azken aldiz irakurri zuenetik. Sakatu «Konektatu berriro» zein urratsetan dagoen ikusteko.",
  keptFault:
    "Konfigurazio honen datu-baseak inoiz ezabatu behar ez diren erregistroak ditu eta ezin da konfigurazioa ezabatu. Amaitu gabeko konfigurazio batek ez luke halakorik izan behar: Waitronen errorea da.",
  wipeUnavailable:
    "Zerbitzariak ezin izan du baieztatu konfigurazio hau ezabatzea segurua denik. Ez da ezer ezabatu. Sakatu «Konektatu berriro» berriz egiaztatzeko.",
  wipeMayHaveFiled:
    "Baliteke konfigurazio honek AEATi faktura bat bidali izana. Horregatik, ezin da konfigurazioa ezabatu. Ez da ezer aldatu.",
  wipeUnexpected:
    "Zerbitzariak konfigurazio honek izan behar ez lituzkeen fitxategiak edo datuak ditu. Horregatik, ezin da konfigurazioa ezabatu. Ez da ezer aldatu.",
  wipeTooLarge:
    "Konfigurazio honek zerbitzariak egiazta ditzakeen baino datu gehiago ditu eta ezin da ezabatu. Ez da ezer aldatu.",
  wipeUnreadable:
    "Zerbitzariak ezin izan ditu konfigurazio honetako fitxategi batzuk irakurri. Ez da ezer ezabatu. Sakatu «Konektatu berriro» berriz egiaztatzeko.",
  wipeFault: "Waitronen errore baten ondorioz ezin da konfigurazio hau ezabatu. Ez da ezer aldatu.",
  wipeInsecure:
    "Konfigurazio hau konexio seguru baten bidez soilik ezaba daiteke. Konfiguratu konexio segurua eta saiatu berriro.",
  setupDatabaseUnreadable: "Aurreko konfigurazioak huts egin du.",
  setupFinished:
    "Konfigurazio hau amaitu da dagoeneko eta ezin da ezabatu. Sakatu «Konektatu berriro» jarraitzeko.",
  abandon: "Utzi saiakera hau",
  replace: "Sartu konfigurazio-datu berriak",
  retired: "Saiakera bertan behera utzi da. Historia gorde da.",
  complete: "Konfigurazioa amaitu da. Konektatu berriro Waitron zerbitzarira.",
  reconnect: "Konektatu berriro",
  secureConnection: "Konfiguratu konexio segurua",
  statusUnreadable:
    "Orri honek ezin izan du egiaztatu konfigurazioa zein urratsetan dagoen. Saiatu berriro.",
  requestUnconfirmed:
    "Zerbitzariak ez du baieztatu eskaera bete duen ala ez. Kargatu berriro orri hau egiaztatzeko.",
  scope: "Konfigurazio hau hasi da dagoeneko eta ezin dira datuak aldatu.",
  scopeCarryOn: "Konfigurazio hau hasi da dagoeneko eta ezin dira datuak aldatu.",
  carryOnFailed:
    "Orri honek ezin izan du konfigurazioaren hurrengo urratsa irakurri. Saiatu berriro.",
};
