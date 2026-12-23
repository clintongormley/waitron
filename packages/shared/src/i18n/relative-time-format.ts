import { fallbackLanguage } from "../galician-format.js";
import { numberFormat } from "../number-format.js";

const basqueDays: Partial<Record<number, string>> = {
  [-2]: "herenegun",
  [-1]: "atzo",
  1: "bihar",
  2: "etzi",
};
const basqueCurrent = {
  day: "gaur",
  hour: "ordu honetan",
  minute: "minutu honetan",
  second: "orain",
};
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
  const language = fallbackLanguage(locale, Intl.RelativeTimeFormat);
  if (!language) {
    return new Intl.RelativeTimeFormat(locale, { numeric }).format(value, unit);
  }
  if (numeric === "auto") {
    if (value === 0) return (language === "eu" ? basqueCurrent : currentUnit)[unit];
    const days = language === "eu" ? basqueDays : relativeDays;
    if (unit === "day" && days[value] !== undefined) return days[value];
  }
  const count = Math.abs(value);
  const past = value < 0 || Object.is(value, -0);
  if (language === "eu") {
    const phrase = numberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(count);
    return past ? `duela ${phrase}` : `${phrase} barru`;
  }
  const number = numberFormat(locale, {}).format(count);
  const label = unitNames[unit][count === 1 ? 0 : 1];
  return `${past ? "hai" : "en"} ${number} ${label}`;
}
