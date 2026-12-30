import type { WaitingUiLocale } from "./waiting-page.js";
const environmentCa = {
  move: "Torna a configurar",
  stop: "Atura",
  detail: "Només si no hi ha cap còpia de seguretat. El restaurant comença sense les seves dades.",
  recoverTitle: "Recupera una còpia de seguretat",
  recover: "Recupera",
  unsentOne:
    "En aquest servidor hi ha 1 registre de facturació que no s’ha enviat a l’Agència Tributària.",
  unsentMany:
    "En aquest servidor hi ha {count} registres de facturació que no s’han enviat a l’Agència Tributària.",
  dataStays:
    "Aquestes dades es queden al servidor, però només es podran enviar els registres de la còpia que recuperis.",
  staysRecover:
    "Aquestes dades es queden al servidor, però ja no es fan servir. Només es podran enviar els registres que siguin a la còpia.",
  staysAgain: "Aquestes dades es queden al servidor, però ja no es fan servir ni s’envien.",
  unknown:
    "Aquestes dades es queden al servidor, però només es podran enviar a l’Agència Tributària els registres de facturació de la còpia que recuperis.",
  wrong: "No és la contrasenya de cap administrador.",
  unavailable: "No es poden apartar els fitxers en aquest servidor. No s’ha canviat res.",
};
export const ENVIRONMENT_RECOVERY_WORDS: Readonly<
  Record<
    WaitingUiLocale,
    {
      move: string;
      stop: string;
      recoverTitle: string;
      recover: string;
      dataStays: string;
      staysRecover: string;
      staysAgain: string;
      unknown: string;

      unsentOne: string;
      unsentMany: string;
      detail: string;
      wrong: string;
      unavailable: string;
    }
  >
