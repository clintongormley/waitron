import { css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import { cardFrameStyles, type ZoneTab } from "@waitron/ui";
import type { TableState } from "../api/floor-api.js";
import { orderNumberWords } from "../widgets/order-number.js";

import type { ZoneJob } from "../widgets/floor-bar.js";
import { floorZoneMarkStyles } from "../widgets/floor-bar-styles.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import "../widgets/floor-key.js";

import { formatMoney, formatDayLength } from "@waitron/shared";
import { countText, currentLocale, t } from "../i18n/t.js";
import { orderLabel } from "../widgets/order-label.js";
import { paidInPart } from "../state/bill-state.js";
import { counterBalance, counterDishSummary } from "../widgets/counter-floor-row.js";
import { counterPreparationAlert, counterZoneAlert } from "../state/counter-ready.js";
import { latenessJob, readyText, mapKinds } from "../state/floor-look.js";

export function floorOverviewRooms(tabs: readonly ZoneTab[], roomKeys: ReadonlySet<string>) {
  return tabs.filter(({ key }) => roomKeys.has(key));
}

export function floorOverview(
  rooms: readonly ZoneTab[],
  tables: TableState[],
  marks: ReadonlyMap<string, ZoneJob>,
  select: (id: string) => void,
  counters: readonly CounterZoneSummary[],
  selectCounter: (id: string) => void,
  now: number,
  open: ((id: string, zoneId: string) => void) | undefined,
) {
  const both = rooms.length > 0 && counters.length > 0;
  const parked = counters
    .flatMap((c) => (c.parkedOrders ?? []).map((order) => ({ order, zoneId: c.id })))
    .sort((a, b) => b.order.openedAt.localeCompare(a.order.openedAt));
  const row = (id: string, name: string, room: boolean, hint: string, mark?: ZoneJob) =>
    html`<wt-choice-tile
      size="row"
      check-position="none"
      chevron
      data-floor-overview-zone=${room ? id : nothing}
      data-floor-overview-counter=${room ? nothing : id}
      data-mark=${mark?.kind ?? nothing}
      ?data-mark-warning=${mark?.warning}
      .label=${name}
      .hint=${mark?.words ?? hint}
      @click=${() => (room ? select : selectCounter)(id)}
    ></wt-choice-tile>`;
  return html`<div data-floor-overview>
    ${both ? html`<h2>${t("floor.counters_group")}</h2>` : nothing}
    ${repeat(
      counters,
      (c) => c.id,
      ({ id, name, ready, timedPreparing }) => {
        const kind = counterZoneAlert(timedPreparing, now);
        if (!kind) return row(id, name, false, ready.length ? readyText(ready.length) : "");
        const since = Math.min(
          ...timedPreparing!
            .filter((o) => counterPreparationAlert(o.preparationTiming, now) === kind)
            .map((o) => o.since),
        );
        const job = latenessJob(kind, since, now);
        return row(id, name, false, "", {
          kind,
          words: [job.text, job.time].filter(Boolean).join(" "),
          warning: false,
        });
      },
    )}
    ${both ? html`<h2>${t("floor.seating_group")}</h2>` : nothing}
    ${repeat(
      rooms,
      (r) => r.key,
      ({ key, name }) => {
        const members = tables.filter((table) => table.zoneId === key);
        const due = members.flatMap(({ nextReservation: r }) => (r?.due ? [r.time] : [])).sort()[0];
        const free = members.filter((table) => mapKinds(table, now).includes("free")).length;
        return row(
          key,
          name,
          true,
          countText(free, "floor.home_free_count", "floor.home_free_one"),
          marks.get(key) ??
            (due ? { kind: "reserved", words: t("floor.booking_due_at") + " " + due } : undefined),
        );
      },
    )}
    ${parked.length ? html`<h2>${t("counter.floor_parked_heading")}</h2>` : nothing}
    ${repeat(
      parked,
      ({ order }) => order.id,
      ({ order: o, zoneId }) => {
        const dishes = counterDishSummary(o);
        const { label, was } = orderNumberWords(o.orderNumber, o.formerNumbers, true);
        const number = was ? label + " " + was : label;
        const place = orderLabel({ ...o, label: null });
        const amount = formatMoney(o.total, currentLocale());
        const age = formatDayLength(
          Math.max(0, Math.floor((now - Date.parse(o.openedAt)) / 60000)),
        );
        return html`<wt-choice-tile
          size="row"
          check-position="none"
          chevron
          data-parked=${o.id}
          .label=${place ? number + " · " + place : number}
          .hint=${paidInPart(o) ? amount + "\n" + counterBalance(o.outstanding) : amount}
          ?disabled=${!open}
          @click=${() => open?.(o.id, zoneId)}
        >
          <span slot="detail"> ${dishes ? html`<span>${dishes}</span> · ` : nothing}${age} </span>
        </wt-choice-tile>`;
      },
    )}
  </div>`;
}

export function floorColumns(
  map: TemplateResult,
  jobs: TemplateResult | typeof nothing,
  zone: string | null | undefined,
): TemplateResult {
  return html`<div data-floor-columns>
    ${map} ${keyed(zone, html`<div class="floor-work">${jobs}</div>`)}
  </div>`;
}

export const floorOverviewStyles = css`
  ${floorZoneMarkStyles}

  [data-floor-columns] {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) min(44%, var(--wt-till-ticket-column-width));
    grid-template-rows: minmax(0, 1fr);
    min-block-size: 0;
    gap: var(--wt-space-4);
    padding-block: var(--wt-space-3);
  }
  .floor-work {
    ${cardFrameStyles}
    min-block-size: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .screen[data-floor-footer]:not(:has(> .floor-jobs)) > h1 {
    margin-inline: calc(-1 * var(--wt-space-3));
  }
  .screen > h1 {
    padding-inline: calc(5 * var(--wt-space-1));
    background: var(--wt-color-surface);
    margin: 0;
    display: flex;
    align-items: center;
    min-height: calc(15 * var(--wt-space-1));
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    border-bottom: 1px solid var(--wt-color-border);
  }
  [data-floor-overview] {
    padding-inline: var(--wt-space-1);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-2);
    align-content: start;
  }
  :host([data-wide-floor]) [data-floor-overview] {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    overflow: auto;
  }
  [data-floor-overview] h2 {
    grid-column: 1/-1;
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    text-transform: uppercase;
  }
  [data-floor-overview] h2:not(:first-child) {
    margin-top: var(--wt-space-2);
  }
  [data-floor-overview] wt-choice-tile::part(button) {
    min-height: calc(14 * var(--wt-space-1));
  }
  [data-floor-overview] wt-choice-tile::part(label) {
    font-size: calc(var(--wt-font-size-md) * 17 / 14);
  }
  [data-floor-overview] wt-choice-tile::part(hint) {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  [data-parked]::part(detail) {
    contain: inline-size;
  }
  [data-parked] [slot="detail"] {
    display: flex;
    gap: var(--wt-space-1);
    white-space: nowrap;
  }
  [data-parked] [slot="detail"] > span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  [data-floor-overview] [data-parked]::part(hint) {
    white-space: pre-line;
    font-variant-numeric: tabular-nums;
    font-size: var(--wt-font-size-sm);
  }
  [data-floor-overview] [data-parked]::part(hint)::first-line {
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-medium);
  }
  [data-floor-overview] [data-mark]::part(hint) {
    max-inline-size: 80%;
    font-size: calc(var(--wt-font-size-md) * 15 / 14);
    color: var(--floor-mark-color, var(--wt-color-warning));
    font-weight: var(--wt-font-weight-medium);
  }
  [data-floor-overview] [data-mark]::part(hint)::before {
    content: "";
    display: inline-block;
    width: var(--wt-space-3);
    height: var(--wt-space-3);
    border-radius: var(--wt-radius-full);
    margin-inline-end: var(--wt-space-2);
    background: currentColor;
    outline: var(--floor-mark-outline, none);
  }
  [data-floor-overview] :is([data-mark="clearing"], [data-mark="moving"])::part(hint)::before {
    background: transparent;
  }
`;
