export type PackLocale = "en" | "es";
export type PartKind = "bucket";

const COVER_LOCALES = ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const;
export type PackCoverLocale = (typeof COVER_LOCALES)[number];

const catalanModes = { demo: "Demostració", prepare: "Preparació", live: "Real" };
const spanishModes = { demo: "Demostración", prepare: "Preparación", live: "En vivo" };
export const SETUP_PACK_MODE = {
  en: { demo: "Demo", prepare: "Preparation", live: "Live" },
  es: spanishModes,
  "ca-ES": catalanModes,
  "ca-ES-valencia": catalanModes,
  "gl-ES": spanishModes,
} satisfies Record<PackCoverLocale, Record<"demo" | "prepare" | "live", string>>;

export function recoveryPackFileName(mode?: string, keyName?: string, number?: number): string {
  return (
    ["waitron-recovery-pack", mode, keyName?.replace(" · ", "-"), number]
      .filter(Boolean)
      .join("-") + ".pdf"
  );
}

export const SETUP_PACK_LEAD: Record<PackCoverLocale, string> = {
  en: "Download, print or copy the master key, then keep it somewhere safe, away from this box.",
  es: "Descarga, imprime o copia la clave maestra y guárdala en un lugar seguro, lejos de este servidor.",
  "ca-ES":
    "Descarrega, imprimeix o copia la clau mestra i guarda-la en un lloc segur, lluny d’aquest servidor.",
  "ca-ES-valencia":
    "Descarrega, imprimix o copia la clau mestra i guarda-la en un lloc segur, lluny d’este servidor.",
  "gl-ES":
    "Descarga, imprime ou copia a chave mestra e gárdaa nun lugar seguro, lonxe deste servidor.",
};

export function isPackCoverLocale(locale: unknown): locale is PackCoverLocale {
  return COVER_LOCALES.some((candidate) => locale === candidate);
}

export function packCoverLocaleFor(locale: string): PackCoverLocale {
  return isPackCoverLocale(locale) ? locale : locale.startsWith("es") ? "es" : "en";
}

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

const shippedPackWords: Record<PackLocale, Words> = {
  en: {
    title: "Waitron recovery pack",
    heading: (venue) => `Waitron recovery pack · ${venue}`,
    masterKeyLabel: (keyName) => `Master key · ${keyName}`,
    masterKeyQr: "Master key",
    cloudQr: (host) => `Start the venue in Waitron Cloud · ${host}`,
    header: (venue, number, day) => `${venue} · Recovery pack ${number} · ${day}`,
    page: (n, of) => `Page ${n} of ${of}`,
    part: {
      bucket: "Continuous copy",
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
      bucket: "Copia continua",
    },
    failedTitle: (part) => `${part}: no se pudo generar`,
  },
};

// The server draws only the cover in these languages, so part pages use English wording.
const packCa: Words = {
  ...shippedPackWords.en,
  title: "Paquet de recuperació de Waitron",
  heading: (venue) => `Paquet de recuperació de Waitron · ${venue}`,
  masterKeyLabel: (keyName) => `Clau mestra · ${keyName}`,
  masterKeyQr: "Clau mestra",
  cloudQr: (host) => `Inicia el local a Waitron Cloud · ${host}`,
};

export const PACK_WORDS = {
  ...shippedPackWords,
  "ca-ES": packCa,
  "gl-ES": {
    ...shippedPackWords.en,
    title: "Paquete de recuperación de Waitron",
    heading: (venue) => `Paquete de recuperación de Waitron · ${venue}`,
    masterKeyLabel: (keyName) => `Chave mestra · ${keyName}`,
    masterKeyQr: "Chave mestra",
    cloudQr: (host) => `Inicia o local en Waitron Cloud · ${host}`,
  },
  "ca-ES-valencia": {
    ...packCa,
    cloudQr: (host: string) => `Inicia el local en Waitron Cloud · ${host}`,
  },
} satisfies Record<PackCoverLocale, Words>;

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

export const PART_WORDS: Record<PackLocale, PartWords> = {
  en: {
    bucket: {
      title: "Continuous copy",
      intro:
        "The box sends a continuous copy of the venue to your backup location. A new box rebuilt from that copy asks for this restore code.",
      codeLabel: "Restore code for the continuous copy",
      bucketRow: "Backup location",
      steps: [
        "1. Install Waitron on the new box and open its setup page.",
        "2. Choose Restore from my backup location.",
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
      title: "Copia continua",
      intro:
        "El servidor envía una copia continua del local a tu ubicación de la copia de seguridad. Un servidor nuevo reconstruido desde esa copia pide este código de restauración.",
      codeLabel: "Código de restauración de la copia continua",
      bucketRow: "Ubicación de la copia de seguridad",
      steps: [
        "1. Instala Waitron en el servidor nuevo y abre su página de instalación.",
        "2. Elige Restaurar desde mi ubicación de la copia de seguridad.",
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
};
