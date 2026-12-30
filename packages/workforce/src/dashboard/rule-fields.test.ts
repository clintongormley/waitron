import { afterEach, expect, it } from "vitest";
import { render } from "lit";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { frames } from "@waitron/ui/src/test-helpers.js";
import { ruleDraft, ruleFigures, hourRule } from "./rule-fields.js";

const original = currentLocale();
afterEach(() => {
  document.body.replaceChildren();
  setLocale(original);
});

const start = {
  ...NEUTRAL_WORK_RULES.profileStart,
  maxDayMinutes: 540,
  maxWeekMinutes: 2400,
  maxExtraWeekMinutes: 0,
  minRestMinutes: 720,
};

it("keeps a zero limit distinct from off and sends only the rules on the form", () => {
  const draft = ruleDraft({ ...start, maxDayMinutes: null }, start);
  expect(ruleFigures(draft)).toEqual({
    maxDayMinutes: null,
    maxWeekMinutes: 2400,
    maxExtraWeekMinutes: 0,
    minRestMinutes: 720,
    split: start.split,
  });
});

it("starts a disabled rule at the venue default, then remembers the last hours typed", async () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  let draft = ruleDraft({ ...start, maxWeekMinutes: null }, start);
  const draw = () => {
    render(
      hourRule("maxWeekMinutes", draft, (next) => {
        draft = next;
        draw();
      }),
      host,
    );
  };
  draw();
  await frames(2);
  const toggle = host.querySelector("wt-switch")?.shadowRoot?.querySelector("input");
  expect(toggle).toBeTruthy();
  const number = () => host.querySelector("wt-number-stepper");
  expect(number()).toBeNull();
  toggle!.click();
  await frames(2);
  expect(number()?.value).toBe("40");
  const input = number()!.shadowRoot!.querySelector("input")!;
  input.value = "37,5";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await frames(2);
  toggle!.click();
  await frames(2);
  expect(number()).toBeNull();
  expect(ruleFigures(draft)?.maxWeekMinutes).toBeNull();
  toggle!.click();
  await frames(2);
  expect(ruleFigures(draft)?.maxWeekMinutes).toBe(2250);
});

it("requires a figure when a split limit has no default, but ignores an off limit", () => {
  const draft = ruleDraft(start, start);
  expect(draft.minGapMinutes).toEqual({ on: false, value: "" });
  const gap = (value: string) => ruleFigures({ ...draft, minGapMinutes: { on: true, value } });
  expect(gap("")).toBeUndefined();
  expect(gap("-1")).toBeUndefined();
  expect(gap("1.5")?.split).toEqual({ ...start.split, minGapMinutes: 90 });
});
