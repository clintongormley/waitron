import { formatAbsoluteDate } from "@waitron/shared/src/date-time.js";

export type PackLocale = "en" | "es";
export type PartKind = "bucket";

const COVER_LOCALES = ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const;
export type PackCoverLocale = (typeof COVER_LOCALES)[number];

const catalanModes = { demo: "Demostració", prepare: "Preparació", live: "En servei" };
const spanishModes = { demo: "Demostración", prepare: "Preparación", live: "En vivo" };
export const SETUP_PACK_MODE = {
  en: { demo: "Demo", prepare: "Preparation", live: "Live" },
  es: spanishModes,
  "ca-ES": catalanModes,
  "ca-ES-valencia": catalanModes,
  "gl-ES": { ...spanishModes, live: "En servizo" },
} satisfies Record<PackCoverLocale, Record<"demo" | "prepare" | "live", string>>;

export function recoveryPackFileName(mode?: string, keyName?: string, number?: number): string {
  return (
    ["waitron-recovery-pack", mode, keyName?.replace(" · ", "-"), number]
      .filter(Boolean)
      .join("-") + ".pdf"
  );
}

export const SETUP_PACK_LEAD = {
  en: "You need this recovery pack to open your backups. Keep it somewhere safe, away from the box.",
  es: "Necesitas este paquete de recuperación para abrir tus copias de seguridad. Guárdalo en un lugar seguro, lejos del servidor.",
  "ca-ES":
    "Necessites aquest paquet de recuperació per obrir les còpies de seguretat. Guarda’l en un lloc segur, lluny del servidor.",
  "ca-ES-valencia":
    "Necessites este paquet de recuperació per a obrir les còpies de seguretat. Guarda’l en un lloc segur, lluny del servidor.",
  "gl-ES":
    "Necesitas este paquete de recuperación para abrir as copias de seguridade. Gárdao nun lugar seguro, lonxe do servidor.",
  "eu-ES":
    "Berreskuratze-pakete hau behar duzu segurtasun-kopiak irekitzeko. Gorde leku seguru batean, Waitron zerbitzaritik urrun.",
} satisfies Record<PackCoverLocale | "eu-ES", string>;

export const PACK_DOWNLOADED = {
  en: "Download started.",
  es: "Descarga iniciada.",
  "ca-ES": "Descàrrega iniciada.",
  "ca-ES-valencia": "Descàrrega iniciada.",
  "gl-ES": "Descarga iniciada.",
  "eu-ES": "Deskarga hasi da.",
} satisfies Record<PackCoverLocale | "eu-ES", string>;

export const PACK_WARNING = {
  en: "This recovery pack is shown only once.",
  es: "Este paquete de recuperación solo se muestra una vez.",
  "ca-ES": "Aquest paquet de recuperació només es mostra una vegada.",
  "ca-ES-valencia": "Este paquet de recuperació només es mostra una vegada.",
  "gl-ES": "Este paquete de recuperación só se amosa unha vez.",
  "eu-ES": "Berreskuratze-pakete hau behin bakarrik erakusten da.",
} satisfies Record<PackCoverLocale | "eu-ES", string>;

export const PACK_KEY_LABEL = {
  en: "Master key · generated on {date}",
  es: "Clave maestra · generada el {date}",
  "ca-ES": "Clau mestra · generada el {date}",
  "ca-ES-valencia": "Clau mestra · generada el {date}",
  "gl-ES": "Chave mestra · xerada o {date}",
  "eu-ES": "Gako nagusia · {date}n sortua",
} satisfies Record<PackCoverLocale | "eu-ES", string>;

export function packKeyDate(name: string, locale: string): string {
  return formatAbsoluteDate(name.slice(0, 10), locale);
}

export function isPackCoverLocale(locale: unknown): locale is PackCoverLocale {
  return COVER_LOCALES.some((candidate) => locale === candidate);
}

export function packCoverLocaleFor(locale: string): PackCoverLocale {
  return isPackCoverLocale(locale) ? locale : locale.startsWith("es") ? "es" : "en";
}

