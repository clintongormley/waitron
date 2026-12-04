import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import {
  buildZoneTabs,
  menuSheetGroupDividers,
  menuSheetGroupHeadingStyles,
  type WtRowActions,
  type ZoneTab,
} from "@waitron/ui";
import type { KitchenEntryCounts } from "../api/kitchen-api.js";
import { kitchenEntryCountText } from "../state/kitchen-entry-counts.js";
import type { ResolvedKitchenScreen } from "../api/device-session-api.js";
import type { ShellAffordance, TillShell } from "./till-shell.js";
import { floorZonePagingStyles } from "../screens/floor-zone-paging.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { CounterReadyZone } from "../state/counter-ready.js";
import { helpBadgeLabel, helpText, type HelpKey } from "../i18n/help-strings.js";
import { countText, t } from "../i18n/t.js";
import type { BarTable } from "../state/bar-tables.js";
import type { TillClockAction } from "../state/clocking.js";
import {
  floorJob,
  kindWords,
  mapKinds,
  readyJobWarns,
  topTabKind,
  type MapKind,
} from "../state/floor-look.js";

import { PHONE_WIDTH } from "./chooser-styles.js";
import { floorBreakStrip } from "./floor-clock-controls.js";
import { floorMenuLayers, floorMenuLayerStyles, type FloorMenuLayer } from "./floor-menu-layers.js";

import "@waitron/ui/src/components/wt-menu-row.js";

export type ZoneJob = {
  kind: MapKind;
  words: string;
  pill?: string;
  warning?: boolean;
  cue?: ReturnType<typeof floorJob>;
};
type Marks = ReadonlyMap<string, ZoneJob>;

export const floorToastStyles = css`
  :host {
    --wt-floor-controls-height: 0px;
    --wt-order-dock-height: 0px;
  }
  till-shell:has(> till-floor-screen[data-floor-job-list]) {
    --wt-floor-job-list-margin: calc(-1 * var(--wt-page-padding, 0px));
  }
  .submitted-toast {
    position: fixed;
    inset-inline: var(--wt-space-3);
    bottom: max(
      calc(var(--wt-tap-min) + 2 * var(--wt-space-3) + env(safe-area-inset-bottom)),
      calc(var(--wt-floor-controls-height) + var(--wt-page-padding, 0px) + var(--wt-space-2)),
      calc(var(--wt-order-dock-height) + var(--wt-space-2))
    );
    z-index: 10;
  }
`;

export const floorScreenLayoutStyles = css`
  wt-floor-map,
  .map [data-transfer-job] {
    border-radius: var(--wt-radius-md);
    outline: 1px solid var(--wt-color-border);
    outline-offset: -1px;
  }
  wt-floor-map::part(name),
  wt-floor-map::part(name-probe) {
    --wt-floor-table-weight: 700;
    font-size: calc((var(--wt-font-size-md) + 3 * var(--wt-font-size-lg)) / 4);
    font-weight: var(--wt-floor-table-weight);
  }
  @media not all and ${unsafeCSS(PHONE_WIDTH)} {
    wt-floor-map::part(name) {
      text-wrap: wrap;
    }
  }
  .screen[data-floor-footer] {
    position: relative;
    padding: 0 max(var(--wt-space-3), env(safe-area-inset-right)) var(--wt-space-1)
      max(var(--wt-space-3), env(safe-area-inset-left));
  }
  .screen[data-floor-footer] .zone-toolbar,
  .screen[data-floor-footer] .actions {
    display: contents;
  }
  .screen[data-floor-footer] .actions > wt-help-tooltip {
    inset-block-start: var(--wt-space-2);
    inset-inline-end: var(--wt-space-2);
    z-index: 1;
  }
  .map > .transfer-jobs {
    display: grid;
    gap: var(--wt-space-3);
  }
  .screen[data-floor-footer] .map > .transfer-jobs {
    padding-block-start: var(--wt-space-1);
  }
  .screen[data-floor-footer] :is(wt-floor-map, .map [data-transfer-job]) {
    border-radius: calc((var(--wt-radius-md) + var(--wt-radius-lg)) / 2);
  }
  wt-floor-map {
    --wt-floor-map-name-wrap: wrap;
  }
`;

