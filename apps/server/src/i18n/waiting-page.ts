import type { SupportedLocale } from "@waitron/shared";

export const BUCKET_WAIT_WORDS = {
  "en-GB": {
    title: "Waiting for your backup location",
    body: "This box is checking its backup before taking sales or sending records to the tax agency. The check can take up to a minute.",
  },
  "es-ES": {
    title: "Esperando a la ubicación de la copia de seguridad",
    body: "Este servidor está comprobando su copia de seguridad antes de hacer ventas o enviar registros a Hacienda. La comprobación puede tardar hasta un minuto.",
  },
} satisfies Record<SupportedLocale, { title: string; body: string }>;

export const SHUTDOWN_WAIT_WORDS = {
  "en-GB": {
    title: "This box is stopped",
    body: "An administrator shut down this box. Sign in to carry on selling here or keep this box stopped. If another box took over, keep this one stopped so sales and tax records stay together.",
    carry: "Carry on selling on this box",
    keep: "Keep it stopped",
    kept: "This box will stay stopped.",
  },
  "es-ES": {
    title: "Este servidor está detenido",
    body: "Un administrador apagó este servidor. Inicia sesión para seguir vendiendo aquí o mantenerlo detenido. Si otro servidor tomó el relevo, mantén este detenido para conservar juntas las ventas y los registros fiscales.",
    carry: "Seguir vendiendo en este servidor",
    keep: "Mantenerlo detenido",
    kept: "Este servidor seguirá detenido.",
  },
} as const;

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
  fixFields: string;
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

/** The words of the page a box serves while it waits for its peers (`../waiting-page.ts`). */
export const WAITING_PAGE_WORDS: Readonly<
  Record<
    SupportedLocale,
    {
      title: readonly [string, string];
      body: readonly [string, string];
      otherBox: string;
      carryOn: CarryOnWords;
    }
  >
> = {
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
        "Another box has published a newer signed backup for this venue. This box cannot carry on as the main box. Open the other box to use the venue; keep this box waiting, or switch it off.",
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
      emailMissing: "Enter your email.",
      passwordMissing: "Enter your password.",
      totpMissing: "Enter the code from your authenticator app, or one of your recovery codes.",
      statementMissing: "Tick this to confirm it.",
      fixFields: "Correct the highlighted fields to continue.",
      signInRefused:
        "That email and password do not match an account here. Check them and try again. Nothing was changed.",
      totpRequired:
        "Enter your password again and the code from your authenticator app, or one of your recovery codes.",
      notPermitted:
        "Your role does not let you choose which box runs the venue. Sign in here as an administrator to carry on. Nothing was changed.",
      throttled: (minutes) =>
        `Too many incorrect attempts. Wait ${minutes === 1 ? "a minute" : `${minutes} minutes`} and try again. Nothing was changed.`,
      insecure: "To carry on as the main box, open this page at its https:// address.",
      unavailable:
        "The form to carry on as the main box could not be shown. Reload this page to try again.",
      failed:
        "Nothing was changed: this is a fault in Waitron or this box. Try again. If it fails again, switch this box off and on, then try once more.",
      knownHandover: [
        "This box has already handed over to ",
        ". It cannot carry on as the main box.",
      ],
      back: "Back to this box's status",
      knownTitle: "This box has already handed over",
      restartingTitle: "This box is restarting",
      restarting:
        "Another box has taken over, or this box is shutting down, so it did not carry on. Nothing was recorded. Open this page again in a minute.",
      restartingAfterRecord:
        "Your decision was recorded, but another box has taken over, or this box is shutting down, so it did not carry on. Open this page again in a minute.",
      peerAnsweredTitle: "The other box answered",
      peerAnswered:
        "It answered before you carried on, so this box is starting normally. Nothing was recorded. This page reloads in a few seconds.",
      carriedOnTitle: "This box is carrying on as the main box",
      carriedOnBody: "It is starting to take sales again. This page reloads in a few seconds.",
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
        "Otro servidor ha publicado una copia de seguridad firmada más reciente para este local. Este servidor no puede seguir como principal. Abre el otro servidor para usar el local; deja este servidor esperando o apágalo.",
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
      emailMissing: "Introduce tu correo electrónico.",
      passwordMissing: "Introduce tu contraseña.",
      totpMissing:
        "Introduce el código de tu aplicación de autenticación o uno de tus códigos de recuperación.",
      statementMissing: "Marca esta casilla para confirmarlo.",
      fixFields: "Corrige los campos marcados para continuar.",
      signInRefused:
        "Ese correo electrónico y esa contraseña no coinciden con ninguna cuenta de aquí. Revísalos y vuelve a intentarlo. No se ha cambiado nada.",
      totpRequired:
        "Vuelve a introducir tu contraseña y el código de tu aplicación de autenticación o uno de tus códigos de recuperación.",
      notPermitted:
        "Tu función no te permite elegir qué servidor lleva el local. Inicia sesión aquí como administrador para seguir. No se ha cambiado nada.",
      throttled: (minutes) =>
        `Demasiados intentos incorrectos. Espera ${minutes === 1 ? "un minuto" : `${minutes} minutos`} y vuelve a intentarlo. No se ha cambiado nada.`,
      insecure: "Para seguir como servidor principal, abre esta página en su dirección https://.",
      unavailable:
        "No se ha podido mostrar el formulario para seguir como servidor principal. Vuelve a cargar esta página para intentarlo.",
      failed:
        "No se ha cambiado nada: es un fallo de Waitron o de este servidor. Vuelve a intentarlo. Si vuelve a fallar, apaga y enciende este servidor y después inténtalo otra vez.",
      knownHandover: [
        "Este servidor ya ha pasado el local a ",
        ". No puede seguir como servidor principal.",
      ],
      back: "Volver al estado de este servidor",
      knownTitle: "Este servidor ya ha pasado el local",
      restartingTitle: "Este servidor se está reiniciando",
      restarting:
        "Otro servidor ha pasado a llevar el local, o este servidor se está apagando, así que no ha seguido. No se ha registrado nada. Vuelve a abrir esta página dentro de un minuto.",
      restartingAfterRecord:
        "Tu decisión se ha registrado, pero otro servidor ha pasado a llevar el local, o este servidor se está apagando, así que no ha seguido. Vuelve a abrir esta página dentro de un minuto.",
      peerAnsweredTitle: "El otro servidor ha respondido",
      peerAnswered:
        "Respondió antes de que siguieras, así que este servidor se inicia con normalidad. No se ha registrado nada. Esta página se vuelve a cargar en unos segundos.",
      carriedOnTitle: "Este servidor sigue como servidor principal",
      carriedOnBody:
        "Está empezando a hacer ventas de nuevo. Esta página se vuelve a cargar en unos segundos.",
    },
  },
};
export const REPLACED_PAGE_WORDS = {
  "en-GB": {
    title: "This box has been replaced",
    body: "The replacement is now this venue’s main box. Leave this box switched off.",
    recovery:
      "To move service back here, shut down the replacement and restore its latest backup onto this box.",
    guide: "Read how to restore the replacement’s backup",
  },
  "es-ES": {
    title: "Este servidor se ha sustituido",
    body: "El servidor de sustitución es ahora el principal del local. Deja este servidor apagado.",
    recovery:
      "Para volver a usar este servidor, apaga el servidor de sustitución y restaura aquí su copia de seguridad más reciente.",
    guide: "Consulta cómo restaurar la copia del servidor de sustitución",
  },
} as const;
