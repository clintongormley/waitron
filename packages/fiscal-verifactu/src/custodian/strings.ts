import { seriesPurposeCa, type seriesPurposes, type FiscalSetupLocale } from "../setup/strings.js";

export type CustodyLocale = FiscalSetupLocale;
const en = {
  title: "Outside custody",
  version: "Tool / formats 1",
  separate: "Use this saved tool offline on the custodian’s separate computer.",
  original: "PUBLIC ORIGINAL",
  snapshot: "PUBLIC SNAPSHOT — may be stale",
  secret: "SECRET / SECRETO",
  originalWarning:
    "Keep one writable original. Every other copy is a snapshot. This tool cannot stop a fresh or altered copy printing another original.",
  snapshotWarning: "This copy may be stale. It cannot replace the current paper original.",
  secretWarning: "Whoever holds this paper can sign.",
  printCare:
    "Use a local printer outside the box. Check its queue and collect every page. Reconcile failed or spoiled sheets; securely dispose of secret waste. Operating-system and printer copies may remain.",
  separation:
    "Keep the protected file and secret paper outside the box and venue backups, apart from the public original. Restrict access to signing custody.",
  recovery:
    "Restore the same key. Continue with the same current paper original. A recovered key or snapshot does not tell you which entries are free.",
  exhaustion:
    "Never reuse a consumed entry, including failed or abandoned attempts. Stop at exhaustion; obtain a separately reserved block.",
  handoverCare:
    "Stop assignments during handover. Name the successor; transfer this original, history, file, passphrase access and secret paper. Recheck both recovery paths and current consumption. Account for outgoing secret copies; access does not disappear.",
  loss: "Stop if the master or all signing copies are lost, currency is uncertain or custody is disputed. Preserve history for outside incident resolution. Do not create another master or guess free names.",
  unassigned: "UNASSIGNED",
  scope: "Scope",
  custodian: "Custodian",
  fingerprint: "Full public fingerprint",
  generation: "Generation",
  block: "Block",
  request: "Check request",
  attempt: "Attempt",
  allocation: "Assignment",
  series: "Series / purpose",
  history: "Reservation / consumption / event / attempt / result / time",
  language: "Language",
  theme: "Theme",
  light: "Light",
  dark: "Dark",
  newMode: "New kit",
  resumeMode: "Reopen / existing kit",
  recoveryMode: "Check secret paper",
  hostRequest: "Public setup request",
  kitRequest: "Public kit-check request",
  loadRequest: "Load setup request",
  loadKit: "Load check request",
  existingQuestion: "Does this scope already have a current master?",
  yes: "Yes — use its custodian",
  no: "No — create the first kit",
  create: "Create key",
  passphrase: "Passphrase",
  confirmation: "Repeat passphrase",
  saveFile: "Save protected key",
  secretPrint: "Print secret recovery sheet",
  originalPrint: "Print the one public original",
  originalKept: "I checked and kept the one usable original",
  originalSpoiled: "Print failed / spoiled / uncertain",
  incident: "Public record reference",
  beginCheck: "Check saved file",
  savedFile: "Saved protected key file",
  reopen: "Reopen selected file",
  downloadRequest: "Save public check request",
  receipt: "Save check receipt",
  fileReceipt: "Saved-file receipt",
  paperReceipt: "Secret-paper receipt",
  verifyReceipts: "Verify both receipts",
  paper: "Transcribe the physical recovery sheet",
  checkPaper: "Check paper",
  actualAttestation:
    "I checked the actual paper in a clean session, hold the same current original, recorded its issue and accept custody limits.",
  attest: "Confirm custody",
  consult:
    "I consulted the current original, checked other systems/history and reserved these exact rows in ink.",
  reserve: "Confirm reservation",
  consumed:
    "I marked this assignment consumed for this event, source, node and operator on that original. Failure never frees it.",
  consume: "Sign consumed assignment",
  saveInput: "Save public allocation",
  saveKey: "Save public key",
  snapshotPrint: "Print snapshot",
  successor: "Named successor",
  handover: "Stop for handover",
  retainedCopies: "Outgoing copies retained / accounted for",
  handoverAttestation:
    "The successor has the same original, history, file, passphrase access and secret paper, checked both recovery paths and consulted current consumption.",
  finishHandover: "Record handover",
  stop: "Stop assignments",
  stopReason: "Loss / uncertainty / dispute reference",
  saveIncident: "Save public history",
  close: "Close and clear",
  refusal: "Request unsuccessful, please try again.",
  unsupported: "Crypto is unavailable.",
  paperLimit:
    "A receipt records a tool check. It cannot prove which physical sheet you used, sole custody or disposal. Close all tool sessions, open a clean recovery-only session and transcribe the actual printed sheet.",
  originalUnknown:
    "Original issued / print outcome unknown. Reconcile the sheet before proceeding. No automatic second original.",
  existingCare:
    "Use the existing custodian’s current original and signing path. Do not create a replacement kit. To reopen a kit made by this tool, load its public check request and saved file.",
  state: "Progress",
  bindings: "This setup",
  event: "Event",
  source: "Source",
  node: "Node",
  operator: "Administrator",
  reservation: "Reservation / consumption",
  eventAttempt: "Event / attempt",
  result: "Result",
  time: "Time",
  originalIssue: "Original issued / custodian / date / print outcome",
  saveBlock: "Save signed block",
  paperChecked: "Paper key checked",
  ready: "Ready",
  required: "Complete this field.",
  invalid: "Check this field.",
  correct: "Some fields are not valid.",
  selected: "Selected",
  noParallel:
    "I confirm no former machine for this setup and no parallel setup. This does not stop another machine remotely.",
};
const es: typeof en = {
  title: "Custodia externa",
  version: "Herramienta / formatos 1",
  separate:
    "Usa esta herramienta guardada sin conexión en el ordenador separado de quien custodia.",
  original: "ORIGINAL PÚBLICO",
  snapshot: "COPIA PÚBLICA — puede estar desactualizada",
  secret: "SECRET / SECRETO",
  originalWarning:
    "Conserva un solo original de registro. Las demás copias son instantáneas. Esta herramienta no impide que una copia nueva o modificada imprima otro original.",
  snapshotWarning:
    "Esta copia puede estar desactualizada. No sustituye al original vigente en papel.",
  secretWarning: "Quien tenga este papel puede firmar.",
  printCare:
    "Usa una impresora local fuera del servidor. Revisa su cola y recoge todas las hojas. Concilia las fallidas o estropeadas y destruye los residuos secretos de forma segura. Pueden quedar copias en el sistema y la impresora.",
  separation:
    "Guarda el archivo protegido y el papel secreto fuera del servidor y sus copias de seguridad, separados del original público. Limita el acceso a quien firma.",
  recovery:
    "Restaura la misma clave. Sigue con el mismo original vigente. Recuperar una clave o una copia no indica qué entradas están libres.",
  exhaustion:
    "Nunca reutilices una entrada consumida, aunque el intento falle o se abandone. Al agotarse, obtén otro bloque reservado por separado.",
  handoverCare:
    "Detén las asignaciones durante el relevo. Nombra a quien sigue; entrega este original, historial, archivo, acceso a la contraseña y papel secreto. Comprueba ambas recuperaciones y el consumo vigente. Registra las copias secretas retenidas; el acceso no desaparece.",
  loss: "Detén las asignaciones si falta el original o toda copia de firma, hay dudas de vigencia o disputa de custodia. Conserva el historial para resolverlo fuera del servidor. No crees otro original ni supongas nombres libres.",
  unassigned: "SIN ASIGNAR",
  scope: "Ámbito",
  custodian: "Custodia",
  fingerprint: "Huella pública completa",
  generation: "Generación",
  block: "Bloque",
  request: "Solicitud de comprobación",
  attempt: "Intento",
  allocation: "Asignación",
  series: "Series / finalidad",
  history: "Reserva / consumo / evento / intento / resultado / fecha",
  language: "Idioma",
  theme: "Tema",
  light: "Claro",
  dark: "Oscuro",
  newMode: "Primer kit",
  resumeMode: "Abrir kit / custodia existente",
  recoveryMode: "Comprobar papel secreto",
  hostRequest: "Solicitud pública de configuración",
  kitRequest: "Solicitud pública de comprobación",
  loadRequest: "Cargar configuración",
  loadKit: "Cargar comprobación",
  existingQuestion: "¿Ya existe un original vigente para este ámbito?",
  yes: "Sí — usar su custodia",
  no: "No — crear el primer kit",
  create: "Crear clave",
  passphrase: "Contraseña",
  confirmation: "Repite la contraseña",
  saveFile: "Guardar clave protegida",
  secretPrint: "Imprimir hoja secreta de recuperación",
  originalPrint: "Imprimir el único original público",
  originalKept: "Comprobé y conservé el único original válido",
  originalSpoiled: "Impresión fallida / estropeada / incierta",
  incident: "Referencia pública del registro",
  beginCheck: "Comprobar archivo guardado",
  savedFile: "Archivo de clave protegido guardado",
  reopen: "Abrir archivo seleccionado",
  downloadRequest: "Guardar solicitud pública",
  receipt: "Guardar comprobante",
  fileReceipt: "Comprobante del archivo",
  paperReceipt: "Comprobante del papel",
  verifyReceipts: "Verificar ambos comprobantes",
  paper: "Transcribe la hoja física de recuperación",
  checkPaper: "Comprobar papel",
  actualAttestation:
    "Comprobé el papel físico en una sesión limpia, tengo el mismo original vigente, registré su emisión y acepto los límites de custodia.",
  attest: "Confirmar custodia",
  consult:
    "Consulté el original vigente, revisé otros sistemas y el historial y reservé estas filas exactas con tinta.",
  reserve: "Confirmar reserva",
  consumed:
    "Marqué la asignación consumida para este evento, origen, nodo y persona en ese original. Un fallo nunca la libera.",
  consume: "Firmar asignación consumida",
  saveInput: "Guardar asignación pública",
  saveKey: "Guardar clave pública",
  snapshotPrint: "Imprimir copia",
  successor: "Persona sucesora",
  handover: "Detener para relevo",
  retainedCopies: "Copias salientes conservadas / registradas",
  handoverAttestation:
    "La persona sucesora tiene el mismo original, historial, archivo, acceso a la contraseña y papel secreto; comprobó ambas recuperaciones y consultó el consumo vigente.",
  finishHandover: "Registrar relevo",
  stop: "Detener asignaciones",
  stopReason: "Referencia de pérdida / duda / disputa",
  saveIncident: "Guardar historial público",
  close: "Cerrar y limpiar",
  refusal: "No se pudo completar la solicitud. Inténtalo de nuevo.",
  unsupported: "Criptografía no disponible.",
  paperLimit:
    "El comprobante registra una prueba de la herramienta. No demuestra qué hoja física usaste, custodia exclusiva ni destrucción. Cierra todas las sesiones, abre una sesión limpia solo de recuperación y transcribe la hoja impresa real.",
  originalUnknown:
    "Original emitido / resultado de impresión desconocido. Concilia la hoja antes de continuar. No se imprime otro original automáticamente.",
  existingCare:
    "Usa el original vigente y la firma de la custodia existente. No crees un kit sustituto. Para abrir un kit de esta herramienta, carga su solicitud pública y archivo guardado.",
  state: "Estado",
  bindings: "Esta configuración",
  event: "Evento",
  source: "Origen",
  node: "Nodo",
  operator: "Persona administradora",
  reservation: "Reserva / consumo",
  eventAttempt: "Evento / intento",
  result: "Resultado",
  time: "Fecha",
  originalIssue: "Emisión del original / custodia / fecha / resultado de impresión",
  saveBlock: "Guardar bloque firmado",
  paperChecked: "Clave del papel comprobada",
  ready: "Listo",
  required: "Completa este campo.",
  invalid: "Revisa este campo.",
  correct: "Hay campos que no son válidos.",
  selected: "Seleccionado",
  noParallel:
    "Confirmo que no hay máquina anterior para esta alta ni configuración paralela. Esto no detiene otra máquina a distancia.",
};
const ca: typeof en = {
  title: "Custòdia externa",
  version: "Eina i formats, versió 1",
  separate:
    "Utilitza l’eina desada sense connexió a l’ordinador independent de la persona responsable de la custòdia.",
  original: "ORIGINAL PÚBLIC",
  snapshot: "CÒPIA PÚBLICA — pot estar desactualitzada",
  secret: "SECRET DE SIGNATURA",
  originalWarning:
    "Conserva un sol original on puguis escriure. Qualsevol altra còpia reflecteix només un moment concret. L’eina no pot impedir que una còpia nova o modificada imprimeixi un altre original.",
  snapshotWarning:
    "Aquesta còpia pot estar desactualitzada. No pot substituir l’original vigent en paper.",
  secretWarning: "Qui tingui aquest full pot signar.",
  printCare:
    "Utilitza una impressora local fora del servidor. Comprova la cua i recull totes les pàgines. Repassa els fulls fallits o malmesos i destrueix de manera segura les restes amb informació secreta. Poden quedar còpies al sistema operatiu i a la impressora.",
  separation:
    "Conserva el fitxer protegit i el full secret fora del servidor i de les còpies de seguretat del local, separats de l’original públic. Restringeix l’accés a qui custodia la clau de signatura.",
  recovery:
    "Recupera la mateixa clau i continua amb el mateix original vigent en paper. Ni la clau recuperada ni una còpia indiquen quines entrades estan lliures.",
  exhaustion:
    "No reutilitzis cap entrada consumida, ni tan sols si l’intent ha fallat o s’ha abandonat. Quan s’esgotin les entrades, atura’t i obtén un bloc reservat per separat.",
  handoverCare:
    "Atura les assignacions durant el traspàs. Designa qui et rellevarà i lliura-li aquest original, l’historial, el fitxer, l’accés a la contrasenya i el full secret. Torna a comprovar les dues vies de recuperació i el consum actual. Controla les còpies secretes de qui cedeix la custòdia, perquè no perd l’accés automàticament.",
  loss: "Atura’t si es perd l’original mestre o totes les còpies de signatura, si no saps quin original és vigent o si hi ha una disputa sobre la custòdia. Conserva l’historial per resoldre l’incident externament. No creïs cap altre original mestre ni suposis quins noms estan lliures.",
  unassigned: "SENSE ASSIGNAR",
  scope: "Àmbit",
  custodian: "Responsable de la custòdia",
  fingerprint: "Empremta pública completa",
  generation: "Generació",
  block: "Bloc",
  request: "Sol·licitud de comprovació",
  attempt: "Intent",
  allocation: "Assignació",
  series: "Sèrie / finalitat",
  history: "Reserva / consum / esdeveniment / intent / resultat / hora",
  language: "Idioma",
  theme: "Tema",
  light: "Clar",
  dark: "Fosc",
  newMode: "Kit nou",
  resumeMode: "Torna a obrir un kit existent",
  recoveryMode: "Comprova el full secret",
  hostRequest: "Sol·licitud pública de configuració",
  kitRequest: "Sol·licitud pública de comprovació del kit",
  loadRequest: "Carrega la sol·licitud de configuració",
  loadKit: "Carrega la sol·licitud de comprovació",
  existingQuestion: "Ja hi ha un original mestre vigent per a aquest àmbit?",
  yes: "Sí, utilitza la custòdia existent",
  no: "No, crea el primer kit",
  create: "Crea la clau",
  passphrase: "Contrasenya",
  confirmation: "Repeteix la contrasenya",
  saveFile: "Desa la clau protegida",
  secretPrint: "Imprimeix el full secret de recuperació",
  originalPrint: "Imprimeix l’únic original públic",
  originalKept: "He comprovat i conservat l’únic original utilitzable",
  originalSpoiled: "Impressió fallida, malmesa o incerta",
  incident: "Referència del registre públic",
  beginCheck: "Comprova el fitxer desat",
  savedFile: "Fitxer desat de la clau protegida",
  reopen: "Torna a obrir el fitxer triat",
  downloadRequest: "Desa la sol·licitud pública de comprovació",
  receipt: "Desa el comprovant de la comprovació",
  fileReceipt: "Comprovant del fitxer desat",
  paperReceipt: "Comprovant del full secret",
  verifyReceipts: "Verifica tots dos comprovants",
  paper: "Transcriu el full de recuperació imprès",
  checkPaper: "Comprova el full",
  actualAttestation:
    "He comprovat el full físic en una sessió neta, conservo el mateix original vigent, n’he registrat l’emissió i accepto els límits de la custòdia.",
  attest: "Confirma la custòdia",
  consult:
    "He consultat l’original vigent, he comprovat els altres sistemes i l’historial i he reservat exactament aquestes files amb tinta.",
  reserve: "Confirma la reserva",
  consumed:
    "He marcat a l’original que aquesta assignació s’ha consumit per a aquest esdeveniment, origen, node i operador. Un error no l’allibera mai.",
  consume: "Signa l’assignació consumida",
  saveInput: "Desa l’assignació pública",
  saveKey: "Desa la clau pública",
  snapshotPrint: "Imprimeix una còpia",
  successor: "Persona designada per al relleu",
  handover: "Atura per fer el traspàs",
  retainedCopies: "Còpies de qui cedeix la custòdia conservades o comptabilitzades",
  handoverAttestation:
    "Qui assumeix la custòdia té el mateix original, l’historial, el fitxer, l’accés a la contrasenya i el full secret, ha comprovat les dues vies de recuperació i ha consultat el consum actual.",
  finishHandover: "Registra el traspàs",
  stop: "Atura les assignacions",
  stopReason: "Referència de la pèrdua, el dubte o la disputa",
  saveIncident: "Desa l’historial públic",
  close: "Tanca i esborra les dades",
  refusal: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  unsupported: "La criptografia no està disponible.",
  paperLimit:
    "Un comprovant registra una comprovació de l’eina. No demostra quin full físic has utilitzat, que només tu en tinguis la custòdia ni que l’hagis destruït. Tanca totes les sessions de l’eina, obre una sessió neta només per a la recuperació i transcriu el full imprès real.",
  originalUnknown:
    "S’ha emès l’original i se’n desconeix el resultat d’impressió. Comprova què ha passat amb el full abans de continuar. No s’imprimeix automàticament un segon original.",
  existingCare:
    "Utilitza l’original vigent i el sistema de signatura de qui ja té la custòdia. No creïs un kit de substitució. Per tornar a obrir un kit creat amb aquesta eina, carrega la sol·licitud pública de comprovació i el fitxer desat.",
  state: "Progrés",
  bindings: "Aquesta configuració",
  event: "Esdeveniment",
  source: "Origen",
  node: "Node del sistema",
  operator: "Administrador",
  reservation: "Reserva / consum",
  eventAttempt: "Esdeveniment / intent",
  result: "Resultat",
  time: "Hora",
  originalIssue: "Emissió de l’original / responsable de la custòdia / data / resultat d’impressió",
  saveBlock: "Desa el bloc signat",
  paperChecked: "S’ha comprovat la clau en paper",
  ready: "A punt",
  required: "Completa aquest camp.",
  invalid: "Comprova aquest camp.",
  correct: "Alguns camps no són vàlids.",
  selected: "Seleccionat",
  noParallel:
    "Confirmo que no hi ha cap màquina anterior per a aquesta configuració ni cap configuració paral·lela. Això no atura cap altra màquina a distància.",
};
const valencia: typeof en = {
  ...ca,
  separate:
    "Utilitza l’eina guardada sense connexió a l’ordinador independent de la persona responsable de la custòdia.",
  originalWarning:
    "Conserva un sol original on pugues escriure. Qualsevol altra còpia reflectix només un moment concret. L’eina no pot impedir que una còpia nova o modificada imprimisca un altre original.",
  snapshotWarning:
    "Esta còpia pot estar desactualitzada. No pot substituir l’original vigent en paper.",
  secretWarning: "Qui tinga este full pot signar.",
  printCare:
    "Utilitza una impressora local fora del servidor. Comprova la cua i recull totes les pàgines. Repassa els fulls fallits o malmesos i destruïx de manera segura les restes amb informació secreta. Poden quedar còpies al sistema operatiu i a la impressora.",
  separation:
    "Conserva el fitxer protegit i el full secret fora del servidor i de les còpies de seguretat del local, separats de l’original públic. Restringix l’accés a qui custodia la clau de signatura.",
  exhaustion:
    "No reutilitzes cap entrada consumida, ni tan sols si l’intent ha fallat o s’ha abandonat. Quan s’esgoten les entrades, para’t i obtén un bloc reservat per separat.",
  handoverCare:
    "Para les assignacions durant el traspàs. Designa qui et rellevarà i lliura-li este original, l’historial, el fitxer, l’accés a la contrasenya i el full secret. Torna a comprovar les dues vies de recuperació i el consum actual. Controla les còpies secretes de qui cedix la custòdia, perquè no perd l’accés automàticament.",
  loss: "Para’t si es perd l’original mestre o totes les còpies de signatura, si no saps quin original és vigent o si hi ha una disputa sobre la custòdia. Conserva l’historial per resoldre l’incident externament. No crees cap altre original mestre ni suposes quins noms estan lliures.",
  existingQuestion: "Ja hi ha un original mestre vigent per a este àmbit?",
  confirmation: "Repetix la contrasenya",
  saveFile: "Guarda la clau protegida",
  secretPrint: "Imprimix el full secret de recuperació",
  originalPrint: "Imprimix l’únic original públic",
  beginCheck: "Comprova el fitxer guardat",
  savedFile: "Fitxer guardat de la clau protegida",
  downloadRequest: "Guarda la sol·licitud pública de comprovació",
  receipt: "Guarda el comprovant de la comprovació",
  fileReceipt: "Comprovant del fitxer guardat",
  actualAttestation:
    "He comprovat el full físic en una sessió neta, conserve el mateix original vigent, n’he registrat l’emissió i accepte els límits de la custòdia.",
  consult:
    "He consultat l’original vigent, he comprovat els altres sistemes i l’historial i he reservat exactament estes files amb tinta.",
  consumed:
    "He marcat a l’original que esta assignació s’ha consumit per a este esdeveniment, origen, node i operador. Un error no l’allibera mai.",
  saveInput: "Guarda l’assignació pública",
  saveKey: "Guarda la clau pública",
  snapshotPrint: "Imprimix una còpia",
  handover: "Para per fer el traspàs",
  retainedCopies: "Còpies de qui cedix la custòdia conservades o comptabilitzades",
  handoverAttestation:
    "Qui assumix la custòdia té el mateix original, l’historial, el fitxer, l’accés a la contrasenya i el full secret, ha comprovat les dues vies de recuperació i ha consultat el consum actual.",
  stop: "Para les assignacions",
  saveIncident: "Guarda l’historial públic",
  paperLimit:
    "Un comprovant registra una comprovació de l’eina. No demostra quin full físic has utilitzat, que només tu en tingues la custòdia ni que l’hages destruït. Tanca totes les sessions de l’eina, obri una sessió neta només per a la recuperació i transcriu el full imprès real.",
  originalUnknown:
    "S’ha emès l’original i se’n desconeix el resultat d’impressió. Comprova què ha passat amb el full abans de continuar. No s’imprimix automàticament un segon original.",
  existingCare:
    "Utilitza l’original vigent i el sistema de signatura de qui ja té la custòdia. No crees un kit de substitució. Per tornar a obrir un kit creat amb esta eina, carrega la sol·licitud pública de comprovació i el fitxer guardat.",
  bindings: "Esta configuració",
  saveBlock: "Guarda el bloc signat",
  required: "Completa este camp.",
  invalid: "Comprova este camp.",
  noParallel:
    "Confirme que no hi ha cap màquina anterior per a esta configuració ni cap configuració paral·lela. Això no para cap altra màquina a distància.",
};
const words = { en, es, "ca-ES": ca, "ca-ES-valencia": valencia };

