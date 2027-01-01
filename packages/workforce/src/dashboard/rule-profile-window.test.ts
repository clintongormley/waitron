import { getCountryPack } from "@waitron/country-packs";
import { registerCodeMessages, setLocale } from "@waitron/dashboard-kit";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { host } from "@waitron/ui/src/test-helpers.js";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import { expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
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
    "0",
  ]);
  expect(root.querySelector("wt-disclosure")?.open).toBe(false);
  const saved = vi.fn();
  el.addEventListener("rule-profile-saved", saved);
  await type("name", " Floor ");
  root
    .querySelector('wt-switch[name="publicHolidaysUseLeave"]')!
    .shadowRoot!.querySelector("input")!
    .click();
  await el.updateComplete;
  root
    .querySelector('wt-switch[name="maxDayMinutes"]')!
    .shadowRoot!.querySelector("input")!
    .click();
  await el.updateComplete;
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles", "POST", {
    name: "Floor",
    figures: {
      ...NEUTRAL_WORK_RULES.profileStart,
      maxDayMinutes: null,
      maxWeekMinutes: 2400,
      maxExtraWeekMinutes: 0,
      minRestMinutes: 720,
      daysOff: null,
      maxDaysInRow: null,
      maxStretchMinutes: null,
      night: NEUTRAL_WORK_RULES.profileStart.night,
      split: NEUTRAL_WORK_RULES.profileStart.split,
      noticeDays: null,
      fullTimeYearMinutes: null,
      holidayDays: 0,
      publicHolidaysUseLeave: true,
      extraHours: NEUTRAL_WORK_RULES.profileStart.extraHours,
      holidayExtraBasisPoints: null,
    },
  });
  expect(saved).toHaveBeenCalledOnce();
});

it("marks missing name and hours and keeps the draft after a duplicate name", async () => {
  const { root, request, type, save } = await show();
  await type("minRestMinutes", "");
  await save();
  expect(root.querySelector("wt-input")!.error).toBe(EMPTY_REQUIRED);
  expect([...root.querySelectorAll("wt-number-stepper")].at(3)!.error).toBe(EMPTY_REQUIRED);
  expect(request).not.toHaveBeenCalled();
  expect(root.querySelector("wt-form-actions")!.error).toBe("2 fields are not valid.");
  expect(root.querySelector("wt-disclosure")!.open).toBe(false);
  await type("name", "Kitchen");
  await type("minRestMinutes", "11");
  registerCodeMessages({
    "rule_profile.name_taken": { en: "Another rule profile has this name.", es: "" },
  });
  request.mockRejectedValueOnce({ code: "rule_profile.name_taken" });
  await save();
  expect(root.querySelector("wt-input")!.error).toBe("Another rule profile has this name.");
  expect([...root.querySelectorAll("wt-number-stepper")].at(3)!.value).toBe("11");
});