export const floorBarStyles = css`
  ${floorZonePagingStyles}
  ${menuSheetGroupDividers}
  ${floorMenuLayerStyles}
  .floor-controls {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    flex: none;
  }
  .floor-bar {
    --wt-floor-name-font-size: calc((var(--wt-font-size-md) + 3 * var(--wt-font-size-lg)) / 4);
    --wt-row-actions-sheet-inline-inset: var(--wt-page-padding, 0px);
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-columns: auto;
    grid-auto-flow: column;
    gap: var(--wt-space-2);
    padding: var(--wt-space-2) max(var(--wt-space-3), env(safe-area-inset-right))
      max(var(--wt-space-2), env(safe-area-inset-bottom))
      max(var(--wt-space-3), env(safe-area-inset-left));
    background: var(--wt-color-surface);
    border-block-start: 1px solid var(--wt-color-border);
  }
  [data-drill-controls] > .floor-bar {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  [data-drill-controls] > .floor-bar > .floor-menu {
    grid-column: 2;
  }
  @media (min-width: 800px) {
    .floor-bar {
      padding-left: max(var(--wt-space-4), env(safe-area-inset-left));
    }
    .floor-bar [data-floor-zone-chooser] {
      inline-size: calc(7 * var(--wt-tap-min) + var(--wt-space-6));
      max-inline-size: 100%;
    }

    [data-counter-controls] .floor-bar [data-floor-zone-chooser] {
      inline-size: calc(6 * var(--wt-tap-min) - var(--wt-space-1));
    }

    [data-counter-controls] .floor-bar .operator {
      align-self: center;
    }
  }
  .floor-bar::after {
    content: "";
    position: absolute;
    background: inherit;
    pointer-events: none;
  }
  @media (orientation: portrait) {
    .shell:has(> .floor-controls:not([data-drill-controls])) > .region,
    .floor-controls {
      margin-inline: calc(-1 * var(--wt-page-padding, 0px));
    }
    .floor-bar {
      --wt-row-actions-sheet-inline-inset: 0px;
    }
    .floor-bar::after {
      inset: 100% 0 auto;
      block-size: var(--wt-page-padding, 0px);
    }
  }
  @media (orientation: landscape) {
    .shell > .region {
      margin-inline: var(--wt-floor-job-list-margin, 0px);
    }
    .floor-controls {
      margin-block-end: calc(-1 * max(0px, var(--wt-page-padding, 0px) - var(--wt-space-2)));
    }
    .floor-bar {
      isolation: isolate;
    }
    .floor-bar::after {
      inset: calc(-1 * var(--wt-field-line-width)) calc(-1 * var(--wt-page-padding, 0px))
        calc(-1 * min(var(--wt-page-padding, 0px), var(--wt-space-2)));
      z-index: -1;
      border-block-start: inherit;
    }
  }
  .floor-bar wt-row-actions:not([data-sheet-panel])::part(popup) {
    overflow: visible;
    box-shadow: none;
  }
  .floor-bar wt-row-actions:not([data-sheet-panel])::part(popup)::after {
    content: "";
    position: absolute;
    inset-inline: var(--wt-row-actions-sheet-inline-inset);
    inset-block-start: calc(100% + var(--wt-field-line-width));
    block-size: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    background: linear-gradient(var(--wt-color-menu-sheet-edge-shadow), transparent);
    pointer-events: none;
  }
  .floor-bar wt-row-actions:not([data-sheet-panel])::part(sheet) {
    box-shadow: none;
  }
  .floor-bar wt-row-actions[data-sheet-panel]::part(sheet) {
    border-radius: var(--wt-radius-lg);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    translate: 0 calc(-1 * var(--wt-space-2));
  }
  .floor-bar wt-row-actions::part(rows) {
    padding-inline: var(--wt-space-4);
  }
  .floor-bar .floor-menu[data-sheet-panel]::part(popup) {
    /* The floating sheet is raised above the bar after placement. Reserve that space at the top. */
    padding-block-start: calc(var(--wt-keyboard-top) + var(--wt-space-2));
  }
  .floor-menu[data-more-above] {
    --fade-top: var(--wt-space-5);
  }
  .floor-menu[data-more-below] {
    --fade-bottom: var(--wt-space-5);
  }
  .floor-menu[data-sheet-panel]:is([data-more-above], [data-more-below])::part(rows) {
    mask-image: linear-gradient(
      to bottom,
      transparent,
      var(--wt-color-menu-sheet-ground) var(--fade-top, 0px),
      var(--wt-color-menu-sheet-ground) calc(100% - var(--fade-bottom, 0px)),
      transparent
    );
    scroll-padding-block: var(--fade-top, 0px) var(--fade-bottom, 0px);
  }
  @media (max-height: 680px) {
    .floor-bar .floor-menu[data-sheet-panel]::part(rows) {
      padding-block-start: var(--wt-space-2);
    }
  }
  .floor-bar > [data-view-toggle]::part(button) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-1));
    min-inline-size: calc(var(--wt-tap-min) * 1.5);
  }
  .floor-bar > wt-row-actions::part(trigger) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-1));
    inline-size: 100%;
    border: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }
  .floor-bar [data-floor-zone-chooser]::part(trigger) {
    padding-inline: var(--wt-space-3);
    overflow-wrap: anywhere;
    justify-content: start;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    text-align: start;
  }
  .floor-zone-trigger {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .floor-zone-trigger [aria-hidden] {
    font-size: var(--wt-font-size-md);
  }
  [data-floor-zone-chooser][data-zone-open] .floor-zone-trigger [aria-hidden] {
    rotate: 180deg;
  }
  .floor-bar .floor-menu::part(trigger) {
    min-inline-size: calc(var(--wt-tap-min) + var(--wt-space-1));
  }
  .floor-menu wt-icon[slot="trigger"] {
    inline-size: var(--wt-font-size-xl);
    block-size: var(--wt-font-size-xl);
  }
  .floor-bar [slot="badge"] {
    inset-block-start: calc(-1 * var(--wt-space-1));
    inset-inline-end: calc(-1 * var(--wt-space-1));
  }
  .floor-bar
    :is([data-floor-zone], [data-floor-all-zones], [data-floor-counter-zone][aria-checked]) {
    position: relative;
    border-radius: 0;
  }
  .floor-bar
    :is(
      [data-floor-zone],
      [data-floor-all-zones],
      [data-floor-counter-zone],
      [data-floor-kitchen-row]
    )
    > wt-menu-row {
    --wt-menu-row-padding-start: var(--wt-tap-min);
  }
  .floor-bar
    :is([data-floor-zone], [data-floor-all-zones], [data-floor-counter-zone][aria-checked])
    > [data-row-check] {
    position: absolute;
    inset-inline-start: var(--wt-space-4);
  }
  .floor-bar
    :is(
      [data-floor-zone],
      [data-floor-all-zones],
      [data-floor-counter-zone][aria-checked]
    )[aria-checked="true"]
    [data-row-check] {
    --wt-action-native-icon-color: var(--wt-color-primary);
    color: var(--wt-action-native-icon-color);
  }
  .floor-bar [data-menu-heading] {
    ${menuSheetGroupHeadingStyles}
  }
  .floor-bar [data-floor-zone-chooser] [role="group"] + [data-sheet-group] {
    margin-block-start: var(--wt-space-4);
  }
  .floor-menu .logout {
    --wt-font-weight-normal: var(--wt-font-weight-bold);
    color: var(--wt-color-primary-text);
  }
  [data-floor-other-zone] {
    margin: var(--wt-space-1) max(var(--wt-space-3), env(safe-area-inset-right)) var(--wt-space-2)
      max(var(--wt-space-3), env(safe-area-inset-left));
  }
  [data-floor-other-zone]::part(button) {
    min-block-size: var(--wt-tap-min);
    justify-content: start;
    background: var(--wt-color-tab-warning-tint);
    border-color: transparent;
    font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
    font-weight: var(--wt-font-weight-normal);
    text-align: start;
  }
  @media ${unsafeCSS(PHONE_WIDTH)} {
    [data-counter-controls] [data-floor-other-zone]::part(button) {
      padding-inline: var(--wt-space-2);
    }
    [data-counter-controls] .floor-cue-label {
      display: flex;
      align-items: center;
      min-inline-size: 0;
      white-space: nowrap;
    }
    [data-counter-controls] .floor-cue-text {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    [data-counter-controls] .floor-cue-time {
      flex: none;
      margin-inline-start: var(--wt-space-1);
    }
  }
  [data-floor-other-zone] > span::before {
    content: "";
    display: inline-block;
    inline-size: var(--wt-space-2);
    block-size: var(--wt-space-2);
    margin-inline-end: var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--floor-mark-color, var(--wt-color-warning));
    vertical-align: middle;
  }
  [data-mark="ready"] {
    --floor-mark-color: var(--wt-color-success);
    --floor-mark-text: var(--wt-color-on-success);
  }
  [data-mark="forgotten"] {
    --floor-mark-color: var(--wt-color-danger);
    --floor-mark-text: var(--wt-color-on-danger);
  }
  [data-mark="bill"] {
    --floor-mark-color: var(--wt-color-table-bill);
    --floor-mark-text: var(--wt-color-on-table-bill);
  }
  :is([data-mark-warning], [data-mark="overdue"], [data-mark="fire"], [data-mark="table-warning"]) {
    --floor-mark-color: var(--wt-color-warning);
    --floor-mark-text: var(--wt-color-on-warning);
  }
  [data-floor-other-zone] wt-icon {
    flex: none;
    margin-inline-start: auto;
    color: var(--wt-color-text-muted);
  }
  .floor-zone-mark {
    margin-inline-start: auto;
    padding: calc(var(--wt-space-1) / 2) var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--floor-mark-color, var(--wt-color-field-fill));
    color: var(--floor-mark-text, var(--wt-color-text));
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
    font-weight: var(--wt-font-weight-bold);
  }
`;

