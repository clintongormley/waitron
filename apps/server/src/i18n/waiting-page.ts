import type { SupportedLocale } from "@waitron/shared";

export type WaitingUiLocale = SupportedLocale | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES";

const catalanBucketWait = {
  title: "S’està esperant la ubicació de la còpia de seguretat",
  body: "Aquest servidor està comprovant la còpia de seguretat abans de fer vendes o enviar registres a Hisenda. La comprovació pot trigar fins a un minut.",
};

export const BUCKET_WAIT_WORDS = {
  "en-GB": {
    title: "Waiting for your backup location",
    body: "This box is checking its backup before taking sales or sending records to the tax agency. The check can take up to a minute.",
  },
  "eu-ES": {
    title: "Segurtasun-kopiaren kokalekuaren zain",
    body: "Waitron zerbitzari hau segurtasun-kopia egiaztatzen ari da, salmentak erregistratu edo Zerga Agentziari erregistroak bidali aurretik. Minutu bat ere behar izan dezake.",
  },
  "gl-ES": {
    title: "Agardando pola localización das copias de seguridade",
    body: "Este servidor está a comprobar a copia de seguridade antes de aceptar vendas ou enviar rexistros á Axencia Tributaria. A comprobación pode tardar ata un minuto.",
  },
  "es-ES": {
    title: "Esperando a la ubicación de la copia de seguridad",
    body: "Este servidor está comprobando su copia de seguridad antes de hacer ventas o enviar registros a Hacienda. La comprobación puede tardar hasta un minuto.",
  },
  "ca-ES": catalanBucketWait,
  "ca-ES-valencia": {
    ...catalanBucketWait,
    body: "Este servidor està comprovant la còpia de seguretat abans de fer vendes o enviar registres a Hisenda. La comprovació pot tardar fins a un minut.",
  },
} satisfies Record<WaitingUiLocale, { title: string; body: string }>;

const catalanShutdownWait = {
  title: "Aquest servidor està aturat",
  body: "Un administrador ha apagat aquest servidor. Inicia la sessió per continuar venent aquí o per mantenir-lo aturat. Si un altre servidor ha pres el relleu, mantenir aquest apagat permet conservar juntes les vendes i els registres de facturació.",
  carry: "Continua venent en aquest servidor",
  keep: "Mantén-lo aturat",
  kept: "Aquest servidor continuarà aturat.",
};

export const SHUTDOWN_WAIT_WORDS = {
  "en-GB": {
    title: "This box is stopped",
    body: "An administrator shut down this box. Sign in to carry on selling here or keep this box stopped. If another box took over, keep this one stopped so sales and tax records stay together.",
    carry: "Carry on selling on this box",
    keep: "Keep it stopped",
    kept: "This box will stay stopped.",
  },
  "eu-ES": {
    title: "Waitron zerbitzari hau geldituta dago",
    body: "Administratzaile batek Waitron zerbitzari hau itzali du. Hasi saioa hemen saltzen jarraitzeko edo zerbitzaria geldituta uzteko. Beste zerbitzari batek haren lekua hartu badu, utzi hau geldituta, salmentak eta zerga-erregistroak batera egon daitezen.",
    carry: "Jarraitu Waitron zerbitzari honetan saltzen",
    keep: "Utzi geldituta",
    kept: "Waitron zerbitzari hau geldituta geratuko da.",
  },
  "gl-ES": {
    title: "Este servidor está detido",
    body: "Un administrador apagou este servidor. Inicia sesión para seguir vendendo aquí ou mantelo detido. Se outro servidor tomou o relevo, mantén este detido para conservar xuntas as vendas e os rexistros fiscais.",
    carry: "Segue vendendo neste servidor",
    keep: "Manteno detido",
    kept: "Este servidor seguirá detido.",
  },
  "es-ES": {
    title: "Este servidor está detenido",
    body: "Un administrador apagó este servidor. Inicia sesión para seguir vendiendo aquí o mantenerlo detenido. Si otro servidor tomó el relevo, mantén este detenido para conservar juntas las ventas y los registros fiscales.",
    carry: "Seguir vendiendo en este servidor",
    keep: "Mantenerlo detenido",
    kept: "Este servidor seguirá detenido.",
  },
  "ca-ES": catalanShutdownWait,
  "ca-ES-valencia": {
    ...catalanShutdownWait,
    title: "Este servidor està parat",
    body: "Un administrador ha apagat este servidor. Inicia la sessió per a continuar venent ací o per a mantindre’l parat. Si un altre servidor ha pres el relleu, mantindre este apagat permet conservar juntes les vendes i els registres de facturació.",
    carry: "Continua venent en este servidor",
    keep: "Mantín-lo parat",
    kept: "Este servidor continuarà parat.",
  },
} satisfies Record<
  WaitingUiLocale,
  { title: string; body: string; carry: string; keep: string; kept: string }
