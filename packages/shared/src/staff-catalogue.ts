export type RegionalStaffText = Partial<Record<"ca-ES" | "ca-ES-valencia" | "gl-ES", string>>;

export function staffCatalogueText(
  locale: string,
  read: (locale: string) => string | undefined,
): string | undefined {
  return read(locale) ?? (locale === "ca-ES-valencia" ? read("ca-ES") : undefined);
}
