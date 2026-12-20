const ca = {
  "servers.handover_stop": "Atura",
  "servers.self_reset": "Restableix aquest servidor",
  "servers.self_reset_loss":
    "S’esborraran les dades del local, les còpies de seguretat locals i la connexió amb Waitron Cloud.",
  "servers.self_reset_keeps":
    "El servidor conserva el certificat. Es reinicia i obre la configuració inicial.",
  "servers.self_reset_word": "restablir",
  "servers.self_reset_confirm": "Escriu «{word}» per confirmar-ho",
} as const;
export const RESET_BOX = {
  ca,
  en: {
    "servers.handover_stop": "Stop",
    "servers.self_reset": "Reset this box",
    "servers.self_reset_loss":
      "This erases the venue’s data, local backups and Waitron Cloud connection.",
    "servers.self_reset_keeps": "The box keeps its certificate. It restarts and opens Setup.",
    "servers.self_reset_word": "reset",
    "servers.self_reset_confirm": "Type “{word}” to confirm",
  },
  es: {
    "servers.handover_stop": "Parar",
    "servers.self_reset": "Restablecer este servidor",
    "servers.self_reset_loss":
      "Se borrarán los datos del local, las copias de seguridad locales y la conexión con Waitron Cloud.",
    "servers.self_reset_keeps":
      "Se conservará el certificado del servidor. El servidor se reiniciará y abrirá la configuración inicial.",
    "servers.self_reset_word": "restablecer",
    "servers.self_reset_confirm": "Escribe «{word}» para confirmar",
  },
  va: {
    ...ca,
    "servers.handover_stop": "Para",
    "servers.self_reset": "Restablix este servidor",
    "servers.self_reset_keeps":
      "El servidor conserva el certificat. Es reinicia i obri la configuració inicial.",
    "servers.self_reset_confirm": "Escriu «{word}» per a confirmar-ho",
  },
  gl: {
    "servers.handover_stop": "Detén",
    "servers.self_reset": "Restablece este servidor",
    "servers.self_reset_loss":
      "Isto borra os datos do local, as copias de seguridade locais e a conexión con Waitron Cloud.",
    "servers.self_reset_keeps":
      "O servidor conserva o certificado. Reiníciase e abre a configuración inicial.",
    "servers.self_reset_word": "restablecer",
    "servers.self_reset_confirm": "Escribe «{word}» para confirmar",
  },
} as const;
