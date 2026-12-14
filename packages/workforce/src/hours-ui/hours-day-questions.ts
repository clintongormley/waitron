import type { AttendancePrompt, CorrectionItem } from "../attendance-contract.js";
import { originalEntry } from "../attendance-day-edit.js";
import type { TimeEntryRecord } from "../projection.js";
import { attendanceQuestionDate } from "./time.js";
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
  items: readonly CorrectionItem[],
): DayQuestions {
  const inRow = new Map<string, AttendancePrompt[]>();
  const ownRows: DayQuestions["ownRows"] = [];
  const rowOf = (entryId: string | null | undefined) => {
    const index =
      entryId == null
        ? -1
        : entries.findIndex(
            (entry) => entry.entryId === entryId || originalEntry(entry, byId).entryId === entryId,
          );
    // A break's end is drawn in its start's row.
    return entries[index]?.entryKind === "break_end" &&
      entries[index - 1]?.entryKind === "break_start"
      ? entries[index - 1]
      : entries[index];
  };
  for (const prompt of prompts) {
    const item =
      prompt.kind === "proposal" ? items.find(({ id }) => id === prompt.itemId) : undefined;
    if (prompt.kind === "proposal" ? !item : attendanceQuestionDate(prompt) !== date) continue;
    const subject = prompt.subject;
    const target = item
      ? item.changes
          .map(({ target }) => ("entryId" in target ? rowOf(target.entryId) : undefined))
          .filter((entry) => entry !== undefined)
          .sort((a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt))[0]
      : subject === undefined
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