> = {
  "ca-ES": environmentCa,
  "ca-ES-valencia": {
    ...environmentCa,
    detail:
      "Només si no hi ha cap còpia de seguretat. El restaurant comença sense les seues dades.",
    dataStays:
      "Estes dades es queden en el servidor, però només es podran enviar els registres de la còpia que recuperes.",
    staysRecover:
      "Estes dades es queden en el servidor, però ja no s’usen. Només es podran enviar els registres que estiguen en la còpia.",
    staysAgain: "Estes dades es queden en el servidor, però ja no s’usen ni s’envien.",
    unknown:
      "Estes dades es queden en el servidor, però només es podran enviar a l’Agència Tributària els registres de facturació de la còpia que recuperes.",

    unsentOne:
      "En este servidor hi ha 1 registre de facturació que no s’ha enviat a l’Agència Tributària.",
    unsentMany:
      "En este servidor hi ha {count} registres de facturació que no s’han enviat a l’Agència Tributària.",
    stop: "Para",
    unavailable: "No es poden apartar els fitxers en este servidor. No s’ha canviat res.",
  },
  "en-GB": {
    unavailable: "These files cannot be moved aside on this box. Nothing was changed.",
    move: "Set up again",
    stop: "Stop",
    detail: "Only if there is no backup. The restaurant starts without its data.",
    recoverTitle: "Recover from backup",
    recover: "Recover",
    unsentOne: "1 invoice record on this box has not been sent to the tax agency.",
    unsentMany: "{count} invoice records on this box have not been sent to the tax agency.",
    dataStays:
      "This data stays on the box, but only records in the backup you recover can still be sent.",
    staysRecover:
      "This data stays on the box but is no longer used. Only records in the backup can still be sent.",
    staysAgain: "This data stays on the box but is no longer used or sent.",
    unknown:
      "This data stays on the box, but only invoice records in the backup you recover can still be sent to the tax agency.",
    wrong: "This is not an administrator's password.",
  },
  "eu-ES": {
    unavailable: "Ezin dira fitxategi hauek bereizi Waitron zerbitzari honetan. Ez da ezer aldatu.",
    move: "Konfiguratu berriro",
    stop: "Gelditu",
    detail: "Segurtasun-kopiarik ez badago bakarrik. Jatetxea bere daturik gabe hasten da.",
    recoverTitle: "Berreskuratu babeskopia batetik",
    recover: "Berreskuratu",
    unsentOne:
      "Waitron zerbitzari honetan, fakturazio-erregistro bat ez zaio bidali Zerga Agentziari.",
    unsentMany:
      "Waitron zerbitzari honetan, {count} fakturazio-erregistro ez zaizkio bidali Zerga Agentziari.",
    dataStays:
      "Datu hauek zerbitzarian geratzen dira, baina berreskuratzen duzun kopiako erregistroak bakarrik bidali ahal izango dira.",
    staysRecover:
      "Datu hauek zerbitzarian geratzen dira, baina ez dira gehiago erabiltzen. Kopian dauden erregistroak bakarrik bidali ahal izango dira.",
    staysAgain:
      "Datu hauek zerbitzarian geratzen dira, baina ez dira gehiago erabiltzen edo bidaltzen.",
    unknown:
      "Datu hauek zerbitzarian geratzen dira, baina berreskuratzen duzun kopiako fakturazio-erregistroak bakarrik bidali ahal izango zaizkio Zerga Agentziari.",
    wrong: "Ez da administratzaile baten pasahitza.",
  },
  "gl-ES": {
    unavailable: "Non se poden apartar estes ficheiros neste servidor. Non se cambiou nada.",
    move: "Configurar de novo",
    stop: "Detén",
    detail: "Só se non hai copia de seguridade. O restaurante empeza sen os seus datos.",
    recoverTitle: "Recupera unha copia de seguridade",
    recover: "Recuperar",
    unsentOne:
      "Neste servidor hai 1 rexistro de facturación que non se enviou á Axencia Tributaria.",
    unsentMany:
      "Neste servidor hai {count} rexistros de facturación que non se enviaron á Axencia Tributaria.",
    dataStays:
      "Estes datos quedan no servidor, pero só se poderán enviar os rexistros da copia que recuperes.",
    staysRecover:
      "Estes datos quedan no servidor, pero xa non se usan. Só se poderán enviar os rexistros que estean na copia.",
    staysAgain: "Estes datos quedan no servidor, pero xa non se usan nin se envían.",
    unknown:
      "Estes datos quedan no servidor, pero só se poderán enviar á Axencia Tributaria os rexistros de facturación da copia que recuperes.",
    wrong: "Non é o contrasinal de ningún administrador.",
  },
  "es-ES": {
    unavailable: "Estos archivos no se pueden apartar en este servidor. No se ha cambiado nada.",
    move: "Configurar de nuevo",
    stop: "Parar",
    detail: "Solo si no hay copia de seguridad. El restaurante empieza sin sus datos.",
    recoverTitle: "Recuperar desde una copia de seguridad",
    recover: "Recuperar",
    unsentOne:
      "En este servidor hay 1 registro de facturación que no se ha enviado a la Agencia Tributaria.",
    unsentMany:
      "En este servidor hay {count} registros de facturación que no se han enviado a la Agencia Tributaria.",
    dataStays:
      "Estos datos se quedan en el servidor, pero solo se podrán enviar los registros de la copia que recuperes.",
    staysRecover:
      "Estos datos se quedan en el servidor, pero ya no se usan. Solo se podrán enviar los registros que estén en la copia.",
    staysAgain: "Estos datos se quedan en el servidor, pero ya no se usan ni se envían.",
    unknown:
      "Estos datos se quedan en el servidor, pero solo se podrán enviar a la Agencia Tributaria los registros de facturación de la copia que recuperes.",
    wrong: "No es la contraseña de ningún administrador.",
  },
};

