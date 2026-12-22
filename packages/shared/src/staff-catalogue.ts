export type RegionalStaffText = Partial<
  Record<"ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES", string>
>;

export function staffCatalogueText(
  locale: string,
  read: (locale: string) => string | undefined,
): string | undefined {
  return read(locale) ?? (locale === "ca-ES-valencia" ? read("ca-ES") : undefined);
}

export function pickStaffText(
  entry: { en: string; es: string } & RegionalStaffText,
  locale: string,
): string {
  const read = (tag: string) =>
    Object.hasOwn(entry, tag) ? (entry as Record<string, string>)[tag] : undefined;
  return staffCatalogueText(locale, read) ?? read(locale.split("-")[0]!) ?? entry.en;
}
