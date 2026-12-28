export function settingsSpare(locale: string) {
  if (locale.startsWith("ca")) {
    const valencian = locale === "ca-ES-valencia";
    const box = valencian ? "este servidor" : "aquest servidor";
    return {
      unsentOne: `${valencian ? "Este" : "Aquest"} servidor no té confirmació de l’Agència Tributària per a 1 registre de facturació. Després del canvi, el servidor de reserva l’envia si ja en té una còpia. Si no, el registre només és en ${box} i no s’envia.`,
      unsentMany: `${valencian ? "Este" : "Aquest"} servidor no té confirmació de l’Agència Tributària per a {count} registres de facturació. Després del canvi, el servidor de reserva envia els que ja té copiats. Els altres només són en ${box} i no s’envien.`,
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
      unsentOne:
        "Este servidor non ten confirmación da Axencia Tributaria para 1 rexistro de facturación. Tras o cambio, o servidor de reserva envíao se xa ten unha copia. Se non, o rexistro só está neste servidor e non se envía.",
      unsentMany:
        "Este servidor non ten confirmación da Axencia Tributaria para {count} rexistros de facturación. Tras o cambio, o servidor de reserva envía aqueles dos que xa ten copia. Os demais só están neste servidor e non se envían.",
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
      unsentOne:
        "Zerbitzari honek ez du Zerga Agentziaren baieztapenik jaso fakturazio-erregistro baterako. Aldatu ondoren, ordezko zerbitzariak erregistroa bidaltzen du lehendik kopia bat badu. Bestela, erregistroa zerbitzari honetan bakarrik dago eta ez da bidaltzen.",
      unsentMany:
        "Zerbitzari honek ez du Zerga Agentziaren baieztapenik jaso {count} fakturazio-erregistrotarako. Aldatu ondoren, ordezko zerbitzariak lehendik kopiatuta dituenak bidaltzen ditu. Gainerakoak zerbitzari honetan bakarrik daude eta ez dira bidaltzen.",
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
        unsentOne:
          "Este servidor no tiene confirmación de la Agencia Tributaria para 1 registro de facturación. Tras el cambio, el servidor de reserva lo envía si ya tiene una copia. Si no, el registro solo está en este servidor y no se envía.",
        unsentMany:
          "Este servidor no tiene confirmación de la Agencia Tributaria para {count} registros de facturación. Tras el cambio, el servidor de reserva envía aquellos de los que ya tiene copia. Los demás solo están en este servidor y no se envían.",
        title: "Cambia al servidor de reserva",
        steps: [
          "Apaga este servidor.",
          "Escanea el código QR del servidor de reserva con una caja o un móvil de la red del restaurante.",
        ],
        alternative: "O restaura los ajustes",
        stopped: "Este servidor no se puede usar.",
      }
    : {
        unsentOne:
          "This box has no confirmation from the tax agency for 1 invoice record. After the switch, the spare box sends it if it already has a copy. If not, the record is only on this box and is not sent.",
        unsentMany:
          "This box has no confirmation from the tax agency for {count} invoice records. After the switch, the spare box sends those it already has a copy of. Any others are only on this box and are not sent.",
        title: "Switch to the spare box",
        steps: [
          "Shut down this box.",
          "Scan the QR code on the spare box with a till or phone on the restaurant's network.",
        ],
        alternative: "Or restore the settings",
        stopped: "This box cannot be used.",
      };
}
