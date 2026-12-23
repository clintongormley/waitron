type Rule = "one" | "optional" | "up_to_one" | "up_to" | "exactly" | "at_least" | "between";

export function choiceRuleText(
  word: (key: `modifier.rule_${Rule}`) => string,
  min = 1,
  max: number | null = 1,
): string {
  if (max === null)
    return min === 0
      ? word("modifier.rule_optional")
      : word("modifier.rule_at_least").replace("{n}", String(min));
  if (min === 0 && max === 1) return word("modifier.rule_up_to_one");
  if (min === 0) return word("modifier.rule_up_to").replace("{n}", String(max));
  if (min === 1 && max === 1) return word("modifier.rule_one");
  if (min === max) return word("modifier.rule_exactly").replace("{n}", String(max));
  return word("modifier.rule_between").replace("{min}", String(min)).replace("{max}", String(max));
}
