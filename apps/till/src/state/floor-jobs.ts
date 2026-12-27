import type { GuestOrder } from "../api/floor-api.js";
import { compareStationNames, type ReadyAtStation } from "@waitron/shared";
import type { FloorCueIcon } from "@waitron/ui";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { paymentStatusText } from "@waitron/ui/src/bill-money/part-paid.js";
import { currentLocale, t } from "../i18n/t.js";
import type { TableState } from "../api/floor-api.js";
import {
  floorJob,
  jobMinuteStart,
  kindCue,
  kindWords,
  MAP_PRECEDENCE,
  mapKinds,
  type MapKind,
} from "./floor-look.js";
import { KEY_ICONS } from "./floor-key.js";
import { FLOOR_JOIN_SEPARATOR, shownName } from "./floor-today.js";
import { elapsedMinutes, groupTables, signalOf } from "./table-signals.js";

export interface FloorCollectionJob {
  table: TableState;
  name: string;
  station: ReadyAtStation;
  since: number;
  /** Set when the table's own row shows Not sent, so this row opens the table as that row does. */
  notSent?: true;
}

export interface FloorOtherJob {
  /** Stays the same while the table or party keeps its row, whichever job leads it. */
  key: string;
  table: TableState;
  name: string;
  kind: MapKind;
  since: number;
  text: string;
  time?: string;
  /** The course a late or forgotten entry is about, when its dish has one. */
  course?: string;
  /** The table's other jobs, drawn as small icons at the row's end. */
  marks: FloorJobMark[];
  guestJobs?: FloorOtherJob[];
  /** A due booking's own row beside its table's row, which goes below every other job. */
  dueBookingRow?: true;
}

/**
 * A small icon on a row, named in the Key's words, or by its job's words without the time where the
 * Key has no line for it.
 */
export interface FloorJobMark {
  icon: FloorCueIcon;
  name: string;
}

