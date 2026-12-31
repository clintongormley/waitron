import type { DaysOffPattern } from "@waitron/country";
function words(locale: string) {
  switch (locale.split("-")[0]) {
    case "es":
      return {
        two_together: "Sin 2 días libres seguidos.",
        day_and_half: "Sin 1½ días libres seguidos.",
        two_days: "Menos de 2 días libres.",
        day_and_half_day: "Menos de 1½ días libres.",
        run: "días seguidos",
        max: "como máximo",
      };
    case "ca":
      return {
        two_together: "Sense 2 dies lliures seguits.",
        day_and_half: "Sense 1½ dies lliures seguits.",
        two_days: "Menys de 2 dies lliures.",
        day_and_half_day: "Menys d’1½ dies lliures.",
        run: "dies seguits",
        max: "com a màxim",
      };
    case "gl":
      return {
        two_together: "Sen 2 días libres seguidos.",
        day_and_half: "Sen 1½ días libres seguidos.",
        two_days: "Menos de 2 días libres.",
        day_and_half_day: "Menos de 1½ días libres.",
        run: "días seguidos",
        max: "como máximo",
      };
    case "eu":
      return {
        two_together: "Ez ditu 2 egun libre jarraian.",
        day_and_half: "Ez ditu 1½ egun libre jarraian.",
        two_days: "2 egun libre baino gutxiago.",
        day_and_half_day: "1½ egun libre baino gutxiago.",
        run: "egun jarraian",
        max: "gehienez",
      };
    default:
      return {
        two_together: "No 2 days off together.",
        day_and_half: "No 1½ days off together.",
        two_days: "Fewer than 2 days off.",
        day_and_half_day: "Less than 1½ days off.",
        run: "days in a row",
        max: "at most",
      };
  }
}
export function daysOffText(pattern: DaysOffPattern, source: string, locale: string) {
  return words(locale)[pattern] + " " + source + ".";
}
export function daysInRowText(days: number, mostDays: number, source: string, locale: string) {
  const { run, max } = words(locale);
  return days + " " + run + ". " + source + ": " + max + " " + mostDays + ".";
}
