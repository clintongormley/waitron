import type { WaitingUiLocale } from "./waiting-page.js";
const environmentCa = {
  move: "Obre la configuració",
  stop: "Atura",
  detail:
    "El servidor aparta aquestes dades i obre la configuració, on pots recuperar des d’una còpia de seguretat o tornar a configurar.",
  unsent: "El servidor no envia a l’Agència Tributària factures de les dades apartades.",
  wrong: "No s’ha pogut verificar la contrasenya de l’administrador. No s’ha mogut res.",
  unavailable: "No es poden apartar els fitxers en aquest servidor. No s’ha canviat res.",
};
export const ENVIRONMENT_RECOVERY_WORDS: Readonly<
  Record<
    WaitingUiLocale,
    {
      move: string;
      stop: string;
      unsent: string;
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
    detail:
      "El servidor aparta estes dades i obri la configuració, on pots recuperar des d’una còpia de seguretat o tornar a configurar.",
    move: "Obri la configuració",
    unavailable: "No es poden apartar els fitxers en este servidor. No s’ha canviat res.",
  },
  "en-GB": {
    unavailable: "These files cannot be moved aside on this box. Nothing was changed.",
    move: "Open setup",
    stop: "Stop",
    detail:
      "The box sets this data aside and opens setup, where you can recover from backup or set up again.",
    unsent: "The box does not send invoices to the tax agency from the data it sets aside.",
    wrong: "The administrator password could not be verified. Nothing was moved.",
  },
  "eu-ES": {
    unavailable: "Ezin dira fitxategi hauek bereizi Waitron zerbitzari honetan. Ez da ezer aldatu.",
    move: "Ireki konfigurazioa",
    stop: "Gelditu",
    detail:
      "Zerbitzariak datu hauek bereizi eta konfigurazioa irekiko du. Bertan, segurtasun-kopia batetik berreskuratu edo berriro konfiguratu ahal izango duzu.",
    unsent: "Zerbitzariak ez dio Zerga Agentziari bereizitako datuen fakturarik bidaltzen.",
    wrong: "Ezin izan da administratzailearen pasahitza egiaztatu. Ez da ezer mugitu.",
  },
  "gl-ES": {
    unavailable: "Non se poden apartar estes ficheiros neste servidor. Non se cambiou nada.",
    move: "Abre a configuración",
    stop: "Detén",
    detail:
      "O servidor aparta estes datos e abre a configuración, onde podes recuperar desde unha copia de seguridade ou configurar de novo.",
    unsent: "O servidor non envía á Axencia Tributaria facturas dos datos apartados.",
    wrong: "Non se puido verificar o contrasinal de administrador. Non se moveu nada.",
  },
  "es-ES": {
    unavailable: "Estos archivos no se pueden apartar en este servidor. No se ha cambiado nada.",
    move: "Abrir la configuración",
    stop: "Parar",
    detail:
      "El servidor aparta estos datos y abre la configuración, donde puedes recuperar desde una copia de seguridad o configurar de nuevo.",
    unsent: "El servidor no envía a la AEAT facturas de los datos apartados.",
    wrong: "No se ha podido verificar la contraseña de administrador. No se ha movido nada.",
  },
};