/** Where one kind of copy is, and what to choose to open it. */
type CopyWords = { label: string; say: string };

type RecoveryWords = {
  heading: string;
  spare: string;
  cloudStart: string;
  /** Printed as a numbered list. */
  steps: string[];
  places: (day: string) => string;
  continuous: CopyWords;
  scheduled: CopyWords;
  cloud: CopyWords;
  boxFolder: CopyWords;
  boxFolderOnly: string;
  none: string;
  unreadable: string;
  tooLong: string;
  unprintable: string;
  fields: Record<"storage" | "address" | "bucket" | "region" | "folder", string>;
};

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
  recovery: RecoveryWords;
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
      bucket: "Live backup",
    },
    failedTitle: (part) => `${part}: could not be drawn`,
    recovery: {
      heading: "If the box has failed or is lost",
      spare: "If you have a spare box, scan the QR code on it instead of following these steps.",
      cloudStart: "To start in Waitron Cloud, scan the code above on the right.",
      steps: [
        "Install Waitron on a new box and open its setup page.",
        "Accept your browser's warning and choose Join or recover.",
        "Open one of your copies. If there is a live backup, try it first.",
        "When it asks for the master key, type the key above or scan its code.",
        "Choose Review backup, check it, then choose Restore backup.",
      ],
      places: (day) => `Where your copies were on ${day}`,
      continuous: {
        label: "Live backup",
        say: "Choose Restore from my backup location. You also need the access keys from your storage provider.",
      },
      scheduled: {
        label: "Scheduled backups, off-box storage",
        say: "Choose Restore from my backup location. You also need the access keys from your storage provider.",
      },
      cloud: {
        label: "Scheduled backups, Waitron Cloud",
        say: "Choose Restore from backup, then Restore from Waitron Cloud. You need to sign in to Waitron Cloud.",
      },
      boxFolder: {
        label: "Scheduled backups, box's folder",
        say: "The copies in the box's own folder are lost with it.",
      },
      boxFolderOnly: "There is no copy away from the box.",
      none: "No copies were set up when this pack was made. Once they are, print a new pack from Backups.",
      unreadable: "The places could not be read when this pack was made.",
      tooLong: "The places are too long to print.",
      unprintable: "The places have characters that cannot be printed here.",
      fields: {
        storage: "Storage",
        address: "Storage address",
        bucket: "Bucket name",
        region: "Region",
        folder: "Folder",
      },
    },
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
      bucket: "Copia en directo",
    },
    failedTitle: (part) => `${part}: no se pudo generar`,
    recovery: {
      heading: "Si el servidor ha fallado o se ha perdido",
      spare:
        "Si tienes un servidor de reserva, escanea su código QR en lugar de seguir estos pasos.",
      cloudStart:
        "Para iniciar el local en Waitron Cloud, escanea el código de arriba a la derecha.",
      steps: [
        "Instala Waitron en un servidor nuevo y abre su página de instalación.",
        "Acepta el aviso del navegador y elige Unirse o recuperar.",
        "Abre una de tus copias. Si hay copia en directo, prueba primero con ella.",
        "Cuando te pida la clave maestra, escribe la de arriba o escanea su código.",
        "Elige Revisar copia, compruébala y elige Restaurar la copia.",
      ],
      places: (day) => `Dónde estaban tus copias el ${day}`,
      continuous: {
        label: "Copia en directo",
        say: "Elige Restaurar desde mi ubicación de la copia de seguridad. También necesitas las claves de acceso de tu proveedor de almacenamiento.",
      },
      scheduled: {
        label: "Copias programadas, almacenamiento fuera del servidor",
        say: "Elige Restaurar desde mi ubicación de la copia de seguridad. También necesitas las claves de acceso de tu proveedor de almacenamiento.",
      },
      cloud: {
        label: "Copias programadas, Waitron Cloud",
        say: "Elige Restaurar desde una copia de seguridad y después Restaurar desde Waitron Cloud. Tienes que iniciar sesión en Waitron Cloud.",
      },
      boxFolder: {
        label: "Copias programadas, carpeta del servidor",
        say: "Las copias de la carpeta del propio servidor se pierden con él.",
      },
      boxFolderOnly: "No hay ninguna copia fuera del servidor.",
      none: "Cuando se hizo este paquete no había copias configuradas. Cuando las haya, imprime un paquete nuevo desde Copias de seguridad.",
      unreadable: "No se pudieron leer las ubicaciones cuando se hizo este paquete.",
      tooLong: "Las ubicaciones son demasiado largas para imprimirlas.",
      unprintable: "Las ubicaciones tienen caracteres que no se pueden imprimir aquí.",
      fields: {
        storage: "Almacenamiento",
        address: "Dirección de almacenamiento",
        bucket: "Nombre del bucket",
        region: "Región",
        folder: "Carpeta",
      },
    },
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
  recovery: {
    heading: "Si el servidor ha fallat o s’ha perdut",
    spare:
      "Si tens un servidor de reserva, escaneja’n el codi QR en lloc de seguir aquests passos.",
    cloudStart: "Per iniciar el local a Waitron Cloud, escaneja el codi de dalt a la dreta.",
    steps: [
      "Instal·la Waitron en un servidor nou i obre’n la pàgina de configuració.",
      "Accepta l’avís del navegador i tria Uneix-te o recupera.",
      "Obre una de les teves còpies. Si hi ha còpia en directe, prova-la primer.",
      "Quan et demani la clau mestra, escriu la de dalt o escaneja’n el codi.",
      "Tria Revisa la còpia, comprova-la i tria Restaura la còpia.",
    ],
    places: (day) => `On eren les teves còpies el ${day}`,
    continuous: {
      label: "Còpia en directe",
      say: "Tria Restaura des de la meva ubicació de la còpia de seguretat. També necessites les claus d’accés del teu proveïdor d’emmagatzematge.",
    },
    scheduled: {
      label: "Còpies programades, emmagatzematge fora del servidor",
      say: "Tria Restaura des de la meva ubicació de la còpia de seguretat. També necessites les claus d’accés del teu proveïdor d’emmagatzematge.",
    },
    cloud: {
      label: "Còpies programades, Waitron Cloud",
      say: "Tria Restaura des d’una còpia de seguretat i després Restaura des de Waitron Cloud. Has d’iniciar la sessió a Waitron Cloud.",
    },
    boxFolder: {
      label: "Còpies programades, carpeta del servidor",
      say: "Les còpies de la carpeta del mateix servidor es perden amb ell.",
    },
    boxFolderOnly: "No hi ha cap còpia fora del servidor.",
    none: "Quan es va fer aquest paquet no hi havia còpies configurades. Quan n’hi hagi, imprimeix un paquet nou des de Còpies de seguretat.",
    unreadable: "No es van poder llegir les ubicacions quan es va fer aquest paquet.",
    tooLong: "Les ubicacions són massa llargues per imprimir-les.",
    unprintable: "Les ubicacions tenen caràcters que no es poden imprimir aquí.",
    fields: {
      storage: "Emmagatzematge",
      address: "Adreça d’emmagatzematge",
      bucket: "Nom del contenidor",
      region: "Regió",
      folder: "Carpeta",
    },
  },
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
    recovery: {
      heading: "Se o servidor fallou ou se perdeu",
      spare:
        "Se tes un servidor de reserva, escanea o seu código QR en lugar de seguir estes pasos.",
      cloudStart: "Para iniciar o local en Waitron Cloud, escanea o código de arriba á dereita.",
      steps: [
        "Instala Waitron nun servidor novo e abre a súa páxina de configuración.",
        "Acepta o aviso do navegador e escolle Incorpórate ou recupera.",
        "Abre unha das túas copias. Se hai copia en directo, proba primeiro con ela.",
        "Cando che pida a chave mestra, escribe a de arriba ou escanea o seu código.",
        "Escolle Revisa a copia, compróbaa e escolle Restaura a copia.",
      ],
      places: (day) => `Onde estaban as túas copias o ${day}`,
      continuous: {
        label: "Copia en directo",
        say: "Escolle Restaura desde a miña localización das copias de seguridade. Tamén necesitas as chaves de acceso do teu provedor de almacenamento.",
      },
      scheduled: {
        label: "Copias programadas, almacenamento fóra do servidor",
        say: "Escolle Restaura desde a miña localización das copias de seguridade. Tamén necesitas as chaves de acceso do teu provedor de almacenamento.",
      },
      cloud: {
        label: "Copias programadas, Waitron Cloud",
        say: "Escolle Restaura desde unha copia de seguridade e despois Restaura desde Waitron Cloud. Tes que iniciar sesión en Waitron Cloud.",
      },
      boxFolder: {
        label: "Copias programadas, cartafol do servidor",
        say: "As copias do cartafol do propio servidor pérdense con el.",
      },
      boxFolderOnly: "Non hai ningunha copia fóra do servidor.",
      none: "Cando se fixo este paquete non había copias configuradas. Cando as haxa, imprime un paquete novo desde Copias de seguridade.",
      unreadable: "Non se puideron ler as localizacións cando se fixo este paquete.",
      tooLong: "As localizacións son demasiado longas para imprimilas.",
      unprintable: "As localizacións teñen caracteres que non se poden imprimir aquí.",
      fields: {
        storage: "Almacenamento",
        address: "Enderezo de almacenamento",
        bucket: "Nome do depósito",
        region: "Rexión",
        folder: "Cartafol",
      },
    },
  },
  "ca-ES-valencia": {
    ...packCa,
    cloudQr: (host: string) => `Inicia el local en Waitron Cloud · ${host}`,
    recovery: {
      ...packCa.recovery,
      spare:
        "Si tens un servidor de reserva, escaneja’n el codi QR en lloc de seguir estos passos.",
      cloudStart: "Per a iniciar el local en Waitron Cloud, escaneja el codi de dalt a la dreta.",
      steps: [
        "Instal·la Waitron en un servidor nou i obri’n la pàgina de configuració.",
        "Accepta l’avís del navegador i tria Unix-te o recupera.",
        "Obri una de les teues còpies. Si hi ha còpia en directe, prova-la primer.",
        "Quan et demane la clau mestra, escriu la de dalt o escaneja’n el codi.",
        "Tria Revisa la còpia, comprova-la i tria Restaura la còpia.",
      ],
      places: (day: string) => `On estaven les teues còpies el ${day}`,
      continuous: {
        label: "Còpia en directe",
        say: "Tria Restaura des de la meua ubicació de la còpia de seguretat. També necessites les claus d’accés del teu proveïdor d’emmagatzematge.",
      },
      scheduled: {
        label: "Còpies programades, emmagatzematge fora del servidor",
        say: "Tria Restaura des de la meua ubicació de la còpia de seguretat. També necessites les claus d’accés del teu proveïdor d’emmagatzematge.",
      },
      cloud: {
        label: "Còpies programades, Waitron Cloud",
        say: "Tria Restaura des d’una còpia de seguretat i després Restaura des de Waitron Cloud. Has d’iniciar la sessió en Waitron Cloud.",
      },
      none: "Quan es va fer este paquet no hi havia còpies configurades. Quan n’hi haja, imprimix un paquet nou des de Còpies de seguretat.",
      unreadable: "No es van poder llegir les ubicacions quan es va fer este paquet.",
      tooLong: "Les ubicacions són massa llargues per a imprimir-les.",
    },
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
      title: "Live backup",
      intro:
        "The box sends a live backup of the venue to your backup location. A new box rebuilt from that copy asks for this restore code.",
      codeLabel: "Restore code for the live backup",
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
      title: "Copia en directo",
      intro:
        "El servidor envía una copia en directo del local a tu ubicación de la copia de seguridad. Un servidor nuevo reconstruido desde esa copia pide este código de restauración.",
      codeLabel: "Código de restauración de la copia en directo",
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
