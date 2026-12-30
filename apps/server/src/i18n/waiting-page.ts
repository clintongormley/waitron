import type { SupportedLocale } from "@waitron/shared";

export type WaitingUiLocale = SupportedLocale | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES";

export const BUCKET_WAIT_WORDS = {
  "en-GB": {
    title: "Checking the main box",
    body: "This box is checking whether it is still the main box before taking sales or sending records to the tax agency. This can take up to a minute.",
  },
  "es-ES": {
    title: "Comprobando el servidor principal",
    body: "Este servidor está comprobando si sigue siendo el principal antes de aceptar ventas o enviar registros a Hacienda. Puede tardar hasta un minuto.",
  },
  "ca-ES": {
    title: "Comprovació del servidor principal",
    body: "Aquest servidor comprova si encara és el principal abans d’acceptar vendes o enviar registres a Hisenda. Pot trigar fins a un minut.",
  },
  "ca-ES-valencia": {
    title: "Comprovació del servidor principal",
    body: "Este servidor comprova si encara és el principal abans d’acceptar vendes o enviar registres a Hisenda. Pot tardar fins a un minut.",
  },
  "gl-ES": {
    title: "Comprobando o servidor principal",
    body: "Este servidor está a comprobar se segue a ser o principal antes de aceptar vendas ou enviar rexistros á Axencia Tributaria. Pode tardar ata un minuto.",
  },
  "eu-ES": {
    title: "Zerbitzari nagusia egiaztatzen",
    body: "Waitron zerbitzari hau oraindik nagusia den egiaztatzen ari da, salmentak onartu edo Zerga Agentziari erregistroak bidali aurretik. Minutu bat ere behar izan dezake.",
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

/** The words of the page's "Take over as the main box" form and its answers. */
export interface CarryOnWords {
  heading: string;
  bucketMain: string;
  openMain: string;
  spareTitle: string;
  spareBody: string;
  spareOff: string;
  email: string;
  password: string;
  totp: string;
  recoveryCode: string;
  switchedOff: string;
  noOtherRecovery: string;
  action: string;
  signInRefused: string;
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
  title: string;
  body: string;
  lastSale: string;
  otherBox: string;
  carryOn: CarryOnWords;
}

const catalanCarryOn: CarryOnWords = {
  heading: "Pren el relleu com a servidor principal",
  bucketMain:
    "Un altre servidor ha publicat una còpia de seguretat signada més recent d’aquest local. Aquest servidor no pot prendre el relleu com a servidor principal.",
  openMain: "Obre l’altre servidor",
  spareTitle: "Aquest servidor no pot connectar amb el servidor de reserva",
  spareBody:
    "És possible que el servidor de reserva ({a}) hagi pres el relleu, així que aquest servidor no està fent vendes. Si el servidor de reserva està apagat, aquest pot prendre el relleu.",
  spareOff: "El servidor de reserva ({a}) està apagat o desconnectat de la xarxa",
  noOtherRecovery: "Ningú més no està restaurant aquest local ni canviant de servidor ara mateix",
  insecure: "Aquest servidor no pot prendre el relleu com a servidor principal per HTTP.",
  email: "Correu electrònic",
  password: "Contrasenya",
  totp: "Codi de l’autenticador",
  recoveryCode: "O un dels teus codis de recuperació",
  switchedOff: "L’altre servidor ({a}) està apagat o desconnectat de la xarxa",
  action: "Pren el relleu com a servidor principal",
  signInRefused:
    "El correu electrònic i la contrasenya no coincideixen amb cap compte d’aquest servidor. No s’ha canviat res.",
  notPermitted: "El teu rol no permet triar quin servidor porta el local. No s’ha canviat res.",
  throttled: (minutes) =>
    `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’aquí a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
  unavailable: "No s’ha pogut mostrar el formulari per prendre el relleu com a servidor principal.",
  failed: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  knownHandover: [
    "Aquest servidor ja ha traspassat el local a ",
    ". No pot prendre el relleu com a servidor principal.",
  ],
  back: "Torna a l’estat d’aquest servidor",
  knownTitle: "Aquest servidor ja ha traspassat el local",
  restartingTitle: "Aquest servidor s’està reiniciant",
  restarting:
    "Aquest servidor no ha pres el relleu perquè un altre servidor ha pres el relleu o perquè s’està apagant. No s’ha registrat res.",
  restartingAfterRecord:
    "S’ha registrat la teva decisió, però aquest servidor no ha pres el relleu perquè un altre servidor ha pres el relleu o perquè s’està apagant.",
  peerAnsweredTitle: "L’altre servidor ha respost",
  peerAnswered:
    "Ha respost abans que aquest servidor prengués el relleu. Aquest servidor s’inicia amb normalitat i no s’ha registrat res. La pàgina es torna a carregar d’aquí a uns segons.",
  carriedOnTitle: "Aquest servidor està prenent el relleu com a servidor principal",
  carriedOnBody: "Torna a fer vendes. La pàgina es torna a carregar d’aquí a uns segons.",
};

const catalanWaiting: WaitingPageWords = {
  title: "Aquest servidor no pot connectar amb l’altre",
  body: "Aquest servidor no està fent vendes. Si l’altre servidor ({a}) està apagat, aquest pot prendre el relleu.",
  lastSale: "Última venda en aquest servidor:",
  otherBox: "l’altre servidor",
  carryOn: catalanCarryOn,
};

/** The words of the page a box serves while it waits for its peers (`../waiting-page.ts`). */
export const WAITING_PAGE_WORDS: Readonly<Record<WaitingUiLocale, WaitingPageWords>> = {
  "en-GB": {
    title: "This box cannot reach the other box",
    body: "This box is not taking sales. If the other box ({a}) is off, this box can take over.",
    lastSale: "Last sale on this box:",
    otherBox: "the other box",
    carryOn: {
      heading: "Take over as the main box",
      bucketMain:
        "Another box has published a newer signed backup for this venue. This box cannot take over as the main box.",
      openMain: "Open the other box",
      spareTitle: "This box cannot reach the spare box",
      spareBody:
        "The spare box ({a}) may have taken over, so this box is not taking sales. If the spare box is off, this box can take over.",
      spareOff: "The spare box ({a}) is switched off or unplugged from the network",
      noOtherRecovery: "Nobody else is restoring this venue or switching boxes right now",
      insecure: "This box cannot take over as the main box over HTTP.",
      email: "Email",
      password: "Password",
      totp: "Authenticator code",
      recoveryCode: "Or one of your recovery codes",
      switchedOff: "The other box ({a}) is switched off or unplugged from the network",
      action: "Take over as the main box",
      signInRefused:
        "That email and password do not match an account on this box. Nothing was changed.",
      notPermitted:
        "Your role does not let you choose which box runs the venue. Nothing was changed.",
      throttled: (minutes) =>
        `Too many incorrect attempts. The lockout ends in ${minutes === 1 ? "a minute" : `${minutes} minutes`}. Nothing was changed.`,
      unavailable: "The form to take over as the main box could not be shown.",
      failed: "Request unsuccessful, please try again.",
      knownHandover: [
        "This box has already handed over to ",
        ". It cannot take over as the main box.",
      ],
      back: "Back to this box's status",
      knownTitle: "This box has already handed over",
      restartingTitle: "This box is restarting",
      restarting:
        "Another box has taken over, or this box is shutting down, so this one did not take over. Nothing was recorded.",
      restartingAfterRecord:
        "Your decision was recorded, but another box has taken over, or this box is shutting down, so this one did not take over.",
      peerAnsweredTitle: "The other box answered",
      peerAnswered:
        "It answered before this box took over, so this box is starting normally. Nothing was recorded. This page reloads in a few seconds.",
      carriedOnTitle: "This box is taking over as the main box",
      carriedOnBody: "It is starting to take sales again. This page reloads in a few seconds.",
    },
  },
  "eu-ES": {
    title: "Waitron zerbitzari hau ezin da bestera konektatu",
    body: "Waitron zerbitzari hau ez da salmentarik egiten ari. Beste hau itzalita badago, honek lekukoa har dezake: beste Waitron zerbitzaria ({a}).",
    lastSale: "Zerbitzari honetako azken salmenta:",
    otherBox: "beste Waitron zerbitzaria",
    carryOn: {
      heading: "Hartu lekukoa Waitron zerbitzari nagusi gisa",
      bucketMain:
        "Beste Waitron zerbitzari batek lokal honen segurtasun-kopia sinatu berriago bat argitaratu du. Zerbitzari honek ezin du zerbitzari nagusi gisa lekukoa hartu.",
      openMain: "Ireki beste Waitron zerbitzaria",
      spareTitle: "Waitron zerbitzari hau ezin da ordezko Waitron zerbitzarira konektatu",
      spareBody:
        "Baliteke ordezko Waitron zerbitzariak ({a}) lekukoa hartu izana; beraz, zerbitzari hau ez da salmentarik egiten ari. Ordezko zerbitzaria itzalita badago, honek lekukoa har dezake.",
      spareOff: "Ordezko Waitron zerbitzaria ({a}) itzalita edo saretik deskonektatuta dago",
      noOtherRecovery:
        "Une honetan beste inor ez da ari lokal hau leheneratzen edo zerbitzariz aldatzen",
      insecure: "Waitron zerbitzari honek ezin du HTTP bidez zerbitzari nagusi gisa lekukoa hartu.",
      email: "Helbide elektronikoa",
      password: "Pasahitza",
      totp: "Autentifikazio-aplikazioaren kodea",
      recoveryCode: "Edo berreskuratze-kodeetako bat",
      switchedOff: "Beste Waitron zerbitzaria ({a}) itzalita edo saretik deskonektatuta dago",
      action: "Hartu lekukoa Waitron zerbitzari nagusi gisa",
      signInRefused:
        "Helbide elektroniko eta pasahitz horiek ez datoz bat Waitron zerbitzari honetako ezein konturekin. Ez da ezer aldatu.",
      notPermitted:
        "Zure rolak ez dizu uzten lokala zein Waitron zerbitzarik kudeatuko duen aukeratzen. Ez da ezer aldatu.",
      throttled: (minutes) =>
        `Okerreko saiakera gehiegi. Blokeoa ${minutes === 1 ? "minutu baten" : `${minutes} minuturen`} buruan amaituko da. Ez da ezer aldatu.`,
      unavailable:
        "Ezin izan da Waitron zerbitzari nagusi gisa lekukoa hartzeko inprimakia erakutsi.",
      failed: "Eragiketak huts egin du, saiatu berriro.",
      knownHandover: [
        "Waitron zerbitzari honek dagoeneko eskualdatu dio lokala beste honi: ",
        ". Ezin du zerbitzari nagusi gisa lekukoa hartu.",
      ],
      back: "Itzuli Waitron zerbitzari honen egoerara",
      knownTitle: "Waitron zerbitzari honek dagoeneko eskualdatu du lokala",
      restartingTitle: "Waitron zerbitzaria berrabiarazten ari da",
      restarting:
        "Beste Waitron zerbitzari batek lekukoa hartu du edo hau itzaltzen ari da. Horregatik, honek ez du lekukoa hartu. Ez da ezer erregistratu.",
      restartingAfterRecord:
        "Zure erabakia erregistratu da, baina beste Waitron zerbitzari batek lekukoa hartu du edo hau itzaltzen ari da. Horregatik, honek ez du lekukoa hartu.",
      peerAnsweredTitle: "Beste Waitron zerbitzariak erantzun du",
      peerAnswered:
        "Waitron zerbitzari honek lekukoa hartu aurretik erantzun du. Beraz, Waitron zerbitzari hau normaltasunez abiarazten ari da. Ez da ezer erregistratu. Orria segundo gutxi barru kargatuko da berriro.",
      carriedOnTitle: "Waitron zerbitzari hau lekukoa hartzen ari da zerbitzari nagusi gisa",
      carriedOnBody:
        "Salmentak berriro erregistratzen hasi da. Orria segundo gutxi barru kargatuko da berriro.",
    },
  },
  "gl-ES": {
    title: "Este servidor non pode conectar co outro",
    body: "Este servidor non está a aceptar vendas. Se o outro servidor ({a}) está apagado, este pode tomar o relevo.",
    lastSale: "Última venda neste servidor:",
    otherBox: "o outro servidor",
    carryOn: {
      heading: "Toma o relevo como servidor principal",
      bucketMain:
        "Outro servidor publicou unha copia de seguridade asinada máis recente para este local. Este servidor non pode tomar o relevo como servidor principal.",
      openMain: "Abre o outro servidor",
      spareTitle: "Este servidor non pode conectar co servidor de reserva",
      spareBody:
        "É posible que o servidor de reserva ({a}) tomase o relevo, así que este servidor non está a aceptar vendas. Se o servidor de reserva está apagado, este pode tomar o relevo.",
      spareOff: "O servidor de reserva ({a}) está apagado ou desconectado da rede",
      noOtherRecovery:
        "Ninguén máis está a restaurar este local nin a cambiar de servidor agora mesmo",
      insecure: "Este servidor non pode tomar o relevo como servidor principal por HTTP.",
      email: "Correo electrónico",
      password: "Contrasinal",
      totp: "Código do autenticador",
      recoveryCode: "Ou un dos teus códigos de recuperación",
      switchedOff: "O outro servidor ({a}) está apagado ou desconectado da rede",
      action: "Toma o relevo como servidor principal",
      signInRefused:
        "O correo electrónico e o contrasinal non coinciden con ningunha conta deste servidor. Non se cambiou nada.",
      notPermitted:
        "O teu rol non che permite escoller que servidor xestiona o local. Non se cambiou nada.",
      throttled: (minutes) =>
        "Demasiados intentos incorrectos. O bloqueo remata dentro " +
        (minutes === 1 ? "dun minuto" : "de " + minutes + " minutos") +
        ". Non se cambiou nada.",
      unavailable: "Non se puido amosar o formulario para tomar o relevo como servidor principal.",
      failed: "Non se puido completar a solicitude. Téntao de novo.",
      knownHandover: [
        "Este servidor xa lle traspasou o local a ",
        ". Non pode tomar o relevo como servidor principal.",
      ],
      back: "Volve ao estado deste servidor",
      knownTitle: "Este servidor xa traspasou o local",
      restartingTitle: "Este servidor estase a reiniciar",
      restarting:
        "Outro servidor tomou o relevo ou este servidor estase a apagar, polo que este non tomou o relevo. Non se rexistrou nada.",
      restartingAfterRecord:
        "Rexistrouse a túa decisión, pero outro servidor tomou o relevo ou este servidor estase a apagar, polo que este non tomou o relevo.",
      peerAnsweredTitle: "O outro servidor respondeu",
      peerAnswered:
        "Respondeu antes de que este servidor tomase o relevo, polo que este servidor se está a iniciar con normalidade. Non se rexistrou nada. A páxina volverá cargarse nuns segundos.",
      carriedOnTitle: "Este servidor está a tomar o relevo como servidor principal",
      carriedOnBody: "Está a aceptar vendas de novo. A páxina volverá cargarse nuns segundos.",
    },
  },
  "es-ES": {
    title: "Este servidor no puede conectar con el otro",
    body: "Este servidor no está haciendo ventas. Si el otro servidor ({a}) está apagado, este puede tomar el relevo.",
    lastSale: "Última venta en este servidor:",
    otherBox: "otro servidor",
    carryOn: {
      heading: "Tomar el relevo como servidor principal",
      bucketMain:
        "Otro servidor ha publicado una copia de seguridad firmada más reciente para este local. Este servidor no puede tomar el relevo como servidor principal.",
      openMain: "Abrir el otro servidor",
      spareTitle: "Este servidor no puede conectar con el servidor de reserva",
      spareBody:
        "Es posible que el servidor de reserva ({a}) haya tomado el relevo, así que este servidor no está haciendo ventas. Si el servidor de reserva está apagado, este puede tomar el relevo.",
      spareOff: "El servidor de reserva ({a}) está apagado o desconectado de la red",
      noOtherRecovery: "Nadie más está restaurando este local ni cambiando de servidor ahora mismo",
      insecure: "Este servidor no puede tomar el relevo como servidor principal por HTTP.",
      email: "Correo electrónico",
      password: "Contraseña",
      totp: "Código del autenticador",
      recoveryCode: "O uno de tus códigos de recuperación",
      switchedOff: "El otro servidor ({a}) está apagado o desconectado de la red",
      action: "Tomar el relevo como servidor principal",
      signInRefused:
        "Ese correo electrónico y esa contraseña no coinciden con ninguna cuenta de este servidor. No se ha cambiado nada.",
      notPermitted:
        "Tu función no te permite elegir qué servidor lleva el local. No se ha cambiado nada.",
      throttled: (minutes) =>
        `Demasiados intentos incorrectos. El bloqueo termina en ${minutes === 1 ? "un minuto" : `${minutes} minutos`}. No se ha cambiado nada.`,
      unavailable:
        "No se ha podido mostrar el formulario para tomar el relevo como servidor principal.",
      failed: "No se pudo completar la solicitud. Inténtalo de nuevo.",
      knownHandover: [
        "Este servidor ya ha pasado el local a ",
        ". No puede tomar el relevo como servidor principal.",
      ],
      back: "Volver al estado de este servidor",
      knownTitle: "Este servidor ya ha pasado el local",
      restartingTitle: "Este servidor se está reiniciando",
      restarting:
        "Otro servidor ha tomado el relevo, o este servidor se está apagando, así que este no ha tomado el relevo. No se ha registrado nada.",
      restartingAfterRecord:
        "Tu decisión se ha registrado, pero otro servidor ha tomado el relevo, o este servidor se está apagando, así que este no ha tomado el relevo.",
      peerAnsweredTitle: "El otro servidor ha respondido",
      peerAnswered:
        "Respondió antes de que este servidor tomara el relevo, así que este servidor se inicia con normalidad. No se ha registrado nada. Esta página se vuelve a cargar en unos segundos.",
      carriedOnTitle: "Este servidor está tomando el relevo como servidor principal",
      carriedOnBody:
        "Está empezando a hacer ventas de nuevo. Esta página se vuelve a cargar en unos segundos.",
    },
  },
  "ca-ES": catalanWaiting,
  "ca-ES-valencia": {
    ...catalanWaiting,
    lastSale: "Última venda en este servidor:",
    title: "Este servidor no pot connectar amb l’altre",
    body: "Este servidor no està fent vendes. Si l’altre servidor ({a}) està apagat, este pot prendre el relleu.",
    carryOn: {
      ...catalanCarryOn,
      openMain: "Obri l’altre servidor",
      throttled: (minutes) =>
        `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’ací a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
      bucketMain:
        "Un altre servidor ha publicat una còpia de seguretat signada més recent d’este local. Este servidor no pot prendre el relleu com a servidor principal.",
      spareTitle: "Este servidor no pot connectar amb el servidor de reserva",
      spareBody:
        "És possible que el servidor de reserva ({a}) haja pres el relleu, així que este servidor no està fent vendes. Si el servidor de reserva està apagat, este pot prendre el relleu.",
      spareOff: "El servidor de reserva ({a}) està apagat o desconnectat de la xarxa",
      noOtherRecovery: "Ningú més no està restaurant este local ni canviant de servidor ara mateix",
      insecure: "Este servidor no pot prendre el relleu com a servidor principal per HTTP.",
      signInRefused:
        "El correu electrònic i la contrasenya no coincidixen amb cap compte d’este servidor. No s’ha canviat res.",
      unavailable:
        "No s’ha pogut mostrar el formulari per a prendre el relleu com a servidor principal.",
      knownHandover: [
        "Este servidor ja ha traspassat el local a ",
        ". No pot prendre el relleu com a servidor principal.",
      ],
      back: "Torna a l’estat d’este servidor",
      knownTitle: "Este servidor ja ha traspassat el local",
      restartingTitle: "Este servidor s’està reiniciant",
      restarting:
        "Este servidor no ha pres el relleu perquè un altre servidor ha pres el relleu o perquè s’està apagant. No s’ha registrat res.",
      restartingAfterRecord:
        "S’ha registrat la teua decisió, però este servidor no ha pres el relleu perquè un altre servidor ha pres el relleu o perquè s’està apagant.",
      peerAnswered:
        "Ha respost abans que este servidor prenguera el relleu. Este servidor s’inicia amb normalitat i no s’ha registrat res. La pàgina es torna a carregar d’ací a uns segons.",
      carriedOnTitle: "Este servidor està prenent el relleu com a servidor principal",
      carriedOnBody: "Torna a fer vendes. La pàgina es torna a carregar d’ací a uns segons.",
    },
  },
};

