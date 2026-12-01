export const initialOwnerStrings = {
  en: {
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
      "First this setup must be stopped. Stopping cannot be undone: it ends the setup for whoever is doing it, but deletes nothing. After Reconnect, Start again and Recover from backup show what they would delete before they delete anything. Cancel keeps everything as it is.",
    stopConfirm: "Stop this setup",
    stopped:
      "This setup is stopped, and nothing is deleted. Reconnect: then Start again and Recover from backup show what they would delete before they delete anything.",
    stopNotAccepted:
      "The box did not accept a stop from this page, so nothing changed. It stops a setup only from its own page over a secure connection, so from this page Start again and Recover from backup are refused the same way. Reconnect keeps everything as it is.",
    stopUnanswered:
      "This page got no answer it could read from the stop. The box may have restarted: Reconnect reads the setup again and shows where it stands.",
    stopReadUnanswered:
      "This page got no answer it could read from the box, so nothing was stopped. Start again and Recover from backup ask the box again; Reconnect reads the setup again and shows where it stands.",
    heldLost: "Start again deletes what was entered in the setup that stopped part way.",
    noInvoiceSent: "No invoice was sent to AEAT.",
    recoverDeletes:
      "Recover from backup first deletes what was entered in the setup that stopped part way.",
    recoverThen: "Then you choose the backup.",
    retireRecover: "Delete the old attempt and recover from a backup.",
    heldChanged: "The setup changed after this page read it. Try again.",
    keptFault:
      "The setup database holds records that Waitron never deletes. An unfinished setup should hold none, so this is a fault in Waitron. Deleting this setup is not offered. Reconnect keeps everything as it is.",
    wipeUnavailable:
      "This box cannot confirm that deleting this setup is safe, so it is not offered. Reconnect keeps everything as it is.",
    wipeMayHaveFiled:
      "This box cannot show that this setup sent nothing to AEAT, so deleting it is not offered. Reconnect keeps everything as it is.",
    wipeUnexpected:
      "This box finds files or data it does not expect, so deleting this setup is not offered. Reconnect keeps everything as it is. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    wipeTooLarge:
      "This setup holds more than Start again can check, so deleting it is not offered. Reconnect keeps everything as it is. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    wipeUnreadable:
      "This box cannot read some of this setup's files, so deleting it is not offered. Reconnect keeps everything as it is. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    wipeFault:
      "Deleting this setup is not offered because of a fault in Waitron. Reconnect keeps everything as it is.",
    wipeInsecure:
      "Deleting this setup needs the box's secure connection. Set it up, then open this page over it.",
    setupDatabaseUnreadable: "The previous setup process was unsuccessful.",
    setupFinished:
      "This setup already finished, so deleting it is not offered. Reconnect to check the saved result.",
    abandon: "Abandon this attempt",
    replace: "Enter new setup details",
    retired: "This attempt is abandoned. Its history is retained.",
    consumed: "This setup may already have used its invoice series. Keep it consumed.",
    complete: "Setup is complete. Reconnect to the box.",
    reconnect: "Reconnect",
    secureConnection: "Set up secure connection",
    error: "Reconnect to check the saved result. Do not repeat activation.",
    scope: "Setup details are frozen. Abandon this attempt before changing them.",
    scopeCarryOn:
      "Setup details are frozen. Reconnect goes on with them; Abandon this attempt to change them.",
    carryOnFailed:
      "This page could not read the next step of this setup. Reconnect tries again and goes on with this setup.",
  },
  es: {
    heading: "Primera configuración",
    recoverBackup: "Recuperar desde una copia",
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
      "Primero hay que detener esta configuración. Detenerla no se puede deshacer: termina la configuración para quien la esté haciendo, pero no borra nada. Después de reconectar, Empezar de nuevo y Recuperar desde una copia muestran lo que borrarían antes de borrar nada. Cancelar lo deja todo como está.",
    stopConfirm: "Detener esta configuración",
    stopped:
      "Esta configuración está detenida y no se ha borrado nada. Reconecta: después, Empezar de nuevo y Recuperar desde una copia muestran lo que borrarían antes de borrar nada.",
    stopNotAccepted:
      "El servidor no aceptó detener la configuración desde esta página, así que no cambió nada. Solo la detiene desde su propia página con una conexión segura, así que desde esta página Empezar de nuevo y Recuperar desde una copia se rechazan igual. Reconectar lo deja todo como está.",
    stopUnanswered:
      "Esta página no recibió una respuesta que pudiera leer al detener la configuración. Puede que el servidor se haya reiniciado: Reconectar vuelve a leer la configuración y muestra en qué punto está.",
    stopReadUnanswered:
      "Esta página no recibió una respuesta que pudiera leer del servidor, así que no se ha detenido nada. Empezar de nuevo y Recuperar desde una copia vuelven a preguntar al servidor; Reconectar vuelve a leer la configuración y muestra en qué punto está.",
    heldLost:
      "Empezar de nuevo borra lo que se introdujo en la configuración que se detuvo a medias.",
    noInvoiceSent: "No se envió ninguna factura a la AEAT.",
    recoverDeletes:
      "Recuperar desde una copia primero borra lo que se introdujo en la configuración que se detuvo a medias.",
    recoverThen: "Después eliges la copia.",
    retireRecover: "Borrar el intento anterior y recuperar desde una copia.",
    heldChanged:
      "La configuración cambió después de que esta página la leyera. Inténtalo otra vez.",
    keptFault:
      "La base de datos de configuración guarda registros que Waitron nunca borra. Una configuración sin terminar no debería tener ninguno, así que es un fallo de Waitron. No se ofrece borrar esta configuración. Reconectar lo deja todo como está.",
    wipeUnavailable:
      "Este servidor no puede confirmar que borrar esta configuración sea seguro, así que no se ofrece. Reconectar lo deja todo como está.",
    wipeMayHaveFiled:
      "Este servidor no puede demostrar que esta configuración no haya enviado nada a la AEAT, así que no se ofrece borrarla. Reconectar lo deja todo como está.",
    wipeUnexpected:
      "Este servidor encuentra archivos o datos que no espera, así que no se ofrece borrar esta configuración. Reconectar lo deja todo como está. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    wipeTooLarge:
      "Esta configuración guarda más de lo que Empezar de nuevo puede comprobar, así que no se ofrece borrarla. Reconectar lo deja todo como está. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    wipeUnreadable:
      "Este servidor no puede leer algunos archivos de esta configuración, así que no se ofrece borrarla. Reconectar lo deja todo como está. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    wipeFault:
      "No se ofrece borrar esta configuración por un fallo de Waitron. Reconectar lo deja todo como está.",
    wipeInsecure:
      "Para borrar esta configuración hace falta la conexión segura del servidor. Configúrala y abre esta página con ella.",
    setupDatabaseUnreadable: "El proceso de configuración anterior no tuvo éxito.",
    setupFinished:
      "Esta configuración ya terminó, así que no se ofrece borrarla. Reconecta para comprobar el resultado guardado.",
    abandon: "Abandonar este intento",
    replace: "Introducir nuevos datos",
    retired: "Intento abandonado. Su historial se conserva.",
    consumed:
      "Puede que esta configuración ya haya usado su serie de facturas. Consérvala como consumida.",
    complete: "Configuración completa. Reconecta con el servidor.",
    reconnect: "Reconectar",
    secureConnection: "Configurar conexión segura",
    error: "Reconecta para comprobar el resultado guardado. No repitas la activación.",
    scope: "Los datos están fijados. Abandona este intento antes de cambiarlos.",
    scopeCarryOn:
      "Los datos están fijados. Reconectar sigue con ellos; abandona este intento para cambiarlos.",
    carryOnFailed:
      "Esta página no pudo leer el siguiente paso de esta configuración. Reconectar lo vuelve a intentar y sigue con esta configuración.",
  },
} as const;

