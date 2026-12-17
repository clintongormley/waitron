import { css, html, nothing } from "lit";
import type { HeldOrderSummary } from "../api/orders-api.js";
import { parkedTime } from "../state/counter-zone-summaries.js";
import { formatDayLength } from "@waitron/shared";
import { counterDishSummary } from "./counter-floor-row.js";

export const parkedRowStyles = css`
  .parked-detail {
    display: flex;
    gap: var(--wt-space-1);
    white-space: nowrap;
    overflow: hidden;
  }
  .parked-detail > span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .parked-detail > .parked-dishes {
    flex-shrink: 1000;
    min-inline-size: min(4ch, 25%);
  }
`;

export function parkedDetail(o: HeldOrderSummary, now: number) {
  const dishes = counterDishSummary(o);
  const age = formatDayLength(Math.max(0, Math.floor((now - Date.parse(parkedTime(o))) / 60000)));
  return html`<span class="parked-detail">
    ${dishes ? html`<span class="parked-dishes">${dishes}</span> · ` : nothing}${o.parkedBy ? html`<span>${o.parkedBy}</span> · ` : nothing}${age}
  </span>`;
}
