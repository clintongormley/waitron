import { selectedRows, type CancelSelection } from "./cancel-selected.js";
import { sentSections } from "../state/sent-sections.js";
import { selectionEscape } from "@waitron/ui/src/components/wt-selecting-header.js";
import { formMessage } from "@waitron/ui/src/components/wt-form-actions.js";
import { t, fill } from "../i18n/t.js";
import { sentDishRefusalText } from "../i18n/sent-item-refusal.js";
import { dishQuantityText } from "../widgets/dish-format.js";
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
    else measured.push(dishQuantityText(row.name, quantity, row));
  }
  return [...counts]
    .map(([name, n]) => dishQuantityText(name, String(n)))
    .concat(measured)
    .join(" · ");
}

export class SentSelecting implements ReactiveController {
  picks: Picks = new Set();
  count = 0;
  #scope = "";
  #explain: "move" | "cancel" | false = false;
  #opening = false;
  #picked(slice: SentSlice) {
    if (slice.kind === "served") return false;
    return slice.kind !== "cancelled_charged" && this.picks.has(slice.row.lineId);
  }
  foot() {
    const picks = this.picks;
    const selected = this.slices().filter(
      (slice) => picks.has(slice.row.lineId) && slice.kind !== "cancelled_charged",
    );
    const slices = selected.filter((slice) => slice.kind !== "served");
    // A station move affects the whole line, including portions already served.
    const refusal = this.#refusal(selected);
    const move = () => {
      if (this.#opening || this.picks !== picks) return;
      if (refusal) {
        this.#explain = "move";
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
    const rows = selectedRows(
      sentSections(
        this.host.currentOrders!,
        this.host.orderId ?? "",
        this.sent.sentPortionKey(),
      ).flatMap((section) => section.rows),
      picks,
    );
    const tooMany = rows.length > 100;
    const n = String(this.count);
    const cancel = () => {
      if (this.#opening || this.picks !== picks) return;
      if (tooMany) {
        this.#explain = "cancel";
        this.host.requestUpdate();
        return;
      }
      if (!rows.length) return;
      this.#opening = true;
      const selection: CancelSelection = {
        count: this.count,
        summary: summary(slices),
        rows,
        revision: this.host.revision,
        current: () => this.picks === picks,
        settled: () => {
          this.#opening = false;
        },
        done: () => {
          if (this.picks === picks) this.end();
        },
      };
      this.host.dispatchEvent(
        new CustomEvent("cancel-item", {
          bubbles: true,
          composed: true,
          detail: { lineId: rows[0]!.lineId, selection },
        }),
      );
    };
    const message =
      this.#explain === "move"
        ? refusal
        : this.#explain === "cancel" && tooMany
          ? t("table.cancel_too_many")
          : "";
    return html`<wt-foot-button-bar class="foot-bar" data-selection-foot layout="row">
      ${this.host.footRefusals} ${message ? formMessage(message, "message") : nothing}
      <wt-button
        data-selected-cancel
        variant="secondary"
        aria-label=${fill(t(this.count === 1 ? "cancel.one" : "cancel.many"), { n })}
        .unavailable=${tooMany}
        @click=${cancel}
        >${this.count === 1 ? t("cancel.one") : fill(t("cancel.count"), { n })}</wt-button
      >
      ${
        this.#billStatus === "open"
          ? html`<wt-button
              data-selected-station
              variant="secondary"
              .unavailable=${Boolean(refusal)}
              @click=${move}
              >${t("station.pick")}</wt-button
            >`
          : nothing
      }
    </wt-foot-button-bar>`;
  }

  #refusal(slices: SentSlice[]) {
    if (this.picks.size > MOVE_STATION_MAX_LINES) return t("table.station_too_many");
    const blocked = slices.filter((s) => !this.sent.canMoveSent(s));
    if (!blocked.length) return "";
    const served = blocked.filter((s) => s.kind === "served");
    const started = blocked.filter((s) => s.row.kitchen && isStarted(s.row.kitchen));
    const affected = served.length
      ? served
      : started.length
        ? started
        : blocked.filter((s) => !s.row.kitchen || !s.row.kitchen.movable);
    if (!affected.length) return t("table.error");
    const names = new Set(affected.map((s) => s.row.name));
    const n = String(affected.reduce((total, s) => total + portions(s), 0));
    if (served.length && names.size > 1) return fill(t("table.several_served"), { n });
    const dish = names.size === 1 ? affected[0]!.row.name : fill(t("table.some_dishes"), { n });
    if (!served.length && !started.length) return fill(t("table.no_station"), { dish });
    return sentDishRefusalText({
      key: served.length ? "table.change_dish_served_void" : "table.change_kitchen_started",
      dish,
    });
  }

  constructor(
    private readonly host: TillTableOrderScreen,
    private readonly slices: () => readonly SentSlice[],
    private readonly sent: import("./till-table-order-sent-dishes.js").TableOrderSentDishes,
    private readonly drafting: () => boolean,
  ) {
    host.addController(this);
  }

  get #billStatus() {
    return this.host.bills.find((bill) => bill.workingOrderId === this.host.orderId)?.status;
  }

  get available(): boolean {
    const { party, currentOrders } = this.host;
    return (
      !this.host.dishChangesDisabled &&
      party !== null &&
      currentOrders !== null &&
      !this.drafting() &&
      (this.#billStatus === "open" || this.#billStatus === "settled")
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
    if (!ids.length || !this.available) return;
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
    const { serviceVisit, party, orderId } = this.host;
    const scope = JSON.stringify([serviceVisit, party?.id, orderId, this.#billStatus]);
    this.count = 0;
    if (this.active) {
      const live = new Set<string>();
      if (scope === this.#scope && this.available) {
        for (const slice of this.slices()) {
          if (!this.#picked(slice)) continue;
          const { row } = slice;
          if (hasWholePortions(row) || !live.has(row.lineId)) this.count += portions(slice);
          live.add(row.lineId);
        }
      }
      if (!samePicks(live, this.picks)) this.picks = live;
    }
    this.#scope = scope;
  }
}
