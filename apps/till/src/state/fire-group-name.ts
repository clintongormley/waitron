import type { TillCourse } from "../api/device-session-api.js";
import type { CurrentOrders } from "../api/kitchen-api.js";
import { fill, t } from "../i18n/t.js";
import { courseNamesText, groupName, groupNumberText } from "../widgets/group-name.js";
import type { LayoutGroup } from "./draft-layout.js";
import { newOrderItems } from "./new-order-count.js";
import type { OrderLine } from "./working-order.js";

export interface HeldGroupLabel {
  id: string;
  displayNumber: number | null;
  numberPartyLabel?: string;
  courseIds: readonly string[];
}

export interface JoinedGroupName {
  /** "Mains", "Mains · 2" or "Group 3": the group itself, as its held heading names it. */
  group: string;
  /** "Joins Mains". */
  name: string;
  /** Its known courses' names, none when `name` gives its number instead. */
  courses: readonly string[];
  /** " · 2" after the courses of the second of several groups they would not tell apart. */
  place: string;
}

export interface KnownCourses {
  courses: readonly TillCourse[];
  currentOrders: CurrentOrders | null;
}

export interface FireGroupName {
  name: string;
  mark: "now" | "held";
  markLabel: string;
}

function coursesName(group: LayoutGroup, lines: readonly OrderLine[]): string {
  const counted = group.sections.map((section) => ({
    name: section.course?.name ?? t("table.course_none"),
    none: section.course === null,
    items: newOrderItems(section.indexes.map((index) => lines[index]!)),
  }));
  // Sections arrive in course order, so the first of the largest is the earliest of a tie; a
  // course still beats No course in a tie, though No course sorts first.
  const biggest = counted.reduce((best, each) =>
    each.items > best.items || (each.items === best.items && best.none) ? each : best,
  );
  return [biggest, ...counted.filter((each) => each !== biggest)]
    .map((each) => each.name)
    .join(" + ");
}

/** The names of the known courses among `ids`, in course order. */
const knownCourseNames = (ids: readonly string[], courses: readonly TillCourse[]): string[] =>
  ids
    .flatMap((id) => courses.find((course) => course.id === id) ?? [])
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((course) => course.name);

/** What each held group, given in firing order, and joining it are called, by group id: its
 * courses, in course order, or its number when none of them is known. */
export function joinedGroupNames(
  held: readonly HeldGroupLabel[],
  courses: readonly TillCourse[],
): Map<string, JoinedGroupName> {
  const named = held.map((group) => {
    const known = knownCourseNames(group.courseIds, courses);
    return { group, known, text: courseNamesText(known) };
  });
  return new Map(
    named.map(({ group, known, text }) => {
      const alike = named.filter((other) => other.text === text);
      const place =
        alike.length === 1 ? "" : ` · ${alike.findIndex((other) => other.group === group) + 1}`;
      return [
        group.id,
        known.length === 0
          ? {
              group: groupName(group),
              name: joinsNumber(groupNumberText(group)),
              courses: [],
              place: "",
            }
          : {
              group: text + place,
              name: fill(t("table.draft_joins_courses"), { courses: text + place }),
              courses: known,
              place,
            },
      ];
    }),
  );
}

/** {@link joinedGroupNames}, knowing also the deleted courses the party's sent dishes keep. */
export const partyGroupNames = (
  held: readonly HeldGroupLabel[],
  { courses, currentOrders }: KnownCourses,
): Map<string, JoinedGroupName> =>
  joinedGroupNames(held, [...(currentOrders?.retainedCourses ?? []), ...courses]);

/** Each held group's own name from {@link partyGroupNames}, by its id. */
export const heldGroupNames = (...party: Parameters<typeof partyGroupNames>): Map<string, string> =>
  new Map([...partyGroupNames(...party)].map(([id, { group }]) => [id, group]));

/** The courses of groups no longer held, each named once, then the number of each group none of
 * whose courses is known. */
export function goneGroupsText(
  groups: readonly HeldGroupLabel[],
  courses: readonly TillCourse[],
): string {
  const names = knownCourseNames(
    groups.flatMap(({ courseIds }) => courseIds),
    courses,
  );
  const unnamed = groups.filter(
    ({ courseIds }) => knownCourseNames(courseIds, courses).length === 0,
  );
  return courseNamesText([...new Set(names), ...unnamed.map(groupName)]);
}

const joinsNumber = (n: string) => fill(t("table.draft_joins_group"), { n });

const sameCourses = ({ sections }: LayoutGroup, { courses }: JoinedGroupName): boolean =>
  sections.length === courses.length &&
  sections.every(({ course }) => course !== null && courses.includes(course.name));

/** Each draft group's heading and pill, given the bill's draft groups in firing order and
 * {@link joinedGroupNames}. Dishes of just the courses they join name them once. */
export function fireGroupNames(
  groups: readonly LayoutGroup[],
  lines: readonly OrderLine[],
  joined: ReadonlyMap<string, JoinedGroupName>,
): FireGroupName[] {
  const bases = groups.map((group) => {
    const course = coursesName(group, lines);
    if (group.kind !== "join") return course;
    const target = joined.get(group.groupId!);
    if (target === undefined)
      return `${course} · ${joinsNumber(String(group.displayNumber ?? "?"))}`;
    return sameCourses(group, target) ? course + target.place : `${course} · ${target.name}`;
  });
  const totals = new Map<string, number>();
  for (const base of bases) totals.set(base, (totals.get(base) ?? 0) + 1);
  const held = [...joined.values()];
  const taken = new Set([
    ...bases,
    ...held.map(({ group }) => group),
    ...groups.flatMap((group, index) =>
      held.filter((target) => sameCourses(group, target)).map(({ place }) => bases[index]! + place),
    ),
  ]);
  const counted = new Map<string, number>();
  return groups.map((group, index) => {
    const base = bases[index]!;
    let name = base;
    if (totals.get(base)! > 1) {
      let place = counted.get(base) ?? 0;
      do name = `${base} · ${++place}`;
      while (taken.has(name));
      counted.set(base, place);
      taken.add(name);
    }
    const now = group.release === "fire";
    return {
      name,
      mark: now ? "now" : "held",
      markLabel: t(now ? "table.group_sends_now" : "table.group_held_later"),
    };
  });
}
