import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import { styleMap } from "lit/directives/style-map.js";
import { cardFrameStyles, fitSmallMap, type FloorMapTable, type ZoneTab } from "@waitron/ui";
import type { TableState } from "../api/floor-api.js";
import { mapTables } from "../state/floor-map.js";
import { LANDSCAPE_PHONE } from "../widgets/chooser-styles.js";
import type { ZoneJob } from "../widgets/floor-bar.js";
import { floorZoneMarkStyles } from "../widgets/floor-bar-styles.js";
import { floorZoneDot } from "../widgets/floor-zone-dot.js";
import { floorCounterCards, floorCounterCardStyles } from "./floor-counter-cards.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import "../widgets/floor-key.js";

/** `cardFrameStyles`' border. */
const CARD_BORDER_PX = 1;

export interface OverviewRoom extends ZoneTab {
  tables: FloorMapTable[];
}

export function floorOverviewRooms(
  tabs: readonly ZoneTab[],
  roomKeys: ReadonlySet<string>,
  tables: readonly TableState[],
  now: number,
): OverviewRoom[] {
  return tabs
    .filter(({ key }) => roomKeys.has(key))
    .map((tab) => ({
      ...tab,
      tables: mapTables(
        tables.filter(({ zoneId }) => zoneId === tab.key),
        now,
      ),
    }));
}

export function floorOverview(
  rooms: readonly OverviewRoom[] | undefined,
  marks: ReadonlyMap<string, ZoneJob>,
  select: (key: string) => void,
  jobs: TemplateResult | typeof nothing,
  counters: readonly CounterZoneSummary[],
  selectCounter: (id: string) => void,
  now: number,
): TemplateResult | typeof nothing {
  const cards = floorCounterCards(counters, selectCounter, now);
  if (rooms === undefined) return cards === nothing ? jobs : html`${cards}${jobs}`;
  return floorColumns(
    html`<div class="overview-maps-area">
      <till-floor-key></till-floor-key>
      <div class="overview-maps">
        ${repeat(
          rooms,
          ({ key }) => key,
          (room) => overviewCard(room, marks, select, room.tables.length > 0),
        )}
        ${cards}
      </div>
    </div>`,
    jobs,
    null,
  );
}

function spaces(host: Element): (token: string) => number {
  const styles = getComputedStyle(host);
  return (token) => parseFloat(styles.getPropertyValue(token));
}

/** A card's padding and border, both sides together. */
function cardEdges(host: Element): number {
  return 2 * (spaces(host)("--wt-space-3") + CARD_BORDER_PX);
}

/** The width of a small map in a card as wide as the page's column, `stackWidth`. */
export function smallMapWidth(host: Element, stackWidth: number): number {
  return stackWidth - cardEdges(host);
}

/** The tallest map that shows whole, under its area's name and in its card, on a page `pageHeight`
 * px high. */
export function smallMapRoom(host: Element, pageHeight: number, nameHeight: number): number {
  return pageHeight - nameHeight - spaces(host)("--wt-space-2") - cardEdges(host);
}

/** All zones' Map on a phone: one card under another, each area too cramped for a map `mapWidth`
 * wide, and no taller than `mapRoom`, a block. Held sideways, blocks next to each other share a row.
 * Until that width is known, a card shows only its name and its dot. */
export function floorOverviewMap(
  rooms: readonly OverviewRoom[],
  marks: ReadonlyMap<string, ZoneJob>,
  select: (key: string) => void,
  transfers: TemplateResult | typeof nothing,
  counters: readonly CounterZoneSummary[],
  selectCounter: (id: string) => void,
  now: number,
  mapWidth: number | undefined,
  mapRoom: number,
): TemplateResult {
  return html`<div class="overview-stack">
    <div class="overview-name-probe" aria-hidden="true"></div>
    ${transfers}
    <till-floor-key></till-floor-key>
    ${repeat(
      rooms,
      ({ key }) => key,
      (room) => {
        const fit =
          mapWidth === undefined
            ? null
            : fitSmallMap(
                room.tables.map(({ placement }) => placement),
                mapWidth,
                mapRoom,
              );
        return overviewCard(room, marks, select, fit?.isMap === true, fit ?? undefined);
      },
    )}
    ${floorCounterCards(counters, selectCounter, now)}
  </div>`;
}