>;

/** The words of the page's "Carry on as the main box" form and its answers. */
export interface CarryOnWords {
  heading: string;
  bucketMain: string;
  openMain: string;
  intro: readonly [string, string];
  email: string;
  password: string;
  totp: string;
  recoveryCode: string;
  switchedOff: readonly [string, string];
  noOtherRecovery: string;
  action: string;
  emailMissing: string;
  passwordMissing: string;
  totpMissing: string;
  statementMissing: string;
  signInRefused: string;
  totpRequired: string;
  notPermitted: string;
  throttled: (minutes: number) => string;
  insecure: string;
  /** In place of the form when it could not be drawn. */
  unavailable: string;
  failed: string;
  knownHandover: readonly [string, string];
  back: string;
  knownTitle: string;
  restartingTitle: string;
  restarting: string;
  /** A stepdown or a shutdown began after the decision was recorded. */
  restartingAfterRecord: string;
  peerAnsweredTitle: string;
  peerAnswered: string;
  carriedOnTitle: string;
  carriedOnBody: string;
}

interface WaitingPageWords {
  title: readonly [string, string];
  body: readonly [string, string];
  otherBox: string;
  carryOn: CarryOnWords;
}

const catalanCarryOn: CarryOnWords = {
  heading: "Continua com a servidor principal",
  bucketMain:
    "Un altre servidor ha publicat una còpia de seguretat signada més recent d’aquest local. Aquest servidor no pot continuar com a servidor principal.",
  openMain: "Obre l’altre servidor",
  intro: [
    "Només si ",
    " està apagat. Aquest servidor torna a fer vendes, però s’atura si la còpia de seguretat confirma que un altre servidor ha pres el relleu. Ho torna a preguntar quan es reinicia.",
  ],
  email: "Correu electrònic",
  password: "Contrasenya",
  totp: "Codi de l’autenticador",
  recoveryCode: "O un dels teus codis de recuperació",
  switchedOff: ["", " està apagat"],
  noOtherRecovery:
    "Ara mateix ningú no està restaurant el local des d’una còpia de seguretat ni passant-lo a un altre servidor",
  action: "Continua com a servidor principal",
  emailMissing: "Falta el correu electrònic.",
  passwordMissing: "Falta la contrasenya.",
  totpMissing: "Falta el codi de l’autenticador o un codi de recuperació.",
  statementMissing: "Falta confirmar aquesta declaració.",
  signInRefused:
    "El correu electrònic i la contrasenya no coincideixen amb cap compte d’aquest servidor. No s’ha canviat res.",
  totpRequired: "Falta el codi de l’autenticador o un codi de recuperació.",
  notPermitted: "El teu rol no permet triar quin servidor porta el local. No s’ha canviat res.",
  throttled: (minutes) =>
    `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’aquí a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
  insecure: "No es pot continuar com a servidor principal amb una connexió HTTP.",
  unavailable: "No s’ha pogut mostrar el formulari per continuar com a servidor principal.",
  failed: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  knownHandover: [
    "Aquest servidor ja ha traspassat el local a ",
    ". No pot continuar com a servidor principal.",
  ],
  back: "Torna a l’estat d’aquest servidor",
  knownTitle: "Aquest servidor ja ha traspassat el local",
  restartingTitle: "Aquest servidor s’està reiniciant",
  restarting:
    "Aquest servidor no ha continuat perquè un altre servidor ha pres el relleu o perquè s’està apagant. No s’ha registrat res.",
  restartingAfterRecord:
    "S’ha registrat la teva decisió, però aquest servidor no ha continuat perquè un altre servidor ha pres el relleu o perquè s’està apagant.",
  peerAnsweredTitle: "L’altre servidor ha respost",
  peerAnswered:
    "Ha respost abans que continuessis. Aquest servidor s’inicia amb normalitat i no s’ha registrat res. La pàgina es torna a carregar d’aquí a uns segons.",
  carriedOnTitle: "Aquest servidor continua com a servidor principal",
  carriedOnBody: "Torna a fer vendes. La pàgina es torna a carregar d’aquí a uns segons.",
};

const catalanWaiting: WaitingPageWords = {
  title: ["Aquest servidor està esperant ", ""],
  body: [
    "No farà vendes ni enviarà registres a Hisenda fins que sàpiga si ",
    " ha pres el relleu. Ho torna a comprovar cada 15 segons.",
  ],
  otherBox: "l’altre servidor",
  carryOn: catalanCarryOn,
};

/** The words of the page a box serves while it waits for its peers (`../waiting-page.ts`). */
export const WAITING_PAGE_WORDS: Readonly<Record<WaitingUiLocale, WaitingPageWords>> = {
  "en-GB": {
    title: ["This box is waiting for ", ""],
    body: [
      "It will not take sales or send anything to the tax agency until it knows whether ",
      " has taken over. It checks again every 15 seconds.",
    ],
    otherBox: "the other box",
    carryOn: {
      heading: "Carry on as the main box",
      bucketMain:
        "Another box has published a newer signed backup for this venue. This box cannot carry on as the main box.",
      openMain: "Open the other box",
      intro: [
        "Only if ",
        " is switched off. This box starts taking sales again, but stops if its backup confirms that another box has taken over. It asks the other box again at its next restart.",
      ],
      email: "Email",
      password: "Password",
      totp: "Authenticator code",
      recoveryCode: "Or one of your recovery codes",
      switchedOff: ["", " is switched off"],
      noOtherRecovery:
        "Nobody is restoring this venue from a backup or switching it to another box right now",
      action: "Carry on as the main box",
      emailMissing: "Email is missing.",
      passwordMissing: "Password is missing.",
      totpMissing: "An authenticator code or recovery code is required.",
      statementMissing: "This statement has not been confirmed.",
      signInRefused:
        "That email and password do not match an account on this box. Nothing was changed.",
      totpRequired: "An authenticator code or recovery code is required.",
      notPermitted:
        "Your role does not let you choose which box runs the venue. Nothing was changed.",
      throttled: (minutes) =>
        `Too many incorrect attempts. The lockout ends in ${minutes === 1 ? "a minute" : `${minutes} minutes`}. Nothing was changed.`,
      insecure: "This box cannot carry on as the main box over HTTP.",
      unavailable: "The form to carry on as the main box could not be shown.",
      failed: "Request unsuccessful, please try again.",
      knownHandover: [
        "This box has already handed over to ",
        ". It cannot carry on as the main box.",
      ],
      back: "Back to this box's status",
      knownTitle: "This box has already handed over",
      restartingTitle: "This box is restarting",
      restarting:
        "Another box has taken over, or this box is shutting down, so it did not carry on. Nothing was recorded.",
      restartingAfterRecord:
        "Your decision was recorded, but another box has taken over, or this box is shutting down, so it did not carry on.",
      peerAnsweredTitle: "The other box answered",
      peerAnswered:
        "It answered before you carried on, so this box is starting normally. Nothing was recorded. This page reloads in a few seconds.",
      carriedOnTitle: "This box is carrying on as the main box",
      carriedOnBody: "It is starting to take sales again. This page reloads in a few seconds.",
    },
  },
  "eu-ES": {
    title: ["Waitron zerbitzari hau beste honen zain dago: ", ""],
    body: [
      "Ez du salmentarik erregistratuko eta ez dio ezer bidaliko Zerga Agentziari, honako honek lekukoa hartu duen jakin arte: ",
      ". 15 segundoan behin egiaztatzen du.",
    ],
    otherBox: "beste Waitron zerbitzaria",
    carryOn: {
      heading: "Jarraitu Waitron zerbitzari nagusi gisa",
      bucketMain:
        "Beste Waitron zerbitzari batek lokal honen segurtasun-kopia sinatu berriago bat argitaratu du. Zerbitzari honek ezin du zerbitzari nagusi gisa jarraitu.",
      openMain: "Ireki beste Waitron zerbitzaria",
      intro: [
        "Beste Waitron zerbitzaria itzalita badago soilik: ",
        ". Zerbitzari honek berriro erregistratuko ditu salmentak, baina gelditu egingo da segurtasun-kopiak beste zerbitzari batek lekukoa hartu duela berresten badu. Berrabiarazten den hurrengoan berriro galdetuko dio beste zerbitzariari.",
      ],
      email: "Helbide elektronikoa",
      password: "Pasahitza",
      totp: "Autentifikazio-aplikazioaren kodea",
      recoveryCode: "Edo berreskuratze-kodeetako bat",
      switchedOff: ["", " itzalita dago"],
      noOtherRecovery:
        "Une honetan inor ez da lokal hau segurtasun-kopia batetik leheneratzen edo beste Waitron zerbitzari batera aldatzen ari",
      action: "Jarraitu Waitron zerbitzari nagusi gisa",
      emailMissing: "Helbide elektronikoa falta da.",
      passwordMissing: "Pasahitza falta da.",
      totpMissing: "Autentifikazio-aplikazioaren kodea edo berreskuratze-kodea behar da.",
      statementMissing: "Ez da adierazpen hau berretsi.",
      signInRefused:
        "Helbide elektroniko eta pasahitz horiek ez datoz bat Waitron zerbitzari honetako ezein konturekin. Ez da ezer aldatu.",
      totpRequired: "Autentifikazio-aplikazioaren kodea edo berreskuratze-kodea behar da.",
      notPermitted:
        "Zure rolak ez dizu uzten lokala zein Waitron zerbitzarik kudeatuko duen aukeratzen. Ez da ezer aldatu.",
      throttled: (minutes) =>
        `Okerreko saiakera gehiegi. Blokeoa ${minutes === 1 ? "minutu baten" : `${minutes} minuturen`} buruan amaituko da. Ez da ezer aldatu.`,
      insecure: "Waitron zerbitzari honek ezin du HTTP bidez zerbitzari nagusi gisa jarraitu.",
      unavailable: "Ezin izan da Waitron zerbitzari nagusi gisa jarraitzeko inprimakia erakutsi.",
      failed: "Eragiketak huts egin du, saiatu berriro.",
      knownHandover: [
        "Waitron zerbitzari honek dagoeneko eskualdatu dio lokala beste honi: ",
        ". Ezin du zerbitzari nagusi gisa jarraitu.",
      ],
      back: "Itzuli Waitron zerbitzari honen egoerara",
      knownTitle: "Waitron zerbitzari honek dagoeneko eskualdatu du lokala",
      restartingTitle: "Waitron zerbitzaria berrabiarazten ari da",
      restarting:
        "Beste Waitron zerbitzari batek lekukoa hartu du edo hau itzaltzen ari da. Horregatik, ez du jarraitu. Ez da ezer erregistratu.",
      restartingAfterRecord:
        "Zure erabakia erregistratu da, baina beste Waitron zerbitzari batek lekukoa hartu du edo hau itzaltzen ari da. Horregatik, ez du jarraitu.",
      peerAnsweredTitle: "Beste Waitron zerbitzariak erantzun du",
      peerAnswered:
        "Jarraitu aurretik erantzun du. Beraz, Waitron zerbitzari hau normaltasunez abiarazten ari da. Ez da ezer erregistratu. Orria segundo gutxi barru kargatuko da berriro.",
      carriedOnTitle: "Waitron zerbitzari honek zerbitzari nagusi gisa jarraituko du",
      carriedOnBody:
        "Salmentak berriro erregistratzen hasi da. Orria segundo gutxi barru kargatuko da berriro.",
    },
  },
  "gl-ES": {
    title: ["Este servidor está a agardar por ", ""],
    body: [
      "Non aceptará vendas nin enviará nada á Axencia Tributaria ata saber se ",
      " tomou o relevo. Vólveo comprobar cada 15 segundos.",
    ],
    otherBox: "o outro servidor",
    carryOn: {
      heading: "Continúa como servidor principal",
      bucketMain:
        "Outro servidor publicou unha copia de seguridade asinada máis recente para este local. Este servidor non pode continuar como servidor principal.",
      openMain: "Abre o outro servidor",
      intro: [
        "Só se ",
        " está apagado. Este servidor volve aceptar vendas, pero detense se a copia de seguridade confirma que outro servidor tomou o relevo. A próxima vez que se reinicie volverá preguntarlle ao outro servidor.",
      ],
      email: "Correo electrónico",
      password: "Contrasinal",
      totp: "Código do autenticador",
      recoveryCode: "Ou un dos teus códigos de recuperación",
      switchedOff: ["", " está apagado"],
      noOtherRecovery:
        "Neste momento ninguén está a restaurar este local desde unha copia de seguridade nin a trasladalo a outro servidor",
      action: "Continúa como servidor principal",
      emailMissing: "Falta o correo electrónico.",
      passwordMissing: "Falta o contrasinal.",
      totpMissing: "Cómpre un código do autenticador ou de recuperación.",
      statementMissing: "Non se confirmou esta declaración.",
      signInRefused:
        "O correo electrónico e o contrasinal non coinciden con ningunha conta deste servidor. Non se cambiou nada.",
      totpRequired: "Cómpre un código do autenticador ou de recuperación.",
      notPermitted:
        "O teu rol non che permite escoller que servidor xestiona o local. Non se cambiou nada.",
      throttled: (minutes) =>
        "Demasiados intentos incorrectos. O bloqueo remata dentro " +
        (minutes === 1 ? "dun minuto" : "de " + minutes + " minutos") +
        ". Non se cambiou nada.",
      insecure: "Este servidor non pode continuar como servidor principal por HTTP.",
      unavailable: "Non se puido amosar o formulario para continuar como servidor principal.",
      failed: "Non se puido completar a solicitude. Téntao de novo.",
      knownHandover: [
        "Este servidor xa lle traspasou o local a ",
        ". Non pode continuar como servidor principal.",
      ],
      back: "Volve ao estado deste servidor",
      knownTitle: "Este servidor xa traspasou o local",
      restartingTitle: "Este servidor estase a reiniciar",
      restarting:
        "Outro servidor tomou o relevo ou este servidor estase a apagar, polo que non continuou. Non se rexistrou nada.",
      restartingAfterRecord:
        "Rexistrouse a túa decisión, pero outro servidor tomou o relevo ou este servidor estase a apagar, polo que non continuou.",
      peerAnsweredTitle: "O outro servidor respondeu",
      peerAnswered:
        "Respondeu antes de que continuases, polo que este servidor se está a iniciar con normalidade. Non se rexistrou nada. A páxina volverá cargarse nuns segundos.",
      carriedOnTitle: "Este servidor continúa como servidor principal",
      carriedOnBody: "Está a aceptar vendas de novo. A páxina volverá cargarse nuns segundos.",
    },
  },
  "es-ES": {
    title: ["Este servidor está esperando a ", ""],
    body: [
      "No hará ventas ni enviará nada a Hacienda hasta saber si ",
      " ha pasado a llevar el local. Vuelve a comprobarlo cada 15 segundos.",
    ],
    otherBox: "otro servidor",
    carryOn: {
      heading: "Seguir como servidor principal",
      bucketMain:
        "Otro servidor ha publicado una copia de seguridad firmada más reciente para este local. Este servidor no puede seguir como principal.",
      openMain: "Abrir el otro servidor",
      intro: [
        "Solo si ",
        " está apagado. Este servidor vuelve a aceptar ventas, pero se detiene si la copia de seguridad confirma que otro servidor ha pasado a llevar el local. Vuelve a preguntar al reiniciarse.",
      ],
      email: "Correo electrónico",
      password: "Contraseña",
      totp: "Código del autenticador",
      recoveryCode: "O uno de tus códigos de recuperación",
      switchedOff: ["", " está apagado"],
      noOtherRecovery:
        "Nadie está restaurando este local desde una copia de seguridad ni pasándolo a otro servidor en este momento",
      action: "Seguir como servidor principal",
      emailMissing: "Falta el correo electrónico.",
      passwordMissing: "Falta la contraseña.",
      totpMissing: "Se requiere un código del autenticador o un código de recuperación.",
      statementMissing: "No se ha confirmado esta declaración.",
      signInRefused:
        "Ese correo electrónico y esa contraseña no coinciden con ninguna cuenta de este servidor. No se ha cambiado nada.",
      totpRequired: "Se requiere un código del autenticador o un código de recuperación.",
      notPermitted:
        "Tu función no te permite elegir qué servidor lleva el local. No se ha cambiado nada.",
      throttled: (minutes) =>
        `Demasiados intentos incorrectos. El bloqueo termina en ${minutes === 1 ? "un minuto" : `${minutes} minutos`}. No se ha cambiado nada.`,
      insecure: "Este servidor no puede seguir como servidor principal por HTTP.",
      unavailable: "No se ha podido mostrar el formulario para seguir como servidor principal.",
      failed: "No se pudo completar la solicitud. Inténtalo de nuevo.",
      knownHandover: [
        "Este servidor ya ha pasado el local a ",
        ". No puede seguir como servidor principal.",
      ],
      back: "Volver al estado de este servidor",
      knownTitle: "Este servidor ya ha pasado el local",
      restartingTitle: "Este servidor se está reiniciando",
      restarting:
        "Otro servidor ha pasado a llevar el local, o este servidor se está apagando, así que no ha seguido. No se ha registrado nada.",
      restartingAfterRecord:
        "Tu decisión se ha registrado, pero otro servidor ha pasado a llevar el local, o este servidor se está apagando, así que no ha seguido.",
      peerAnsweredTitle: "El otro servidor ha respondido",
      peerAnswered:
        "Respondió antes de que siguieras, así que este servidor se inicia con normalidad. No se ha registrado nada. Esta página se vuelve a cargar en unos segundos.",
      carriedOnTitle: "Este servidor sigue como servidor principal",
      carriedOnBody:
        "Está empezando a hacer ventas de nuevo. Esta página se vuelve a cargar en unos segundos.",
    },
  },
  "ca-ES": catalanWaiting,
  "ca-ES-valencia": {
    ...catalanWaiting,
    title: ["Este servidor està esperant ", ""],
    carryOn: {
      ...catalanCarryOn,
      openMain: "Obri l’altre servidor",
      throttled: (minutes) =>
        `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’ací a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
      bucketMain:
        "Un altre servidor ha publicat una còpia de seguretat signada més recent d’este local. Este servidor no pot continuar com a servidor principal.",
      intro: [
        "Només si ",
        " està apagat. Este servidor torna a fer vendes, però es para si la còpia de seguretat confirma que un altre servidor ha pres el relleu. Ho torna a preguntar quan es reinicia.",
      ],
      statementMissing: "Falta confirmar esta declaració.",
      signInRefused:
        "El correu electrònic i la contrasenya no coincidixen amb cap compte d’este servidor. No s’ha canviat res.",
      unavailable: "No s’ha pogut mostrar el formulari per a continuar com a servidor principal.",
      knownHandover: [
        "Este servidor ja ha traspassat el local a ",
        ". No pot continuar com a servidor principal.",
      ],
      back: "Torna a l’estat d’este servidor",
      knownTitle: "Este servidor ja ha traspassat el local",
      restartingTitle: "Este servidor s’està reiniciant",
      restarting:
        "Este servidor no ha continuat perquè un altre servidor ha pres el relleu o perquè s’està apagant. No s’ha registrat res.",
      restartingAfterRecord:
        "S’ha registrat la teua decisió, però este servidor no ha continuat perquè un altre servidor ha pres el relleu o perquè s’està apagant.",
      peerAnswered:
        "Ha respost abans que continuares. Este servidor s’inicia amb normalitat i no s’ha registrat res. La pàgina es torna a carregar d’ací a uns segons.",
      carriedOnTitle: "Este servidor continua com a servidor principal",
      carriedOnBody: "Torna a fer vendes. La pàgina es torna a carregar d’ací a uns segons.",
    },
  },
};