it("refuses more hours than a day or a week holds, and saves exactly that many", async () => {
  const { root, request, type, save, button } = await show();
  await type("name", "Floor");
  const highest = [...root.querySelectorAll("wt-number-stepper")].map((field) => field.max);
  expect(highest).toEqual([24, 168, null, 24, null]);
  await type("maxDayMinutes", "24.001");
  await type("maxWeekMinutes", "168.001");
  await type("minRestMinutes", "99");
  await save();
  expect([...root.querySelectorAll("wt-number-stepper")].map((field) => field.error)).toEqual([
    "Hours must be between 0 and 24.",
    "Hours must be between 0 and 168.",
    "",
    "Hours must be between 0 and 24.",
    "",
  ]);
  expect(root.querySelector("wt-form-actions")!.error).toBe("3 fields are not valid.");
  expect(button.disabled).toBe(true);
  expect(request).not.toHaveBeenCalled();
  await type("maxDayMinutes", "24");
  await type("maxWeekMinutes", "168");
  await type("minRestMinutes", "24");
  await save();
  expect(request).toHaveBeenCalledWith(
    "/management-api/rule-profiles",
    "POST",
    expect.objectContaining({
      figures: expect.objectContaining({
        maxDayMinutes: 1440,
        maxWeekMinutes: 10080,
        minRestMinutes: 1440,
      }),
    }),
  );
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
  ...NEUTRAL_WORK_RULES.profileStart,
  maxDayMinutes: 540,
  maxWeekMinutes: 2100,
  maxExtraWeekMinutes: 0,
  minRestMinutes: 720,
  daysOff: null,
  maxDaysInRow: null,
  maxStretchMinutes: null,
  night: NEUTRAL_WORK_RULES.profileStart.night,
  split: NEUTRAL_WORK_RULES.profileStart.split,
  noticeDays: null,
  fullTimeYearMinutes: null,
  holidayDays: 0,
  publicHolidaysUseLeave: false,
  extraHours: NEUTRAL_WORK_RULES.profileStart.extraHours,
  holidayExtraBasisPoints: null,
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
it("shows the old and new stretch on the date it changed, with the original week and rest", async () => {
  const versions = kitchen.versions.map((row, i) => ({
    ...row,
    figures: {
      ...row.figures,
      maxWeekMinutes: 2100,
      maxStretchMinutes: i ? 420 : 360,
      maxDayMinutes: i ? 600 : 540,
      minRestMinutes: i ? 660 : 720,
    },
  }));
  const { root } = await show("light", undefined, { ...kitchen, versions });
  const rows = root.querySelectorAll("wt-menu-row");
  expect(rows[0]!.description).toContain("Most hours in one stretch: 6 h → 7 h");
  expect(rows[0]!.description.split("\n")).toHaveLength(3);
  expect(rows[1]!.description).toContain("35 h a week · 12 h rest");
});

it("names a changed part-time yearly limit with the country’s term", async () => {
  const versions = kitchen.versions.map((row, i) => ({
    ...row,
    figures: { ...row.figures, maxAdditionalYearBasisPoints: i ? 2500 : 3000 },
  }));
  const { root, el } = await show("light", undefined, { ...kitchen, versions });
  setLocale("es");
  el.countryCode = "ES";
  await el.updateComplete;
  expect(root.querySelector("wt-menu-row")!.description).toContain(
    getCountryPack("ES")!.additionalYearLabel!.es,
  );
});

it("renames without asking for a date or replacing any dated rules", async () => {
  const { el, root, request, type, save } = await show("light", undefined, kitchen);
  el.today = "2027-01-02";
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
  await expectNoA11yViolations(host);
  expect(count()).toBe("2");
  expect(modal.textContent).toContain("already planned");
  await type("applies", "2027-01-02");
  expect(modal.textContent).not.toContain("already planned");
  await type("applies", "2026-12-31");
  expect(count()).toBe("1");
  await applyDate(root);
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
  el.profile = { ...kitchen, revision: 8 };
  const rest = () => root.querySelectorAll("wt-number-stepper")[3]!.value;
  for (let attempt = 1; attempt <= 2; attempt++) {
    request.mockRejectedValueOnce({ code: "rule_profile.changed" });
    await save();
    if (attempt === 1) await type("applies", "2027-02-01");
    else expect(root.querySelector<HTMLInputElement>('[name="applies"]')!.value).toBe("2027-02-01");
    await applyDate(root);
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
  const panel = root.querySelector(".first-read-notice")!.getBoundingClientRect();
  expect(panel.bottom).toBeLessThanOrEqual(button.getBoundingClientRect().top);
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
  const trigger = rows[index]!.shadowRoot!.querySelector("button")!;
  trigger.focus();
  trigger.click();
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
  await expect.poll(() => dialog.isConnected).toBe(false);
  expect(root.activeElement).toBe(root.querySelector("wt-menu-row"));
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
  expect(current.querySelector<HTMLButtonElement>("[data-done]")!.disabled).toBe(true);
  await current.requestClose("cancel");
  await expect.poll(() => current.isConnected).toBe(false);
  await el.updateComplete;
  const future = await openChange(root, 0);
  future.querySelector<HTMLElement>("[data-remove]")!.click();
  await el.updateComplete;
  await expect.poll(() => future.isConnected).toBe(false);
  expect(root.activeElement).toBe(root.getElementById("changes"));
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(1);
  expect(button.disabled).toBe(false);
  await root.querySelector("wt-modal")!.requestClose("cancel");
  await el.updateComplete;
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(2);
  expect(request).not.toHaveBeenCalled();
});

it("keeps a pending dated edit when inspecting today's saved limits", async () => {
  const { root, type, save } = await show("light", undefined, kitchen);
  await type("minRestMinutes", "11");
  const dialog = await openChange(root, 1);
  await dialog.requestClose("cancel");
  await expect.poll(() => dialog.isConnected).toBe(false);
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
  const { el, dialog, confirm } = await deleting([...uses]);
  await expectNoA11yViolations(host);
  expect(dialog.textContent).toContain(message);
  if (uses.length === 1) expect(dialog.copy!.heading).toBe("Kitchen can't be deleted");
  expect(confirm).toBeNull();
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  await dialog.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
  await expect.poll(() => dialog.isConnected).toBe(false);
  expect(closed).not.toHaveBeenCalled();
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
it("takes only the edited rest onto the planned week", async () => {
  const { root, request, type, save } = await show("light", undefined, kitchen);
  await type("minRestMinutes", "11");
  await save();
  expect
    .soft(root.querySelector('[role="status"]')?.textContent)
    .toContain("30 h a week, 12 h rest");
  await type("applies", "2027-02-01");
  await applyDate(root);
  const february = {
    id: null,
    startsOn: "2027-02-01",
    figures: { ...next.figures, minRestMinutes: 660 },
  };
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles/k", "PUT", {
    name: "Kitchen",
    revision: 7,
    versions: [first, next, february],
  });
});
it("keeps a correction to today's week alongside a pending rest edit", async () => {
  const { root, el, type, save, request } = await show("light", undefined, kitchen);
  await type("minRestMinutes", "11");
  const dialog = await openChange(root, 1);
  const input = dialog
    .querySelectorAll("wt-number-stepper")[1]!
    .shadowRoot!.querySelector("input")!;
  input.value = "36";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  dialog.querySelector<HTMLElement>("[data-done]")!.click();
  await el.updateComplete;
  expect(root.querySelectorAll("wt-number-stepper")[1]!.value).toBe("36");
  await save();
  await applyDate(root);
  const figures = { ...limits, maxWeekMinutes: 2160 };
  const today = { id: null, startsOn: el.today, figures: { ...figures, minRestMinutes: 660 } };
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles/k", "PUT", {
    name: "Kitchen",
    revision: 7,
    versions: [{ ...first, figures }, today, next],
  });
});
it("keeps the typed correction on Escape and contains both inner close events", async () => {
  const parent = new ProfileHost();
  const { el, root, type, save } = await show("light", parent, kitchen);
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  const dialog = await openChange(root, 0);
  const input = dialog.querySelector("wt-number-stepper")!.shadowRoot!.querySelector("input")!;
  input.value = "8";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  const closing = dialog.requestClose("escape");
  await expect.poll(() => parent.leave.asking).toBe(true);
  parent
    .shadowRoot!.querySelector("wt-unsaved-changes")!
    .shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!
    .click();
  expect(await closing).toBe(false);
  expect(input.value).toBe("8");
  await dialog.requestClose("cancel");
  await expect.poll(() => dialog.isConnected).toBe(false);
  expect(parent.leave.coordinator.isDirty()).toBe(false);
  await type("minRestMinutes", "10");
  await save();
  const date = root.querySelectorAll("wt-modal")[1]!;
  await date.requestClose("escape");
  await expect.poll(() => date.isConnected).toBe(false);
  expect(closed).not.toHaveBeenCalled();
});
it("checks bad numbers on blur and empty corrections on Done", async () => {
  const { root, type, el } = await show("light", undefined, kitchen);
  await type("minRestMinutes", "-1");
  const rest = root.querySelectorAll("wt-number-stepper")[3]!;
  expect(rest.error).toBeFalsy();
  rest.dispatchEvent(new FocusEvent("focusout"));
  await el.updateComplete;
  expect.soft(rest.error).toBeTruthy();
  const dialog = await openChange(root, 0);
  const field = dialog.querySelector("wt-number-stepper")!;
  const input = field.shadowRoot!.querySelector("input")!;
  input.value = "";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect.soft(field.error).toBeFalsy();
  const done = dialog.querySelector<HTMLButtonElement>("[data-done]")!;
  expect.soft(done.disabled).toBe(false);
  done.click();
  await el.updateComplete;
  expect(field.error).toBe(EMPTY_REQUIRED);
  expect(done.disabled).toBe(true);
});
it.each(["light", "dark"] as const)("labels dated corrections distinctly in %s", async (theme) => {
  const { root } = await show(theme, undefined, kitchen);
  const modal = await openChange(root, 0);
  expect.soft(modal.heading).toBe("Edit profile");
  expect.soft(getComputedStyle(modal.querySelector("h3")!).fontSize).toBe("14px");
  expect.soft(modal.description).toBe("From 1 Jan 2027");
  expect
    .soft([...root.querySelectorAll("wt-menu-row")].map((r) => r.divider))
    .toEqual([true, false]);
  expect.soft(root.querySelector("[data-delete]")!.slot).toBe("cancel");
  expect.soft(modal.querySelector("[data-remove]")!.slot).toBe("cancel");
  await expectNoA11yViolations(host);
});
async function applyDate(root: ShadowRoot) {
  const apply = root.querySelector<HTMLElement>("[data-apply]")!;
  apply.click();
  await expect.poll(() => apply.isConnected).toBe(false);
}

it("Enter in the name saves, a failure keeps it, and Cancel leaves without saving", async () => {
  const { el, root, request, type } = await show();
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  await type("name", "Floor");
  request.mockRejectedValueOnce(new Error("offline"));
  root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{Enter}");
  const actions = root.querySelector("wt-form-actions")!;
  await expect.poll(() => actions.error).toBe("Request unsuccessful, please try again.");
  expect(root.querySelector("wt-input")!.value).toBe("Floor");
  actions.querySelector<HTMLElement>('[slot="cancel"]')!.click();
  await expect.poll(() => closed.mock.calls.length).toBe(1);
  expect(request).toHaveBeenCalledOnce();
});

it.each([
  ["Save", "[data-save]", async (root: ShadowRoot) => root.querySelector("wt-modal")!],
  ["Done", "[data-done]", (root: ShadowRoot) => openChange(root, 0)],
] as const)("%s opens the split card when a limit inside has no hours", async (_, press, open) => {
  const { el, root, request } = await show("light", undefined, kitchen);
  const within = await open(root);
  const card = within.querySelector("wt-disclosure")!;
  const limit = within.querySelector('wt-switch[name="minGapMinutes"]')!;
  limit.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  expect(card.open).toBe(false);
  within.querySelector<HTMLElement>(press)!.click();
  await expect.poll(() => card.open).toBe(true);
  expect(within.isConnected).toBe(true);
  expect(request).not.toHaveBeenCalled();
});

it("keeps the draft when Reload finds the profile gone, and reads again from the notice", async () => {
  const { el, root, request, type, save } = await show("light", undefined, kitchen);
  const press = (selector: string) => root.querySelector<HTMLElement>(selector)!.click();
  const reply = { today: "2026-12-30", start: el.start };
  await type("name", "Prep");
  request.mockRejectedValueOnce({ code: "rule_profile.changed" });
  await save();
  request.mockResolvedValueOnce({ ...reply, profiles: [] });
  await expect.poll(() => root.querySelector("[data-reload]")).toBeTruthy();
  press("[data-reload]");
  await expect.poll(() => root.querySelector("[data-first-read-retry]")).toBeTruthy();
  expect(root.querySelector("wt-input")!.value).toBe("Prep");
  request.mockResolvedValueOnce({ ...reply, profiles: [{ ...kitchen, name: "Pass" }] });
  press("[data-first-read-retry]");
  await expect.poll(() => root.querySelector("wt-input")!.value).toBe("Pass");
});

it("Cancel drops a correction to the planned week and Enter keeps one", async () => {
  const { el, root } = await show("light", undefined, kitchen);
  const week = (dialog: ParentNode) =>
    dialog.querySelectorAll("wt-number-stepper")[1]!.shadowRoot!.querySelector("input")!;
  for (const [before, enter] of [
    ["30", false],
    ["30", true],
  ] as const) {
    const dialog = await openChange(root, 0);
    expect(week(dialog).value).toBe(before);
    week(dialog).value = "32";
    week(dialog).dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    week(dialog).focus();
    if (enter) await userEvent.keyboard("{Enter}");
    else dialog.querySelector<HTMLElement>('wt-button[slot="cancel"]')!.click();
    await expect.poll(() => dialog.isConnected).toBe(false);
  }
  expect(week(await openChange(root, 0)).value).toBe("32");
});

it("offers the four rest patterns and requires a whole limit of 1 to 14 days when on", async () => {
  const { root, el, type, save, request } = await show();
  await type("name", "Floor");
  for (const key of ["daysOff", "maxDaysInRow"]) {
    const toggle = root.querySelector('wt-switch[name="' + key + '"]');
    expect(toggle).toBeTruthy();
    toggle!.shadowRoot!.querySelector("input")!.click();
    await el.updateComplete;
  }
  const pattern = root.querySelector("wt-combobox")!;
  expect(pattern.options.map((o) => o.label)).toEqual([
    "2 days together",
    "1½ days together",
    "1 day and another day",
    "1 day and half a day",
  ]);
  pattern.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "two_days" } }));
  await el.updateComplete;
  const limit = root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=maxDaysInRow]",
  )!;
  expect(limit.value).toBe("");
  for (const bad of ["", "0", "15", "1.5"]) {
    await type("maxDaysInRow", bad);
    await save();
    expect(limit.error).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  }
  await type("maxDaysInRow", "1");
  expect([limit.unit, limit.min, limit.max]).toEqual(["day", 1, 14]);
  await type("maxDaysInRow", "14");
  expect(limit.unit).toBe("days");
  await save();
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles",
    "POST",
    { figures: { daysOff: "two_days", maxDaysInRow: 14 } },
  ]);
});

