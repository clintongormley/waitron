import {
  placedGroups,
  type SubmitGroup,
  type Decimal,
  MONEY_SCALE,
  decimal,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import { lineGross } from "./order-line.js";
import type { GroupRelease } from "../api/kitchen-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import { lineProductName } from "../widgets/product-name.js";
import { placeRelease, type Place } from "./draft-place.js";
import type { OrderLine } from "./working-order.js";

interface LayoutHeldGroup {
  id: string;
  state: "held" | "fired";
  position: number;
  displayNumber: number;
}
export interface LayoutGroup {
  key: string;
  kind: "fire" | "new" | "join";
  release: GroupRelease;
  slot: number | null;
  groupId: string | null;
  displayNumber: number | null;
  invalidTarget: boolean;
  sections: { course: TillCourse | null; indexes: number[] }[];
}
interface LayoutInput {
  lines: readonly OrderLine[];
  courses: readonly TillCourse[];
  groups: readonly LayoutHeldGroup[];
  locale: string;
}
export { sendAllGroups, type SubmitGroup } from "@waitron/shared";
export function draftLayout({ lines, courses, groups, locale }: LayoutInput): LayoutGroup[] {
  const ordered = placedGroups(lines, groups);
  const known = new Map(courses.map((course) => [course.id, course]));
  const courseIdOf = (line: OrderLine) => line.courseId ?? line.product.courseId ?? null;
  for (const line of lines) {
    if (line.course?.id === courseIdOf(line) && !known.has(line.course.id))
      known.set(line.course.id, line.course);
  }
  const collator = new Intl.Collator(locale);
  return ordered.map(({ key, place, indexes }) => {
    const byCourse = new Map<string | null, number[]>();
    for (const index of indexes) {
      const id = courseIdOf(lines[index]!);
      const courseId = id !== null && known.has(id) ? id : null;
      const bucket = byCourse.get(courseId) ?? [];
      bucket.push(index);
      byCourse.set(courseId, bucket);
    }
    const sections = [...byCourse]
      .map(([id, indexes]) => ({
        course: id === null ? null : known.get(id)!,
        indexes: [...indexes].sort(
          (a, b) =>
            collator.compare(
              lineProductName(lines[a]!.product),
              lineProductName(lines[b]!.product),
            ) || a - b,
        ),
      }))
      .sort((a, b) =>
        a.course === null
          ? b.course === null
            ? 0
            : -1
          : b.course === null
            ? 1
            : a.course.displayOrder - b.course.displayOrder ||
              a.course.id.localeCompare(b.course.id),
      );
    const targetId =
      place.kind === "join"
        ? place.groupId
        : place.kind === "new"
          ? (place.beforeGroupId ?? place.afterGroupId)
          : undefined;
    const target = groups.find((group) => group.id === targetId);
    return {
      key,
      kind: place.kind,
      release: placeRelease(place),
      slot: place.kind === "new" ? place.slot : null,
      groupId: place.kind === "join" ? place.groupId : null,
      displayNumber: place.kind === "join" ? (target?.displayNumber ?? null) : null,
      invalidTarget: targetId !== undefined && target?.state !== "held",
      sections,
    };
  });
}

export function courseMoveIndexes(group: LayoutGroup): number[] {
  return group.sections.flatMap(({ course, indexes }) =>
    group.kind === "fire" && course?.fireAnyTime ? [] : indexes,
  );
}

export function canMoveToGap(layout: readonly LayoutGroup[], from: number, next: number): boolean {
  const first = layout[0];
  const previous = layout[next - 1];
  return (
    next !== from &&
    next !== from + 1 &&
    !(next === 0 && first?.kind === "fire" && courseMoveIndexes(first).length === 0) &&
    !(previous?.kind === "join" && previous.invalidTarget)
  );
}

export function gapAnchor(
  lines: readonly OrderLine[],
  following?: LayoutGroup,
  previous?: LayoutGroup,
) {
  const next = following?.invalidTarget ? undefined : following;
  const group = next ?? (previous?.invalidTarget ? undefined : previous);
  if (group?.kind === "join")
    return next === undefined
      ? { afterGroupId: group.groupId! }
      : { beforeGroupId: group.groupId! };
  const place = group === undefined ? undefined : lines[group.sections[0]!.indexes[0]!]?.place;
  return place?.kind === "new"
    ? { beforeGroupId: place.beforeGroupId, afterGroupId: place.afterGroupId }
    : {};
}

/** Move a course by updating the given lines' places. */
export function moveDraftCourse(
  lines: readonly OrderLine[],
  layout: readonly LayoutGroup[],
  key: string,
  next: number,
): number | undefined {
  const from = layout.findIndex((group) => group.key === key);
  const moved = layout[from];
  if (
    moved === undefined ||
    moved.kind === "join" ||
    moved.invalidTarget ||
    !canMoveToGap(layout, from, next)
  )
    return;
  if (courseMoveIndexes(moved).length === 0) return;
  const front = layout[0]?.kind === "fire" ? layout[0] : undefined;
  const crossesFront = next === 0 && front !== undefined;
  const frontAnchor = gapAnchor(lines, layout[1]);
  const destination = crossesFront ? frontAnchor : gapAnchor(lines, layout[next], layout[next - 1]);
  const order = layout.filter((group) => group !== moved);
  order.splice(next > from ? next - 1 : next, 0, moved);
  let slot = 0;
  let movedSlot: number | undefined;
  for (const group of order) {
    if (group.kind === "join" || (group.kind === "fire" && group !== moved && !crossesFront))
      continue;
    const existing = lines[group.sections[0]!.indexes[0]!]!.place;
    const place: Place =
      group === moved || group.kind === "fire"
        ? {
            kind: "new",
            slot: ++slot,
            ...(group === moved ? destination : frontAnchor),
            releaseOverride: group.release,
          }
        : { ...existing, kind: "new", slot: ++slot };
    for (const index of courseMoveIndexes(group)) lines[index]!.place = { ...place };
    if (group === moved) movedSlot = slot;
  }
  return movedSlot;
}

export function fireGroups(
  lines: readonly OrderLine[],
  ticked: ReadonlySet<number>,
  sendable: (index: number) => boolean,
): SubmitGroup[] {
  const indexes = lines.flatMap((_, index) =>
    ticked.has(index) && sendable(index) ? [index] : [],
  );
  return indexes.length === 0 ? [] : [{ release: "fire", indexes }];
}

export function panelTotal(
  storedTotal: string,
  ownLines: readonly OrderLine[],
  placedPrice?: (line: OrderLine) => string | undefined,
): string {
  const drafts = ownLines.map((line) => draftLinePrice(line, placedPrice));
  return toScale(sumDecimals([decimal(storedTotal), ...drafts]), MONEY_SCALE);
}

export function draftLinePrice(
  line: OrderLine,
  placedPrice?: (line: OrderLine) => string | undefined,
): Decimal {
  if (line.setMenuId === undefined) return lineGross(line);
  const unitPrice = placedPrice?.(line) ?? draftSetMenuUnitPrice(line.product);
  return lineGross({ ...line, product: { ...line.product, unitPrice } });
}

export function draftSetMenuUnitPrice(product: OrderLine["product"]): string {
  const priceId = product.variantId ?? product.productId ?? product.id;
  return product.productPrices?.[priceId] ?? "0.00";
}
