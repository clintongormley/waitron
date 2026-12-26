import {
  checkVenueCa,
  checkVenueEu,
  checkVenueGl,
  checkVenueStrings,
  checkVenueValencia,
} from "./check-venue.js";
import {
  clockWaitCa,
  clockWaitEu,
  clockWaitGl,
  clockWaitStrings,
  clockWaitValencia,
  type SharedClockWords,
} from "./clock-wait.js";
import type { FiscalSetupLocale } from "./strings.js";

const emergencyWaitCa = {
  secondClockDo:
    "Obre aquesta pàgina en una caixa o un mòbil de la xarxa del local, inicia sessió i prem Torna\u2011ho\u00a0a\u00a0provar. També pots deixar que el servidor ajusti el rellotge per internet.",
  secondClockEnds:
    "Si deixes aquesta pàgina oberta, continuarà quan el servidor ajusti el rellotge per internet.",
};
export const emergencyWaitValencia = {
  secondClockDo:
    "Obri esta pàgina en una caixa o un mòbil de la xarxa del local, inicia sessió i prem Torna\u2011ho\u00a0a\u00a0provar. També pots deixar que el servidor ajuste el rellotge per internet.",
  secondClockEnds:
    "Si deixes esta pàgina oberta, continuarà quan el servidor ajuste el rellotge per internet.",
} satisfies Partial<typeof emergencyWaitCa>;
const controlledWaitCa = {
  secondClockDo:
    "Deixa que el servidor ajusti el rellotge per internet o obre aquesta pàgina de traspàs en un altre mòbil o portàtil.",
  secondClockEnds: "Deixa aquesta pàgina oberta o continua a l’altre dispositiu.",
};
export const controlledWaitValencia = {
  secondClockDo:
    "Deixa que el servidor ajuste el rellotge per internet o obri esta pàgina de traspàs en un altre mòbil o portàtil.",
  secondClockEnds: "Deixa esta pàgina oberta o continua a l’altre dispositiu.",
} satisfies Partial<typeof controlledWaitCa>;
export const promotionWords = {
  emergency: {
    en: {
      secondClockDo:
        "Open this page on a till or phone on the venue's network, sign in and press Try again, or let the box keep its time over the internet.",
      secondClockEnds:
        "It carries on by itself once the box keeps its time over the internet, while this page stays open.",
    },
    es: {
      secondClockDo:
        "Abre esta página en una caja o un móvil del local, identifícate y pulsa Volver a intentarlo, o deja que el servidor se ponga en hora por internet.",
      secondClockEnds:
        "Sigue sola cuando el servidor se ponga en hora por internet, mientras esta página siga abierta.",
    },
    "gl-ES": {
      secondClockDo:
        "Abre esta páxina nun punto de venda ou nun móbil da rede do local, inicia sesión e preme Téntao de novo ou deixa que o servidor axuste o reloxo por internet.",
      secondClockEnds:
        "Se deixas esta páxina aberta, continuará cando o servidor axuste o reloxo por internet.",
    },
    "eu-ES": {
      secondClockDo:
        "Ireki orri hau lokaleko sareko salmenta-puntuko terminal batean edo mugikor batean, hasi saioa eta sakatu «Saiatu berriro», edo utzi Waitron zerbitzariari erlojua Internet bidez doitzen.",
      secondClockEnds:
        "Waitron zerbitzariak erlojua Internet bidez doitzen duenean, orriak berez jarraituko du irekita badago.",
    },
    "ca-ES": emergencyWaitCa,
    "ca-ES-valencia": { ...emergencyWaitCa, ...emergencyWaitValencia },
  },
  controlled: {
    en: {
      secondClockDo:
        "Let the box keep its time over the internet, or open this handover page on another phone or laptop.",
      secondClockEnds: "Keep this page open, or continue on the other device.",
    },
    es: {
      secondClockDo:
        "Deja que el servidor se ponga en hora por internet o abre esta página de traspaso en otro móvil o portátil.",
      secondClockEnds: "Mantén esta página abierta o continúa en el otro dispositivo.",
    },
    "gl-ES": {
      secondClockDo:
        "Deixa que o servidor axuste o reloxo por internet ou abre esta páxina de traspaso noutro móbil ou portátil.",
      secondClockEnds: "Deixa esta páxina aberta ou continúa no outro dispositivo.",
    },
    "eu-ES": {
      secondClockDo:
        "Utzi Waitron zerbitzariari erlojua Internet bidez doitzen edo ireki eskualdatze-orri hau beste mugikor edo ordenagailu eramangarri batean.",
      secondClockEnds: "Utzi orri hau irekita edo jarraitu beste gailuan.",
    },
    "ca-ES": controlledWaitCa,
    "ca-ES-valencia": { ...controlledWaitCa, ...controlledWaitValencia },
  },
} as const;
const internetCheck =
  "It is very important that the time on this box is correct, but it cannot currently check its time over the internet.";
