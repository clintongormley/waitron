import { choiceRuleText } from "@waitron/shared";
import type { OfferedExtrasList } from "../api/client.js";
import { currentLocale, t } from "../i18n/t.js";

/** What a group of choices asks for: an options list or the variants take exactly one answer; an
 * extras list takes as many as its own bounds allow. */
export type ChoiceRuleSource =
  | { kind: "options" }
  | { kind: "variants" }
  | Pick<OfferedExtrasList, "kind" | "minPicks" | "maxPicks">;

export function choiceRule(source: ChoiceRuleSource, locale: string = currentLocale()): string {
  return source.kind === "extras"
    ? choiceRuleText((key) => t(key, locale), source.minPicks, source.maxPicks)
    : choiceRuleText((key) => t(key, locale));
}
