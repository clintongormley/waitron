import { html, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { Station } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import {
  type OrderSheetInsets,
  orderSheetPlacement,
} from "../screens/table-action-panel-placement.js";
import type { DishMove } from "../state/station-move-types.js";
import { moveRefusalText } from "./station-choice-dialog.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";

export interface MoveStationSheetView {
  open: DishMove;
  stations: readonly Station[];
  choose: (stationId: string) => void;
  /** Back to the dish's ⋮ sheet. */
  back: () => void;
  dismiss: () => void;
  /** The order column's, and the dish's ⋮, so the sheet opens where the dish's ⋮ sheet was. */
  insets: OrderSheetInsets;
  anchor: Element | null;
}

/** A table's sent dish moving station: the stations as answers, the one making it now ticked; one
 * tap moves it. */
export function moveStationSheet(view: MoveStationSheetView): TemplateResult {
  const { open } = view;
  return html`<wt-step-sheet
    data-move-station-sheet
    open
    style=${styleMap(orderSheetPlacement(view.insets))}
    .anchor=${view.anchor}
    heading=${t("table.move_station_heading")}
    back-label=${open.name}
    ?busy=${open.busy}
    message=${open.refusal === null ? "" : moveRefusalText(open.refusal, false, open.stationName ?? "")}
    @wt-step-sheet-back=${view.back}
    @wt-step-sheet-dismiss=${view.dismiss}
    ><div data-sheet-group>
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
    </div></wt-step-sheet
  >`;
}
