import type { WaitingUiLocale } from "./waiting-page.js";

export interface StartAgainPageWords {
  interrupted: string;
  password: string;
  insecureForm: string;
  throttled: (n: number) => string;
  filesChanged: string;
  notOffered: string;
  insecure: string;
  otherPage: string;
  busy: string;
  moveUnavailable: string;
  notSaved: string;
  notFinished: string;
}

const startCa: StartAgainPageWords = {
  interrupted: "Utilitza la contrasenya d’administrador de la configuració que no va acabar.",
  password: "Contrasenya de l’administrador",
  insecureForm: "No es pot triar per HTTP.",
  throttled: (n) =>
    `Massa contrasenyes incorrectes. Les accions de recuperació que requereixen la contrasenya de l’administrador estan bloquejades durant ${n === 1 ? "1 minut" : `${n} minuts`}. No s’ha canviat res.`,
  filesChanged:
    "Els fitxers del servidor han canviat des que s’ha obert la pàgina. No s’ha canviat res.",
  notOffered: "Aquesta opció ja no està disponible. No s’ha canviat res.",
  insecure: "L’opció s’ha enviat per una connexió insegura. No s’ha canviat res.",
  otherPage: "L’opció s’ha enviat des de fora de la pàgina. No s’ha canviat res.",
  busy: "Un altre programa de Waitron fa servir els fitxers del servidor. No s’ha canviat res.",
  moveUnavailable:
    "No es poden apartar els fitxers en aquest servidor. El sistema tracta la carpeta on són i la carpeta de fitxers apartats com a discos diferents i «Torna a començar» mai no copia els fitxers. No s’ha canviat res.",
  notSaved: "El servidor no ha pogut desar l’opció. No s’ha mogut res.",
  notFinished: "«Torna a començar» no ha pogut acabar. Els fitxers trobats no han canviat.",
};
export const START_AGAIN_PAGE_WORDS: Readonly<Record<WaitingUiLocale, StartAgainPageWords>> = {
  "ca-ES": startCa,
  "ca-ES-valencia": {
    ...startCa,
    notOffered: "Esta opció ja no està disponible. No s’ha canviat res.",
    moveUnavailable:
      "No es poden apartar els fitxers en este servidor. El sistema tracta la carpeta on són i la carpeta de fitxers apartats com a discos diferents i «Torna a començar» mai no copia els fitxers. No s’ha canviat res.",
    notSaved: "El servidor no ha pogut guardar l’opció. No s’ha mogut res.",
  },
  "en-GB": {
    interrupted: "Use the administrator password from the setup that did not finish.",
    password: "Administrator password",
    insecureForm: "This choice cannot be made over HTTP.",
    throttled: (n) =>
      `Too many wrong passwords. Recovery actions that need the administrator password are blocked for ${n === 1 ? "1 minute" : `${n} minutes`}. Nothing was changed.`,
    filesChanged:
      "The files on the box have changed since this page was opened. Nothing was changed.",
    notOffered: "This choice is no longer offered. Nothing was changed.",
    insecure: "The choice was sent over an insecure connection. Nothing was changed.",
    otherPage: "The choice was sent from outside this page. Nothing was changed.",
    busy: "Another Waitron program is using the box's files. Nothing was changed.",
    moveUnavailable:
      "These files cannot be moved aside on this box: the system treats the folder they are in and the box's folder for moved files as separate disks, and Start again never copies these files. Nothing was changed.",
    notSaved: "The box could not save the choice. Nothing was moved.",
    notFinished: "Start again could not finish. The files it found are unchanged.",
  },
  "eu-ES": {
    interrupted: "Erabili amaitu ez zen konfigurazioko administratzailearen pasahitza.",
    password: "Administratzailearen pasahitza",
    insecureForm: "Ezin da aukera hau HTTP bidez egin.",
    throttled: (n) =>
      `Pasahitz oker gehiegi. Administratzailearen pasahitza behar duten berreskuratze-aukerak blokeatuta daude ${n === 1 ? "minutu batez" : `${n} minutuz`}. Ez da ezer aldatu.`,
    filesChanged:
      "Orri hau ireki zenetik Waitron zerbitzariko fitxategiak aldatu egin dira. Ez da ezer aldatu.",
    notOffered: "Aukera hau jada ez dago erabilgarri. Ez da ezer aldatu.",
    insecure: "Aukera konexio ez-seguru baten bidez bidali da. Ez da ezer aldatu.",
    otherPage: "Aukera orri honetatik kanpo bidali da. Ez da ezer aldatu.",
    busy: "Waitronen beste programa bat Waitron zerbitzariko fitxategiak erabiltzen ari da. Ez da ezer aldatu.",
    moveUnavailable:
      "Ezin dira fitxategi hauek bereizi Waitron zerbitzari honetan. Sistemak disko desberdintzat hartzen ditu fitxategiak dauden karpeta eta zerbitzariak bereizitako fitxategietarako duen karpeta. «Hasi berriro» aukerak ez ditu inoiz fitxategi hauek kopiatzen. Ez da ezer aldatu.",
    notSaved: "Waitron zerbitzariak ezin izan du aukera gorde. Ez da ezer mugitu.",
    notFinished: "«Hasi berriro» ezin izan da amaitu. Aurkitutako fitxategiak ez dira aldatu.",
  },
  "gl-ES": {
    interrupted: "Usa o contrasinal de administrador da configuración que non rematou.",
    password: "Contrasinal de administrador",
    insecureForm: "Non se pode escoller esta opción por HTTP.",
    throttled: (n) =>
      "Demasiados contrasinais incorrectos. As accións de recuperación que requiren o contrasinal de administrador están bloqueadas durante " +
      (n === 1 ? "1 minuto" : n + " minutos") +
      ". Non se cambiou nada.",
    filesChanged:
      "Os ficheiros do servidor cambiaron desde que se abriu a páxina. Non se cambiou nada.",
    notOffered: "Esta opción xa non está dispoñible. Non se cambiou nada.",
    insecure: "A elección enviouse por unha conexión insegura. Non se cambiou nada.",
    otherPage: "A elección enviouse desde fóra desta páxina. Non se cambiou nada.",
    busy: "Outro programa de Waitron está a usar os ficheiros do servidor. Non se cambiou nada.",
    moveUnavailable:
      "Non se poden apartar estes ficheiros neste servidor. O sistema trata o cartafol no que están e o dos ficheiros apartados como discos distintos e «Comeza de novo» nunca copia estes ficheiros. Non se cambiou nada.",
    notSaved: "O servidor non puido gardar a elección. Non se moveu nada.",
    notFinished: "«Comeza de novo» non puido rematar. Os ficheiros atopados seguen intactos.",
  },
  "es-ES": {
    interrupted: "Usa la contraseña de administrador de la configuración que no terminó.",
    password: "Contraseña de administrador",
    insecureForm: "Esta elección no se puede hacer por HTTP.",
    throttled: (n) =>
      `Demasiadas contraseñas incorrectas. Las opciones de recuperación que requieren la contraseña de administrador están bloqueadas durante ${n === 1 ? "1 minuto" : `${n} minutos`}. No se ha cambiado nada.`,
    filesChanged:
      "Los archivos del servidor han cambiado desde que se abrió esta página. No se ha cambiado nada.",
    notOffered: "Esta opción ya no está disponible. No se ha cambiado nada.",
    insecure: "La elección se envió por una conexión no segura. No se ha cambiado nada.",
    otherPage: "La elección se envió desde fuera de esta página. No se ha cambiado nada.",
    busy: "Otro programa de Waitron está usando los archivos del servidor. No se ha cambiado nada.",
    moveUnavailable:
      "Estos archivos no se pueden apartar en este servidor: el sistema trata la carpeta donde están y la carpeta del servidor para archivos apartados como discos distintos, y «Empezar de nuevo» nunca copia estos archivos. No se ha cambiado nada.",
    notSaved: "El servidor no ha podido guardar la elección. No se ha movido nada.",
    notFinished:
      "«Empezar de nuevo» no ha podido terminar. Los archivos que encontró no han cambiado.",
  },
};
