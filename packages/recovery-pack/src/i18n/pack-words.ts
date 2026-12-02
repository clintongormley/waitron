export type PackLocale = "en" | "es" | "ca-ES" | "ca-ES-valencia";
export type PartKind = "bucket";

type Words = {
  title: string;
  heading: (venue: string) => string;
  masterKeyLabel: (keyName: string) => string;
  masterKeyQr: string;
  cloudQr: (host: string) => string;
  header: (venue: string, number: number, day: string) => string;
  page: (n: number, of: number) => string;
  part: Record<PartKind, string>;
  failedTitle: (part: string) => string;
};

const packCa: Words = {
  title: "Paquet de recuperació de Waitron",
  heading: (venue) => `Paquet de recuperació de Waitron · ${venue}`,
  masterKeyLabel: (keyName) => `Clau mestra · ${keyName}`,
  masterKeyQr: "Clau mestra",
  cloudQr: (host) => `Inicia el local a Waitron Cloud · ${host}`,
  header: (venue, number, day) => `${venue} · Paquet de recuperació ${number} · ${day}`,
  page: (n, of) => `Pàgina ${n} de ${of}`,
  part: { bucket: "Còpia al contenidor" },
  failedTitle: (part) => `${part}: no s’ha pogut generar`,
};

export const PACK_WORDS: Record<PackLocale, Words> = {
  en: {
    title: "Waitron recovery pack",
    heading: (venue) => `Waitron recovery pack · ${venue}`,
    masterKeyLabel: (keyName) => `Master key · ${keyName}`,
    masterKeyQr: "Master key",
    cloudQr: (host) => `Start the venue in Waitron Cloud · ${host}`,
    header: (venue, number, day) => `${venue} · Recovery pack ${number} · ${day}`,
    page: (n, of) => `Page ${n} of ${of}`,
    part: {
      bucket: "Bucket copy",
    },
    failedTitle: (part) => `${part}: could not be drawn`,
  },
  es: {
    title: "Paquete de recuperación de Waitron",
    heading: (venue) => `Paquete de recuperación de Waitron · ${venue}`,
    masterKeyLabel: (keyName) => `Clave maestra · ${keyName}`,
    masterKeyQr: "Clave maestra",
    cloudQr: (host) => `Iniciar el local en Waitron Cloud · ${host}`,
    header: (venue, number, day) => `${venue} · Paquete de recuperación ${number} · ${day}`,
    page: (n, of) => `Página ${n} de ${of}`,
    part: {
      bucket: "Copia en el bucket",
    },
    failedTitle: (part) => `${part}: no se pudo generar`,
  },
  "ca-ES": packCa,
  "ca-ES-valencia": {
    ...packCa,
    cloudQr: (host) => `Inicia el local en Waitron Cloud · ${host}`,
    part: { bucket: "Còpia en el contenidor" },
  },
};

/** The words of the pages the server builds for each part, and of a part that failed. */
export type PartFailure = { what: string; todo: string };

type PartWords = {
  bucket: {
    title: string;
    intro: string;
    codeLabel: string;
    bucketRow: string;
    steps: string[];
  };
  keyRow: string;
  keyChangedOn: (day: string) => string;
  /** Keyed by the refusal's real code. */
  failures: Record<string, PartFailure>;
  general: PartFailure;
};

const partCa: PartWords = {
  bucket: {
    title: "Còpia al contenidor",
    intro:
      "El servidor envia una còpia contínua de les dades del restaurant al teu contenidor. Si recuperes el restaurant en un servidor nou a partir d’aquesta còpia, el servidor et demanarà aquest codi de restauració.",
    codeLabel: "Codi de restauració de la còpia del contenidor",
    bucketRow: "Contenidor",
    steps: [
      "1. Instal·la Waitron al servidor nou i obre’n la pàgina de configuració.",
      "2. Tria «Restaura des del meu contenidor».",
      "3. Tria aquest PDF com a fitxer del paquet de recuperació. També pots llegir el codi amb la càmera del mòbil i enganxar-lo.",
    ],
  },
  keyRow: "Clau de xifratge de les còpies de seguretat",
  keyChangedOn: (day) => `canviada el ${day}`,
  failures: {
    "backup.recovery_key_missing": {
      what: "El servidor no té cap clau de les còpies.",
      todo: "Obre Còpies de seguretat. A Paquet de recuperació, tria Canvia la clau de les còpies i imprimeix el paquet de recuperació.",
    },
    "backup.recovery_key_too_short": {
      what: "La clau de les còpies és massa curta per fer-la servir.",
      todo: "Obre Còpies de seguretat. A Paquet de recuperació, tria Canvia la clau de les còpies. La clau nova substitueix la curta. Després imprimeix el paquet de recuperació.",
    },
  },
  general: {
    what: "No s’ha pogut llegir aquesta part en preparar el paquet.",
    todo: "Revisa Còpies de seguretat i imprimeix el paquet de recuperació.",
  },
};

