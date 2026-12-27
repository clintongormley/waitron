export const ATTENDANCE_EMAIL_WORDS = {
  en: {
    missingBoth: "clock in or out",
    missingIn: "clock in",
    missingOut: "clock out",
    subject: "Missing clock times: {businessDay}",
    text: "On {businessDay} at {venueName}, you did not {missing}. Fix your hours at your next clock-in.",
  },
  es: {
    missingBoth: "fichar la entrada y la salida",
    missingIn: "fichar la entrada",
    missingOut: "fichar la salida",
    subject: "Fichajes pendientes: {businessDay}",
    text: "El {businessDay}, en {venueName}, faltó {missing}. Corrige las horas en tu próximo fichaje de entrada.",
  },
  "gl-ES": {
    missingBoth: "fichar a entrada e a saída",
    missingIn: "fichar a entrada",
    missingOut: "fichar a saída",
    subject: "Fichaxes pendentes: {businessDay}",
    text: "O {businessDay}, en {venueName}, faltouche {missing}. Corrixe as horas a próxima vez que fiches a entrada.",
  },
  "ca-ES": {
    missingBoth: "fitxar ni l’entrada ni la sortida",
    missingIn: "fitxar l’entrada",
    missingOut: "fitxar la sortida",
    subject: "Fitxatges pendents: {businessDay}",
    text: "A {venueName}, el {businessDay} no vas {missing}. Corregeix les hores quan tornis a fitxar l’entrada.",
  },
  "ca-ES-valencia": {
    missingBoth: "fitxar ni l’entrada ni l’eixida",
    missingOut: "fitxar l’eixida",
    text: "A {venueName}, el {businessDay} no vas {missing}. Corregix les hores quan tornes a fitxar l’entrada.",
  },
} as const;
