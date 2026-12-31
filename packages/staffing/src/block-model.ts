// Browser-safe: the staffing grid edits a day's blocks through these, never in place.
import { compareNamedLabels } from "@waitron/shared";
import { blockSpan, minuteOfServiceDay, type StaffingBlock } from "./slots.js";

export const STEP_TIME = /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/;
const STEP_MINUTES = 15;
const DAY_MINUTES = 1440;
/** The server refuses a block whose start and end are the same clock time, so one never spans
 *  the whole business day. */
export const MAX_BLOCK_MINUTES = DAY_MINUTES - STEP_MINUTES;
/** `staffing_blocks_headcount_ck` (packages/workforce/src/schema/staffing/staffing.ts) holds the
 *  same bound. */
export const MAX_HEADCOUNT = 50;

/** Only a first edit of inherited hours trims the season to the date’s changeover. */
export function copyBlocks(day: readonly StaffingBlock[], cutover?: string): StaffingBlock[];
export function copyBlocks(day: readonly StaffingBlock[] | null): StaffingBlock[] | null;
export function copyBlocks(
  day: readonly StaffingBlock[] | null,
  cutover?: string,
): StaffingBlock[] | null {
  if (day === null) return null;
  if (cutover === undefined) return day.map((b) => ({ ...b }));
  return day.flatMap((block) => {
    const { start, end } = resizeSpan(block, cutover);
    if (start >= end) return [];
    const trimmed = { ...block, endsAt: clockAt(end, cutover) };
    const kept = end - start;
    const removed = minuteOfServiceDay(block.endsAt, block.startsAt) - kept;
    if (trimmed.setupMinutes !== undefined)
      trimmed.setupMinutes = Math.min(kept, trimmed.setupMinutes);
    if (trimmed.cleanupMinutes !== undefined)
      trimmed.cleanupMinutes = Math.max(0, trimmed.cleanupMinutes - removed);
    return [trimmed];
  });
}

export function sameBlock(a: StaffingBlock | undefined, b: StaffingBlock | undefined): boolean {
  return (
    a !== undefined &&
    b !== undefined &&
    a.staffRoleId === b.staffRoleId &&
    a.headcount === b.headcount &&
    a.startsAt === b.startsAt &&
    a.endsAt === b.endsAt &&
    a.setupMinutes === b.setupMinutes &&
    a.setupNote === b.setupNote &&
    a.cleanupMinutes === b.cleanupMinutes &&
    a.cleanupNote === b.cleanupNote
  );
}

/** A null day, which follows the season, equals only another null day; a missing day is empty. */
export function sameBlocks(
  a: readonly StaffingBlock[] | null | undefined,
  b: readonly StaffingBlock[] | null | undefined,
): boolean {
  if (a === null || b === null) return a === b;
  const [x, y] = [a ?? [], b ?? []];
  return x.length === y.length && x.every((block, i) => sameBlock(block, y[i]));
}