it("requires a rest pattern and carries the limits to a planned date", async () => {
  const { root, el, type, save, request } = await show("light", undefined, kitchen);
  for (const key of ["daysOff", "maxDaysInRow", "maxStretchMinutes"]) {
    root
      .querySelector("wt-switch[name=" + key + "]")!
      .shadowRoot!.querySelector("input")!
      .click();
    await el.updateComplete;
  }
  await type("maxDaysInRow", "5");
  await type("maxStretchMinutes", "5");
  await save();
  const box = root.querySelector("wt-combobox")!;
  expect(box.error).toBe(EMPTY_REQUIRED);
  expect(root.querySelector("wt-form-actions")!.error).toBe("1 field is not valid.");
  expect(root.querySelector("[data-apply]")).toBeNull();
  box.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "two_days" } }));
  await el.updateComplete;
  await save();
  const modal = root.querySelectorAll("wt-modal")[1]!;
  expect(modal.textContent).toContain("Days off each week: Not checked");
  expect(modal.textContent).toContain("Most days in a row: Not checked");
  expect(modal.textContent).toContain("Most hours in one stretch: Not checked");
  await type("applies", "2027-01-02");
  await applyDate(root);
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles/k",
    "PUT",
    {
      versions: [
        first,
        next,
        {
          startsOn: "2027-01-02",
          figures: {
            maxWeekMinutes: 1800,
            daysOff: "two_days",
            maxDaysInRow: 5,
            maxStretchMinutes: 300,
          },
        },
      ],
    },
  ]);
});

