import { orderColumnWidth } from "./order-column-styles.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { parkedDetail, parkedRowStyles } from "../widgets/parked-row.js";
import { parkedTime } from "../state/counter-zone-summaries.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import { cardFrameStyles, type ZoneTab } from "@waitron/ui";
import { groupTables } from "../state/table-signals.js";
import type { TableState } from "../api/floor-api.js";
import { orderPreviewStyles } from "../widgets/order-preview.js";
import { orderNumberStyles } from "../widgets/order-number.js";

import type { ZoneJob } from "../widgets/floor-bar.js";
import { floorZoneMarkStyles } from "../widgets/floor-bar-styles.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import {
  sectionFor,
  type CounterSection,
  isHeldCounterOrder,
  type CounterFloorOrder,
  type CounterZoneSummary,
} from "../state/counter-zone-summaries.js";
import "../widgets/floor-key.js";

import { countText, t } from "../i18n/t.js";
import { heldOrderLabel, orderLabel } from "../widgets/order-label.js";
import { amountToPay, paidInPart } from "../state/bill-state.js";
import { counterFloorRow, counterListRowStyles } from "../widgets/counter-floor-row.js";
import {
  counterPreparationAlert,
  counterZoneAlert,
  readyToHandOver,
} from "../state/counter-ready.js";
import { latenessJob, readyText, mapKinds } from "../state/floor-look.js";

export function floorOverviewRooms(tabs: readonly ZoneTab[], roomKeys: ReadonlySet<string>) {
  return tabs.filter(({ key }) => roomKeys.has(key));
}

export interface KitchenGroup {
  tiles: TemplateResult;
  choice:
    { label: string; kitchen: () => void; collect: () => void; dismiss: () => void } | undefined;
}

