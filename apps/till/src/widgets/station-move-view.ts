import { html, type TemplateResult } from "lit";
import type { Station } from "../api/kitchen-api.js";
import type { DishMove, WaitingOrderMove } from "../state/station-move-types.js";
import { sentDishMoveStep } from "./move-station-sheet.js";
import "./station-choice-dialog.js";

export function stationMoveView(
  root: ParentNode,
  open: DishMove | WaitingOrderMove,
  stations: readonly Station[],
  choose: (event: Event) => void,
  showing: () => boolean,
  close: () => void,
): TemplateResult {
  if (open.kind !== "waiting" && open.counter !== true)
    return sentDishMoveStep(root, {
      open,
      stations,
      choose: (stationId) => choose(new CustomEvent("station-chosen", { detail: { stationId } })),
      showing,
      close,
    });
  return html`<till-station-choice-dialog
    mode="move"
    .dishName=${open.name}
    .stations=${stations}
    .currentStationId=${open.stationId}
    .busy=${open.busy}
    .refusal=${open.refusal}
    .stationName=${open.stationName ?? ""}
    .wholeOrder=${open.kind === "waiting"}
    @station-chosen=${choose}
    @close=${() => {
      if (showing()) close();
    }}
  ></till-station-choice-dialog>`;
}
