import { formMessage } from "@waitron/ui";
import { html, nothing, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { Station } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import type { DishMove } from "../state/station-move-types.js";
import { orderStep, sentDishStep, type SentDishStep } from "./sent-dish-step.js";
import { moveRefusalText } from "./station-choice-dialog.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";

export interface MoveStationSheetView extends SentDishStep {
  open: DishMove;
  stations: readonly Station[];
  choose: (stationId: string) => void;
}

export function moveStationSheet(view: MoveStationSheetView): TemplateResult {
  const { open } = view;
  return html`<wt-step-sheet
    data-move-station-sheet
    open
    style=${styleMap(view.style)}
    .anchor=${view.anchor}
    .floor=${view.floor}
    .clear=${view.clear}
    heading=${t("table.move_station_heading")}
    back-label=${open.selection ? "" : open.name}
    ?busy=${open.busy}
    @wt-step-sheet-back=${view.back}
    @wt-step-sheet-dismiss=${view.dismiss}
  >
    ${open.selection ? html`<p data-sheet-message>${open.name}</p>` : nothing}
    ${view.stations.map((station) => {
      const current = station.id === open.stationId;
      return html`<wt-answer-row
        data-station=${station.id}
        label=${
          current || station.open
            ? station.name
            : t("dead_end.station_closed").replace("{station}", () => station.name)
        }
        description=${current ? t("table.station_making") : ""}
        ?current=${current}
        @click=${() => view.choose(station.id)}
      ></wt-answer-row>`;
    })}
    ${formMessage(open.refusal === null ? "" : moveRefusalText(open.refusal, Boolean(open.selection && (open.lineIds?.length ?? 0) > 1), open.stationName ?? ""))}
  </wt-step-sheet>`;
}

export interface SentDishMoveStep {
  open: DishMove;
  stations: readonly Station[];
  choose: (stationId: string) => void;
  /** Whether `open` is still the move being shown. */
  showing: () => boolean;
  close: () => void;
}

export function sentDishMoveStep(root: ParentNode, step: SentDishMoveStep): TemplateResult {
  const { open } = step;
  return moveStationSheet({
    open,
    stations: step.stations,
    choose: step.choose,
    ...(open.selection
      ? orderStep(root, step, () => {
          root
            .querySelector("till-table-order-screen")
            ?.shadowRoot?.querySelector<HTMLElement>("[data-selected-station]")
            ?.focus();
        })
      : sentDishStep(root, open.lineId, {
          showing: step.showing,
          close: step.close,
          busy: open.busy,
        })),
  });
}