const internetCheckEs =
  "Es muy importante que la hora de este servidor sea correcta, pero ahora mismo no puede comprobarla por internet.";
/** Typed from the shared sets, so renaming a shared key fails here instead of leaving a word unused. */
type EmergencyClockWords = Pick<
  SharedClockWords,
  | "whichCorrect"
  | "confirmWhy"
  | "serverTime"
  | "thisDevice"
  | "theServer"
  | "bothWrong"
  | "correctDevice"
  | "deviceFailed"
  | "deviceSynchronised"
  | "deviceLater"
  | "laterAfterSet"
  | "later"
  | "inUse"
> &
  Required<Pick<SharedClockWords, "deviceCorrect">> &
  Pick<(typeof checkVenueStrings)["en"], "compareAgain"> &
  Pick<SharedClockWords, "whyWait" | "whySecondClock" | "minuteTaken" | "newCodeIn"> & {
    clockHeading: string;
    /** Names the page's own button, which this step does not draw. */
    staleTwice: string;
    zoneNote: (zone: string) => string;
  };
const internetCheckEu =
  "Oso garrantzitsua da Waitron zerbitzariaren ordua zuzena izatea, baina orain ezin da Internet bidez egiaztatu.";
const internetCheckGl =
  "É moi importante que a hora deste servidor sexa correcta, pero agora non se pode comprobar por internet.";
const internetCheckCa =
  "És molt important que l’hora d’aquest servidor sigui correcta, però ara no es pot comprovar per internet.";
const internetCheckValencia =
  "És molt important que l’hora d’este servidor siga correcta, però ara no es pot comprovar per internet.";
