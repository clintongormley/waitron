import type { WaitingUiLocale } from "./waiting-page.js";
const environmentCa = {
  move: "Configura de nou",
  stop: "Atura",
  detail: "Només si no hi ha cap còpia de seguretat. Es perdran totes les dades.",
  recoverTitle: "Recupera des d’una còpia de seguretat",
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
    recoverTitle: "Recuperar desde unha copia de seguridade",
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

const bookingsCa = {
  detail:
    "Pots desactivar Reserves i tornar a provar d’iniciar Waitron. Les reserves desades es conserven al servidor.",
  secureDetail:
    "Cal la contrasenya d’un administrador actiu. Un administrador sense contrasenya no pot fer servir aquesta acció.",
  move: "Desactiva Reserves i torna a iniciar",
  stop: "Atura",
  unavailable: "Aquesta acció de recuperació no està disponible. Waitron no s’ha reiniciat.",
  notFinished: "La recuperació de Reserves no ha acabat. Waitron no s’ha reiniciat.",
};
export const BOOKINGS_RECOVERY_WORDS = {
  "ca-ES": bookingsCa,
  "ca-ES-valencia": {
    ...bookingsCa,
    detail:
      "Pots desactivar Reserves i tornar a provar d’iniciar Waitron. Les reserves guardades es conserven al servidor.",
    stop: "Para",
    secureDetail:
      "Cal la contrasenya d’un administrador actiu. Un administrador sense contrasenya no pot fer servir esta acció.",
    unavailable: "Esta acció de recuperació no està disponible. Waitron no s’ha reiniciat.",
  },
  "en-GB": {
    detail:
      "You can switch Bookings off and try starting Waitron again. Saved bookings stay on this box.",
    secureDetail:
      "Use an active administrator's password; an administrator without a password cannot use this action.",
    move: "Switch Bookings off and start again",
    stop: "Stop",
    unavailable: "This recovery action is not available. Waitron has not restarted.",
    notFinished: "Bookings recovery did not finish. Waitron has not restarted.",
  },
  "eu-ES": {
    detail:
      "Erreserbak desaktibatu eta Waitron berriro abiarazten saia zaitezke. Gordetako erreserbek Waitron zerbitzari honetan jarraituko dute.",
    secureDetail:
      "Erabili administratzaile aktibo baten pasahitza. Pasahitzik gabeko administratzaile batek ezin du ekintza hau egin.",
    move: "Desaktibatu Erreserbak eta berrabiarazi",
    stop: "Gelditu",
    unavailable: "Berreskuratzeko ekintza hau ez dago erabilgarri. Waitron ez da berrabiarazi.",
    notFinished: "Erreserbak berreskuratzeko prozesua ez da amaitu. Waitron ez da berrabiarazi.",
  },
  "gl-ES": {
    detail:
      "Podes desactivar Reservas e tentar iniciar Waitron de novo. As reservas gardadas consérvanse neste servidor.",
    secureDetail:
      "Cómpre o contrasinal dun administrador activo. Un administrador sen contrasinal non pode usar esta acción.",
    move: "Desactiva Reservas e volve iniciar",
    stop: "Detén",
    unavailable: "Esta acción de recuperación non está dispoñible. Waitron non se reiniciou.",
    notFinished: "A recuperación de Reservas non rematou. Waitron non se reiniciou.",
  },
  "es-ES": {
    detail:
      "Puedes desactivar Reservas e intentar arrancar Waitron de nuevo. Las reservas guardadas permanecen en este servidor.",
    secureDetail:
      "Usa la contraseña de un administrador activo; un administrador sin contraseña no puede usar esta acción.",
    move: "Desactivar Reservas y volver a arrancar",
    stop: "Parar",
    unavailable: "Esta acción de recuperación no está disponible. Waitron no se ha reiniciado.",
    notFinished: "La recuperación de Reservas no ha terminado. Waitron no se ha reiniciado.",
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
