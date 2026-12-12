export function lacksGalicianLocale(
  locale: string,
  formatter: { supportedLocalesOf(locales: string): string[] },
): boolean {
  return /^gl(?:-|$)/i.test(locale) && formatter.supportedLocalesOf(locale).length === 0;
}

type NumberOptions = Intl.NumberFormatOptions;
export type NumberFormatter = Pick<Intl.NumberFormat, "format" | "formatToParts">;

export function galicianNumberFormat(options: NumberOptions): NumberFormatter {
  // Galician and Spanish share these decimal, unit, percent and euro patterns. Galician groups
  // from four digits and keeps the groups together with a no-break space.
  const spanish = new Intl.NumberFormat("es-ES", { ...options, useGrouping: true });
  const formatToParts: NumberFormatter["formatToParts"] = (value) =>
    spanish
      .formatToParts(value)
      .map((part) => (part.type === "group" ? { ...part, value: "\u00a0" } : part));
  return {
    formatToParts,
    format: (value) =>
      formatToParts(value)
        .map(({ value }) => value)
        .join(""),
  };
}
