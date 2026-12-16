import { selectionEscape } from "@waitron/ui/src/components/wt-selecting-header.js";
import { formMessage } from "@waitron/ui/src/components/wt-form-actions.js";
import { t, fill } from "../i18n/t.js";
import { sentDishRefusalText } from "../i18n/sent-item-refusal.js";
import { dishSummaryLabel } from "../widgets/dish-format.js";
import { MOVE_STATION_MAX_LINES } from "../till-app-helpers.js";
import { html, nothing, type ReactiveController } from "lit";
import { samePicks, type Picks } from "../state/portion-selection.js";
import type { SentSlice } from "../state/sent-panel.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

import { hasWholePortions, isStarted } from "../state/adjust-target.js";

function portions({ row, quantity }: SentSlice) {
  return hasWholePortions(row) && /^\d+$/.test(quantity) ? Number(quantity) : 1;
}

function summary(slices: SentSlice[]) {
  const counts = new Map<string, number>();
  const measured: string[] = [];
  for (const slice of slices) {
    const { row, quantity } = slice;
    if (hasWholePortions(row)) counts.set(row.name, (counts.get(row.name) ?? 0) + portions(slice));
    else measured.push(dishSummaryLabel(row.name, quantity, row.unitName));
  }
  return [...counts]
    .map(([name, n]) => dishSummaryLabel(name, String(n)))
    .concat(measured)
    .join(" · ");
}

export class SentSelecting implements ReactiveController {
  picks: Picks = new Set();
  count = 0;
  #scope = "";
  #explain = false;
  #opening = false;
  foot() {
    const picks = this.picks;
    const slices = this.slices().filter(
      (s) => s.kind !== "cancelled_charged" && picks.has(s.row.lineId),
    );
    const refusal = this.#refusal(slices);
    const move = () => {
      if (this.#opening || this.picks !== picks) return;
      if (refusal) {
        this.#explain = true;
        this.host.requestUpdate();
        return;
      }
      const stations = new Set(slices.map((s) => s.row.kitchen!.stationId));
      this.#opening = true;
      this.host.dispatchEvent(
        new CustomEvent("move-station", {
          bubbles: true,
          composed: true,
          detail: {
            workingOrderId: this.host.orderId,
            lineId: slices[0]!.row.lineId,
            lineIds: [...picks],
            name: summary(slices),
            stationId: stations.size === 1 ? slices[0]!.row.kitchen!.stationId : null,
            asked: () => this.picks === picks,
            settled: () => {
              this.#opening = false;
            },
            selection: {
              moved: () => {
                if (this.picks === picks) this.end();
              },
            },
          },
        }),
      );
    };
    return html`<wt-foot-button-bar class="foot-bar" data-selection-foot layout="row">
      ${this.#explain && refusal ? formMessage(refusal, "message") : nothing}
      <wt-button
        data-selected-station
        variant="secondary"
        .unavailable=${Boolean(refusal)}
        @click=${move}
        >${t("station.pick")}</wt-button
      >
    </wt-foot-button-bar>`;
  }

  #refusal(slices: SentSlice[]) {
    if (this.picks.size > MOVE_STATION_MAX_LINES) return t("table.station_too_many");
    const blocked = slices.filter((s) => !this.movable(s));
    if (!blocked.length) return "";
    const served = blocked.filter((s) => s.kind === "served");
    const started = blocked.filter((s) => s.row.kitchen && isStarted(s.row.kitchen));
    const affected = served.length ? served : started;
    if (!affected.length) {
      if (blocked.some((s) => !s.row.kitchen)) return t("move_station.refused.ticket.not_sent");
      if (blocked.some((s) => s.row.kitchen?.movable === false))
        return t("move_station.refused.ticket.made_here");
      return t("table.error");
    }
    const names = new Set(affected.map((s) => s.row.name));
    const n = String(affected.reduce((total, s) => total + portions(s), 0));
    if (served.length && names.size > 1) return fill(t("table.part_served"), { n });
    const dish =
      names.size === 1
        ? affected[0]!.row.name
        : fill(t("table.some_dishes"), {
            n,
          });
    return sentDishRefusalText({
      key: served.length ? "table.change_dish_served_void" : "table.change_kitchen_started",
      dish,
    });
  }

  constructor(
    private readonly host: TillTableOrderScreen,
    private readonly slices: () => readonly SentSlice[],
    private readonly movable: (slice: SentSlice) => boolean,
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
    this.#explain = false;
    this.picks = next;
    this.host.requestUpdate();
  };

  hostUpdate(): void {
    const scope = JSON.stringify([this.host.serviceVisit, this.host.party?.id, this.host.orderId]);
    this.count = 0;
    if (this.active) {
      const live = new Set<string>();
      if (scope === this.#scope && this.available) {
        for (const slice of this.slices()) {
          const { row, kind } = slice;
          if (kind === "cancelled_charged" || !this.picks.has(row.lineId)) continue;
          if (hasWholePortions(row) || !live.has(row.lineId)) this.count += portions(slice);
          live.add(row.lineId);
        }
      }
      if (!samePicks(live, this.picks)) this.picks = live;
    }
    this.#scope = scope;
  }
}
