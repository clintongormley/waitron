import type { ReturnState } from "../return-records.js";
import type { WaitingUiLocale } from "./waiting-page.js";

const catalanPage = {
  title: "Aquest servidor ja no porta el local",
  openDashboard: "Obre el tauler al nou servidor principal.",
  progress: "Progrés",
  failed: "No s’ha pogut mostrar aquesta pàgina.",
};

/** The words of the page a stepped-down box serves (`../restricted-page.ts`). */
export const RESTRICTED_PAGE_WORDS: Readonly<
  Record<
    WaitingUiLocale,
    {
      title: string;
      openDashboard: string;
      progress: string;
      /** The heading of the page answered when this one cannot be read. */
      failed: string;
    }
  >
> = {
  "en-GB": {
    title: "This box no longer runs the venue",
    openDashboard: "Open the dashboard on the new main box.",
    progress: "Progress",
    failed: "This page could not be shown.",
  },
  "es-ES": {
    title: "El local ya no funciona con este servidor",
    openDashboard: "Abrir el panel en el nuevo servidor principal.",
    progress: "Progreso",
    failed: "No se ha podido mostrar esta página.",
  },
  "ca-ES": catalanPage,
  "ca-ES-valencia": {
    ...catalanPage,
    openDashboard: "Obri el tauler en el nou servidor principal.",
    title: "Este servidor ja no porta el local",
    failed: "No s’ha pogut mostrar esta pàgina.",
  },
  "eu-ES": {
    title: "Waitron zerbitzari honek jada ez du lokala kudeatzen",
    openDashboard: "Ireki kontrol-panela Waitron zerbitzari nagusi berrian.",
    progress: "Aurrerapena",
    failed: "Ezin izan da orri hau erakutsi.",
  },
  "gl-ES": {
    title: "Este servidor xa non se encarga do local",
    openDashboard: "Abre o panel no novo servidor principal.",
    progress: "Progreso",
    failed: "Non se puido amosar esta páxina.",
  },
};

/** The page a box answers between closing its handover gate and restarting (`../handover-gate.ts`). */
export const STANDING_DOWN_PAGE_WORDS: Readonly<
  Record<WaitingUiLocale, { title: string; body: string; restarting: string }>
> = {
  "en-GB": {
    title: "This box is standing down",
    body: "Another box now runs the venue.",
    restarting: "Restarting…",
  },
  "es-ES": {
    title: "Este servidor se está retirando",
    body: "Otro servidor lleva ahora el local.",
    restarting: "Reiniciando…",
  },
  "eu-ES": {
    title: "Waitron zerbitzari hau lekukoa uzten ari da",
    body: "Orain beste Waitron zerbitzari batek kudeatzen du lokala.",
    restarting: "Berrabiarazten…",
  },
  "gl-ES": {
    title: "Este servidor está deixando de ser o principal",
    body: "Outro servidor xa se encarga do local.",
    restarting: "Reiniciando…",
  },
  "ca-ES": {
    title: "Aquest servidor està deixant de ser el principal",
    body: "Un altre servidor ha pres el relleu del local.",
    restarting: "S’està reiniciant…",
  },
  "ca-ES-valencia": {
    title: "Este servidor està deixant de ser el principal",
    body: "Un altre servidor ha pres el relleu del local.",
    restarting: "S’està reiniciant…",
  },
};

/**
 * Each shown in place of the return's line: once this box has saved the main box's reset order,
 * and once a start could not set the records aside (`../replaced-reset.ts`'s `set_aside_refused`).
 * The refused line wins because the start that wrote that phase did not reset.
 */
export const RESTRICTED_RESET_WORDS: Readonly<
  Record<WaitingUiLocale, { ordered: string; setAsideRefused: string }>
