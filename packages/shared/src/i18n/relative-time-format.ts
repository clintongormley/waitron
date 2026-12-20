import { galicianNumberFormat, lacksGalicianLocale } from "../galician-format.js";

const unitNames = {
  day: ["día", "días"],
  hour: ["hora", "horas"],
  minute: ["minuto", "minutos"],
  second: ["segundo", "segundos"],
};
type RelativeTimeUnit = keyof typeof unitNames;

const relativeDays: Partial<Record<number, string>> = {
  [-2]: "antonte",
  [-1]: "onte",
  1: "mañá",
  2: "pasadomañá",
};
const currentUnit = { day: "hoxe", hour: "esta hora", minute: "este minuto", second: "agora" };

export function formatRelativeTime(
  value: number,
  unit: RelativeTimeUnit,
  locale: string,
  numeric: Intl.RelativeTimeFormatNumeric = "always",
): string {
  // Intl says «avui» for Valencian; Valencian staff say «hui».
  if (
    numeric === "auto" &&
    value === 0 &&
    unit === "day" &&
    locale.toLowerCase() === "ca-es-valencia"
  ) {
    return "hui";
  }
  if (!lacksGalicianLocale(locale, Intl.RelativeTimeFormat)) {
    return new Intl.RelativeTimeFormat(locale, { numeric }).format(value, unit);
  }
  if (numeric === "auto") {
    if (value === 0) return currentUnit[unit];
    if (unit === "day" && relativeDays[value] !== undefined) return relativeDays[value];
  }
  const count = Math.abs(value);
  const number = galicianNumberFormat({}).format(count);
  const label = unitNames[unit][count === 1 ? 0 : 1];
  return `${value < 0 || Object.is(value, -0) ? "hai" : "en"} ${number} ${label}`;
}
