const catalan = {
  "backup.download.notice_failed": "No s’ha pogut preparar el fitxer de la còpia de seguretat.",
  "backup.download.refused.over_limit":
    "La còpia supera els 4\u00a0GB, el màxim que es pot descarregar.",
  "backup.download.refused.no_room":
    "El servidor no té prou espai lliure per preparar el fitxer de la còpia.",
  "backup.download.refused.no_key":
    "El fitxer no s’ha preparat perquè el servidor no té cap clau de les còpies.",
  "backup.download.refused.older_key":
    "El fitxer no s’ha preparat perquè les còpies del servidor encara fan servir la clau anterior.",
};
export const BACKUP_FAILURES = {
  "ca-ES": catalan,
  "en-GB": {
    "backup.download.notice_failed": "The backup file could not be prepared.",
    "backup.download.refused.over_limit":
      "The backup is over 4\u00a0GB, the most you can download.",
    "backup.download.refused.no_room":
      "The box does not have enough free space to prepare the backup file.",
    "backup.download.refused.no_key":
      "The file was not prepared because this box holds no backup key.",
    "backup.download.refused.older_key":
      "The file was not prepared because the box's backups still use the previous backup key.",
  },
  "es-ES": {
    "backup.download.notice_failed": "No se pudo preparar el archivo de la copia de seguridad.",
    "backup.download.refused.over_limit":
      "La copia supera los 4\u00a0GB, el máximo que se puede descargar.",
    "backup.download.refused.no_room":
      "El servidor no tiene espacio libre suficiente para preparar el archivo de la copia.",
    "backup.download.refused.no_key":
      "El archivo no se ha preparado porque este servidor no tiene clave de las copias.",
    "backup.download.refused.older_key":
      "El archivo no se ha preparado porque las copias del servidor siguen usando la clave anterior.",
  },
  "ca-ES-valencia": {
    ...catalan,
    "backup.download.refused.no_room":
      "El servidor no té prou espai lliure per a preparar el fitxer de la còpia.",
  },
  "gl-ES": {
    "backup.download.notice_failed": "Non se puido preparar o ficheiro da copia de seguridade.",
    "backup.download.refused.over_limit":
      "A copia supera os 4\u00a0GB, o máximo que se pode descargar.",
    "backup.download.refused.no_room":
      "O servidor non ten espazo libre suficiente para preparar o ficheiro da copia.",
    "backup.download.refused.no_key":
      "O ficheiro non se preparou porque este servidor non ten chave das copias.",
    "backup.download.refused.older_key":
      "O ficheiro non se preparou porque as copias do servidor seguen usando a chave anterior.",
  },
};
