import { catalanPrefix } from "@waitron/shared/src/i18n/catalan-mail.js";
export { catalanPrefix };

// Change only the template. Names can themselves contain braces or look like dates.
export function catalanTemplate(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\b(de|el) (?=\{(\w+)\})/g, (_, word: "de" | "el", slot: string) =>
    catalanPrefix(word, values[slot] ?? ""),
  );
}