const restoreCa = {
  move: "Descarta aquesta recuperació",
  password: "Contrasenya d’administrador de la còpia",
  usePassword: "Fes servir una contrasenya d’administrador de la còpia",
  wrongPassword: "No és una contrasenya d’administrador de la còpia.",
  stop: "Atura",
  after:
    "Es perdran totes les dades d’aquest servidor. Després s’obre la configuració, on pots tornar a recuperar des d’una còpia de seguretat.",
  unavailable: "Ara no es pot descartar aquesta recuperació.",
  notFinished: "No s’ha pogut descartar del tot aquesta recuperació. El servidor continua aturat.",
};
export const RESTORE_DISCARD_WORDS = {
  "ca-ES": restoreCa,
  "ca-ES-valencia": {
    ...restoreCa,
    usePassword: "Usa una contrasenya d’administrador de la còpia",
    stop: "Para",
    move: "Descarta esta recuperació",
    after:
      "Es perdran totes les dades d’este servidor. Després s’obri la configuració, on pots tornar a recuperar des d’una còpia de seguretat.",
    unavailable: "Ara no es pot descartar esta recuperació.",
    notFinished: "No s’ha pogut descartar del tot esta recuperació. El servidor continua parat.",
  },
  "en-GB": {
    move: "Discard this recovery",
    password: "Administrator password from the backup",
    usePassword: "Use an administrator password from the backup",
    wrongPassword: "This is not an administrator password from the backup.",
    stop: "Stop",
    after:
      "All data on this box will be lost. The box then opens setup, where you can recover from backup again.",
    unavailable: "This recovery cannot be discarded now.",
    notFinished: "The recovery could not be discarded completely. The box remains stopped.",
  },
  "eu-ES": {
    move: "Baztertu berreskuratze hau",
    password: "Babeskopiako administratzailearen pasahitza",
    usePassword: "Erabili babeskopiako administratzaile baten pasahitza",
    wrongPassword: "Ez da babeskopiako administratzaile baten pasahitza.",
    stop: "Gelditu",
    after:
      "Waitron zerbitzari honetako datu guztiak galduko dira. Ondoren, konfigurazioa irekiko da, eta bertan berriro berreskuratu ahal izango duzu segurtasun-kopia batetik.",
    unavailable: "Orain ezin da berreskuratze hau baztertu.",
    notFinished:
      "Ezin izan da berreskuratze hau guztiz baztertu. Waitron zerbitzariak geldirik jarraitzen du.",
  },
  "gl-ES": {
    move: "Descarta esta recuperación",
    password: "Contrasinal de administrador da copia",
    usePassword: "Usa un contrasinal de administrador da copia",
    wrongPassword: "Non é un contrasinal de administrador da copia.",
    stop: "Detén",
    after:
      "Perderanse todos os datos deste servidor. Despois ábrese a configuración, onde podes volver recuperar desde unha copia de seguridade.",
    unavailable: "Agora non se pode descartar esta recuperación.",
    notFinished: "Non se puido descartar esta recuperación por completo. O servidor segue detido.",
  },
  "es-ES": {
    move: "Descartar esta recuperación",
    password: "Contraseña de administrador de la copia",
    usePassword: "Usar una contraseña de administrador de la copia",
    wrongPassword: "No es una contraseña de administrador de la copia.",
    stop: "Parar",
    after:
      "Se perderán todos los datos de este servidor. Después se abre la configuración, donde puedes volver a recuperar desde una copia de seguridad.",
    unavailable: "Ahora no se puede descartar esta recuperación.",
    notFinished:
      "No se ha podido descartar esta recuperación por completo. El servidor sigue detenido.",
  },
} as const;

