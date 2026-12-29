import { BOX_CANNOT_START } from "@waitron/shared";
import type { WaitingUiLocale } from "./waiting-page.js";

const catalan = {
  triedAgain: "Waitron ho ha tornat a intentar i no ha arrencat.",
  report: "Informa d’un problema",
  reportSaved:
    "Aquest informe explica amb detall què ha fallat en aquest servidor. Es desa en aquest dispositiu i no s’envia.",
  download: "Baixa l’informe",
  back: "Enrere",
  about: "Quant a Waitron",
  theme: "Tema",
  light: "Clar",
  dark: "Fosc",
  device: "Segons el dispositiu",
  withoutBookings: "Inicia sense reserves",
  bookingsKept: "Les reserves desades es conserven en aquest servidor.",
  dataLost: "Es perdran totes les dades d’aquest servidor.",
  dataKept: "Aquest servidor conserva les dades que tenia abans de la recuperació.",
};

/** The words around the page `../start-failure-page.ts` draws. */
export const START_FAILURE_FRAME_WORDS: Record<WaitingUiLocale, typeof catalan> = {
  "en-GB": {
    triedAgain: "Waitron tried again and did not start.",
    report: "Report a problem",
    reportSaved:
      "This report says in detail what went wrong on this box. It is saved on this device and is not sent.",
    download: "Download report",
    back: "Back",
    about: "About Waitron",
    theme: "Theme",
    light: "Light",
    dark: "Dark",
    device: "Follow device",
    withoutBookings: "Start without bookings",
    bookingsKept: "Saved bookings stay on this box.",
    dataLost: "All data on this box will be lost.",
    dataKept: "This box keeps the data it had before the recovery.",
  },
  "es-ES": {
    triedAgain: "Waitron lo ha intentado de nuevo y no ha arrancado.",
    report: "Informar de un problema",
    reportSaved:
      "Este informe explica en detalle qué ha fallado en este servidor. Se guarda en este dispositivo y no se envía.",
    download: "Descargar informe",
    back: "Volver",
    about: "Acerca de Waitron",
    theme: "Tema",
    light: "Claro",
    dark: "Oscuro",
    device: "Según el dispositivo",
    withoutBookings: "Arrancar sin reservas",
    bookingsKept: "Las reservas guardadas permanecen en este servidor.",
    dataLost: "Se perderán todos los datos de este servidor.",
    dataKept: "Este servidor conserva los datos que tenía antes de la recuperación.",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    reportSaved:
      "Este informe explica amb detall què ha fallat en este servidor. Es guarda en este dispositiu i no s’envia.",
    download: "Descarrega l’informe",
    back: "Arrere",
    bookingsKept: "Les reserves guardades es conserven en este servidor.",
    dataLost: "Es perdran totes les dades d’este servidor.",
    dataKept: "Este servidor conserva les dades que tenia abans de la recuperació.",
  },
  "gl-ES": {
    triedAgain: "Waitron volveuno intentar e non arrancou.",
    report: "Informa dun problema",
    reportSaved:
      "Este informe explica en detalle o que fallou neste servidor. Gárdase neste dispositivo e non se envía.",
    download: "Descarga o informe",
    back: "Volve",
    about: "Sobre Waitron",
    theme: "Tema",
    light: "Claro",
    dark: "Escuro",
    device: "Segundo o dispositivo",
    withoutBookings: "Inicia sen reservas",
    bookingsKept: "As reservas gardadas consérvanse neste servidor.",
    dataLost: "Perderanse todos os datos deste servidor.",
    dataKept: "Este servidor conserva os datos que tiña antes da recuperación.",
  },
  "eu-ES": {
    triedAgain: "Waitron berriro saiatu da eta ez da abiarazi.",
    report: "Jakinarazi arazo bat",
    reportSaved:
      "Txosten honek xehetasunez azaltzen du zerk huts egin duen Waitron zerbitzari honetan. Gailu honetan gordetzen da eta ez da bidaltzen.",
    download: "Deskargatu txostena",
    back: "Atzera",
    about: "Waitroni buruz",
    theme: "Gaia",
    light: "Argia",
    dark: "Iluna",
    device: "Gailuaren arabera",
    withoutBookings: "Abiarazi erreserbarik gabe",
    bookingsKept: "Gordetako erreserbek Waitron zerbitzari honetan jarraituko dute.",
    dataLost: "Waitron zerbitzari honetako datu guztiak galduko dira.",
    dataKept: "Waitron zerbitzari honek berreskuratu aurretik zituen datuak gordetzen ditu.",
  },
};

