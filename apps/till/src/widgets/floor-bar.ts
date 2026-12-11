import { html, nothing, type TemplateResult } from "lit";
import { buildZoneTabs, type WtRowActions, type ZoneTab } from "@waitron/ui";
import type { KitchenEntryCounts } from "../api/kitchen-api.js";
import { kitchenEntryCountText } from "../state/kitchen-entry-counts.js";
import type { ResolvedKitchenScreen } from "../api/device-session-api.js";
import type { ShellAffordance, TillShell } from "./till-shell.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import {
  counterReadyZones,
  counterZoneAlert,
  type CounterPreparationAlert,
  type CounterReadyZone,
} from "../state/counter-ready.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import { helpBadgeLabel, helpText, type HelpKey } from "../i18n/help-strings.js";
import { countText, elapsedAgo, t } from "../i18n/t.js";
import type { BarTable } from "../state/bar-tables.js";
import type { TillClockAction } from "../state/clocking.js";
import {
  floorJob,
  kindWords,
  mapKinds,
  readyJobWarns,
  readyText,
  topTabKind,
  type MapKind,
} from "../state/floor-look.js";

import { floorBreakStrip } from "./floor-clock-controls.js";
import { floorMenuLayers, type FloorMenuLayer } from "./floor-menu-layers.js";
import { counterZoneAlertDot, floorZoneDot } from "./floor-zone-dot.js";
import { collectedMinutes, type FloorCollectionJob } from "../state/floor-jobs.js";

import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-menu-row.js";

export type ZoneJob = {
  kind: MapKind;
  words: string;
  pill?: string;
  warning?: boolean;
  cue?: ReturnType<typeof floorJob>;
};
type Marks = ReadonlyMap<string, ZoneJob>;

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

