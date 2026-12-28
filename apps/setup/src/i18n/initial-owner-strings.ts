export const initialOwnerStrings = {
  en: {
    secureSetup: "Setup needs a secure connection.",
    setupStopped: "Setup stopped before it finished",
    cannotContinue: "Waitron cannot use what was entered so far, so setup cannot carry on.",
    startOptions:
      "Start again. You can then set up a new restaurant, or recover yours from a backup.",
    settingsUnusable: "This box's settings are damaged or missing, and could not be restored.",
    reportSent: "A report has been sent to Waitron.",
    settingsSecure: "Restoring them needs a secure connection.",
    settingsFault: "This box's settings are damaged or missing.",
    settingsUntil: "This box cannot be used until they are restored.",
    settingsNothingLost: "No sales, menu or invoices are lost by restoring the settings.",
    settingsRestoreHeading: "Restore the settings",
    settingsNeedKey: "You need the master key. It is on the first page of the recovery pack.",
    settingsUntilChoice:
      "This box cannot be used until you recover from backup or set it up again.",
    settingsSlow: "Restarting is taking longer than expected.",
    settingsNoOther: "No other box is taking sales for this restaurant.",
    settingsRestore: "Restore settings",
    didNotStart: "Waitron did not start",
    restaurantClosed: "Waitron cannot open this restaurant's data",
    spareOne: "A spare will not send it. The old files stay on this box if there is room.",
    spareMany: "A spare will not send them. The old files stay on this box if there is room.",
    unsentOne: "1 invoice record on this box has not been sent to the tax agency.",
    unsentMany: "{count} invoice records on this box have not been sent to the tax agency.",
    salesWarning: "Sales made after the last backup may be lost.",
    withoutBackup: "Only if there is no backup. All data will be lost.",
    setupAgain: "Set up again",
    anotherBox: "Is this the main box or a spare?",
    tookOver: "Box {id} was set up to replace this one",
    onlyOne: "Only one Waitron box should be allowed to take sales at a time.",
    eitherOr:
      "If another box is running Waitron, either (a) add this box as a spare or (b) shut down the other box to set up this box as the main Waitron server.",
    addSpare: "Add this box as a spare",
    beMain: "Set up this box as the main Waitron server",
    restartTitle: "The box is restarting",
    continues: "This page will continue when the box is ready.",
    boxMissing: "This page cannot find the box.",
    heading: "First setup",
    recoverBackup: "Recover from backup",
    waiting: "Saving setup ownership…",
    interrupted: "First setup was interrupted",
    missingDatabase: "The setup database is missing.",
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
      "The box did not accept a stop from this page, so nothing changed. It stops a setup only from its own page over a secure connection, so from this page Start again and Recover from backup are refused the same way.",
    stopUnanswered:
      "The box gave no readable reply to the stop request. It is unclear whether the setup stopped.",
    stopReadUnanswered:
      "The box gave no readable reply when this page checked the setup. No stop was sent.",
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
    heldChanged: "The setup changed after this page read it.",
    keptFault:
      "The setup database holds records that Waitron never deletes. An unfinished setup should hold none, so this is a fault in Waitron. Deleting this setup is not offered.",
    wipeUnavailable:
      "This box cannot confirm that deleting this setup is safe, so it is not offered.",
    wipeMayHaveFiled:
      "This box cannot show that this setup sent nothing to AEAT, so deleting it is not offered.",
    wipeUnexpected:
      "This box finds files or data it does not expect, so deleting this setup is not offered.",
    wipeTooLarge:
      "This setup holds more than Start again can check, so deleting it is not offered.",
    wipeUnreadable:
      "This box cannot read some of this setup's files, so deleting it is not offered.",
    wipeFault: "Deleting this setup is not offered because of a fault in Waitron.",
    wipeInsecure: "Deleting this setup needs the box's secure connection.",
    setupDatabaseUnreadable: "The previous setup process was unsuccessful.",
    setupFinished: "This setup already finished, so deleting it is not offered.",
    abandon: "Abandon this attempt",
    replace: "Enter new setup details",
    retired: "This attempt is abandoned. Its history is retained.",
    complete: "Setup is complete. Reconnect to the box.",
    reconnect: "Reconnect",
    secureConnection: "Set up secure connection",
    statusUnreadable: "This page could not check the setup status.",
    requestUnconfirmed: "The box did not confirm the result of the setup request.",
    scope: "Setup details are frozen.",
    scopeCarryOn: "Setup details are frozen.",
    carryOnFailed: "This page could not read the next step of this setup.",
  },
  es: {
    secureSetup: "La configuración necesita una conexión segura.",
    setupStopped: "La configuración se detuvo antes de terminar",
    cannotContinue:
      "Waitron no puede usar los datos introducidos hasta ahora y la configuración no puede continuar.",
    startOptions:
      "Empieza de nuevo. Podrás configurar un restaurante nuevo o recuperar el tuyo desde una copia de seguridad.",
    settingsUnusable:
      "Los ajustes de este servidor están dañados o faltan, y no se han podido restaurar.",
    reportSent: "Se ha enviado un informe a Waitron.",
    settingsSecure: "Para restaurarlos se necesita una conexión segura.",
    settingsFault: "Los ajustes de este servidor están dañados o faltan.",
    settingsUntil: "Este servidor no se puede usar hasta que se restauren.",
    settingsNothingLost:
      "No se pierden las ventas, la carta ni las facturas al restaurar los ajustes.",
    settingsRestoreHeading: "Restaura los ajustes",
    settingsNeedKey:
      "Necesitas la clave maestra. Está en la primera página del paquete de recuperación.",
    settingsUntilChoice:
      "Este servidor no se puede usar hasta que recuperes desde una copia de seguridad o lo configures de nuevo.",
    settingsSlow: "El reinicio está tardando más de lo previsto.",
    settingsNoOther: "Ningún otro servidor registra ventas de este restaurante.",
    settingsRestore: "Restaurar los ajustes",
    didNotStart: "Waitron no ha arrancado",
    restaurantClosed: "Waitron no puede abrir los datos de este restaurante",
    spareOne:
      "Un servidor de reserva no lo enviará. Los archivos antiguos se conservan en este servidor si hay espacio.",
    spareMany:
      "Un servidor de reserva no los enviará. Los archivos antiguos se conservan en este servidor si hay espacio.",
    unsentOne:
      "En este servidor hay 1 registro de facturación que no se ha enviado a la Agencia Tributaria.",
    unsentMany:
      "En este servidor hay {count} registros de facturación que no se han enviado a la Agencia Tributaria.",
    salesWarning: "Las ventas posteriores a la última copia de seguridad se pueden perder.",
    withoutBackup: "Solo si no hay copia de seguridad. Se perderán todos los datos.",
    setupAgain: "Configurar de nuevo",
    anotherBox: "¿Es este el servidor principal o uno de reserva?",
    tookOver: "El servidor {id} se configuró para sustituir a este",
    onlyOne: "Solo un servidor Waitron debe poder registrar ventas a la vez.",
    eitherOr:
      "Si hay otro servidor con Waitron en marcha, puedes (a) añadir este servidor como reserva o (b) apagar el otro para configurar este como servidor Waitron principal.",
    addSpare: "Añadir este servidor como reserva",
    beMain: "Configurar este como servidor Waitron principal",
    restartTitle: "El servidor se está reiniciando",
    continues: "Esta página continuará cuando el servidor esté listo.",
    boxMissing: "Esta página no encuentra el servidor.",
    heading: "Primera configuración",
    recoverBackup: "Recuperar desde una copia de seguridad",
    waiting: "Guardando titularidad de configuración…",
    interrupted: "La configuración inicial se interrumpió",
    missingDatabase: "Falta la base de datos de configuración.",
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
      "El servidor no aceptó detener la configuración desde esta página, así que no cambió nada. Solo la detiene desde su propia página con una conexión segura, así que desde esta página Empezar de nuevo y Recuperar desde una copia se rechazan igual.",
    stopUnanswered:
      "El servidor no dio una respuesta legible a la solicitud de detener la configuración. No se sabe si se detuvo.",
    stopReadUnanswered:
      "El servidor no dio una respuesta legible al consultar la configuración. No se envió ninguna solicitud para detenerla.",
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
    heldChanged: "La configuración cambió después de que esta página la leyera.",
    keptFault:
      "La base de datos de configuración guarda registros que Waitron nunca borra. Una configuración sin terminar no debería tener ninguno, así que es un fallo de Waitron. No se ofrece borrar esta configuración.",
    wipeUnavailable:
      "Este servidor no puede confirmar que borrar esta configuración sea seguro, así que no se ofrece.",
    wipeMayHaveFiled:
      "Este servidor no puede demostrar que esta configuración no haya enviado nada a la AEAT, así que no se ofrece borrarla.",
    wipeUnexpected:
      "Este servidor encuentra archivos o datos que no espera, así que no se ofrece borrar esta configuración.",
    wipeTooLarge:
      "Esta configuración guarda más de lo que Empezar de nuevo puede comprobar, así que no se ofrece borrarla.",
    wipeUnreadable:
      "Este servidor no puede leer algunos archivos de esta configuración, así que no se ofrece borrarla.",
    wipeFault: "No se ofrece borrar esta configuración por un fallo de Waitron.",
    wipeInsecure: "Para borrar esta configuración hace falta la conexión segura del servidor.",
    setupDatabaseUnreadable: "El proceso de configuración anterior no tuvo éxito.",
    setupFinished: "Esta configuración ya terminó, así que no se ofrece borrarla.",
    abandon: "Abandonar este intento",
    replace: "Introducir nuevos datos",
    retired: "Intento abandonado. Su historial se conserva.",
    complete: "Configuración completa. Reconecta con el servidor.",
    reconnect: "Reconectar",
    secureConnection: "Configurar conexión segura",
    statusUnreadable: "Esta página no pudo comprobar el estado de la configuración.",
    requestUnconfirmed: "El servidor no confirmó el resultado de la solicitud de configuración.",
    scope: "Los datos están fijados.",
    scopeCarryOn: "Los datos están fijados.",
    carryOnFailed: "Esta página no pudo leer el siguiente paso de esta configuración.",
  },
} as const;

