import { css, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { cardFrameStyles } from "@waitron/ui";
import { counterZoneAlert } from "../state/counter-ready.js";
import { counterZoneAlertDot } from "../widgets/floor-zone-dot.js";
import { t } from "../i18n/t.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import { namedOrderNumber, orderNumberStyles } from "../widgets/order-number.js";

export function floorCounterCards(
  counters: readonly CounterZoneSummary[],
  select: (id: string) => void,
  now: number,
) {
  if (counters.length === 0) return nothing;
  return html`<div class="floor-counter-cards">
    ${repeat(
      counters,
      ({ id }) => id,
      ({ id, name, ready, preparing, parked, timedPreparing }) => html`
        <article data-floor-overview-counter=${id} class="floor-counter-card">
          <button type="button" @click=${() => select(id)}>
            <span class="floor-counter-heading">
              <span class="floor-counter-title">${name}</span>
              ${counterZoneAlertDot(counterZoneAlert(timedPreparing, now))}
            </span>
            <wt-icon name="chevron-right" aria-hidden="true"></wt-icon>
          </button>
          <dl>
            <div>
              <dt>${t("floor.counter_card_ready")}</dt>
              <dd ?data-empty=${ready.length === 0}>${ready.length}</dd>
              ${
                ready.length === 0
                  ? nothing
                  : html`<dd class="floor-counter-names">
                      ${ready.map(
                        ({ orderNumber, label, formerNumbers }, index) =>
                          html`${
                            index === 0 ? nothing : ", "
                          }${namedOrderNumber(orderNumber, label, { formerNumbers })}`,
                      )}
                    </dd>`
              }
            </div>
            <div>
              <dt>${t("counter.floor_preparing")}</dt>
              <dd ?data-empty=${preparing === 0}>${preparing}</dd>
            </div>
            <div>
              <dt>${t("counter.floor_parked_heading")}</dt>
              <dd ?data-empty=${parked === 0}>${parked}</dd>
            </div>
          </dl>
        </article>
      `,
    )}
  </div>`;
}

export const floorCounterCardStyles = css`
  ${orderNumberStyles}
  .floor-counter-cards {
    display: grid;
    grid-template-columns: repeat(
      auto-fit,
      minmax(min(100%, var(--wt-till-table-card-min-width) + var(--wt-space-2)), 1fr)
    );
    gap: var(--wt-space-4);
    min-inline-size: 0;
  }
  :host(:not([data-wide-floor])) .floor-counter-cards {
    margin: var(--wt-space-3) var(--wt-space-4) 0;
  }
  :host([data-wide-floor]) .floor-counter-cards {
    --counter-card-inset: var(--wt-space-3);
  }
  .floor-counter-card {
    ${cardFrameStyles}
    display: grid;
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
    grid-row: span 4;
    min-inline-size: 0;
    row-gap: 0;
    position: relative;
    padding: 0;
  }
  .floor-counter-card button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--counter-card-heading-gap, var(--wt-space-1));
    inline-size: 100%;
    min-block-size: var(--wt-tap-min);
    padding-block: var(--wt-space-2);
    padding-inline: var(--counter-card-compact-inset, var(--counter-card-inset, var(--wt-space-4)));
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  :host(:not([data-wide-floor])) .floor-counter-card button {
    gap: 0;
    padding-inline-end: var(--wt-space-1);
  }
  :host([data-wide-floor]) .floor-counter-card button {
    align-items: start;
    padding-block: var(--counter-card-inset) 0;
  }
  .floor-counter-heading {
    display: flex;
    align-items: center;
    gap: var(--counter-card-heading-gap, var(--wt-space-2));
    min-inline-size: 0;
  }
  .floor-counter-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .floor-counter-card button::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  .floor-counter-card:has(button:focus-visible) {
    outline: var(--wt-focus-ring);
  }
  .floor-counter-card wt-icon {
    flex: none;
    margin-inline-start: var(--counter-card-icon-pull, 0);
    color: var(--wt-color-text-muted);
  }
  .floor-counter-card :is(dl, dd) {
    margin: 0;
  }
  .floor-counter-card dl {
    display: grid;
    grid-template-rows: subgrid;
    grid-row: span 3;
    row-gap: 0;
  }
  .floor-counter-card dl > div {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-content: start;
    gap: var(--wt-space-1) var(--wt-space-2);
    padding: var(--wt-space-2) var(--counter-card-inset, var(--wt-space-4));
    padding-inline-start: var(
      --counter-card-compact-inset,
      var(--counter-card-inset, var(--wt-space-4))
    );
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  .floor-counter-card dd {
    font-weight: var(--wt-font-weight-bold);
  }
  .floor-counter-card .floor-counter-names {
    grid-column: 1 / -1;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
    overflow-wrap: break-word;
  }
  .floor-counter-card :is([data-empty], .floor-counter-names) {
    color: var(--wt-color-text-muted);
  }
`;
