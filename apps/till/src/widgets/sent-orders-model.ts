import type { PartyAllergySnapshot } from "@waitron/module";
import type { CurrentOrders, ReleaseReminder, TabLine } from "../api/kitchen-api.js";
import { type SentSlice } from "../state/sent-panel.js";
import {
  sentPortionsApart,
  sentRowPortionKey,
  sentSliceNotPrinted,
} from "../state/portion-groups.js";
import { type SentSection, sentSections } from "../state/sent-sections.js";
import type { BillDiscountsView } from "./bill-discount-row.js";
import { takenOffDishes } from "./taken-off-rows.js";
import type { sentMenuDishes } from "../state/set-menus.js";

export interface SentModel {
  sections: SentSection[];
  reminder: ReleaseReminder | null;
  unprintedLineIds: ReadonlySet<string>;
  courseNames: ReadonlyMap<string, string>;
  linesById: ReadonlyMap<string, TabLine>;
  /** Each slice the sections list, by line id and kind; the first one listed. */
  slices: ReadonlyMap<string, SentSlice>;
}
export const sliceId = (slice: SentSlice) => JSON.stringify([slice.row.lineId, slice.kind]);

export function buildSentModel(
  current: CurrentOrders,
  billId: string,
  billLines: readonly TabLine[],
  unprintedLineIds: ReadonlySet<string>,
  allergy: PartyAllergySnapshot | null,
  setMenuDishes: ReturnType<typeof sentMenuDishes>,
  discounts: BillDiscountsView | null,
): SentModel {
  const apart = sentPortionsApart(allergy, setMenuDishes, discounts?.discounts ?? []);
  const lines = groupingLines(current, billLines);
  const sections = sentSections(
    current,
    billId,
    (slice) =>
      sentRowPortionKey(slice, lines, apart(slice), sentSliceNotPrinted(slice, unprintedLineIds)),
    setMenuDishes,
    takenOffDishes(discounts),
  );
  const courseNames = new Map<string, string>();
  for (const course of current.retainedCourses)
    if (!courseNames.has(course.id)) courseNames.set(course.id, course.name);
  const slices = new Map<string, SentSlice>();
  for (const section of sections)
    for (const row of section.rows)
      for (const slice of row.slices)
        if (!slices.has(sliceId(slice))) slices.set(sliceId(slice), slice);
  const linesById = new Map(billLines.map((line) => [line.id, line]));
  return {
    sections,
    reminder: current.reminder,
    unprintedLineIds: unprintedLineIds,
    courseNames,
    linesById,
    slices,
  };
}

// Wait for the service read before moving a bill line into the served group.
export function groupingLines(current: CurrentOrders, lines: readonly TabLine[]): TabLine[] {
  const waiting = new Map(
    [...current.ungrouped, ...current.groups.flatMap((group) => group.rows)]
      .filter((row) => row.servedAt === null)
      .map((row) => [row.lineId, row.kitchen]),
  );
  return lines.map((line) => {
    const kitchen = waiting.get(line.id);
    return line.servedAt === null || kitchen === undefined
      ? line
      : {
          ...line,
          servedAt: null,
          state: kitchen?.state ?? null,
          movable: kitchen?.movable ?? false,
        };
  });
}