export const initialOwnerCa: Record<keyof typeof initialOwnerStrings.en, string> = {
  secureSetup: "La configuració necessita una connexió segura.",
  setupStopped: "La configuració s’ha aturat abans d’acabar",
  cannotContinue:
    "Waitron no pot fer servir les dades introduïdes fins ara i la configuració no pot continuar.",
  startOptions:
    "Torna a començar. Podràs configurar un restaurant nou o recuperar el teu des d’una còpia de seguretat.",
  settingsUnusable:
    "La configuració d’aquest servidor està malmesa o falta i no s’ha pogut restaurar.",
  reportSent: "S’ha enviat un informe a Waitron.",
  settingsSecure: "Per restaurar-la cal una connexió segura.",
  settingsFault: "La configuració d’aquest servidor està malmesa o falta.",
  settingsUntil: "Aquest servidor no es pot fer servir fins que es restauri la configuració.",
  settingsNothingLost:
    "En restaurar la configuració no es perden les vendes, la carta ni les factures.",
  settingsRestoreHeading: "Restaura la configuració",
  settingsNeedKey: "Necessites la clau mestra. És a la primera pàgina del paquet de recuperació.",
  settingsUntilChoice:
    "Aquest servidor no es pot fer servir fins que el recuperis des d’una còpia de seguretat o el tornis a configurar.",
  settingsSlow: "El reinici triga més del previst.",
  settingsNoOther: "Cap altre servidor registra vendes d’aquest restaurant.",
  settingsRestore: "Restaura la configuració",
  didNotStart: "Waitron no s’ha iniciat",
  restaurantClosed: "Waitron no pot obrir les dades d’aquest restaurant",
  spareOne:
    "Un servidor de reserva no l’enviarà. Els fitxers antics es conserven en aquest servidor si hi ha espai.",
  spareMany:
    "Un servidor de reserva no els enviarà. Els fitxers antics es conserven en aquest servidor si hi ha espai.",
  unsentOne:
    "En aquest servidor hi ha 1 registre de facturació que no s’ha enviat a l’Agència Tributària.",
  unsentMany:
    "En aquest servidor hi ha {count} registres de facturació que no s’han enviat a l’Agència Tributària.",
  salesWarning: "Es poden perdre les vendes posteriors a l’última còpia de seguretat.",
  withoutBackup: "Només si no hi ha cap còpia de seguretat. Es perdran totes les dades.",
  setupAgain: "Torna a configurar",
  anotherBox: "Aquest servidor és el principal o un de reserva?",
  tookOver: "El servidor {id} es va configurar per substituir aquest",
  onlyOne: "Només un servidor Waitron ha de poder registrar vendes alhora.",
  eitherOr:
    "Si hi ha un altre servidor amb Waitron en marxa, pots (a) afegir aquest servidor com a reserva o (b) apagar l’altre per configurar aquest com a servidor Waitron principal.",
  addSpare: "Afegeix aquest servidor com a reserva",
  beMain: "Configura aquest com a servidor Waitron principal",
  restartTitle: "El servidor s’està reiniciant",
  continues: "Aquesta pàgina continuarà quan el servidor estigui a punt.",
  boxMissing: "Aquesta pàgina no troba el servidor.",
  heading: "Primera configuració",
  recoverBackup: "Recupera una còpia de seguretat",
  waiting: "S’està desant qui és el titular de la configuració…",
  interrupted: "La primera configuració s’ha interromput",
  missingDatabase: "Falta la base de dades de la configuració.",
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
    "El servidor no ha permès aturar la configuració des d’aquesta pàgina. No s’ha fet cap canvi. Només es pot aturar des de la pàgina del servidor amb una connexió segura. Les opcions Torna a començar i Recupera una còpia de seguretat tampoc es poden fer servir des d’aquí.",
  stopUnanswered:
    "El servidor no ha donat una resposta llegible a la sol·licitud d’aturar la configuració. No se sap si s’ha aturat.",
  stopReadUnanswered:
    "El servidor no ha donat una resposta llegible en consultar la configuració. No s’ha enviat cap sol·licitud per aturar-la.",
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
  heldChanged: "La configuració ha canviat des que aquesta pàgina la va llegir.",
  keptFault:
    "La base de dades de la configuració conté registres que Waitron no esborra mai. Una configuració incompleta no n’hauria de contenir. Hi ha un error a Waitron i no pots esborrar-la.",
  wipeUnavailable:
    "El servidor no pot confirmar que sigui segur esborrar la configuració, així que no ofereix aquesta opció.",
  wipeMayHaveFiled:
    "El servidor no pot demostrar que la configuració no va enviar res a l’AEAT i no et deixa esborrar-la.",
  wipeUnexpected:
    "El servidor ha trobat fitxers o dades que no esperava i no et deixa esborrar la configuració.",
  wipeTooLarge:
    "La configuració conté més dades de les que pot comprovar l’opció Torna a començar i no es pot esborrar.",
  wipeUnreadable:
    "El servidor no pot llegir alguns fitxers de la configuració i no et deixa esborrar-la.",
  wipeFault: "Un error de Waitron impedeix esborrar la configuració.",
  wipeInsecure: "Per esborrar la configuració, cal una connexió segura amb el servidor.",
  setupDatabaseUnreadable: "La configuració anterior no es va completar correctament.",
  setupFinished: "La configuració ja s’ha completat i no es pot esborrar.",
  abandon: "Abandona aquest intent",
  replace: "Introdueix les noves dades de configuració",
  retired: "S’ha abandonat l’intent i se n’ha conservat l’historial.",
  complete: "La configuració s’ha completat. Torna a connectar amb el servidor.",
  reconnect: "Torna a connectar",
  secureConnection: "Configura la connexió segura",
  statusUnreadable: "Aquesta pàgina no ha pogut comprovar l’estat de la configuració.",
  requestUnconfirmed: "El servidor no ha confirmat el resultat de la sol·licitud de configuració.",
  scope: "Les dades de la configuració s’han bloquejat.",
  scopeCarryOn: "Les dades de la configuració s’han bloquejat.",
  carryOnFailed: "La pàgina no ha pogut llegir el pas següent de la configuració.",
};

