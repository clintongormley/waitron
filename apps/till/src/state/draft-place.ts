import type { CurrentOrders, OrderGroup } from "../api/kitchen-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { OrderLine } from "./working-order.js";

export type Place =
  | { kind: "fire" }
  | { kind: "new"; slot: number; afterGroupId?: string }
  | { kind: "join"; groupId: string };

type GroupPlace = Exclude<Place, { kind: "fire" }>;

export interface HeldGroupView {
  id: string;
  position: number;
  courseIds: ReadonlySet<string>;
}

export type DraftPlacement = (
  before: ReadonlyMap<OrderLine, string | null>,
  after: readonly OrderLine[],
) => void;

export interface PlaceContext {
  courses: readonly TillCourse[];
  zoneId?: string;
  held: readonly HeldGroupView[];
  firstOrder: boolean;
  placed: readonly { courseId: string | null; place: Place }[];
}

export function placeFor(
  courseId: string | null,
  ctx: PlaceContext,
): { place: Place; shift?: { from: number } } {
  const course = ctx.courses.find((candidate) => candidate.id === courseId);
  if (courseId === null || course === undefined || course.fireNowZoneIds.includes(ctx.zoneId ?? ""))
    return { place: { kind: "fire" } };

  if (
    ctx.firstOrder &&
    course.displayOrder <=
      earliestRank(
        ctx.courses,
        ctx.placed.map((row) => row.courseId),
      )
  )
    return { place: { kind: "fire" } };

  return placeAmongGroups(courseId, ctx);
}

function placeAmongGroups(courseId: string | null, ctx: PlaceContext): ReturnType<typeof placeFor> {
  const slots = new Map<number, Extract<Place, { kind: "new" }>>();
  for (const { place } of ctx.placed) {
    if (place.kind === "new" && !slots.has(place.slot)) slots.set(place.slot, place);
  }
  const newPlaces = [...slots.values()].sort((a, b) => a.slot - b.slot);
  const held = [...ctx.held].sort((a, b) => a.position - b.position);
  const heldIds = new Set(held.map((group) => group.id));
  const firingOrder: GroupPlace[] = held.flatMap((group): GroupPlace[] => [
    { kind: "join", groupId: group.id },
    ...newPlaces.filter((place) => place.afterGroupId === group.id),
  ]);
  firingOrder.push(...newPlaces.filter((place) => !heldIds.has(place.afterGroupId ?? "")));

  for (const place of firingOrder) {
    const hasCourse =
      place.kind === "join"
        ? (courseId !== null &&
            held.find((group) => group.id === place.groupId)!.courseIds.has(courseId)) ||
          ctx.placed.some(
            (line) =>
              line.courseId === courseId &&
              line.place.kind === "join" &&
              line.place.groupId === place.groupId,
          )
        : ctx.placed.some(
            (line) =>
              line.courseId === courseId &&
              line.place.kind === "new" &&
              line.place.slot === place.slot,
          );
    if (hasCourse) return { place: { ...place } };
  }

  if (!ctx.firstOrder) {
    const course = ctx.courses.find((candidate) => candidate.id === courseId);
    const laterThanHeld =
      course !== undefined &&
      held.length > 0 &&
      held.every((group) =>
        [...group.courseIds].every((id) => {
          const previous = ctx.courses.find((candidate) => candidate.id === id);
          return previous !== undefined && course.displayOrder > previous.displayOrder;
        }),
      );
    return laterThanHeld
      ? { place: { kind: "new", slot: (newPlaces.at(-1)?.slot ?? 0) + 1 } }
      : { place: { kind: "fire" } };
  }
  const rank = (id: string | null) =>
    ctx.courses.find((candidate) => candidate.id === id)?.displayOrder ?? Number.MAX_SAFE_INTEGER;
  const before = newPlaces.find((place) => {
    const first = ctx.placed.find(
      (line) => line.place.kind === "new" && line.place.slot === place.slot,
    )!;
    return rank(first.courseId) > rank(courseId);
  });
  return before === undefined
    ? { place: { kind: "new", slot: (newPlaces.at(-1)?.slot ?? 0) + 1 } }
    : { place: { kind: "new", slot: before.slot }, shift: { from: before.slot } };
}

