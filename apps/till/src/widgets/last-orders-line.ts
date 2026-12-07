import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-icon.js";
import type { TillProduct } from "../api/menu-api.js";
import type { LastOrders } from "../state/last-orders.js";
import type { EndedPeriod } from "../state/late-send.js";
import { minutesToFire } from "../state/release-reminder.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dotPartStyles, dotParts } from "./dot-parts.js";

const MINUTE = 60_000;

function joined(names: readonly string[]): string {
  return new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names);
}

function closedText(names: readonly string[]): string {
  return fill(t(names.length > 1 ? "last_orders.closed_many" : "last_orders.closed"), {
    station: joined(names),
  });
}

/** The words beside a marked dish: its station closed, or, for a dish the last orders read does
 * not answer, its period ended. */
export function endedPeriodWords({ periodName, station }: EndedPeriod): string {
  return station === undefined
    ? t("basket.period_ended").replace("{period}", () => periodName)
    : closedText([station]);
}

function countingText(names: readonly string[], minutes: number): string {
  return fill(t("last_orders.counting"), { station: joined(names), n: String(minutes) });
}

/** The station a dish asks, when it is one to name: No preparation never is. */
function namedStation(state: LastOrders, menuItemId: string | undefined) {
  const dish = state.dish(menuItemId);
  return dish === undefined || dish.noPreparation ? undefined : (dish.station ?? undefined);
}

/** "Kitchen closed" for a stopped dish, the countdown for one in its last ten minutes. */
export function dishLastOrdersWords(
  state: LastOrders | undefined,
  menuItemId: string | undefined,
): string | undefined {
  if (state === undefined) return undefined;
  const station = namedStation(state, menuItemId);
  const at = state.boxNow();
  const mark = state.dishState(menuItemId, at);
  if (station === undefined || mark === "normal") return undefined;
  if (mark === "stopped") return closedText([station.name]);
  return countingText([station.name], minutesToFire(state.dish(menuItemId)!.stopsAt!, at));
}

/** Every station with a stopped dish among `menuItemIds`, then the soonest within its ten minutes,
 * stations stopping at the same minute named together. */
export function lastOrdersLineParts(
  state: LastOrders | undefined,
  menuItemIds: readonly (string | undefined)[],
): string[] {
  if (state === undefined) return [];
  const at = state.boxNow();
  const closed = new Set<string>();
  const counting = new Map<number, { stopsAt: number; stations: Set<string> }>();
  for (const id of menuItemIds) {
    const station = namedStation(state, id);
    if (station === undefined) continue;
    const mark = state.dishState(id, at);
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
    parts.push(countingText(names(group.stations), minutesToFire(group.stopsAt, at)));
  return parts;
}

/** The clock and words of a dish's or the menu's last orders. */
export function lastOrdersNote(
  words: string | readonly string[],
  kind: "line" | "closed",
): TemplateResult {
  const parts = typeof words === "string" ? [words] : words;
  return html`<p class="last-orders-note" data-last-orders-note=${kind}>
    <span class="last-orders-clock"><wt-icon name="clock" aria-hidden="true"></wt-icon></span
    ><span>${dotParts(parts)}</span>
  </p>`;
}

/** The line under the menu's box, search and filters, over the dishes of the menu shown and,
 * by their `setMenuDishKey` keys, the dishes inside its set menus; a menu held since its period
 * ended first says that period ended. */
export function lastOrdersLine(
  state: LastOrders | undefined,
  shown: readonly TillProduct[],
  setMenuDishKeys: readonly string[],
  heldPeriod?: string,
): TemplateResult | typeof nothing {
  const parts = [
    ...(heldPeriod === undefined ? [] : [fill(t("basket.period_ended"), { period: heldPeriod })]),
    ...lastOrdersLineParts(state, [
      ...shown.map((product) => product.menuItemId),
      ...setMenuDishKeys,
    ]),
  ];
  return parts.length === 0 ? nothing : lastOrdersNote(parts, "line");
}

export const lastOrdersNoteStyles = css`
  ${dotPartStyles}

  .last-orders-note {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
    margin: 0;
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
  }

  /* One line tall, so the clock sits level with the first line of a note that wraps. */
  .last-orders-note > .last-orders-clock {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    block-size: 1lh;
  }

  .last-orders-note > span {
    min-inline-size: 0;
  }

  [data-last-orders-note="line"] {
    padding-block-start: var(--wt-space-2);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-normal);
  }

  [data-last-orders-note="line"] wt-icon {
    width: var(--wt-font-size-md);
    height: var(--wt-font-size-md);
  }

  [data-last-orders-note="closed"] {
    margin-block-end: var(--wt-space-4);
  }
`;
