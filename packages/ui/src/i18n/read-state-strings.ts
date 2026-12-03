const readStateEnglish = { waiting: "Still waiting for the box…", retry: "Try again" };
const readStateSpanish = { waiting: "Esperando al servidor…", retry: "Reintentar" };

export function readStateCopy(locale: string) {
  return /^es(?:-|$)/i.test(locale) ? readStateSpanish : readStateEnglish;
}
