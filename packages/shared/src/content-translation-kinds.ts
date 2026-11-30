import type { TranslationGapKind } from "./content-translation-report-types.js";

export const MENU_TRANSLATION_KINDS = [
  "product",
  "variant",
  "option_list",
  "option_label",
  "extra_list",
  "menu",
  "set_menu",
  "section",
  "included_menu",
  "unit",
  "course",
] as const satisfies readonly TranslationGapKind[];

export type ModuleTranslationKind = Exclude<
  TranslationGapKind,
  (typeof MENU_TRANSLATION_KINDS)[number]
>;

/** The kinds recognised in saved suggestions and on the translations API. */
export const TRANSLATION_GAP_KINDS = [
  ...MENU_TRANSLATION_KINDS,
  "image",
  "adjustment_reason",
] as const satisfies readonly TranslationGapKind[];