function markBarSheetOpen(event: CustomEvent<{ open: boolean }>): void {
  if (event.target === event.currentTarget)
    (event.currentTarget as HTMLElement).toggleAttribute("data-bar-sheet-open", event.detail.open);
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
    dock-to-bar
    focus-sheet
    @wt-row-actions-toggle=${markBarSheetOpen}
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

export function floorHoursRows(busy: boolean, count: number, press: () => void) {
  const label = t("hours.mine");
  // One button whether or not it counts, so focus stays on it as the count comes and goes.
  return html`<button
    type="button"
    data-row-choice
    data-my-hours
    aria-disabled=${busy ? "true" : nothing}
    aria-label=${count > 0 ? `${label} ${count}` : nothing}
    @click=${busy ? undefined : press}
  >
    <wt-menu-row chevron label=${label}>
      ${count > 0 ? html`<wt-count-badge tone="warning" .count=${count}></wt-count-badge>` : nothing}
    </wt-menu-row>
  </button>`;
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

export interface FloorCollectionChoice {
  id: string;
  name: string;
}

export interface FloorChooserActions {
  disabled?: boolean;
  choose: () => void;
  chooseLabel: string;
  counters: readonly {
    id: string;
    name: string;
    count?: number;
    alert?: CounterPreparationAlert;
  }[];
  openCounter: (zoneId: string) => void;
  kitchen: readonly FloorKitchenRow[];
  openKitchen: (stationId?: string) => void;
}

export function pendingFloorControls(floor: TillFloorScreen, active: string | undefined) {
  if (floor.firstRead === undefined) return undefined;
  const selected = active ?? floor.selectedZoneId;
  const zone = floor.knownZones?.find(({ id }) => id === selected) ?? floor.knownZones?.[0];
  const key = zone?.id ?? selected;
  return {
    name: zone?.name,
    view: key === undefined ? "map" : (floor.viewMemory?.read(key) ?? "map"),
  };
}

export interface CounterFloorContext {
  zones: readonly Pick<FloorZone, "id" | "name" | "displayOrder" | "closed">[];
  tables: readonly TableState[];
  ready: readonly CounterReadyZone[];
  counters?: readonly CounterZoneSummary[];
}

export function counterFloorContext(
  configuredZones: readonly Pick<FloorZone, "id" | "name">[],
  floorZoneIds: readonly string[] | undefined,
  liveZones: readonly FloorZone[],
  tables: readonly TableState[],
  counters: readonly CounterZoneSummary[],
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
    ready: counterReadyZones(counters),
    counters,
  };
}

export function floorControls(
  shell: TillShell,
  floor: TillFloorScreen | undefined,
  menu: TemplateResult,
  now: number,
  emit: (type: string, detail?: unknown) => void,
  shortcuts: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  const openCounter = shell.openFloorCounter;
  const context = shell.counterFloorContext;
  const ready = floor?.counterReady ?? context?.ready ?? [];
  const counters = floor?.counterCards ?? context?.counters ?? [];
  const alertNow = floor?.now ?? Date.now();
  const actions: FloorChooserActions = {
    disabled: shell.starting || shell.openingZones,
    choose: () => emit("open-device-zones"),
    chooseLabel: t("floor.choose_device_zones"),
    counters: shell.showCounter
      ? shell.counterZones.map((zone) => ({
          ...(ready.find(({ id }) => id === zone.id) ?? zone),
          alert: counterZoneAlert(
            counters.find(({ id }) => id === zone.id)?.preparationTimings,
            alertNow,
          ),
        }))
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
  const counterList = shell.querySelector(":scope > till-counter-screen[data-counter-floor]");
  const onlyZone =
    floor === undefined &&
    shell.allowedZoneCount === 1 &&
    actions.kitchen.length === 0 &&
    tabs.length === 0 &&
    actions.counters.length === 1
      ? actions.counters[0]!.name
      : undefined;
  return html`<div
    class="floor-controls"
    ?data-counter-controls=${floor === undefined}
    ?data-wide-floor-controls=${floor?.wideFloor === true}
  >
    ${
      floor === undefined
        ? counterList !== null
          ? nothing
          : floorOtherZone(
              tabs,
              marks,
              undefined,
              select,
              ready.filter(({ id }) => id !== shell.selectedCounterZoneId),
              openCounter,
            )
        : floor.wideFloor
          ? nothing
          : floor.otherZoneLine(openCounter)
    }
    ${shell.clockAvailable ? floorBreakStrip(shell.clockState, now, shell.clockBusy, () => emit("clock-action", { action: "break-end" })) : nothing}
    ${floor?.pagingDots() ?? nothing}${shortcuts}
    <footer data-floor-bar class="floor-bar" role="presentation">
      ${
        onlyZone !== undefined
          ? html`<span class="floor-zone-name" data-floor-zone-name>${onlyZone}</span>`
          : floor === undefined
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
      }
      ${shell.starting && shell.formFactor === "phone-portrait" && shell.isNarrowFloor && floor === undefined && onlyZone === undefined ? html`<wt-button variant="secondary" disabled data-view-toggle>${t("floor.view_list")}</wt-button>` : nothing}
      ${menu}
    </footer>
  </div>`;
}

export function floorBarTable(
  table: BarTable,
  open: () => void,
  disabled: boolean,
): TemplateResult {
  return html`<button
    type="button"
    class="bar-table"
    data-bar-table=${table.tableId}
    aria-current=${table.current ? "true" : nothing}
    aria-disabled=${disabled ? "true" : nothing}
    aria-label=${table.unsent ? t("shell.table_unsent").replace("{table}", () => table.name) : nothing}
    @click=${disabled ? nothing : open}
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
    collection,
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
    collection?: {
      active: FloorCollectionChoice | null;
      stations: readonly (FloorCollectionChoice & { mark: ZoneJob })[];
      select: (station: FloorCollectionChoice) => void;
    };
  },
  {
    disabled,
    choose,
    chooseLabel,
    counters,
    openCounter,
    kitchen,
    openKitchen,
  }: FloorChooserActions,
) {
  const selectedStation = collection?.active;
  const zoneName = allZones
    ? t("floor.all_zones")
    : (counters.find(({ id }) => id === activeCounter)?.name ??
      pending?.name ??
      tabs.find((tab) => tab.key === active)?.name ??
      t("floor.zones"));
  const name = selectedStation?.name ?? zoneName;
  const plan = !selectedStation && !allZones && layout?.key === active ? layout : undefined;
  const grouped = tabs.length > 0 && counters.length > 0;
  return html`<wt-row-actions
      data-floor-zone-chooser
      ?disabled=${disabled}
      bottom-sheet
      dock-to-bar
      label=${name}
      sheet-label=${t("floor.zones")}
      @wt-row-actions-toggle=${markBarSheetOpen}
    >
      <span slot="trigger" class="floor-zone-trigger"
        ><span>${name}</span><span aria-hidden="true">⌃</span></span
      >
      <div role="menu" aria-label=${t("floor.zones")}>
        ${floorMenuLayers(
          plan ? [plan] : [],
          (link) => html`
            <div>
              ${
                selectAll === undefined || tabs.length === 0
                  ? nothing
                  : html`<button
                      type="button"
                      role="menuitemradio"
                      data-row-choice
                      data-floor-all-zones
                      aria-checked=${String(!selectedStation && allZones)}
                      @click=${selectAll}
                    >
                      <wt-icon data-row-check name="menu-check" size="lg"></wt-icon>
                      <wt-menu-row label=${t("floor.all_zones")}></wt-menu-row>
                    </button>`
              }
              ${floorZoneGroup(
                grouped ? t("floor.seating_group") : undefined,
                tabs.map(({ key, name }) => {
                  const mark = marks.get(key);
                  return html`<button
                    type="button"
                    role="menuitemradio"
                    data-row-choice
                    data-floor-zone=${key}
                    aria-checked=${String(!selectedStation && !allZones && key === active)}
                    @click=${() => select(key)}
                  >
                    <wt-icon data-row-check name="menu-check" size="lg"></wt-icon>
                    <wt-menu-row label=${name}>
                      ${mark === undefined ? nothing : floorZoneDot(mark.kind, mark.warning, mark.pill ?? mark.words)}
                    </wt-menu-row>
                  </button>`;
                }),
              )}
              ${floorZoneGroup(
                grouped ? t("floor.counters_group") : undefined,
                counters.map(
                  ({ id, name, count, alert }) =>
                    html`<button
                      type="button"
                      role=${activeCounter === undefined ? "menuitem" : "menuitemradio"}
                      data-row-choice
                      data-floor-counter-zone=${id}
                      aria-checked=${activeCounter === undefined ? nothing : String(id === activeCounter)}
                      @click=${() => openCounter(id)}
                    >
                      ${activeCounter === undefined ? nothing : html`<wt-icon data-row-check name="menu-check" size="lg"></wt-icon>`}
                      <wt-menu-row label=${name}
                        >${counterZoneAlertDot(alert)}${count === undefined ? nothing : html`<span class="floor-counter-ready" data-mark="ready">${readyText(count)}</span>`}</wt-menu-row
                      >
                    </button>`,
                ),
              )}
            </div>
            ${
              collection && collection.stations.length > 0
                ? html`<div role="group" aria-label=${t("floor.job_to_collect")}>
                    <div data-menu-heading aria-hidden="true">${t("floor.job_to_collect")}</div>
                    <div>
                      ${collection.stations.map(
                        (station) =>
                          html`<button
                            type="button"
                            role="menuitemradio"
                            data-row-choice
                            data-floor-collection-station
                            aria-checked=${String(selectedStation?.id === station.id)}
                            @click=${() => collection.select({ id: station.id, name: station.name })}
                          >
                            <wt-icon data-row-check name="menu-check" size="lg"></wt-icon>
                            <wt-menu-row label=${station.name}
                              >${zoneMark(station.mark)}</wt-menu-row
                            >
                          </button>`,
                      )}
                    </div>
                  </div>`
                : nothing
            }
            ${
              kitchen.length === 0
                ? nothing
                : html` <div role="group" aria-label=${t("floor.kitchen_screens")}>
                    <div data-menu-heading aria-hidden="true">${t("floor.kitchen_screens")}</div>
                    <div>
                      ${kitchen.map(
                        ({ label, stationId, words }) =>
                          html`<button
                            type="button"
                            role="menuitem"
                            data-row-choice
                            data-floor-kitchen-row
                            @click=${() => openKitchen(stationId)}
                          >
                            <wt-menu-row label=${label}>
                              ${words === undefined ? nothing : zoneMark({ kind: stationId === undefined ? "ready" : undefined, words })}
                            </wt-menu-row>
                          </button>`,
                      )}
                    </div>
                  </div>`
            }
            <div>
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
      toggle === undefined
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

function floorZoneGroup(label: string | undefined, rows: TemplateResult[]) {
  if (label === undefined) return rows;
  return html`<div data-floor-zone-group role="group" aria-label=${label}>
    <div data-menu-heading aria-hidden="true">${label}</div>
    ${rows}
  </div>`;
}

export function zoneMark({
  kind,
  words,
  pill,
  warning,
}: Omit<ZoneJob, "kind"> & { kind?: MapKind }) {
  if (kind === "ready")
    return html`<wt-lozenge
      class="floor-zone-badge"
      data-mark="ready"
      tone=${warning ? "warning" : "success"}
      >${pill ?? words}</wt-lozenge
    >`;
  return html`<span class="floor-zone-mark" data-mark=${kind ?? nothing}>${pill ?? words}</span>`;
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
      ${floorZoneDot(job.kind, job.warning)}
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

export function floorCollectionMark({ station, since }: FloorCollectionJob, now: number): ZoneJob {
  const action = t("floor.job_collect_short");
  if (!Number.isFinite(since)) return { kind: "ready", words: action };
  return {
    kind: "ready",
    words: `${action} ${elapsedAgo(since, now)}`,
    warning: collectedMinutes(since, now) >= station.readyWarningAfterMinutes,
  };
}
