import { checkVenueCa, checkVenueStrings, checkVenueValencia } from "./check-venue.js";
import {
  clockWaitCa,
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
const internetCheckCa =
  "És molt important que l’hora d’aquest servidor sigui correcta, però ara no es pot comprovar per internet.";
const internetCheckValencia =
  "És molt important que l’hora d’este servidor siga correcta, però ara no es pot comprovar per internet.";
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
  deviceSynchronised:
    "El servidor ajusta el rellotge per internet i l’hora és correcta. Corregeix l’hora d’aquest dispositiu i prem Torna\u2011ho a comprovar.",
  deviceLater:
    "L’hora del servidor no ha canviat. L’hora d’aquest dispositiu és anterior a una que el local ja ha fet servir i probablement és incorrecta. Corregeix\u2011la, prem Torna\u2011ho a comprovar i tria quina hora és la correcta.",
  laterAfterSet:
    "No es pot obrir el local. El servidor ara marca una hora anterior a una que el local ja ha fet servir. Probablement l’hora d’aquest dispositiu és incorrecta. Corregeix\u2011la, prem Torna\u2011ho a comprovar i tria quina hora és la correcta.",
  later:
    "Encara no es pot obrir el local. El servidor marca una hora anterior a una que el local ja ha fet servir.",
  inUse: "No es pot obrir el local per un error de Waitron.",
  staleTwice:
    "En dos intents seguits ha passat massa temps entre la comprovació de l’hora del servidor i l’inici del local. El local encara no s’ha obert. Prem Torna\u2011ho a provar.",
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
  deviceSynchronised:
    "El servidor ajusta el rellotge per internet i l’hora és correcta. Corregix l’hora d’este dispositiu i prem Torna\u2011ho a comprovar.",
  deviceLater:
    "L’hora del servidor no ha canviat. L’hora d’este dispositiu és anterior a una que el local ja ha fet servir i probablement és incorrecta. Corregix\u2011la, prem Torna\u2011ho a comprovar i tria quina hora és la correcta.",
  laterAfterSet:
    "No es pot obrir el local. El servidor ara marca una hora anterior a una que el local ja ha fet servir. Probablement l’hora d’este dispositiu és incorrecta. Corregix\u2011la, prem Torna\u2011ho a comprovar i tria quina hora és la correcta.",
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
    deviceSynchronised:
      "The box keeps its time over the internet, so its time is right. Correct the time on this device, then press Check again.",
    deviceLater:
      "The box's time was not changed: this device's time is earlier than a time this venue has already used, so it is probably wrong. Correct the time on this device, press Check again, then choose which time is correct.",
    laterAfterSet:
      "The venue cannot start: the box's time is now earlier than a time this venue has already used, so this device's time is probably wrong. Correct the time on this device, press Check again, then choose which time is correct.",
    later:
      "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
    inUse: "The venue cannot be started. This is a fault in Waitron.",
    staleTwice:
      "Starting the venue took too long after this box's time was checked, twice in a row, so the venue has not started. Press Try again.",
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
    deviceSynchronised:
      "El servidor se pone en hora por internet, así que su hora es correcta. Corrige la hora de este dispositivo y pulsa Volver a comprobar.",
    deviceLater:
      "La hora del servidor no ha cambiado: la hora de este dispositivo es anterior a una hora que este local ya ha usado, así que probablemente está mal. Corrige la hora de este dispositivo, pulsa Volver a comprobar y elige qué hora es la correcta.",
    laterAfterSet:
      "El local no puede iniciarse: la hora del servidor es ahora anterior a una hora que este local ya ha usado, así que probablemente la hora de este dispositivo está mal. Corrige la hora de este dispositivo, pulsa Volver a comprobar y elige qué hora es la correcta.",
    later:
      "El local todavía no puede iniciarse: la hora de este servidor es anterior a una hora que este local ya ha usado.",
    inUse: "No se puede iniciar el local. Es un fallo de Waitron.",
    staleTwice:
      "Iniciar el local tardó demasiado después de comprobar la hora de este servidor, dos veces seguidas, así que el local no se ha iniciado. Pulsa Volver a intentarlo.",
    zoneNote: (zone) =>
      `Zona horaria de tu dispositivo: ${zone}. Las dos horas se muestran en la zona horaria del local.`,
  },
  "ca-ES": emergencyClockCa,
  "ca-ES-valencia": { ...emergencyClockCa, ...emergencyClockValencia },
} satisfies Record<FiscalSetupLocale, EmergencyClockWords>;
const recoveryHourCa = {
  ...clockWaitCa,
  ...checkVenueCa,
  timeCheckIncomplete: "La comprovació de l’hora de recuperació no s’ha completat.",
  restoreInUse: `${clockWaitCa.inUse} Torna a carregar aquesta pàgina i comença la restauració de nou. Cada restauració crea sèries de factures noves.`,
  heading: "Recupera aquest servidor",
  promotionHeading: "Obre el local en aquest servidor",
  promotionFailed:
    "Comprova la contrasenya i torna\u2011ho a provar amb un codi nou de l’autenticador.",
  promotionConnection:
    "Aquesta operació necessita una connexió xifrada des de la pàgina del mateix servidor. Obre l’adreça HTTPS del servidor i torna\u2011ho a provar.",
  promotionThrottled: "Espera abans de tornar a provar la contrasenya.",
  promotionPermission: "Fes servir un compte d’administració amb permís per traspassar el local.",
  promotionClock:
    "La comprovació de l’hora ha caducat. Torna a comprovar els rellotges abans d’obrir el local.",
  deviceInvoices: "Factures vistes en aquest dispositiu",
  deviceInvoicesHint:
    "Són les últimes factures que aquest navegador ha guardat per a aquest contribuent i entorn. La llista pot ser incompleta.",
  stopped: "El servidor anterior està apagat.",
  sole: "Soc l’única persona que està recuperant aquest local.",
  continue: "Continua",
  key: "Comprova la clau d’aquesta còpia de seguretat.",
  secondClockLead:
    "És molt important que l’hora del servidor sigui correcta i ara mateix no es pot comprovar per internet. Pots fer una d’aquestes dues coses:",
  secondClockFix: "restableix la connexió a internet i aquesta pàgina continuarà sola, o bé",
  secondClockOpen: (address?: string) =>
    `obre aquesta pàgina${address ? ` a ${address}` : ""} en un mòbil o una caixa de la xarxa del local i continua allà`,
  clear: "Esborra",
};
export const recoveryHourValencia = {
  ...clockWaitValencia,
  ...checkVenueValencia,
  restoreInUse: `${clockWaitCa.inUse} Torna a carregar esta pàgina i comença la restauració de nou. Cada restauració crea sèries de factures noves.`,
  heading: "Recupera este servidor",
  promotionHeading: "Obri el local en este servidor",
  promotionPermission: "Fes servir un compte d’administració amb permís per a traspassar el local.",
  promotionConnection:
    "Esta operació necessita una connexió xifrada des de la pàgina del mateix servidor. Obri l’adreça HTTPS del servidor i torna\u2011ho a provar.",
  deviceInvoices: "Factures vistes en este dispositiu",
  deviceInvoicesHint:
    "Són les últimes factures que este navegador ha guardat per a este contribuent i entorn. La llista pot ser incompleta.",
  sole: "Soc l’única persona que està recuperant este local.",
  key: "Comprova la clau d’esta còpia de seguretat.",
  secondClockLead:
    "És molt important que l’hora del servidor siga correcta i ara mateix no es pot comprovar per internet. Pots fer una d’estes dos coses:",
  secondClockFix: "restablix la connexió a internet i esta pàgina continuarà sola, o bé",
  secondClockOpen: (address?: string) =>
    `obri esta pàgina${address ? ` en ${address}` : ""} en un mòbil o una caixa de la xarxa del local i continua allí`,
} satisfies Partial<typeof recoveryHourCa>;

