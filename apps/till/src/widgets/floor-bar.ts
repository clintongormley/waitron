import { html, nothing, type TemplateResult } from "lit";
import { buildZoneTabs, type WtRowActions, type ZoneTab } from "@waitron/ui";
import type { KitchenEntryCounts } from "../api/kitchen-api.js";
import { kitchenEntryCountText } from "../state/kitchen-entry-counts.js";
import type { ResolvedKitchenScreen } from "../api/device-session-api.js";
import type { ShellAffordance, TillShell } from "./till-shell.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { counterReadyZones, type CounterReadyZone } from "../state/counter-ready.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import { helpBadgeLabel, helpText, type HelpKey } from "../i18n/help-strings.js";
import { countText, elapsedAgo, t } from "../i18n/t.js";
import {
  floorJob,
  kindWords,
  mapKinds,
  readyJobWarns,
  topTabKind,
  type MapKind,
} from "../state/floor-look.js";

import { floorBreakStrip } from "./floor-clock-controls.js";
import {
  ALL_ZONES_KEY,
  floorZoneDots,
  zoneCycle,
  zoneStep,
  type ZonePage,
} from "../screens/floor-zone-paging.js";
import { screenMenuIcon } from "./screen-menu-icon.js";
import type { FloorCollectionJob } from "../state/floor-jobs.js";
import { elapsedMinutes } from "../state/table-signals.js";

import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-menu-row.js";

export type ZoneJob = {
  kind: MapKind;
  words: string;
  warning?: boolean;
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
  toggle: (event: CustomEvent<{ open: boolean }>) => void,
) {
  const pending = count !== undefined && count > 0;
  return html`<wt-row-actions
    class="floor-menu"
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      markBarSheetOpen(event);
      toggle(event);
    }}
    data-test="more-menu"
    icon="hamburger"
    bottom-sheet
    dock-to-bar
    focus-sheet
    label=${transferMoreLabel(count)}
  >
    ${screenMenuIcon}<span slot="trigger" class="more-label">${t("shell.more")}</span>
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
    retry?: boolean;
    disabled?: boolean;
  },
) {
  const logout = options.className === "logout";
  return html`<wt-menu-row
    action
    .chevron=${!logout && !options.disabled}
    ?disabled=${options.disabled}
    ?data-clock-retry=${options.retry}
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
) {
  if (!shell.transferAvailable) return nothing;
  const available = shell.floorTransferActionable ?? shell.transferCount !== 0;
  if (!available) return nothing;
  return floorMoreRow(t("department_transfer.title"), open, {
    help: "help.more.transfers",
    transfers: true,
  });
}