export function custodyStrings(locale: CustodyLocale) {
  return words[locale];
}
const regionalValues = {
  ...seriesPurposeCa,
  production: "Producció",
  preproduction: "Preproducció",
};
const valueLabels: Record<
  CustodyLocale,
  Readonly<Record<(typeof seriesPurposes)[number] | "production" | "preproduction", string>>
> = {
  "ca-ES": regionalValues,
  "ca-ES-valencia": regionalValues,
  en: {
    standard: "Simplified invoices (tickets)",
    full: "Full invoices",
    corrective: "Corrective receipts",
    full_corrective: "Corrective invoices",
    production: "Production",
    preproduction: "Preproduction",
  },
  es: {
    standard: "Facturas simplificadas (tickets)",
    full: "Facturas completas",
    corrective: "Tickets rectificativos",
    full_corrective: "Facturas rectificativas",
    production: "Producción",
    preproduction: "Preproducción",
  },
};
export function custodyValueLabel(value: string, locale: CustodyLocale): string {
  const labels: Readonly<Record<string, string>> = valueLabels[locale];
  return labels[value] ?? value;
}
const regionalStates = {
  new: "Sense comprovar",
  "file-saved-unchecked": "Comprova el fitxer desat",
  "file-checked": "Recuperacions verificades",
  "paper-check-pending": "Comprova el full imprès",
  ready: "A punt per reservar",
  handover: "Assignacions en pausa pel traspàs",
  stopped: "Assignacions aturades",
};
const stateLabels = {
  "ca-ES": regionalStates,
  "ca-ES-valencia": {
    ...regionalStates,
    "file-saved-unchecked": "Comprova el fitxer guardat",
    stopped: "Assignacions parades",
  },
  en: {
    new: "Not checked",
    "file-saved-unchecked": "Check the saved file",
    "file-checked": "Recovery checks verified",
    "paper-check-pending": "Check the printed paper",
    ready: "Ready to reserve",
    handover: "Assignments paused for handover",
    stopped: "Assignments stopped",
  },
  es: {
    new: "Sin comprobar",
    "file-saved-unchecked": "Comprueba el archivo guardado",
    "file-checked": "Recuperaciones verificadas",
    "paper-check-pending": "Comprueba el papel impreso",
    ready: "Listo para reservar",
    handover: "Asignaciones detenidas por relevo",
    stopped: "Asignaciones detenidas",
  },
};
export function custodyStateLabel(
  value: keyof typeof stateLabels.en,
  locale: CustodyLocale,
): string {
  return stateLabels[locale][value];
}
