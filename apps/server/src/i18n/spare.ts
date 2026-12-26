import type { WaitingUiLocale } from "./waiting-page.js";

export const SPARE_WORDS: Record<
  WaitingUiLocale,
  {
    title: string;
    body: string;
    openMain: string;
    /** The message of an API caller's `node.spare` refusal. */
    refusal: string;
    mainBack: string;
    mainSilent: string;
    openSwitch: string;
    mainUnreached: string;
  }
> = {
  "en-GB": {
    title: "This is the venue’s spare box",
    body: "It keeps a copy of the venue’s data, so you can switch to it if the main box fails.",
    openMain: "Open the main box",
    refusal: "This is the venue’s spare box.",
    mainBack: "The main box is answering again. This page reloads in a few seconds.",
    mainSilent: "The main box has not answered for {duration}.",
    openSwitch: "Open the switch page",
    mainUnreached:
      "This spare cannot reach the main box, so it could not take over if the main box failed.",
  },
  "eu-ES": {
    title: "Hau lokaleko ordezko Waitron zerbitzaria da",
    body: "Lokaleko datuen kopia gordetzen du, Waitron zerbitzari nagusiak huts eginez gero hau erabil dezazun.",
    openMain: "Ireki Waitron zerbitzari nagusia",
    refusal: "Hau lokaleko ordezko Waitron zerbitzaria da.",
    mainBack:
      "Waitron zerbitzari nagusiak berriro erantzun du. Orria segundo gutxi barru kargatuko da berriro.",
    mainSilent: "Waitron zerbitzari nagusiak denbora hau darama erantzun gabe: {duration}.",
    openSwitch: "Ireki larrialdiko aldaketaren orria",
    mainUnreached:
      "Ordezko Waitron zerbitzari honek ezin du zerbitzari nagusiarekin konektatu. Nagusiak huts egingo balu, ezingo luke haren lekua hartu.",
  },
  "gl-ES": {
    title: "Este é o servidor de reserva do local",
    body: "Garda unha copia dos datos do local para que poidas cambiar a este servidor se falla o principal.",
    openMain: "Abre o servidor principal",
    refusal: "Este é o servidor de reserva do local.",
    mainBack: "O servidor principal volve responder. Esta páxina recargarase nuns segundos.",
    mainSilent: "O servidor principal leva {duration} sen responder.",
    openSwitch: "Abre a páxina de cambio",
    mainUnreached:
      "Este servidor de reserva non pode contactar co principal, polo que non podería substituílo se fallase.",
  },
  "es-ES": {
    title: "Este es el servidor de reserva del local",
    body: "Guarda una copia de los datos del local, para que puedas cambiar a este servidor si el principal falla.",
    openMain: "Abrir el servidor principal",
    refusal: "Este es el servidor de reserva del local.",
    mainBack: "El servidor principal vuelve a responder. Esta página se recarga en unos segundos.",
    mainSilent: "El servidor principal no responde desde hace {duration}.",
    openSwitch: "Abrir la página de cambio",
    mainUnreached:
      "Este servidor de reserva no llega al principal, así que no podría sustituirlo si fallara.",
  },
  "ca-ES": {
    title: "Aquest és el servidor de reserva del local",
    body: "Conserva una còpia de les dades del local perquè puguis canviar a aquest servidor si falla el principal.",
    openMain: "Obre el servidor principal",
    refusal: "És el servidor de reserva del local.",
    mainBack:
      "El servidor principal torna a respondre. La pàgina es torna a carregar d’aquí a uns segons.",
    mainSilent: "El servidor principal no respon des de fa {duration}.",
    openSwitch: "Obre la pàgina de canvi",
    mainUnreached:
      "Aquest servidor de reserva no pot connectar-se al principal. No podria prendre el relleu si el principal fallés.",
  },
  "ca-ES-valencia": {
    title: "Este és el servidor de reserva del\u00a0local",
    body: "Conserva una còpia de les dades del local perquè pugues canviar a este servidor si falla el principal.",
    openMain: "Obri el servidor principal",
    refusal: "És el servidor de reserva del local.",
    mainBack:
      "El servidor principal torna a respondre. La pàgina es torna a carregar d’ací a uns segons.",
    mainSilent: "El servidor principal no respon des de fa {duration}.",
    openSwitch: "Obri la pàgina de canvi",
    mainUnreached:
      "Este servidor de reserva no pot connectar-se al principal. No podria prendre el relleu si el principal fallara.",
  },
};
