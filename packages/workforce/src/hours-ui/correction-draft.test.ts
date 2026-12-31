import { expect, it } from "vitest";
import { hoursDay } from "../../test/hours-view-fixtures.js";
import { withManagerRows, workerDepartments } from "./correction-draft.js";
import { timeDraft } from "./time.js";

const row = (kind: "in" | "out", shift: number) => ({
  ...timeDraft({ target: { missingKind: kind }, at: "", offsetMinutes: 0 }),
  ...{ kind, shift },
});

it("ties departments to an added clock-in: gone with it, and none for a clock-out alone", () => {
  const tips = ["added-1", "added-2"].map((id) => ({ entryId: id, start: 0, end: 1, changes: [] }));
  const draft = { rows: [row("in", 1), row("in", 2)], tips, reason: "" };
  expect(withManagerRows(draft, [row("in", 2)], hoursDay()).tips).toEqual([tips[1]]);
  const choices = [{ start: 0, end: 1, departments: [{ id: "bar", name: "Bar" }] }];
  expect(workerDepartments(choices, [row("in", 1)], "UTC", false)).toEqual(choices[0]!.departments);
  expect(workerDepartments(choices, [row("out", 1)], "UTC", false)).toBeUndefined();
});