export function transferMoreLabel(count: number | undefined): string {
  return count !== undefined && count > 0
    ? countText(count, "shell.more_transfers", "shell.more_transfers_one")
    : t("shell.more");
}

export function transferMoreBadge(count: number | undefined): TemplateResult | typeof nothing {
  return count !== undefined && count > 0
    ? html`<wt-count-badge slot="badge" tone="warning" .count=${count}></wt-count-badge>`
    : nothing;
}

export function floorMoreSheet(
  count: number | undefined,
  onBreak: boolean,
  contents: TemplateResult,
) {
  const pending = count !== undefined && count > 0;
  return html`<wt-row-actions
    class="floor-menu"
    data-test="more-menu"
    icon="hamburger"
    align="end"
    bottom-sheet
    sheet-variant="menu"
    focus-sheet
    label=${transferMoreLabel(count)}
  >
    <wt-icon slot="trigger" aria-hidden="true" name="hamburger"></wt-icon>
    ${onBreak ? html`<span slot="trigger" data-break-dot ?data-has-count=${pending} aria-hidden="true"></span>` : nothing}
    ${transferMoreBadge(count)} ${contents}
  </wt-row-actions>`;
}

export function floorMoreRow(
  label: string,
  press: (event: Event) => void,
  options: {
    className?: string;
    value?: string | number;
    help?: HelpKey;
    transfers?: boolean;
    report?: boolean;
    clock?: TillClockAction | "retry";
    disabled?: boolean;
  },
) {
  const logout = options.className === "logout";
  return html`<wt-menu-row
    action
    ?divider=${!logout}
    .chevron=${!logout && !options.disabled}
    ?disabled=${options.disabled}
    data-clock-action=${options.clock === "retry" ? nothing : (options.clock ?? nothing)}
    ?data-clock-retry=${options.clock === "retry"}
    class=${options.className ?? nothing}
    .label=${label}
    .value=${options.value ?? ""}
    help=${options.help === undefined ? nothing : helpText(options.help)}
    help-label=${helpBadgeLabel(label)}
    ?data-open-transfers=${options.transfers}
    ?data-report-problem=${options.report}
    @click=${press}
  ></wt-menu-row>`;
}

