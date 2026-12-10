import { elapsedAgo, t } from "../i18n/t.js";
import type { TableSignal } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import { joinMembersById, tablesTitle, tightName } from "./floor-today.js";
import { partyTitle } from "../widgets/table-targets.js";

export function signalOf<K extends TableSignal["kind"]>(
  signals: readonly TableSignal[],
  kind: K,
): Extract<TableSignal, { kind: K }> | undefined {
  return signals.find(
    (signal): signal is Extract<TableSignal, { kind: K }> => signal.kind === kind,
  );
}

export type TableWarning = Extract<TableSignal, { kind: "no_order_yet" | "quiet_table" }>;

export function tableWarning(signals: readonly TableSignal[]): TableWarning | undefined {
  return signalOf(signals, "no_order_yet") ?? signalOf(signals, "quiet_table");
}

export function warningLabel(warning: TableWarning): string {
  return t(warning.kind === "no_order_yet" ? "floor.take_order" : "floor.check_table");
}

export function warningElapsed(dueAt: number, now: number): string {
  return elapsedAgo(dueAt, now);
}

export function warningWords(warning: TableWarning, now: number): string {
  return `${warningLabel(warning)} · ${warningElapsed(Date.parse(warning.dueAt), now)}`;
}

/** The party's bill request as the floor last read it. */
export function billRequestOf(
  tables: readonly TableState[],
  partyId: string,
): Extract<TableSignal, { kind: "bill_requested" }> | undefined {
  const row = tables.find((table) => table.party?.id === partyId);
  return row === undefined ? undefined : signalOf(row.signals, "bill_requested");
}

export interface StationReady {
  stationId: string;
  stationName: string;
  /** Each party with dishes ready at the station, by its name or its tables as one list. */
  parties: { name: string; count: number }[];
}

/**
 * The floor's `ready` signals read per station, in the order the floor first names each station and
 * each party. Every table of a party carries the party's signals, so a party is counted once.
 */
export function readyByStation(tables: readonly TableState[]): StationReady[] {
  const stations = new Map<string, StationReady>();
  const counted = new Set<string>();
  for (const table of tables) {
    const party = table.party;
    const ready = signalOf(table.signals, "ready");
    if (party === null || ready === undefined || counted.has(party.id)) continue;
    counted.add(party.id);
    for (const { stationId, stationName, count } of ready.byStation) {
      const station = stations.get(stationId) ?? { stationId, stationName, parties: [] };
      station.parties.push({ name: partyTitle(party, tables), count });
      stations.set(stationId, station);
    }
  }
  return [...stations.values()];
}

/** Without a join separator, each member of a physical join contributes its own list entry. */
export function groupTables<V>(
  tables: readonly TableState[],
  pick: (table: TableState) => { key: string; value: V } | null,
  joinSeparator?: string,
): { value: V; table: TableState; name: string }[] {
  const groups = new Map<string, { value: V; table: TableState; names: string[] }>();
  const joins = joinMembersById(tables);
  for (const table of tables) {
    const picked = pick(table);
    if (picked === null) continue;
    const joinId = table.today?.joinId;
    const members = (joinId == null ? undefined : joins.get(joinId)) ?? [table];
    const names =
      joinSeparator === undefined
        ? members.map(({ shortName }) => shortName)
        : [tightName(table, joins, joinSeparator)];
    const known = groups.get(picked.key) ?? { value: picked.value, table, names: [] };
    groups.set(picked.key, known);
    for (const name of names) if (!known.names.includes(name)) known.names.push(name);
  }
  return [...groups.values()].map(({ value, table, names }) => ({
    value,
    table,
    name: tablesTitle(names),
  }));
}