export const PART_WORDS: Record<PackLocale, PartWords> = {
  en: {
    bucket: {
      title: "Bucket copy",
      intro:
        "The box sends a continuous copy of the venue to your bucket. A new box rebuilt from that copy asks for this restore code.",
      codeLabel: "Restore code for the bucket copy",
      bucketRow: "Bucket",
      steps: [
        "1. Install Waitron on the new box and open its setup page.",
        "2. Choose Restore from my bucket.",
        "3. Choose this PDF as the recovery pack file. Or read the code with a phone's camera and paste it.",
      ],
    },
    keyRow: "Backup encryption key",
    keyChangedOn: (day) => `changed on ${day}`,
    failures: {
      "backup.recovery_key_missing": {
        what: "The box has no backup key.",
        todo: "Use Backups → Recovery pack → Change the backup key, then print the recovery pack.",
      },
      "backup.recovery_key_too_short": {
        what: "The backup key is too short to use.",
        todo: "Use Backups → Recovery pack → Change the backup key: the new key replaces the short one. Then print the recovery pack.",
      },
    },
    general: {
      what: "This part could not be read when this pack was made.",
      todo: "Check Backups and print the recovery pack.",
    },
  },
  es: {
    bucket: {
      title: "Copia en el bucket",
      intro:
        "El servidor envía una copia continua del local a tu bucket. Un servidor nuevo reconstruido desde esa copia pide este código de restauración.",
      codeLabel: "Código de restauración de la copia en el bucket",
      bucketRow: "Bucket",
      steps: [
        "1. Instala Waitron en el servidor nuevo y abre su página de instalación.",
        "2. Elige Restaurar desde mi bucket.",
        "3. Elige este PDF como archivo del paquete de recuperación. O lee el código con la cámara de un móvil y pégalo.",
      ],
    },
    keyRow: "Clave de cifrado de copias",
    keyChangedOn: (day) => `cambiada el ${day}`,
    failures: {
      "backup.recovery_key_missing": {
        what: "El servidor no tiene clave de las copias.",
        todo: "Usa Copias de seguridad → Paquete de recuperación → Cambiar la clave de las copias y después imprime el paquete de recuperación.",
      },
      "backup.recovery_key_too_short": {
        what: "La clave de las copias es demasiado corta para usarla.",
        todo: "Usa Copias de seguridad → Paquete de recuperación → Cambiar la clave de las copias: la clave nueva sustituye a la corta. Después imprime el paquete de recuperación.",
      },
    },
    general: {
      what: "Esta parte no se pudo leer cuando se hizo este paquete.",
      todo: "Revisa Copias de seguridad e imprime el paquete de recuperación.",
    },
  },
  "ca-ES": partCa,
  "ca-ES-valencia": {
    ...partCa,
    bucket: {
      ...partCa.bucket,
      title: "Còpia en el contenidor",
      intro:
        "El servidor envia una còpia contínua de les dades del restaurant al teu contenidor. Si recuperes el restaurant en un servidor nou a partir d’esta còpia, el servidor et demanarà este codi de restauració.",
      steps: [
        "1. Instal·la Waitron en el servidor nou i obri’n la pàgina de configuració.",
        partCa.bucket.steps[1]!,
        "3. Tria este PDF com a fitxer del paquet de recuperació. També pots llegir el codi amb la càmera del mòbil i apegar-lo.",
      ],
    },
    failures: {
      ...partCa.failures,
      "backup.recovery_key_missing": {
        ...partCa.failures["backup.recovery_key_missing"]!,
        todo: "Obri Còpies de seguretat. En Paquet de recuperació, tria Canvia la clau de les còpies i imprimix el paquet de recuperació.",
      },
      "backup.recovery_key_too_short": {
        what: "La clau de les còpies és massa curta per a fer-la servir.",
        todo: "Obri Còpies de seguretat. En Paquet de recuperació, tria Canvia la clau de les còpies. La clau nova substituïx la curta. Després imprimix el paquet de recuperació.",
      },
    },
    general: {
      what: "No s’ha pogut llegir esta part en preparar el paquet.",
      todo: "Revisa Còpies de seguretat i imprimix el paquet de recuperació.",
    },
  },
};