> = {
  "en-GB": {
    ordered: "The main box asked this box to wipe itself. It restarts shortly as a new box.",
    setAsideRefused:
      "This box was asked to wipe itself but could not set its records aside, so nothing on it was changed. The venue runs on the new main box; you can switch this one off.",
  },
  "es-ES": {
    ordered:
      "El servidor principal ha pedido a este servidor que se borre. En breve se reinicia como un servidor nuevo.",
    setAsideRefused:
      "Se pidió a este servidor que se borrara, pero no ha podido apartar sus registros, así que no se ha cambiado nada en él. El local funciona con el nuevo servidor principal; puedes apagar este.",
  },
  "ca-ES": {
    ordered:
      "El servidor principal ha demanat que s’esborri aquest servidor. Aviat es reiniciarà com a servidor nou.",
    setAsideRefused:
      "S’ha demanat que s’esborri aquest servidor, però no ha pogut apartar els registres i no s’ha canviat res. El local funciona amb el nou servidor principal.",
  },
  "ca-ES-valencia": {
    ordered:
      "El servidor principal ha demanat que s’esborre este servidor. Prompte es reiniciarà com a servidor nou.",
    setAsideRefused:
      "S’ha demanat que s’esborre este servidor, però no ha pogut apartar els registres i no s’ha canviat res. El local funciona amb el nou servidor principal.",
  },
  "eu-ES": {
    ordered:
      "Waitron zerbitzari nagusiak zerbitzari honetako datuak ezabatzeko eskatu du. Zerbitzari hau laster berrabiaraziko da, zerbitzari berri gisa.",
    setAsideRefused:
      "Waitron zerbitzari honetako datuak ezabatzeko eskatu da, baina zerbitzariak ezin izan ditu erregistroak bereizi. Ez da ezer aldatu. Zerbitzari nagusi berriak kudeatzen du lokala. Zerbitzari hau itzal dezakezu.",
  },
  "gl-ES": {
    ordered:
      "O servidor principal pediu que se borre este servidor. En breve reiniciarase como un servidor novo.",
    setAsideRefused:
      "Pediuse que se borrase este servidor, pero non puido apartar os seus rexistros, polo que non se cambiou nada. O local funciona co novo servidor principal.",
  },
};

/** The successor's role, after its address, where this box knows it is the main box (the waiting page's Carry on, `../carry-on.ts`). */
export const RESTRICTED_MAIN_BOX_WORDS: Readonly<Record<WaitingUiLocale, string>> = {
  "en-GB": "main box",
  "es-ES": "servidor principal",
  "ca-ES": "servidor principal",
  "ca-ES-valencia": "servidor principal",
  "eu-ES": "zerbitzari nagusia",
  "gl-ES": "servidor principal",
};

const catalanSending =
  "Aquest servidor encara envia els registres de facturació i les hores treballades al servidor principal. Mantén-lo encès i connectat. Ho torna a provar automàticament.";
const valencianSending =
  "Este servidor encara envia els registres de facturació i les hores treballades al servidor principal. Mantín-lo encés i connectat. Ho torna a provar automàticament.";
const basqueSending =
  "Waitron zerbitzari hau fakturazio-erregistroak eta lanorduak zerbitzari nagusira bidaltzen ari da oraindik. Utzi piztuta eta konektatuta. Bere kabuz jarraituko du saiatzen.";
const galicianSending =
  "Este servidor aínda está a enviar os rexistros de facturación e as horas traballadas ao servidor principal. Manteno acendido e conectado. Vólveo intentar automaticamente.";
const catalanReturn = {
  waiting: catalanSending,
  sending: catalanSending,
  "needs-attention":
    "Aquest servidor encara no pot confirmar que el principal tingui tots els seus registres de facturació i hores treballades. Mantén aquest servidor encès. Ho torna a provar automàticament.",
  clock:
    "El rellotge del servidor principal va endarrerit respecte d’alguns registres de facturació d’aquest servidor. Comprova l’hora dels dos servidors. El retorn es torna a provar automàticament.",
  clash: "El servidor principal no ha pogut confirmar el retorn.",
  "record-clash":
    "El retorn s’ha aturat perquè un registre de facturació d’aquest servidor entra en conflicte amb un del principal. Pots continuar venent al servidor principal. El registre d’aquest servidor només es troba aquí. Conserva les dades d’aquest servidor.",
  "hours-refused":
    "El servidor principal ha rebut els registres de facturació d’aquest servidor, però no ha pogut desar algunes de les hores treballades. Aquestes hores només són aquí i, si s’esborra aquest servidor, s’hi guarden a part i no s’eliminen.",
};