function timeOf(station: ReadyAtStation): number {
  const time = Date.parse(station.oldestReadyAt ?? "");
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

export function nextTransferJobMinute(
  transfers: readonly DepartmentTransfer[],
  now: number,
  next: number,
): number {
  for (const { createdAt } of transfers) {
    const since = Date.parse(createdAt);
    if (Number.isFinite(since))
      next = Math.min(next, since + (elapsedMinutes(since, now) + 1) * 60_000);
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

export function nextJobMinute(rows: readonly { since: number }[], now: number): number {
  return rows.reduce(
    (next, { since }) => Math.min(next, since + (elapsedMinutes(since, now) + 1) * 60_000),
    Number.POSITIVE_INFINITY,
  );
}

function listedKinds(table: TableState, kinds: readonly MapKind[]): MapKind[] {
  const collecting = signalOf(table.signals, "ready")?.byStation.length;
  return kinds.filter(
    (kind) =>
      kind !== "phone-order" &&
      kind !== "nothing-needed" &&
      kind !== "free" &&
      !(kind === "ready" && collecting),
  );
}

/**
 * The owner's exception to one row per table (14 Dec 2026): a due booking on a table with another
 * job keeps a row of its own, the floor's only Move the booking for a seated table.
 */
function dueBookingKeepsItsRow(member: TableState, row: FloorOtherJob): boolean {
  return member.nextReservation?.due === true && (row.kind !== "reserved" || row.table !== member);
}

function jobMarks(
  kinds: readonly MapKind[],
  members: (kind: MapKind) => TableState[],
  now: number,
): FloorJobMark[] {
  const marks = new Map<FloorCueIcon, string>();
  for (const kind of kinds) {
    const icon = kindCue(kind, members(kind), now)?.icon;
    if (!icon || marks.has(icon)) continue;
    const key = KEY_ICONS.find((row) => row.icon === icon)?.label;
    const words = floorJob(kind, members(kind), now)?.text ?? kindWords(kind, members(kind), now);
    marks.set(icon, key === undefined ? words : t(key));
  }
  return [...marks].map(([icon, name]) => ({ icon, name }));
}

export function showsNotSent({ kind, marks }: Pick<FloorOtherJob, "kind" | "marks">): boolean {
  return kind === "not-sent" || marks.some(({ icon }) => icon === "floor-unsent");
}

function compareOtherJobs(
  a: { kind: MapKind; dueBookingRow?: true },
  b: { kind: MapKind; dueBookingRow?: true },
): number {
  return (
    Number(a.dueBookingRow === true) - Number(b.dueBookingRow === true) ||
    MAP_PRECEDENCE.indexOf(a.kind) - MAP_PRECEDENCE.indexOf(b.kind)
  );
}

function otherJob(
  key: string,
  members: readonly TableState[],
  kinds: ReadonlyMap<TableState, MapKind[]>,
  kind: MapKind,
  name: string,
  now: number,
  marks: FloorJobMark[] = [],
): FloorOtherJob {
  const withKind = members.filter((member) => kinds.get(member)!.includes(kind));
  const [table] = withKind
    .map((member) => ({ member, since: jobMinuteStart(member, now, kind) }))
    .sort((a, b) =>
      kind === "reserved"
        ? a.member.nextReservation!.time.localeCompare(b.member.nextReservation!.time)
        : a.since - b.since,
    );
  // A booking row's time and its Move the booking act on one table's booking.
  const words = floorJob(kind, kind === "reserved" ? [table!.member] : withKind, now);
  const late = kind === "overdue" || kind === "forgotten";
  const course = late ? table!.member.waitingCourseName : undefined;
  return {
    key,
    table: table!.member,
    name,
    kind,
    since: table!.since,
    text:
      kind === "reserved" && table!.member.nextReservation?.due === true
        ? t("floor.booking_due_at")
        : (words?.text ?? kindWords(kind, withKind, now)),
    time: words?.time,
    ...(course === undefined ? {} : { course }),
    marks,
  };
}

export interface OrderJobs {
  orders: GuestOrder[];
  busy: string | undefined;
  choose(order: GuestOrder): void;
}
export function guestPaymentWords(table: TableState) {
  return table.guestPayment === "online"
    ? paymentStatusText(currentLocale(), false)
    : t("table.awaiting_payment");
}

export function floorJobs(tables: readonly TableState[], now: number, jobs?: OrderJobs) {
  const orders =
    jobs?.orders.flatMap((order) => {
      if (!("alert" in order)) return [];
      const table = tables.find((t) => t.id === order.tableId);
      return table
        ? [
            {
              table,
              name: shownName(table),
              order,
              busy: jobs.busy === order.submissionId,
              choose: () => jobs.choose(order),
            },
          ]
        : [];
    }) ?? [];
  const kinds = new Map(tables.map((table) => [table, mapKinds(table, now)]));
  const listed = new Map(tables.map((table) => [table, listedKinds(table, kinds.get(table)!)]));
  const members = new Map<string, TableState[]>();
  const groups = groupTables(
    tables,
    (table) => {
      if (listed.get(table)!.length === 0) return null;
      const key = table.party?.id ?? table.id;
      members.set(key, [...(members.get(key) ?? []), table]);
      return { key, value: key };
    },
    FLOOR_JOIN_SEPARATOR,
  );
  const other: FloorOtherJob[] = [];
  const notSent = new Set<TableState>();
  for (const { table, name, value } of groups) {
    const group = members.get(value)!;
    const [top, ...rest] = MAP_PRECEDENCE.filter((kind) =>
      group.some((member) => listed.get(member)!.includes(kind)),
    );
    const has = (kind: MapKind) => group.filter((member) => listed.get(member)!.includes(kind));
    const guest = rest.filter(
      (kind) => kind === "calling" || kind === "sat_down" || kind === "allergy",
    );
    const marks = jobMarks(
      rest.filter((kind) => !guest.some((job) => job === kind)),
      has,
      now,
    );
    const shown = group.length === 1 && table.today?.joinId == null ? shownName(table) : name;
    const row = otherJob(`table:${value}`, group, listed, top!, shown, now, marks);
    if (guest.length)
      row.guestJobs = guest.map((kind) => otherJob(kind, group, listed, kind, shown, now));
    other.push(row);
    if (showsNotSent(row)) for (const member of group) notSent.add(member);
    for (const member of group)
      if (dueBookingKeepsItsRow(member, row))
        other.push({
          ...otherJob(`booking:${member.id}`, [member], listed, "reserved", shownName(member), now),
          dueBookingRow: true,
        });
  }
  other.sort(compareOtherJobs);
  const stations = floorCollectionJobs(tables).map((rows) =>
    rows.map((job) => (notSent.has(job.table) ? { ...job, notSent: true as const } : job)),
  );
  const idle = tables.filter(
    (table) => !table.guestPayment && !orders.some((job) => job.table === table),
  );
  const calm = idle.filter(
    (table) => table.party !== null && kinds.get(table)!.every((kind) => kind === "nothing-needed"),
  );
  const free = idle.filter(
    (table) => kinds.get(table)!.includes("free") && !kinds.get(table)!.includes("moving"),
  );
  const nextChange = Math.min(
    nextJobMinute(
      orders.map(({ order }) => ({ since: Date.parse(order.arrivedAt) })),
      now,
    ),
    nextJobMinute(other, now),
    ...stations.map((rows) => nextJobMinute(rows, now)),
  );
  const payments = groupTables(
    tables,
    (table) =>
      table.guestPayment ? { key: table.party?.id ?? table.id, value: table.guestPayment } : null,
    FLOOR_JOIN_SEPARATOR,
  );
  for (const { table, name } of payments) {
    const key = "table:" + (table.party?.id ?? table.id);
    const row = other.find((job) => job.key === key);
    const payment: FloorOtherJob = {
      key,
      table,
      name:
        table.party?.tableIds.length === 1 && table.today?.joinId == null ? shownName(table) : name,
      kind: "nothing-needed",
      since: now,
      text: guestPaymentWords(table),
      marks: [],
    };
    if (row) {
      row.name = payment.name;
      (row.guestJobs ??= []).push(payment);
    } else other.push(payment);
  }
  return { orders, stations, other, calm, free, nextChange };
}
