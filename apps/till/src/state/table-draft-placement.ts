import type { TillCourse } from "../api/device-session-api.js";
import type { CurrentOrders, OrderGroup } from "../api/kitchen-api.js";
import { heldViews, lineCourseId, placeDraftLines, placeFor, type Place } from "./draft-place.js";
import type { DraftStore } from "./draft-sync.js";
import type { OrderLine } from "./working-order.js";

export function draftPlacementContext(
  lines: readonly OrderLine[],
  liveCourses: readonly TillCourse[],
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

export function wireDraftPlacement(
  store: DraftStore,
  contextFor: (lines: readonly OrderLine[]) => ReturnType<typeof draftPlacementContext>,
): void {
  store.draftPlacement = (before, lines) =>
    placeDraftLines(contextFor([...before.keys(), ...lines]), before, lines);
  store.placer = (courseId, exceptIndex) =>
    placeFor(courseId, {
      ...contextFor(store.lines),
      placed: store.lines.flatMap((line, index) =>
        index === exceptIndex
          ? []
          : [{ courseId: lineCourseId(line), place: line.place ?? { kind: "fire" as const } }],
      ),
    });
}

export function placeCarriedLines(
  lines: OrderLine[],
  carried: readonly OrderLine[],
  context: ReturnType<typeof draftPlacementContext>,
  hasDestination: boolean,
): void {
  const before = new Map(lines.map((line) => [line, lineCourseId(line)]));
  lines.push(...carried);
  if (hasDestination) placeDraftLines(context, before, lines, carried);
}

export function replaceInvalidDraftPlaces(
  lines: readonly OrderLine[],
  liveCourses: readonly TillCourse[],
  zoneId: string | undefined,
  orders: CurrentOrders,
  groups: readonly OrderGroup[],
) {
  const context = draftPlacementContext(lines, liveCourses, zoneId, orders, groups);
  const heldIds = new Set(context.held.map((group) => group.id));
  const positions = new Map(groups.map((group) => [group.id, group.position]));
  const invalid = new Map<number, string>();
  const placed = new Map<number, { courseId: string | null; place: Place }>();
  const replacements = new Map<number, OrderLine>();
  for (const [index, line] of lines.entries()) {
    const place = line.place ?? { kind: "fire" };
    const target =
      place.kind === "join"
        ? place.groupId
        : place.kind === "new"
          ? (place.beforeGroupId ?? place.afterGroupId)
          : undefined;
    if (target === undefined || heldIds.has(target)) {
      placed.set(index, { courseId: lineCourseId(line), place });
      continue;
    }
    invalid.set(index, target);
    if (place.kind !== "new" || place.releaseOverride === undefined) continue;
    const position = positions.get(target) ?? Infinity;
    const next = context.held.find((group) => group.position > position);
    const kept: Place = {
      kind: "new",
      slot: place.slot,
      releaseOverride: place.releaseOverride,
      ...(next === undefined ? {} : { beforeGroupId: next.id }),
    };
    replacements.set(index, { ...line, place: kept });
    placed.set(index, { courseId: lineCourseId(line), place: kept });
  }
  for (const index of invalid.keys()) {
    if (placed.has(index)) continue;
    const line = lines[index]!;
    const courseId = lineCourseId(line);
    const { place, shift } = placeFor(courseId, { ...context, placed: [...placed.values()] });
    if (shift !== undefined) {
      for (const [at, row] of placed) {
        if (row.place.kind !== "new" || row.place.slot < shift.from) continue;
        row.place = { ...row.place, slot: row.place.slot + 1 };
        replacements.set(at, { ...lines[at]!, place: row.place });
      }
    }
    replacements.set(index, { ...line, place });
    placed.set(index, { courseId, place });
  }
  return { invalid, replacements };
}
