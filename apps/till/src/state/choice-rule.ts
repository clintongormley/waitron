import type { OfferedExtrasList } from "../api/client.js";
import { currentLocale, fill, t } from "../i18n/t.js";

/** What a group of choices asks for: an options list or the variants take exactly one answer; an
 * extras list takes as many as its own bounds allow. */
export type ChoiceRuleSource =
  | { kind: "options" }
  | { kind: "variants" }
  | Pick<OfferedExtrasList, "kind" | "minPicks" | "maxPicks">;

export function choiceRule(source: ChoiceRuleSource, locale: string = currentLocale()): string {
  if (source.kind !== "extras") return t("modifier.rule_one", locale);
  const { minPicks: min, maxPicks: max } = source;
  if (max === null)
    return min === 0
      ? t("modifier.rule_optional", locale)
      : fill(t("modifier.rule_at_least", locale), { n: String(min) });
  if (min === 0 && max === 1) return t("modifier.rule_up_to_one", locale);
  if (min === 0) return fill(t("modifier.rule_up_to", locale), { n: String(max) });
  if (min === 1 && max === 1) return t("modifier.rule_one", locale);
  if (min === max) return fill(t("modifier.rule_exactly", locale), { n: String(max) });
  return fill(t("modifier.rule_between", locale), { min: String(min), max: String(max) });
}
