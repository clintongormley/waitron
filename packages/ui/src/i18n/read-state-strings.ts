const readStateEnglish = {
  waiting: "Still waiting for the box…",
  retry: "Try again",
  unreachable: "Can't reach the box.",
};
const readStateSpanish = {
  waiting: "Esperando al servidor…",
  retry: "Reintentar",
  unreachable: "No se puede conectar con el servidor.",
};

const readStateCatalan = {
  waiting: "Esperant el servidor…",
  retry: "Torna-ho a provar",
  unreachable: "No es pot connectar amb el servidor.",
};

const readStateGalician = {
  waiting: "Aínda agardando polo servidor…",
  retry: "Téntao de novo",
  unreachable: "Non se pode conectar co servidor.",
};

const readStateBasque = {
  waiting: "Waitron zerbitzariaren erantzunaren zain…",
  retry: "Saiatu berriro",
  unreachable: "Ezin da Waitron zerbitzariarekin konektatu.",
};

export function readStateCopy(locale: string) {
  const language = locale.toLowerCase().split("-")[0];
  if (language === "es") return readStateSpanish;
  if (language === "ca") return readStateCatalan;
  if (language === "gl") return readStateGalician;
  if (language === "eu") return readStateBasque;
  return readStateEnglish;
}