export const recoveryHourStrings = {
  en: {
    ...clockWaitStrings.en,
    ...checkVenueStrings.en,
    timeCheckIncomplete: "The recovery time check is incomplete.",
    restoreInUse: `${clockWaitStrings.en.inUse} Reload this page and start the restore again: a new restore creates new invoice series.`,
    heading: "Recover this box",
    promotionHeading: "Start the venue on this box",
    promotionFailed:
      "Check your password and code, then try again. Use a fresh authenticator code.",
    promotionConnection:
      "This operation needs an encrypted connection from this box's own page. Open the box's HTTPS address, then try again.",
    promotionThrottled: "Wait before trying your password again.",
    promotionPermission: "Use an administrator account allowed to hand over the venue.",
    promotionClock: "The clock check is too old. Check the clocks again before starting the venue.",
    deviceInvoices: "Invoices seen on this device",
    deviceInvoicesHint:
      "These are the last invoices this browser kept for this taxpayer and environment. The list may be incomplete.",
    stopped: "The old box has been shut down.",
    sole: "I am the only person recovering this venue.",
    continue: "Continue",
    key: "Check the key for this backup.",
    secondClockLead:
      "It is very important that the box's time is correct, and it can't check its time over the Internet right now. Either:",
    secondClockFix: "fix the Internet connection, and this page carries on by itself, or",
    secondClockOpen: (address?: string) =>
      `open this page${address ? ` on ${address}` : ""} on a phone or till on the venue's network, and carry on there`,
    clear: "Clear",
  },
  es: {
    ...clockWaitStrings.es,
    ...checkVenueStrings.es,
    timeCheckIncomplete: "La comprobación de la hora de recuperación está incompleta.",
    restoreInUse: `${clockWaitStrings.es.inUse} Recarga esta página y vuelve a empezar la restauración: una restauración nueva crea series de facturas nuevas.`,
    heading: "Recuperar este servidor",
    promotionHeading: "Iniciar el local en este servidor",
    promotionFailed:
      "Revisa la contraseña y usa un código nuevo del autenticador. Después, vuelve a intentarlo.",
    promotionConnection:
      "Esta operación necesita una conexión cifrada desde la página del propio servidor. Abre la dirección HTTPS del servidor y vuelve a intentarlo.",
    promotionThrottled: "Espera antes de volver a probar la contraseña.",
    promotionPermission: "Usa una cuenta de administrador con permiso para traspasar el local.",
    promotionClock:
      "La comprobación del reloj ha caducado. Vuelve a comprobar los relojes antes de iniciar el local.",
    deviceInvoices: "Facturas vistas en este dispositivo",
    deviceInvoicesHint:
      "Son las últimas facturas que este navegador guardó para este contribuyente y entorno. La lista puede estar incompleta.",
    stopped: "El servidor anterior se ha apagado.",
    sole: "Soy la única persona recuperando este local.",
    continue: "Continuar",
    key: "Revisa la clave de esta copia.",
    secondClockLead:
      "Es muy importante que la hora del servidor sea correcta, y ahora mismo no puede comprobar su hora por internet. Puedes:",
    secondClockFix: "arreglar la conexión a internet, y esta página seguirá sola, o",
    secondClockOpen: (address?: string) =>
      `abrir esta página${address ? ` en ${address}` : ""} desde un móvil o una caja de la red del local, y seguir allí`,
    clear: "Borrar",
  },
  "ca-ES": recoveryHourCa,
  "ca-ES-valencia": { ...recoveryHourCa, ...recoveryHourValencia },
} satisfies Record<FiscalSetupLocale, typeof recoveryHourCa>;

const restoreWaitCa = {
  whyWait: "El servidor necessita una breu espera per crear els números de factura nous.",
  continuesIn: "La restauració comença sola d’aquí a",
};
const restoreWaitValencia = {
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
  "ca-ES": restoreWait(restoreWaitCa),
  "ca-ES-valencia": restoreWait(restoreWaitValencia),
} satisfies Record<
  FiscalSetupLocale,
  Pick<SharedClockWords, "whyWait" | "continuesIn" | "newCodeIn" | "minuteTaken" | "nothingToDo">
>;
