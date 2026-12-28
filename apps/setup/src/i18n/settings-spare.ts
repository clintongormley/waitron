export function settingsSpare(locale: string) {
  return locale.startsWith("es")
    ? {
        title: "Cambia al servidor de reserva",
        steps: [
          "Apaga este servidor.",
          "Escanea el código QR del servidor de reserva con una caja o un móvil de la red del restaurante.",
        ],
        alternative: "O restaura los ajustes",
        stopped: "Este servidor no se puede usar.",
      }
    : {
        title: "Switch to the spare box",
        steps: [
          "Shut down this box.",
          "Scan the QR code on the spare box with a till or phone on the restaurant's network.",
        ],
        alternative: "Or restore the settings",
        stopped: "This box cannot be used.",
      };
}