export function measureFloorControls(controls: HTMLElement): number {
  const bar = controls.querySelector("footer")!;
  bar.style.setProperty(
    "--wt-menu-sheet-bottom-offset",
    // The sheet adds the visible-area inset itself when it docks above the bar.
    `max(0px, calc(${innerHeight - bar.getBoundingClientRect().top}px - var(--wt-till-page-bottom, 0px)))`,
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

export interface CounterFloorContext {
  bills?: boolean;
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
  bills = false,
): CounterFloorContext {
  return {
    bills,
    zones: configuredZones
      .filter(({ id }) => floorZoneIds?.includes(id))
      .map(({ id, name }, listed) => {
        const live = liveZones.find((zone) => zone.id === id);
        return {
          id,
          name,
          displayOrder: live?.displayOrder ?? listed,
          closed: live?.closed === true,
        };
      }),
    tables,
    ready: counterReadyZones(counters),
    counters,
  };
}

function counterZoneTabs(context: CounterFloorContext | undefined): ZoneTab[] {
  return buildZoneTabs(
    (context?.zones ?? []).map((zone) => ({
      ...zone,
      name: zone.closed ? `${zone.name} · ${t("floor.closed")}` : zone.name,
    })),
  );
}

/** The floor's zone cycle, as a counter's list pages through it. */
function counterZonePages(shell: TillShell, tabs: readonly ZoneTab[]): ZonePage[] {
  return zoneCycle(
    tabs,
    [],
    true,
    shell.showCounter ? shell.counterZones : [],
    shell.counterFloorContext?.bills,
  );
}

/** Pages `direction` from the counter shown, opening the page as the zone chooser would; false when
 * there is nowhere to go. */
export function pageFromCounter(
  shell: TillShell,
  direction: -1 | 1,
  emit: (type: string, detail?: unknown) => void,
): boolean {
  const pages = counterZonePages(shell, counterZoneTabs(shell.counterFloorContext));
  const next = zoneStep(pages, shell.selectedCounterZoneId, direction);
  if (next === undefined) return false;
  if (next.counter) shell.openFloorCounter(next.key);
  else emit("select-floor-zone", next.key === ALL_ZONES_KEY ? null : next.key);
  return true;
}

export function floorControls(
  shell: TillShell,
  floor: TillFloorScreen | undefined,
  menu: TemplateResult,
  operator: TemplateResult | typeof nothing,
  now: number,
  emit: (type: string, detail?: unknown) => void,
): TemplateResult {
  const tabs = counterZoneTabs(shell.counterFloorContext);
  const bills = floor?.bills ?? shell.counterFloorContext?.bills ?? false;
  const dots = floor
    ? floor.pagingDots()
    : shell.querySelector(":scope > till-counter-screen[data-counter-floor]")
      ? floorZoneDots(counterZonePages(shell, tabs), shell.selectedCounterZoneId, false, (to) =>
          pageFromCounter(shell, to, emit),
        )
      : nothing;
  return html`<div
    class="floor-controls"
    ?data-counter-controls=${floor === undefined}
    ?data-room-title=${!!floor?.shadowRoot?.querySelector(".screen > h1")}
    ?data-wide-floor-controls=${floor?.wideFloor === true}
  >
    ${shell.clockAvailable ? floorBreakStrip(shell.clockState, now, shell.clockBusy, () => emit("clock-action", { action: "break-end" })) : nothing}
    ${dots} ${navigationBar(shell, false, menu, emit, operator, bills)}
  </div>`;
}

export function navigationBar(
  shell: TillShell,
  order: boolean,
  more: TemplateResult,
  emit: (type: string, detail: unknown) => void,
  operator: TemplateResult | typeof nothing,
  bills?: boolean,
) {
  const floor = (bills: boolean) => emit("screen-select", { screen: "floor", bills });
  const menu = order || shell.showCounter;
  return html`<footer class="floor-bar navigation" data-floor-bar ?data-with-menu=${menu}>
    <button
      type="button"
      ?disabled=${shell.starting || shell.openingZones}
      aria-current=${bills === false ? "page" : nothing}
      @click=${() => floor(false)}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
        <circle cx="17.25" cy="6.75" r="3.75" />
        <circle cx="6.75" cy="17.25" r="3.75" />
        <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
      </svg>
      ${t("tab.floor")}
    </button>
    ${
      menu
        ? html`<button
            type="button"
            ?disabled=${shell.starting || shell.openingZones}
            aria-current=${order ? "page" : nothing}
            @click=${() => shell.openOrderMenu()}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path
                d="M12 6c-2-1.6-5-2-8-1.6V19c3-.4 6 0 8 1.6 2-1.6 5-2 8-1.6V4.4C17 4 14 4.4 12 6zM12 6v14.6"
              />
            </svg>
            ${t("table.view_menu")}
          </button>`
        : nothing
    }
    <button
      type="button"
      ?disabled=${shell.starting || shell.openingZones}
      aria-current=${bills === true ? "page" : nothing}
      @click=${() => floor(true)}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M5 3h12v18l-3-2-3 2-3-2-3 2zM8 8h6M8 12h6M19 6v13" />
      </svg>
      ${t("floor.bills")}
    </button>
    ${more} ${operator}
  </footer>`;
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

export async function restoreKitchenFocus(shell: TillShell | null, stationId?: string) {
  await shell?.updateComplete;
  const floor = shell?.querySelector("till-floor-screen");
  await floor?.updateComplete;
  const tile = floor?.shadowRoot?.querySelector<HTMLElement>(
    `[data-floor-kitchen-row="${CSS.escape(stationId ?? "")}"]`,
  );
  (tile ?? shell?.shadowRoot?.querySelector<HTMLElement>("[data-floor-bar] > button"))?.focus();
}

export async function restoreTillMoreFocus(shell: TillShell | null | undefined): Promise<void> {
  await shell?.updateComplete;
  const more = shell?.shadowRoot?.querySelector<WtRowActions>("[data-test=more-menu]");
  await more?.updateComplete;
  more?.focus();
}

export function zoneMark({ kind, words, warning }: Omit<ZoneJob, "kind"> & { kind?: MapKind }) {
  if (kind === "ready")
    return html`<wt-lozenge
      class="floor-zone-badge"
      data-mark="ready"
      tone=${warning ? "warning" : "success"}
      >${words}</wt-lozenge
    >`;
  return html`<span class="floor-zone-mark" data-mark=${kind ?? nothing}>${words}</span>`;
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
  const homeMarks = new Map<string, ZoneJob>();
  for (const [zoneId, rows] of byZone) {
    const kinds = new Set(rows.flatMap((row) => row.kinds));
    const kind = topTabKind(kinds);
    if (kind === null) continue;
    const markFor = (alert: MapKind): ZoneJob => {
      const members = rows.filter((row) => row.kinds.includes(alert)).map((row) => row.table);
      const job = floorJob(alert, members, now);
      const ready = alert === "ready";
      const words = job
        ? [ready ? t("floor.job_collect_short") : job.text, job.time].filter(Boolean).join(" ")
        : kindWords(alert, members, now);
      return { kind: alert, words, warning: ready && readyJobWarns(members, now) };
    };
    const home = kinds.has("forgotten") ? "forgotten" : kinds.has("overdue") ? "overdue" : kind;
    homeMarks.set(zoneId, markFor(home));
  }
  return homeMarks;
}

export function floorCollectionMark({ station, since }: FloorCollectionJob, now: number): ZoneJob {
  const action = t("floor.job_collect_short");
  if (!Number.isFinite(since)) return { kind: "ready", words: action };
  return {
    kind: "ready",
    words: `${action} ${elapsedAgo(since, now)}`,
    warning: elapsedMinutes(since, now) >= station.readyWarningAfterMinutes,
  };
}
