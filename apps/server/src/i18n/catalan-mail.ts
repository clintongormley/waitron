export function catalanPrefix(word: "de" | "el", next: string): string {
  if (
    /^(?:h?(?:[aeoàèéíïòóúü]|[iu](?![aeiou]))|(?:01|1(?!\.\d{3}(?!\.))|11)(?!\d))/iu.test(
      next.trimStart(),
    )
  ) {
    return word === "de" ? "d’" : "l’";
  }
  return word + " ";
}

// Change only the template. Names can themselves contain braces or look like dates.
export function catalanTemplate(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\b(de|el) (?=\{(\w+)\})/g, (_, word: "de" | "el", slot: string) =>
    catalanPrefix(word, values[slot] ?? ""),
  );
}
