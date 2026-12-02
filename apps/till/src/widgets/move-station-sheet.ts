import { html, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { Station } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import {
  type OrderSheetInsets,
  orderSheetPlacement,
} from "../screens/table-action-panel-placement.js";
import type { DishMove, WaitingOrderMove } from "../state/station-move-types.js";
import { moveRefusalText } from "./station-choice-dialog.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";

interface MoveStationSheetView {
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
function moveStationSheet(view: MoveStationSheetView): TemplateResult {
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

interface SentDishMoveStep {
  open: DishMove;
  stations: readonly Station[];
  choose: (stationId: string) => void;
  /** Whether `open` is still the move being shown. */
  showing: () => boolean;
  close: () => void;
}

/** The move step raised from a table's sent dish ⋮ sheet in `root`: Back reopens that sheet, and a
 * dismissal hands focus back to the dish's ⋮. */
function sentDishMoveStep(root: ParentNode, step: SentDishMoveStep): TemplateResult {
  const { open } = step;
  const screen = () => root.querySelector("till-table-order-screen");
  const sentOrders = () => screen()?.shadowRoot?.querySelector("till-sent-orders");
  return moveStationSheet({
    open,
    stations: step.stations,
    choose: step.choose,
    back: () => {
      if (!step.showing() || open.busy) return;
      step.close();
      sentOrders()?.openMore(open.lineId)?.show();
    },
    // Taken off the page rather than closed, the step cannot give focus back itself.
    dismiss: () => {
      if (!step.showing()) return;
      step.close();
      sentOrders()?.openMore(open.lineId)?.focus();
    },
    insets: screen()?.orderSheetInsets ?? { start: 0, end: 0 },
    anchor: sentOrders()?.openMore(open.lineId) ?? null,
  });
}

export interface MoveStationDialogView {
  open: DishMove | WaitingOrderMove;
  stations: readonly Station[];
  chooseDish: (event: Event, open: DishMove) => void;
  chooseWaiting: (event: Event, open: WaitingOrderMove) => void;
  /** Whether `open` is still the move being shown. */
  showing: () => boolean;
  close: () => void;
}

/** Moving station: a table's sent dish gets the step from its ⋮ sheet in `root`; a counter dish or
 * a waiting order gets the station choice dialog. */
export function moveStationDialog(root: ParentNode, view: MoveStationDialogView): TemplateResult {
  const { open } = view;
  if (open.kind !== "waiting" && open.counter !== true)
    return sentDishMoveStep(root, {
      open,
      stations: view.stations,
      choose: (stationId) =>
        view.chooseDish(new CustomEvent("station-chosen", { detail: { stationId } }), open),
      showing: view.showing,
      close: view.close,
    });
  return html`<till-station-choice-dialog
    mode="move"
    .dishName=${open.name}
    .stations=${view.stations}
    .currentStationId=${open.stationId}
    .busy=${open.busy}
    .refusal=${open.refusal}
    .stationName=${open.stationName ?? ""}
    .wholeOrder=${open.kind === "waiting"}
    @station-chosen=${(event: Event) =>
      open.kind === "waiting" ? view.chooseWaiting(event, open) : view.chooseDish(event, open)}
    @close=${() => {
      if (view.showing()) view.close();
    }}
  ></till-station-choice-dialog>`;
}
