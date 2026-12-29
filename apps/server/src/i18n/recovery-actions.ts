import type { WaitingUiLocale } from "./waiting-page.js";
const environmentCa = {
  move: "Torna a configurar",
  stop: "Atura",
  detail: "Només si no hi ha cap còpia de seguretat. Es perdran totes les dades.",
  recoverTitle: "Recupera una còpia de seguretat",
  recover: "Recupera",
  unsentOne:
    "En aquest servidor hi ha 1 registre de facturació que no s’ha enviat a l’Agència Tributària.",
  unsentMany:
    "En aquest servidor hi ha {count} registres de facturació que no s’han enviat a l’Agència Tributària.",
  unsentUnknown:
    "El servidor no envia a l’Agència Tributària registres de facturació de les dades apartades.",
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
      unsentUnknown: string;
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
    detail: "Only if there is no backup. All data will be lost.",
    recoverTitle: "Recover from backup",
    recover: "Recover",
    unsentOne: "1 invoice record on this box has not been sent to the tax agency.",
    unsentMany: "{count} invoice records on this box have not been sent to the tax agency.",
    unsentUnknown:
      "The box does not send invoice records to the tax agency from the data it sets aside.",
    wrong: "This is not an administrator's password.",
  },
  "eu-ES": {
    unavailable: "Ezin dira fitxategi hauek bereizi Waitron zerbitzari honetan. Ez da ezer aldatu.",
    move: "Konfiguratu berriro",
    stop: "Gelditu",
    detail: "Babeskopiarik ez badago soilik. Datu guztiak galduko dira.",
    recoverTitle: "Berreskuratu babeskopia batetik",
    recover: "Berreskuratu",
    unsentOne:
      "Waitron zerbitzari honetan, fakturazio-erregistro bat ez zaio bidali Zerga Agentziari.",
    unsentMany:
      "Waitron zerbitzari honetan, {count} fakturazio-erregistro ez zaizkio bidali Zerga Agentziari.",
    unsentUnknown:
      "Zerbitzariak ez dio Zerga Agentziari bereizitako datuen fakturazio-erregistrorik bidaltzen.",
    wrong: "Ez da administratzaile baten pasahitza.",
  },
  "gl-ES": {
    unavailable: "Non se poden apartar estes ficheiros neste servidor. Non se cambiou nada.",
    move: "Configurar de novo",
    stop: "Detén",
    detail: "Só se non hai copia de seguridade. Perderanse todos os datos.",
    recoverTitle: "Recupera unha copia de seguridade",
    recover: "Recuperar",
    unsentOne:
      "Neste servidor hai 1 rexistro de facturación que non se enviou á Axencia Tributaria.",
    unsentMany:
      "Neste servidor hai {count} rexistros de facturación que non se enviaron á Axencia Tributaria.",
    unsentUnknown:
      "O servidor non envía á Axencia Tributaria rexistros de facturación dos datos apartados.",
    wrong: "Non é o contrasinal de ningún administrador.",
  },
  "es-ES": {
    unavailable: "Estos archivos no se pueden apartar en este servidor. No se ha cambiado nada.",
    move: "Configurar de nuevo",
    stop: "Parar",
    detail: "Solo si no hay copia de seguridad. Se perderán todos los datos.",
    recoverTitle: "Recuperar desde una copia de seguridad",
    recover: "Recuperar",
    unsentOne:
      "En este servidor hay 1 registro de facturación que no se ha enviado a la Agencia Tributaria.",
    unsentMany:
      "En este servidor hay {count} registros de facturación que no se han enviado a la Agencia Tributaria.",
    unsentUnknown:
      "El servidor no envía a la Agencia Tributaria registros de facturación de los datos apartados.",
    wrong: "No es la contraseña de ningún administrador.",
  },
};