const safeCa = {
  move: "Inicia en mode segur",
  failed: "Waitron tampoc no s’ha iniciat en mode segur.",
  row: "Ven sense lectors de targetes, reserves ni comandes en línia.",
  works: "Funciona",
  worksList: "Comandes, cuina, impressió, efectiu i factures",
  worksLive: "Comandes, cuina, impressió, efectiu, factures i la còpia en directe",
  off: "Desactivat",
  offList:
    "Lectors de targetes, reserves, comandes en línia i Waitron Cloud amb les còpies de seguretat i els correus",
  cards: "Per cobrar amb targeta necessites un datàfon que no estigui connectat a Waitron.",
  bookings: "Les reserves es conserven, però ningú no les pot veure.",
  ends: "El que està desactivat continua així fins que un administrador ho torni a activar al Tauler, tot alhora o per parts.",
  cancel: "Cancel·la",
};
export const SAFE_MODE_RECOVERY_WORDS = {
  "ca-ES": safeCa,
  "ca-ES-valencia": {
    ...safeCa,
    ends: "El que està desactivat continua així fins que un administrador ho torne a activar al Tauler, tot alhora o per parts.",
    cards: "Per cobrar amb targeta necessites un datàfon que no estiga connectat a Waitron.",
  },
  "en-GB": {
    move: "Start in safe mode",
    failed: "Waitron did not start in safe mode either.",
    row: "Sell without card readers, bookings or online orders.",
    works: "Works",
    worksList: "Orders, kitchen, printing, cash and invoices",
    worksLive: "Orders, kitchen, printing, cash, invoices and the live backup",
    off: "Off",
    offList: "Card readers, bookings, online orders, and Waitron Cloud with its backups and emails",
    cards: "To take cards, you need a card machine that is not connected to Waitron.",
    bookings: "Bookings are kept, but nobody can see them.",
    ends: "What is off stays off until an administrator turns it back on in the Dashboard, all at once or part by part.",
    cancel: "Cancel",
  },
  "es-ES": {
    move: "Arrancar en modo seguro",
    failed: "Waitron tampoco ha arrancado en modo seguro.",
    row: "Vende sin lectores de tarjetas, reservas ni pedidos en línea.",
    works: "Funciona",
    worksList: "Pedidos, cocina, impresión, efectivo y facturas",
    worksLive: "Pedidos, cocina, impresión, efectivo, facturas y la copia en directo",
    off: "Desactivado",
    offList:
      "Lectores de tarjetas, reservas, pedidos en línea y Waitron Cloud con sus copias de seguridad y correos",
    cards: "Para cobrar con tarjeta necesitas un datáfono que no esté conectado a Waitron.",
    bookings: "Las reservas se conservan, pero nadie puede verlas.",
    ends: "Lo desactivado sigue así hasta que un administrador lo vuelva a activar en el Panel, todo a la vez o por partes.",
    cancel: "Cancelar",
  },
  "gl-ES": {
    move: "Inicia en modo seguro",
    failed: "Waitron tampouco se iniciou en modo seguro.",
    row: "Vende sen lectores de tarxetas, reservas nin pedidos en liña.",
    works: "Funciona",
    worksList: "Pedidos, cociña, impresión, efectivo e facturas",
    worksLive: "Pedidos, cociña, impresión, efectivo, facturas e a copia en directo",
    off: "Desactivado",
    offList:
      "Lectores de tarxetas, reservas, pedidos en liña e Waitron Cloud coas súas copias de seguridade e correos",
    cards: "Para cobrar con tarxeta necesitas un datáfono que non estea conectado a Waitron.",
    bookings: "As reservas consérvanse, pero ninguén pode velas.",
    ends: "O que está desactivado segue así ata que un administrador o volva activar no Panel, todo á vez ou por partes.",
    cancel: "Cancelar",
  },
  "eu-ES": {
    move: "Abiarazi modu seguruan",
    failed: "Waitron ez da modu seguruan ere abiarazi.",
    row: "Saldu txartel-irakurgailurik, erreserbarik eta lineako eskaerarik gabe.",
    works: "Martxan",
    worksList: "Eskaerak, sukaldea, inprimaketa, eskudirua eta fakturak",
    worksLive: "Eskaerak, sukaldea, inprimaketa, eskudirua, fakturak eta zuzeneko kopia",
    off: "Desaktibatuta",
    offList:
      "Txartel-irakurgailuak, erreserbak, lineako eskaerak eta Waitron Cloud, haren babeskopiak eta mezu elektronikoak barne",
    cards: "Txartelarekin kobratzeko, Waitronera konektatuta ez dagoen datafono bat behar duzu.",
    bookings: "Erreserbak gordetzen dira, baina inork ezin ditu ikusi.",
    ends: "Desaktibatuta dagoenak hala jarraituko du administratzaile batek Aginte-panelean berriro aktibatu arte, dena batera edo zatika.",
    cancel: "Utzi",
  },
} as const;

const goBackCa = {
  move: "Torna a Preparació",
  detail: "Preparació torna com estava abans de passar a En servei.",
  pack: "El paquet de recuperació nou deixa de servir.",
  opened: "Aquest servidor ja ha obert per vendre i no pot tornar a Preparació.",
};
export const GO_BACK_WORDS: Readonly<Record<WaitingUiLocale, typeof goBackCa>> = {
  "ca-ES": goBackCa,
  "ca-ES-valencia": {
    ...goBackCa,
    opened: "Este servidor ja ha obert per a vendre i no pot tornar a Preparació.",
  },
  "en-GB": {
    move: "Go back to Preparation",
    detail: "Preparation comes back as it was before going live.",
    pack: "The new recovery pack stops working.",
    opened: "This box has already opened for sales, so it cannot go back to Preparation.",
  },
  "eu-ES": {
    move: "Itzuli Prestaketara",
    detail: "Prestaketa «Zerbitzuan» modura pasatu aurretik zegoen bezala itzuliko da.",
    pack: "Berreskuratze-pakete berriak ez du gehiago balioko.",
    opened: "Waitron zerbitzari hau saltzeko ireki da dagoeneko, eta ezin da Prestaketara itzuli.",
  },
  "gl-ES": {
    move: "Volve a Preparación",
    detail: "Preparación volve como estaba antes de pasar a En servizo.",
    pack: "O novo paquete de recuperación deixa de servir.",
    opened: "Este servidor xa abriu para vender e non pode volver a Preparación.",
  },
  "es-ES": {
    move: "Volver a Preparación",
    detail: "Preparación vuelve como estaba antes de pasar a En vivo.",
    pack: "El paquete de recuperación nuevo deja de servir.",
    opened: "Este servidor ya ha abierto para vender y no puede volver a Preparación.",
  },
};
