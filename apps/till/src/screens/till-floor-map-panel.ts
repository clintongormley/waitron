import { html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import { repeat } from "lit/directives/repeat.js";
import type { FloorMapTable, WtFloorMap } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import type { TableState } from "../api/floor-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { fireBadgeWords } from "../state/floor-look.js";
import "../widgets/drag-bin.js";
import "../widgets/floor-key.js";
import type { BookingRefusal } from "../widgets/floor-move-booking.js";
import { helpBadge } from "../widgets/help-badge.js";
import { floorTableToken } from "./floor-table-indicators.js";

interface FloorMapPanel {
  onMap: FloorMapTable[];
  notice: TemplateResult | typeof nothing;
  refusal: BookingRefusal | null;
  unplaced: TableState[];
  activeKey: string | undefined;
  showMap: boolean;
  fitRoundCaptions: boolean;
  transfers: TemplateResult | typeof nothing;
  compact: boolean;
  copy: WtFloorMap["copy"];
  reducedMotion: boolean | undefined;
  canDrag: boolean;
  offline?: boolean;
  swipes: WtFloorMap["swipeZones"];
  drawTrayItem: (table: TableState) => TemplateResult;
  onPage: (event: CustomEvent<{ direction: -1 | 1 }>) => void;
  onTap: (event: Event) => void;
  onDetails: (event: Event) => void;
  onDragEnd: (event: Event) => void;
  onBinDrop: (event: Event) => void;
}

/** Makes the Key the `corner` of the map drawn just before it. */
const overMapCorner = (key: Element | undefined): void => {
  const map = key?.previousElementSibling as WtFloorMap | undefined;
  if (map) map.corner = key as HTMLElement;
};

/** `fitKey` and `tables` change in one update, so a new zone is fitted to its own tables. */
export function floorMapPanel({
  onMap,
  notice,
  refusal,
  unplaced,
  activeKey,
  showMap,
  fitRoundCaptions,
  transfers,
  compact,
  copy,
  reducedMotion,
  canDrag,
  offline = false,
  swipes,
  drawTrayItem,
  onPage,
  onTap,
  onDetails,
  onDragEnd,
  onBinDrop,
}: FloorMapPanel): TemplateResult {
  const overMap = offline ? notice : floorBookingRefusal(refusal);
  return html`
    <div class="map">
      ${transfers}
      ${
        showMap
          ? html`<div class="map-card">
              <wt-floor-map
                data-floor-map
                .tables=${onMap}
                .fitKey=${activeKey ?? ""}
                .compact=${compact}
                .fitRoundCaptions=${fitRoundCaptions}
                .copy=${copy}
                .reducedMotion=${reducedMotion}
                .canDrag=${canDrag && !offline}
                .tableActionsDisabled=${offline}
                .swipeZones=${swipes}
                @wt-floor-map-page=${onPage}
                @wt-table-tap=${onTap}
                @wt-table-details=${onDetails}
                @wt-table-drag-end=${onDragEnd}
                @wt-table-bin-drop=${onBinDrop}
                >${canDrag && !offline ? html`<till-drag-bin slot="drag-bin" kind="floor" .label=${t("floor.menu_take_off")}></till-drag-bin>` : nothing}</wt-floor-map
              ><till-floor-key
                ?covered=${overMap !== nothing}
                ${ref(overMapCorner)}
              ></till-floor-key
              >${overMap}
            </div>`
          : nothing
      }
      ${tray(unplaced, drawTrayItem)}
    </div>
  `;
}

export function floorBookingRefusal(
  refusal: BookingRefusal | null,
): TemplateResult | typeof nothing {
  return refusal === null
    ? nothing
    : html`<wt-banner
        data-floor-refusal
        tone="error"
        variant="panel"
        danger-icon="warning"
        action-label=${refusal.move === undefined ? "" : t("floor.move_booking")}
        @wt-banner-action=${refusal.move}
        ><span slot="message">${refusal.booking}</span></wt-banner
      >`;
}

function tray(unplaced: TableState[], drawTrayItem: (table: TableState) => TemplateResult) {
  return unplaced.length > 0
    ? html`<div class="tray" aria-label=${t("floor.unplaced")}>
        <span class="tray-label">${t("floor.unplaced")}</span>
        ${repeat(unplaced, ({ id }) => id, drawTrayItem)}
      </div>`
    : nothing;
}

export function floorTrayItem(
  table: TableState,
  drawnAt: number,
  fireDue: boolean,
  compact: boolean,
  reducedMotion: boolean | undefined,
  offline: boolean,
  tables: readonly TableState[],
  onOpen: () => void,
): TemplateResult {
  return html`<button
    class="tray-item"
    data-tray-table=${table.id}
    data-floor-table=${table.id}
    ?data-floor-draft=${compact}
    aria-disabled=${offline ? "true" : nothing}
    @click=${onOpen}
  >
    <wt-table-token
      .table=${floorTableToken(table, drawnAt, fireDue, tables)}
      .reducedMotion=${reducedMotion}
      .locale=${currentLocale()}
      .badgeLabels=${{
        covers: t("floor.capacity"),
        toServe: t("floor.to_serve"),
        reserved: t("floor.reserved"),
        unsent: t("floor.unsent_mark"),
        fireDue: fireBadgeWords(table, drawnAt),
        forgotten: t("floor.forgotten"),
      }}
    ></wt-table-token>
  </button>`;
}

export function floorLayoutBanner(
  periodName: string | null,
  offline: boolean,
  update: (event: Event) => void,
) {
  return html`<div class="layout-due help-anchor" data-layout-due>
    <p role="status">
      ${
        periodName === null
          ? t("floor.layout_newer")
          : t("floor.layout_ready").replace("{period}", () => periodName)
      }
    </p>
    <wt-button data-update-layout variant="primary" ?disabled=${offline} @click=${update}>
      ${t("floor.update_layout")}
    </wt-button>
    ${helpBadge("help.floor.layout_due", t("floor.update_layout"))}
  </div>`;
}
