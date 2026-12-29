import { BOX_CANNOT_START } from "@waitron/shared";

const shared = (locale: keyof typeof BOX_CANNOT_START) => {
  const { switchToSpare: title, shutDown, scanSpare, unusable: stopped } = BOX_CANNOT_START[locale];
  return { title, steps: [shutDown, scanSpare], stopped };
};

export function settingsSpare(locale: string) {
  if (locale.startsWith("ca")) {
    const valencian = locale === "ca-ES-valencia";
    const box = valencian ? "este servidor" : "aquest servidor";
    return {
      unsentOne: `${valencian ? "Este" : "Aquest"} servidor no té confirmació de l’Agència Tributària per a 1 registre de facturació. Després del canvi, el servidor de reserva l’envia si ja en té una còpia. Si no, el registre només és en ${box} i no s’envia.`,
      unsentMany: `${valencian ? "Este" : "Aquest"} servidor no té confirmació de l’Agència Tributària per a {count} registres de facturació. Després del canvi, el servidor de reserva envia els que ja té copiats. Els altres només són en ${box} i no s’envien.`,
      alternative: "O restaura la configuració",
      ...shared(valencian ? "ca-ES-valencia" : "ca-ES"),
    };
  }
  if (locale.startsWith("gl"))
    return {
      unsentOne:
        "Este servidor non ten confirmación da Axencia Tributaria para 1 rexistro de facturación. Tras o cambio, o servidor de reserva envíao se xa ten unha copia. Se non, o rexistro só está neste servidor e non se envía.",
      unsentMany:
        "Este servidor non ten confirmación da Axencia Tributaria para {count} rexistros de facturación. Tras o cambio, o servidor de reserva envía aqueles dos que xa ten copia. Os demais só están neste servidor e non se envían.",
      alternative: "Ou restaura a configuración",
      ...shared("gl-ES"),
    };
  if (locale.startsWith("eu"))
    return {
      unsentOne:
        "Zerbitzari honek ez du Zerga Agentziaren baieztapenik jaso fakturazio-erregistro baterako. Aldatu ondoren, ordezko zerbitzariak erregistroa bidaltzen du lehendik kopia bat badu. Bestela, erregistroa zerbitzari honetan bakarrik dago eta ez da bidaltzen.",
      unsentMany:
        "Zerbitzari honek ez du Zerga Agentziaren baieztapenik jaso {count} fakturazio-erregistrotarako. Aldatu ondoren, ordezko zerbitzariak lehendik kopiatuta dituenak bidaltzen ditu. Gainerakoak zerbitzari honetan bakarrik daude eta ez dira bidaltzen.",
      alternative: "Edo leheneratu ezarpenak",
      ...shared("eu-ES"),
    };
  return locale.startsWith("es")
    ? {
        unsentOne:
          "Este servidor no tiene confirmación de la Agencia Tributaria para 1 registro de facturación. Tras el cambio, el servidor de reserva lo envía si ya tiene una copia. Si no, el registro solo está en este servidor y no se envía.",
        unsentMany:
          "Este servidor no tiene confirmación de la Agencia Tributaria para {count} registros de facturación. Tras el cambio, el servidor de reserva envía aquellos de los que ya tiene copia. Los demás solo están en este servidor y no se envían.",
        alternative: "O restaura los ajustes",
        ...shared("es-ES"),
      }
    : {
        unsentOne:
          "This box has no confirmation from the tax agency for 1 invoice record. After the switch, the spare box sends it if it already has a copy. If not, the record is only on this box and is not sent.",
        unsentMany:
          "This box has no confirmation from the tax agency for {count} invoice records. After the switch, the spare box sends those it already has a copy of. Any others are only on this box and are not sent.",
        alternative: "Or restore the settings",
        ...shared("en-GB"),
      };
}
