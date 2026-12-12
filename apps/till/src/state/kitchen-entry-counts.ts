import type { KitchenApi, KitchenEntryCounts } from "../api/kitchen-api.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { fill, t } from "../i18n/t.js";
import { quantityText } from "../widgets/dish-format.js";
import { queuedLiveRefresh } from "./live-gate.js";

export class KitchenEntryCountRead {
  counts: KitchenEntryCounts = {};
  #stop?: () => void;

  constructor(private readonly redraw: () => void) {}

  open(
    chooser: HTMLElement,
    api: Pick<KitchenApi, "getKitchenEntryCounts">,
    live: TillLiveConnection | undefined,
  ): void {
    if (
      !chooser.matches("[data-floor-zone-chooser]") ||
      !chooser.querySelector("[data-floor-kitchen-row]")
    )
      return;
    this.close();
    const visit = new AbortController();
    // The chooser emits its final close on removal, when that event can only reach the chooser.
    chooser.addEventListener(
      "wt-row-actions-toggle",
      (event) => {
        if (event.target === chooser && !(event as CustomEvent<{ open: boolean }>).detail.open)
          this.close();
      },
      { signal: visit.signal },
    );
    const refresh = queuedLiveRefresh(live, {
      types: TILL_LIVE_TYPES.pass!,
      immediate: true,
      run: async () => {
        const signal = AbortSignal.any([visit.signal, AbortSignal.timeout(5000)]);
        let counts: KitchenEntryCounts;
        try {
          counts = await api.getKitchenEntryCounts({ signal });
        } catch {
          counts = {};
        }
        if (visit.signal.aborted) return;
        this.counts = counts;
        this.redraw();
      },
    });
    this.#stop = () => {
      refresh.stop();
      visit.abort();
    };
  }

  close(): void {
    if (this.#stop === undefined) return;
    this.#stop();
    this.#stop = undefined;
    this.counts = {};
    this.redraw();
  }
}

export function kitchenEntryCountText(thousandths: number | undefined, station: boolean) {
  if (thousandths === undefined || thousandths <= 0) return undefined;
  if (thousandths === 1000)
    return t(station ? "floor.kitchen_cooking_one" : "floor.kitchen_send_one");
  const n = quantityText(String(thousandths / 1000));
  return fill(t(station ? "floor.kitchen_cooking" : "floor.kitchen_send"), { n });
}
