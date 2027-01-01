import type { SupportedLocale } from "@waitron/shared";

export const activityWords = {
  "en-GB": {
    backups: "Saved settings: Backups",
    archiveRemoved: "Removed the connection to the backup storage",
    box: "The box",
    download: "Downloaded a backup",
  },
  "es-ES": {
    backups: "Ajustes guardados: Copias de seguridad",
    archiveRemoved: "Conexión con el almacenamiento de copias eliminada",
    box: "El servidor",
    download: "Copia de seguridad descargada",
  },
  "ca-ES": {
    backups: "Configuració desada: Còpies de seguretat",
    archiveRemoved: "Connexió amb l’emmagatzematge de còpies eliminada",
    box: "El servidor",
    download: "Còpia de seguretat baixada",
  },
  "ca-ES-valencia": {
    backups: "Configuració guardada: Còpies de seguretat",
    archiveRemoved: "Connexió amb l’emmagatzematge de còpies eliminada",
    box: "El servidor",
    download: "Còpia de seguretat baixada",
  },
  "gl-ES": {
    backups: "Axustes gardados: Copias de seguridade",
    archiveRemoved: "Conexión co almacenamento de copias eliminada",
    box: "O servidor",
    download: "Copia de seguridade descargada",
  },
} satisfies Record<SupportedLocale, Record<string, string>>;
