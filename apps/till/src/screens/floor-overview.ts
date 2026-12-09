import { css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import { cardFrameStyles, type FloorMapTable, type ZoneTab } from "@waitron/ui";
import { zoneMark, type ZoneJob } from "../widgets/floor-bar.js";
import { floorOtherZoneStyles, floorZoneMarkStyles } from "../widgets/floor-bar-styles.js";
import "../widgets/floor-key.js";

export interface OverviewRoom extends ZoneTab {
  tables: FloorMapTable[];
}

export function floorOverview(
  rooms: readonly OverviewRoom[],
  marks: ReadonlyMap<string, ZoneJob>,
  select: (key: string) => void,
  jobs: TemplateResult | typeof nothing,
): TemplateResult {
  return floorColumns(
    html`<div class="overview-maps-area">
      <till-floor-key></till-floor-key>
      <div class="overview-maps">
        ${repeat(
          rooms,
          ({ key }) => key,
          ({ key, name, tables }) => {
            const mark = marks.get(key);
            return html`<article class="overview-room">
              <button type="button" data-floor-overview-zone=${key} @click=${() => select(key)}>
                <span>${name}</span>${mark === undefined ? nothing : zoneMark(mark)}
              </button>
              ${
                tables.length === 0
                  ? nothing
                  : html`<wt-floor-map
                      inert
                      aria-hidden="true"
                      fit-round-captions
                      .tables=${tables}
                      .fitKey=${key}
                      .reducedMotion=${true}
                    ></wt-floor-map>`
              }
            </article>`;
          },
        )}
      </div>
    </div>`,
    jobs,
    nothing,
    null,
  );
}

export function floorColumns(
  map: TemplateResult,
  jobs: TemplateResult | typeof nothing,
  otherZone: TemplateResult | typeof nothing,
  zone: string | null | undefined,
): TemplateResult {
  return html`<div data-floor-columns ?data-floor-overview=${zone === null}>
    ${map} ${keyed(zone, html`<div class="floor-work">${otherZone}${jobs}</div>`)}
  </div>`;
}

export const floorOverviewStyles = css`
  ${floorZoneMarkStyles}
  ${floorOtherZoneStyles}

  [data-floor-columns] {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) min(44%, var(--wt-till-ticket-column-width));
    grid-template-rows: minmax(0, 1fr);
    min-block-size: 0;
    gap: var(--wt-space-4);
    padding-block: var(--wt-space-3);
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
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-4);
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
    font: inherit;
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    font-weight: var(--wt-font-weight-bold);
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
    outline: 2px solid var(--wt-color-focus);
  }
  .overview-room wt-floor-map {
    margin-block-start: var(--wt-space-2);
    inline-size: 100%;
    aspect-ratio: 3 / 2;
    max-block-size: calc(5 * var(--wt-space-6));
    outline: none;
  }
  .overview-maps:not(:has(> :nth-child(3))) {
    align-content: stretch;
  }
  .overview-maps:not(:has(> :nth-child(3))) .overview-room {
    display: flex;
    flex-direction: column;
  }
  .overview-maps:not(:has(> :nth-child(3))) wt-floor-map {
    min-block-size: 0;
    max-block-size: none;
    aspect-ratio: auto;
  }
  .overview-room wt-floor-map::part(name),
  .overview-room wt-floor-map::part(name-probe) {
    font-size: var(--wt-font-size-sm);
  }
  .floor-work [data-floor-calm] {
    padding: var(--wt-space-4);
  }
`;