/** The clock time `minute` minutes after the changeover. */
export function clockAt(minute: number, cutover: string): string {
  const total =
    (Number(cutover.slice(0, 2)) * 60 + Number(cutover.slice(3, 5)) + minute) % DAY_MINUTES;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function lastStep(cutover: string): number {
  const first = (STEP_MINUTES - (Number(cutover.slice(3, 5)) % STEP_MINUTES)) % STEP_MINUTES;
  return first + Math.floor((DAY_MINUTES - first) / STEP_MINUTES) * STEP_MINUTES;
}

/** A block's span as a resize reads it. A block saved before a changeover change can cross the
 *  new changeover; it ends at the day's last quarter hour. */
export function resizeSpan(block: StaffingBlock, cutover: string): { start: number; end: number } {
  const s = blockSpan(block, cutover);
  return s.end > s.start ? s : { start: s.start, end: lastStep(cutover) };
}

export function initialHours(
  cutover: string,
  guides: readonly Pick<StaffingBlock, "startsAt" | "endsAt">[],
  minute?: number,
) {
  const last = lastStep(cutover);
  const first = last % STEP_MINUTES;
  const floor = (value: number) =>
    first + Math.floor((value - first) / STEP_MINUTES) * STEP_MINUTES;
  const hours = (start: number, end: number) => ({
    startsAt: clockAt(start, cutover),
    endsAt: clockAt(end, cutover),
  });
  if (minute !== undefined) {
    const start = Math.max(first, Math.min(floor(minute), last - STEP_MINUTES));
    return hours(start, start + STEP_MINUTES);
  }
  const spans = guides.map((guide) => blockSpan(guide, cutover)).sort((a, b) => a.start - b.start);
  for (const { start, end } of spans) {
    const from = first + Math.ceil((start - first) / STEP_MINUTES) * STEP_MINUTES;
    const to = floor(end);
    if (from < to) return hours(from, Math.min(to, from + MAX_BLOCK_MINUTES));
  }
  return hours(first, first + STEP_MINUTES);
}

export function addBlock(day: readonly StaffingBlock[], block: StaffingBlock): StaffingBlock[] {
  return [...copyBlocks(day), { ...block }];
}

/** Moves one edge to `time`, held inside the business day, at least one quarter hour from the
 *  other edge and at most `MAX_BLOCK_MINUTES` from it. An end at the changeover is the day's last
 *  quarter hour. A kept block starting on the day's last quarter hour has no room for its end, so
 *  its start moves back one quarter hour instead. */
export function resizeBlock(
  day: readonly StaffingBlock[],
  index: number,
  edge: "start" | "end",
  time: string,
  cutover: string,
): StaffingBlock[] {
  const blocks = copyBlocks(day);
  const target = blocks[index];
  if (target === undefined) return blocks;
  const { start, end } = resizeSpan(target, cutover);
  const minute = minuteOfServiceDay(time, cutover);
  const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
  const [from, to] =
    edge === "start"
      ? [clamp(minute, end - MAX_BLOCK_MINUTES, end - STEP_MINUTES), end]
      : [
          start,
          clamp(
            minute || DAY_MINUTES,
            start + STEP_MINUTES,
            Math.min(start + MAX_BLOCK_MINUTES, lastStep(cutover)),
          ),
        ];
  if (to - from < (target.setupMinutes ?? 0) + (target.cleanupMinutes ?? 0)) return blocks;
  target.startsAt = clockAt(Math.min(from, to - STEP_MINUTES), cutover);
  target.endsAt = clockAt(to, cutover);
  return blocks;
}

export function changeBlock(
  day: readonly StaffingBlock[],
  index: number,
  change: Partial<Pick<StaffingBlock, "staffRoleId" | "headcount">>,
): StaffingBlock[] {
  return day.map((b, at) => (at === index ? { ...b, ...change } : { ...b }));
}

export function deleteBlock(day: readonly StaffingBlock[], index: number): StaffingBlock[] {
  return copyBlocks(day.filter((_, at) => at !== index));
}

export function moveBlock(
  source: readonly StaffingBlock[],
  index: number,
  destination: readonly StaffingBlock[],
  block: StaffingBlock,
) {
  return { source: deleteBlock(source, index), destination: addBlock(destination, block) };
}

/** A null day follows the season, and is copied as null; a day `days` lacks is copied as []. */
export function copyDay<K>(
  days: ReadonlyMap<K, readonly StaffingBlock[] | null>,
  from: K,
  to: readonly K[],
): Map<K, StaffingBlock[] | null> {
  const copied = new Map([...days].map(([key, day]) => [key, copyBlocks(day)]));
  const source = days.get(from) ?? (days.has(from) ? null : []);
  for (const key of to) copied.set(key, copyBlocks(source));
  return copied;
}

/** Side-by-side layout: each block's lane and the lane count of its overlap group. Lanes fill by
 *  start, the longer of two that start together first; blocks that only touch do not overlap. */
export function lanesWithinRole(
  day: readonly StaffingBlock[],
  cutover: string,
): { lane: number; lanes: number }[] {
  const order = day
    .map((block, index) => ({ index, ...resizeSpan(block, cutover) }))
    .sort((a, b) => a.start - b.start || b.end - a.end || a.index - b.index);
  const layout: { lane: number; lanes: number }[] = day.map(() => ({ lane: 0, lanes: 1 }));
  let group: { index: number; lane: number }[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;
  const close = () => {
    for (const { index, lane } of group) layout[index] = { lane, lanes: laneEnds.length };
    group = [];
    laneEnds = [];
  };
  for (const item of order) {
    if (item.start >= groupEnd) close();
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= item.start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.end;
    group.push({ index: item.index, lane });
    groupEnd = Math.max(groupEnd, item.end);
  }
  close();
  return layout;
}

/** Each role keeps its own lanes from the first block to the last. */
export function laneLayout(
  day: readonly StaffingBlock[],
  cutover: string,
  roles: readonly { id: string; name: string }[] = [],
): { lane: number; lanes: number }[] {
  const roleNames = new Map(roles.map(({ id, name }) => [id, name]));
  const byRole = new Map<string, number[]>();
  for (const [index, { staffRoleId }] of day.entries()) {
    const group = byRole.get(staffRoleId);
    if (group === undefined) byRole.set(staffRoleId, [index]);
    else group.push(index);
  }
  const names = [...byRole.keys()].map((id) => ({ id, name: roleNames.get(id) ?? "" }));
  const positions = day.map(() => 0);
  let lanes = 0;
  for (const { id } of names.sort(compareNamedLabels)) {
    const group = byRole.get(id)!;
    const places = lanesWithinRole(
      group.map((index) => day[index]!),
      cutover,
    );
    let width = 0;
    for (const [index, place] of places.entries()) {
      positions[group[index]!] = lanes + place.lane;
      width = Math.max(width, place.lanes);
    }
    lanes += width;
  }
  return positions.map((lane) => ({ lane, lanes }));
}

/** Not `resizeSpan`: a range crossing the changeover is drawn to it, as `slotsForDay` counts it, so a
 *  block kept on the day's last quarter hour still shows. */
export function drawnSpan(
  range: Pick<StaffingBlock, "startsAt" | "endsAt">,
  cutover: string,
): { start: number; end: number } {
  const { start, end } = blockSpan(range, cutover);
  return end > start ? { start, end } : { start, end: DAY_MINUTES };
}
