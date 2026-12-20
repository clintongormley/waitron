export const ATTENDANCE_EMAIL_WORDS = {
  en: {
    missingBoth: "clock in or out",
    missingIn: "clock in",
    missingOut: "clock out",
    subject: "Missing clock times: {businessDay}",
    text: "On {businessDay} at {venueName}, you did not {missing}. Fix your hours at your next clock-in.",
  },
  es: {
    missingBoth: "fichar la entrada o la salida",
    missingIn: "fichar la entrada",
    missingOut: "fichar la salida",
    subject: "Fichajes pendientes: {businessDay}",
    text: "El {businessDay}, en {venueName}, faltó {missing}. Corrige las horas en tu próximo fichaje de entrada.",
  },
  "ca-ES": {
    missingBoth: "fitxar l’entrada o la sortida",
    missingIn: "fitxar l’entrada",
    missingOut: "fitxar la sortida",
    subject: "Fitxatges pendents: {businessDay}",
    text: "El {businessDay}, a {venueName}, et va faltar {missing}. Corregeix les hores quan tornis a fitxar l’entrada.",
  },
  "ca-ES-valencia": {
    missingBoth: "fitxar l’entrada o l’eixida",
    missingOut: "fitxar l’eixida",
    text: "El {businessDay}, a {venueName}, et va faltar {missing}. Corregix les hores quan tornes a fitxar l’entrada.",
  },
} as const;
