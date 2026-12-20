import type { WaitingUiLocale } from "./waiting-page.js";
const environmentCa = {
  move: "Torna a començar",
  stop: "Atura",
  stopped: "No s’ha canviat res. Pots corregir la configuració de l’amfitrió i tornar-ho a provar.",
  detail:
    "Aparta els fitxers del local sense modificar-los. El servidor inicia la configuració inicial, on pots començar de zero o triar una altra còpia de seguretat.",
  wrong: "No s’ha pogut verificar la contrasenya de l’administrador. No s’ha mogut res.",
  unavailable: "No es poden apartar els fitxers en aquest servidor. No s’ha canviat res.",
};
export const ENVIRONMENT_RECOVERY_WORDS: Readonly<
  Record<
    WaitingUiLocale,
    {
      move: string;
      stop: string;
      stopped: string;
      detail: string;
      wrong: string;
      unavailable: string;
    }
  >
> = {
  "ca-ES": environmentCa,
  "ca-ES-valencia": {
    ...environmentCa,
    stop: "Para",
    unavailable: "No es poden apartar els fitxers en este servidor. No s’ha canviat res.",
  },
  "en-GB": {
    unavailable: "These files cannot be moved aside on this box. Nothing was changed.",
    move: "Start again",
    stop: "Stop",
    stopped: "Nothing was changed. You can correct the host settings and retry.",
    detail:
      "Move this venue's files aside, unchanged. The box then starts first setup, where you can start fresh or choose another backup.",
    wrong: "The administrator password could not be verified. Nothing was moved.",
  },
  "es-ES": {
    unavailable: "Estos archivos no se pueden apartar en este servidor. No se ha cambiado nada.",
    move: "Empezar de nuevo",
    stop: "Parar",
    stopped: "No se ha cambiado nada. Puedes corregir la configuración del servidor y reintentar.",
    detail:
      "Apartar los archivos de este local, sin cambios. El servidor empieza la configuración inicial, donde puedes empezar de cero o elegir otra copia de seguridad.",
    wrong: "No se ha podido verificar la contraseña de administrador. No se ha movido nada.",
  },
};

const restoreCa = {
  move: "Descarta aquesta restauració",
  stop: "Atura",
  before:
    "La restauració encara no ha començat a copiar dades. Si la descartes, es conserva la base de dades que ja hi ha al servidor.",
  after:
    "Si descartes aquesta restauració, s’elimina la base de dades de destinació, inclosa qualsevol base de dades anterior que s’hagi tornat a col·locar després d’un intent fallit. No es recuperen les dades anteriors. Pots tornar a restaurar o configurar el servidor.",
  wrong:
    "La contrasenya no correspon a cap administrador actiu de la còpia de seguretat seleccionada.",
  unavailable: "Ara no es pot descartar aquesta restauració.",
  notFinished: "No s’ha pogut descartar del tot la restauració. El servidor continua aturat.",
  done: "S’ha descartat la restauració. Pots tornar a restaurar o configurar el servidor.",
  stopped: "No s’ha canviat res. La restauració continua pendent.",
};
export const RESTORE_DISCARD_WORDS = {
  "ca-ES": restoreCa,
  "ca-ES-valencia": {
    ...restoreCa,
    stop: "Para",
    move: "Descarta esta restauració",
    after:
      "Si descartes esta restauració, s’elimina la base de dades de destinació, inclosa qualsevol base de dades anterior que s’haja tornat a col·locar després d’un intent fallit. No es recuperen les dades anteriors. Pots tornar a restaurar o configurar el servidor.",
    unavailable: "Ara no es pot descartar esta restauració.",
    notFinished: "No s’ha pogut descartar del tot la restauració. El servidor continua parat.",
  },
  "en-GB": {
    move: "Throw this restore away",
    stop: "Stop",
    before:
      "This restore has not begun copying. Throwing it away keeps the database already on this box.",
    after:
      "Throwing this restore away removes the destination database, including any previous database put back after a failed attempt. It does not recover the old data. You can restore again or set up this box.",
    wrong: "The password does not match an active administrator in the selected backup.",
    unavailable: "This restore cannot be thrown away now.",
    notFinished: "The restore could not be thrown away completely. The box remains stopped.",
    done: "This restore has been thrown away. You can restore again or set up this box.",
    stopped: "Nothing changed. This restore is still waiting.",
  },
  "es-ES": {
    move: "Descartar esta restauración",
    stop: "Parar",
    before:
      "La copia de esta restauración aún no ha comenzado. Descartarla conserva la base de datos que ya está en este servidor.",
    after:
      "Descartar esta restauración elimina la base de datos de destino, incluida cualquier base de datos anterior que se haya devuelto tras un intento fallido. No recupera los datos anteriores. Puedes restaurar otra copia o configurar este servidor.",
    wrong: "La contraseña no coincide con la de un administrador activo de la copia seleccionada.",
    unavailable: "Ahora no se puede descartar esta restauración.",
    notFinished:
      "No se ha podido descartar por completo la restauración. El servidor sigue detenido.",
    done: "Se ha descartado esta restauración. Puedes restaurar otra copia o configurar este servidor.",
    stopped: "Nada ha cambiado. Esta restauración sigue pendiente.",
  },
} as const;

