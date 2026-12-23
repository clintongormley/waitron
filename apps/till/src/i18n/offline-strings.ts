// Vite's config uses these words to write the offline page. Keep them independent of the app catalogue.
export const offlineEnglish = {
  "offline.title": "This device could not reach the box.",
  "offline.network": "This device uses the venue's network to reach the box.",
  "offline.already_connected":
    "If this device is already connected, the box may be switched off or its certificate may need installing again.",
  "offline.opens_itself": "Waitron opens by itself when the box answers.",
  "trust.open_setup": "Show me how",
} as const;

export type OfflineWords = Record<keyof typeof offlineEnglish, string>;

export const offlineSpanish: OfflineWords = {
  "offline.title": "Este dispositivo no pudo conectarse con el servidor.",
  "offline.network": "Este dispositivo se conecta con el servidor a través de la red del local.",
  "offline.already_connected":
    "Si este dispositivo ya está conectado, es posible que el servidor esté apagado o que haga falta volver a instalar su certificado.",
  "offline.opens_itself": "Waitron se abre solo cuando responde el servidor.",
  "trust.open_setup": "Ver cómo hacerlo",
};

export const offlineCatalan: OfflineWords = {
  "offline.title": "Aquest dispositiu no s’ha pogut connectar al servidor.",
  "offline.network": "Aquest dispositiu es connecta al servidor a través de la xarxa del local.",
  "offline.already_connected":
    "Si aquest dispositiu ja està connectat, pot ser que el servidor estigui apagat o que calgui tornar a instal·lar\u2011ne el certificat.",
  "offline.opens_itself": "Waitron s’obre sol quan el servidor respon.",
  "trust.open_setup": "Mostra’m com fer-ho",
};

export const offlineValencian: Partial<OfflineWords> = {
  "offline.title": "Este dispositiu no s’ha pogut connectar al servidor.",
  "offline.network": "Este dispositiu es connecta al servidor a través de la xarxa del local.",
  "offline.already_connected":
    "Si este dispositiu ja està connectat, pot ser que el servidor estiga apagat o que calga tornar a instal·lar\u2011ne el certificat.",
  "offline.opens_itself": "Waitron s’obri sol quan el servidor respon.",
};

export const offlineGalician: OfflineWords = {
  "offline.title": "Este dispositivo non se puido conectar ao servidor.",
  "offline.network": "Este dispositivo conéctase ao servidor a través da rede do local.",
  "offline.already_connected":
    "Se este dispositivo xa está conectado, pode que o servidor estea apagado ou que haxa que volver instalar o seu certificado.",
  "offline.opens_itself": "Waitron ábrese automaticamente cando responde o servidor.",
  "trust.open_setup": "Amósame como facelo",
};

export const offlineBasque: OfflineWords = {
  "offline.title": "Gailu hau ezin izan da Waitron zerbitzarira konektatu.",
  "offline.network": "Gailu hau lokaleko sarearen bidez konektatzen da Waitron zerbitzarira.",
  "offline.already_connected":
    "Gailu hau dagoeneko sarera konektatuta badago, baliteke Waitron zerbitzaria itzalita egotea edo haren ziurtagiria berriro instalatu behar izatea.",
  "offline.opens_itself":
    "Waitron zerbitzariak erantzuten duenean, Waitron automatikoki irekiko da.",
  "trust.open_setup": "Erakutsi nola",
};

export const offlinePagesWords = {
  "eu-ES": offlineBasque,
  "en-GB": offlineEnglish,
  "es-ES": offlineSpanish,
  "ca-ES": offlineCatalan,
  "ca-ES-valencia": { ...offlineCatalan, ...offlineValencian },
  "gl-ES": offlineGalician,
} satisfies Record<string, OfflineWords>;
