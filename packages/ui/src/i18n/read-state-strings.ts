const readStateEnglish = { waiting: "Still waiting for the box…", retry: "Try again" };
const readStateSpanish = { waiting: "Todavía esperando al servidor…", retry: "Reintentar" };

export function readStateCopy(locale: string) {
  return locale === "es" || locale === "es-ES" ? readStateSpanish : readStateEnglish;
}
