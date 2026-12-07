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
  const dish = served?.items.length === 1 ? served.names[0] : undefined;
  const message =
    served === null
      ? ""
      : !inPrintChoice
        ? [...served.names, t("table.row_served")].join(" · ")
        : dish === undefined
          ? t("table.row_served")
          : fill(t("meal_end.served_named"), { dish });
  const position = inPrintChoice ? (served === null ? nothing : "print-served") : "submitted-toast";
  return html`<wt-toast
    class=${position}
    ?data-print-served=${inPrintChoice}
    ?data-served-toast=${!inPrintChoice}
    variant="bar"
    duration="0"
    ?open=${served !== null}
    .message=${message}
    close-label=${inPrintChoice ? nothing : t("table.submitted_close")}
    @wt-close=${close}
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