const causesCa = {
  version: "Aquesta versió de Waitron no funciona en aquest servidor",
  invoices: "Waitron s’ha aturat per protegir les factures d’aquest restaurant",
  wrongData: "Aquest servidor no pot fer servir les dades d’aquest restaurant",
  notMain: "Aquest no és el servidor principal i no pot fer servir les seves dades",
  again: "La nova configuració d’aquest servidor no ha acabat",
  recovery: "La recuperació des de la còpia de seguretat no ha acabat",
  move: "El trasllat del restaurant a aquest servidor no ha acabat",
  swap: "El canvi entre Preparació i En servei no ha acabat",
  notReset: "Aquest servidor no s’ha restablert",
  stuck:
    "Una part de Waitron s’ha quedat bloquejada. Es desbloqueja si apagues el servidor i el tornes a encendre.",
  emergencyCopy: "La còpia d’emergència d’aquest servidor encara no s’ha activat.",
  dataStill: "Les dades del restaurant continuen en aquest servidor.",
  realData: "Les dades són de vendes reals i aquest servidor està configurat per practicar.",
  practiceData: "Les dades són de pràctica i aquest servidor està configurat per a vendes reals.",
  mayBelong: "En aquest servidor hi ha dades que poden ser d’un restaurant.",
  isSpare: "Aquest és el servidor de reserva. El principal pot continuar funcionant sense ell.",
  sellsElsewhere: "Aquest restaurant ja ven en un altre servidor.",
};

/** The titles and lines `../start-failure-cause.ts` gives each cause. */
export const START_FAILURE_CAUSE_WORDS = {
  "en-GB": {
    ...BOX_CANNOT_START["en-GB"],
    version: "This version of Waitron does not work on this box",
    invoices: "Waitron stopped to protect this restaurant's invoices",
    wrongData: "This box cannot use this restaurant's data",
    notMain: "This is not the main box, and it cannot use its data",
    again: "Setting up this box again did not finish",
    recovery: "Recovering from backup did not finish",
    move: "Moving the restaurant to this box did not finish",
    swap: "The change between Preparation and Live did not finish",
    notReset: "This box has not been reset",
    stuck: "Part of Waitron is stuck. Turning the box off and on again frees it.",
    emergencyCopy: "The emergency copy on this box has not been activated yet.",
    dataStill: "The restaurant's data is still on this box.",
    realData: "The data is from real sales, and this box is set up for practice.",
    practiceData: "The data is from practice, and this box is set up for real sales.",
    mayBelong: "There is data on this box that may belong to a restaurant.",
    isSpare: "This is the spare box. The main box can keep working without it.",
    sellsElsewhere: "This restaurant now sells on another box.",
  },
  "es-ES": {
    ...BOX_CANNOT_START["es-ES"],
    version: "Esta versión de Waitron no funciona en este servidor",
    invoices: "Waitron se ha detenido para proteger las facturas de este restaurante",
    wrongData: "Este servidor no puede usar los datos de este restaurante",
    notMain: "Este no es el servidor principal y no puede usar sus datos",
    again: "La nueva configuración de este servidor no terminó",
    recovery: "La recuperación desde la copia de seguridad no terminó",
    move: "El cambio del restaurante a este servidor no terminó",
    swap: "El cambio entre Preparación y En vivo no terminó",
    notReset: "Este servidor no se ha restablecido",
    stuck:
      "Una parte de Waitron se ha quedado bloqueada. Se desbloquea al apagar y volver a encender el servidor.",
    emergencyCopy: "La copia de emergencia de este servidor aún no se ha activado.",
    dataStill: "Los datos del restaurante siguen en este servidor.",
    realData: "Los datos son de ventas reales y este servidor está configurado para practicar.",
    practiceData: "Los datos son de práctica y este servidor está configurado para ventas reales.",
    mayBelong: "En este servidor hay datos que pueden ser de un restaurante.",
    isSpare: "Este es el servidor de reserva. El principal puede seguir funcionando sin él.",
    sellsElsewhere: "Este restaurante ya vende en otro servidor.",
  },
  "ca-ES": { ...BOX_CANNOT_START["ca-ES"], ...causesCa },
  "ca-ES-valencia": {
    ...BOX_CANNOT_START["ca-ES-valencia"],
    ...causesCa,
    version: "Esta versió de Waitron no funciona en este servidor",
    invoices: "Waitron s’ha parat per a protegir les factures d’este restaurant",
    wrongData: "Este servidor no pot fer servir les dades d’este restaurant",
    notMain: "Este no és el servidor principal i no pot fer servir les seues dades",
    again: "La nova configuració d’este servidor no ha acabat",
    move: "El trasllat del restaurant a este servidor no ha acabat",
    notReset: "Este servidor no s’ha restablit",
    emergencyCopy: "La còpia d’emergència d’este servidor encara no s’ha activat.",
    dataStill: "Les dades del restaurant continuen en este servidor.",
    realData: "Les dades són de vendes reals i este servidor està configurat per a practicar.",
    practiceData: "Les dades són de pràctica i este servidor està configurat per a vendes reals.",
    mayBelong: "En este servidor hi ha dades que poden ser d’un restaurant.",
    isSpare: "Este és el servidor de reserva. El principal pot continuar funcionant sense ell.",
    sellsElsewhere: "Este restaurant ja ven en un altre servidor.",
  },
  "gl-ES": {
    ...BOX_CANNOT_START["gl-ES"],
    version: "Esta versión de Waitron non funciona neste servidor",
    invoices: "Waitron detívose para protexer as facturas deste restaurante",
    wrongData: "Este servidor non pode usar os datos deste restaurante",
    notMain: "Este non é o servidor principal e non pode usar os seus datos",
    again: "A nova configuración deste servidor non rematou",
    recovery: "A recuperación desde a copia de seguridade non rematou",
    move: "O traslado do restaurante a este servidor non rematou",
    swap: "O cambio entre Preparación e En servizo non rematou",
    notReset: "Este servidor non se restableceu",
    stuck:
      "Unha parte de Waitron quedou bloqueada. Desbloquéase ao apagar e volver acender o servidor.",
    emergencyCopy: "A copia de emerxencia deste servidor aínda non se activou.",
    dataStill: "Os datos do restaurante seguen neste servidor.",
    realData: "Os datos son de vendas reais e este servidor está configurado para practicar.",
    practiceData: "Os datos son de práctica e este servidor está configurado para vendas reais.",
    mayBelong: "Neste servidor hai datos que poden ser dun restaurante.",
    isSpare: "Este é o servidor de reserva. O principal pode seguir funcionando sen el.",
    sellsElsewhere: "Este restaurante xa vende noutro servidor.",
  },
  "eu-ES": {
    ...BOX_CANNOT_START["eu-ES"],
    version: "Waitronen bertsio honek ez du funtzionatzen zerbitzari honetan",
    invoices: "Waitron gelditu egin da jatetxe honen fakturak babesteko",
    wrongData: "Waitron zerbitzari honek ezin ditu jatetxe honen datuak erabili",
    notMain: "Hau ez da Waitron zerbitzari nagusia, eta ezin ditu bere datuak erabili",
    again: "Waitron zerbitzari honen konfigurazio berria ez da amaitu",
    recovery: "Segurtasun-kopiatik berreskuratzea ez da amaitu",
    move: "Jatetxea Waitron zerbitzari honetara aldatzea ez da amaitu",
    swap: "«Prestaketa» eta «Zerbitzuan» moduen arteko aldaketa ez da amaitu",
    notReset: "Waitron zerbitzari hau ez da berrezarri",
    stuck:
      "Waitronen zati bat blokeatuta geratu da. Zerbitzaria itzali eta berriro piztean desblokeatzen da.",
    emergencyCopy: "Waitron zerbitzari honetako larrialdiko kopia oraindik ez da aktibatu.",
    dataStill: "Jatetxearen datuek Waitron zerbitzari honetan jarraitzen dute.",
    realData:
      "Datuak benetako salmentenak dira, eta Waitron zerbitzari hau praktikatzeko konfiguratuta dago.",
    practiceData:
      "Datuak praktikakoak dira, eta Waitron zerbitzari hau benetako salmentetarako konfiguratuta dago.",
    mayBelong: "Waitron zerbitzari honetan jatetxe batenak izan daitezkeen datuak daude.",
    isSpare:
      "Hau ordezko Waitron zerbitzaria da. Zerbitzari nagusiak hau gabe lanean jarrai dezake.",
    sellsElsewhere: "Jatetxe honek beste Waitron zerbitzari batean saltzen du orain.",
  },
} satisfies Record<WaitingUiLocale, Record<keyof typeof causesCa, string>>;

