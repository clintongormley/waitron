import { addDecimal, compareDecimal, decimal } from "./money.js";

type GroupRelease = "fire" | "hold";

interface PlacementCourse {
  name: string;
  id: string;
  displayOrder: number;
  fireAnyTime?: boolean;
  fireNowZoneIds: readonly string[];
}

interface OrderLine {
  courseId?: string | null;
  product: { courseId?: string | null };
  place?: Place;
}

interface CurrentOrderRow {
  courseId: string | null;
  quantity: string;
  servedQuantity: string;
  cancelledQuantity?: string | null;
}

interface CurrentOrders {
  retainedCourses: readonly PlacementCourse[];
  ungrouped: readonly CurrentOrderRow[];
  groups: readonly { id: string; rows: readonly CurrentOrderRow[] }[];
}

interface OrderGroup {
  id: string;
  state: "held" | "fired";
  position: number;
  courseIds: readonly string[];
}

export type Place =
  | { kind: "fire" }
  | {
      kind: "new";
      slot: number;
      afterGroupId?: string;
      beforeGroupId?: string;
      releaseOverride?: GroupRelease;
    }
  | { kind: "join"; groupId: string };

type GroupPlace = Exclude<Place, { kind: "fire" }>;

export function placeRelease(place: Place): GroupRelease {
  return place.kind === "new"
    ? (place.releaseOverride ?? "hold")
    : place.kind === "fire"
      ? "fire"
      : "hold";
}

export function draftGroupKey(place: Place): string {
  if (place.kind === "fire") return "fire";
  return place.kind === "new" ? `new:${place.slot}` : `join:${place.groupId}`;
}

export function heldOrder(
  slots: readonly Extract<Place, { kind: "new" }>[],
  held: readonly { id: string; position: number }[],
): GroupPlace[] {
  const orderedSlots = [...slots].sort((a, b) => a.slot - b.slot);
  const anchors = new Set(held.map(({ id }) => id));
  return [...held]
    .sort((a, b) => a.position - b.position)
    .flatMap<GroupPlace>(({ id }) => [
      ...orderedSlots.filter((place) => place.beforeGroupId === id),
      { kind: "join", groupId: id },
      ...orderedSlots.filter((place) => place.afterGroupId === id),
    ])
    .concat(
      orderedSlots.filter((place) => !anchors.has(place.beforeGroupId ?? place.afterGroupId ?? "")),
    );
}

export interface HeldGroupView {
  id: string;
  position: number;
  courseIds: ReadonlySet<string>;
}

export interface PlaceContext {
  courses: readonly PlacementCourse[];
  zoneId?: string;
  held: readonly HeldGroupView[];
  sent: readonly CurrentOrderRow[] | null;
  placed: readonly { courseId: string | null; place: Place }[];
}

function rank(courses: readonly PlacementCourse[], id: string | null): number {
  return courses.find((course) => course.id === id)?.displayOrder ?? Infinity;
}

function waitingRank(courses: readonly PlacementCourse[], id: string | null): number {
  const course = courses.find((candidate) => candidate.id === id);
  return course === undefined || course.fireAnyTime ? Infinity : course.displayOrder;
}

function sendsNow(course: PlacementCourse, zoneId = ""): boolean {
  return course.fireAnyTime || course.fireNowZoneIds.includes(zoneId);
}

function courseWaits(course: PlacementCourse, ctx: PlaceContext): boolean {
  const earlier = (id: string | null) => waitingRank(ctx.courses, id) < course.displayOrder;
  return (
    ctx.sent === null ||
    ctx.placed.some((row) => earlier(row.courseId)) ||
    ctx.sent.some(
      (row) =>
        earlier(row.courseId) &&
        compareDecimal(
          addDecimal(decimal(row.servedQuantity), decimal(row.cancelledQuantity ?? "0")),
          decimal(row.quantity),
        ) < 0,
    )
  );
}

export function placeFor(
  courseId: string | null,
  ctx: PlaceContext,
): { place: Place; shift?: { from: number } } {
  const course = ctx.courses.find((candidate) => candidate.id === courseId);
  if (course === undefined || sendsNow(course, ctx.zoneId)) return { place: { kind: "fire" } };
  return placeAmongGroups(course.id, ctx, courseWaits(course, ctx), true);
}