export function floorHoursRows(busy: boolean, press: () => void) {
  return html`<wt-menu-row
    action
    divider
    chevron
    data-my-hours
    .disabled=${busy}
    .label=${t("hours.mine")}
    @click=${press}
  ></wt-menu-row>`;
}

export function floorTransferRow(
  shell: Pick<TillShell, "transferAvailable" | "transferCount" | "floorTransferActionable">,
  open: () => void,
  hasOtherActions: boolean,
) {
  if (!shell.transferAvailable) return nothing;
  const available = shell.floorTransferActionable ?? shell.transferCount !== 0;
  if (!available && !hasOtherActions) return nothing;
  return floorMoreRow(t("department_transfer.short"), open, {
    value: available ? shell.transferCount || "" : t("floor.no_transfers"),
    disabled: !available,
    help: "help.more.transfers",
    transfers: true,
  });
}

export function measureFloorControls(controls: HTMLElement): number {
  const bar = controls.querySelector("footer")!;
  bar.style.setProperty(
    "--wt-menu-sheet-bottom-offset",
    `${Math.max(0, innerHeight - bar.getBoundingClientRect().top)}px`,
  );
  return controls.getBoundingClientRect().height;
}

export interface FloorKitchenRow {
  label: string;
  stationId?: string;
  words?: string;
}

