import { type TemplateResult } from "lit";
import { undoBar } from "../screens/draft-undo.js";
import { fill, t } from "../i18n/t.js";
import type { ServedCommand } from "../state/till-app-types.js";

export function servedToast(
  served: ServedCommand | null,
  inPrintChoice: boolean,
  busy: boolean,
  undoServed: (command: ServedCommand) => void,
): TemplateResult {
  const dish = served?.items.length === 1 ? served.names[0] : undefined;
  const message =
    served === null
      ? ""
      : !inPrintChoice
        ? [...served.names, t("table.row_served")].join(" · ")
        : dish === undefined
          ? t("table.row_served")
          : fill(t("meal_end.served_named"), { dish });
  return undoBar({ message, busy, served: { print: inPrintChoice, command: served } }, () => {
    if (served) undoServed(served);
  });
}
