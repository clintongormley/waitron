// Vite's config uses these words to write the offline page. Keep them independent of the app catalogue.
export const offlineEnglish = {
  "offline.title": "This device could not reach the box.",
  "offline.network": "This device uses the venue's network to reach the box.",
  "offline.already_connected":
    "If this device is already connected, the box may be switched off or its certificate may need installing again.",
  "offline.opens_itself": "Point of Sale opens by itself when the box answers.",
  "trust.open_setup": "Show me how",
} as const;

export const offlineSpanish: Record<keyof typeof offlineEnglish, string> = {
  "offline.title": "Este dispositivo no pudo conectarse con el servidor.",
  "offline.network": "Este dispositivo se conecta con el servidor a través de la red del local.",
  "offline.already_connected":
    "Si este dispositivo ya está conectado, es posible que el servidor esté apagado o que haga falta volver a instalar su certificado.",
  "offline.opens_itself": "Punto de venta se abre solo cuando responde el servidor.",
  "trust.open_setup": "Ver cómo hacerlo",
};
