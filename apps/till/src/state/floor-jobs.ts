import { compareStationNames, type ReadyAtStation } from "@waitron/shared";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { t } from "../i18n/t.js";
import type { TableState } from "../api/floor-api.js";
import {
  floorJob,
  kindWords,
  MAP_PRECEDENCE,
  mapKinds,
  nextMapJobMinute,
  type MapKind,
} from "./floor-look.js";
import { FLOOR_JOIN_SEPARATOR, shownName } from "./floor-today.js";
import { groupTables, signalOf } from "./table-signals.js";

export interface FloorCollectionJob {
  table: TableState;
  name: string;
  station: ReadyAtStation;
  since: number;
}

export interface FloorOtherJob {
  table: TableState;
  name: string;
  kind: MapKind;
  text: string;
  time?: string;
}

const perTable = new Set<MapKind>(["clearing", "moving", "reserved", "delivery"]);

function timeOf(station: ReadyAtStation): number {
  const time = Date.parse(station.oldestReadyAt ?? "");
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

export function collectedMinutes(since: number, now: number): number {
  return Math.max(0, Math.floor((now - since) / 60_000));
}

export function nextTransferJobMinute(
  transfers: readonly DepartmentTransfer[],
  now: number,
  next: number,
): number {
  for (const { createdAt } of transfers) {
    const since = Date.parse(createdAt);
    if (Number.isFinite(since))
      next = Math.min(next, since + (collectedMinutes(since, now) + 1) * 60_000);
  }
  return next;
}

export function floorCollectionJobs(tables: readonly TableState[]): FloorCollectionJob[][] {
  const collection = new Map<string, FloorCollectionJob[]>();
  const groups = groupTables(
    tables,
    (table) => (table.party === null ? null : { key: table.party.id, value: table.party }),
    FLOOR_JOIN_SEPARATOR,
  );
  for (const { table, name, value } of groups) {
    for (const station of signalOf(table.signals, "ready")?.byStation ?? []) {
      const since = timeOf(station);
      const jobs = collection.get(station.stationId) ?? [];
      jobs.push({ table, name: value.name ?? name, station, since });
      collection.set(station.stationId, jobs);
    }
  }
  return [...collection.values()]
    .sort(
      ([a], [b]) =>
        compareStationNames(a!.station.stationName, b!.station.stationName) ||
        a!.station.stationId.localeCompare(b!.station.stationId),
    )
    .map((jobs) => jobs.sort((a, b) => a.since - b.since));
}

export function nextCollectionMinute(rows: readonly FloorCollectionJob[], now: number): number {
  return rows.reduce(
    (next, { since }) => Math.min(next, since + (collectedMinutes(since, now) + 1) * 60_000),
    Number.POSITIVE_INFINITY,
  );
}

export function floorJobs(tables: readonly TableState[], now: number) {
  const stations = floorCollectionJobs(tables);
  let nextChange = Math.min(...stations.map((rows) => nextCollectionMinute(rows, now)));
  const kinds = new Map(tables.map((table) => [table, mapKinds(table, now)]));
  const other: FloorOtherJob[] = [];
  for (const kind of MAP_PRECEDENCE) {
    if (kind === "nothing-needed" || kind === "free") continue;
    const jobs = groupTables(
      tables,
      (table) => {
        if (!kinds.get(table)!.includes(kind)) return null;
        if (kind === "ready" && signalOf(table.signals, "ready")?.byStation.length) return null;
        return {
          key: perTable.has(kind) || table.party === null ? table.id : table.party.id,
          value: null,
        };
      },
      FLOOR_JOIN_SEPARATOR,
    );
    for (const { table, name } of jobs) {
      const words = floorJob(kind, [table], now);
      const dueBooking = kind === "reserved" && table.nextReservation?.due === true;
      other.push({
        table,
        name: perTable.has(kind) ? shownName(table) : (table.party?.name ?? name),
        kind,
        text: dueBooking
          ? t("floor.booking_due_at")
          : (words?.text ?? kindWords(kind, [table], now)),
        time: words?.time,
      });
      nextChange = Math.min(nextChange, nextMapJobMinute(table, now, kind));
    }
  }
  const calm = tables.filter(
    (table) => table.party !== null && kinds.get(table)!.every((kind) => kind === "nothing-needed"),
  );
  const free = tables.filter((table) => kinds.get(table)!.includes("free"));
  return { stations, other, calm, free, nextChange };
}
