import { css, html, nothing } from "lit";
import type { StationColour } from "@waitron/shared";
import type { StationQueueGroup } from "../api/station-queue-types.js";
import { t } from "../i18n/t.js";
import { dishLine } from "./dish-format.js";
import { stationColourDotStyles } from "./kitchen-station-settings.js";

export const alsoOnThisOrderStyles = [
  stationColourDotStyles,
  css`
    .elsewhere[data-watched] {
      background: var(--wt-color-bg);
    }
    .ticket:not(:has(> .ticket-actions)) > .elsewhere[data-watched]:not(:has(~ .elsewhere)) {
      border-end-start-radius: inherit;
      border-end-end-radius: inherit;
    }
    [data-watched] .elsewhere-head {
      font-size: calc(var(--wt-font-size-md) * 15 / 14);
    }
    [data-watched] .elsewhere-lines li {
      display: grid;
      min-block-size: 30px;
      font-size: calc(var(--wt-font-size-md) * 17 / 14);
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: baseline;
    }
    [data-watched] .elsewhere-name {
      color: var(--wt-color-text);
      overflow-wrap: anywhere;
    }
    [data-watched] .elsewhere-name,
    [data-watched] .elsewhere-state {
      font-weight: var(--wt-font-weight-bold);
    }
    [data-watched] .elsewhere-station {
      color: var(--wt-color-text-muted);
      font-weight: var(--wt-font-weight-normal);
    }
    .elsewhere-state[data-ready] {
      color: var(--wt-color-success);
    }
  `,
];

export function alsoOnThisOrder(
  order: StationQueueGroup,
  tag: string,
  colours: ReadonlyMap<string, StationColour | undefined> | undefined,
  courses: ReadonlySet<string | null>,
) {
  if (!order.elsewhere?.length) return nothing;
  const watched = colours !== undefined;
  const items = watched
    ? [...order.elsewhere].sort(
        (a, b) => Number(courses.has(b.courseId ?? null)) - Number(courses.has(a.courseId ?? null)),
      )
    : order.elsewhere;
  return html`<section class="elsewhere" data-elsewhere=${order.orderId} ?data-watched=${watched}>
    <h3 class="elsewhere-head">${t("station.elsewhere")}${tag}</h3>
    <ul class="elsewhere-lines">
      ${items.map((item) => {
        const name = dishLine(item, item.name);
        const state = item.held ? t("station.elsewhere_held") : t(`station.state.${item.state}`);
        return html`<li data-elsewhere-item=${item.id}>
          ${watched ? html`<span class="station-dot" aria-hidden="true" data-station-colour=${colours.get(item.stationId ?? "") ?? ""}></span>` : nothing}
          <span class="elsewhere-name"
            >${name}${watched ? html` <span class="elsewhere-station">· ${item.stationName}</span>` : nothing}</span
          >
          ${watched ? nothing : html`<span class="elsewhere-station">${item.stationName}</span>`}
          <span class="elsewhere-state" ?data-ready=${watched && item.state === "ready"}
            >${state}</span
          >
        </li>`;
      })}
    </ul>
  </section>`;
}
