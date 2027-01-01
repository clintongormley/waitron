const workbookCa = {
  invoiceSheet: "Factures",
  invoiceIntro:
    "Registres de facturació que el nou servidor principal no tenia en el moment indicat ({time}), l’última vegada que va comunicar al servidor actual què tenia. Pot ser que el servidor actual encara n’hi enviï alguns abans que se n’esborrin les dades.",
  uncomparedIntro:
    "Tots els registres de facturació del servidor actual, {time}. No s’han comparat amb els del nou servidor principal i pot ser que ja en tingui alguns.",
  chainFields: {
    nodeId: "Servidor",
    sifId: "Registre del sistema",
    idSistemaInformatico: "Sistema",
    numeroInstalacion: "Instal·lació",
  } as Readonly<Record<string, string>>,
  voidedAtColumn: "Data d’anul·lació",
  recordColumns: [
    "Cadena",
    "Número de registre",
    "Tipus de registre",
    "Data de creació del registre",
    "Estat de l’enviament a l’AEAT",
    "Cadena completa a la llista",
  ],
  recordTypes: { issue: "Alta", cancellation: "Anul·lació" },
  filingStates: {
    pendiente: "Pendent",
    enviando: "En curs d’enviament",
    aceptado: "Acceptat",
    aceptado_con_errores: "Acceptat amb errors",
    rechazado: "Rebutjat",
    retenido: "Apartat",
  } as Readonly<Record<string, string>>,
  notFiled: "Sense estat d’enviament",
  yes: "Sí",
  no: "No",
  hoursSheet: "Jornada laboral",
} as const;
export const OLD_BOX_DATA_WORDS = {
  "ca-ES": workbookCa,
  "ca-ES-valencia": {
    ...workbookCa,
    invoiceIntro:
      "Registres de facturació que el nou servidor principal no tenia en el moment indicat ({time}), l’última vegada que va comunicar al servidor actual què tenia. Pot ser que el servidor actual encara n’hi envie alguns abans que se n’esborren les dades.",
    uncomparedIntro:
      "Tots els registres de facturació del servidor actual, {time}. No s’han comparat amb els del nou servidor principal i pot ser que ja en tinga alguns.",
  },
  en: {
    invoiceSheet: "Invoices",
    invoiceIntro:
      "Invoice records the new main box did not have at {time}, when it last told this box what it holds. This box may still send some of these to it before it is wiped.",
    uncomparedIntro:
      "Every invoice record this box holds, {time}. No comparison with the new main box was made, so some of these may already be on it.",
    chainFields: {
      nodeId: "Box",
      sifId: "System record",
      idSistemaInformatico: "System",
      numeroInstalacion: "Installation",
    } as Readonly<Record<string, string>>,
    voidedAtColumn: "Voided at",
    recordColumns: [
      "Chain",
      "Record number",
      "Record type",
      "Record created at",
      "Filing state with AEAT",
      "Whole chain listed",
    ],
    recordTypes: { issue: "Issue", cancellation: "Cancellation" },
    filingStates: {
      pendiente: "Waiting",
      enviando: "Sending",
      aceptado: "Accepted",
      aceptado_con_errores: "Accepted with errors",
      rechazado: "Refused",
      retenido: "Set aside",
    } as Readonly<Record<string, string>>,
    notFiled: "No filing state",
    yes: "Yes",
    no: "No",
    hoursSheet: "Working hours",
  },
  "gl-ES": {
    invoiceSheet: "Facturas",
    invoiceIntro:
      "Rexistros de facturación que o novo servidor principal non tiña o {time}, a última vez que lle indicou a este servidor o que ten. É posible que este servidor aínda lle envíe algúns antes de borrarse.",
    uncomparedIntro:
      "Todos os rexistros de facturación deste servidor, {time}. Non se compararon cos do novo servidor principal, polo que algúns poden estar xa nel.",
    chainFields: {
      nodeId: "Servidor",
      sifId: "Rexistro do sistema",
      idSistemaInformatico: "Sistema",
      numeroInstalacion: "Instalación",
    } as Readonly<Record<string, string>>,
    voidedAtColumn: "Anulada o",
    recordColumns: [
      "Cadea",
      "Número de rexistro",
      "Tipo de rexistro",
      "Rexistro creado o",
      "Estado do envío á AEAT",
      "Cadea completa listada",
    ],
    recordTypes: { issue: "Alta", cancellation: "Anulación" },
    filingStates: {
      pendiente: "Pendente",
      enviando: "Enviándose",
      aceptado: "Aceptado",
      aceptado_con_errores: "Aceptado con erros",
      rechazado: "Rexeitado",
      retenido: "Apartado",
    } as Readonly<Record<string, string>>,
    notFiled: "Sen estado de envío",
    yes: "Si",
    no: "Non",
    hoursSheet: "Horas de traballo",
  },
  es: {
    invoiceSheet: "Facturas",
    invoiceIntro:
      "Registros de facturación que el nuevo servidor principal no tenía el {time}, la última vez que indicó a este servidor lo que tiene. Es posible que este servidor aún le envíe algunos antes de borrarse.",
    uncomparedIntro:
      "Todos los registros de facturación de este servidor, {time}. No se ha comparado con el nuevo servidor principal, así que algunos pueden estar ya en él.",
    chainFields: {
      nodeId: "Servidor",
      sifId: "Registro del sistema",
      idSistemaInformatico: "Sistema",
      numeroInstalacion: "Instalación",
    } as Readonly<Record<string, string>>,
    voidedAtColumn: "Anulada el",
    recordColumns: [
      "Cadena",
      "Número de registro",
      "Tipo de registro",
      "Registro creado el",
      "Estado del envío a la AEAT",
      "Cadena completa listada",
    ],
    recordTypes: { issue: "Alta", cancellation: "Anulación" },
    filingStates: {
      pendiente: "Pendiente",
      enviando: "Enviándose",
      aceptado: "Aceptado",
      aceptado_con_errores: "Aceptado con errores",
      rechazado: "Rechazado",
      retenido: "Apartado",
    } as Readonly<Record<string, string>>,
    notFiled: "Sin estado de envío",
    yes: "Sí",
    no: "No",
    hoursSheet: "Horas de trabajo",
  },
} as const;
