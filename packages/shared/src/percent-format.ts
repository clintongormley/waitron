const formats = new Map<string, Intl.NumberFormat>();

export function formatPercent(
  percent: number,
  locale: string,
  maximumFractionDigits = 2,
  minimumFractionDigits = 0,
): string {
  const key = `${locale} ${maximumFractionDigits} ${minimumFractionDigits}`;
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits,
      minimumFractionDigits,
    });
    formats.set(key, format);
  }
  return format.format(percent / 100);
}