export { REPLACED_PAGE_WORDS } from "@waitron/shared/src/i18n/replacement.js";

export const LIVE_BOX_WORDS = {
  "en-GB": {
    onTitle: "Another main box is still live",
    onBody:
      "This box cannot become the main box while another main box on the network ({a}) is still live. Keep the box you do not use switched off until it is [wiped].",
    there: "Use the other box",
    here: "Use this box instead",
    automatic:
      "Switch the other box off or unplug its network cable, and this box will start taking sales.",
    how: "Switch the other box off or unplug its network cable, and this page will offer “Take over as the main box”.",
    refused: "This box did not take over, because the other box is still live.",
  },
  "es-ES": {
    onTitle: "Otro servidor principal sigue activo",
    onBody:
      "Este servidor no puede pasar a ser el principal mientras otro servidor principal de la red ({a}) siga activo. Deja apagado el servidor que no uses hasta [borrarlo].",
    there: "Usar el otro servidor",
    here: "Usar este servidor en su lugar",
    automatic:
      "Apaga el otro servidor o desconecta su cable de red, y este servidor empezará a aceptar ventas.",
    how: "Apaga el otro servidor o desconecta su cable de red, y esta página ofrecerá «Tomar el relevo como servidor principal».",
    refused: "Este servidor no ha tomado el relevo porque el otro sigue activo.",
  },
  "ca-ES": {
    onTitle: "Un altre servidor principal continua actiu",
    onBody:
      "Aquest servidor no pot passar a ser el principal mentre un altre servidor principal de la xarxa ({a}) continuï actiu. Deixa apagat el servidor que no facis servir fins que [s’esborri].",
    there: "Fes servir l’altre servidor",
    here: "Fes servir aquest servidor",
    automatic:
      "Apaga l’altre servidor o desconnecta’n el cable de xarxa, i aquest servidor començarà a acceptar vendes.",
    how: "Apaga l’altre servidor o desconnecta’n el cable de xarxa, i aquesta pàgina oferirà «Pren el relleu com a servidor principal».",
    refused: "Aquest servidor no ha pres el relleu perquè l’altre continua actiu.",
  },
  "ca-ES-valencia": {
    onTitle: "Un altre servidor principal continua actiu",
    onBody:
      "Este servidor no pot passar a ser el principal mentre un altre servidor principal de la xarxa ({a}) continue actiu. Deixa apagat el servidor que no uses fins que [s’esborre].",
    there: "Usa l’altre servidor",
    here: "Usa este servidor",
    automatic:
      "Apaga l’altre servidor o desconnecta’n el cable de xarxa, i este servidor començarà a acceptar vendes.",
    how: "Apaga l’altre servidor o desconnecta’n el cable de xarxa, i esta pàgina oferirà «Pren el relleu com a servidor principal».",
    refused: "Este servidor no ha pres el relleu perquè l’altre continua actiu.",
  },
  "gl-ES": {
    onTitle: "Outro servidor principal segue activo",
    onBody:
      "Este servidor non pode pasar a ser o principal mentres outro servidor principal da rede ({a}) siga activo. Deixa apagado o servidor que non uses ata que [se borre].",
    there: "Usa o outro servidor",
    here: "Usa este servidor no seu lugar",
    automatic:
      "Apaga o outro servidor ou desconecta o seu cable de rede, e este servidor comezará a aceptar vendas.",
    how: "Apaga o outro servidor ou desconecta o seu cable de rede, e esta páxina ofrecerá «Toma o relevo como servidor principal».",
    refused: "Este servidor non tomou o relevo porque o outro segue activo.",
  },
  "eu-ES": {
    onTitle: "Beste Waitron zerbitzari nagusi bat aktibo dago oraindik",
    onBody:
      "Waitron zerbitzari hau ezin da nagusi bihurtu sareko beste zerbitzari nagusi bat ({a}) aktibo dagoen bitartean. Utzi itzalita erabiltzen ez duzun zerbitzaria, [ezabatu] arte.",
    there: "Erabili beste zerbitzaria",
    here: "Erabili zerbitzari hau",
    automatic:
      "Itzali beste zerbitzaria edo deskonektatu haren sareko kablea, eta Waitron zerbitzari hau salmentak onartzen hasiko da.",
    how: "Itzali beste zerbitzaria edo deskonektatu haren sareko kablea, eta orri honek «Hartu lekukoa Waitron zerbitzari nagusi gisa» eskainiko du.",
    refused: "Waitron zerbitzari honek ez du lekukoa hartu, bestea aktibo dagoelako oraindik.",
  },
};