/** The page's one line while the return needs the person; a confirmed return needs nothing. */
export const RESTRICTED_RETURN_WORDS: Readonly<
  Record<WaitingUiLocale, Readonly<Record<Exclude<ReturnState, "confirmed">, string>>>
> = {
  "en-GB": {
    waiting:
      "This box is still sending its invoice records and working hours to the main box. Keep it switched on and connected; it keeps trying by itself.",
    sending:
      "This box is still sending its invoice records and working hours to the main box. Keep it switched on and connected; it keeps trying by itself.",
    "needs-attention":
      "This box cannot yet confirm that the main box holds all the invoice records and working hours this box holds. Keep this box switched on; it tries again by itself.",
    clock:
      "The main box's clock is behind some invoice records this box holds. Check the time on both boxes; the return tries again by itself.",
    clash: "The main box could not confirm the return.",
    "record-clash":
      "The return stopped: an invoice record on this box clashes with one on the main box. Carry on selling on the main box, and keep this box's data.",
    "hours-refused":
      "This box's invoice records have reached the main box, but the main box could not store some of its working hours. Carry on with the main box. Those hours are only on this box. If this box is wiped, the hours are set aside on it and are not deleted.",
  },
  "es-ES": {
    waiting:
      "Este servidor aún está enviando sus registros de facturación y horas trabajadas al servidor principal. Mantenlo encendido y conectado; lo sigue intentando por sí mismo.",
    sending:
      "Este servidor aún está enviando sus registros de facturación y horas trabajadas al servidor principal. Mantenlo encendido y conectado; lo sigue intentando por sí mismo.",
    "needs-attention":
      "Este servidor aún no puede confirmar que el servidor principal tenga todos los registros de facturación y horas trabajadas que tiene este servidor. Mantén este servidor encendido; lo vuelve a intentar por sí mismo.",
    clock:
      "El reloj del servidor principal va por detrás de algunos registros de facturación que tiene este servidor. Comprueba la hora de ambos servidores; la devolución se vuelve a intentar por sí misma.",
    clash: "El servidor principal no ha podido confirmar la devolución.",
    "record-clash":
      "La devolución se ha detenido: un registro de facturación de este servidor choca con uno del servidor principal. Sigue vendiendo con el servidor principal y conserva los datos de este servidor.",
    "hours-refused":
      "Los registros de facturación de este servidor han llegado al servidor principal, pero el servidor principal no ha podido guardar algunas de sus horas trabajadas. Sigue con el servidor principal. Esas horas solo están en este servidor. Si se borra el servidor, las horas se guardan aparte en él y no se eliminan.",
  },
  "ca-ES": catalanReturn,
  "ca-ES-valencia": {
    waiting: valencianSending,
    sending: valencianSending,
    "needs-attention":
      "Este servidor encara no pot confirmar que el principal tinga tots els seus registres de facturació i hores treballades. Mantín este servidor encés. Ho torna a provar automàticament.",
    clock:
      "El rellotge del servidor principal va endarrerit respecte d’alguns registres de facturació d’este servidor. Comprova l’hora dels dos servidors. El retorn es torna a provar automàticament.",
    clash: "El servidor principal no ha pogut confirmar el retorn.",
    "record-clash":
      "El retorn s’ha aturat perquè un registre de facturació d’este servidor entra en conflicte amb un del principal. Pots continuar venent en el servidor principal. El registre d’este servidor només es troba ací. Conserva les dades d’este servidor.",
    "hours-refused":
      "El servidor principal ha rebut els registres de facturació d’este servidor, però no ha pogut guardar algunes de les hores treballades. Estes hores només estan ací i, si s’esborra este servidor, s’hi guarden a banda i no s’eliminen.",
  },
  "eu-ES": {
    waiting: basqueSending,
    sending: basqueSending,
    "needs-attention":
      "Waitron zerbitzari honek oraindik ezin du berretsi zerbitzari nagusiak hemengo fakturazio-erregistro eta lanordu guztiak dituenik. Utzi zerbitzari hau piztuta. Bere kabuz saiatuko da berriro.",
    clock:
      "Waitron zerbitzari nagusiaren erlojua hemengo fakturazio-erregistro batzuen aldean atzeratuta dago. Egiaztatu bi zerbitzarien ordua. Datuak berriro bidaltzen saiatuko da bere kabuz.",
    clash: "Waitron zerbitzari nagusiak ezin izan du datuen itzulera berretsi.",
    "record-clash":
      "Itzulera eten da, hemengo fakturazio-erregistro bat Waitron zerbitzari nagusiko batekin gatazkan dagoelako. Zerbitzari nagusian saltzen jarrai dezakezu. Hemengo erregistroa hemen bakarrik dago. Gorde zerbitzari honetako datuak.",
    "hours-refused":
      "Waitron zerbitzari nagusiak hemengo fakturazio-erregistroak jaso ditu, baina ezin izan ditu lanordu batzuk gorde. Jarraitu zerbitzari nagusiarekin. Ordu horiek hemen bakarrik daude. Zerbitzari honetako datuak ezabatzen badira, ordu horiek hemen bereizita gordeko dira eta ez dira ezabatuko.",
  },
  "gl-ES": {
    waiting: galicianSending,
    sending: galicianSending,
    "needs-attention":
      "Este servidor aínda non pode confirmar que o principal teña todos os seus rexistros de facturación e horas traballadas. Mantén este servidor acendido. Vólveo intentar automaticamente.",
    clock:
      "O reloxo do servidor principal vai atrasado respecto dalgúns rexistros de facturación deste servidor. Comproba a hora dos dous servidores. A devolución volverase intentar automaticamente.",
    clash: "O servidor principal non puido confirmar a devolución.",
    "record-clash":
      "A devolución detívose porque un rexistro de facturación deste servidor entra en conflito cun do principal. Podes seguir vendendo no servidor principal. O rexistro deste servidor só está nel. Conserva os datos deste servidor.",
    "hours-refused":
      "O servidor principal recibiu os rexistros de facturación deste servidor, pero non puido gardar algunhas das horas traballadas. Estas horas só están aquí e, se se borra este servidor, gárdanse á parte nel e non se eliminan.",
  },
};