function placeAmongGroups(
  courseId: string | null,
  ctx: PlaceContext,
  hold: boolean,
  joinImmediate = false,
): ReturnType<typeof placeFor> {
  const groups = new Map<string, { place: GroupPlace; courseIds: Set<string | null> }>();
  for (const { id, courseIds } of ctx.held) {
    const place = { kind: "join", groupId: id } as const;
    groups.set(draftGroupKey(place), { place, courseIds: new Set(courseIds) });
  }
  for (const { courseId: id, place } of ctx.placed) {
    if (place.kind === "fire") continue;
    const key = draftGroupKey(place);
    const group = groups.get(key) ?? { place, courseIds: new Set<string | null>() };
    group.courseIds.add(id);
    groups.set(key, group);
  }
  const newPlaces = [...groups.values()].flatMap(({ place }) =>
    place.kind === "new" ? [place] : [],
  );
  const firingOrder = heldOrder(newPlaces, ctx.held);

  const matchesCourse = (place: GroupPlace) =>
    groups.get(draftGroupKey(place))!.courseIds.has(courseId);
  const matches =
    firingOrder.find((place) => placeRelease(place) === "hold" && matchesCourse(place)) ??
    (joinImmediate ? firingOrder.find(matchesCourse) : undefined);
  if (matches !== undefined) return { place: { ...matches } };
  if (!hold) return { place: { kind: "fire" } };

  const courseRank = rank(ctx.courses, courseId);
  const laterIndex = firingOrder.findIndex((place) => {
    const { courseIds } = groups.get(draftGroupKey(place))!;
    return [...courseIds].some((id) => {
      const existingRank = rank(ctx.courses, id);
      return existingRank > courseRank && (place.kind === "new" || Number.isFinite(existingRank));
    });
  });
  const later = firingOrder[laterIndex];
  if (later?.kind === "new") {
    const position = { ...later };
    delete position.releaseOverride;
    return { place: position, shift: { from: later.slot } };
  }
  const nextSlot =
    later === undefined
      ? undefined
      : firingOrder.slice(laterIndex + 1).find((place) => place.kind === "new")?.slot;
  return {
    place: {
      kind: "new",
      slot: nextSlot ?? Math.max(0, ...newPlaces.map(({ slot }) => slot)) + 1,
      ...(later === undefined ? {} : { beforeGroupId: later.groupId }),
    },
    ...(nextSlot === undefined ? {} : { shift: { from: nextSlot } }),
  };
}

/** Whether two places send a line to the same group; no place means Fire now. */
export function samePlace(a: Place | undefined, b: Place | undefined): boolean {
  const left = a ?? { kind: "fire" };
  const right = b ?? { kind: "fire" };
  if (left.kind === "new" && right.kind === "new")
    return (
      left.slot === right.slot &&
      left.afterGroupId === right.afterGroupId &&
      left.beforeGroupId === right.beforeGroupId
    );
  if (left.kind === "join" && right.kind === "join") return left.groupId === right.groupId;
  return left.kind === "fire" && right.kind === "fire";
}

export function lineCourseId(line: OrderLine): string | null {
  return line.courseId ?? line.product.courseId ?? null;
}