export const initialOwnerValencia = {
  settingsNeedKey:
    "Necessites la clau mestra. Està en la primera pàgina del paquet de recuperació.",
  settingsUnusable:
    "La configuració d’este servidor està malmesa o falta i no s’ha pogut restaurar.",
  reportSent: "S’ha enviat un informe a Waitron.",
  settingsSecure: "Per a restaurar-la cal una connexió segura.",
  settingsFault: "La configuració d’este servidor està malmesa o falta.",
  settingsUntil: "Este servidor no es pot fer servir fins que es restaure la configuració.",
  settingsUntilChoice:
    "Este servidor no es pot fer servir fins que el recuperes des d’una còpia de seguretat o el tornes a configurar.",
  settingsSlow: "El reinici tarda més del previst.",
  settingsNoOther: "Cap altre servidor registra vendes d’este restaurant.",
  didNotStart: "Waitron no s’ha iniciat",
  restaurantClosed: "Waitron no pot obrir les dades d’este restaurant",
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
  boxMissing: "Esta pàgina no troba el servidor.",
  waiting: "S’està guardant qui és el titular de la configuració…",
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
    "El servidor no ha permés parar la configuració des d’esta pàgina. No s’ha fet cap canvi. Només es pot parar des de la pàgina del servidor amb una connexió segura. Les opcions Torna a començar i Recupera una còpia de seguretat tampoc es poden fer servir des d’ací.",
  stopUnanswered:
    "El servidor no ha donat una resposta llegible a la sol·licitud de parar la configuració. No se sap si s’ha parat.",
  stopReadUnanswered:
    "El servidor no ha donat una resposta llegible en consultar la configuració. No s’ha enviat cap sol·licitud per a parar-la.",
  wipeReadUnanswered:
    "Esta pàgina no ha pogut llegir què s’esborraria. No s’ha enviat cap sol·licitud d’esborrament.",
  heldLost:
    "L’opció Torna a començar esborra les dades que vas introduir abans que es parara la configuració.",
  recoverDeletes:
    "L’opció Recupera una còpia de seguretat esborra primer les dades que vas introduir abans que es parara la configuració.",
  heldChanged: "La configuració ha canviat des que esta pàgina la va llegir.",
  wipeUnavailable:
    "El servidor no pot confirmar que siga segur esborrar la configuració, així que no oferix esta opció.",
  wipeUnexpected:
    "El servidor ha trobat fitxers o dades que no esperava i no et deixa esborrar la configuració.",
  wipeTooLarge:
    "La configuració conté més dades de les que pot comprovar l’opció Torna a començar i no es pot esborrar.",
  wipeUnreadable:
    "El servidor no pot llegir alguns fitxers de la configuració i no et deixa esborrar-la.",
  wipeFault: "Un error de Waitron impedix esborrar la configuració.",
  wipeInsecure: "Per a esborrar la configuració, cal una connexió segura amb el servidor.",
  setupFinished: "La configuració ja s’ha completat i no es pot esborrar.",
  abandon: "Abandona este intent",
  replace: "Introduïx les noves dades de configuració",
  statusUnreadable: "Esta pàgina no ha pogut comprovar l’estat de la configuració.",
  scope: "Les dades de la configuració s’han bloquejat.",
  scopeCarryOn: "Les dades de la configuració s’han bloquejat.",
  carryOnFailed: "La pàgina no ha pogut llegir el pas següent de la configuració.",
} satisfies Partial<typeof initialOwnerCa>;

