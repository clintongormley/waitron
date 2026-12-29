import { tabEdges, tabMarkStyles } from "@waitron/ui/src/tab-marks.js";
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
  ${tabMarkStyles}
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
    >${tabs.map(({ dot }) => dot)} ${tabEdges(ageAccentClasses("forgotten"))}
    <div slot=${tab.station.id}>${queue}</div></wt-tabs
  >`;
}