const restoreCa = {
  move: "Descarta aquesta recuperació",
  stop: "Atura",
  after:
    "Es perdran totes les dades d’aquest servidor. Després s’obre la configuració, on pots tornar a recuperar des d’una còpia de seguretat.",
  wrong:
    "La contrasenya no correspon a cap administrador actiu de la còpia de seguretat seleccionada.",
  unavailable: "Ara no es pot descartar aquesta recuperació.",
  notFinished: "No s’ha pogut descartar del tot aquesta recuperació. El servidor continua aturat.",
  done: "S’ha descartat la restauració. Pots tornar a restaurar o configurar el servidor.",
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
    wrong: "The password does not match an active administrator in the selected backup.",
    unavailable: "This recovery cannot be discarded now.",
    notFinished: "The recovery could not be discarded completely. The box remains stopped.",
    done: "This restore has been thrown away. You can restore again or set up this box.",
  },
  "eu-ES": {
    move: "Baztertu berreskuratze hau",
    stop: "Gelditu",
    after:
      "Waitron zerbitzari honetako datu guztiak galduko dira. Ondoren, konfigurazioa irekiko da, eta bertan berriro berreskuratu ahal izango duzu segurtasun-kopia batetik.",
    wrong: "Pasahitza ez dator bat hautatutako kopiako administratzaile aktibo batenarekin.",
    unavailable: "Orain ezin da berreskuratze hau baztertu.",
    notFinished:
      "Ezin izan da berreskuratze hau guztiz baztertu. Waitron zerbitzariak geldirik jarraitzen du.",
    done: "Leheneratze hau baztertu da. Beste kopia bat leheneratu edo Waitron zerbitzari hau konfigura dezakezu.",
  },
  "gl-ES": {
    move: "Descarta esta recuperación",
    stop: "Detén",
    after:
      "Perderanse todos os datos deste servidor. Despois ábrese a configuración, onde podes volver recuperar desde unha copia de seguridade.",
    wrong:
      "O contrasinal non corresponde a ningún administrador activo da copia de seguridade escollida.",
    unavailable: "Agora non se pode descartar esta recuperación.",
    notFinished: "Non se puido descartar esta recuperación por completo. O servidor segue detido.",
    done: "Descartouse esta restauración. Podes volver restaurar ou configurar este servidor.",
  },
  "es-ES": {
    move: "Descartar esta recuperación",
    stop: "Parar",
    after:
      "Se perderán todos los datos de este servidor. Después se abre la configuración, donde puedes volver a recuperar desde una copia de seguridad.",
    wrong: "La contraseña no coincide con la de un administrador activo de la copia seleccionada.",
    unavailable: "Ahora no se puede descartar esta recuperación.",
    notFinished:
      "No se ha podido descartar esta recuperación por completo. El servidor sigue detenido.",
    done: "Se ha descartado esta restauración. Puedes restaurar otra copia o configurar este servidor.",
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
  },
} as const;

const goBackCa = {
  move: "Torna a Preparació",
  detail: "Preparació torna com estava abans de passar a En servei.",
  pack: "El paquet de recuperació nou deixa de servir.",
  opened: "Aquest servidor ja ha obert per vendre i no pot tornar a Preparació.",
  done: "Waitron es reinicia en Preparació. Torna a carregar la pàgina d’aquí a poc.",
};
export const GO_BACK_WORDS: Readonly<Record<WaitingUiLocale, typeof goBackCa>> = {
  "ca-ES": goBackCa,
  "ca-ES-valencia": {
    ...goBackCa,
    opened: "Este servidor ja ha obert per a vendre i no pot tornar a Preparació.",
    done: "Waitron es reinicia en Preparació. Torna a carregar la pàgina d’ací a poc.",
  },
  "en-GB": {
    move: "Go back to Preparation",
    detail: "Preparation comes back as it was before going live.",
    pack: "The new recovery pack stops working.",
    opened: "This box has already opened for sales, so it cannot go back to Preparation.",
    done: "Waitron is starting again in Preparation; reload this page shortly.",
  },
  "eu-ES": {
    move: "Itzuli Prestaketara",
    detail: "Prestaketa «Zerbitzuan» modura pasatu aurretik zegoen bezala itzuliko da.",
    pack: "Berreskuratze-pakete berriak ez du gehiago balioko.",
    opened: "Waitron zerbitzari hau saltzeko ireki da dagoeneko, eta ezin da Prestaketara itzuli.",
    done: "Waitron Prestaketa moduan berrabiarazten ari da. Kargatu berriro orri hau une baten barruan.",
  },
  "gl-ES": {
    move: "Volve a Preparación",
    detail: "Preparación volve como estaba antes de pasar a En servizo.",
    pack: "O novo paquete de recuperación deixa de servir.",
    opened: "Este servidor xa abriu para vender e non pode volver a Preparación.",
    done: "Waitron estase a iniciar de novo en Preparación. Volve cargar a páxina nuns intres.",
  },
  "es-ES": {
    move: "Volver a Preparación",
    detail: "Preparación vuelve como estaba antes de pasar a En vivo.",
    pack: "El paquete de recuperación nuevo deja de servir.",
    opened: "Este servidor ya ha abierto para vender y no puede volver a Preparación.",
    done: "Waitron está arrancando de nuevo en Preparación; recarga esta página en unos instantes.",
  },
};