export const OPEN_SETUP_WORDS = {
  "en-GB": {
    line: "You can recover from backup or set up again.",
    detail:
      "In setup you can recover from backup or set up again. The box does not set the restaurant's data aside until you choose.",
    heading: "If the spare box does not work",
  },
  "es-ES": {
    line: "Puedes recuperar desde una copia de seguridad o configurar de nuevo.",
    detail:
      "En la configuración puedes recuperar desde una copia de seguridad o configurar de nuevo. El servidor no aparta los datos del restaurante hasta que elijas.",
    heading: "Si el servidor de reserva no funciona",
  },
  "ca-ES": {
    line: "Pots recuperar des d’una còpia de seguretat o tornar a configurar.",
    detail:
      "A la configuració pots recuperar des d’una còpia de seguretat o tornar a configurar. El servidor no aparta les dades del restaurant fins que triïs.",
    heading: "Si el servidor de reserva no funciona",
  },
  "ca-ES-valencia": {
    line: "Pots recuperar des d’una còpia de seguretat o tornar a configurar.",
    detail:
      "En la configuració pots recuperar des d’una còpia de seguretat o tornar a configurar. El servidor no aparta les dades del restaurant fins que tries.",
    heading: "Si el servidor de reserva no funciona",
  },
  "gl-ES": {
    line: "Podes recuperar desde unha copia de seguridade ou configurar de novo.",
    detail:
      "Na configuración podes recuperar desde unha copia de seguridade ou configurar de novo. O servidor non aparta os datos do restaurante ata que escollas.",
    heading: "Se o servidor de reserva non funciona",
  },
  "eu-ES": {
    line: "Segurtasun-kopia batetik berreskuratu edo berriro konfiguratu ahal izango duzu.",
    detail:
      "Konfigurazioan, segurtasun-kopia batetik berreskuratu edo berriro konfiguratu ahal izango duzu. Zerbitzariak ez ditu jatetxearen datuak bereiziko aukeratu arte.",
    heading: "Ordezko Waitron zerbitzariak ez badu funtzionatzen",
  },
};