const restoreCa = {
  move: "Descarta aquesta recuperació",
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
    stop: "Para",
    move: "Descarta esta recuperació",
    after:
      "Es perdran totes les dades d’este servidor. Després s’obri la configuració, on pots tornar a recuperar des d’una còpia de seguretat.",
    unavailable: "Ara no es pot descartar esta recuperació.",
    notFinished: "No s’ha pogut descartar del tot esta recuperació. El servidor continua parat.",
  },
  "en-GB": {
    move: "Discard this recovery",
    stop: "Stop",
    after:
      "All data on this box will be lost. The box then opens setup, where you can recover from backup again.",
    unavailable: "This recovery cannot be discarded now.",
    notFinished: "The recovery could not be discarded completely. The box remains stopped.",
  },
  "eu-ES": {
    move: "Baztertu berreskuratze hau",
    stop: "Gelditu",
    after:
      "Waitron zerbitzari honetako datu guztiak galduko dira. Ondoren, konfigurazioa irekiko da, eta bertan berriro berreskuratu ahal izango duzu segurtasun-kopia batetik.",
    unavailable: "Orain ezin da berreskuratze hau baztertu.",
    notFinished:
      "Ezin izan da berreskuratze hau guztiz baztertu. Waitron zerbitzariak geldirik jarraitzen du.",
  },
  "gl-ES": {
    move: "Descarta esta recuperación",
    stop: "Detén",
    after:
      "Perderanse todos os datos deste servidor. Despois ábrese a configuración, onde podes volver recuperar desde unha copia de seguridade.",
    unavailable: "Agora non se pode descartar esta recuperación.",
    notFinished: "Non se puido descartar esta recuperación por completo. O servidor segue detido.",
  },
  "es-ES": {
    move: "Descartar esta recuperación",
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
  failed: "Waitron tampoc no ha arrencat en mode segur.",
  row: "Ven sense lectors de targetes, reserves ni comandes en línia.",
  works: "Funciona",
  worksList: "Comandes, cuina, impressió, efectiu i factures",
  off: "Desactivat",
  offList:
    "Lectors de targetes, reserves, comandes en línia i Waitron Cloud amb les còpies de seguretat i els correus",
  cards: "Per cobrar amb targeta necessites un datàfon que no estigui connectat a Waitron.",
  bookings: "Les reserves es conserven, però ningú no les pot veure en mode segur.",
  ends: "El mode segur continua actiu fins que un administrador el finalitza al Tauler.",
  cancel: "Cancel·la",
  notFinished: "No s’ha pogut iniciar en mode segur. Waitron no s’ha reiniciat.",
  unavailable: "Aquesta acció de recuperació no està disponible. Waitron no s’ha reiniciat.",
};
export const SAFE_MODE_RECOVERY_WORDS = {
  "ca-ES": safeCa,
  "ca-ES-valencia": {
    ...safeCa,
    cards: "Per cobrar amb targeta necessites un datàfon que no estiga connectat a Waitron.",
    unavailable: "Esta acció de recuperació no està disponible. Waitron no s’ha reiniciat.",
  },
  "en-GB": {
    move: "Start in safe mode",
    failed: "Waitron did not start in safe mode either.",
    row: "Sell without card readers, bookings or online orders.",
    works: "Works",
    worksList: "Orders, kitchen, printing, cash and invoices",
    off: "Off",
    offList: "Card readers, bookings, online orders, and Waitron Cloud with its backups and emails",
    cards: "To take cards, you need a card machine that is not connected to Waitron.",
    bookings: "Bookings are kept, but nobody can see them in safe mode.",
    ends: "Safe mode stays on until an administrator ends it in the Dashboard.",
    cancel: "Cancel",
    notFinished: "Safe mode could not start. Waitron has not restarted.",
    unavailable: "This recovery action is not available. Waitron has not restarted.",
  },
  "es-ES": {
    move: "Arrancar en modo seguro",
    failed: "Waitron tampoco ha arrancado en modo seguro.",
    row: "Vende sin lectores de tarjetas, reservas ni pedidos en línea.",
    works: "Funciona",
    worksList: "Pedidos, cocina, impresión, efectivo y facturas",
    off: "Desactivado",
    offList:
      "Lectores de tarjetas, reservas, pedidos en línea y Waitron Cloud con sus copias de seguridad y correos",
    cards: "Para cobrar con tarjeta necesitas un datáfono que no esté conectado a Waitron.",
    bookings: "Las reservas se conservan, pero nadie puede verlas en modo seguro.",
    ends: "El modo seguro sigue activo hasta que un administrador lo termine en el Panel.",
    cancel: "Cancelar",
    notFinished: "No se ha podido arrancar en modo seguro. Waitron no se ha reiniciado.",
    unavailable: "Esta acción de recuperación no está disponible. Waitron no se ha reiniciado.",
  },
  "gl-ES": {
    move: "Inicia en modo seguro",
    failed: "Waitron tampouco arrancou en modo seguro.",
    row: "Vende sen lectores de tarxetas, reservas nin pedidos en liña.",
    works: "Funciona",
    worksList: "Pedidos, cociña, impresión, efectivo e facturas",
    off: "Desactivado",
    offList:
      "Lectores de tarxetas, reservas, pedidos en liña e Waitron Cloud coas súas copias de seguridade e correos",
    cards: "Para cobrar con tarxeta necesitas un datáfono que non estea conectado a Waitron.",
    bookings: "As reservas consérvanse, pero ninguén pode velas en modo seguro.",
    ends: "O modo seguro segue activo ata que un administrador o remate no Panel.",
    cancel: "Cancelar",
    notFinished: "Non se puido iniciar en modo seguro. Waitron non se reiniciou.",
    unavailable: "Esta acción de recuperación non está dispoñible. Waitron non se reiniciou.",
  },
  "eu-ES": {
    move: "Abiarazi modu seguruan",
    failed: "Waitron ez da modu seguruan ere abiarazi.",
    row: "Saldu txartel-irakurgailurik, erreserbarik eta lineako eskaerarik gabe.",
    works: "Martxan",
    worksList: "Eskaerak, sukaldea, inprimaketa, eskudirua eta fakturak",
    off: "Desaktibatuta",
    offList:
      "Txartel-irakurgailuak, erreserbak, lineako eskaerak eta Waitron Cloud, haren babeskopiak eta mezu elektronikoak barne",
    cards: "Txartelarekin kobratzeko, Waitronera konektatuta ez dagoen datafono bat behar duzu.",
    bookings: "Erreserbak gordetzen dira, baina inork ezin ditu ikusi modu seguruan.",
    ends: "Modu seguruak aktibo jarraitzen du administratzaile batek Aginte-panelean amaitu arte.",
    cancel: "Utzi",
    notFinished: "Ezin izan da modu seguruan abiarazi. Waitron ez da berrabiarazi.",
    unavailable: "Berreskuratzeko ekintza hau ez dago erabilgarri. Waitron ez da berrabiarazi.",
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
