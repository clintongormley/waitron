import { billTotalPair as pair } from "@waitron/ui";
import { currentLocale } from "../i18n/t.js";

export function billTotalPair(label: string, value: string | null) {
  return pair(label, value, currentLocale());
}
