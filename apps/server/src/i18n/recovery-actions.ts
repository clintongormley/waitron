import type { WaitingUiLocale } from "./waiting-page.js";
const environmentCa = {
  move: "Torna a començar",
  stop: "Atura",
  stopped: "No s’ha canviat res.",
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
    stopped: "Nothing was changed.",
    detail:
      "Move this venue's files aside, unchanged. The box then starts first setup, where you can start fresh or choose another backup.",
    wrong: "The administrator password could not be verified. Nothing was moved.",
  },
  "eu-ES": {
    unavailable: "Ezin dira fitxategi hauek bereizi Waitron zerbitzari honetan. Ez da ezer aldatu.",
    move: "Hasi berriro",
    stop: "Gelditu",
    stopped: "Ez da ezer aldatu.",
    detail:
      "Bereizi lokal honetako fitxategiak aldatu gabe. Waitron zerbitzariak hasierako konfigurazioa abiaraziko du. Bertan hutsetik hasi edo beste segurtasun-kopia bat aukeratu ahal izango duzu.",
    wrong: "Ezin izan da administratzailearen pasahitza egiaztatu. Ez da ezer mugitu.",
  },
  "gl-ES": {
    unavailable: "Non se poden apartar estes ficheiros neste servidor. Non se cambiou nada.",
    move: "Comeza de novo",
    stop: "Detén",
    stopped: "Non se cambiou nada.",
    detail:
      "Aparta os ficheiros deste local sen modificalos. O servidor inicia a configuración inicial, na que podes comezar de cero ou escoller outra copia de seguridade.",
    wrong: "Non se puido verificar o contrasinal de administrador. Non se moveu nada.",
  },
  "es-ES": {
    unavailable: "Estos archivos no se pueden apartar en este servidor. No se ha cambiado nada.",
    move: "Empezar de nuevo",
    stop: "Parar",
    stopped: "No se ha cambiado nada.",
    detail:
      "Apartar los archivos de este local, sin cambios. El servidor empieza la configuración inicial, donde puedes empezar de cero o elegir otra copia de seguridad.",
    wrong: "No se ha podido verificar la contraseña de administrador. No se ha movido nada.",
  },
};

