import type { WaitingUiLocale } from "./waiting-page.js";

const english = {
  title: "The main box removed this box",
  notice: `Someone chose "Remove from venue" on the main box before the first copy of the restaurant's data arrived. This box has stopped waiting and will not become the spare.`,
  servers: "Open the Servers page on the main box.",
  startAgain: "Start again",
  confirmHeading: "Start again?",
  confirm:
    "This box forgets this join and restarts, ready for a new join code. Nothing changes on the main box.",
  stop: "Stop",
  stopHelp: "Stop changes nothing and takes you back to the notice.",
  connectionRefused: "Start again requires a secure connection to this box.",
  openSecure: "Open this box's secure address.",
  unavailable:
    "Nothing changed. Start again here is only for a removed box before its first copy arrives. Choose Stop to return to the notice.",
  saveFailed: "This box could not start again. Nothing changed.",
  restarting: "This box is restarting. Open its setup page again to ask for a new code.",
};

export const REMOVED_SPARE_WORDS: Record<WaitingUiLocale, typeof english> = {
  "en-GB": english,
  "es-ES": {
    title: "El servidor principal ha retirado este servidor",
    notice:
      "Alguien eligió «Retirar del local» en el servidor principal antes de que llegara la primera copia de los datos del restaurante. Este servidor ha dejado de esperar y no será el servidor de reserva.",
    servers: "Abre la página Servidores del servidor principal.",
    startAgain: "Empezar de nuevo",
    confirmHeading: "¿Empezar de nuevo?",
    confirm:
      "Este servidor olvida esta unión y se reinicia, listo para recibir un código de unión nuevo. En el servidor principal no cambia nada.",
    stop: "Parar",
    stopHelp: "Parar no cambia nada y te devuelve al aviso.",
    connectionRefused: "Para empezar de nuevo hace falta una conexión segura con este servidor.",
    openSecure: "Abre la dirección segura de este servidor.",
    unavailable:
      "No ha cambiado nada. Aquí solo puedes empezar de nuevo si el servidor fue retirado antes de recibir su primera copia. Elige Parar para volver al aviso.",
    saveFailed: "Este servidor no ha podido empezar de nuevo. No ha cambiado nada.",
    restarting:
      "Este servidor se está reiniciando. Vuelve a abrir su página de configuración para pedir un código nuevo.",
  },
  "ca-ES": {
    title: "El servidor principal ha retirat aquest servidor",
    notice:
      "Algú ha triat «Treu del local» al servidor principal abans que arribés la primera còpia de les dades del restaurant. Aquest servidor ha deixat d’esperar i no serà el servidor de reserva.",
    servers: "Obre la pàgina Servidors del servidor principal.",
    startAgain: "Torna a començar",
    confirmHeading: "Torna a començar?",
    confirm:
      "Aquest servidor oblida aquesta incorporació i es reinicia, a punt per rebre un codi d’incorporació nou. Al servidor principal no canvia res.",
    stop: "Atura",
    stopHelp: "Atura no canvia res i et torna a l’avís.",
    connectionRefused: "Per tornar a començar cal una connexió segura amb aquest servidor.",
    openSecure: "Obre l’adreça segura d’aquest servidor.",
    unavailable:
      "No s’ha canviat res. Aquest servidor només pot tornar a començar si es va retirar abans de rebre la primera còpia.",
    saveFailed: "Aquest servidor no ha pogut tornar a començar. No s’ha canviat res.",
    restarting:
      "Aquest servidor s’està reiniciant. Torna a obrir la pàgina de configuració per demanar un codi nou.",
  },
  "ca-ES-valencia": {
    title: "El servidor principal ha retirat este servidor",
    notice:
      "Algú ha triat «Trau del local» en el servidor principal abans que arribara la primera còpia de les dades del restaurant. Este servidor ha deixat d’esperar i no serà el servidor de reserva.",
    servers: "Obri la pàgina Servidors del servidor principal.",
    startAgain: "Torna a començar",
    confirmHeading: "Torna a començar?",
    confirm:
      "Este servidor oblida esta incorporació i es reinicia, a punt per a rebre un codi d’incorporació nou. En el servidor principal no canvia res.",
    stop: "Para",
    stopHelp: "Para no canvia res i et torna a l’avís.",
    connectionRefused: "Per a tornar a començar cal una connexió segura amb este servidor.",
    openSecure: "Obri l’adreça segura d’este servidor.",
    unavailable:
      "No s’ha canviat res. Este servidor només pot tornar a començar si es va retirar abans de rebre la primera còpia.",
    saveFailed: "Este servidor no ha pogut tornar a començar. No s’ha canviat res.",
    restarting:
      "Este servidor s’està reiniciant. Torna a obrir la pàgina de configuració per a demanar un codi nou.",
  },
};
