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
