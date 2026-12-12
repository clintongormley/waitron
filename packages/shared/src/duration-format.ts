import { galicianNumberFormat, lacksGalicianLocale } from "./galician-format.js";
import { formatRelativeTime } from "./i18n/relative-time-format.js";

const DURATION_UNITS = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
  ["second", 1_000],
] as const;

/** A number of milliseconds, either sign, as its two largest non-zero whole units from days to
 * seconds, or tenths of a second under one. At exact zero, use the caller's unit. Values other
 * than finite numbers are a dash. */
export function formatDuration(
  value: unknown,
  l: string,
  zeroUnit: "second" | "minute" = "second",
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  let rest = Math.abs(value);
  const needsGalicianNumber = lacksGalicianLocale(l, Intl.NumberFormat);
  const unit = (name: string, n: number, digits = 0) => {
    const options = {
      style: "unit",
      unit: name,
      unitDisplay: "long",
      maximumFractionDigits: digits,
    } as const;
    const formatter = needsGalicianNumber
      ? galicianNumberFormat(options)
      : new Intl.NumberFormat(l, options);
    return formatter.format(n);
  };
  if (rest === 0) return unit(zeroUnit, 0);
  if (rest < 1_000) return unit("second", Math.floor(rest / 100) / 10, 1);
  const parts: string[] = [];
  for (const [name, ms] of DURATION_UNITS) {
    const n = Math.floor(rest / ms);
    rest -= n * ms;
    if (n > 0 && parts.length < 2) parts.push(unit(name, n));
  }
  return lacksGalicianLocale(l, Intl.ListFormat)
    ? parts.join(" e ")
    : new Intl.ListFormat(l, { type: "conjunction" }).format(parts);
}

export function formatDayLength(minutes: number): string {
  if (minutes < 0) return `−${formatDayLength(-minutes)}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [hours > 0 ? `${hours} h` : "", rest > 0 ? `${rest} min` : ""].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "0 min";
}

export function formatElapsedAgo(sinceMs: number, nowMs: number, locale: string): string {
  const minutes = Math.max(0, Math.floor((nowMs - sinceMs) / 60_000));
  if (minutes >= 1_440) {
    return formatRelativeTime(-Math.floor(minutes / 1_440), "day", locale);
  }
  return formatAgo(formatDayLength(minutes), locale);
}

/** A duration such as "3 h" as how long ago: "3 h ago", "hace 3 h", "fa 3 h". */
export function formatAgo(duration: string, locale: string): string {
  const language = new Intl.Locale(locale).language;
  if (language === "es") return `hace ${duration}`;
  if (language === "gl") return `hai ${duration}`;
  if (language === "ca") return `fa ${duration}`;
  return `${duration} ago`;
}