const catalanReplaced = {
  title: "Aquest servidor s’ha substituït",
  body: "El servidor de substitució és ara el principal del local. Deixa aquest servidor apagat.",
  recovery:
    "Per tornar a fer servir aquest servidor, apaga el servidor de substitució i restaura’n la còpia de seguretat més recent en aquest servidor.",
  guide: "Com restaurar la còpia del servidor de substitució",
};

export const REPLACED_PAGE_WORDS = {
  "en-GB": {
    title: "This box has been replaced",
    body: "The replacement is now this venue’s main box. Leave this box switched off.",
    recovery:
      "To move service back here, shut down the replacement and restore its latest backup onto this box.",
    guide: "Read how to restore the replacement’s backup",
  },
  "eu-ES": {
    title: "Beste Waitron zerbitzari batek ordeztu du hau",
    body: "Waitron zerbitzari berria da orain lokal honetako zerbitzari nagusia. Utzi zerbitzari hau itzalita.",
    recovery:
      "Zerbitzua hona itzultzeko, itzali Waitron zerbitzari berria eta leheneratu haren azken segurtasun-kopia zerbitzari honetan.",
    guide: "Irakurri nola leheneratu Waitron zerbitzari berriaren segurtasun-kopia",
  },
  "gl-ES": {
    title: "Este servidor foi substituído",
    body: "O novo servidor é agora o servidor principal do local. Deixa este servidor apagado.",
    recovery:
      "Para volver prestar o servizo aquí, apaga o novo servidor e restaura neste a última copia de seguridade do novo.",
    guide: "Como restaurar a copia de seguridade do novo servidor",
  },
  "es-ES": {
    title: "Este servidor se ha sustituido",
    body: "El servidor de sustitución es ahora el principal del local. Deja este servidor apagado.",
    recovery:
      "Para volver a usar este servidor, apaga el servidor de sustitución y restaura aquí su copia de seguridad más reciente.",
    guide: "Consulta cómo restaurar la copia del servidor de sustitución",
  },
  "ca-ES": catalanReplaced,
  "ca-ES-valencia": {
    ...catalanReplaced,
    title: "Este servidor s’ha substituït",
    body: "El servidor de substitució és ara el principal del local. Deixa este servidor apagat.",
    recovery:
      "Per a tornar a fer servir este servidor, apaga el servidor de substitució i restaura’n la còpia de seguretat més recent en este servidor.",
  },
} satisfies Record<
  WaitingUiLocale,
  { title: string; body: string; recovery: string; guide: string }
>;