export const internetCheckByLocale = {
  en: internetCheck,
  es: internetCheckEs,
  "eu-ES": internetCheckEu,
  "gl-ES": internetCheckGl,
  "ca-ES": internetCheckCa,
  "ca-ES-valencia": internetCheckValencia,
};
const emergencyClockCa: EmergencyClockWords = {
  clockHeading: "Comprova l’hora",
  whyWait: "Esperem que es confirmi l’hora del servidor abans d’obrir el local.",
  whySecondClock:
    "Abans d’obrir el local aquí, el servidor comprova l’hora per internet o tu la confirmes amb l’hora d’aquest dispositiu.",
  minuteTaken:
    "El servidor ha d’esperar un moment abans d’obrir el local. Continuarà quan s’acabi el compte enrere.",
  newCodeIn: "Comença d’aquí a",
  whichCorrect: `${internetCheckCa} Quin dispositiu té l’hora correcta?`,
  confirmWhy: `${internetCheckCa} Comprova que les dues hores que es mostren són correctes i prem Confirma l’hora.`,
  serverTime: "Aquest servidor",
  thisDevice: "El teu dispositiu",
  theServer: "El servidor té l’hora correcta",
  deviceCorrect: "El teu dispositiu té l’hora correcta",
  bothWrong: "Cap de les dues hores és correcta",
  correctDevice: "Corregeix l’hora d’aquest dispositiu i prem Torna\u2011ho a comprovar.",
  compareAgain: "Torna-ho a comprovar",
  deviceFailed: "El servidor no ha pogut ajustar el rellotge a l’hora d’aquest dispositiu.",
  deviceSynchronised: "El servidor ajusta el rellotge per internet i l’hora és correcta.",
  deviceLater:
    "L’hora del servidor no ha canviat. L’hora d’aquest dispositiu és anterior a una que el local ja ha fet servir i probablement és incorrecta.",
  laterAfterSet:
    "No es pot obrir el local. El servidor ara marca una hora anterior a una que el local ja ha fet servir. Probablement l’hora d’aquest dispositiu és incorrecta.",
  later:
    "Encara no es pot obrir el local. El servidor marca una hora anterior a una que el local ja ha fet servir.",
  inUse: "No es pot obrir el local per un error de Waitron.",
  staleTwice:
    "En dos intents seguits ha passat massa temps entre la comprovació de l’hora del servidor i l’inici del local. El local encara no s’ha obert.",
  zoneNote: (zone) =>
    `Fus horari del teu dispositiu: ${zone}. Les dues hores es mostren en el fus horari del local.`,
};
export const emergencyClockValencia = {
  whyWait: "Esperem que es confirme l’hora del servidor abans d’obrir el local.",
  whySecondClock:
    "Abans d’obrir el local ací, el servidor comprova l’hora per internet o tu la confirmes amb l’hora d’este dispositiu.",
  minuteTaken:
    "El servidor ha d’esperar un moment abans d’obrir el local. Continuarà quan s’acabe el compte arrere.",
  newCodeIn: "Comença d’ací a",
  whichCorrect: `${internetCheckValencia} Quin dispositiu té l’hora correcta?`,
  confirmWhy: `${internetCheckValencia} Comprova que les dues hores que es mostren són correctes i prem Confirma l’hora.`,
  serverTime: "Este servidor",
  correctDevice: "Corregix l’hora d’este dispositiu i prem Torna\u2011ho a comprovar.",
  deviceFailed: "El servidor no ha pogut ajustar el rellotge a l’hora d’este dispositiu.",
  deviceSynchronised: "El servidor ajusta el rellotge per internet i l’hora és correcta.",
  deviceLater:
    "L’hora del servidor no ha canviat. L’hora d’este dispositiu és anterior a una que el local ja ha fet servir i probablement és incorrecta.",
  laterAfterSet:
    "No es pot obrir el local. El servidor ara marca una hora anterior a una que el local ja ha fet servir. Probablement l’hora d’este dispositiu és incorrecta.",
} satisfies Partial<EmergencyClockWords>;
export const emergencyClockWords = {
  en: {
    clockHeading: "Check the time",
    whyWait: "Waiting to confirm this box's time before the venue starts.",
    whySecondClock:
      "Before the venue starts here, the box checks its time over the internet, or you confirm it against this device's time.",
    minuteTaken:
      "This box must wait a moment before the venue can start. It carries on by itself when the countdown ends.",
    newCodeIn: "Starting in",
    whichCorrect: `${internetCheck} Which device is correct?`,
    confirmWhy: `${internetCheck} Check that both times below are right, then press Confirm the time.`,
    serverTime: "This box",
    thisDevice: "Your device",
    theServer: "The box is correct",
    deviceCorrect: "Your device is correct",
    bothWrong: "Both are wrong",
    correctDevice: "Set this device's clock to the right time, then press Check again.",
    compareAgain: "Check again",
    deviceFailed: "The box could not set its clock from this device.",
    deviceSynchronised: "The box keeps its time over the internet, so its time is right.",
    deviceLater:
      "The box's time was not changed: this device's time is earlier than a time this venue has already used, so it is probably wrong.",
    laterAfterSet:
      "The venue cannot start: the box's time is now earlier than a time this venue has already used, so this device's time is probably wrong.",
    later:
      "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
    inUse: "The venue cannot be started. This is a fault in Waitron.",
    staleTwice:
      "Starting the venue took too long after this box's time was checked, twice in a row, so the venue has not started.",
    zoneNote: (zone) =>
      `Your device’s time zone: ${zone}. Both times are shown in the venue’s time zone.`,
  },
  es: {
    clockHeading: "Comprueba la hora",
    whyWait: "Esperando a confirmar la hora del servidor antes de iniciar el local.",
    whySecondClock:
      "Antes de iniciar el local aquí, el servidor comprueba su hora por internet, o la confirmas con la hora de este dispositivo.",
    minuteTaken:
      "El servidor debe esperar un momento antes de iniciar el local. Sigue solo cuando termine la cuenta atrás.",
    newCodeIn: "Empieza en",
    whichCorrect: `${internetCheckEs} ¿Qué dispositivo tiene la hora correcta?`,
    confirmWhy: `${internetCheckEs} Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora.`,
    serverTime: "Este servidor",
    thisDevice: "Tu dispositivo",
    theServer: "El servidor tiene la hora correcta",
    deviceCorrect: "Tu dispositivo tiene la hora correcta",
    bothWrong: "Las dos están mal",
    correctDevice: "Pon este dispositivo en la hora correcta y pulsa Volver a comprobar.",
    compareAgain: "Volver a comprobar",
    deviceFailed: "El servidor no ha podido ponerse en hora con este dispositivo.",
    deviceSynchronised: "El servidor se pone en hora por internet, así que su hora es correcta.",
    deviceLater:
      "La hora del servidor no ha cambiado: la hora de este dispositivo es anterior a una hora que este local ya ha usado, así que probablemente está mal.",
    laterAfterSet:
      "El local no puede iniciarse: la hora del servidor es ahora anterior a una hora que este local ya ha usado, así que probablemente la hora de este dispositivo está mal.",
    later:
      "El local todavía no puede iniciarse: la hora de este servidor es anterior a una hora que este local ya ha usado.",
    inUse: "No se puede iniciar el local. Es un fallo de Waitron.",
    staleTwice:
      "Iniciar el local tardó demasiado después de comprobar la hora de este servidor, dos veces seguidas, así que el local no se ha iniciado.",
    zoneNote: (zone) =>
      `Zona horaria de tu dispositivo: ${zone}. Las dos horas se muestran en la zona horaria del local.`,
  },
  "eu-ES": {
    clockHeading: "Egiaztatu ordua",
    whyWait: "Waitron zerbitzariaren ordua berretsi zain gaude lokala ireki aurretik.",
    whySecondClock:
      "Lokala hemen ireki aurretik, Waitron zerbitzariak Internet bidez egiaztatzen du ordua edo zuk berresten duzu gailu honen orduarekin.",
    minuteTaken:
      "Waitron zerbitzariak pixka bat itxaron behar du lokala ireki aurretik. Atzerako kontaketa amaitzean jarraituko du.",
    newCodeIn: "Hasteko falta den denbora",
    whichCorrect: internetCheckEu + " Zein gailuk du ordu zuzena?",
    confirmWhy:
      internetCheckEu + " Egiaztatu bi orduak zuzenak direla eta sakatu «Berretsi ordua».",
    serverTime: "Waitron zerbitzari hau",
    thisDevice: "Zure gailua",
    theServer: "Waitron zerbitzariaren ordua zuzena da",
    deviceCorrect: "Zure gailuaren ordua zuzena da",
    bothWrong: clockWaitEu.bothWrong,
    correctDevice: "Zuzendu gailu honen ordua eta sakatu «Egiaztatu berriro».",
    compareAgain: "Egiaztatu berriro",
    deviceFailed: clockWaitEu.deviceFailed,
    deviceSynchronised: clockWaitEu.deviceSynchronised,
    deviceLater:
      "Waitron zerbitzariaren ordua ez da aldatu. Gailu honen ordua lokalean erabilitako ordu bat baino lehenagokoa da eta ziurrenik oker dago.",
    laterAfterSet:
      "Ezin da lokala ireki. Waitron zerbitzariaren oraingo ordua lokalean erabilitako ordu bat baino lehenagokoa da. Ziurrenik gailu honen ordua oker dago.",
    later:
      "Oraindik ezin da lokala ireki. Waitron zerbitzariaren ordua lokalean erabilitako ordu bat baino lehenagokoa da.",
    inUse: "Waitronen akats baten ondorioz ezin da lokala ireki.",
    staleTwice:
      "Bi saiakeratan jarraian denbora gehiegi igaro da Waitron zerbitzariaren ordua egiaztatzetik lokala abiarazi arte. Lokala oraindik ez da ireki.",
    zoneNote: (zone) =>
      "Zure gailuaren ordu-eremua: " + zone + ". Bi orduak lokaleko ordu-eremuan ageri dira.",
  },
  "gl-ES": {
    clockHeading: "Comproba a hora",
    whyWait: "Agardamos a que se confirme a hora do servidor antes de abrir o local.",
    whySecondClock:
      "Antes de abrir o local aquí, o servidor comproba a hora por internet ou confírmala ti coa hora deste dispositivo.",
    minuteTaken:
      "O servidor ten que agardar un momento antes de abrir o local. Continuará cando remate a conta atrás.",
    newCodeIn: "Comeza dentro de",
    whichCorrect: `${internetCheckGl} Que dispositivo ten a hora correcta?`,
    confirmWhy: `${internetCheckGl} Comproba que as dúas horas que se amosan son correctas e preme Confirma a hora.`,
    serverTime: "Este servidor",
    thisDevice: "O teu dispositivo",
    theServer: "O servidor ten a hora correcta",
    deviceCorrect: "O teu dispositivo ten a hora correcta",
    bothWrong: clockWaitGl.bothWrong,
    correctDevice: "Corrixe a hora deste dispositivo e preme Volve comprobar.",
    compareAgain: "Volve comprobar",
    deviceFailed: clockWaitGl.deviceFailed,
    deviceSynchronised: clockWaitGl.deviceSynchronised,
    deviceLater:
      "A hora do servidor non cambiou. A hora deste dispositivo é anterior a outra que xa usou o local e probablemente sexa incorrecta.",
    laterAfterSet:
      "Non se pode abrir o local. O servidor marca agora unha hora anterior a outra que xa usou o local. Probablemente a hora deste dispositivo sexa incorrecta.",
    later:
      "Aínda non se pode abrir o local. O servidor marca unha hora anterior a outra que xa usou o local.",
    inUse: "Non se pode abrir o local por un erro de Waitron.",
    staleTwice:
      "En dous intentos seguidos pasou demasiado tempo entre a comprobación da hora do servidor e o inicio do local. O local aínda non se abriu.",
    zoneNote: (zone) =>
      `Fuso horario do teu dispositivo: ${zone}. As dúas horas amósanse no fuso horario do local.`,
  },
  "ca-ES": emergencyClockCa,
  "ca-ES-valencia": { ...emergencyClockCa, ...emergencyClockValencia },
} satisfies Record<FiscalSetupLocale, EmergencyClockWords>;
function recoveryClock({
  whySecondClock,
  later,
  deviceLater,
  laterAfterSet,
  inUse,
}: EmergencyClockWords) {
  return { whySecondClock, later, deviceLater, laterAfterSet, inUse };
}

