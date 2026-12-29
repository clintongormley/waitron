const ca = {
  "servers.self_reset_environment":
    "Aquí només es poden restablir servidors en mode Demostració o Preparació.",
  "servers.self_reset_local": "El servidor no es pot restablir des d’aquesta adreça.",
  "servers.self_reset_joined":
    "Aquest servidor no es pot restablir aquí perquè es va incorporar a un altre.",
  "servers.self_reset_other_boxes":
    "Aquest servidor no es pot restablir mentre tingui aquesta funció o estigui vinculat a altres servidors.",
  "servers.self_reset_wait":
    "El servidor s’està reiniciant. La configuració inicial s’obrirà quan el servidor estigui a punt.",
  "servers.self_reset_timeout": "El servidor triga més del previst.",
  "servers.handover_stop": "Atura",
  "servers.self_reset": "Restableix aquest servidor",
  "servers.self_reset_loss":
    "S’esborraran les dades del restaurant, les còpies de seguretat d’aquest servidor i la connexió amb Waitron Cloud.",
  "servers.self_reset_after": "El servidor es reinicia, a punt per tornar-lo a configurar.",
  "servers.self_reset_word": "restablir",
  "servers.self_reset_confirm": "Escriu «{word}» per confirmar-ho",
} as const;
export const RESET_BOX = {
  eu: {
    "servers.self_reset_environment":
      "Hemen erakustaldi edo prestaketa moduko Waitron zerbitzariak soilik berrezar daitezke.",
    "servers.self_reset_local": "Ezin da Waitron zerbitzaria helbide honetatik berrezarri.",
    "servers.self_reset_joined":
      "Ezin da Waitron zerbitzari hau hemen berrezarri beste zerbitzari batekin bat egin zuelako.",
    "servers.self_reset_other_boxes":
      "Ezin da Waitron zerbitzari hau berrezarri oraingo eginkizuna duen bitartean edo beste zerbitzari batzuei lotuta dagoen bitartean.",
    "servers.self_reset_wait":
      "Waitron zerbitzaria berrabiarazten ari da. Prest dagoenean hasierako konfigurazioa irekiko da.",
    "servers.self_reset_timeout": "Waitron zerbitzaria espero baino gehiago luzatzen ari da.",
    "servers.handover_stop": "Gelditu",
    "servers.self_reset": "Berrezarri Waitron zerbitzari hau",
    "servers.self_reset_loss":
      "Jatetxearen datuak, zerbitzari honetako segurtasun-kopiak eta Waitron Cloud-erako konexioa ezabatuko dira.",
    "servers.self_reset_after":
      "Waitron zerbitzaria berrabiarazi egingo da, berriro konfiguratzeko prest.",
    "servers.self_reset_word": "berrezarri",
    "servers.self_reset_confirm": "Idatzi «{word}» berresteko",
  },
  ca,
  en: {
    "servers.self_reset_environment": "Only Demo or Preparation boxes can be reset here.",
    "servers.self_reset_local": "The box cannot be reset from this address.",
    "servers.self_reset_joined": "This box cannot be reset here because it joined another box.",
    "servers.self_reset_other_boxes":
      "This box cannot be reset in its current role or while it is linked to other boxes.",
    "servers.self_reset_wait": "The box is restarting. Setup will open when it is ready.",
    "servers.self_reset_timeout": "The box is taking longer than expected.",
    "servers.handover_stop": "Stop",
    "servers.self_reset": "Reset this box",
    "servers.self_reset_loss":
      "This erases the restaurant's data, the backups on this box and the connection to Waitron Cloud.",
    "servers.self_reset_after": "The box restarts, ready to be set up again.",
    "servers.self_reset_word": "reset",
    "servers.self_reset_confirm": "Type “{word}” to confirm",
  },
  es: {
    "servers.self_reset_environment":
      "Aquí solo se pueden restablecer servidores en modo Demostración o Preparación.",
    "servers.self_reset_local": "El servidor no se puede restablecer desde esta dirección.",
    "servers.self_reset_joined":
      "Este servidor no se puede restablecer aquí porque se unió a otro.",
    "servers.self_reset_other_boxes":
      "Este servidor no se puede restablecer en su función actual ni mientras esté vinculado a otros servidores.",
    "servers.self_reset_wait":
      "El servidor se está reiniciando. La configuración inicial se abrirá cuando esté lista.",
    "servers.self_reset_timeout": "El servidor tarda más de lo previsto.",
    "servers.handover_stop": "Parar",
    "servers.self_reset": "Restablecer este servidor",
    "servers.self_reset_loss":
      "Se borrarán los datos del restaurante, las copias de seguridad de este servidor y la conexión con Waitron Cloud.",
    "servers.self_reset_after": "El servidor se reiniciará, listo para configurarlo de nuevo.",
    "servers.self_reset_word": "restablecer",
    "servers.self_reset_confirm": "Escribe «{word}» para confirmar",
  },
  va: {
    ...ca,
    "servers.self_reset_environment":
      "Ací només es poden restablir servidors en mode Demostració o Preparació.",
    "servers.self_reset_local": "El servidor no es pot restablir des d’esta adreça.",
    "servers.self_reset_joined":
      "Este servidor no es pot restablir ací perquè es va incorporar a un altre.",
    "servers.self_reset_other_boxes":
      "Este servidor no es pot restablir mentre tinga esta funció o estiga vinculat a altres servidors.",
    "servers.self_reset_wait":
      "El servidor s’està reiniciant. La configuració inicial s’obrirà quan el servidor estiga a punt.",
    "servers.self_reset_timeout": "El servidor tarda més del previst.",
    "servers.handover_stop": "Para",
    "servers.self_reset": "Restablix este servidor",
    "servers.self_reset_loss":
      "S’esborraran les dades del restaurant, les còpies de seguretat d’este servidor i la connexió amb Waitron Cloud.",
    "servers.self_reset_after": "El servidor es reinicia, a punt per a tornar-lo a configurar.",
    "servers.self_reset_confirm": "Escriu «{word}» per a confirmar-ho",
  },
  gl: {
    "servers.self_reset_environment":
      "Aquí só se poden restablecer servidores de Demostración ou Preparación.",
    "servers.self_reset_local": "O servidor non se pode restablecer desde este enderezo.",
    "servers.self_reset_joined":
      "Este servidor incorporouse a outro e non se pode restablecer aquí.",
    "servers.self_reset_other_boxes":
      "O servidor non se pode restablecer na súa función actual nin mentres estea ligado a outros servidores.",
    "servers.self_reset_wait":
      "O servidor está a reiniciarse. A configuración inicial abrirase cando estea lista.",
    "servers.self_reset_timeout": "O servidor está a tardar máis do previsto.",
    "servers.handover_stop": "Detén",
    "servers.self_reset": "Restablece este servidor",
    "servers.self_reset_loss":
      "Isto borra os datos do restaurante, as copias de seguridade deste servidor e a conexión con Waitron Cloud.",
    "servers.self_reset_after": "O servidor reiníciase, listo para configuralo de novo.",
    "servers.self_reset_word": "restablecer",
    "servers.self_reset_confirm": "Escribe «{word}» para confirmar",
  },
} as const;

export const RECOVERY_RESET = {
  eu: {
    full: "Ez dago nahikoa leku diskoan Waitron zerbitzari hau berrezartzeko.",
    reset_pending:
      "Ezin da Waitron zerbitzari hau berrezarri beste eragiketa bat zain dagoen bitartean.",
  },
  gl: {
    full: "Non hai espazo suficiente no disco para restablecer este servidor.",
    reset_pending: "Non se pode restablecer este servidor mentres haxa outra operación pendente.",
  },
  ca: {
    full: "No hi ha prou espai al disc per restablir aquest servidor.",
    reset_pending: "No es pot restablir aquest servidor mentre hi hagi una altra operació pendent.",
  },
  va: {
    full: "No hi ha prou espai al disc per a restablir este servidor.",
    reset_pending: "No es pot restablir este servidor mentre hi haja una altra operació pendent.",
  },
  en: {
    full: "There isn’t enough disk space to reset this box.",
    reset_pending: "This box cannot be reset while another operation is pending.",
  },
  es: {
    full: "No hay suficiente espacio en el disco para restablecer este servidor.",
    reset_pending: "No se puede restablecer este servidor mientras haya otra operación pendiente.",
  },
} as const;
