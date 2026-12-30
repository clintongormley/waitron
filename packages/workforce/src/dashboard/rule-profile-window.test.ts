import { expect, it, vi } from "vitest";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { show } from "../../test/profile-window.js";
it("starts from the venue figures and adds only the shown rules, keeping zero separate from off", async () => {
  const { el, root, request, type, save } = await show();
  expect([...root.querySelectorAll("wt-number-stepper")].map((n) => n.value)).toEqual([
    "9",
    "40",
    "0",
    "12",
  ]);
  expect(root.querySelector("wt-disclosure")?.open).toBe(false);
  const saved = vi.fn();
  el.addEventListener("rule-profile-saved", saved);
  await type("name", " Floor ");
  root
    .querySelector('wt-switch[name="maxDayMinutes"]')!
    .shadowRoot!.querySelector("input")!
    .click();
  await el.updateComplete;
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles", "POST", {
    name: "Floor",
    figures: {
      maxDayMinutes: null,
      maxWeekMinutes: 2400,
      maxExtraWeekMinutes: 0,
      minRestMinutes: 720,
      split: NEUTRAL_WORK_RULES.profileStart.split,
    },
  });
  expect(saved).toHaveBeenCalledOnce();
});

it("marks missing name and hours and keeps the draft after a duplicate name", async () => {
  const { root, request, type, save } = await show();
  await type("minRestMinutes", "");
  await save();
  expect(root.querySelector("wt-input")!.error).toBe(EMPTY_REQUIRED);
  expect([...root.querySelectorAll("wt-number-stepper")].at(-1)!.error).toBe(EMPTY_REQUIRED);
  expect(request).not.toHaveBeenCalled();
  expect(root.querySelector("wt-form-actions")!.error).toBe("2 fields are not valid.");
  expect(root.querySelector("wt-disclosure")!.open).toBe(false);
  await type("name", "Kitchen");
  await type("minRestMinutes", "11");
  request.mockRejectedValueOnce({ code: "rule_profile.name_taken" });
  await save();
  expect(root.querySelector("wt-input")!.error).toContain("already");
  expect([...root.querySelectorAll("wt-number-stepper")].at(-1)!.value).toBe("11");
});

it("can retry the same name after a server refusal", async () => {
  const { request, type, save, button } = await show();
  await type("name", "Floor");
  request.mockRejectedValueOnce({ code: "rule_profile.name_taken" });
  await save();
  expect(button.disabled).toBe(false);
  await save();
  expect(request).toHaveBeenCalledTimes(2);
});
