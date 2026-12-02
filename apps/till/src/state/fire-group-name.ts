import { t } from "../i18n/t.js";
import { groupNumberText } from "../widgets/group-name.js";
import type { LayoutGroup } from "./draft-layout.js";
import { newOrderItems } from "./new-order-count.js";
import type { OrderLine } from "./working-order.js";

export interface HeldGroupLabel {
  id: string;
  displayNumber: number | null;
  numberPartyLabel?: string;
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

/** Each draft group's heading and pill, given the bill's draft groups in firing order. */
export function fireGroupNames(
  groups: readonly LayoutGroup[],
  lines: readonly OrderLine[],
  held: readonly HeldGroupLabel[],
): FireGroupName[] {
  const bases = groups.map((group) => {
    const course = coursesName(group, lines);
    if (group.kind !== "join") return course;
    const target = held.find((each) => each.id === group.groupId);
    const number =
      target === undefined ? String(group.displayNumber ?? "?") : groupNumberText(target);
    return `${course} · ${t("table.draft_joins_group").replace("{n}", () => number)}`;
  });
  const totals = new Map<string, number>();
  for (const base of bases) totals.set(base, (totals.get(base) ?? 0) + 1);
  const taken = new Set(bases);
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
