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

export class KitchenUndo<T = StationMoveResult> {
  #offer?: { message: string; moves: T[]; busy: boolean };
  constructor(private readonly update: () => void) {}
  readonly clear = () => {
    this.#offer = undefined;
    this.update();
  };

  async move<I = string>(
    card: string,
    to: StationStep["to"] | "fired",
    ids: readonly I[],
    send: (id: I) => Promise<T>,
  ) {
    const message =
      to === "fired"
        ? fill(t("pass.card_fired"), { card })
        : fill(t("station.card_moved"), {
            card,
            state: t(to === "ready" ? "station.state.ready" : "station.state.preparing"),
          });
    const offer = { message, moves: [] as T[], busy: false };
    this.#offer = offer;
    this.update();
    const confirmed: T[] = [];
    try {
      // Keep the confirmed prefix if the box refuses a later dish.
      for (const id of ids) confirmed.push(await send(id));
    } finally {
      offer.moves = confirmed;
      this.update();
    }
  }

  async reverse(send: (move: T) => Promise<void>) {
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
    --kitchen-undo-height: 60px;
    margin-block-end: var(--transfer-room, 0px);
    --kitchen-undo-gap: calc(var(--wt-space-5) + var(--wt-space-1) / 2);
    --kitchen-undo-action: light-dark(
      var(--wt-color-toast-bar-action),
      var(--wt-color-kitchen-undo-on-light)
    );
  }

  .screen:has(> .undo-bar)::after {
    content: "";
    flex: none;
    height: calc(var(--kitchen-undo-height) + var(--kitchen-undo-gap));
  }
  .undo-bar {
    --wt-color-toast-bar: var(--wt-color-text);
    --wt-color-on-toast-bar: var(--wt-color-bg);
    --wt-color-toast-bar-action: var(--kitchen-undo-action);
    position: fixed;
    bottom: calc(
      var(--extra-room) + var(--kitchen-undo-gap) + var(--wt-till-page-bottom, 0px) +
        max(
          var(--wt-floor-controls-height, 0px),
          var(--wt-order-dock-height, 0px),
          env(safe-area-inset-bottom)
        )
    );
    left: 50%;
    transform: translateX(-50%);
    width: max-content;
    max-width: calc(100% - var(--wt-space-5));
    z-index: 3;
    --wt-toast-bar-height: var(--kitchen-undo-height);
    --wt-toast-bar-border-width: 0px;
    --wt-toast-bar-font-size: calc(var(--wt-font-size-kitchen-detail) * var(--board-scale));
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }
  .undo-bar [data-undo] {
    font-weight: var(--wt-font-weight-kitchen-allergy);
    white-space: nowrap;
  }
  .undo-bar::part(toast) {
    padding-inline: clamp(var(--wt-space-3), 3vw, calc(var(--wt-space-5) - var(--wt-space-1) / 2))
      var(--wt-space-4);
    gap: clamp(var(--wt-space-1), 6vw - var(--wt-space-5), var(--wt-space-6));
  }
`;