/** Whether two places send a line to the same group; no place means Fire now. */
export function samePlace(a: Place | undefined, b: Place | undefined): boolean {
  const left = a ?? { kind: "fire" };
  const right = b ?? { kind: "fire" };
  if (left.kind === "new" && right.kind === "new")
    return left.slot === right.slot && left.afterGroupId === right.afterGroupId;
  if (left.kind === "join" && right.kind === "join") return left.groupId === right.groupId;
  return left.kind === "fire" && right.kind === "fire";
}

export function lineCourseId(line: OrderLine): string | null {
  return line.courseId ?? line.product.courseId ?? null;
}

function earliestRank(courses: readonly TillCourse[], ids: Iterable<string | null>): number {
  let earliest = Infinity;
  for (const id of ids)
    earliest = Math.min(
      earliest,
      courses.find((course) => course.id === id)?.displayOrder ?? Infinity,
    );
  return earliest;
}

export function placeFirstOrder(
  ctx: Omit<PlaceContext, "firstOrder" | "placed" | "held">,
  before: ReadonlyMap<OrderLine, string | null>,
  lines: readonly OrderLine[],
  carried: readonly OrderLine[] = [],
): void {
  const oldRank = earliestRank(ctx.courses, before.values());
  const newRank = earliestRank(ctx.courses, lines.map(lineCourseId));
  const carriedRank = earliestRank(ctx.courses, carried.map(lineCourseId));
  const carriedLines = new Set(carried);
  const fires = (id: string | null, earliest: number) => {
    const course = ctx.courses.find((candidate) => candidate.id === id);
    return (
      course === undefined ||
      course.fireNowZoneIds.includes(ctx.zoneId ?? "") ||
      course.displayOrder <= earliest
    );
  };
  const placed = lines.map((line) => {
    const courseId = lineCourseId(line);
    const place = line.place ?? { kind: "fire" as const };
    const oldId = before.get(line);
    const oldFire = fires(oldId ?? null, oldRank);
    const carried = carriedLines.has(line);
    const sourceFires = carried && fires(courseId, carriedRank);
    // A carried held dish needs a slot in the destination, even if the waiter chose Hold by hand.
    const manualHold = sourceFires && place.kind === "new";
    // Another dish's edit only moves lines still at their previous default.
    const recheck = carried
      ? place.kind !== "fire" || sourceFires
      : oldId !== courseId ||
        (place.kind === (oldFire ? "fire" : "new") && oldFire !== fires(courseId, newRank));
    return {
      line,
      courseId,
      place: recheck ? { kind: "fire" as const } : place,
      recheck,
      manualHold,
    };
  });
  const placementContext = { ...ctx, held: [], firstOrder: true, placed };
  for (const row of placed) {
    if (!row.recheck) continue;
    const { place, shift } = row.manualHold
      ? placeAmongGroups(row.courseId, placementContext)
      : placeFor(row.courseId, placementContext);
    if (shift !== undefined) {
      for (const other of placed)
        if (other.place.kind === "new" && other.place.slot >= shift.from)
          other.line.place = other.place = { ...other.place, slot: other.place.slot + 1 };
    }
    row.line.place = row.place = place;
  }
}

export function heldViews(
  current: CurrentOrders | null,
  groups: readonly OrderGroup[],
): HeldGroupView[] {
  return groups
    .filter((group) => group.state === "held")
    .sort((a, b) => a.position - b.position)
    .map((group) => ({
      id: group.id,
      position: group.position,
      courseIds: new Set([
        ...group.courseIds,
        ...(current?.groups.find((entry) => entry.id === group.id)?.rows ?? []).flatMap((row) =>
          row.courseId === null ? [] : [row.courseId],
        ),
      ]),
    }));
}