it("starts a stretch without a suggested limit and saves half hours", async () => {
  const { root, el, type, save, request } = await show();
  await type("name", "Floor");
  const toggle = root.querySelector("wt-switch[name=maxStretchMinutes]");
  expect(toggle).toBeTruthy();
  toggle!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  const stepper = root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=maxStretchMinutes]",
  )!;
  expect(stepper.value).toBe("");
  expect([stepper.min, stepper.max, stepper.step]).toEqual([0.5, 24, 0.5]);
  await type("maxStretchMinutes", "5.25");
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(stepper.error).toBeTruthy();
  await type("maxStretchMinutes", "5.5");
  await save();
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles",
    "POST",
    { figures: { maxStretchMinutes: 330 } },
  ]);
});

it("shows night hours and the warning, refuses equal times and keeps night pay", async () => {
  const night = { startMinute: 1320, endMinute: 360, warn: false, extraBasisPoints: 2500 };
  const profile = {
    ...kitchen,
    versions: kitchen.versions.map((row) => ({ ...row, figures: { ...row.figures, night } })),
  };
  const { root, el, type, save, request } = await show("light", undefined, profile);
  const card = root.querySelectorAll("wt-disclosure")[1];
  expect(card?.heading).toBe("Nights and public holidays");
  expect(card!.querySelector("[slot=summary]")!.textContent).toBe(
    "22:00–\u206006:00 · 25% more at night",
  );
  card!.open = true;
  await card!.updateComplete;
  await type("endMinute", "22:00");
  expect(card!.querySelectorAll("wt-input")[1]!.error).toBe("");
  card!.open = false;
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(card!.open).toBe(true);
  expect(
    card!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=endMinute]")!.error,
  ).toBeTruthy();
  await type("endMinute", "06:30");
  card!.querySelector("wt-switch[name=warn]")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  expect(card!.querySelector("[slot=summary]")!.textContent).toBe(
    "22:00–\u206006:30 · Warns about night shifts · 25% more at night",
  );
  await save();
  expect(root.querySelectorAll("wt-modal")[1]!.textContent).toContain(
    "Night hours: 22:00–\u206006:00",
  );
  await applyDate(root);
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles/k",
    "PUT",
    {
      versions: [
        { figures: { night } },
        { figures: { night: { ...night, endMinute: 390, warn: true } } },
        { figures: { night } },
      ],
    },
  ]);
});