const galicianOwnerWords: typeof initialOwnerCa = {
  secureSetup: "A configuración precisa dunha conexión segura.",
  setupStopped: "A configuración detívose antes de rematar",
  cannotContinue:
    "Waitron non pode usar os datos introducidos ata agora e a configuración non pode continuar.",
  startOptions:
    "Comeza de novo. Poderás configurar un restaurante novo ou recuperar o teu desde unha copia de seguridade.",
  settingsUnusable: "Falta a configuración deste servidor ou está danada e non se puido restaurar.",
  reportSent: "Enviouse un informe a Waitron.",
  settingsSecure: "Para restaurala cómpre unha conexión segura.",
  settingsFault: "Falta a configuración deste servidor ou está danada.",
  settingsUntil: "Este servidor non se pode usar ata que se restaure a configuración.",
  settingsNothingLost:
    "Ao restaurar a configuración non se perden as vendas, a carta nin as facturas.",
  settingsRestoreHeading: "Restaura a configuración",
  settingsNeedKey: "Precisas a chave mestra. Está na primeira páxina do paquete de recuperación.",
  settingsUntilChoice:
    "Este servidor non se pode usar ata que o recuperes desde unha copia de seguridade ou o configures de novo.",
  settingsSlow: "O reinicio está tardando máis do previsto.",
  settingsNoOther: "Ningún outro servidor rexistra vendas deste restaurante.",
  settingsRestore: "Restaurar a configuración",
  didNotStart: "Waitron non se iniciou",
  restaurantClosed: "Waitron non pode abrir os datos deste restaurante",
  spareOne:
    "Un servidor de reserva non o enviará. Os ficheiros antigos consérvanse neste servidor se hai espazo.",
  spareMany:
    "Un servidor de reserva non os enviará. Os ficheiros antigos consérvanse neste servidor se hai espazo.",
  unsentOne: "Neste servidor hai 1 rexistro de facturación que non se enviou á Axencia Tributaria.",
  unsentMany:
    "Neste servidor hai {count} rexistros de facturación que non se enviaron á Axencia Tributaria.",
  salesWarning: "Pódense perder as vendas posteriores á última copia de seguridade.",
  withoutBackup: "Só se non hai copia de seguridade. Perderanse todos os datos.",
  setupAgain: "Configurar de novo",
  anotherBox: "É este o servidor principal ou un de reserva?",
  tookOver: "O servidor {id} configurouse para substituír este",
  onlyOne: "Só un servidor Waitron debe poder rexistrar vendas á vez.",
  eitherOr:
    "Se hai outro servidor con Waitron en marcha, podes (a) engadir este servidor como reserva ou (b) apagar o outro para configurar este como servidor Waitron principal.",
  addSpare: "Engadir este servidor como reserva",
  beMain: "Configurar este como servidor Waitron principal",
  restartTitle: "O servidor está a reiniciarse",
  continues: "Esta páxina continuará cando o servidor estea listo.",
  boxMissing: "Esta páxina non atopa o servidor.",
  heading: "Primeira configuración",
  recoverBackup: "Recupera unha copia de seguridade",
  waiting: "Gardando quen é o titular da configuración…",
  interrupted: "Interrompeuse a primeira configuración",
  missingDatabase: "Falta a base de datos da configuración.",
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
    "O servidor non permitiu deter a configuración desde esta páxina. Non se fixo ningún cambio. Só se pode deter desde a páxina do servidor cunha conexión segura. As opcións Comeza de novo e Recupera unha copia de seguridade tampouco están dispoñibles aquí.",
  stopUnanswered:
    "O servidor non deu unha resposta lexible á solicitude de deter a configuración. Non se sabe se se detivo.",
  stopReadUnanswered:
    "O servidor non deu unha resposta lexible ao consultar a configuración. Non se enviou ningunha solicitude para detela.",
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
  heldChanged: "A configuración cambiou desde que esta páxina a leu.",
  keptFault:
    "A base de datos da configuración contén rexistros que Waitron nunca borra. Unha configuración incompleta non debería telos. Hai un erro en Waitron e non podes borrala.",
  wipeUnavailable:
    "O servidor non pode confirmar que sexa seguro borrar a configuración e non ofrece esa opción.",
  wipeMayHaveFiled:
    "O servidor non pode demostrar que a configuración non enviou nada á AEAT e non che permite borrala.",
  wipeUnexpected:
    "O servidor atopou ficheiros ou datos que non agardaba e non che permite borrar a configuración.",
  wipeTooLarge:
    "A configuración contén máis datos dos que pode comprobar a opción Comeza de novo e non se pode borrar.",
  wipeUnreadable:
    "O servidor non pode ler algúns ficheiros da configuración e non che permite borrala.",
  wipeFault: "Un erro de Waitron impide borrar a configuración.",
  wipeInsecure: "Para borrar a configuración cómpre unha conexión segura co servidor.",
  setupDatabaseUnreadable: "A configuración anterior non se completou correctamente.",
  setupFinished: "A configuración xa se completou e non se pode borrar.",
  abandon: "Abandona este intento",
  replace: "Introduce os novos datos de configuración",
  retired: "Abandonouse o intento e conservouse o historial.",
  complete: "Completouse a configuración. Volve conectar co servidor.",
  reconnect: "Volve conectar",
  secureConnection: "Configura a conexión segura",
  statusUnreadable: "Esta páxina non puido comprobar o estado da configuración.",
  requestUnconfirmed: "O servidor non confirmou o resultado da solicitude de configuración.",
  scope: "Bloqueáronse os datos da configuración.",
  scopeCarryOn: "Bloqueáronse os datos da configuración.",
  carryOnFailed: "A páxina non puido ler o seguinte paso da configuración.",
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
  setupStopped: "Konfigurazioa amaitu aurretik gelditu da",
  cannotContinue:
    "Waitronek ezin ditu orain arte sartutako datuak erabili eta konfigurazioak ezin du aurrera egin.",
  startOptions:
    "Hasi berriro. Jatetxe berri bat konfiguratu edo zurea segurtasun-kopia batetik leheneratu ahal izango duzu.",
  settingsUnusable:
    "Zerbitzari honen ezarpenak hondatuta daude edo falta dira, eta ezin izan dira leheneratu.",
  reportSent: "Txosten bat bidali da Waitronera.",
  settingsSecure: "Leheneratzeko konexio segurua behar da.",
  settingsFault: "Zerbitzari honen ezarpenak hondatuta daude edo falta dira.",
  settingsUntil: "Ezin da zerbitzari hau erabili ezarpenak leheneratu arte.",
  settingsNothingLost:
    "Ezarpenak leheneratzean ez da salmentarik, kartarik edo fakturarik galtzen.",
  settingsRestoreHeading: "Leheneratu ezarpenak",
  settingsNeedKey: "Gako nagusia behar duzu. Berreskuratze-paketearen lehen orrian dago.",
  settingsUntilChoice:
    "Ezin da zerbitzari hau erabili segurtasun-kopia batetik leheneratu edo berriro konfiguratu arte.",
  settingsSlow: "Berrabiaraztea espero baino gehiago luzatzen ari da.",
  settingsNoOther: "Beste zerbitzaririk ez da ari jatetxe honetako salmentak erregistratzen.",
  settingsRestore: "Leheneratu ezarpenak",
  didNotStart: "Waitron ez da abiarazi",
  restaurantClosed: "Waitronek ezin ditu jatetxe honen datuak ireki",
  spareOne:
    "Ordezko zerbitzari batek ez du bidaliko. Fitxategi zaharrak zerbitzari honetan gordetzen dira, lekurik badago.",
  spareMany:
    "Ordezko zerbitzari batek ez ditu bidaliko. Fitxategi zaharrak zerbitzari honetan gordetzen dira, lekurik badago.",
  unsentOne:
    "Waitron zerbitzari honetan, fakturazio-erregistro bat ez zaio bidali Zerga Agentziari.",
  unsentMany:
    "Waitron zerbitzari honetan, {count} fakturazio-erregistro ez zaizkio bidali Zerga Agentziari.",
  salesWarning: "Baliteke azken segurtasun-kopiaren ondorengo salmentak galtzea.",
  withoutBackup: "Segurtasun-kopiarik ez badago soilik. Datu guztiak galduko dira.",
  setupAgain: "Konfiguratu berriro",
  anotherBox: "Hau zerbitzari nagusia da ala ordezkoa?",
  tookOver: "{id} zerbitzaria hau ordezkatzeko konfiguratu zen",
  onlyOne: "Waitron zerbitzari bakar batek erregistratu behar ditu salmentak aldi berean.",
  eitherOr:
    "Beste zerbitzari batean Waitron martxan badago, (a) gehitu zerbitzari hau ordezko gisa edo (b) itzali bestea hau Waitron zerbitzari nagusi gisa konfiguratzeko.",
  addSpare: "Gehitu zerbitzari hau ordezko gisa",
  beMain: "Konfiguratu hau Waitron zerbitzari nagusi gisa",
  restartTitle: "Zerbitzaria berrabiarazten ari da",
  continues: "Zerbitzaria prest dagoenean, orri honek aurrera egingo du.",
  boxMissing: "Orri honek ezin du Waitron zerbitzaria aurkitu.",
  heading: "Hasierako konfigurazioa",
  recoverBackup: "Leheneratu segurtasun-kopiatik",
  waiting: "Konfigurazioaren ardura nork duen gordetzen…",
  interrupted: "Hasierako konfigurazioa eten egin da",
  missingDatabase: "Konfigurazioaren datu-basea falta da.",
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
    "Waitron zerbitzariak ez du onartu orri honetatik konfigurazioa gelditzea. Ez da ezer aldatu. Bere orritik eta konexio seguru baten bidez soilik onartzen du gelditzea. Horregatik, orri honetatik «Hasi berriro» eta «Leheneratu segurtasun-kopiatik» aukerak ere ukatzen ditu.",
  stopUnanswered:
    "Waitron zerbitzariak ez dio erantzun irakurgarririk eman gelditzeko eskaerari. Ez dago argi konfigurazioa gelditu den.",
  stopReadUnanswered:
    "Orri honek konfigurazioa egiaztatu duenean, Waitron zerbitzariak ez du erantzun irakurgarririk eman. Ez da gelditzeko eskaerarik bidali.",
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
  heldChanged: "Konfigurazioa aldatu egin da orri honek irakurri duenetik.",
  keptFault:
    "Konfigurazioaren datu-basean Waitronek inoiz ezabatzen ez dituen erregistroak daude. Amaitu gabeko konfigurazio batean ez luke halakorik egon behar. Waitronen akatsa da. Ezin da konfigurazio hau ezabatu.",
  wipeUnavailable:
    "Waitron zerbitzariak ezin du ziurtatu konfigurazio hau ezabatzea segurua denik. Ezin da ezabatu.",
  wipeMayHaveFiled:
    "Waitron zerbitzariak ezin du frogatu konfigurazio honek AEATri ezer bidali ez duenik. Ezin da ezabatu.",
  wipeUnexpected:
    "Waitron zerbitzariak ustekabeko fitxategiak edo datuak aurkitu ditu. Ezin da konfigurazio hau ezabatu.",
  wipeTooLarge:
    "Konfigurazio honek «Hasi berriro» aukerak egiazta ditzakeen baino datu gehiago ditu. Ezin da ezabatu.",
  wipeUnreadable:
    "Waitron zerbitzariak ezin ditu konfigurazio honetako fitxategi batzuk irakurri. Ezin da konfigurazioa ezabatu.",
  wipeFault: "Waitronen akats baten ondorioz ezin da konfigurazio hau ezabatu.",
  wipeInsecure: "Konfigurazio hau ezabatzeko Waitron zerbitzariaren konexio segurua behar da.",
  setupDatabaseUnreadable: "Aurreko konfigurazioak huts egin du.",
  setupFinished: "Konfigurazio hau amaitu da eta ezin da ezabatu.",
  abandon: "Utzi saiakera hau",
  replace: "Sartu konfigurazio-datu berriak",
  retired: "Saiakera bertan behera utzi da. Historia gorde da.",
  complete: "Konfigurazioa amaitu da. Konektatu berriro Waitron zerbitzarira.",
  reconnect: "Konektatu berriro",
  secureConnection: "Konfiguratu konexio segurua",
  statusUnreadable: "Orri honek ezin izan du konfigurazioaren egoera egiaztatu.",
  requestUnconfirmed: "Waitron zerbitzariak ez du konfigurazio-eskaeraren emaitza berretsi.",
  scope: "Konfigurazio-datuak ezin dira aldatu.",
  scopeCarryOn: "Konfigurazio-datuak ezin dira aldatu.",
  carryOnFailed: "Orri honek ezin izan du konfigurazioaren hurrengo urratsa irakurri.",
};
