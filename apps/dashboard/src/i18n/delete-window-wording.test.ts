import { expect, it } from "vitest";
import "@waitron/dashboard-modules";
import { t } from "@waitron/dashboard-kit";
import "./t.js";

const undone = {
  en: "This can't be undone.",
  es: "Esta acción no se puede deshacer.",
  "ca-ES": "Aquesta acció no es pot desfer.",
  "ca-ES-valencia": "Esta acció no es pot desfer.",
} as const;
const question = {
  en: "Delete Patio?",
  es: "¿Eliminar Patio?",
  "ca-ES": "Vols eliminar Patio?",
  "ca-ES-valencia": "Vols eliminar Patio?",
} as const;
const refused = {
  en: "Can't be deleted yet",
  es: "Aún no se puede eliminar",
  "ca-ES": "Encara no es pot eliminar",
  "ca-ES-valencia": "Encara no es pot eliminar",
} as const;
type Locale = keyof typeof undone;
const everyLocale = Object.keys(undone) as Locale[];
const enEs: Locale[] = ["en", "es"];

/** Each key with the languages its string table writes it in; the others fall back to English. */
function cases(keys: Record<string, Locale[]>, words: Record<Locale, string>) {
  return Object.entries(keys).flatMap(([key, locales]) =>
    locales.map((locale) => [key, locale, words[locale]] as const),
  );
}

it.each(
  cases(
    {
      "action.delete_warning": everyLocale,
      "printers.delete_irreversible": everyLocale,
      "folders.delete_contents_warning": everyLocale,
      "units.delete_irreversible": everyLocale,
      "modifiers.delete_warning_intro": everyLocale,
      "image.confirm_help": everyLocale,
      "adjustments.delete_irreversible": enEs,
      "venue.delete_irreversible": enEs,
      "prep.delete_irreversible": everyLocale,
      "staffing.role.delete_irreversible": enEs,
      "staffing.shift.delete_irreversible": enEs,
    },
    undone,
  ),
)(
  "%s, the bold sentence of a delete window, reads the one agreed way in %s",
  (key, locale, line) => {
    expect(t(key, locale)).toBe(line);
  },
);

it.each(
  cases(
    {
      "kitchen.delete_course": everyLocale,
      "units.delete_unit": everyLocale,
      "modifiers.delete_list": everyLocale,
      "devices.delete_heading": everyLocale,
      "appearance.delete_heading": everyLocale,
      "printers.delete_agent_heading": everyLocale,
      "staffing.role.delete_heading": enEs,
      "adjustments.delete_heading": enEs,
      "venue.delete_zone_heading": enEs,
      "venue.delete_department_heading": enEs,
      "season.delete_heading": enEs,
      "floor_plans.delete_heading": enEs,
      "opening.delete_confirm": enEs,
      "special.delete": enEs,
      "access_roles.delete_question": enEs,
    },
    question,
  ),
)("%s titles its delete window with the question naming the record in %s", (key, locale, line) => {
  expect(t(key, locale).replace(/\{(name|set|role)\}/, "Patio")).toBe(line);
});

it.each(
  cases(
    {
      "units.delete_refused": everyLocale,
      "adjustments.delete_refusals": enEs,
    },
    refused,
  ),
)("%s heads its refusal list with Units' words in %s", (key, locale, line) => {
  expect(t(key, locale)).toBe(line);
});
