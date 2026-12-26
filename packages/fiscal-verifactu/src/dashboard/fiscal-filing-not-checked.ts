import { html, type TemplateResult } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatMonthTitle, numberFormat } from "@waitron/shared";
import type { NotCheckedEntry } from "../filing-overview-types.js";
import { t } from "./strings.js";

export function notCheckedLine(entry: NotCheckedEntry): TemplateResult {
  const month = formatMonthTitle(entry.month, currentLocale());
  return html`<li>
    ${
      "unplaced" in entry
        ? t("fiscal_filing.warnings.not_checked.unplaced", {
            month,
            count: numberFormat(currentLocale(), { useGrouping: true }).format(entry.count),
          })
        : t("fiscal_filing.warnings.not_checked.named", { month, numbers: entry.numbers })
    }
  </li>`;
}
