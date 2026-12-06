import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-icon.js";
import type { TillProduct } from "../api/menu-api.js";
import type { LastOrders } from "../state/last-orders.js";
import { currentLocale, fill, t } from "../i18n/t.js";

const MINUTE = 60_000;

function joined(names: readonly string[]): string {
  return new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names);
}

function closedText(names: readonly string[]): string {
  return fill(t(names.length > 1 ? "last_orders.closed_many" : "last_orders.closed"), {
    station: joined(names),
  });
}

export function stationClosedText(station: string): string {
  return closedText([station]);
}

function countingText(names: readonly string[], minutes: number): string {
  return fill(t("last_orders.counting"), { station: joined(names), n: String(minutes) });
}

/** The station a dish asks, when it is one to name: No preparation never is. */
function namedStation(state: LastOrders, menuItemId: string | undefined) {
  const dish = state.dish(menuItemId);
  return dish === undefined || dish.noPreparation ? undefined : (dish.station ?? undefined);
}

function minutesLeft(state: LastOrders, stopsAt: number, tillNow: number): number {
  return Math.ceil((stopsAt - state.boxNow(tillNow)) / MINUTE);
}

/** "Kitchen closed" for a stopped dish, the countdown for one in its last ten minutes. */
export function dishLastOrdersWords(
  state: LastOrders | undefined,
  menuItemId: string | undefined,
  tillNow = Date.now(),
): string | undefined {
  if (state === undefined) return undefined;
  const station = namedStation(state, menuItemId);
  const mark = state.dishState(menuItemId, tillNow);
  if (station === undefined || mark === "normal") return undefined;
  if (mark === "stopped") return closedText([station.name]);
  return countingText(
    [station.name],
    minutesLeft(state, state.dish(menuItemId)!.stopsAt!, tillNow),
  );
}

/** The station closed for a stopped dish, for its warning row and product window. */
export function dishClosedWords(
  state: LastOrders | undefined,
  menuItemId: string | undefined,
  tillNow = Date.now(),
): string | undefined {
  return state?.dishState(menuItemId, tillNow) === "stopped"
    ? dishLastOrdersWords(state, menuItemId, tillNow)
    : undefined;
}

/** Every station with a stopped dish among `menuItemIds`, then the soonest within its ten minutes,
 * stations stopping at the same minute named together. */
export function lastOrdersLineText(
  state: LastOrders | undefined,
  menuItemIds: readonly (string | undefined)[],
  tillNow = Date.now(),
): string | undefined {
  if (state === undefined) return undefined;
  const closed = new Set<string>();
  const counting = new Map<number, { stopsAt: number; stations: Set<string> }>();
  for (const id of menuItemIds) {
    const station = namedStation(state, id);
    if (station === undefined) continue;
    const mark = state.dishState(id, tillNow);
    if (mark === "stopped") closed.add(station.id);
    else if (mark === "clock") {
      const stopsAt = state.dish(id)!.stopsAt!;
      const minute = Math.floor(stopsAt / MINUTE);
      const group = counting.get(minute) ?? { stopsAt, stations: new Set<string>() };
      group.stopsAt = Math.min(group.stopsAt, stopsAt);
      group.stations.add(station.id);
      counting.set(minute, group);
    }
  }
  const names = (ids: ReadonlySet<string>) =>
    state.answer.stations.filter((station) => ids.has(station.id)).map((station) => station.name);
  const parts: string[] = [];
  if (closed.size > 0) parts.push(closedText(names(closed)));
  const soonest = Math.min(...counting.keys());
  const group = counting.get(soonest);
  if (group !== undefined)
    parts.push(countingText(names(group.stations), minutesLeft(state, group.stopsAt, tillNow)));
  return parts.length === 0 ? undefined : parts.join(" · ");
}

/** The line under the menu's box, search and filters, over the dishes of the menu shown. */
export function lastOrdersLine(
  state: LastOrders | undefined,
  shown: readonly TillProduct[],
): TemplateResult | typeof nothing {
  const text = lastOrdersLineText(
    state,
    shown.map((product) => product.menuItemId),
  );
  return text === undefined
    ? nothing
    : html`<p class="last-orders-line" data-last-orders-line>
        <wt-icon name="clock" aria-hidden="true"></wt-icon><span>${text}</span>
      </p>`;
}

export const lastOrdersLineStyles = css`
  .last-orders-line {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin: 0;
    padding-block-start: var(--wt-space-2);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  .last-orders-line wt-icon {
    flex-shrink: 0;
  }
`;