function recoveryVenue<T extends { chosen: string }>({ chosen, ...words }: T) {
  void chosen;
  return words;
}

const recoveryHourCa = {
  ...clockWaitCa,
  ...recoveryVenue(checkVenueCa),
  ...recoveryClock(emergencyClockWords["ca-ES"]),
  whyWait: "Esperem que es confirmi l’hora del servidor.",
  minuteTaken:
    "Aquest minut ja s’ha fet servir. Waitron ho tornarà a provar quan s’acabi el compte enrere.",
  newCodeIn: "Nou intent d’aquí a",
  rangeBlocked: "Aquesta data queda fora de l’interval que admet Waitron.",
  restoreInUse: "Waitron no ha pogut restaurar aquest servidor. És un error de Waitron.",
  promotionHeading: "Obre el local en aquest servidor",
  promotionCredentials: "El correu electrònic, la contrasenya o el codi són incorrectes.",
  promotionConnection:
    "Aquesta operació necessita una connexió xifrada des de la pàgina del mateix servidor.",
  promotionThrottled: "Hi ha hagut massa intents d’inici de sessió.",
  promotionPermission: "Aquest compte no pot traspassar el local.",
  promotionClock: "La comprovació de l’hora ha caducat.",
  continue: "Continua",
  secondClockLead:
    "És molt important que l’hora del servidor sigui correcta i ara mateix no es pot comprovar per internet. Pots fer una d’aquestes dues coses:",
  secondClockFix: "restableix la connexió a internet i aquesta pàgina continuarà sola, o bé",
  secondClockOpen: (address?: string) =>
    `obre aquesta pàgina${address ? ` a ${address}` : ""} en un mòbil o una caixa de la xarxa del local i continua allà`,
  clear: "Esborra",
};
export const recoveryHourValencia = {
  ...clockWaitValencia,
  ...recoveryVenue(checkVenueValencia),
  ...recoveryClock(emergencyClockWords["ca-ES-valencia"]),
  whyWait: "Esperem que es confirme l’hora del servidor.",
  minuteTaken:
    "Este minut ja s’ha fet servir. Waitron ho tornarà a provar quan s’acabe el compte arrere.",
  newCodeIn: "Nou intent d’ací a",
  rangeBlocked: "Esta data queda fora de l’interval que admet Waitron.",
  restoreInUse: "Waitron no ha pogut restaurar este servidor. És un error de Waitron.",
  promotionHeading: "Obri el local en este servidor",
  promotionPermission: "Este compte no pot traspassar el local.",
  promotionConnection:
    "Esta operació necessita una connexió xifrada des de la pàgina del mateix servidor.",
  secondClockLead:
    "És molt important que l’hora del servidor siga correcta i ara mateix no es pot comprovar per internet. Pots fer una d’estes dos coses:",
  secondClockFix: "restablix la connexió a internet i esta pàgina continuarà sola, o bé",
  secondClockOpen: (address?: string) =>
    `obri esta pàgina${address ? ` en ${address}` : ""} en un mòbil o una caixa de la xarxa del local i continua allí`,
} satisfies Partial<typeof recoveryHourCa>;

