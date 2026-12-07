import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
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
  return html`<wt-toast
    class=${inPrintChoice && served !== null ? "print-served" : nothing}
    slot=${inPrintChoice ? nothing : "served-undo"}
    ?data-print-served=${inPrintChoice}
    ?data-served-toast=${!inPrintChoice}
    variant="bar"
    duration="0"
    ?open=${served !== null}
    .message=${message}
  >
    ${
      served === null
        ? nothing
        : keyed(
            served,
            html`<button
              slot="action"
              type="button"
              data-undo-served
              ?disabled=${busy}
              @click=${() => undoServed(served)}
            >
              ${t("expo.undo")}
            </button>`,
          )
    }
  </wt-toast>`;
}
