import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { fill, t } from "../i18n/t.js";
import type { ServedCommand } from "../state/till-app-types.js";

export function servedToast(
  served: ServedCommand | null,
  inPrintChoice: boolean,
  busy: boolean,
  undoServed: (command: ServedCommand) => void,
  close: () => void,
): TemplateResult {
  const undo =
    served === null
      ? nothing
      : keyed(
          served,
          html`<wt-button
            slot=${inPrintChoice ? nothing : "action"}
            variant=${inPrintChoice ? "ghost" : "secondary"}
            data-undo-served
            ?disabled=${busy}
            @click=${() => undoServed(served)}
            >${t("expo.undo")}</wt-button
          >`,
        );
  if (inPrintChoice) {
    const dish = served?.items.length === 1 ? served.names[0] : undefined;
    const message =
      served === null
        ? ""
        : dish === undefined
          ? t("table.row_served")
          : fill(t("meal_end.served_named"), { dish });
    return html`<div class=${served === null ? "" : "print-served"} data-print-served>
      <span role="status">${message}</span>${undo}
    </div>`;
  }
  return html`<wt-toast
    class="submitted-toast"
    data-served-toast
    .duration=${0}
    .open=${served !== null}
    .message=${served === null ? "" : [...served.names, t("table.row_served")].join(" · ")}
    close-label=${t("table.submitted_close")}
    @wt-close=${close}
  >
    ${undo}
  </wt-toast>`;
}
