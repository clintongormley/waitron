import { expect, it } from "vitest";
import { changeTipChoice, tipChoiceOn } from "./tip-periods.js";

const first = "2026-12-01";
const fifth = "2026-12-05";
const tenth = "2026-12-10";
const today = "2026-12-20";

it("backdates a new participant without moving a leaver or a change to equal sharing", () => {
  const history = {
    rules: [
      { from: first, method: "hours" },
      { from: tenth, method: "equal" },
    ],
    members: [
      { personId: "Alex", from: first, until: null },
      { personId: "Jordan", from: first, until: tenth },
    ],
  } as const;
  const updated = changeTipChoice(history, today, {
    from: fifth,
    method: "equal",
    personIds: ["Alex", "Sam"],
  });
  expect(tipChoiceOn(updated, first)).toEqual({
    from: first,
    method: "hours",
    personIds: ["Alex", "Jordan"],
  });
  expect(tipChoiceOn(updated, fifth)).toEqual({
    from: fifth,
    method: "hours",
    personIds: ["Alex", "Jordan", "Sam"],
  });
  expect(tipChoiceOn(updated, tenth)).toEqual({
    from: tenth,
    method: "equal",
    personIds: ["Alex", "Sam"],
  });
});

const own = { from: first, method: "own", personIds: ["Alex", "Sam"] } as const;
const start = () => changeTipChoice({ rules: [], members: [] }, today, own);

it("applies a backdated replacement from that day and keeps earlier days", () => {
  const initial = start();
  expect(tipChoiceOn(initial, "2026-11-30")).toBeNull();
  const hours = changeTipChoice(initial, today, {
    from: tenth,
    method: "hours",
    personIds: ["Alex"],
  });
  const replacement = { from: fifth, method: "equal", personIds: ["Sam"] } as const;
  const edited = changeTipChoice(hours, today, replacement);
  expect(tipChoiceOn(edited, first)).toEqual(own);
  expect(tipChoiceOn(edited, fifth)).toEqual(replacement);
  expect(tipChoiceOn(edited, today)).toEqual(replacement);
});

it("shows the most recent membership end even if the rule did not change", () => {
  const after = changeTipChoice(start(), today, {
    from: tenth,
    method: "own",
    personIds: ["Alex"],
  });
  expect(tipChoiceOn(after, fifth)).toEqual(own);
  expect(tipChoiceOn(after, today)).toEqual({ from: tenth, method: "own", personIds: ["Alex"] });
});

it.each(["2026-12-21", "2026-11-31"])("refuses an unavailable start day %s", (from) => {
  expect(() =>
    changeTipChoice(start(), today, { from, method: "own", personIds: ["Sam"] }),
  ).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field: "from" } }),
  );
});

it("refuses a manager saving an empty list", () => {
  expect(() =>
    changeTipChoice(start(), today, { from: today, method: "own", personIds: [] }),
  ).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field: "personIds" } }),
  );
});

it("undoes a mistaken removal without showing a new start for uninterrupted membership", () => {
  const absent = changeTipChoice(start(), today, {
    from: tenth,
    method: "own",
    personIds: ["Alex"],
  });
  const restored = changeTipChoice(absent, today, {
    from: fifth,
    method: "own",
    personIds: ["Alex", "Sam"],
  });
  expect(tipChoiceOn(restored, today)).toEqual(own);
});