it("names the night group and leaves an empty time unmarked until Save", async () => {
  const { root, type, save } = await show();
  const card = root.querySelectorAll("wt-disclosure")[1]!;
  card.open = true;
  await card.updateComplete;
  const from = card.querySelector("wt-input")!;
  await type("startMinute", "");
  expect.soft(from.error).toBe("");
  expect.soft(from.badInputMessage).toBe("Enter a valid time.");
  expect.soft(from.closest('[role="group"]')?.getAttribute("aria-label")).toBe("Night hours");
  await save();
  expect(from.error).toBe(EMPTY_REQUIRED);
});

it("keeps the edited night and rest when the planned date has no night hours", async () => {
  const night = { startMinute: 1320, endMinute: 360, warn: false, extraBasisPoints: null };
  const current = { ...first, figures: { ...first.figures, night } };
  const { root, el, request, type, save } = await show("light", undefined, {
    ...kitchen,
    versions: kitchen.versions.map((row) =>
      row.id === current.id ? { ...row, figures: { ...row.figures, night } } : row,
    ),
  });
  const card = root.querySelectorAll("wt-disclosure")[1]!;
  card.open = true;
  await card.updateComplete;
  card.querySelector("wt-switch[name=warn]")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await type("minRestMinutes", "11");
  await save();
  await type("applies", "2027-02-01");
  await applyDate(root);
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles/k",
    "PUT",
    {
      versions: [
        current,
        next,
        {
          startsOn: "2027-02-01",
          figures: { ...next.figures, minRestMinutes: 660, night: { ...night, warn: true } },
        },
      ],
    },
  ]);
});

it("requires 1 to 60 whole days when late publication warnings are on", async () => {
  const { root, el, type, save, request } = await show();
  await type("name", "Floor");
  const card = [...root.querySelectorAll("wt-disclosure")].find(
    (c) => c.heading === "Notice of the rota",
  )!;
  expect(card?.summary).toBe("Not checked");
  card.open = true;
  card.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  const input = card.querySelector("wt-number-stepper")!;
  expect(input.value).toBe("");
  card.open = false;
  await save();
  expect(card.open).toBe(true);
  expect(input.error).toBe(EMPTY_REQUIRED);
  for (const value of ["0", "61"]) {
    await type("noticeDays", value);
    await save();
    expect.soft(input.error).toBe("Enter 1 to 60 days.");
  }
  expect(request).not.toHaveBeenCalled();
  await type("noticeDays", "1");
  expect.soft(input.unit).toBe("day");
  expect(card.summary).toBe("At least 1 day");
  await type("noticeDays", "60");
  expect.soft(input.unit).toBe("days");
  expect(card.summary).toBe("At least 60 days");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles", "POST", {
    name: "Floor",
    figures: { ...limits, maxWeekMinutes: 2400, noticeDays: 60 },
  });
});

it("shows the planned notice minimum before applying a change", async () => {
  const { root, type, save, el } = await show("light", undefined, {
    ...kitchen,
    versions: kitchen.versions.map((row) => ({
      ...row,
      figures: { ...row.figures, noticeDays: row.id === "b" ? 7 : 3 },
    })),
  });
  await type("noticeDays", "5");
  await el.updateComplete;
  await save();
  expect(root.querySelectorAll("wt-modal")[1]!.textContent).toContain(
    "Notice of the rota: At least 7 days",
  );
});

it("saves the time returned per extra hour only after a valid amount is entered", async () => {
  const { root, el, type, save, request } = await show();
  await type("name", "Floor");
  const kind = root.querySelector('wt-segmented-control[name="extraHours"]');
  expect(kind).toBeTruthy();
  const buttons = [...kind!.shadowRoot!.querySelectorAll("button")];
  expect(buttons.map((b) => b.textContent!.trim())).toEqual(["Paid", "Time off", "Either"]);
  expect(root.querySelector("[name=backMinutesPerHour]")).toBeNull();
  buttons[2]!.click();
  await el.updateComplete;
  await type("backMinutesPerHour", "0");
  await save();
  expect(request).not.toHaveBeenCalled();
  await type("backMinutesPerHour", "0.5");
  await save();
  expect(request).not.toHaveBeenCalled();
  await type("backMinutesPerHour", "1.5");
  await save();
  expect(request).toHaveBeenCalledWith(
    "/management-api/rule-profiles",
    "POST",
    expect.objectContaining({
      figures: expect.objectContaining({
        extraHours: { kind: "either", backMinutesPerHour: 90, months: 0 },
      }),
    }),
  );
});

it("recalculates the full-time year from holidays without saving the estimate", async () => {
  const { root, el, type, save, request } = await show();
  el.countryCode = "ES";
  await type("name", "Floor");
  const year = root.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    "[name=fullTimeYearMinutes]",
  );
  expect(year).toBeTruthy();
  const input = year!.shadowRoot!.querySelector("input")!;
  await type("holidayDays", "30");
  expect(input.placeholder).toBe("1,821");
  await type("holidayDays", "23");
  expect(input.placeholder).toBe("1,861");
  expect(input.value).toBe("");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles", "POST", {
    name: "Floor",
    figures: expect.objectContaining({ holidayDays: 23, fullTimeYearMinutes: null }),
  });
});

