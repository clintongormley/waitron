import { pickLocale } from "@waitron/dashboard-kit";
const labels = {
  weekdays: ["Days", "Días", "Dies", "Días", "Egunak"],
  allDay: ["All day", "Todo el día", "Tot el dia", "Todo o día", "Egun osoa"],
  startsAt: ["Start time", "Hora de inicio", "Hora d’inici", "Hora de inicio", "Hasiera-ordua"],
  endsAt: ["End time", "Hora de fin", "Hora de fi", "Hora de fin", "Amaiera-ordua"],
  fromDate: ["From date", "Desde el día", "Des de la data", "Desde a data", "Hasiera-data"],
  untilDate: ["Until date", "Hasta el día", "Fins a la data", "Ata a data", "Amaiera-data"],
  invalid: [
    "Invalid time.",
    "Hora no válida.",
    "Hora no vàlida.",
    "Hora non válida.",
    "Ordua ez da baliozkoa.",
  ],
} as const;
export function limitField(key: keyof typeof labels) {
  const [en, es, ca, gl, eu] = labels[key];
  return pickLocale({ en, es, "ca-ES": ca, "ca-ES-valencia": ca, "gl-ES": gl, "eu-ES": eu });
}