const bookingsCa = {
  detail:
    "Pots desactivar Reserves i tornar a provar d’iniciar Waitron. Les reserves desades es conserven al servidor.",
  secureDetail:
    "Cal la contrasenya d’un administrador actiu. Un administrador sense contrasenya no pot fer servir aquesta acció.",
  move: "Desactiva Reserves i torna a iniciar",
  stop: "Atura",
  wrong: "La contrasenya no correspon a cap administrador actiu.",
  unavailable: "Aquesta acció de recuperació no està disponible. Waitron no s’ha reiniciat.",
  notFinished: "La recuperació de Reserves no ha acabat. Waitron no s’ha reiniciat.",
  done: "El mòdul de reserves està desactivat. Waitron es reinicia. Torna a carregar la pàgina d’aquí a poc.",
  stopped: "No s’ha canviat res. Reserves continua com abans.",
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
    done: "El mòdul de reserves està desactivat. Waitron es reinicia. Torna a carregar la pàgina d’ací a poc.",
  },
  "en-GB": {
    detail:
      "You can switch Bookings off and try starting Waitron again. Saved bookings stay on this box.",
    secureDetail:
      "Use an active administrator's password; an administrator without a password cannot use this action.",
    move: "Switch Bookings off and start again",
    stop: "Stop",
    wrong: "That password does not belong to an active administrator.",
    unavailable: "This recovery action is not available. Waitron has not restarted.",
    notFinished: "Bookings recovery did not finish. Waitron has not restarted.",
    done: "Bookings is off. Waitron is starting again; reload this page shortly.",
    stopped: "Nothing was changed. Bookings stays as it was.",
  },
  "es-ES": {
    detail:
      "Puedes desactivar Reservas e intentar arrancar Waitron de nuevo. Las reservas guardadas permanecen en este servidor.",
    secureDetail:
      "Usa la contraseña de un administrador activo; un administrador sin contraseña no puede usar esta acción.",
    move: "Desactivar Reservas y volver a arrancar",
    stop: "Parar",
    wrong: "Esa contraseña no pertenece a un administrador activo.",
    unavailable: "Esta acción de recuperación no está disponible. Waitron no se ha reiniciado.",
    notFinished: "La recuperación de Reservas no ha terminado. Waitron no se ha reiniciado.",
    done: "Reservas está desactivado. Waitron está arrancando de nuevo; recarga esta página en unos instantes.",
    stopped: "No se ha cambiado nada. Reservas sigue como estaba.",
  },
} as const;
