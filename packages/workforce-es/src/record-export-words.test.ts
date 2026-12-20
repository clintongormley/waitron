import { expect, it } from "vitest";
import { RECORD_EXPORT_WORDS } from "./record-export-words.js";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(strings);
  return [];
}

it("writes the Valencian working-time words in Valencian forms throughout", () => {
  const text = strings(RECORD_EXPORT_WORDS["ca-ES-valencia"]).join("\n");
  expect(text).toContain("Les eixides automàtiques compten immediatament.");
  for (const catalanOnly of [
    /\btenir\b/u,
    /\bcadascun/u,
    /\bmantenir\b/u,
    /\b(?:afeg|serv|substitu|proteg|ofer|cobr|atribu|correg)eix/iu,
    /\btev[ae]s?\b/u,
    /\baquest/u,
    /\bservei\b/u,
    /\bdues\b/u,
    /\b[Ss]ortid/u,
    / a [\w-]+\.(json|pdf|xlsx)\b/u,
  ])
    expect(text).not.toMatch(catalanOnly);
});