export const initialOwnerCa: Record<keyof typeof initialOwnerStrings.en, string> = {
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
    "Primer has d’aturar la configuració. No es pot desfer: tanca la configuració a la persona que l’està fent i no esborra res. Després de triar Torna a connectar, les opcions Torna a començar i Recupera una còpia de seguretat et mostraran què esborraran abans de fer-ho. Tria Cancel·la per deixar-ho tot com està.",
  stopConfirm: "Atura la configuració",
  stopped:
    "La configuració s’ha aturat i no s’ha esborrat res. Tria Torna a connectar. Després, Torna a començar i Recupera una còpia de seguretat et mostraran què esborraran abans de fer-ho.",
  stopNotAccepted:
    "El servidor no ha permès aturar la configuració des d’aquesta pàgina. No s’ha fet cap canvi. Només es pot aturar des de la pàgina del servidor amb una connexió segura. Les opcions Torna a començar i Recupera una còpia de seguretat tampoc es poden fer servir des d’aquí. Si tries Torna a connectar, no es canvia res.",
  stopUnanswered:
    "La pàgina no ha pogut llegir la resposta a l’ordre d’aturar la configuració. Pot ser que el servidor s’hagi reiniciat. Tria Torna a connectar per consultar-ne l’estat.",
  stopReadUnanswered:
    "La pàgina no ha pogut llegir la resposta del servidor i no s’ha aturat res. Torna a començar i Recupera una còpia de seguretat tornaran a consultar el servidor. Tria Torna a connectar per consultar l’estat de la configuració.",
  heldLost:
    "L’opció Torna a començar esborra les dades que vas introduir abans que s’aturés la configuració.",
  noInvoiceSent: "No es va enviar cap factura a l’AEAT.",
  recoverDeletes:
    "L’opció Recupera una còpia de seguretat esborra primer les dades que vas introduir abans que s’aturés la configuració.",
  recoverThen: "Després podràs triar la còpia de seguretat.",
  retireRecover: "Esborra l’intent anterior i recupera una còpia de seguretat.",
  heldChanged: "La configuració ha canviat des que aquesta pàgina la va llegir. Torna-ho a provar.",
  keptFault:
    "La base de dades de la configuració conté registres que Waitron no esborra mai. Una configuració incompleta no n’hauria de contenir. Hi ha un error a Waitron i no pots esborrar-la. Si tries Torna a connectar, no es canvia res.",
  wipeUnavailable:
    "El servidor no pot confirmar que sigui segur esborrar la configuració, així que no ofereix aquesta opció. Si tries Torna a connectar, no es canvia res.",
  wipeMayHaveFiled:
    "El servidor no pot demostrar que la configuració no va enviar res a l’AEAT i no et deixa esborrar-la. Si tries Torna a connectar, no es canvia res.",
  wipeUnexpected:
    "El servidor ha trobat fitxers o dades que no esperava i no et deixa esborrar la configuració. Si tries Torna a connectar, no es canvia res. Si reinstal·les Waitron, el servidor torna a començar de zero i es perden totes les dades, incloses les vendes, llevat que després restauris una còpia de seguretat.",
  wipeTooLarge:
    "La configuració conté més dades de les que pot comprovar l’opció Torna a començar i no es pot esborrar. Si tries Torna a connectar, no es canvia res. Si reinstal·les Waitron, el servidor torna a començar de zero i es perden totes les dades, incloses les vendes, llevat que després restauris una còpia de seguretat.",
  wipeUnreadable:
    "El servidor no pot llegir alguns fitxers de la configuració i no et deixa esborrar-la. Si tries Torna a connectar, no es canvia res. Si reinstal·les Waitron, el servidor torna a començar de zero i es perden totes les dades, incloses les vendes, llevat que després restauris una còpia de seguretat.",
  wipeFault:
    "Un error de Waitron impedeix esborrar la configuració. Si tries Torna a connectar, no es canvia res.",
  wipeInsecure:
    "Per esborrar la configuració, estableix una connexió segura amb el servidor i obre-hi aquesta pàgina.",
  setupDatabaseUnreadable: "La configuració anterior no es va completar correctament.",
  setupFinished:
    "La configuració ja s’ha completat i no es pot esborrar. Tria Torna a connectar per comprovar el resultat desat.",
  abandon: "Abandona aquest intent",
  replace: "Introdueix les noves dades de configuració",
  retired: "S’ha abandonat l’intent i se n’ha conservat l’historial.",
  consumed:
    "Pot ser que la configuració ja hagi fet servir les seves sèries de facturació. Mantén-les com a utilitzades.",
  complete: "La configuració s’ha completat. Torna a connectar amb el servidor.",
  reconnect: "Torna a connectar",
  secureConnection: "Configura la connexió segura",
  error: "Torna a connectar per comprovar el resultat desat. No repeteixis l’activació.",
  scope:
    "Les dades de la configuració s’han bloquejat. Tria Abandona aquest intent abans de canviar-les.",
  scopeCarryOn:
    "Les dades de la configuració s’han bloquejat. Tria Torna a connectar per continuar amb aquestes dades o Abandona aquest intent per canviar-les.",
  carryOnFailed:
    "La pàgina no ha pogut llegir el pas següent de la configuració. Tria Torna a connectar per tornar-ho a provar i continuar.",
};