export interface FloorChooserActions {
  choose: () => void;
  chooseLabel: string;
  counters: readonly { id: string; name: string; words?: string }[];
  openCounter: (zoneId: string) => void;
  kitchen: readonly FloorKitchenRow[];
  openKitchen: (stationId?: string) => void;
}

export function pendingFloorControls(floor: TillFloorScreen, active: string | undefined) {
  if (floor.firstRead === undefined) return undefined;
  const selected = active ?? floor.selectedZoneId;
  const zone = floor.knownZones?.find(({ id }) => id === selected) ?? floor.knownZones?.[0];
  return { name: zone?.name, view: floor.viewMemory?.read(zone?.id ?? selected ?? "") ?? "map" };
}

export interface CounterFloorContext {
  zones: readonly Pick<FloorZone, "id" | "name" | "displayOrder" | "closed">[];
  tables: readonly TableState[];
  ready: readonly CounterReadyZone[];
}

export function counterFloorContext(
  configuredZones: readonly Pick<FloorZone, "id" | "name">[],
  floorZoneIds: readonly string[] | undefined,
  liveZones: readonly FloorZone[],
  tables: readonly TableState[],
  ready: readonly CounterReadyZone[],
): CounterFloorContext {
  return {
    zones: configuredZones
      .filter(({ id }) => floorZoneIds?.includes(id))
      .map(({ id, name }, displayOrder) => ({
        id,
        name,
        displayOrder,
        closed: liveZones.some((zone) => zone.id === id && zone.closed),
      })),
    tables,
    ready,
  };
}

export function floorControls(
  shell: TillShell,
  floor: TillFloorScreen | undefined,
  menu: TemplateResult,
  now: number,
  emit: (type: string, detail?: unknown) => void,
): TemplateResult {
  const openCounter = (zoneId: string) =>
    shell.counterZones.length === 1 && zoneId === shell.selectedCounterZoneId
      ? emit("screen-select", { screen: "counter", counterFloor: true })
      : emit("counter-zone-selected", { zoneId, counterFloor: true });
  const context = shell.counterFloorContext;
  const ready = floor?.counterReady ?? context?.ready ?? [];
  const actions: FloorChooserActions = {
    choose: () => emit("open-device-zones"),
    chooseLabel: t(
      shell.formFactor === "phone-portrait" ? "floor.choose_zones" : "floor.choose_device_zones",
    ),
    counters: shell.showCounter
      ? shell.counterZones.map((zone) => ready.find(({ id }) => id === zone.id) ?? zone)
      : [],
    openCounter,
    kitchen: shell.floorKitchenRows,
    openKitchen: (stationId) =>
      emit(stationId === undefined ? "show-expo" : "show-station", {
        stationId,
        fromFloorChooser: true,
      }),
  };
  const tabs = buildZoneTabs(
    (context?.zones ?? []).map((zone) => ({
      ...zone,
      name: zone.closed ? `${zone.name} · ${t("floor.closed")}` : zone.name,
    })),
  );
  const marks = floorZoneMarks(context?.tables ?? [], tabs, now);
  const select = (zoneId: string | null) => emit("select-floor-zone", zoneId);
  return html`<div class="floor-controls" ?data-counter-controls=${floor === undefined}>
    ${
      floor === undefined
        ? floorOtherZone(
            tabs,
            marks,
            undefined,
            select,
            ready.filter(({ id }) => id !== shell.selectedCounterZoneId),
            openCounter,
          )
        : floor.otherZoneLine(openCounter)
    }
    ${shell.clockAvailable ? floorBreakStrip(shell.clockState, now, shell.clockBusy, () => emit("clock-action", { action: "break-end" })) : nothing}
    ${floor?.pagingDots() ?? nothing}
    <footer data-floor-bar class="floor-bar" role="presentation">
      ${
        floor === undefined
          ? floorZoneControls(
              tabs,
              marks,
              {
                active: undefined,
                activeCounter: shell.selectedCounterZoneId,
                view: "list",
                allZones: false,
                select,
                selectAll: () => select(null),
              },
              actions,
            )
          : floor.footerControls(actions)
      }${menu}
    </footer>
  </div>`;
}

