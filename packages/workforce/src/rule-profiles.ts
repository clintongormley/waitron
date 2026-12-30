import type { RuleFigures } from "@waitron/country";
import { SHOWN_RULES } from "./shown-rules.js";
import { parseRuleDifferences, parseRuleFigures } from "./work-rules.js";

export function profileFigures(stored: RuleFigures, input: unknown): RuleFigures {
  const values = parseRuleDifferences(input);
  const shown = Object.fromEntries(SHOWN_RULES.map((key) => [key, values[key]]));
  return parseRuleFigures({ ...stored, ...shown });
}
