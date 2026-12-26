import { numberFormat } from "./number-format.js";

function unitFormat(locale: string, unit: "kilobyte" | "megabyte" | "gigabyte") {
  return numberFormat(locale, {
    style: "unit",
    unit,
    maximumFractionDigits: unit === "gigabyte" ? 1 : 0,
  });
}

function sizeLocale(l: string): string {
  const dash = l.indexOf("-");
  const language = dash === -1 ? l : l.slice(0, dash);
  return language === "es" || language === "ca" || language === "gl" || language === "eu"
    ? `${language}-ES`
    : "en-GB";
}

/** Use at least one kilobyte for a positive size that would otherwise display as zero. */
export function formatBytes(value: unknown, l: string): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "—";
  const v = Math.max(0, value);
  const locale = sizeLocale(l);
  if (v > 0 && v < 500_000)
    return unitFormat(locale, "kilobyte").format(Math.max(1, Math.round(v / 1e3)));
  return Math.round(v / 1e6) >= 1000
    ? unitFormat(locale, "gigabyte").format(v / 1e9)
    : unitFormat(locale, "megabyte").format(v / 1e6);
}
