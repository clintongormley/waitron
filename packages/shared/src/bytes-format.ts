function sizeLocale(l: string): string {
  const dash = l.indexOf("-");
  const language = dash === -1 ? l : l.slice(0, dash);
  return language === "es" ? "es-ES" : language === "ca" ? "ca-ES" : "en-GB";
}

/** Gigabytes, megabytes, or whole kilobytes (at least one) for a size above zero that would round
 * to 0 MB, in the number style of `es-ES` when `l` is Spanish, of `ca-ES` when it is Catalan or
 * Valencian, and of `en-GB` otherwise; anything that is not a finite byte count is a dash. */
export function formatBytes(value: unknown, l: string): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "—";
  const v = Math.max(0, value);
  const locale = sizeLocale(l);
  if (v > 0 && v < 500_000) {
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "kilobyte",
      maximumFractionDigits: 0,
    }).format(Math.max(1, Math.round(v / 1e3)));
  }
  return Math.round(v / 1e6) >= 1000
    ? new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "gigabyte",
        maximumFractionDigits: 1,
      }).format(v / 1e9)
    : new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "megabyte",
        maximumFractionDigits: 0,
      }).format(v / 1e6);
}