export function placeDraftLines(
  ctx: Omit<PlaceContext, "placed">,
  before: ReadonlyMap<OrderLine, string | null>,
  lines: readonly OrderLine[],
  carried: readonly OrderLine[] = [],
): void {
  const earlier = (ids: Iterable<string | null>) =>
    [...ids].reduce((first, id) => Math.min(first, waitingRank(ctx.courses, id)), Infinity);
  const oldRank = earlier(before.values());
  const newRank = earlier(lines.map(lineCourseId));
  const carriedRank = earlier(carried.map(lineCourseId));
  const carriedLines = new Set(carried);
  const placed = lines.map((line) => {
    const courseId = lineCourseId(line);
    const place = line.place ?? { kind: "fire" as const };
    const course = ctx.courses.find((candidate) => candidate.id === courseId);
    const isHeldCourse = course !== undefined && !sendsNow(course, ctx.zoneId);
    const isCarried = carriedLines.has(line);
    const sourceFires = isCarried && (!isHeldCourse || course.displayOrder <= carriedRank);
    const manualHold = sourceFires && place.kind === "new";
    const newEarlier =
      course !== undefined && newRank < course.displayOrder && course.displayOrder <= oldRank;
    // Adding an earlier dish can only move lines that still send now by default.
    const recheck = isCarried
      ? place.kind !== "fire" || sourceFires
      : before.get(line) !== courseId ||
        (isHeldCourse &&
          newEarlier &&
          place.kind === "fire" &&
          !courseWaits(course, { ...ctx, placed: [] }));
    return {
      line,
      courseId,
      place: recheck ? { kind: "fire" as const } : place,
      recheck,
      manualHold,
    };
  });
  const context = { ...ctx, placed };
  for (const row of placed) {
    if (!row.recheck) continue;
    const { place, shift } = row.manualHold
      ? placeAmongGroups(row.courseId, context, true)
      : placeFor(row.courseId, context);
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

export function draftPlacementContext(
  lines: readonly { course?: PlacementCourse }[],
  liveCourses: readonly PlacementCourse[],
  zoneId: string | undefined,
  currentOrders: CurrentOrders | null,
  groups: readonly OrderGroup[],
  knownEmpty = false,
) {
  const courses = new Map([
    ...lines.flatMap((line) =>
      line.course === undefined ? [] : [[line.course.id, line.course] as const],
    ),
    ...(currentOrders?.retainedCourses ?? []).map((course) => [course.id, course] as const),
    ...liveCourses.map((course) => [course.id, course] as const),
  ]);
  return {
    zoneId,
    courses: [...courses.values()],
    held: heldViews(currentOrders, groups),
    sent: knownEmpty
      ? []
      : currentOrders === null
        ? null
        : [...currentOrders.ungrouped, ...currentOrders.groups.flatMap((group) => group.rows)],
  };
}

type LayoutHeldGroup = Pick<OrderGroup, "id" | "state" | "position">;
export interface SubmitGroup {
  release: GroupRelease;
  indexes: number[];
  joinGroupId?: string;
  afterGroupId?: string;
  beforeGroupId?: string;
}

interface PlacedGroup {
  key: string;
  place: Place;
  indexes: number[];
}
export function placedGroups(
  lines: readonly OrderLine[],
  held: readonly LayoutHeldGroup[],
): PlacedGroup[] {
  const parts = new Map<string, PlacedGroup>();
  lines.forEach((line, index) => {
    const place = line.place ?? { kind: "fire" };
    const key = draftGroupKey(place);
    const group = parts.get(key) ?? { key, place, indexes: [] };
    group.indexes.push(index);
    parts.set(key, group);
  });
  const slots = [...parts.values()].flatMap(({ place }) => (place.kind === "new" ? [place] : []));
  const active = held.filter(({ state }) => state === "held");
  const ordered = [{ kind: "fire" } as const, ...heldOrder(slots, active)].flatMap((place) => {
    const key = draftGroupKey(place);
    const part = parts.get(key);
    parts.delete(key);
    return part === undefined ? [] : [part];
  });
  const position = (place: Place) =>
    place.kind === "join"
      ? (held.find(({ id }) => id === place.groupId)?.position ?? Infinity)
      : Infinity;
  return ordered.concat(
    [...parts.values()].sort(
      (a, b) => position(a.place) - position(b.place) || a.key.localeCompare(b.key),
    ),
  );
}

export function sendAllGroups(
  lines: readonly OrderLine[],
  held: readonly LayoutHeldGroup[],
  sendable: (index: number) => boolean,
): SubmitGroup[] {
  const immediate: number[] = [];
  const waiting = placedGroups(lines, held).flatMap(({ place, indexes }) => {
    const accepted = indexes.filter(sendable);
    if (accepted.length === 0) return [];
    if (placeRelease(place) === "fire") {
      immediate.push(...accepted);
      return [];
    }
    return [
      {
        release: "hold" as const,
        indexes: accepted,
        ...(place.kind === "join" ? { joinGroupId: place.groupId } : {}),
        ...(place.kind === "new" && place.afterGroupId !== undefined
          ? { afterGroupId: place.afterGroupId }
          : {}),
        ...(place.kind === "new" && place.beforeGroupId !== undefined
          ? { beforeGroupId: place.beforeGroupId }
          : {}),
      },
    ];
  });
  return immediate.length === 0 ? waiting : [{ release: "fire", indexes: immediate }, ...waiting];
}
