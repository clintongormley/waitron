import type { WaitingUiLocale } from "./waiting-page.js";

export interface StartAgainPageWords {
  interrupted: string;
  password: string;
  throttled: (n: number) => string;
  filesChanged: string;
  notOffered: string;
  busy: string;
  notSaved: string;
}

const startCa: StartAgainPageWords = {
  interrupted:
    "Fes servir el correu i la contrasenya d’administrador de la configuració que no ha acabat.",
  password: "Contrasenya de l’administrador",
  throttled: (minutes) =>
    `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’aquí a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
  filesChanged:
    "Els fitxers del servidor han canviat des que s’ha obert la pàgina. No s’ha canviat res.",
  notOffered: "Aquesta opció ja no està disponible. No s’ha canviat res.",
  busy: "Un altre programa de Waitron fa servir els fitxers del servidor. No s’ha canviat res.",
  notSaved: "El servidor no ha pogut desar l’opció. No s’ha mogut res.",
};
export const START_AGAIN_PAGE_WORDS: Readonly<Record<WaitingUiLocale, StartAgainPageWords>> = {
  "ca-ES": startCa,
  "ca-ES-valencia": {
    ...startCa,
    throttled: (minutes) =>
      `Hi ha hagut massa intents incorrectes. El bloqueig s’acaba d’ací a ${minutes === 1 ? "un minut" : `${minutes} minuts`}. No s’ha canviat res.`,
    interrupted:
      "Fes servir el correu i la contrasenya d’administrador de la configuració que no ha acabat.",
    notOffered: "Esta opció ja no està disponible. No s’ha canviat res.",
    notSaved: "El servidor no ha pogut guardar l’opció. No s’ha mogut res.",
  },
  "en-GB": {
    interrupted: "Use the administrator's email and password from the setup that did not finish.",
    password: "Administrator password",
    throttled: (minutes) =>
      `Too many incorrect attempts. The lockout ends in ${minutes === 1 ? "a minute" : `${minutes} minutes`}. Nothing was changed.`,
    filesChanged:
      "The files on the box have changed since this page was opened. Nothing was changed.",
    notOffered: "This choice is no longer offered. Nothing was changed.",
    busy: "Another Waitron program is using the box's files. Nothing was changed.",
    notSaved: "The box could not save the choice. Nothing was moved.",
  },
  "eu-ES": {
    interrupted:
      "Erabili amaitu ez den konfigurazioko administratzailearen helbide elektronikoa eta pasahitza.",
    password: "Administratzailearen pasahitza",
    throttled: (minutes) =>
      `Okerreko saiakera gehiegi. Blokeoa ${minutes === 1 ? "minutu baten" : `${minutes} minuturen`} buruan amaituko da. Ez da ezer aldatu.`,
    filesChanged:
      "Orri hau ireki zenetik Waitron zerbitzariko fitxategiak aldatu egin dira. Ez da ezer aldatu.",
    notOffered: "Aukera hau jada ez dago erabilgarri. Ez da ezer aldatu.",
    busy: "Waitronen beste programa bat Waitron zerbitzariko fitxategiak erabiltzen ari da. Ez da ezer aldatu.",
    notSaved: "Waitron zerbitzariak ezin izan du aukera gorde. Ez da ezer mugitu.",
  },
  "gl-ES": {
    interrupted: "Usa o correo e o contrasinal de administrador da configuración que non rematou.",
    password: "Contrasinal de administrador",
    throttled: (minutes) =>
      "Demasiados intentos incorrectos. O bloqueo remata dentro " +
      (minutes === 1 ? "dun minuto" : "de " + minutes + " minutos") +
      ". Non se cambiou nada.",
    filesChanged:
      "Os ficheiros do servidor cambiaron desde que se abriu a páxina. Non se cambiou nada.",
    notOffered: "Esta opción xa non está dispoñible. Non se cambiou nada.",
    busy: "Outro programa de Waitron está a usar os ficheiros do servidor. Non se cambiou nada.",
    notSaved: "O servidor non puido gardar a elección. Non se moveu nada.",
  },
  "es-ES": {
    interrupted:
      "Usa el correo y la contraseña de administrador de la configuración que no terminó.",
    password: "Contraseña de administrador",
    throttled: (minutes) =>
      `Demasiados intentos incorrectos. El bloqueo termina en ${minutes === 1 ? "un minuto" : `${minutes} minutos`}. No se ha cambiado nada.`,
    filesChanged:
      "Los archivos del servidor han cambiado desde que se abrió esta página. No se ha cambiado nada.",
    notOffered: "Esta opción ya no está disponible. No se ha cambiado nada.",
    busy: "Otro programa de Waitron está usando los archivos del servidor. No se ha cambiado nada.",
    notSaved: "El servidor no ha podido guardar la elección. No se ha movido nada.",
  },
};
