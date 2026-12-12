import { galicianNumberFormat, lacksGalicianLocale } from "../galician-format.js";

const unitNames = {
  day: ["día", "días"],
  hour: ["hora", "horas"],
  minute: ["minuto", "minutos"],
  second: ["segundo", "segundos"],
};
type RelativeTimeUnit = keyof typeof unitNames;

export function formatRelativeTime(
  value: number,
  unit: RelativeTimeUnit,
  locale: string,
  numeric: Intl.RelativeTimeFormatNumeric = "always",
): string {
  if (!lacksGalicianLocale(locale, Intl.RelativeTimeFormat)) {
    return new Intl.RelativeTimeFormat(locale, { numeric }).format(value, unit);
  }
  if (numeric === "auto") {
    if (unit === "day" && value === -1) return "onte";
    if (unit === "day" && value === 0) return "hoxe";
    if (unit === "second" && value === 0) return "agora";
  }
  const count = Math.abs(value);
  const number = galicianNumberFormat({}).format(count);
  const label = unitNames[unit][count === 1 ? 0 : 1];
  return `${value < 0 ? "hai" : "en"} ${number} ${label}`;
}
