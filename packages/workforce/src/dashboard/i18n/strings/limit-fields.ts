import { pickLocale } from "@waitron/dashboard-kit";
const labels = {
  weekdays: ["Days", "Días", "Dies", "Días", "Egunak"],
  allDay: ["All day", "Todo el día", "Tot el dia", "Todo o día", "Egun osoa"],
  startsAt: ["Start time", "Hora de inicio", "Hora d’inici", "Hora de inicio", "Hasiera-ordua"],
  endsAt: ["End time", "Hora de fin", "Hora de fi", "Hora de fin", "Amaiera-ordua"],
  fromDate: ["From date", "Desde el día", "Des de la data", "Desde a data", "Hasiera-data"],
  untilDate: ["Until date", "Hasta el día", "Fins a la data", "Ata a data", "Amaiera-data"],
  step: [
    "Times go in 15-minute steps.",
    "Las horas van de 15 en 15 minutos.",
    "Les hores van de 15 en 15 minuts.",
    "As horas van de 15 en 15 minutos.",
    "Orduak 15 minutuko tarteetan doaz.",
  ],
  sameTime: [
    "Start and end times must differ.",
    "Las horas de inicio y fin deben ser distintas.",
    "Les hores d’inici i de fi han de ser diferents.",
    "As horas de inicio e fin deben ser distintas.",
    "Hasiera- eta amaiera-orduek desberdinak izan behar dute.",
  ],
  past: [
    "This date has passed.",
    "Esta fecha ya ha pasado.",
    "Aquesta data ja ha passat.",
    "Esta data xa pasou.",
    "Data hau igaro da.",
  ],
  missing: [
    "No day chosen.",
    "No hay ningún día elegido.",
    "No hi ha cap dia triat.",
    "Non hai ningún día escollido.",
    "Ez da egunik aukeratu.",
  ],
  crossing: [
    "The end is after {time}, when the business day starts.",
    "El final pasa de las {time}, cuando empieza el día de trabajo.",
    "El final passa de les {time}, quan comença la jornada.",
    "O final pasa das {time}, cando empeza a xornada comercial.",
    "Amaiera {time}ak baino geroago da, negozio-eguna hasten denean.",
  ],
} as const;
export function limitField(key: keyof typeof labels) {
  const [en, es, ca, gl, eu] = labels[key];
  return pickLocale({
    en,
    es,
    "ca-ES": ca,
    "ca-ES-valencia": key === "past" ? "Esta data ja ha passat." : ca,
    "gl-ES": gl,
    "eu-ES": eu,
  });
}