const restoreCa = {
  move: "Descarta aquesta recuperació",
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
    move: "Descarta esta recuperació",
    after:
      "Si descartes esta restauració, s’elimina la base de dades de destinació, inclosa qualsevol base de dades anterior que s’haja tornat a col·locar després d’un intent fallit. No es recuperen les dades anteriors. Pots tornar a restaurar o configurar el servidor.",
    unavailable: "Ara no es pot descartar esta restauració.",
    notFinished: "No s’ha pogut descartar del tot la restauració. El servidor continua parat.",
  },
  "en-GB": {
    move: "Discard this recovery",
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
  "eu-ES": {
    move: "Baztertu berreskuratze hau",
    stop: "Gelditu",
    before:
      "Oraindik ez da kopiatzen hasi. Leheneratze hau baztertuz gero, Waitron zerbitzari honetan dagoen datu-basea mantenduko da.",
    after:
      "Leheneratze hau baztertuz gero, helburuko datu-basea ezabatuko da, baita huts egindako saiakera baten ondoren bere lekura itzulitako aurreko datu-basea ere. Ez dira aurreko datuak berreskuratuko. Beste kopia bat leheneratu edo Waitron zerbitzari hau konfiguratu ahal izango duzu.",
    wrong: "Pasahitza ez dator bat hautatutako kopiako administratzaile aktibo batenarekin.",
    unavailable: "Orain ezin da leheneratze hau baztertu.",
    notFinished:
      "Ezin izan da leheneratzea guztiz baztertu. Waitron zerbitzariak geldirik jarraitzen du.",
    done: "Leheneratze hau baztertu da. Beste kopia bat leheneratu edo Waitron zerbitzari hau konfigura dezakezu.",
    stopped: "Ez da ezer aldatu. Leheneratze hau egiteke dago oraindik.",
  },
  "gl-ES": {
    move: "Descarta esta recuperación",
    stop: "Detén",
    before:
      "Esta restauración aínda non comezou a copiar. Se a descartas, consérvase a base de datos que xa está neste servidor.",
    after:
      "Se descartas esta restauración, elimínase a base de datos de destino, incluída calquera base de datos anterior que se volvese colocar tras un intento fallido. Non se recuperan os datos anteriores. Podes volver restaurar ou configurar este servidor.",
    wrong:
      "O contrasinal non corresponde a ningún administrador activo da copia de seguridade escollida.",
    unavailable: "Agora non se pode descartar esta restauración.",
    notFinished: "Non se puido descartar a restauración por completo. O servidor segue detido.",
    done: "Descartouse esta restauración. Podes volver restaurar ou configurar este servidor.",
    stopped: "Non se cambiou nada. Esta restauración segue pendente.",
  },
  "es-ES": {
    move: "Descartar esta recuperación",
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
  done: "Reserves està desactivat. Waitron es reinicia. Torna a carregar la pàgina d’aquí a poc.",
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
    done: "Reserves està desactivat. Waitron es reinicia. Torna a carregar la pàgina d’ací a poc.",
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
  "eu-ES": {
    detail:
      "Erreserbak desaktibatu eta Waitron berriro abiarazten saia zaitezke. Gordetako erreserbek Waitron zerbitzari honetan jarraituko dute.",
    secureDetail:
      "Erabili administratzaile aktibo baten pasahitza. Pasahitzik gabeko administratzaile batek ezin du ekintza hau egin.",
    move: "Desaktibatu Erreserbak eta berrabiarazi",
    stop: "Gelditu",
    wrong: "Pasahitz hori ez da administratzaile aktibo batena.",
    unavailable: "Berreskuratzeko ekintza hau ez dago erabilgarri. Waitron ez da berrabiarazi.",
    notFinished: "Erreserbak berreskuratzeko prozesua ez da amaitu. Waitron ez da berrabiarazi.",
    done: "«Erreserbak» modulua desaktibatuta dago. Waitron berrabiarazten ari da. Kargatu berriro orri hau une baten barruan.",
    stopped: "Ez da ezer aldatu. «Erreserbak» modulua lehen bezala dago.",
  },
  "gl-ES": {
    detail:
      "Podes desactivar Reservas e tentar iniciar Waitron de novo. As reservas gardadas consérvanse neste servidor.",
    secureDetail:
      "Cómpre o contrasinal dun administrador activo. Un administrador sen contrasinal non pode usar esta acción.",
    move: "Desactiva Reservas e volve iniciar",
    stop: "Detén",
    wrong: "O contrasinal non pertence a ningún administrador activo.",
    unavailable: "Esta acción de recuperación non está dispoñible. Waitron non se reiniciou.",
    notFinished: "A recuperación de Reservas non rematou. Waitron non se reiniciou.",
    done: "Reservas está desactivado. Waitron estase a iniciar de novo. Volve cargar a páxina nuns intres.",
    stopped: "Non se cambiou nada. Reservas segue como estaba.",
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

const goBackCa = {
  move: "Torna a Preparació",
  detail: "Preparació torna com estava abans de passar a En servei.",
  pack: "El paquet de recuperació nou deixa de servir.",
  opened: "El servidor ja ha obert per vendre.",
  done: "Waitron es reinicia en Preparació. Torna a carregar la pàgina d’aquí a poc.",
};
export const GO_BACK_WORDS: Readonly<Record<WaitingUiLocale, typeof goBackCa>> = {
  "ca-ES": goBackCa,
  "ca-ES-valencia": {
    ...goBackCa,
    opened: "El servidor ja ha obert per a vendre.",
    done: "Waitron es reinicia en Preparació. Torna a carregar la pàgina d’ací a poc.",
  },
  "en-GB": {
    move: "Go back to Preparation",
    detail: "Preparation comes back as it was before going live.",
    pack: "The new recovery pack stops working.",
    opened: "This box has already opened for sales.",
    done: "Waitron is starting again in Preparation; reload this page shortly.",
  },
  "eu-ES": {
    move: "Itzuli Prestaketara",
    detail: "Prestaketa «Zerbitzuan» modura pasatu aurretik zegoen bezala itzuliko da.",
    pack: "Berreskuratze-pakete berriak ez du gehiago balioko.",
    opened: "Waitron zerbitzari hau saltzeko ireki da dagoeneko.",
    done: "Waitron Prestaketa moduan berrabiarazten ari da. Kargatu berriro orri hau une baten barruan.",
  },
  "gl-ES": {
    move: "Volve a Preparación",
    detail: "Preparación volve como estaba antes de pasar a En servizo.",
    pack: "O novo paquete de recuperación deixa de servir.",
    opened: "Este servidor xa abriu para vender.",
    done: "Waitron estase a iniciar de novo en Preparación. Volve cargar a páxina nuns intres.",
  },
  "es-ES": {
    move: "Volver a Preparación",
    detail: "Preparación vuelve como estaba antes de pasar a En vivo.",
    pack: "El paquete de recuperación nuevo deja de servir.",
    opened: "Este servidor ya ha abierto para vender.",
    done: "Waitron está arrancando de nuevo en Preparación; recarga esta página en unos instantes.",
  },
};
