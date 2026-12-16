import { selectionEscape } from "@waitron/ui/src/components/wt-selecting-header.js";
import type { ReactiveController } from "lit";
import { samePicks, type Picks } from "../state/portion-selection.js";
import type { SentSlice } from "../state/sent-panel.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

export class SentSelecting implements ReactiveController {
  picks: Picks = new Set();
  count = 0;
  #scope = "";

  constructor(
    private readonly host: TillTableOrderScreen,
    private readonly slices: () => readonly SentSlice[],
    private readonly drafting: () => boolean,
  ) {
    host.addController(this);
  }

  get available(): boolean {
    const { party, bills, orderId, currentOrders } = this.host;
    return (
      party !== null &&
      currentOrders !== null &&
      !this.drafting() &&
      bills.some((bill) => bill.workingOrderId === orderId && bill.status === "open")
    );
  }

  get selecting(): boolean {
    return this.active || this.drafting();
  }

  get active(): boolean {
    return this.picks.size > 0;
  }

  hostConnected(): void {
    this.host.addEventListener("wt-selecting-cancel", this.end);
    this.host.addEventListener("keydown", this.#key);
  }

  hostDisconnected(): void {
    this.host.removeEventListener("wt-selecting-cancel", this.end);
    this.host.removeEventListener("keydown", this.#key);
    this.end();
  }

  readonly end = (): void => {
    if (!this.active) return;
    this.picks = new Set();
    this.host.requestUpdate();
  };

  readonly #key = (event: KeyboardEvent): void => {
    if (this.active && !event.composedPath().some((node) => node instanceof HTMLDialogElement))
      selectionEscape(event, this.end);
  };

  readonly toggle = (ids: string[]): void => {
    if (!this.available) return;
    const next = new Set(this.picks);
    const remove = ids.every((id) => next.has(id));
    for (const id of ids) {
      if (remove) next.delete(id);
      else next.add(id);
    }
    this.picks = next;
    this.host.requestUpdate();
  };

  hostUpdate(): void {
    const scope = JSON.stringify([this.host.serviceVisit, this.host.party?.id, this.host.orderId]);
    this.count = 0;
    if (this.active) {
      const live = new Set<string>();
      if (scope === this.#scope && this.available) {
        for (const { row, kind, quantity } of this.slices()) {
          if (kind === "cancelled_charged" || !this.picks.has(row.lineId)) continue;
          if (
            row.unitPrecision === 0 &&
            row.countsWholePortions !== false &&
            /^\d+$/.test(quantity)
          )
            this.count += Number(quantity);
          else if (!live.has(row.lineId)) this.count++;
          live.add(row.lineId);
        }
      }
      if (!samePicks(live, this.picks)) this.picks = live;
    }
    this.#scope = scope;
  }
}
