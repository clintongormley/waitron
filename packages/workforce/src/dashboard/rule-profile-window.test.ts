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

const limits = {
  maxDayMinutes: 540,
  maxWeekMinutes: 2100,
  maxExtraWeekMinutes: 0,
  minRestMinutes: 720,
  split: NEUTRAL_WORK_RULES.profileStart.split,
};
const first = { id: "a", startsOn: "0001-01-01", figures: limits };
const next = { id: "b", startsOn: "2027-01-01", figures: { ...limits, maxWeekMinutes: 1800 } };
const kitchen = {
  id: "k",
  name: "Kitchen",
  revision: 7,
  uses: [
    { personId: "one", from: "2026-01-01", before: "2026-12-31" },
    { personId: "two", from: "2026-01-01", before: null },
  ],
  versions: [first, next].map((row) => ({
    ...row,
    figures: { ...NEUTRAL_WORK_RULES.profileStart, ...row.figures },
  })),
};
it("renames without asking for a date or replacing any dated rules", async () => {
  const { root, request, type, save } = await show("light", undefined, kitchen);
  expect(root.querySelector("wt-input")!.value).toBe("Kitchen");
  expect(root.querySelector('[data-test="people"]')?.textContent).toBe("2");
  expect(root.querySelectorAll("wt-number-stepper")[1]!.value).toBe("35");
  await type("name", "Prep");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles/k", "PUT", {
    revision: 7,
    name: "Prep",
    versions: [first, next],
  });
});
it("counts the people affected on the chosen date and keeps the later change", async () => {
  const { root, request, type, save } = await show("light", undefined, kitchen);
  await type("minRestMinutes", "11");
  await save();
  expect(request).not.toHaveBeenCalled();
  const modal = root.querySelectorAll("wt-modal")[1]!;
  const count = () => modal.querySelector('[data-test="people"]')?.textContent;
  expect(count()).toBe("2");
  expect(modal.textContent).toContain("already planned");
  await type("applies", "2027-01-02");
  expect(modal.textContent).not.toContain("already planned");
  await type("applies", "2026-12-31");
  expect(count()).toBe("1");
  modal.querySelector<HTMLElement>("[data-apply]")!.click();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles/k", "PUT", {
    revision: 7,
    name: "Kitchen",
    versions: [
      first,
      { id: null, startsOn: "2026-12-31", figures: { ...limits, minRestMinutes: 660 } },
      next,
    ],
  });
});

it("keeps the typed hours and old revision on retry until Reload reads the stored profile", async () => {
  const { el, root, request, type, save, button } = await show("light", undefined, kitchen);
  await type("minRestMinutes", "11");
  const rest = () => root.querySelectorAll("wt-number-stepper")[3]!.value;
  for (let attempt = 1; attempt <= 2; attempt++) {
    request.mockRejectedValueOnce({ code: "rule_profile.changed" });
    await save();
    root.querySelector<HTMLElement>("[data-apply]")!.click();
    await expect
      .poll(() => root.querySelector("wt-form-actions")!.error)
      .toContain("until you reload");
    expect(request).toHaveBeenNthCalledWith(
      attempt,
      "/management-api/rule-profiles/k",
      "PUT",
      expect.objectContaining({ revision: 7 }),
    );
    expect(rest()).toBe("11");
    expect(button.variant).toBe("primary");
    expect(button.disabled).toBe(false);
  }
  const reload = root.querySelector<HTMLElement>("[data-reload]")!;
  request.mockRejectedValueOnce(new Error("offline"));
  reload.click();
  await expect.poll(() => root.textContent).toContain("could not");
  expect(rest()).toBe("11");
  request.mockResolvedValueOnce({
    today: "2026-12-30",
    start: el.start,
    profiles: [{ ...kitchen, revision: 8 }],
  });
  reload.click();
  await expect.poll(rest).toBe("12");
  expect(button.disabled).toBe(true);
  await type("name", "Prep");
  await save();
  expect(request).toHaveBeenLastCalledWith(
    "/management-api/rule-profiles/k",
    "PUT",
    expect.objectContaining({ revision: 8 }),
  );
});
