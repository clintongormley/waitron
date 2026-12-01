export const REGIONAL_STAFF_LOCALES = ["ca-ES", "ca-ES-valencia"] as const;
export type RegionalStaffLocale = (typeof REGIONAL_STAFF_LOCALES)[number];
export type RegionalStaffText = Partial<Record<RegionalStaffLocale, string>>;

export function staffCatalogueText(
  locale: string,
  read: (locale: string) => string | undefined,
): string | undefined {
  return read(locale) ?? (locale === "ca-ES-valencia" ? read("ca-ES") : undefined);
}
