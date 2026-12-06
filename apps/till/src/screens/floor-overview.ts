import { css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { cardFrameStyles, type FloorMapTable, type ZoneTab } from "@waitron/ui";
import { zoneMark, type ZoneJob } from "../widgets/floor-bar.js";
import { floorZoneMarkStyles } from "../widgets/floor-bar-styles.js";

export interface OverviewRoom extends ZoneTab {
  tables: FloorMapTable[];
}

export function floorOverview(
  rooms: readonly OverviewRoom[],
  marks: ReadonlyMap<string, ZoneJob>,
  select: (key: string) => void,
  jobs: TemplateResult | typeof nothing,
): TemplateResult {
  return html`<div data-floor-overview>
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
                    .tables=${tables}
                    .fitKey=${key}
                    .reducedMotion=${true}
                  ></wt-floor-map>`
            }
          </article>`;
        },
      )}
    </div>
    ${jobs}
  </div>`;
}

export const floorOverviewStyles = css`
  ${floorZoneMarkStyles}

  [data-floor-overview] {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) min(44%, var(--wt-till-ticket-column-width));
    gap: var(--wt-space-4);
    padding-block: var(--wt-space-4);
  }
  .overview-maps {
    display: grid;
    align-content: start;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-4);
  }
  .overview-room,
  [data-floor-overview] > .floor-jobs {
    ${cardFrameStyles}
    padding: 0;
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
  .overview-room wt-floor-map::part(name),
  .overview-room wt-floor-map::part(name-probe) {
    font-size: var(--wt-font-size-sm);
  }
  [data-floor-overview] [data-floor-calm] {
    padding: var(--wt-space-4);
  }
`;
