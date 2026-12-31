import { MONEY_SCALE, decimal, sumDecimals, toScale } from "@waitron/shared";
import type { CurrentOrderGroup, CurrentOrderRow, CurrentOrders } from "../api/kitchen-api.js";
import type { TakenOffDish } from "../api/take-offs-api.js";
import { trimQuantity } from "../widgets/dish-format.js";
import { type SentRowPortionKey, portionGroups, sentRowId } from "./portion-groups.js";
import type { InSetMenu, SentSlice } from "./sent-panel.js";
import { byFiringOrder, sentPanel, time, waitsForFire } from "./sent-panel.js";

export type SentRowState =
  "held" | "ready" | "at_the_pass" | "fired" | "served" | "cancelled_charged";

/** One sent row: the portions still to serve, the served portions, or a charged cancellation. */
export interface SentRow {
  /** By line number, and within a line served before unserved. */
  slices: SentSlice[];
  /** The unserved slices, by line number. */
  left: SentSlice[];
  /** The slice its information, hold and marks speak for: the first left, or else the first. */
  lead: SentSlice;
  /** Stable across reads: whether it is the cancelled-but-charged part, and its first line. */
  id: string;
  state: SentRowState;
  quantity: string;
  served: string;
  amount: string;
  /** Served portions of the same group of dishes, available in the active row's dish details. */
  servedBeside?: SentSlice[];
}

export interface SentSectionTitle {
  /** The course ids of its rows, in course order, those in no course left out. */
  courseIds: string[];
  /** Null for a group never fired whose every dish was taken off or cancelled unsent. */
  state: "fired" | "at_the_pass" | "held" | null;
  firedAt: string | null;
}

export interface SentSection {
  /** Null for the rows sent outside any group. */
  group: CurrentOrderGroup | null;
  rows: SentRow[];
  /** Other bills' held dishes in the group, which Fire sends too. */
  companions: CurrentOrderRow[];
  title: SentSectionTitle;
  /** Its dishes taken off a reopened bill, by line number; none left out. */
  takenOff?: TakenOffDish[];
}

export function selectableIds(row: SentRow) {
  const slices = row.lead.row.billStatus === "settled" ? row.left : row.slices;
  return row.state === "cancelled_charged" ? [] : slices.map((slice) => slice.row.lineId);
}

export function rowAwaitsPayment(row: SentRow): boolean {
  const dish = row.lead.row;
  return (
    row.state === "held" &&
    (dish.billStatus === "open" || dish.billStatus === "placed") &&
    dish.sentAt === undefined &&
    dish.kitchen === null
  );
}

/** A dish can be sent by itself while its group is held; its sent time outlasts the cancellation. */
const cancelledUnsent = (row: SentRow): boolean =>
  row.state === "cancelled_charged" && row.slices.every((slice) => slice.row.sentAt === undefined);

const sum = (values: readonly string[]) => sumDecimals(values.map((value) => decimal(value)));
export const sentPortionId = (slice: SentSlice): string =>
  `${slice.kind === "cancelled_charged"}:${slice.row.lineId}`;

export function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

function stateOf(slices: readonly SentSlice[], left: readonly SentSlice[]): SentRowState {
  if (slices[0]!.kind === "cancelled_charged") return "cancelled_charged";
  const first = left[0];
  if (first === undefined) return "served";
  if (first.kind === "held") return "held";
  const { row } = first;
  if (!row.released) return "held";
  if (row.readyAt !== null) return "ready";
  return row.firedAt === null && row.requestedAt !== null ? "at_the_pass" : "fired";
}

export function toRow(slices: SentSlice[]): SentRow {
  const left = slices.filter((slice) => slice.kind === "fired" || slice.kind === "held");
  return {
    slices,
    left,
    lead: left[0] ?? slices[0]!,
    id: sentPortionId(slices[0]!),
    state: stateOf(slices, left),
    quantity: trimQuantity(sum(slices.map((slice) => slice.quantity))),
    served: trimQuantity(
      sum(slices.filter((slice) => slice.kind === "served").map((slice) => slice.quantity)),
    ),
    amount: toScale(sum(slices.map((slice) => slice.amount)), MONEY_SCALE),
  };
}

