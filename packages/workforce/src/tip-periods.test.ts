import { expect, it } from "vitest";
import {
  changeTipChoice as editChoice,
  type TipHistory,
  type TipChoice,
  endTipMembership,
  tipChoiceOn,
} from "./tip-periods.js";

function changeTipChoice(
  history: TipHistory,
  day: string,
  choice: TipChoice,
  active = ["Alex", "Jordan", "Sam", "Taylor"],
) {
  return editChoice(history, day, choice, active);
}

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

it("can switch off the last participant without losing earlier shares or the department rule", () => {
  const afterAlex = endTipMembership(start(), fifth, "Alex");
  const afterSam = endTipMembership(afterAlex, tenth, "Sam");
  expect(tipChoiceOn(afterSam, first)).toEqual(own);
  expect(tipChoiceOn(afterSam, fifth)).toEqual({ from: fifth, method: "own", personIds: ["Sam"] });
  expect(tipChoiceOn(afterSam, tenth)).toEqual({ from: tenth, method: "own", personIds: [] });
});

it("switching off an addition on or before its start leaves the previous list in force from its original date", () => {
  const joined = changeTipChoice(start(), today, {
    from: today,
    method: "own",
    personIds: ["Alex", "Sam", "Taylor"],
  });
  expect(tipChoiceOn(endTipMembership(joined, today, "Taylor"), today)).toEqual(own);
  expect(endTipMembership(joined, tenth, "Taylor")).toEqual(start());
});

it("switching off a returning participant keeps the days they were away out of their shares", () => {
  const away = endTipMembership(start(), fifth, "Sam");
  const returned = changeTipChoice(away, tenth, { ...own, from: tenth });
  const left = endTipMembership(returned, today, "Sam");
  expect(tipChoiceOn(left, fifth)?.personIds).toEqual(["Alex"]);
  expect(tipChoiceOn(left, tenth)?.personIds).toEqual(["Alex", "Sam"]);
  expect(tipChoiceOn(left, today)?.personIds).toEqual(["Alex"]);
});

it("keeps an invited person's start when a manager changes the visible list", () => {
  const invited = changeTipChoice(start(), tenth, {
    ...own,
    from: tenth,
    personIds: ["Alex", "Sam", "Taylor"],
  });
  const edited = changeTipChoice(
    invited,
    today,
    {
      from: fifth,
      method: "hours",
      personIds: ["Sam"],
    },
    ["Alex", "Sam"],
  );
  expect(tipChoiceOn(edited, fifth)?.personIds).toEqual(["Sam"]);
  expect(tipChoiceOn(edited, today)).toEqual({
    from: tenth,
    method: "hours",
    personIds: ["Sam", "Taylor"],
  });
});

it("refuses a selection that includes someone no longer active", () => {
  expect(() => changeTipChoice(start(), today, own, ["Alex"])).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field: "personIds" } }),
  );
});

it("backdates the method without moving the first day of existing participants", () => {
  const later = changeTipChoice({ rules: [], members: [] }, today, { ...own, from: tenth });
  const edited = changeTipChoice(later, today, { ...own, method: "equal" });
  expect(tipChoiceOn(edited, first)).toEqual({ from: first, method: "equal", personIds: [] });
  expect(tipChoiceOn(edited, tenth)?.personIds).toEqual(own.personIds);
});
