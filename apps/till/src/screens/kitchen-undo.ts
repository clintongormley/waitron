import { css, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { StationMoveResult, TicketState } from "../api/kitchen-api.js";
import { fill, t } from "../i18n/t.js";
import { undoBar } from "./draft-undo.js";
import "@waitron/ui/src/components/wt-toast.js";

export type StationStep = {
  stationId: string;
  to: Exclude<TicketState, "queued">;
  card?: string;
} & ({ itemId: string } | { itemIds: readonly string[] });

export function dishChanged(code: string | undefined) {
  return (
    code === "ticket.invalid_transition" ||
    code === "ticket_item.not_found" ||
    code === "device.forbidden_station"
  );
}

export class KitchenUndo {
  #offer?: { message: string; moves: StationMoveResult[]; busy: boolean };
  constructor(private readonly update: () => void) {}
  readonly clear = () => {
    this.#offer = undefined;
    this.update();
  };

  async move(
    card: string,
    to: StationStep["to"],
    ids: readonly string[],
    send: (id: string) => Promise<StationMoveResult>,
  ) {
    const message = fill(t("station.card_moved"), {
      card,
      state: t(to === "ready" ? "station.state.ready" : "station.state.preparing"),
    });
    const offer = { message, moves: [] as StationMoveResult[], busy: false };
    this.#offer = offer;
    this.update();
    const confirmed: StationMoveResult[] = [];
    try {
      // Keep the confirmed prefix if the box refuses a later dish.
      for (const id of ids) confirmed.push(await send(id));
    } finally {
      offer.moves = confirmed;
      this.update();
    }
  }

  async reverse(send: (move: StationMoveResult) => Promise<void>) {
    const offer = this.#offer;
    if (!offer || offer.busy) return;
    offer.busy = true;
    this.update();
    try {
      let changed: unknown;
      for (const move of offer.moves) {
        try {
          await send(move);
        } catch (error) {
          if (!dishChanged((error as { code?: string } | null)?.code)) throw error;
          changed = error;
        }
      }
      if (changed) throw changed;
    } finally {
      if (this.#offer === offer) this.clear();
    }
  }

  render(undo: () => void) {
    const offer = this.#offer;
    return offer?.moves.length
      ? keyed(
          offer,
          undoBar(
            { message: offer.message, busy: offer.busy, duration: 5000, close: this.clear },
            undo,
          ),
        )
      : nothing;
  }
}
export const kitchenUndoStyles = css`
  .screen {
    --kitchen-undo-action: light-dark(var(--wt-color-toast-bar-action), var(--wt-color-on-primary));
  }
  .undo-bar {
    --wt-color-toast-bar: var(--wt-color-text);
    --wt-color-on-toast-bar: var(--wt-color-bg);
    --wt-color-toast-bar-action: var(--kitchen-undo-action);
    position: fixed;
    bottom: calc(var(--wt-space-5) + var(--wt-space-1) / 2);
    left: 50%;
    transform: translateX(-50%);
    width: max-content;
    max-width: calc(100% - var(--wt-space-4));
    z-index: 3;
    --wt-toast-bar-height: 60px;
  }
`;