interface PortionRow {
  key: SentRowPortionKey | null;
  slices: SentSlice[];
}

/** A line's served and unserved slices as one unit, its cancelled-but-charged part as another;
 * then units of identical one-portion lines joined. */
function portionRows(
  slices: readonly SentSlice[],
  portionKey: (slice: SentSlice) => SentRowPortionKey | null,
): PortionRow[] {
  const units = new Map<string, SentSlice[]>();
  for (const slice of slices) push(units, sentPortionId(slice), slice);
  const keyed = [...units.values()].map((unit) => ({
    key: unit.length === 1 ? portionKey(unit[0]!) : null,
    slices: unit,
  }));
  return portionGroups(
    keyed,
    (unit) => unit.key && sentRowId(unit.key),
    (unit) => unit.slices[0]!.row.lineNo,
  ).map((members) => ({
    key: members[0]!.key,
    slices: members.flatMap((member) => member.slices),
  }));
}

const byLine = (a: SentSlice, b: SentSlice) => a.row.lineNo - b.row.lineNo;

/**
 * Whether `slices`, portions with something left or all served, are still identical as they
 * stand, and `served` are served portions of the same dish.
 */
export function formsOneSentRow(
  slices: readonly SentSlice[],
  portionKey: (slice: SentSlice) => SentRowPortionKey | null,
  served: readonly SentSlice[] = [],
): boolean {
  const keys = slices.map(portionKey);
  const first = keys[0];
  if (
    keys.length > 1 &&
    keys.some((key) => key === null || first == null || sentRowId(key) !== sentRowId(first))
  )
    return false;
  if (served.length === 0) return true;
  const dishes = [...keys, ...served.map(portionKey)].map((key) => key?.dish);
  return dishes.every((dish) => dish !== undefined && dish === dishes[0]);
}

const byNumber = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);

/** Each row's place: something left before nothing left; among the rows with something left,
 * ready, then the other released rows, then held rows, which have no time to sort by. */
function rank(row: SentRow): number {
  const left = row.left[0]?.row;
  if (left === undefined) return 3;
  if (row.state === "held") return 2;
  return left.readyAt === null ? 1 : 0;
}

interface Place {
  rank: number;
  when: number;
}

function compareRows(
  a: SentRow,
  b: SentRow,
  readOrder: Map<CurrentOrderRow, number>,
  places: Map<SentRow, Place>,
): number {
  const aPlace = places.get(a)!;
  const bPlace = places.get(b)!;
  const order = aPlace.rank - bPlace.rank;
  if (order !== 0) return order;
  if (aPlace.rank === 3)
    return a.slices[0]!.row.lineNo - b.slices[0]!.row.lineNo || a.id.localeCompare(b.id);
  const aLeft = a.left[0]!.row;
  const bLeft = b.left[0]!.row;
  if (aPlace.rank === 2) return readOrder.get(aLeft)! - readOrder.get(bLeft)!;
  return byNumber(aPlace.when, bPlace.when) || aLeft.lineNo - bLeft.lineNo;
}

/** A section's rows in order, each row of served portions joined to the first row listed with
 * something left of the same dish. Joining moves no row: a row's place rests on what is left. */
function orderedRows(
  portions: readonly PortionRow[],
  readOrder: Map<CurrentOrderRow, number>,
): SentRow[] {
  const keys = new Map<SentRow, SentRowPortionKey | null>();
  const places = new Map<SentRow, Place>();
  for (const portion of portions) {
    const row = toRow([...portion.slices].sort(byLine));
    const left = row.left[0]?.row;
    keys.set(row, portion.key);
    places.set(row, {
      rank: rank(row),
      when: time(left?.readyAt ?? left?.requestedAt ?? left?.firedAt ?? null),
    });
  }
  const sorted = [...keys.keys()].sort((a, b) => compareRows(a, b, readOrder, places));
  const rows: SentRow[] = [];
  const hosts = new Map<string, number>();
  for (const row of sorted) {
    const key = keys.get(row);
    if (key == null) {
      rows.push(row);
      continue;
    }
    const host = key.progress === null ? hosts.get(key.dish) : undefined;
    if (host !== undefined) {
      rows[host] = toRow([...rows[host]!.slices, ...row.slices].sort(byLine));
      continue;
    }
    if (key.progress !== null && !hosts.has(key.dish)) hosts.set(key.dish, rows.length);
    rows.push(row);
  }
  return rows.flatMap((row) => {
    if (row.left.length === 0 || row.served === "0") return [row];
    const served = row.slices.filter((slice) => slice.kind === "served");
    const completed = toRow(served);
    return [
      { ...toRow(row.left), servedBeside: served },
      { ...completed, id: completed.id + ":served" },
    ];
  });
}