it("keeps agreed annual hours as holidays change and refuses fractional days", async () => {
  const { root, type, save, request } = await show();
  await type("name", "Floor");
  expect(root.querySelector("[name=holidayDays]")).toBeTruthy();
  await type("fullTimeYearMinutes", "1800.5");
  await type("holidayDays", "2.5");
  await save();
  expect(request).not.toHaveBeenCalled();
  await type("holidayDays", "0");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles", "POST", {
    name: "Floor",
    figures: expect.objectContaining({ holidayDays: 0, fullTimeYearMinutes: 108030 }),
  });
});

it("warns about a short holiday premium without blocking save and distinguishes zero from off", async () => {
  const { root, el, type, save, request } = await show();
  el.countryCode = "ES";
  await type("name", "Floor");
  const card = root.querySelectorAll("wt-disclosure")[1]!;
  const warning = "The law asks for 75% more, or another day off.";
  expect(card.textContent).toContain(warning);
  expect.soft(card.querySelector("[slot=summary]")!.textContent).not.toContain("0% more");
  expect
    .soft([...card.querySelectorAll("wt-switch")].map((s) => s.getAttribute("name")))
    .toEqual(["extraBasisPoints", "holidayExtraBasisPoints", "warn"]);
  expect
    .soft(
      root
        .querySelector("[name=holidayDays]")!
        .compareDocumentPosition(root.querySelector("[name=maxDaysInRow]")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    )
    .toBeTruthy();
  card.open = true;
  await card.updateComplete;
  const toggle = async (key: string) => {
    card
      .querySelector("wt-switch[name=" + key + "]")!
      .shadowRoot!.querySelector("input")!
      .click();
    await el.updateComplete;
  };
  await type("startMinute", "22:00");
  await type("endMinute", "06:00");
  await toggle("extraBasisPoints");
  await type("extraBasisPoints", "25");
  await toggle("holidayExtraBasisPoints");
  await type("holidayExtraBasisPoints", "75");
  expect(card.textContent).not.toContain(warning);
  await type("holidayExtraBasisPoints", "40");
  expect(card.textContent).toContain(warning);
  expect(card.querySelector("[slot=summary]")!.textContent).toContain(
    "22:00–\u206006:00 · 25% more at night · 40% more on public holidays, the law asks for 75%",
  );
  await toggle("extraBasisPoints");
  await type("holidayExtraBasisPoints", "");
  expect(card.querySelector("[slot=summary]")!.textContent).toContain(warning);
  await save();
  expect(request).not.toHaveBeenCalled();
  await type("holidayExtraBasisPoints", "0");
  await save();
  expect(request).toHaveBeenCalledWith(
    "/management-api/rule-profiles",
    "POST",
    expect.objectContaining({
      figures: expect.objectContaining({
        night: expect.objectContaining({ extraBasisPoints: null }),
        holidayExtraBasisPoints: 0,
      }),
    }),
  );
});

it("groups the agreed annual hours when choosing a change date", async () => {
  const profile = {
    ...kitchen,
    versions: kitchen.versions.map((row) => ({
      ...row,
      figures: { ...row.figures, fullTimeYearMinutes: 108000 },
    })),
  };
  const { root, type, save } = await show("light", undefined, profile);
  await type("fullTimeYearMinutes", "1750");
  await save();
  expect(root.querySelectorAll("wt-modal")[1]!.textContent).toContain(
    "Full-time hours in a year: 1,800 h",
  );
});

it("drops a trial time-off rate when returning to Paid", async () => {
  const { root, el, type, button } = await show("light", undefined, kitchen);
  const options = root.querySelector("[name=extraHours]")!.shadowRoot!.querySelectorAll("button");
  options[1]!.click();
  await el.updateComplete;
  await type("backMinutesPerHour", "1.5");
  options[0]!.click();
  await el.updateComplete;
  expect(button.disabled).toBe(true);
});

it("refuses an agreement of zero hours a year", async () => {
  const { root, type, save, request } = await show();
  await type("name", "Floor");
  await type("fullTimeYearMinutes", "0");
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-price-input"]>("[name=fullTimeYearMinutes]")!
      .error,
  ).toBeTruthy();
});

it("saves a correction to today's rules without asking for a second date", async () => {
  const { root, el, save, request } = await show("light", undefined, kitchen);
  const dialog = await openChange(root, 1);
  const input = dialog
    .querySelectorAll("wt-number-stepper")[1]!
    .shadowRoot!.querySelector("input")!;
  input.value = "36";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  dialog.querySelector<HTMLElement>("[data-done]")!.click();
  await expect.poll(() => dialog.isConnected).toBe(false);
  await save();
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles/k",
    "PUT",
    { versions: [{ ...first, figures: { ...limits, maxWeekMinutes: 2160 } }, next] },
  ]);
});

it.each([
  ["en", "1,821", "1.821"],
  ["es", "1.821", "1,821"],
] as const)(
  "reads grouped annual hours and rejects ambiguous decimals in %s",
  async (locale, good, bad) => {
    const { el, root, type, save, request } = await show();
    setLocale(locale);
    el.requestUpdate();
    await type("name", "Floor");
    const input = root
      .querySelector("[name=fullTimeYearMinutes]")!
      .shadowRoot!.querySelector("input")!;
    await type("fullTimeYearMinutes", bad);
    await save();
    expect.soft(request).not.toHaveBeenCalled();
    if (request.mock.calls.length) return;
    await userEvent.fill(input, "");
    await userEvent.type(input, good);
    await save();
    expect(request.mock.calls[0]).toMatchObject([
      "/management-api/rule-profiles",
      "POST",
      { figures: { fullTimeYearMinutes: 109260 } },
    ]);
  },
);

