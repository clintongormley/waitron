export function personInitials(name: string, locale: string): string {
  const [first = "", second = ""] = name
    .normalize("NFC")
    .split(/\s+/u)
    .flatMap((word) => word.match(/\p{L}\p{M}*/u)?.[0] ?? []);
  // A joining mark can turn initials from different words into a single glyph.
  const separator = second && /\p{M}$/u.test(first) ? "\u200c" : "";
  return `${first}${separator}${second}`.toLocaleUpperCase(locale);
}