export function floorOverview(
  rooms: readonly ZoneTab[],
  tables: TableState[],
  marks: ReadonlyMap<string, ZoneJob>,
  select: (id: string) => void,
  counters: readonly CounterZoneSummary[],
  selectCounter: (id: string) => void,
  now: number,
  open: ((order: CounterFloorOrder, zoneId: string) => void) | undefined,
  kitchen: KitchenGroup | undefined,
  billList?: (room: TableState[]) => TemplateResult,
  roomParks: readonly { order: CounterFloorOrder; zoneId: string }[] = [],
) {
  const both = rooms.length > 0 && counters.length > 0;
  const groups = billList ? billRooms(rooms, tables) : [];
  const time = (o: CounterFloorOrder) => (isHeldCounterOrder(o) ? parkedTime(o) : o.openedAt);
  const orders = counters
    .flatMap((c) =>
      ((billList ? c.billOrders : c.parkedOrders) ?? []).map((order) => ({ order, zoneId: c.id })),
    )
    .concat(roomParks)
    .sort((a, b) => time(b.order).localeCompare(time(a.order)));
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
  const content = billList
    ? html`
        ${groups.length || orders.length ? nothing : emptyReadMessage(t("floor.no_open_bills"))}
        ${groups.map(
          (group) =>
            html`<h2>${group.name}</h2>
              ${billList(group.tables)}`,
        )}
      `
    : html`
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
            const due = members
              .flatMap(({ nextReservation: r }) => (r?.due ? [r.time] : []))
              .sort()[0];
            const free = members.filter((table) => mapKinds(table, now).includes("free")).length;
            return row(
              key,
              name,
              true,
              countText(free, "floor.home_free_count", "floor.home_free_one"),
              marks.get(key) ??
                (due
                  ? { kind: "reserved", words: t("floor.booking_due_at") + " " + due }
                  : undefined),
            );
          },
        )}
      `;
  const section = (kind: CounterSection, title: string) => {
    const rows = orders.filter(({ order }) => sectionFor(order) === kind);
    return rows.length
      ? html`<h2>${title}</h2>
          ${repeat(
            rows,
            ({ order }) => order.id,
            ({ order: o, zoneId }) => {
              const held = isHeldCounterOrder(o);
              const unsent = held && o.sentAt == null;
              const ready = readyToHandOver(o);
              return html`<div data-parked=${unsent ? o.id : nothing} ?inert=${!open}>
                ${counterFloorRow(o, now, {
                  label: held ? heldOrderLabel(o) : orderLabel(o),
                  open: () => open?.(o, zoneId),
                  amount: o.total,
                  ...(held && paidInPart(o)
                    ? { outstanding: unsent ? o.outstanding : amountToPay(o.outstanding) }
                    : {}),
                  ...(unsent
                    ? { detail: parkedDetail(o, now) }
                    : {
                        unpaid: true,
                        unsent: o.counts.unsent,
                        preparationTiming: ready ? undefined : o.preparationTiming,
                        minutesSince: ready ? (o.readyAt ?? o.sentAt) : o.sentAt,
                      }),
                })}
              </div>`;
            },
          )}`
      : nothing;
  };
  const choice = kitchen?.choice;
  return html`<div data-floor-overview ?data-bills=${!!billList}>
      ${content} ${section("parked", t("counter.floor_parked_heading"))}
      ${section("ready", t("counter.floor_ready"))}
      ${section("preparing", t("counter.floor_preparing"))}
      ${section("later", t("counter.floor_later"))} ${kitchen?.tiles}
    </div>
    ${
      choice
        ? html`<wt-step-sheet
            ${trackDialog()}
            modal
            open
            .heading=${choice.label}
            @wt-step-sheet-dismiss=${choice.dismiss}
          >
            <wt-answer-row
              label=${t("floor.job_to_collect")}
              @click=${choice.collect}
            ></wt-answer-row>
            <wt-answer-row
              label=${t("floor.kitchen_screens")}
              @click=${choice.kitchen}
            ></wt-answer-row>
          </wt-step-sheet>`
        : nothing
    }`;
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
  ${orderPreviewStyles}
  ${counterListRowStyles}
  ${orderNumberStyles}
  ${floorZoneMarkStyles}
  ${emptyReadMessageStyles}
  :host([data-bills-home]) {
    block-size: 100%;
    min-block-size: 0;
  }
  .screen:has([data-bills]) {
    min-block-size: 0;
  }
  [data-bills] {
    overflow: auto;
  }
  [data-bills] > :is(.grid, .empty-read-message) {
    grid-column: 1/-1;
  }
  [data-find-bill] {
    border: 0;
    padding: 0;
    background: var(--wt-color-surface);
    text-align: start;
    cursor: pointer;
  }

  ${orderColumnWidth("[data-floor-columns]")}
  [data-floor-columns] {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) var(--order-column-width);
    margin-inline-end: calc(-1 * var(--wt-space-3));
    grid-template-rows: minmax(0, 1fr);
    min-block-size: 0;
    gap: var(--wt-space-4);
    padding-block: var(--wt-space-3);
  }
  .floor-work {
    ${cardFrameStyles}
    border-inline-end: 0;
    border-start-end-radius: 0;
    border-end-end-radius: 0;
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
    padding-block-start: max(0px, var(--wt-space-4) - var(--wt-page-padding, 0px));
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
  ${parkedRowStyles}
  [data-floor-overview] [data-mark]::part(hint) {
    max-inline-size: 80%;
    font-size: calc(var(--wt-font-size-md) * 15 / 14);
    color: var(--floor-mark-color, var(--wt-color-warning));
    font-weight: var(--wt-font-weight-medium);
  }
  [data-floor-overview] [data-floor-kitchen-row][data-mark]::part(hint) {
    max-inline-size: 100%;
  }
  [data-floor-kitchen-row]::part(hint-suffix) {
    display: inline-block;
    white-space: pre-wrap;
    color: var(--wt-color-text-muted);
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

export function billRooms(rooms: readonly ZoneTab[], tables: readonly TableState[]) {
  const bills = groupTables(tables, (table) =>
    table.hasOpenTab ? { key: table.party?.id ?? table.id, value: table } : null,
  );
  return rooms.flatMap(({ key, name }) => {
    const cards = bills.filter(({ table }) => table.zoneId === key).map(({ table }) => table);
    return cards.length ? [{ key, name, tables: cards }] : [];
  });
}
