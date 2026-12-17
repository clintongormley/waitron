import { thousandthsToDecimal } from "@waitron/shared";
import type { TabItem } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
import type { StationQueueGroup } from "../api/client.js";
import type { DeviceStationScreen } from "../api/kitchen-api.js";
import { fill, t } from "../i18n/t.js";
import { kitchenCards, stationWarning, thousandthsToMake } from "../state/kitchen-cards.js";
import { quantityText, stationWorkLabel } from "./dish-format.js";
import { ageAccentClasses, forgottenFlashStyles } from "./kitchen-board-parts.js";

export type TabStation = Extract<
  DeviceStationScreen["stations"][number],
  { queue: StationQueueGroup[] }
>;

export const stationTabsStyles = css`
  .station-tabs {
    --wt-tabs-weight: var(--wt-font-weight-bold);
    --wt-tabs-selected-weight: var(--wt-font-weight-kitchen-allergy);
  }
  .station-tabs::part(tablist) {
    padding: 0;
  }
  .station-tabs::part(tab) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-4));
    font-size: calc(var(--wt-font-size-md) * 19 / 14 * var(--board-scale, 1));
  }
  .tab-dot-slot {
    display: grid;
    position: relative;
    inline-size: calc(var(--wt-space-4) + var(--wt-space-3) / 2);
    block-size: calc(var(--wt-space-4) + var(--wt-space-3) / 2);
    place-items: center;
    margin-inline-end: var(--wt-space-2);
  }
  .tab-dot-slot .station-dot {
    position: absolute;
  }
  .tab-dot-slot .station-dot:is(.age-overdue, .age-forgotten) {
    inline-size: var(--wt-space-3);
    block-size: var(--wt-space-3);
    background: var(--wt-color-danger);
  }
  .tab-dot-slot .station-dot.age-forgotten {
    box-sizing: content-box;
    border: var(--wt-field-line-width-active) solid var(--wt-color-danger);
    padding: calc(var(--wt-space-3) / 4);
    background:
      linear-gradient(var(--wt-color-danger), var(--wt-color-danger)) content-box,
      var(--wt-color-tab-danger-tint) padding-box;
  }
  .tab-edge {
    position: absolute;
    display: none;
    box-sizing: content-box;
    inset-block: 0;
    block-size: auto;
    padding-bottom: var(--wt-space-2);
    background: var(--wt-color-bg);
    margin: 0;
    pointer-events: none;
  }
  .tab-edge.left {
    left: 0;
    padding-left: var(--wt-space-1);
    padding-right: var(--wt-space-2);
    border-right: 1px solid var(--wt-color-border);
  }
  .tab-edge.right {
    right: 0;
    padding-right: var(--wt-space-1);
    padding-left: var(--wt-space-2);
    border-left: 1px solid var(--wt-color-border);
  }
  .tab-dot-slot[data-edge] :is(.age-overdue, .age-forgotten) {
    visibility: hidden;
  }
  .station-tabs:has([data-edge="left"] :is(.age-overdue, .age-forgotten)) .tab-edge.left,
  .station-tabs:has([data-edge="right"] :is(.age-overdue, .age-forgotten)) .tab-edge.right {
    display: grid;
  }
  .tab-edge .station-dot {
    position: static;
    display: none;
  }
  .station-tabs:has([data-edge="left"] .age-forgotten) .tab-edge.left .age-forgotten,
  .station-tabs:has([data-edge="right"] .age-forgotten) .tab-edge.right .age-forgotten,
  .station-tabs:has([data-edge="left"] .age-overdue):not(:has([data-edge="left"] .age-forgotten))
    .tab-edge.left
    .age-overdue,
  .station-tabs:has([data-edge="right"] .age-overdue):not(:has([data-edge="right"] .age-forgotten))
    .tab-edge.right
    .age-overdue {
    display: block;
  }
  ${forgottenFlashStyles}
`;

export interface StationTab {
  station: TabStation;
  now: number;
  externalHeader: boolean;
}

export function stationSummary(station: TabStation, cards = kitchenCards(station.queue)) {
  const toMake = thousandthsToMake(cards);
  return {
    count: quantityText(thousandthsToDecimal(toMake)),
    work: stationWorkLabel(toMake),
    closed: fill(t("station_today.picker_closed"), { station: station.name }),
    colour: station.colour,
  };
}

export function stationTabs(
  stations: TabStation[],
  tab: StationTab,
  queue: TemplateResult,
  select: (id: string) => void,
): TemplateResult {
  const tabs = stations.map((station) => {
    const cards = kitchenCards(station.queue);
    const warning = stationWarning(cards, tab.now);
    const { count, work, closed } = stationSummary(station, cards);
    const item: TabItem = {
      key: station.id,
      label: station.today.open ? station.name : closed,
      detail: station.today.open ? count : undefined,
      leading: true,
      accessibleLabel: [
        station.today.open ? `${station.name} ${work}` : closed,
        warning === "overdue"
          ? t("station.tab_late")
          : warning
            ? t("expo.item_forgotten")
            : undefined,
      ]
        .filter(Boolean)
        .join(", "),
    };
    return {
      item,
      dot: html`<span class="tab-dot-slot" slot=${`leading-${station.id}`}>
        <span
          class=${`station-dot ${warning ? ageAccentClasses(warning) : ""}`}
          data-station-colour=${station.colour ?? nothing}
        ></span>
      </span>`,
    };
  });
  return html`<wt-tabs
    class="station-tabs"
    .label=${t("station.settings_layout")}
    .items=${tabs.map(({ item }) => item)}
    .value=${tab.station.id}
    @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      select(event.detail.value);
    }}
    >${tabs.map(({ dot }) => dot)}
    ${["left", "right"].map(
      (edge) =>
        html`<span slot="actions" aria-hidden="true" class=${`tab-dot-slot tab-edge ${edge}`}>
          <span class="station-dot age-overdue"></span>
          <span class=${`station-dot ${ageAccentClasses("forgotten")}`}></span>
        </span>`,
    )}
    <div slot=${tab.station.id}>${queue}</div></wt-tabs
  >`;
}
