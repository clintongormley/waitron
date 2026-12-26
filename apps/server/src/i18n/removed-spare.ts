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
    "Nothing changed. Start again here is only for a removed box before its first copy arrives.",
  saveFailed: "This box could not start again. Nothing changed.",
  restarting: "This box is restarting. Open its setup page again to ask for a new code.",
};

export const REMOVED_SPARE_WORDS: Record<WaitingUiLocale, typeof english> = {
  "en-GB": english,
  "eu-ES": {
    title: "Waitron zerbitzari nagusiak zerbitzari hau kendu du",
    notice:
      "Norbaitek «Kendu lokaletik» aukeratu du Waitron zerbitzari nagusian, lokaleko datuen lehen kopia iritsi aurretik. Zerbitzari hau ez dago jada zain eta ez da ordezko zerbitzaria izango.",
    servers: "Ireki «Waitron zerbitzariak» orria zerbitzari nagusian.",
    startAgain: "Hasi berriro",
    confirmHeading: "Berriro hasi?",
    confirm:
      "Waitron zerbitzari honek bat egiteko eskaera hau ahaztuko du eta berrabiarazi egingo da, bat egiteko beste kode bat jasotzeko prest. Zerbitzari nagusian ez da ezer aldatuko.",
    stop: "Gelditu",
    stopHelp: "Gelditu sakatuz gero, ez da ezer aldatuko eta oharrera itzuliko zara.",
    connectionRefused: "Berriro hasteko, konexio segurua behar da Waitron zerbitzari honekin.",
    openSecure: "Ireki Waitron zerbitzari honen helbide segurua.",
    unavailable:
      "Ez da ezer aldatu. Hemen berriro hasteko, Waitron zerbitzaria lehen kopia jaso aurretik kendu behar izan da.",
    saveFailed: "Waitron zerbitzari honek ezin izan du berriro hasi. Ez da ezer aldatu.",
    restarting:
      "Waitron zerbitzaria berrabiarazten ari da. Ireki berriro konfigurazio-orria beste kode bat eskatzeko.",
  },
  "gl-ES": {
    title: "O servidor principal retirou este servidor",
    notice:
      "Alguén escolleu «Retira do local» no servidor principal antes de que chegase a primeira copia dos datos do restaurante. Este servidor deixou de esperar e non será o servidor de reserva.",
    servers: "Abre a páxina Servidores do servidor principal.",
    startAgain: "Comeza de novo",
    confirmHeading: "Queres comezar de novo?",
    confirm:
      "Este servidor esquece esta incorporación e reiníciase para recibir outro código de incorporación. Nada cambia no servidor principal.",
    stop: "Detén",
    stopHelp: "Se escolles «Detén», nada cambia e volves ao aviso.",
    connectionRefused: "Para comezar de novo cómpre unha conexión segura a este servidor.",
    openSecure: "Abre o enderezo seguro deste servidor.",
    unavailable:
      "Nada cambiou. Só se pode comezar de novo aquí se se retirou o servidor antes de que chegase a primeira copia.",
    saveFailed: "Este servidor non puido comezar de novo. Nada cambiou.",
    restarting:
      "Este servidor estase reiniciando. Abre de novo a páxina de configuración para pedir outro código.",
  },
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
      "No ha cambiado nada. Aquí solo puedes empezar de nuevo si el servidor fue retirado antes de recibir su primera copia.",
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
    confirmHeading: "Vols tornar a començar?",
    confirm:
      "Aquest servidor oblida aquesta incorporació i es reinicia, a punt per rebre un codi d’incorporació nou. Al servidor principal no canvia res.",
    stop: "Atura",
    stopHelp: "«Atura» no canvia res i et torna a l’avís.",
    connectionRefused: "Per tornar a començar cal una connexió segura amb aquest servidor.",
    openSecure: "Obre l’adreça segura d’aquest servidor.",
    unavailable:
      "No s’ha canviat res. Aquest servidor només pot tornar a començar si el van retirar abans de rebre la primera còpia.",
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
    confirmHeading: "Vols tornar a començar?",
    confirm:
      "Este servidor oblida esta incorporació i es reinicia, a punt per a rebre un codi d’incorporació nou. En el servidor principal no canvia res.",
    stop: "Para",
    stopHelp: "«Para» no canvia res i et torna a l’avís.",
    connectionRefused: "Per a tornar a començar cal una connexió segura amb este servidor.",
    openSecure: "Obri l’adreça segura d’este servidor.",
    unavailable:
      "No s’ha canviat res. Este servidor només pot tornar a començar si el van retirar abans de rebre la primera còpia.",
    saveFailed: "Este servidor no ha pogut tornar a començar. No s’ha canviat res.",
    restarting:
      "Este servidor s’està reiniciant. Torna a obrir la pàgina de configuració per a demanar un codi nou.",
  },
};
