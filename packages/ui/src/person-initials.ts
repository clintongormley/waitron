const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function personInitials(name: string, locale: string): string {
  const [first = "", second = ""] = name
    .normalize("NFC")
    .split(/\s+/u)
    .flatMap((word) => word.match(/\p{L}\p{M}*/u)?.[0] ?? []);
  const initials = first + second;
  const secondStart = graphemes.segment(initials).containing(first.length)?.index;
  // A joining mark can turn initials from different words into a single glyph.
  const separated = secondStart === 0 ? `${first}\u200c${second}` : initials;
  return separated.toLocaleUpperCase(locale);
}
