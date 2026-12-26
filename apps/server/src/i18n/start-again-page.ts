import type { WaitingUiLocale } from "./waiting-page.js";

export interface StartAgainPageWords {
  filesFound: string;
  more: (n: number) => string;
  password: string;
  choiceLegend: string;
  keepTitle: string;
  keepDetail: string;
  moveTitle: string;
  moveDetail: string;
  moveUnsent: string;
  continue: string;
  insecureForm: string;
  choiceMissing: string;
  wrongPassword: string;
  forgotten: string;
  throttled: (n: number) => string;
  filesChanged: string;
  notOffered: string;
  insecure: string;
  otherPage: string;
  busy: string;
  diskFull: string;
  moveUnavailable: string;
  notSaved: string;
  notFinished: string;
  moved: (folder: string) => string;
}

const startCa: StartAgainPageWords = {
  filesFound: "Fitxers trobats:",
  more: (n) => `i ${n} més`,
  password: "Contrasenya de l’administrador",
  choiceLegend: "Què ha de fer el servidor?",
  keepTitle: "Conservar-ho tot i aturar-se.",
  keepDetail:
    "No es mou res. Aquesta pàgina es manté fins que es torni a instal·lar Waitron al servidor.",
  moveTitle: "Apartar aquests fitxers i acabar «Torna a començar».",
  moveDetail:
    "Els fitxers es mouen sense canvis a una carpeta nova del servidor i s’elimina la resta de la configuració interrompuda. El servidor inicia una nova configuració inicial, on pots restaurar una còpia de seguretat o tornar a configurar-lo.",
  moveUnsent:
    "Si els fitxers corresponen a un local que ha fet vendes, els registres de facturació que encara no havia enviat a l’AEAT es queden sense enviar. El servidor no envia res dels fitxers apartats.",
  continue: "Continua",
  insecureForm: "No es pot triar per HTTP.",
  choiceMissing: "No s’ha triat cap opció.",
  wrongPassword:
    "La contrasenya no és la de l’administrador de la configuració interrompuda. No s’ha canviat res.",
  forgotten:
    "Si has oblidat la contrasenya, no pots continuar en aquesta pàgina. Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, inclosos aquests fitxers, llevat que després es restauri una còpia de seguretat.",
  throttled: (n) =>
    `Massa contrasenyes incorrectes. Les accions de recuperació que requereixen la contrasenya de l’administrador estan bloquejades durant ${n === 1 ? "1 minut" : `${n} minuts`}. No s’ha canviat res.`,
  filesChanged:
    "Els fitxers del servidor han canviat des que s’ha obert la pàgina. No s’ha canviat res.",
  notOffered: "Aquesta opció ja no està disponible. No s’ha canviat res.",
  insecure: "L’opció s’ha enviat per una connexió insegura. No s’ha canviat res.",
  otherPage: "L’opció s’ha enviat des de fora de la pàgina. No s’ha canviat res.",
  busy: "Un altre programa de Waitron fa servir els fitxers del servidor. No s’ha canviat res.",
  diskFull:
    "El disc del servidor és ple i no s’ha pogut desar l’opció. No s’ha mogut res. Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, inclosos aquests fitxers, llevat que després es restauri una còpia de seguretat.",
  moveUnavailable:
    "No es poden apartar els fitxers en aquest servidor. El sistema tracta la carpeta on són i la carpeta de fitxers apartats com a discos diferents i «Torna a començar» mai no copia els fitxers. No s’ha canviat res.",
  notSaved: "El servidor no ha pogut desar l’opció. No s’ha mogut res.",
  notFinished: "«Torna a començar» no ha pogut acabar. Els fitxers trobats no han canviat.",
  moved: (folder) =>
    `«Torna a començar» ha acabat. Els fitxers són a ${folder}. Waitron es reinicia per a una nova configuració inicial. Torna a carregar la pàgina d’aquí a un minut.`,
};
/**
 * The choice's words, kept apart from `OPERATOR_WORDS` because `moveDetail` is the one sentence on
 * the recovery page allowed to say something is removed (owner-approved exception, 2026-10-25);
 * every other string here is held by `recovery-surface.test.ts` to never suggest deleting.
 */