export const initialOwnerValencia = {
  waiting: "S’està guardant qui és el titular de la configuració…",
  reachedFiscalStarted: "L’activació va començar, però no consta que acabara",
  setupRecordDamaged:
    "El registre de la configuració està danyat. Waitron no pot saber si la configuració va arribar a l’AEAT. Si l’esborres, també se n’esborra la base de dades, inclosos els menús i les dades del personal. Tria Cancel·la per a deixar-ho tot com està.",
  recoveryRecordDamaged:
    "El registre de la clau de recuperació de la configuració està danyat i no es pot llegir.",
  restarting: "S’ha esborrat l’intent anterior. Tria Torna a connectar per a continuar.",
  stopAsk:
    "Primer has de parar la configuració. No es pot desfer: tanca la configuració a la persona que l’està fent i no esborra res. Després de triar Torna a connectar, les opcions Torna a començar i Recupera una còpia de seguretat et mostraran què esborraran abans de fer-ho. Tria Cancel·la per a deixar-ho tot com està.",
  stopConfirm: "Para la configuració",
  stopped:
    "La configuració s’ha parat i no s’ha esborrat res. Tria Torna a connectar. Després, Torna a començar i Recupera una còpia de seguretat et mostraran què esborraran abans de fer-ho.",
  stopNotAccepted:
    "El servidor no ha permés parar la configuració des d’esta pàgina. No s’ha fet cap canvi. Només es pot parar des de la pàgina del servidor amb una connexió segura. Les opcions Torna a començar i Recupera una còpia de seguretat tampoc es poden fer servir des d’ací. Si tries Torna a connectar, no es canvia res.",
  stopUnanswered:
    "La pàgina no ha pogut llegir la resposta a l’ordre de parar la configuració. Pot ser que el servidor s’haja reiniciat. Tria Torna a connectar per a consultar-ne l’estat.",
  stopReadUnanswered:
    "La pàgina no ha pogut llegir la resposta del servidor i no s’ha parat res. Torna a començar i Recupera una còpia de seguretat tornaran a consultar el servidor. Tria Torna a connectar per a consultar l’estat de la configuració.",
  heldLost:
    "L’opció Torna a començar esborra les dades que vas introduir abans que es parara la configuració.",
  recoverDeletes:
    "L’opció Recupera una còpia de seguretat esborra primer les dades que vas introduir abans que es parara la configuració.",
  heldChanged: "La configuració ha canviat des que esta pàgina la va llegir. Torna-ho a provar.",
  wipeUnavailable:
    "El servidor no pot confirmar que siga segur esborrar la configuració, així que no oferix esta opció. Si tries Torna a connectar, no es canvia res.",
  wipeUnexpected:
    "El servidor ha trobat fitxers o dades que no esperava i no et deixa esborrar la configuració. Si tries Torna a connectar, no es canvia res. Si reinstal·les Waitron, el servidor torna a començar de zero i es perden totes les dades, incloses les vendes, llevat que després restaures una còpia de seguretat.",
  wipeTooLarge:
    "La configuració conté més dades de les que pot comprovar l’opció Torna a començar i no es pot esborrar. Si tries Torna a connectar, no es canvia res. Si reinstal·les Waitron, el servidor torna a començar de zero i es perden totes les dades, incloses les vendes, llevat que després restaures una còpia de seguretat.",
  wipeUnreadable:
    "El servidor no pot llegir alguns fitxers de la configuració i no et deixa esborrar-la. Si tries Torna a connectar, no es canvia res. Si reinstal·les Waitron, el servidor torna a començar de zero i es perden totes les dades, incloses les vendes, llevat que després restaures una còpia de seguretat.",
  wipeFault:
    "Un error de Waitron impedix esborrar la configuració. Si tries Torna a connectar, no es canvia res.",
  wipeInsecure:
    "Per a esborrar la configuració, establix una connexió segura amb el servidor i obri-hi esta pàgina.",
  setupFinished:
    "La configuració ja s’ha completat i no es pot esborrar. Tria Torna a connectar per a comprovar el resultat guardat.",
  abandon: "Abandona este intent",
  replace: "Introduïx les noves dades de configuració",
  consumed:
    "Pot ser que la configuració ja haja fet servir les seues sèries de facturació. Mantín-les com a utilitzades.",
  error: "Torna a connectar per a comprovar el resultat guardat. No repetisques l’activació.",
  scope:
    "Les dades de la configuració s’han bloquejat. Tria Abandona este intent abans de canviar-les.",
  scopeCarryOn:
    "Les dades de la configuració s’han bloquejat. Tria Torna a connectar per a continuar amb estes dades o Abandona este intent per a canviar-les.",
  carryOnFailed:
    "La pàgina no ha pogut llegir el pas següent de la configuració. Tria Torna a connectar per a tornar-ho a provar i continuar.",
} satisfies Partial<typeof initialOwnerCa>;

const valencianOwnerWords = { ...initialOwnerCa, ...initialOwnerValencia };

export function initialOwnerWords(locale: string): typeof initialOwnerCa {
  if (locale === "ca-ES-valencia") return valencianOwnerWords;
  if (locale === "ca-ES") return initialOwnerCa;
  return initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
}
