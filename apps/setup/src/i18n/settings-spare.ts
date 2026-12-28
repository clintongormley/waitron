export function settingsSpare(locale: string) {
  if (locale.startsWith("ca")) {
    const valencian = locale === "ca-ES-valencia";
    return {
      title: "Canvia al servidor de reserva",
      steps: [
        valencian ? "Apaga este servidor." : "Apaga aquest servidor.",
        "Escaneja el codi QR del servidor de reserva amb una caixa o un mòbil de la xarxa del restaurant.",
      ],
      alternative: "O restaura la configuració",
      stopped: valencian
        ? "Este servidor no es pot fer servir."
        : "Aquest servidor no es pot fer servir.",
    };
  }
  if (locale.startsWith("gl"))
    return {
      title: "Cambia ao servidor de reserva",
      steps: [
        "Apaga este servidor.",
        "Escanea o código QR do servidor de reserva cun punto de venda ou un móbil da rede do restaurante.",
      ],
      alternative: "Ou restaura a configuración",
      stopped: "Este servidor non se pode usar.",
    };
  if (locale.startsWith("eu"))
    return {
      title: "Aldatu ordezko Waitron zerbitzarira",
      steps: [
        "Itzali zerbitzari hau.",
        "Eskaneatu ordezko zerbitzariaren QR kodea jatetxearen sarera konektatutako salmenta-puntuko terminal edo mugikor batekin.",
      ],
      alternative: "Edo leheneratu ezarpenak",
      stopped: "Ezin da zerbitzari hau erabili.",
    };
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