export function floorBarTable(table: BarTable, asTab: boolean, open: () => void): TemplateResult {
  return html`<button
    type="button"
    class="bar-table"
    role=${asTab ? "tab" : nothing}
    data-bar-table=${table.tableId}
    aria-selected=${asTab ? String(table.current) : nothing}
    tabindex=${asTab ? (table.current ? 0 : -1) : nothing}
    aria-label=${table.unsent ? t("shell.table_unsent").replace("{table}", () => table.name) : nothing}
    @click=${open}
  >
    ${table.unsent ? html`<wt-icon name="floor-unsent" aria-hidden="true"></wt-icon>` : nothing}${table.name}
  </button>`;
}

export function drillControls(
  menu: TemplateResult,
  shortcuts: TemplateResult | typeof nothing,
): TemplateResult {
  return html`<div class="floor-controls" data-drill-controls>
    <footer class="floor-bar">${shortcuts}${menu}</footer>
  </div>`;
}

export function startingFloorControls(menu: TemplateResult): TemplateResult {
  return html`<div class="floor-controls">
    <footer class="floor-bar" role="presentation">
      <wt-button variant="secondary" disabled>${t("floor.zones")}</wt-button>
      <wt-button variant="secondary" disabled data-view-toggle>${t("floor.view_list")}</wt-button>
      ${menu}
    </footer>
  </div>`;
}

export function floorKitchenRows(
  screen: ResolvedKitchenScreen | undefined,
  affordances: readonly ShellAffordance[],
  counts: KitchenEntryCounts = {},
): FloorKitchenRow[] {
  if (!screen?.available) return [];
  if (screen.kind === "station")
    return affordances.includes("station")
      ? screen.stations
          .filter((station) => station.available)
          .map(({ id, name }) => ({
            label: name,
            stationId: id,
            words: kitchenEntryCountText(counts[id], true),
          }))
      : [];
  return affordances.includes("expo")
    ? [
        {
          label: t(screen.kind === "pass_monitor" ? "kitchen_screen.pass_display" : "expo.open"),
          words: kitchenEntryCountText(counts[screen.kind], false),
        },
      ]
    : [];
}

export async function restoreFloorZoneFocus(shell: TillShell | null): Promise<void> {
  await shell?.updateComplete;
  const zoneChooser = shell?.shadowRoot?.querySelector<WtRowActions>("[data-floor-zone-chooser]");
  if (zoneChooser) {
    await zoneChooser.updateComplete;
    zoneChooser.focus();
  } else {
    const floor = shell?.querySelector("till-floor-screen");
    await floor?.updateComplete;
    floor?.focusZoneToolbar();
  }
}

export async function restoreTillMoreFocus(shell: TillShell | null | undefined): Promise<void> {
  await shell?.updateComplete;
  const more = shell?.shadowRoot?.querySelector<WtRowActions>("[data-test=more-menu]");
  await more?.updateComplete;
  more?.focus();
}