/**
 * The bill's sent dishes as the order screen lists them: one section per fire group in firing
 * order, then the rows sent outside any group. `portionKey` joins identical one-portion lines
 * into one row; without it each line is its own row.
 */
export function sentSections(
  current: CurrentOrders,
  billId: string,
  portionKey: (slice: SentSlice) => SentRowPortionKey | null = () => null,
  inSetMenu?: InSetMenu,
  takenOff: readonly TakenOffDish[] = [],
): SentSection[] {
  const panel = sentPanel(current, billId, inSetMenu);
  const groupOf = new Map<CurrentOrderRow, CurrentOrderGroup>();
  const readOrder = new Map<CurrentOrderRow, number>();
  for (const group of current.groups)
    for (const row of group.rows) {
      groupOf.set(row, group);
      readOrder.set(row, readOrder.size);
    }
  for (const row of current.ungrouped) readOrder.set(row, readOrder.size);
  const sliced = new Map<CurrentOrderGroup | null, SentSlice[]>();
  for (const slice of [...panel.served, ...panel.fired, ...panel.held.flatMap((g) => g.rows)])
    push(sliced, groupOf.get(slice.row) ?? null, slice);
  const lineRows = new Map([...readOrder.keys()].map((row) => [row.lineId, row]));
  const offIn = new Map<CurrentOrderGroup | null, TakenOffDish[]>();
  for (const dish of [...takenOff].sort((a, b) => a.lineNo - b.lineNo)) {
    const row = lineRows.get(dish.lineIds[0]!);
    push(offIn, (row && groupOf.get(row)) ?? null, dish);
  }
  const displayOrder = new Map<string, number>();
  for (const course of current.retainedCourses)
    if (!displayOrder.has(course.id)) displayOrder.set(course.id, course.displayOrder);
  const courseOrder = (id: string) => displayOrder.get(id) ?? -1;
  const ordered = [...current.groups].sort(byFiringOrder);
  const sections: SentSection[] = [];
  for (const group of [...ordered, null]) {
    const off = offIn.get(group);
    const slices = sliced.get(group) ?? [];
    if (slices.length === 0 && off === undefined) continue;
    const rows = orderedRows(portionRows(slices, portionKey), readOrder);
    const holding = group?.state === "held" && group.rows.some(waitsForFire);
    const companions = holding
      ? group.rows.filter((row) => row.workingOrderId !== billId && waitsForFire(row))
      : [];
    const courseIds = [
      ...new Set(
        [
          ...slices.map((slice) => slice.row),
          ...companions,
          ...(off ?? []).flatMap((dish) => lineRows.get(dish.lineIds[0]!) ?? []),
        ].map((row) => row.courseId),
      ),
    ]
      .filter((id) => id !== null)
      .sort((a, b) => courseOrder(a) - courseOrder(b));
    const waiting = rows.filter((row) => row.left.length > 0);
    let firedAt = group?.firedAt ?? null;
    if (group === null)
      for (const { row } of slices)
        if (row.firedAt !== null && (firedAt === null || time(row.firedAt) < time(firedAt)))
          firedAt = row.firedAt;
    sections.push({
      group,
      rows,
      companions,
      title: {
        courseIds,
        state: holding
          ? "held"
          : waiting.length > 0 && waiting.every((row) => row.state === "at_the_pass")
            ? "at_the_pass"
            : group?.state === "held" && rows.every(cancelledUnsent)
              ? null
              : "fired",
        firedAt,
      },
      ...(off && { takenOff: off }),
    });
  }
  return sections;
}