export const START_AGAIN_PAGE_WORDS: Readonly<Record<WaitingUiLocale, StartAgainPageWords>> = {
  "ca-ES": startCa,
  "ca-ES-valencia": {
    ...startCa,
    moved: (folder) =>
      `«Torna a començar» ha acabat. Els fitxers són a ${folder}. Waitron es reinicia per a una nova configuració inicial. Torna a carregar la pàgina d’ací a un minut.`,
    keepTitle: "Conservar-ho tot i parar.",
    keepDetail:
      "No es mou res. Esta pàgina es manté fins que es torne a instal·lar Waitron al servidor.",
    moveTitle: "Apartar estos fitxers i acabar «Torna a començar».",
    forgotten:
      "Si has oblidat la contrasenya, no pots continuar en esta pàgina. Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, inclosos estos fitxers, llevat que després es restaure una còpia de seguretat.",
    notOffered: "Esta opció ja no està disponible. No s’ha canviat res.",
    diskFull:
      "El disc del servidor és ple i no s’ha pogut guardar l’opció. No s’ha mogut res. Si tornes a instal·lar Waitron, el servidor comença de zero i es perd tot, inclosos estos fitxers, llevat que després es restaure una còpia de seguretat.",
    moveUnavailable:
      "No es poden apartar els fitxers en este servidor. El sistema tracta la carpeta on són i la carpeta de fitxers apartats com a discos diferents i «Torna a començar» mai no copia els fitxers. No s’ha canviat res.",
    notSaved: "El servidor no ha pogut guardar l’opció. No s’ha mogut res.",
  },
  "en-GB": {
    filesFound: "Files found:",
    more: (n) => `and ${n} more`,
    password: "Administrator password",
    choiceLegend: "What should the box do?",
    keepTitle: "Keep everything and stop.",
    keepDetail: "Nothing is moved. This page stays until Waitron is reinstalled on this box.",
    moveTitle: "Move these files aside and finish Start again.",
    moveDetail:
      "The files are moved, unchanged, into a new folder on the box, and the rest of the interrupted setup is removed. The box then starts a new first setup, where you can recover from a backup or set up again.",
    moveUnsent:
      "If these files are a venue that has made sales, invoice records it had not yet sent to AEAT stay unsent: the box sends nothing from moved files.",
    continue: "Continue",
    insecureForm: "This choice cannot be made over HTTP.",
    choiceMissing: "No option is chosen.",
    wrongPassword:
      "This is not the administrator password of the interrupted setup. Nothing was changed.",
    forgotten:
      "If the password is forgotten, this page cannot go further. If you reinstall Waitron, the box starts fresh, but everything on it is lost, these files included, unless a backup is restored afterwards.",
    throttled: (n) =>
      `Too many wrong passwords. Recovery actions that need the administrator password are blocked for ${n === 1 ? "1 minute" : `${n} minutes`}. Nothing was changed.`,
    filesChanged:
      "The files on the box have changed since this page was opened. Nothing was changed.",
    notOffered: "This choice is no longer offered. Nothing was changed.",
    insecure: "The choice was sent over an insecure connection. Nothing was changed.",
    otherPage: "The choice was sent from outside this page. Nothing was changed.",
    busy: "Another Waitron program is using the box's files. Nothing was changed.",
    diskFull:
      "The box's disk is full, so the choice could not be saved. Nothing was moved. If you reinstall Waitron, the box starts fresh, but everything on it is lost, these files included, unless a backup is restored afterwards.",
    moveUnavailable:
      "These files cannot be moved aside on this box: the system treats the folder they are in and the box's folder for moved files as separate disks, and Start again never copies these files. Nothing was changed.",
    notSaved: "The box could not save the choice. Nothing was moved.",
    notFinished: "Start again could not finish. The files it found are unchanged.",
    moved: (folder) =>
      `Start again has finished. The files are in ${folder}. Waitron is restarting into a new first setup; reload this page in a minute.`,
  },
  "eu-ES": {
    filesFound: "Aurkitutako fitxategiak:",
    more: (n) => (n === 1 ? "eta beste bat" : `eta beste ${n}`),
    password: "Administratzailearen pasahitza",
    choiceLegend: "Zer egin behar du Waitron zerbitzariak?",
    keepTitle: "Gorde dena eta gelditu.",
    keepDetail:
      "Ez da ezer mugituko. Orri honek hemen jarraituko du Waitron zerbitzari honetan Waitron berriz instalatu arte.",
    moveTitle: "Bereizi fitxategi hauek eta amaitu «Hasi berriro».",
    moveDetail:
      "Fitxategiak aldatu gabe eramango dira Waitron zerbitzariko karpeta berri batera eta etendako konfigurazioaren gainerakoa kenduko da. Ondoren, zerbitzariak hasierako konfigurazio berri bat abiaraziko du. Bertan segurtasun-kopia batetik berreskuratu edo berriz konfiguratu ahal izango duzu.",
    moveUnsent:
      "Fitxategi hauek salmentak egin dituen lokal batenak badira, AEATri oraindik bidali gabeko fakturazio-erregistroak bidali gabe geratuko dira. Waitron zerbitzariak ez du ezer bidaltzen bereizitako fitxategietatik.",
    continue: "Jarraitu",
    insecureForm: "Ezin da aukera hau HTTP bidez egin.",
    choiceMissing: "Ez da aukerarik hautatu.",
    wrongPassword:
      "Hori ez da etendako konfigurazioaren administratzailearen pasahitza. Ez da ezer aldatu.",
    forgotten:
      "Pasahitza ahaztuz gero, ezin da orri honetan aurrera egin. Waitron berriz instalatzen baduzu, Waitron zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko da, fitxategi hauek barne, gero segurtasun-kopia bat leheneratu ezean.",
    throttled: (n) =>
      `Pasahitz oker gehiegi. Administratzailearen pasahitza behar duten berreskuratze-aukerak blokeatuta daude ${n === 1 ? "minutu batez" : `${n} minutuz`}. Ez da ezer aldatu.`,
    filesChanged:
      "Orri hau ireki zenetik Waitron zerbitzariko fitxategiak aldatu egin dira. Ez da ezer aldatu.",
    notOffered: "Aukera hau jada ez dago erabilgarri. Ez da ezer aldatu.",
    insecure: "Aukera konexio ez-seguru baten bidez bidali da. Ez da ezer aldatu.",
    otherPage: "Aukera orri honetatik kanpo bidali da. Ez da ezer aldatu.",
    busy: "Waitronen beste programa bat Waitron zerbitzariko fitxategiak erabiltzen ari da. Ez da ezer aldatu.",
    diskFull:
      "Waitron zerbitzariaren diskoa beteta dago eta ezin izan da aukera gorde. Ez da ezer mugitu. Waitron berriz instalatzen baduzu, zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko da, fitxategi hauek barne, gero segurtasun-kopia bat leheneratu ezean.",
    moveUnavailable:
      "Ezin dira fitxategi hauek bereizi Waitron zerbitzari honetan. Sistemak disko desberdintzat hartzen ditu fitxategiak dauden karpeta eta zerbitzariak bereizitako fitxategietarako duen karpeta. «Hasi berriro» aukerak ez ditu inoiz fitxategi hauek kopiatzen. Ez da ezer aldatu.",
    notSaved: "Waitron zerbitzariak ezin izan du aukera gorde. Ez da ezer mugitu.",
    notFinished: "«Hasi berriro» ezin izan da amaitu. Aurkitutako fitxategiak ez dira aldatu.",
    moved: (folder) =>
      `«Hasi berriro» amaitu da. Hemen daude fitxategiak: ${folder}. Waitron berrabiarazten ari da hasierako konfigurazio berri batekin. Kargatu berriro orri hau minutu baten barruan.`,
  },
  "gl-ES": {
    filesFound: "Ficheiros atopados:",
    more: (n) => "e " + n + " máis",
    password: "Contrasinal de administrador",
    choiceLegend: "Que debe facer o servidor?",
    keepTitle: "Consérvao todo e detén.",
    keepDetail:
      "Non se move nada. Esta páxina seguirá aquí ata que se reinstale Waitron neste servidor.",
    moveTitle: "Aparta estes ficheiros e remata «Comeza de novo».",
    moveDetail:
      "Os ficheiros móvense sen cambios a un cartafol novo do servidor e elimínase o resto da configuración interrompida. Despois, o servidor inicia unha nova configuración inicial, na que podes recuperar unha copia de seguridade ou configurar o servidor de novo.",
    moveUnsent:
      "Se estes ficheiros pertencen a un local que fixo vendas, os rexistros de facturación que aínda non enviara á AEAT seguirán sen enviarse. O servidor non envía nada dos ficheiros apartados.",
    continue: "Continúa",
    insecureForm: "Non se pode escoller esta opción por HTTP.",
    choiceMissing: "Non se escolleu ningunha opción.",
    wrongPassword:
      "Este non é o contrasinal de administrador da configuración interrompida. Non se cambiou nada.",
    forgotten:
      "Sen o contrasinal non se pode continuar nesta páxina. Se reinstalas Waitron, o servidor comeza de cero e pérdese todo, incluídos estes ficheiros, salvo que despois restaures unha copia de seguridade.",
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
    diskFull:
      "O disco do servidor está cheo e non se puido gardar a elección. Non se moveu nada. Se reinstalas Waitron, o servidor comeza de cero e pérdese todo, incluídos estes ficheiros, salvo que despois restaures unha copia de seguridade.",
    moveUnavailable:
      "Non se poden apartar estes ficheiros neste servidor. O sistema trata o cartafol no que están e o dos ficheiros apartados como discos distintos e «Comeza de novo» nunca copia estes ficheiros. Non se cambiou nada.",
    notSaved: "O servidor non puido gardar a elección. Non se moveu nada.",
    notFinished: "«Comeza de novo» non puido rematar. Os ficheiros atopados seguen intactos.",
    moved: (folder) =>
      "«Comeza de novo» rematou. Os ficheiros están en " +
      folder +
      ". Waitron estase a reiniciar para unha nova configuración inicial. Volve cargar esta páxina dentro dun minuto.",
  },
  "es-ES": {
    filesFound: "Archivos encontrados:",
    more: (n) => `y ${n} más`,
    password: "Contraseña de administrador",
    choiceLegend: "¿Qué debe hacer el servidor?",
    keepTitle: "Conservarlo todo y parar.",
    keepDetail:
      "No se mueve nada. Esta página sigue hasta que se reinstale Waitron en este servidor.",
    moveTitle: "Apartar estos archivos y terminar «Empezar de nuevo».",
    moveDetail:
      "Los archivos se mueven, sin cambios, a una carpeta nueva del servidor, y se quita el resto de la configuración interrumpida. Después el servidor empieza una configuración inicial nueva, donde puedes recuperar desde una copia de seguridad o configurar de nuevo.",
    moveUnsent:
      "Si estos archivos son un local que ha vendido, los registros de facturas que aún no había enviado a la AEAT se quedan sin enviar: el servidor no envía nada desde archivos apartados.",
    continue: "Continuar",
    insecureForm: "Esta elección no se puede hacer por HTTP.",
    choiceMissing: "No se ha elegido ninguna opción.",
    wrongPassword:
      "No es la contraseña de administrador de la configuración interrumpida. No se ha cambiado nada.",
    forgotten:
      "Si se ha olvidado la contraseña, esta página no puede seguir. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, también estos archivos, salvo que después se restaure una copia de seguridad.",
    throttled: (n) =>
      `Demasiadas contraseñas incorrectas. Las opciones de recuperación que requieren la contraseña de administrador están bloqueadas durante ${n === 1 ? "1 minuto" : `${n} minutos`}. No se ha cambiado nada.`,
    filesChanged:
      "Los archivos del servidor han cambiado desde que se abrió esta página. No se ha cambiado nada.",
    notOffered: "Esta opción ya no está disponible. No se ha cambiado nada.",
    insecure: "La elección se envió por una conexión no segura. No se ha cambiado nada.",
    otherPage: "La elección se envió desde fuera de esta página. No se ha cambiado nada.",
    busy: "Otro programa de Waitron está usando los archivos del servidor. No se ha cambiado nada.",
    diskFull:
      "El disco del servidor está lleno, así que no se ha podido guardar la elección. No se ha movido nada. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, también estos archivos, salvo que después se restaure una copia de seguridad.",
    moveUnavailable:
      "Estos archivos no se pueden apartar en este servidor: el sistema trata la carpeta donde están y la carpeta del servidor para archivos apartados como discos distintos, y «Empezar de nuevo» nunca copia estos archivos. No se ha cambiado nada.",
    notSaved: "El servidor no ha podido guardar la elección. No se ha movido nada.",
    notFinished:
      "«Empezar de nuevo» no ha podido terminar. Los archivos que encontró no han cambiado.",
    moved: (folder) =>
      `«Empezar de nuevo» ha terminado. Los archivos están en ${folder}. Waitron se está reiniciando en una configuración inicial nueva; recarga esta página dentro de un minuto.`,
  },
};