export function floorZoneControls(
  tabs: readonly ZoneTab[],
  marks: Marks,
  {
    active,
    activeCounter,
    view,
    allZones,
    select,
    selectAll,
    toggle,
    pending,
    layout,
  }: {
    active: string | undefined;
    activeCounter?: string;
    view: "map" | "list";
    allZones: boolean;
    select: (key: string) => void;
    selectAll?: () => void;
    toggle?: () => void;
    pending?: ReturnType<typeof pendingFloorControls>;
    layout?: FloorMenuLayer;
  },
  { choose, chooseLabel, counters, openCounter, kitchen, openKitchen }: FloorChooserActions,
) {
  const name = allZones
    ? t("floor.all_zones")
    : (counters.find(({ id }) => id === activeCounter)?.name ??
      pending?.name ??
      tabs.find((tab) => tab.key === active)?.name ??
      t("floor.zones"));
  const plan = !allZones && layout?.key === active ? layout : undefined;
  return html`<wt-row-actions
      data-floor-zone-chooser
      bottom-sheet
      sheet-variant="menu"
      label=${name}
      sheet-label=${t("floor.zones")}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        const chooser = event.currentTarget as HTMLElement;
        if (event.target === chooser) chooser.toggleAttribute("data-zone-open", event.detail.open);
      }}
    >
      <span slot="trigger" class="floor-zone-trigger"
        ><span>${name}</span><span aria-hidden="true">⌃</span></span
      >
      <div role="menu" aria-label=${t("floor.zones")}>
        ${floorMenuLayers(
          plan ? [plan] : [],
          (link) => html`
            <div data-sheet-group>
              ${
                selectAll === undefined || tabs.length === 0
                  ? nothing
                  : html`<button
                      type="button"
                      role="menuitemradio"
                      data-row-choice
                      data-floor-all-zones
                      aria-checked=${allZones ? "true" : "false"}
                      @click=${selectAll}
                    >
                      <wt-icon data-row-check name="menu-check" size="lg"></wt-icon>
                      <wt-menu-row divider label=${t("floor.all_zones")}></wt-menu-row>
                    </button>`
              }
              ${tabs.map(({ key, name }, index) => {
                const mark = marks.get(key);
                return html`<button
                  type="button"
                  role="menuitemradio"
                  data-row-choice
                  data-floor-zone=${key}
                  aria-checked=${!allZones && key === active ? "true" : "false"}
                  @click=${() => select(key)}
                >
                  <wt-icon data-row-check name="menu-check" size="lg"></wt-icon>
                  <wt-menu-row
                    ?divider=${index < tabs.length - 1 || counters.length > 0 || kitchen.length === 0}
                    label=${name}
                  >
                    ${mark ? zoneMark(mark) : nothing}
                  </wt-menu-row>
                </button>`;
              })}
              ${counters.map(
                ({ id, name, words }, index) =>
                  html`<button
                    type="button"
                    role=${activeCounter === undefined ? "menuitem" : "menuitemradio"}
                    data-row-choice
                    data-floor-counter-zone=${id}
                    aria-checked=${activeCounter === undefined ? nothing : String(id === activeCounter)}
                    @click=${() => openCounter(id)}
                  >
                    ${activeCounter === undefined ? nothing : html`<wt-icon data-row-check name="menu-check" size="lg"></wt-icon>`}
                    <wt-menu-row
                      ?divider=${index < counters.length - 1 || kitchen.length === 0}
                      label=${name}
                      >${words === undefined ? nothing : zoneMark({ kind: "ready", words })}</wt-menu-row
                    >
                  </button>`,
              )}
            </div>
            ${
              kitchen.length === 0
                ? nothing
                : html` <div role="group" aria-label=${t("floor.kitchen_screens")}>
                    <div data-menu-heading aria-hidden="true">${t("floor.kitchen_screens")}</div>
                    <div data-sheet-group>
                      ${kitchen.map(
                        ({ label, stationId, words }) =>
                          html`<button
                            type="button"
                            role="menuitem"
                            data-row-choice
                            data-floor-kitchen-row
                            @click=${() => openKitchen(stationId)}
                          >
                            <wt-menu-row divider label=${label}>
                              ${words === undefined ? nothing : zoneMark({ kind: stationId === undefined ? "ready" : undefined, words })}
                            </wt-menu-row>
                          </button>`,
                      )}
                    </div>
                  </div>`
            }
            <div data-sheet-group>
              ${plan ? link(plan) : nothing}
              <button
                type="button"
                role="menuitem"
                data-row-choice
                data-open-device-zones
                @click=${choose}
              >
                <wt-menu-row label=${chooseLabel} chevron></wt-menu-row>
              </button>
            </div>
          `,
          true,
        )}
      </div>
    </wt-row-actions>
    ${
      allZones || toggle === undefined
        ? nothing
        : html`<wt-button
            variant="secondary"
            data-view-toggle
            ?disabled=${pending !== undefined}
            @click=${toggle}
          >
            ${t((pending?.view ?? view) === "map" ? "floor.view_list" : "floor.view_map")}
          </wt-button>`
    }`;
}