/**
 * The download section of the restricted page (`../restricted-page.ts`) and the waiting page
 * (`../waiting-start.ts`), posted to `../old-box-data-page.ts`.
 */
export interface RestrictedDownloadWords {
  heading: string;
  /** After an emergency switch, or a restriction naming no operation. */
  emergency: string;
  /** After a planned handover. */
  planned: string;
  /** On the waiting page, where this box has heard nothing from a box that may have taken over. */
  waiting: string;
  email: string;
  password: string;
  totp: string;
  action: string;
  insecure: string;
  wipeUnderWay: string;
  otherPage: string;
  busy: string;
  signInRefused: string;
  /** The secondary button that signs in with a passkey instead of the email and password. */
  passkeyAction: string;
  passkeyRefused: string;
  passkeyExpired: string;
  /** Shown by the page's script when the browser's passkey request is cancelled or fails. */
  passkeyCancelled: string;
  totpRequired: string;
  notPermitted: string;
  throttled: (minutes: number) => string;
  emailMissing: string;
  passwordMissing: string;
  failed: string;
}

const catalanDownload: RestrictedDownloadWords = {
  email: "Correu electrònic",
  password: "Contrasenya",
  totp: "Codi de l’autenticador",
  throttled: (minutes) =>
    `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’aquí a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
  emailMissing: "Falta el correu electrònic.",
  passwordMissing: "Falta la contrasenya.",
  failed: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  heading: "Descarrega les dades d’aquest servidor",
  emergency:
    "Aquest servidor pot tenir dades que el nou servidor principal no té. Pots descarregar-les abans que s’esborri aquest servidor.",
  planned: "Descarrega els registres de facturació que el nou servidor principal no té.",
  waiting:
    "Si un altre servidor ha pres el relleu mentre aquest estava apagat o sense connexió, pot ser que aquest tingui dades que l’altre no té. Pots descarregar-les abans que s’esborri aquest servidor.",
  action: "Descarrega",
  insecure: "No es poden descarregar les dades d’aquest servidor amb una connexió HTTP.",
  wipeUnderWay: "No es poden descarregar les dades perquè el servidor s’està esborrant.",
  otherPage: "La sol·licitud de descàrrega prové d’una altra pàgina. No s’ha canviat res.",
  busy: "Aquest servidor ja està creant el fitxer.",
  signInRefused:
    "El correu electrònic i la contrasenya no coincideixen amb cap compte d’aquest servidor. Els comptes són els de l’última vegada que aquest servidor va portar el local. No s’ha canviat res.",
  passkeyAction: "Inicia la sessió amb una clau d’accés",
  passkeyRefused:
    "No s’ha pogut iniciar la sessió amb aquesta clau d’accés. Les claus d’accés són les de l’última vegada que aquest servidor va portar el local. No s’ha canviat res.",
  passkeyExpired:
    "La sol·licitud d’inici de sessió amb clau d’accés ha caducat. No s’ha canviat res.",
  passkeyCancelled: "L’inici de sessió amb clau d’accés no s’ha completat.",
  totpRequired: "Falta el codi de l’autenticador.",
  notPermitted:
    "Aquest compte no pot descarregar les dades d’aquest servidor. No s’ha canviat res.",
};

export const RESTRICTED_DOWNLOAD_WORDS: Readonly<Record<WaitingUiLocale, RestrictedDownloadWords>> =
  {
    "en-GB": {
      email: "Email",
      password: "Password",
      totp: "Authenticator code",
      throttled: (minutes) =>
        `Too many incorrect attempts. The lockout ends in ${minutes === 1 ? "a minute" : `${minutes} minutes`}. Nothing was changed.`,
      emailMissing: "Email is missing.",
      passwordMissing: "Password is missing.",
      failed: "Request unsuccessful, please try again.",
      heading: "Download this box's data",
      emergency:
        "This box may hold data that the new main box does not have. To keep it, download it here before this box is wiped.",
      planned: "Download the invoice records this box holds that the new main box does not.",
      waiting:
        "If another box took over running the venue while this box was off or out of reach, this box may hold data that box does not have. To keep it, download it here before this box is wiped.",
      action: "Download",
      insecure: "This box's data cannot be downloaded over HTTP.",
      wipeUnderWay: "This box is being wiped, so its data can no longer be downloaded.",
      otherPage: "The download request came from another page. Nothing was changed.",
      busy: "This box is already making the file.",
      signInRefused:
        "That email and password do not match an account on this box. This box knows the accounts as they were when it last ran the venue. Nothing was changed.",
      passkeyAction: "Sign in with a passkey",
      passkeyRefused:
        "That passkey could not sign you in. This box knows the passkeys as they were when it last ran the venue. Nothing was changed.",
      passkeyExpired: "The passkey request expired. Nothing was changed.",
      passkeyCancelled: "The passkey sign-in did not finish.",
      totpRequired: "An authenticator code is required.",
      notPermitted: "This account cannot download this box's data. Nothing was changed.",
    },
    "es-ES": {
      email: "Correo electrónico",
      password: "Contraseña",
      totp: "Código del autenticador",
      throttled: (minutes) =>
        `Demasiados intentos incorrectos. El bloqueo termina en ${minutes === 1 ? "un minuto" : `${minutes} minutos`}. No se ha cambiado nada.`,
      emailMissing: "Falta el correo electrónico.",
      passwordMissing: "Falta la contraseña.",
      failed: "No se pudo completar la solicitud. Inténtalo de nuevo.",
      heading: "Descargar los datos de este servidor",
      emergency:
        "Este servidor puede tener datos que el nuevo servidor principal no tiene. Para conservarlos, descárgalos aquí antes de borrarlo.",
      planned:
        "Descarga los registros de facturación que tiene este servidor y que el nuevo servidor principal no tiene.",
      waiting:
        "Si otro servidor pasó a llevar el local mientras este estaba apagado o sin conexión, este servidor puede tener datos que ese no tiene. Para conservarlos, descárgalos aquí antes de borrarlo.",
      action: "Descargar",
      insecure: "No se pueden descargar los datos de este servidor por HTTP.",
      wipeUnderWay: "Este servidor se está borrando, así que ya no se pueden descargar sus datos.",
      otherPage: "La solicitud de descarga procede de otra página. No se ha cambiado nada.",
      busy: "Este servidor ya está creando el archivo.",
      signInRefused:
        "Ese correo electrónico y esa contraseña no coinciden con ninguna cuenta de este servidor. Este servidor conoce las cuentas tal como estaban la última vez que llevó el local. No se ha cambiado nada.",
      passkeyAction: "Entrar con llave de acceso",
      passkeyRefused:
        "Esa llave de acceso no ha podido iniciar tu sesión. Este servidor conoce las llaves de acceso tal como estaban la última vez que llevó el local. No se ha cambiado nada.",
      passkeyExpired: "La solicitud de llave de acceso ha caducado. No se ha cambiado nada.",
      passkeyCancelled: "El inicio de sesión con llave de acceso no ha terminado.",
      totpRequired: "Se requiere un código del autenticador.",
      notPermitted:
        "Esta cuenta no puede descargar los datos de este servidor. No se ha cambiado nada.",
    },
    "eu-ES": {
      email: "Helbide elektronikoa",
      password: "Pasahitza",
      totp: "Autentifikazio-aplikazioaren kodea",
      throttled: (minutes) =>
        `Okerreko saiakera gehiegi. Blokeoa ${minutes === 1 ? "minutu baten" : `${minutes} minuturen`} buruan amaituko da. Ez da ezer aldatu.`,
      emailMissing: "Helbide elektronikoa falta da.",
      passwordMissing: "Pasahitza falta da.",
      failed: "Eragiketak huts egin du, saiatu berriro.",
      heading: "Deskargatu Waitron zerbitzari honen datuak",
      emergency:
        "Baliteke Waitron zerbitzari honek zerbitzari nagusi berriak ez dituen datuak izatea. Gordetzeko, deskargatu hemen, zerbitzari honetako datuak ezabatu aurretik.",
      planned:
        "Deskargatu Waitron zerbitzari honetan dauden eta zerbitzari nagusi berriak ez dituen fakturazio-erregistroak.",
      waiting:
        "Waitron zerbitzari hau itzalita edo eskuraezin zegoela beste zerbitzari batek lokalaren kudeaketa hartu bazuen, baliteke hemen besteak ez dituen datuak egotea. Gordetzeko, deskargatu hemen, zerbitzari honetako datuak ezabatu aurretik.",
      action: "Deskargatu",
      insecure: "Ezin dira Waitron zerbitzari honetako datuak HTTP bidez deskargatu.",
      wipeUnderWay:
        "Waitron zerbitzari honetako datuak ezabatzen ari dira eta jada ezin dira deskargatu.",
      otherPage: "Deskarga-eskaera beste orri batetik iritsi da. Ez da ezer aldatu.",
      busy: "Waitron zerbitzari hau dagoeneko fitxategia sortzen ari da.",
      signInRefused:
        "Helbide elektroniko eta pasahitz horiek ez datoz bat Waitron zerbitzari honetako ezein konturekin. Zerbitzari honek lokala azken aldiz kudeatu zueneko kontuak ezagutzen ditu. Ez da ezer aldatu.",
      passkeyAction: "Hasi saioa sarbide-gakoarekin",
      passkeyRefused:
        "Ezin izan da saioa hasi sarbide-gako horrekin. Waitron zerbitzari honek lokala azken aldiz kudeatu zueneko sarbide-gakoak ezagutzen ditu. Ez da ezer aldatu.",
      passkeyExpired: "Sarbide-gakoaren eskaera iraungi da. Ez da ezer aldatu.",
      passkeyCancelled: "Ez da amaitu sarbide-gakoarekin saioa hastea.",
      totpRequired: "Autentifikazio-aplikazioaren kodea behar da.",
      notPermitted:
        "Kontu honek ezin ditu Waitron zerbitzari honetako datuak deskargatu. Ez da ezer aldatu.",
    },
    "gl-ES": {
      email: "Correo electrónico",
      password: "Contrasinal",
      totp: "Código do autenticador",
      throttled: (minutes) =>
        "Demasiados intentos incorrectos. O bloqueo remata dentro " +
        (minutes === 1 ? "dun minuto" : "de " + minutes + " minutos") +
        ". Non se cambiou nada.",
      emailMissing: "Falta o correo electrónico.",
      passwordMissing: "Falta o contrasinal.",
      failed: "Non se puido completar a solicitude. Téntao de novo.",
      heading: "Descarga os datos deste servidor",
      emergency:
        "Este servidor pode ter datos que o novo servidor principal non ten. Para conservalos, descárgaos aquí antes de borrar este servidor.",
      planned:
        "Descarga os rexistros de facturación deste servidor que o novo servidor principal non ten.",
      waiting:
        "Se outro servidor se fixo cargo do local mentres este estaba apagado ou sen conexión, pode que este teña datos que o outro non ten. Para conservalos, descárgaos aquí antes de borrar este servidor.",
      action: "Descarga",
      insecure: "Non se poden descargar os datos deste servidor por HTTP.",
      wipeUnderWay: "Estanse a borrar os datos deste servidor e xa non se poden descargar.",
      otherPage: "A solicitude de descarga procede doutra páxina. Non se cambiou nada.",
      busy: "Este servidor xa está a crear o ficheiro.",
      signInRefused:
        "O correo electrónico e o contrasinal non coinciden con ningunha conta deste servidor. As contas son as da última vez que este servidor se encargou do local. Non se cambiou nada.",
      passkeyAction: "Inicia sesión cunha clave de acceso",
      passkeyRefused:
        "Non se puido iniciar sesión con esa clave de acceso. As claves de acceso son as da última vez que este servidor se encargou do local. Non se cambiou nada.",
      passkeyExpired: "A solicitude da clave de acceso caducou. Non se cambiou nada.",
      passkeyCancelled: "Non se completou o inicio de sesión coa clave de acceso.",
      totpRequired: "Cómpre un código do autenticador.",
      notPermitted: "Esta conta non pode descargar os datos deste servidor. Non se cambiou nada.",
    },
    "ca-ES": catalanDownload,
    "ca-ES-valencia": {
      ...catalanDownload,
      throttled: (minutes) =>
        `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’ací a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
      heading: "Descarrega les dades d’este servidor",
      emergency:
        "Este servidor pot tindre dades que el nou servidor principal no té. Pots descarregar-les abans que s’esborre este servidor.",
      waiting:
        "Si un altre servidor ha pres el relleu mentre este estava apagat o sense connexió, pot ser que este tinga dades que l’altre no té. Pots descarregar-les abans que s’esborre este servidor.",
      insecure: "No es poden descarregar les dades d’este servidor amb una connexió HTTP.",
      busy: "Este servidor ja està creant el fitxer.",
      signInRefused:
        "El correu electrònic i la contrasenya no coincidixen amb cap compte d’este servidor. Els comptes són els de l’última vegada que este servidor va portar el local. No s’ha canviat res.",
      passkeyRefused:
        "No s’ha pogut iniciar la sessió amb esta clau d’accés. Les claus d’accés són les de l’última vegada que este servidor va portar el local. No s’ha canviat res.",
      notPermitted:
        "Este compte no pot descarregar les dades d’este servidor. No s’ha canviat res.",
    },
  };