export const recoveryHourStrings = {
  en: {
    ...clockWaitStrings.en,
    ...recoveryVenue(checkVenueStrings.en),
    ...recoveryClock(emergencyClockWords["en"]),
    whyWait: "Waiting to confirm the box's time.",
    minuteTaken:
      "This minute has already been used. Waitron will try again when the countdown ends.",
    newCodeIn: "Trying again in",
    rangeBlocked: "This date is outside the range Waitron supports.",
    restoreInUse: "Waitron could not restore this box. This is a fault in Waitron.",
    promotionHeading: "Start the venue on this box",
    promotionCredentials: "The email, password or code is incorrect.",
    promotionConnection: "This operation needs an encrypted connection from this box's own page.",
    promotionThrottled: "Too many sign-in attempts.",
    promotionPermission: "This account cannot hand over the venue.",
    promotionClock: "The clock check is too old.",
    continue: "Continue",
    secondClockLead:
      "It is very important that the box's time is correct, and it can't check its time over the Internet right now. Either:",
    secondClockFix: "fix the Internet connection, and this page carries on by itself, or",
    secondClockOpen: (address?: string) =>
      `open this page${address ? ` on ${address}` : ""} on a phone or till on the venue's network, and carry on there`,
    clear: "Clear",
  },
  es: {
    ...clockWaitStrings.es,
    ...recoveryVenue(checkVenueStrings.es),
    ...recoveryClock(emergencyClockWords["es"]),
    whyWait: "Esperando a confirmar la hora del servidor.",
    minuteTaken:
      "Ya se ha usado este minuto. Waitron volverá a intentarlo cuando termine la cuenta atrás.",
    newCodeIn: "Nuevo intento en",
    rangeBlocked: "Esta fecha está fuera del intervalo que admite Waitron.",
    restoreInUse: "Waitron no ha podido restaurar este servidor. Es un fallo de Waitron.",
    promotionHeading: "Iniciar el local en este servidor",
    promotionCredentials: "El correo, la contraseña o el código son incorrectos.",
    promotionConnection:
      "Esta operación necesita una conexión cifrada desde la página del propio servidor.",
    promotionThrottled: "Demasiados intentos de acceso.",
    promotionPermission: "Esta cuenta no puede traspasar el local.",
    promotionClock: "La comprobación del reloj ha caducado.",
    continue: "Continuar",
    secondClockLead:
      "Es muy importante que la hora del servidor sea correcta, y ahora mismo no puede comprobar su hora por internet. Puedes:",
    secondClockFix: "arreglar la conexión a internet, y esta página seguirá sola, o",
    secondClockOpen: (address?: string) =>
      `abrir esta página${address ? ` en ${address}` : ""} desde un móvil o una caja de la red del local, y seguir allí`,
    clear: "Borrar",
  },
  "eu-ES": {
    ...clockWaitEu,
    ...recoveryVenue(checkVenueEu),
    ...recoveryClock(emergencyClockWords["eu-ES"]),
    whyWait: "Waitron zerbitzariaren ordua berretsi zain.",
    minuteTaken:
      "Minutu hau erabilita dago. Waitron berriro saiatuko da atzerako kontaketa amaitzean.",
    newCodeIn: "Berriro saiatzeko falta den denbora",
    rangeBlocked: "Data Waitronek onartzen duen tartetik kanpo dago.",
    restoreInUse: "Waitronek ezin izan du Waitron zerbitzari hau leheneratu. Waitronen akatsa da.",
    promotionHeading: "Ireki lokala Waitron zerbitzari honetan",
    promotionCredentials: "Helbide elektronikoa, pasahitza edo kodea okerra da.",
    promotionConnection:
      "Eragiketa honek konexio zifratua behar du Waitron zerbitzariaren orritik bertatik.",
    promotionThrottled: "Saioa hasteko saiakera gehiegi egin dira.",
    promotionPermission: "Kontu honek ezin du lokala eskualdatu.",
    promotionClock: "Orduaren egiaztapena iraungi da.",
    continue: "Jarraitu",
    secondClockLead: internetCheckEu + " Bi aukera dituzu:",
    secondClockFix: "berrezarri Interneteko konexioa eta orri honek berez jarraituko du, edo",
    secondClockOpen: (address?: string) =>
      "ireki orri hau" +
      (address ? " (" + address + ")" : "") +
      " lokaleko sareko mugikor edo salmenta-puntuko terminal batean eta jarraitu han",
    clear: "Garbitu",
  },
  "gl-ES": {
    ...clockWaitGl,
    ...recoveryVenue(checkVenueGl),
    ...recoveryClock(emergencyClockWords["gl-ES"]),
    whyWait: "Agardando a confirmar a hora do servidor.",
    minuteTaken: "Este minuto xa se usou. Waitron volverá tentalo cando remate a conta atrás.",
    newCodeIn: "Novo intento dentro de",
    rangeBlocked: "Esta data está fóra do intervalo que admite Waitron.",
    restoreInUse: "Waitron non puido restaurar este servidor. É un erro de Waitron.",
    promotionHeading: "Abre o local neste servidor",
    promotionCredentials: "O correo electrónico, o contrasinal ou o código son incorrectos.",
    promotionConnection:
      "Esta operación require unha conexión cifrada desde a páxina do propio servidor.",
    promotionThrottled: "Houbo demasiados intentos de inicio de sesión.",
    promotionPermission: "Esta conta non pode traspasar o local.",
    promotionClock: "Caducou a comprobación da hora.",
    continue: "Continúa",
    secondClockLead: `${internetCheckGl} Podes facer unha destas dúas cousas:`,
    secondClockFix: "restablece a conexión a internet e esta páxina continuará soa ou ben",
    secondClockOpen: (address?: string) =>
      `abre esta páxina${address ? ` en ${address}` : ""} nun móbil ou nun punto de venda da rede do local e continúa alí`,
    clear: "Borra",
  },
  "ca-ES": recoveryHourCa,
  "ca-ES-valencia": { ...recoveryHourCa, ...recoveryHourValencia },
} satisfies Record<FiscalSetupLocale, typeof recoveryHourCa>;