function zoneMark({ kind, words, pill, warning }: Omit<ZoneJob, "kind"> & { kind?: MapKind }) {
  return html`<span
    class="floor-zone-mark"
    data-mark=${kind ?? nothing}
    ?data-mark-warning=${warning}
    >${pill ?? words}</span
  >`;
}

export function floorOtherZone(
  tabs: readonly ZoneTab[],
  marks: Marks,
  active: string | undefined,
  select: (key: string) => void,
  counters: readonly CounterReadyZone[],
  openCounter: (zoneId: string) => void,
) {
  const others = tabs.filter(({ key }) => key !== active && marks.has(key));
  const top = topTabKind(new Set(others.map(({ key }) => marks.get(key)!.kind)));
  const zone = others.find(({ key }) => marks.get(key)!.kind === top);
  const counter = counters[0];
  if (zone !== undefined && (top === "ready" || counter === undefined))
    return otherZoneJob(zone.name, marks.get(zone.key)!, () => select(zone.key));
  return counter === undefined
    ? nothing
    : otherZoneJob(counter.name, { kind: "ready", words: counter.words }, () =>
        openCounter(counter.id),
      );
}

function otherZoneJob(name: string, job: ZoneJob, open: () => void) {
  return html`<wt-button
    data-floor-other-zone
    data-mark=${job.kind}
    ?data-mark-warning=${job.warning}
    variant="secondary"
    @click=${open}
  >
    <span class="floor-cue-label">
      <span class="floor-cue-text"><strong>${name}</strong> · ${job.cue?.text ?? job.words}</span
      >${job.cue?.time ? html` <span class="floor-cue-time">${job.cue.time}</span>` : nothing}
    </span>
    <wt-icon aria-hidden="true" name="chevron-right" size="lg"></wt-icon>
  </wt-button>`;
}

export function floorZoneMarks(
  tables: readonly TableState[],
  tabs: readonly ZoneTab[],
  now: number,
): Marks {
  const shown = new Set(tabs.map((tab) => tab.key));
  const byZone = new Map<string, { table: TableState; kinds: MapKind[] }[]>();
  for (const table of tables) {
    if (table.zoneId === null || !shown.has(table.zoneId)) continue;
    const rows = byZone.get(table.zoneId) ?? [];
    rows.push({ table, kinds: mapKinds(table, now) });
    byZone.set(table.zoneId, rows);
  }
  const marks = new Map<string, ZoneJob>();
  for (const [zoneId, rows] of byZone) {
    const kind = topTabKind(new Set(rows.flatMap((row) => row.kinds)));
    if (kind === null) continue;
    const members = rows.filter((row) => row.kinds.includes(kind)).map((row) => row.table);
    const job = floorJob(kind, members, now);
    const words = job
      ? [job.text, job.time].filter(Boolean).join(" ")
      : kindWords(kind, members, now);
    const pill =
      kind === "ready" && job
        ? [t("floor.job_collect_short"), job.time].filter(Boolean).join(" ")
        : undefined;
    marks.set(zoneId, {
      kind,
      cue: job,
      words,
      pill,
      warning: pill !== undefined && readyJobWarns(members, now),
    });
  }
  return marks;
}
