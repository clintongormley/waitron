import type { TillCourse } from "../api/device-session-api.js";
import type { CurrentOrders, OrderGroup } from "../api/kitchen-api.js";
import {
  heldViews,
  lineCourseId,
  placeFirstOrder,
  placeFor,
  type DraftPlacement,
} from "./draft-place.js";
import type { DraftStore } from "./draft-sync.js";
import type { OrderLine } from "./working-order.js";

export function draftPlacementContext(
  lines: readonly OrderLine[],
  liveCourses: readonly TillCourse[],
  zoneId: string | undefined,
  currentOrders: CurrentOrders | null,
  groups: readonly OrderGroup[],
) {
  const courses = new Map([
    ...lines.flatMap((line) =>
      line.course === undefined ? [] : [[line.course.id, line.course] as const],
    ),
    ...(currentOrders?.retainedCourses ?? []).map((course) => [course.id, course] as const),
    ...liveCourses.map((course) => [course.id, course] as const),
  ]);
  return {
    zoneId: zoneId,
    courses: [...courses.values()],
    held: heldViews(currentOrders, groups),
  };
}

export function wireDraftPlacement(
  store: DraftStore,
  firstOrder: () => boolean,
  contextFor: (lines: readonly OrderLine[]) => ReturnType<typeof draftPlacementContext>,
  firstOrderPlacement: DraftPlacement,
): void {
  store.firstOrderPlacement = () => (firstOrder() ? firstOrderPlacement : undefined);
  store.placer = (courseId, exceptIndex) =>
    placeFor(courseId, {
      ...contextFor(store.lines),
      firstOrder: firstOrder(),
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
  firstOrder: boolean,
): void {
  if (!hasDestination) lines.push(...carried);
  else if (firstOrder) {
    const before = new Map(lines.map((line) => [line, lineCourseId(line)]));
    lines.push(...carried);
    placeFirstOrder(context, before, lines, carried);
  } else {
    for (const line of carried) {
      if (line.place?.kind !== "fire") {
        line.place = placeFor(lineCourseId(line), {
          ...context,
          firstOrder: false,
          placed: lines.map((row) => ({
            courseId: lineCourseId(row),
            place: row.place ?? { kind: "fire" },
          })),
        }).place;
      }
      lines.push(line);
    }
  }
}

export function replaceInvalidDraftPlaces(
  lines: readonly OrderLine[],
  liveCourses: readonly TillCourse[],
  zoneId: string | undefined,
  orders: CurrentOrders,
  groups: readonly OrderGroup[],
) {
  const held = heldViews(orders, groups);
  const heldIds = new Set(held.map((group) => group.id));
  const invalid = new Map<number, string>();
  for (const [index, line] of lines.entries()) {
    const place = line.place;
    const target =
      place?.kind === "join"
        ? place.groupId
        : place?.kind === "new"
          ? place.afterGroupId
          : undefined;
    if (target !== undefined && !heldIds.has(target)) invalid.set(index, target);
  }
  if (invalid.size === 0) return { invalid, replacements: new Map<number, OrderLine>() };
  const courses = new Map([
    ...lines.flatMap((line) =>
      line.course === undefined ? [] : [[line.course.id, line.course] as const],
    ),
    ...orders.retainedCourses.map((course) => [course.id, course] as const),
    ...liveCourses.map((course) => [course.id, course] as const),
  ]);
  const placed = lines.flatMap((line, index) =>
    invalid.has(index)
      ? []
      : [
          {
            courseId: line.courseId ?? line.product.courseId ?? null,
            place: line.place ?? { kind: "fire" as const },
          },
        ],
  );
  const replacements = new Map<number, OrderLine>();
  for (const index of invalid.keys()) {
    const line = lines[index]!;
    const courseId = line.courseId ?? line.product.courseId ?? null;
    const { place } = placeFor(courseId, {
      zoneId: zoneId,
      courses: [...courses.values()],
      held,
      firstOrder: false,
      placed,
    });
    replacements.set(index, { ...line, place });
    placed.push({ courseId, place });
  }
  return { invalid, replacements };
}