it.each([
  ["en", "1,821.5"],
  ["es", "1.821,5"],
] as const)("reads a grouped year with a fraction in %s", async (locale, amount) => {
  const { el, type, save, request } = await show();
  setLocale(locale);
  el.requestUpdate();
  await type("name", "Floor");
  await type("fullTimeYearMinutes", amount);
  await save();
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles",
    "POST",
    { figures: { fullTimeYearMinutes: 109290 } },
  ]);
});

it("shows both annual cards and recalculates the full-time allowance in whole hours", async () => {
  const figures = { ...getCountryPack("ES")!.work!.profileStart, maxWeekMinutes: null };
  const { root, el, type } = await show("light", undefined, {
    ...kitchen,
    versions: [{ ...first, figures }],
  });
  el.countryCode = "ES";
  await el.updateComplete;
  expect([...root.querySelectorAll(".rule-heading")].map((h) => h.textContent).slice(0, 4)).toEqual(
    ["Hours", "Extra hours", "Full time, in a year", "Part time, in a year"],
  );
  const value = (key: string) =>
    root.querySelector<HTMLInputElement>(
      "wt-number-stepper[name=" + key + "],wt-price-input[name=" + key + "]",
    )?.value;
  expect(value("maxWeekMinutes")).toBeUndefined();
  expect(value("maxExtraWeekMinutes")).toBe("0");
  expect(value("yearToleranceBasisPoints")).toBe("10");
  expect(value("makeUpMonths")).toBe("12");
  expect(root.querySelector("wt-switch[name=makeUpMonths]")?.getAttribute("label")).toBe(
    "Given back within",
  );
  expect(value("months")).toBe("4");
  expect(value("maxPaidYearMinutes")).toBe("80");
  expect(value("maxAdditionalYearBasisPoints")).toBe("30");
  expect(root.textContent).toContain("Full time: only after the 182 h a year below");
  await type("fullTimeYearMinutes", "1799");
  expect(root.textContent).toContain("179 h a year");
  await type("yearToleranceBasisPoints", "12.5");
  expect(root.textContent).toContain("224 h a year");
  root.querySelector("[name=extraHours]")!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  expect(root.textContent).not.toContain("224 h a year");
  expect(value("months")).toBeUndefined();
  const allowance = root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=yearToleranceBasisPoints]",
  )!;
  expect(allowance).toBeNull();
  expect(value("yearToleranceBasisPoints")).toBe("12.5");
  expect(root.textContent).toContain("Most to make up");
  expect(root.querySelector("wt-switch[name=makeUpMonths]")?.getAttribute("label")).toBe(
    "Made up within",
  );
  expect(root.textContent).toContain("224 h");
  await type("yearToleranceBasisPoints", "5");
  expect(root.textContent).toContain("89 h");
  expect(value("maxPaidYearMinutes")).toBe("80");
});

it.each([true, null])(
  "saves a shortfall percentage without a pack with time off set to %s",
  async (allowanceEnabled) => {
    const { root, el, type, save, request } = await show();
    await type("name", "Floor");
    root.querySelector("[name=extraHours]")!.shadowRoot!.querySelectorAll("button")[1]!.click();
    await el.updateComplete;
    const toggle = root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=yearToleranceBasisPoints]",
    );
    expect(toggle?.checked).toBe(false);
    if (allowanceEnabled) toggle!.shadowRoot!.querySelector("input")!.click();
    await el.updateComplete;
    await type("yearToleranceBasisPoints", "10");
    await save();
    expect(request.mock.calls[0]).toMatchObject([
      "/management-api/rule-profiles",
      "POST",
      {
        figures: { allowanceEnabled, yearToleranceBasisPoints: 1000 },
      },
    ]);
  },
);

it("keeps the shortfall field in place while entering a percentage", async () => {
  const figures = { ...getCountryPack("ES")!.work!.profileStart, yearToleranceBasisPoints: null };
  const { el, root, type } = await show("light", undefined, {
    ...kitchen,
    versions: [{ ...first, figures }],
  });
  el.countryCode = "ES";
  await el.updateComplete;
  const input = root.querySelector("wt-price-input[name=yearToleranceBasisPoints]")!;
  await type("yearToleranceBasisPoints", "1");
  expect(input.isConnected).toBe(true);
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=yearToleranceBasisPoints]",
    )?.checked,
  ).toBe(false);
});

it("starts without yearly limits outside a pack and saves independent limits including zero", async () => {
  const { root, el, type, save, request } = await show();
  await type("name", "Floor");
  for (const key of ["maxPaidYearMinutes", "makeUpMonths", "maxAdditionalYearBasisPoints"]) {
    const toggle = root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=" + key + "]",
    );
    expect(toggle?.checked).toBe(false);
    toggle!.shadowRoot!.querySelector("input")!.click();
    await el.updateComplete;
  }
  await type("maxPaidYearMinutes", "0");
  await type("maxAdditionalYearBasisPoints", "22.75");
  await type("makeUpMonths", "2.5");
  await save();
  expect(request).not.toHaveBeenCalled();
  await type("makeUpMonths", "3");
  await save();
  expect(request).toHaveBeenCalledWith(
    "/management-api/rule-profiles",
    "POST",
    expect.objectContaining({
      figures: expect.objectContaining({
        maxPaidYearMinutes: 0,
        maxAdditionalYearBasisPoints: 2275,
        makeUpMonths: 3,
        allowanceEnabled: null,
        yearToleranceBasisPoints: null,
      }),
    }),
  );
});

