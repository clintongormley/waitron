export function personInitials(name: string, locale: string): string {
  return name
    .normalize("NFC")
    .split(/\s+/u)
    .flatMap((word) => word.match(/\p{L}\p{M}*/u)?.[0] ?? [])
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase(locale);
}
