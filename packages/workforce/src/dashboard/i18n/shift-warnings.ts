import {
  formatAbsoluteDate,
  formatClockTime,
  formatDayLength,
  formatTimeRange,
} from "@waitron/shared";

function words(locale: string) {
  switch (locale.split("-")[0]) {
    case "es":
      return {
        stretch: "sin interrupción",
        max: "como máximo",
        night: "de noche",
        starts: "El contrato empieza el",
        started: "El contrato empezó el",
        ends: "El contrato termina el",
        ended: "El contrato terminó el",
      };
    case "ca":
      return {
        stretch: "sense interrupció",
        max: "com a màxim",
        night: "de nit",
        starts: "El contracte comença el dia",
        started: "El contracte va començar el dia",
        ends: "El contracte acaba el dia",
        ended: "El contracte va acabar el dia",
      };
    case "gl":
      return {
        stretch: "sen interrupción",
        max: "como máximo",
        night: "de noite",
        starts: "O contrato comeza o",
        started: "O contrato comezou o",
        ends: "O contrato remata o",
        ended: "O contrato rematou o",
      };
    case "eu":
      return {
        stretch: "etenik gabe",
        max: "gehienez",
        night: "gauez",
        starts: "Kontratua hasiko da",
        started: "Kontratua hasi zen",
        ends: "Kontratua amaituko da",
        ended: "Kontratua amaitu zen",
      };
    default:
      return {
        stretch: "without a gap",
        max: "at most",
        night: "at night",
        starts: "Contract starts on",
        started: "Contract started on",
        ends: "Contract ends on",
        ended: "Contract ended on",
      };
  }
}
export function stretchText(minutes: number, mostMinutes: number, source: string, locale: string) {
  const { stretch, max } = words(locale);
  return (
    formatDayLength(minutes) +
    " " +
    stretch +
    ". " +
    source +
    ": " +
    max +
    " " +
    formatDayLength(mostMinutes) +
    "."
  );
}
export function nightText(
  minutes: number,
  startMinute: number,
  endMinute: number,
  source: string,
  locale: string,
) {
  const time = (minute: number) => formatClockTime(minute * 60000, "UTC");
  return (
    formatDayLength(minutes) +
    " " +
    words(locale).night +
    ", " +
    formatTimeRange(time(startMinute), time(endMinute)) +
    ". " +
    source +
    "."
  );
}
export function contractText(
  contract: { startsOn: string } | { endedOn: string },
  today: string,
  locale: string,
) {
  const start = "startsOn" in contract;
  const date = start ? contract.startsOn : contract.endedOn;
  const past = date < today;
  const text = words(locale);
  const verb = start ? (past ? text.started : text.starts) : past ? text.ended : text.ends;
  return (
    verb +
    (locale.startsWith("eu") ? ": " : " ") +
    formatAbsoluteDate(date, locale).replaceAll(/(?<!\d{4}) (?!\d{4})/g, "\u00a0") +
    "."
  );
}