function overviewCard(
  { key, name, tables }: OverviewRoom,
  marks: ReadonlyMap<string, ZoneJob>,
  select: (key: string) => void,
  showMap: boolean,
  fit?: { height: number; isMap: boolean },
): TemplateResult {
  const mark = marks.get(key);
  const block = fit?.isMap === false;
  return html`<article
    class="overview-room"
    ?data-overview-block=${block}
    data-mark=${(block && mark?.kind) || nothing}
    ?data-mark-warning=${block && mark?.warning}
  >
    <button type="button" data-floor-overview-zone=${key} @click=${() => select(key)}>
      <span>${name}</span>${
        mark === undefined
          ? nothing
          : block
            ? html`<span class="floor-alert-text">${mark.words}</span>`
            : floorZoneDot(mark.kind, mark.warning, mark.words)
      }
    </button>
    ${
      showMap
        ? html`<wt-floor-map
            inert
            aria-hidden="true"
            fit-round-captions
            style=${fit === undefined ? nothing : styleMap({ "block-size": `${fit.height}px` })}
            .tables=${tables}
            .fitKey=${key}
            .reducedMotion=${true}
          ></wt-floor-map>`
        : nothing
    }
  </article>`;
}

export function floorColumns(
  map: TemplateResult,
  jobs: TemplateResult | typeof nothing,
  zone: string | null | undefined,
): TemplateResult {
  return html`<div data-floor-columns ?data-floor-overview=${zone === null}>
    ${map} ${keyed(zone, html`<div class="floor-work">${jobs}</div>`)}
  </div>`;
}

