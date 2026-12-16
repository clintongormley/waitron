import { buildZoneTabs, resolveActiveTabKey, type FloorMapTable, type ZoneTab } from "@waitron/ui";
import type { FloorZone, TableState, TodayPlacement } from "../api/floor-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { floorCollectionJobs, floorJobs, type FloorCollectionJob } from "../state/floor-jobs.js";
import { reminderClock } from "../state/floor-look.js";
import { listedTables, mapTables } from "../state/floor-map.js";
import { seatsGuests } from "../state/floor-today.js";
import type { FloorView, FloorViewChoices } from "../state/floor-view-memory.js";
import { floorZoneMarks, type FloorCollectionChoice, type ZoneJob } from "../widgets/floor-bar.js";
import { floorOverviewRooms, type OverviewRoom } from "./floor-overview.js";
import { ALL_ZONES_KEY } from "./floor-zone-paging.js";
import type { ZonedTable } from "./till-floor-layout-edits.js";

function placedAt(table: TableState, pending: Map<string, TodayPlacement>): TableState {
  const placement = pending.get(table.id);
  return placement === undefined || table.today === null
    ? table
    : { ...table, today: { ...table.today, placement } };
}

export interface ZoneOnScreen {
  tabs: ZoneTab[];
  marks: ReadonlyMap<string, ZoneJob>;
  refusedZone: FloorZone | undefined;
  activeKey: string | undefined;
  planned: boolean;
  /** The active zone's tables as the server last read them, before pending drops are applied. */
  visible: ZonedTable[];
  view: "map" | "list";
  listed: TableState[];
  onMap: FloorMapTable[];
  unplaced: TableState[];
  overviewRooms?: OverviewRoom[];
  /** All zones' own Map or List; unset on a wide till and where no seating area has a placed table.
   * `view` stays "list" for All zones either way. */
  overviewView?: FloorView;
  collection: FloorCollectionJob[][];
}

interface FloorZoneOptions {
  tables: TableState[];
  zones: FloorZone[];
  activeZone: string | undefined;
  useFloorFooter: boolean;
  collectionStation: FloorCollectionChoice | null;
  allZones: boolean;
  wideFloor: boolean;
  canChangeToday: boolean;
  refusedZoneId: string | null;
  viewOverride: ReadonlyMap<string | undefined, FloorView>;
  viewMemory: FloorViewChoices | undefined;
  pendingDrops: ReadonlySet<{ places: ReadonlyMap<string, TodayPlacement> }>;
  showAllZones: boolean;
  drawnAt: number;
}

export class FloorZones {
  #zone!: ZoneOnScreen;
  #zoneInputs?: readonly unknown[];

  read(options: FloorZoneOptions): ZoneOnScreen {
    // The footer uses the result's identity to skip needless redraws. The cache key also
    // includes collectionStation and canChangeToday so changes to either refresh its controls.
    const inputs = [
      options.tables,
      options.zones,
      options.activeZone,
      options.useFloorFooter,
      options.collectionStation,
      options.allZones,
      options.wideFloor,
      options.canChangeToday,
      options.refusedZoneId,
      options.viewOverride,
      options.viewMemory,
      options.pendingDrops,
      currentLocale(),
      reminderClock(options.tables, options.drawnAt),
    ];
    if (this.#zoneInputs?.every((input, i) => input === inputs[i])) return this.#zone;
    this.#zoneInputs = inputs;
    const tabs = buildZoneTabs(
      options.zones.map((zone) => ({
        ...zone,
        name: zone.closed ? `${zone.name} · ${t("floor.closed")}` : zone.name,
      })),
    );
    const refusedZone = options.zones.find(
      (zone) => zone.id === options.refusedZoneId && (zone.closed || !seatsGuests(zone)),
    );
    const activeKey = resolveActiveTabKey(options.activeZone, tabs);
    const marks = floorZoneMarks(options.tables, tabs, options.drawnAt);
    const visible = options.tables.filter(
      (table): table is ZonedTable => table.zoneId === activeKey,
    );
    const planned = visible.some((table) => table.today !== null);
    const roomKeys = options.useFloorFooter
      ? new Set(options.zones.filter(seatsGuests).map(({ id }) => id))
      : null;
    const roomTables =
      roomKeys === null
        ? []
        : options.tables.filter(({ zoneId }) => zoneId !== null && roomKeys.has(zoneId));
    const listed = listedTables(options.showAllZones ? roomTables : visible);
    const pending = new Map<string, TodayPlacement>();
    for (const drop of options.pendingDrops)
      for (const [id, place] of drop.places) pending.set(id, place);
    const drawn = pending.size === 0 ? visible : visible.map((table) => placedAt(table, pending));
    const onMap = mapTables(drawn, options.drawnAt);
    const mapIds = new Set(onMap.map((table) => table.id));
    const unplaced = listed.filter((table) => !mapIds.has(table.id));
    const view = options.showAllZones
      ? "list"
      : options.wideFloor
        ? "map"
        : (options.viewOverride.get(activeKey) ??
          (activeKey === undefined ? undefined : options.viewMemory?.read(activeKey)) ??
          (onMap.length > 0 ? "map" : "list"));
    const overviewRooms =
      options.showAllZones && roomKeys !== null
        ? floorOverviewRooms(tabs, roomKeys, options.tables, options.drawnAt)
        : undefined;
    const overviewView =
      !options.wideFloor && overviewRooms?.some(({ tables }) => tables.length > 0)
        ? (options.viewOverride.get(ALL_ZONES_KEY) ??
          options.viewMemory?.read(ALL_ZONES_KEY) ??
          "map")
        : undefined;
    this.#zone = {
      tabs,
      marks,
      refusedZone,
      activeKey,
      planned,
      visible,
      view,
      listed,
      onMap,
      unplaced,
      overviewRooms: options.wideFloor || overviewView === "map" ? overviewRooms : undefined,
      overviewView,
      // Only the station screen reads notSent, which needs the whole of floorJobs.
      collection: options.collectionStation
        ? floorJobs(listedTables(roomTables), options.drawnAt).stations
        : floorCollectionJobs(listedTables(roomTables)),
    };
    return this.#zone;
  }
}
