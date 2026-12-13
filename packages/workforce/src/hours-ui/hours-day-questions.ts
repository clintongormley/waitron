import type { AttendancePrompt } from "../attendance-contract.js";
import { originalEntry } from "../attendance-day-edit.js";
import type { TimeEntryRecord } from "../projection.js";
import { loneClockIn } from "./attendance-question-body.js";

export interface DayQuestions {
  /** Questions drawn inside an event's row, by that row's effective entry id. */
  inRow: Map<string, AttendancePrompt[]>;
  /** Questions drawn as rows of their own; `at` orders them among the rows, last when Infinity. */
  ownRows: { at: number; prompt: AttendancePrompt }[];
  /** Every drawn question's id, in the order they appear on the day. */
  order: string[];
}

export function placeDayQuestions(
  prompts: readonly AttendancePrompt[],
  date: string,
  entries: readonly TimeEntryRecord[],
  byId: ReadonlyMap<string, TimeEntryRecord>,
  /** The day read's correction items: a proposal belongs to the day when its item is one. */
  dayItemIds: ReadonlySet<string>,
): DayQuestions {
  const inRow = new Map<string, AttendancePrompt[]>();
  const ownRows: DayQuestions["ownRows"] = [];
  const rowOf = (entryId: string | null | undefined) =>
    entryId == null
      ? undefined
      : entries.find(
          (entry) => entry.entryId === entryId || originalEntry(entry, byId).entryId === entryId,
        );
  for (const prompt of prompts) {
    if (
      prompt.kind === "proposal"
        ? prompt.itemId === null || !dayItemIds.has(prompt.itemId)
        : prompt.businessDay !== date
    )
      continue;
    const subject = prompt.subject;
    const target =
      subject === undefined
        ? rowOf(
            prompt.kind === "automatic-out"
              ? prompt.automaticEntryId
              : loneClockIn(prompt)?.entryId,
          )
        : undefined;
    if (target) inRow.set(target.entryId, [...(inRow.get(target.entryId) ?? []), prompt]);
    else
      ownRows.push({
        at:
          subject?.kind === "till-use"
            ? Date.parse(subject.at)
            : subject?.kind === "rota-shift"
              ? Date.parse(subject.startsAt)
              : Infinity,
        prompt,
      });
  }
  ownRows.sort((a, b) => a.at - b.at);
  const placed = [
    ...entries.flatMap((entry) =>
      (inRow.get(entry.entryId) ?? []).map(({ id }) => ({ at: Date.parse(entry.eventAt), id })),
    ),
    ...ownRows.map(({ at, prompt }) => ({ at, id: prompt.id })),
  ];
  const order = placed.sort((a, b) => a.at - b.at).map(({ id }) => id);
  return { inRow, ownRows, order };
}