export const floorOverviewStyles = css`
  ${floorZoneMarkStyles}
  ${floorCounterCardStyles}

  [data-floor-columns] {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) min(44%, var(--wt-till-ticket-column-width));
    grid-template-rows: minmax(0, 1fr);
    min-block-size: 0;
    gap: var(--wt-space-4);
    padding-block: var(--wt-space-3);
  }
  .screen:has(> [data-floor-overview]) {
    container: floor-overview / inline-size;
  }
  @container floor-overview (inline-size <= 72rem) {
    /* A room's table names and two Counter headings share the space left by the jobs. */
    [data-floor-overview]:has(
      .overview-room:nth-child(odd) + .floor-counter-cards > :nth-child(2)
    ) {
      grid-template-columns:
        minmax(0, 1fr)
        min(44%, var(--wt-till-ticket-column-width) - 3 * var(--wt-space-4));
    }
    .overview-room:nth-child(odd) + .floor-counter-cards:has(> :nth-child(2)) {
      column-gap: var(--wt-space-3);
      --counter-card-compact-inset: var(--wt-space-1);
      --counter-card-heading-gap: calc(var(--wt-space-1) / 2);
      /* The chevron's drawing leaves its box's start empty: the title may use that space. */
      --counter-card-icon-pull: calc(-1 * var(--wt-space-1));
    }
  }
  .overview-maps-area {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: var(--wt-space-2);
    min-block-size: 0;
  }
  .overview-maps-area > till-floor-key {
    justify-self: end;
  }
  .overview-maps-area > till-floor-key::part(tap) {
    padding-inline-end: 0;
  }
  .overview-maps {
    display: grid;
    align-content: start;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: var(--wt-space-4);
  }
  .overview-maps > :is(.overview-room, .floor-counter-cards) {
    grid-column: span 6;
  }
  /* Leave room for both the map's table numbers and the two counters' headings. */
  .overview-maps > .overview-room:nth-child(odd):has(+ .floor-counter-cards > :nth-child(2)) {
    grid-column: span 5;
  }
  .overview-maps > .overview-room:nth-child(odd) + .floor-counter-cards:has(> :nth-child(2)) {
    grid-column: span 7;
  }
  .overview-room,
  .floor-work {
    ${cardFrameStyles}
  }
  .floor-work {
    min-block-size: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .overview-room {
    position: relative;
    padding: var(--wt-space-3);
  }
  :is(.overview-room, .floor-counter-card) > button,
  .overview-name-probe {
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    font-weight: var(--wt-font-weight-bold);
  }
  .overview-room button {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    inline-size: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font-family: inherit;
    line-height: inherit;
    text-align: start;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .overview-room button::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  .overview-room:has(button:focus-visible) {
    outline: var(--pointer-focus-ring, 2px solid var(--wt-color-focus));
  }
  .overview-room wt-floor-map {
    margin-block-start: var(--wt-space-2);
    inline-size: 100%;
    aspect-ratio: 3 / 2;
    max-block-size: calc(5 * var(--wt-space-6));
    outline: none;
  }
  .overview-maps:not(:has(> .overview-room:nth-child(3))) {
    align-content: stretch;
  }
  .overview-maps:has(> .floor-counter-cards:nth-child(3)) {
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .overview-maps:not(:has(> .overview-room:nth-child(3))) .overview-room {
    display: flex;
    flex-direction: column;
  }
  .overview-maps:not(:has(> .overview-room:nth-child(3))) wt-floor-map {
    min-block-size: 0;
    max-block-size: none;
    aspect-ratio: auto;
  }
  .overview-maps > .floor-counter-cards:nth-child(odd) {
    grid-column: 1 / -1;
  }
  /* The screen's own side padding makes up the rest of the cards' 16 px from its edge. */
  .overview-stack {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-4);
    margin-inline: calc(var(--wt-space-4) - var(--wt-space-3));
    padding-block: var(--wt-space-3);
  }
  /* One line of a card's name, for measuring: it takes no room and paints nothing. */
  .overview-name-probe {
    position: absolute;
    block-size: 1lh;
  }
  .overview-stack > till-floor-key {
    justify-self: end;
    margin-block-end: calc(var(--wt-space-2) - var(--wt-space-4));
  }
  .overview-stack > till-floor-key::part(tap) {
    padding-inline-end: 0;
  }
  .overview-stack wt-floor-map {
    min-block-size: 0;
    max-block-size: none;
    aspect-ratio: auto;
  }
  .overview-room[data-overview-block] {
    display: flex;
    align-items: center;
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
    background: var(--floor-mark-color, var(--wt-color-surface));
    color: var(--floor-mark-text, var(--wt-color-text));
  }
  .overview-room[data-mark] {
    border-color: transparent;
  }
  .overview-room[data-mark]:not(:has(button:focus-visible)) {
    outline: var(--floor-mark-outline, none);
    outline-width: var(--wt-field-line-width-active);
    outline-offset: calc(-1 * var(--wt-field-line-width-active));
  }
  /* The fill and the edge fade on a layer behind the name, which stays at full strength. */
  [data-floor-offline] .overview-room[data-overview-block] {
    isolation: isolate;
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
  }
  [data-floor-offline] .overview-room[data-mark]::before {
    content: "";
    position: absolute;
    inset: -1px;
    z-index: -1;
    border-radius: inherit;
    background: var(--floor-mark-color, transparent);
    opacity: 0.5;
  }
  [data-floor-offline] .overview-room[data-mark]:not(:has(button:focus-visible)) {
    outline: none;
  }
  [data-floor-offline] .overview-room[data-mark]:not(:has(button:focus-visible))::before {
    outline: var(--floor-mark-outline, none);
    outline-width: var(--wt-field-line-width-active);
    outline-offset: calc(-1 * var(--wt-field-line-width-active));
  }
  .overview-room[data-overview-block] button {
    outline: none;
  }
  /* Over the card's own border, so a tap on the very edge counts. */
  .overview-room[data-overview-block] button::after {
    inset: -1px;
  }
  :host(:not([data-wide-floor])) .overview-stack > .floor-counter-cards {
    margin: 0;
  }
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .overview-stack {
      display: flex;
      flex-wrap: wrap;
    }
    .overview-stack > * {
      flex: 0 0 100%;
      min-inline-size: 0;
    }
    .overview-stack > till-floor-key {
      display: flex;
      justify-content: flex-end;
    }
    .overview-stack > [data-overview-block] {
      flex: 1 1 max(4 * var(--wt-tap-min), (100% - 2 * var(--wt-space-4)) / 3);
    }
  }
  .overview-room wt-floor-map::part(unsent) {
    --wt-floor-pencil-size: calc(var(--wt-space-1) * 3.5);
    --wt-floor-pencil-icon: var(--wt-space-2);
    border-width: 1px;
  }
  .overview-room wt-floor-map::part(name),
  .overview-room wt-floor-map::part(name-probe) {
    font-size: var(--wt-font-size-sm);
  }
  .floor-work [data-floor-calm] {
    padding: var(--wt-space-4);
  }
`;
