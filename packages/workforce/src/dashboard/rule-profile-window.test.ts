import { slidIn } from "@waitron/ui/src/test-helpers.js";
import { expect, it, vi } from "vitest";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { show, ProfileHost } from "../../test/profile-window.js";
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

async function openChange(root: ShadowRoot, index: number) {
  const rows = root.querySelectorAll("wt-menu-row");
  expect(rows).toHaveLength(2);
  rows[index]!.shadowRoot!.querySelector("button")!.click();
  await (root.host as HTMLElementTagNameMap["wt-rule-profile-window"]).updateComplete;
  const dialog = root.querySelectorAll("wt-modal")[1]!;
  await dialog.updateComplete;
  await slidIn(dialog.shadowRoot!.querySelector('[part="dialog"]')!);
  return dialog;
}

it("stages a correction for just the planned days until the profile is saved", async () => {
  const { root, request, save, el } = await show("light", undefined, kitchen);
  const dialog = await openChange(root, 0);
  const input = dialog
    .querySelectorAll("wt-number-stepper")[1]!
    .shadowRoot!.querySelector("input")!;
  expect(input.value).toBe("30");
  input.value = "32";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  dialog.querySelector<HTMLElement>("[data-done]")!.click();
  await el.updateComplete;
  expect(request).not.toHaveBeenCalled();
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles/k", "PUT", {
    name: "Kitchen",
    revision: 7,
    versions: [first, { ...next, figures: { ...limits, maxWeekMinutes: 1920 } }],
  });
});

it("only removes future changes and restores them on Cancel", async () => {
  const { root, el, request, button } = await show("light", new ProfileHost(), kitchen);
  const current = await openChange(root, 1);
  expect(current.querySelector("[data-remove]")).toBeNull();
  current.querySelector<HTMLElement>("[data-done]")!.click();
  await el.updateComplete;
  const future = await openChange(root, 0);
  future.querySelector<HTMLElement>("[data-remove]")!.click();
  await el.updateComplete;
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(1);
  expect(button.disabled).toBe(false);
  await root.querySelector("wt-modal")!.requestClose("cancel");
  await el.updateComplete;
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(2);
  expect(request).not.toHaveBeenCalled();
});

it("keeps a pending dated edit when inspecting today's saved limits", async () => {
  const { root, el, type, save } = await show("light", undefined, kitchen);
  await type("minRestMinutes", "11");
  const dialog = await openChange(root, 1);
  dialog.querySelector<HTMLElement>("[data-done]")!.click();
  await el.updateComplete;
  expect(root.querySelectorAll("wt-number-stepper")[3]!.value).toBe("11");
  await save();
  expect(root.querySelector("[data-apply]")).not.toBeNull();
});

async function deleting(uses: typeof kitchen.uses) {
  const view = await show("light", undefined, { ...kitchen, uses });
  const trigger = view.root.querySelector<HTMLElement>("[data-delete]");
  expect(trigger).not.toBeNull();
  trigger!.click();
  await view.el.updateComplete;
  const dialog = view.root.querySelector("wt-delete-dialog")!;
  await dialog.updateComplete;
  const modal = dialog.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  await slidIn(modal.shadowRoot!.querySelector('[part="dialog"]')!);
  return {
    ...view,
    dialog,
    confirm: dialog.shadowRoot!.querySelector<HTMLElement>('[data-test="delete-confirm"]'),
  };
}

it.each([
  [kitchen.uses, "2 people use this profile."],
  [[{ ...kitchen.uses[0]!, before: "2026-12-30" }], "1 person had this profile before."],
] as const)("explains current and past use without offering Delete", async (uses, message) => {
  const { dialog, confirm } = await deleting([...uses]);
  expect(dialog.textContent).toContain(message);
  expect(confirm).toBeNull();
});

it("deletes an unused profile only after confirmation and tells the list", async () => {
  const { el, request, confirm } = await deleting([]);
  const saved = vi.fn();
  el.addEventListener("rule-profile-saved", saved);
  expect(request).not.toHaveBeenCalled();
  confirm!.click();
  await expect.poll(() => saved.mock.calls.length).toBe(1);
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles/k", "DELETE");
});

it("shows the count if a contract took the profile before confirmation", async () => {
  const { dialog, request, confirm } = await deleting([]);
  request.mockRejectedValueOnce({ code: "rule_profile.in_use", params: { people: 1 } });
  confirm!.click();
  await expect.poll(() => dialog.textContent).toContain("1 person uses this profile.");
  expect(dialog.closeOnly).toBe(true);
});