it("shows the planned yearly limits before replacing them and carries only edited figures", async () => {
  const figures = getCountryPack("ES")!.work!.profileStart;
  const planned = {
    ...figures,
    maxPaidYearMinutes: 3600,
    maxAdditionalYearBasisPoints: 1500,
    makeUpMonths: 8,
    yearToleranceBasisPoints: 550,
    extraHours: { ...figures.extraHours, months: 7 },
    holidayDays: 38,
  };
  const versions = [
    { ...first, figures },
    { ...next, figures: planned },
  ];
  const { root, el, request, type, save } = await show("light", undefined, {
    ...kitchen,
    versions,
  });
  el.countryCode = "ES";
  await type("months", "2.5");
  await save();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>("wt-number-stepper[name=months]")
      ?.error,
  ).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  await type("months", "3");
  const toggle = root
    .querySelector("wt-switch[name=yearToleranceBasisPoints]")!
    .shadowRoot!.querySelector("input")!;
  toggle.click();
  await el.updateComplete;
  toggle.click();
  await el.updateComplete;
  await type("yearToleranceBasisPoints", "8.25");
  await type("maxPaidYearMinutes", "72");
  await type("makeUpMonths", "6");
  await type("maxAdditionalYearBasisPoints", "19");
  await save();
  const question = root.querySelectorAll("wt-modal")[1]!;
  expect(question.textContent).toContain("Most paid extra hours in a year: 60 h");
  expect(question.textContent).toContain("15%");
  expect(question.textContent).toContain("5.5%");
  expect(question.textContent).toContain("8 months");
  expect(question.textContent).toContain("Time off · 1 h · 7 months");
  await type("applies", "2027-02-01");
  await applyDate(root);
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles/k",
    "PUT",
    {
      versions: [
        ...versions,
        {
          startsOn: "2027-02-01",
          figures: {
            ...planned,
            maxPaidYearMinutes: 4320,
            yearToleranceBasisPoints: 825,
            makeUpMonths: 6,
            maxAdditionalYearBasisPoints: 1900,
            extraHours: { ...planned.extraHours, months: 3 },
          },
        },
      ],
    },
  ]);
});

it("turns off time back without losing the percentage for hours short", async () => {
  const figures = getCountryPack("ES")!.work!.profileStart;
  const { el, root, save, request } = await show("light", undefined, {
    ...kitchen,
    versions: [{ ...first, figures }],
  });
  el.countryCode = "ES";
  await el.updateComplete;
  root
    .querySelector("wt-switch[name=yearToleranceBasisPoints]")!
    .shadowRoot!.querySelector("input")!
    .click();
  await el.updateComplete;
  expect(root.textContent).not.toContain("182 h a year");
  expect(root.textContent).toContain("Most to make up");
  expect(root.querySelector("wt-switch[name=makeUpMonths]")?.getAttribute("label")).toBe(
    "Made up within",
  );
  expect(root.querySelector("wt-price-input[name=yearToleranceBasisPoints]")).toBeTruthy();
  await save();
  await applyDate(root);
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles/k",
    "PUT",
    {
      versions: [
        { ...first, figures },
        { figures: { ...figures, allowanceEnabled: false, yearToleranceBasisPoints: 1000 } },
      ],
    },
  ]);
});

it.each(["paid", "off"])("requires a cleared percentage when switching to %s", async (hide) => {
  const figures = getCountryPack("ES")!.work!.profileStart;
  const { el, root, type, save, request } = await show("light", undefined, {
    ...kitchen,
    versions: [{ ...first, figures }],
  });
  el.countryCode = "ES";
  await el.updateComplete;
  await type("yearToleranceBasisPoints", "8");
  await type("yearToleranceBasisPoints", "");
  const selector =
    hide === "paid" ? "[name=extraHours]" : "wt-switch[name=yearToleranceBasisPoints]";
  root
    .querySelector(selector)!
    .shadowRoot!.querySelector<HTMLElement>(hide === "paid" ? "button" : "input")!
    .click();
  await el.updateComplete;
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
      "wt-price-input[name=yearToleranceBasisPoints]",
    )!.error,
  ).toBe(EMPTY_REQUIRED);
  await type("yearToleranceBasisPoints", "8");
  await save();
  expect(root.querySelectorAll("wt-modal")).toHaveLength(2);
  await applyDate(root);
  expect(request.mock.calls[0]).toMatchObject([
    "/management-api/rule-profiles/k",
    "PUT",
    {
      versions: [
        { ...first, figures },
        {
          figures: {
            yearToleranceBasisPoints: 800,
            allowanceEnabled: hide === "paid" ? null : false,
          },
        },
      ],
    },
  ]);
});

it("uses the pack’s part-time term only for a venue with that pack", async () => {
  const { el, root } = await show();
  setLocale("es");
  el.countryCode = "ES";
  await el.updateComplete;
  const label = () =>
    root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=maxAdditionalYearBasisPoints]",
    )!.label;
  const spanish = label();
  expect(spanish).toBe(getCountryPack("ES")!.additionalYearLabel?.es);
  el.countryCode = "";
  await el.updateComplete;
  expect(label()).not.toBe(spanish);
});
