// Vite's config uses these words to write the offline page. Keep them independent of the app catalogue.
export const offlineEnglish = {
  "offline.title": "This device could not reach the box.",
  "offline.network": "This device uses the venue's network to reach the box.",
  "offline.already_connected":
    "If this device is already connected, the box may be switched off or its certificate may need installing again.",
  "offline.opens_itself": "Point of Sale opens by itself when the box answers.",
  "trust.open_setup": "Show me how",
} as const;

export type OfflineWords = Record<keyof typeof offlineEnglish, string>;

export const offlineSpanish: OfflineWords = {
  "offline.title": "Este dispositivo no pudo conectarse con el servidor.",
  "offline.network": "Este dispositivo se conecta con el servidor a través de la red del local.",
  "offline.already_connected":
    "Si este dispositivo ya está conectado, es posible que el servidor esté apagado o que haga falta volver a instalar su certificado.",
  "offline.opens_itself": "Punto de venta se abre solo cuando responde el servidor.",
  "trust.open_setup": "Ver cómo hacerlo",
};

export const offlineCatalan: OfflineWords = {
  "offline.title": "Aquest dispositiu no s’ha pogut connectar al servidor.",
  "offline.network": "Aquest dispositiu es connecta al servidor a través de la xarxa del local.",
  "offline.already_connected":
    "Si aquest dispositiu ja està connectat, pot ser que el servidor estigui apagat o que calgui tornar a instal·lar\u2011ne el certificat.",
  "offline.opens_itself": "Punt de venda s’obre sol quan el servidor respon.",
  "trust.open_setup": "Mostra’m com fer-ho",
};

export const offlineValencian: Partial<OfflineWords> = {
  "offline.title": "Este dispositiu no s’ha pogut connectar al servidor.",
  "offline.network": "Este dispositiu es connecta al servidor a través de la xarxa del local.",
  "offline.already_connected":
    "Si este dispositiu ja està connectat, pot ser que el servidor estiga apagat o que calga tornar a instal·lar\u2011ne el certificat.",
  "offline.opens_itself": "Punt de venda s’obri sol quan el servidor respon.",
};

export const offlineGalician: OfflineWords = {
  "offline.title": "Este dispositivo non se puido conectar ao servidor.",
  "offline.network": "Este dispositivo conéctase ao servidor a través da rede do local.",
  "offline.already_connected":
    "Se este dispositivo xa está conectado, pode que o servidor estea apagado ou que haxa que volver instalar o seu certificado.",
  "offline.opens_itself": "O Punto de venda ábrese automaticamente cando responde o servidor.",
  "trust.open_setup": "Móstrame como facelo",
};

export const offlinePagesWords = {
  "en-GB": offlineEnglish,
  "es-ES": offlineSpanish,
  "ca-ES": offlineCatalan,
  "ca-ES-valencia": { ...offlineCatalan, ...offlineValencian },
  "gl-ES": offlineGalician,
} satisfies Record<string, OfflineWords>;