const restoreWaitCa = {
  whyWait: "El servidor necessita una breu espera per crear els números de factura nous.",
  continuesIn: "La restauració comença sola d’aquí a",
};
export const restoreWaitValencia = {
  whyWait: "El servidor necessita una breu espera per a crear els números de factura nous.",
  continuesIn: "La restauració comença sola d’ací a",
};
type RestoreWait = Pick<SharedClockWords, "whyWait" | "continuesIn">;
const restoreWait = ({ whyWait, continuesIn }: RestoreWait) => ({
  whyWait,
  minuteTaken: whyWait,
  continuesIn,
  newCodeIn: continuesIn,
  nothingToDo: "",
});
/** An automatic restore's countdown: the page around it says what happens next. */
export const restoreWaitWords = {
  en: restoreWait({
    whyWait: "The box needs a short wait to make new invoice numbers.",
    continuesIn: "The restore starts by itself in",
  }),
  es: restoreWait({
    whyWait: "El servidor necesita una breve espera para crear los números de factura nuevos.",
    continuesIn: "La restauración empieza sola en",
  }),
  "eu-ES": restoreWait({
    whyWait: "Waitron zerbitzariak pixka bat itxaron behar du faktura-zenbaki berriak sortzeko.",
    continuesIn: "Leheneratzea berez hasteko falta den denbora",
  }),
  "gl-ES": restoreWait({
    whyWait: "O servidor precisa agardar un pouco para crear os novos números de factura.",
    continuesIn: "A restauración comeza soa dentro de",
  }),
  "ca-ES": restoreWait(restoreWaitCa),
  "ca-ES-valencia": restoreWait(restoreWaitValencia),
} satisfies Record<
  FiscalSetupLocale,
  Pick<SharedClockWords, "whyWait" | "continuesIn" | "newCodeIn" | "minuteTaken" | "nothingToDo">
>;
