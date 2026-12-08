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

export function readStateCopy(locale: string) {
  return locale.toLowerCase().split("-")[0] === "es" ? readStateSpanish : readStateEnglish;
}
