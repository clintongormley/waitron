import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { applyTokens, EMPTY_REQUIRED } from "@waitron/ui";
import { codeMessage, setLocale } from "@waitron/dashboard-kit";
import { rotaWeek } from "../testing/rota-fixture.js";
import { STAFFING_STRINGS } from "./strings.js";
import type { RotaWeek } from "../staffing-types.js";
import type { StaffingApi } from "./client.js";
import "./rota-view.js";
type Editor = LitElement & {
  open: boolean;
  api: StaffingApi;
  week: RotaWeek;
  shiftId?: string;
  businessDay: string;
  personId: string;
  area: string;
  staffRoleId: string;
};
let el: Editor;
beforeEach(() => setLocale("en"));
afterEach(() => {
  el?.remove();
  setLocale("en");
});
async function mount(existing = true, swaps = false) {
  el = document.createElement("rota-shift-dialog") as Editor;
  el.week = rotaWeek();
  if (swaps) el.week.openSwaps = [{ swapId: "swap", fromShiftId: "filled", toShiftId: null }];
  el.open = true;
  el.shiftId = existing ? "filled" : undefined;
  el.businessDay = "2026-12-04";
  el.personId = "ana";
  const api = {
    addRotaShift: vi.fn(async () => ({ shiftId: "new" })),
    updateRotaShift: vi.fn(async () => undefined),
    removeRotaShift: vi.fn(async () => undefined),
    readRota: vi.fn(async () => rotaWeek()),
  };
  el.api = api as unknown as StaffingApi;
  document.body.append(el);
  applyTokens(el);
  await el.updateComplete;
  expect(el.shadowRoot?.querySelector("[name=personId]")).toBeTruthy();
  return api;
}
const field = (name: string) =>
  el.shadowRoot!.querySelector<HTMLElement & { value: string; error: string; required: boolean }>(
    `[name=${name}]`,
  )!;
const button = (name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${name}]`)!;
const deleteDialog = () => el.shadowRoot!.querySelector("wt-delete-dialog");
const deletePart = (name: string) =>
  deleteDialog()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-test=${name}]`,
  )!;
const deleteSummary = () =>
  [...deleteDialog()!.shadowRoot!.querySelectorAll(".summary")].map((p) => p.textContent);
const deleteRefusal = () =>
  deleteDialog()?.shadowRoot!.querySelector("wt-form-actions")?.error ?? "";
async function askDelete() {
  button("delete").click();
  await el.updateComplete;
  await deleteDialog()!.updateComplete;
}
async function change(name: string, value: string) {
  field(name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
it("marks each required field, opens Save quiet, enables on edits and quiets on undo", async () => {
  const api = await mount();
  for (const name of ["personId", "area", "staffRoleId", "startsAt", "endsAt"])
    expect(field(name).required).toBe(true);
  expect(button("save").disabled).toBe(true);
  expect(button("save").variant).toBe("secondary");
  button("save").click();
  await el.updateComplete;
  expect(api.updateRotaShift).not.toHaveBeenCalled();
  await change("endsAt", "18:00");
  expect(button("save").disabled).toBe(false);
  expect(button("save").variant).toBe("primary");
  await change("endsAt", "17:00");
  expect(button("save").disabled).toBe(true);
});
it("offers Nuria's role before \u00d1aki's in Spanish", async () => {
  await mount();
  setLocale("es");
  const week = rotaWeek();
  week.staffRoles = ["\u00d1aki", "Nuria"].map((name) => ({
    ...week.staffRoles[0]!,
    id: name,
    name,
  }));
  el.week = week;
  await el.updateComplete;
  const role = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=staffRoleId]",
  )!;
  expect(role.options.map(({ label }) => label)).toEqual(["Nuria", "\u00d1aki"]);
});
it("a new shift opened from a cell starts with its area and staff role", async () => {
  const api = await mount(false);
  el.open = false;
  el.personId = "";
  await el.updateComplete;
  el.area = "station:kitchen";
  el.staffRoleId = "sous";
  el.open = true;
  await el.updateComplete;
  expect(field("personId").value).toBe("");
  expect(field("area").value).toBe("station:kitchen");
  expect(field("staffRoleId").value).toBe("sous");
  await change("personId", "laia");
  await change("startsAt", "09:00");
  await change("endsAt", "17:00");
  button("save").click();
  await el.updateComplete;
  expect(api.addRotaShift).not.toHaveBeenCalled();
  const question = el.shadowRoot!.querySelectorAll("wt-modal")[1];
  expect(question?.heading).toBe("Give Laia this shift?");
  expect(question!.textContent).toContain("On leave that day.");
  button("confirm").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.addRotaShift).toHaveBeenCalledWith({
    week: "2026-11-30",
    businessDay: "2026-12-04",
    personId: "laia",
    area: { kind: "station", id: "kitchen" },
    staffRoleId: "sous",
    startsAt: "09:00",
    endsAt: "17:00",
  });
});
it("a second cell's editor on the same day starts afresh with its own staff role", async () => {
  await mount(false);
  el.personId = "";
  el.area = "station:kitchen";
  el.staffRoleId = "sous";
  await el.updateComplete;
  await change("startsAt", "10:00");
  expect(field("startsAt").value).toBe("10:00");
  el.staffRoleId = "head";
  await el.updateComplete;
  expect(field("staffRoleId").value).toBe("head");
  expect(field("startsAt").value).toBe("");
  el.area = "department:restaurant";
  await el.updateComplete;
  expect(field("area").value).toBe("department:restaurant");
});
it("assigns an unlinked shift through a patch and closes after writing", async () => {
  const api = await mount();
  el.shiftId = "unlinked";
  await el.updateComplete;
  expect(field("area").value).toBe("");
  await change("area", "station:kitchen");
  await change("staffRoleId", "sous");
  button("save").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.updateRotaShift).toHaveBeenCalledWith("unlinked", "unlinked-opened", {
    personId: "ana",
    area: { kind: "station", id: "kitchen" },
    staffRoleId: "sous",
    startsAt: "09:00",
    endsAt: "17:00",
  });
});
it.each(["startsAt", "endsAt"] as const)(
  "explains a partially typed %s on submission",
  async (name) => {
    await mount(false);
    await change(name === "startsAt" ? "endsAt" : "startsAt", "10:00");
    const root = field(name).shadowRoot!;
    const input = root.querySelector("input")!;
    input.focus();
    await userEvent.keyboard("1");
    expect(input.validity.badInput).toBe(true);
    button("save").click();
    await vi.waitFor(() =>
      expect(root.querySelector("[data-error]")?.textContent).toBe("Enter a valid time."),
    );
  },
);

it("marks missing fields after an invalid attempt, then lets a server refusal retry without another edit", async () => {
  const api = await mount(false);
  await change("startsAt", "09:00");
  button("save").click();
  await el.updateComplete;
  expect(field("area").error).toBe(EMPTY_REQUIRED);
  expect(field("staffRoleId").error).toBe(EMPTY_REQUIRED);
  expect(field("endsAt").error).toBe(EMPTY_REQUIRED);
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(field("area")));
  expect(button("save").disabled).toBe(true);
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  await change("area", "station:kitchen");
  await change("staffRoleId", "sous");
  await change("endsAt", "17:00");
  api.addRotaShift.mockRejectedValueOnce({
    code: "staffing.invalid",
    params: { field: "startsAt" },
  });
  button("save").click();
  await vi.waitFor(() => expect(field("startsAt").error).toBeTruthy());
  expect(button("save").disabled).toBe(false);
  expect(
    (el.shadowRoot!.querySelector("wt-form-actions")! as HTMLElement & { error: string }).error,
  ).toBe("");
  button("save").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.addRotaShift).toHaveBeenCalledTimes(2);
  el.open = true;
  await el.updateComplete;
  expect(field("area").error).toBe("");
  expect(field("endsAt").error).toBe("");
});
it("keeps a shift request refusal visible when an edit marks a field", async () => {
  const api = await mount();
  await change("endsAt", "18:00");
  api.updateRotaShift.mockRejectedValueOnce({ code: "staffing.invalid" });
  button("save").click();
  const footer = el.shadowRoot!.querySelector("wt-form-actions")!;
  await expect.poll(() => footer.error).toBe("Some of the details are not valid");
  expect(button("save").disabled).toBe(false);

  await change("endsAt", "");
  expect(field("endsAt").error).toBeTruthy();
  expect(footer.error).toBe("Some of the details are not valid");
  expect(button("save").disabled).toBe(true);
});
it("asks before deletion and before changing an open swap's person or time", async () => {
  const api = await mount(true, true);
  await change("endsAt", "18:00");
  button("save").click();
  await el.updateComplete;
  expect(api.updateRotaShift).not.toHaveBeenCalled();
  expect(el.shadowRoot!.textContent).toContain("Saving this change withdraws the open swap.");
  button("confirm").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.updateRotaShift).toHaveBeenCalledTimes(1);
  el.open = true;
  await el.updateComplete;
  await askDelete();
  expect(api.removeRotaShift).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelectorAll("wt-modal[open]")).toHaveLength(1);
  expect(deleteSummary()).toEqual(["Deleting this shift withdraws its open swaps."]);
  deletePart("delete-confirm").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.removeRotaShift).toHaveBeenCalledWith("filled", "filled-opened");
});

it("asks in the shared delete dialog with the question as heading, the irreversible line, Cancel and Delete", async () => {
  await mount();
  await askDelete();
  expect(deleteDialog()!.open).toBe(true);
  expect(deleteDialog()!.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Delete this shift?");
  expect(deleteSummary()).toEqual([]);
  expect(deleteDialog()!.shadowRoot!.querySelector("[data-irreversible]")!.textContent).toBe(
    "This can't be undone.",
  );
  expect(deletePart("delete-cancel").textContent!.trim()).toBe("Cancel");
  expect(deletePart("delete-confirm").textContent!.trim()).toBe("Delete");
  expect(deletePart("delete-confirm").variant).toBe("danger");
  expect(button("save").disabled).toBe(true);
  expect(field("endsAt").hasAttribute("disabled")).toBe(true);
});

it("asks in Spanish", async () => {
  setLocale("es");
  await mount();
  await askDelete();
  expect(deleteDialog()!.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
    STAFFING_STRINGS.es["staffing.shift.delete_question"],
  );
  expect(deleteDialog()!.shadowRoot!.querySelector("[data-irreversible]")!.textContent).toBe(
    STAFFING_STRINGS.es["staffing.shift.delete_irreversible"],
  );
  expect(deletePart("delete-cancel").textContent!.trim()).toBe(
    STAFFING_STRINGS.es["staffing.role.cancel"],
  );
  expect(deletePart("delete-confirm").textContent!.trim()).toBe(
    STAFFING_STRINGS.es["staffing.grid.delete"],
  );
});

it("shows the delete as running until the server answers, and sends it once", async () => {
  const api = await mount();
  let release!: () => void;
  api.removeRotaShift.mockImplementationOnce(
    () => new Promise<undefined>((r) => (release = () => r(undefined))),
  );
  await askDelete();
  deletePart("delete-confirm").click();
  await el.updateComplete;
  await deleteDialog()!.updateComplete;
  expect(deleteDialog()!.submitting).toBe(true);
  expect(deletePart("delete-confirm").loading).toBe(true);
  expect(deletePart("delete-cancel").disabled).toBe(true);
  deletePart("delete-confirm").click();
  release();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.removeRotaShift).toHaveBeenCalledTimes(1);
});

it("marks a removed area rather than throwing when a live snapshot retires its selection", async () => {
  const api = await mount();
  await change("endsAt", "18:00");
  el.week = { ...el.week, areas: [] };
  await el.updateComplete;
  button("save").click();
  await el.updateComplete;
  expect(field("area").error).toBeTruthy();
  expect(api.updateRotaShift).not.toHaveBeenCalled();
});
it("shows a refused delete inside the open delete dialog and allows retry", async () => {
  const api = await mount();
  api.removeRotaShift.mockRejectedValueOnce({ code: "connection.failed" });
  await askDelete();
  deletePart("delete-confirm").click();
  await expect.poll(deleteRefusal).toBe(codeMessage("connection.failed"));
  expect(el.open).toBe(true);
  expect(deleteDialog()!.open).toBe(true);
  await deleteDialog()!.updateComplete;
  expect(deletePart("delete-confirm").disabled).toBe(false);
  deletePart("delete-confirm").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.removeRotaShift).toHaveBeenCalledTimes(2);
});

it("drops a refused delete's message when the delete dialog is cancelled", async () => {
  const api = await mount();
  api.removeRotaShift.mockRejectedValueOnce({ code: "connection.failed" });
  await askDelete();
  deletePart("delete-confirm").click();
  await expect.poll(deleteRefusal).toBe(codeMessage("connection.failed"));
  deletePart("delete-cancel").click();
  await el.updateComplete;
  expect(deleteDialog()).toBeNull();
  expect(
    (el.shadowRoot!.querySelector("wt-form-actions")! as HTMLElement & { error: string }).error,
  ).toBe("");
  expect(button("delete").disabled).toBe(false);
});

it.each(["personId", "staffRoleId"])("marks a removed %s selection", async (name) => {
  const api = await mount();
  await change("endsAt", "18:00");
  el.week = name === "personId" ? { ...el.week, people: [] } : { ...el.week, staffRoles: [] };
  await el.updateComplete;
  button("save").click();
  await el.updateComplete;
  expect(field(name).error).toBeTruthy();
  expect(api.updateRotaShift).not.toHaveBeenCalled();
});
it.each([
  ["startsAt", "09:07"],
  ["endsAt", "08:00"],
])("refuses invalid business-day time %s=%s", async (name, value) => {
  const api = await mount();
  await change(name!, value!);
  button("save").click();
  await el.updateComplete;
  expect(field(name!).error).toBeTruthy();
  expect(api.updateRotaShift).not.toHaveBeenCalled();
});
it("keeps a save refusal on the form, not in the delete dialog, across a cancelled delete", async () => {
  const api = await mount();
  await change("endsAt", "18:00");
  api.updateRotaShift.mockRejectedValueOnce({ code: "staffing.invalid" });
  button("save").click();
  const footer = el.shadowRoot!.querySelector("wt-form-actions")!;
  await expect.poll(() => footer.error).toBe("Some of the details are not valid");
  await askDelete();
  expect(deleteRefusal()).toBe("");
  deletePart("delete-cancel").click();
  await el.updateComplete;
  expect(footer.error).toBe("Some of the details are not valid");
});

it("keeps a shift when deletion is cancelled", async () => {
  const api = await mount();
  await askDelete();
  deletePart("delete-cancel").click();
  await el.updateComplete;
  expect(deleteDialog()).toBeNull();
  expect(el.open).toBe(true);
  expect(api.removeRotaShift).not.toHaveBeenCalled();
  expect(button("delete").disabled).toBe(false);
});

it("paints Cancel and Delete as visible controls in the actual dialog footer", async () => {
  await mount();
  for (const label of ["Cancel", "Delete"]) {
    const control = [
      ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button"),
    ].find((b) => b.textContent!.trim() === label)!;
    await control.updateComplete;
    await vi.waitFor(() =>
      expect(
        control.shadowRoot!.querySelector("button")!.getBoundingClientRect().width,
      ).toBeGreaterThan(0),
    );
  }
});

it.each([
  ["staff_role.not_found", "staffRoleId", { staffRoleId: "head" }],
  ["staffing_area.not_found", "area", { area: "station:kitchen" }],
])("puts %s beside the field its payload names", async (code, name, params) => {
  const api = await mount();
  await change("endsAt", "18:00");
  api.updateRotaShift.mockRejectedValueOnce({ code, params });
  button("save").click();
  await vi.waitFor(() => expect(field(name as string).error).toBeTruthy());
  expect(button("save").disabled).toBe(false);
  expect(
    (el.shadowRoot!.querySelector("wt-form-actions")! as HTMLElement & { error: string }).error,
  ).toBe("");
});

it("does not offer a hidden job role for a new assignment", async () => {
  await mount(false);
  el.staffRoleId = "head";
  el.week = {
    ...el.week,
    staffRoles: el.week.staffRoles.map((r) =>
      r.id === "head" ? { ...r, hidden: true as const } : r,
    ),
  };
  await el.updateComplete;
  const role = field("staffRoleId") as HTMLElementTagNameMap["wt-combobox"];
  expect(role.options.map((o) => o.value)).not.toContain("head");
});

it("keeps the current hidden role's name and allows time edits without assigning it again", async () => {
  const api = await mount();
  el.week = {
    ...el.week,
    staffRoles: el.week.staffRoles.map((r) =>
      ["head", "sous"].includes(r.id) ? { ...r, hidden: true as const } : r,
    ),
  };
  await el.updateComplete;
  const role = field("staffRoleId") as HTMLElementTagNameMap["wt-combobox"];
  expect(role.options.find((o) => o.value === "head")).toMatchObject({
    label: "Head chef",
    disabled: true,
  });
  expect(role.options.map((option) => option.value)).not.toContain("sous");
  await change("endsAt", "18:00");
  button("save").click();
  await vi.waitFor(() => expect(api.updateRotaShift).toHaveBeenCalled());
  expect(api.updateRotaShift).toHaveBeenCalledWith(
    "filled",
    "filled-opened",
    expect.objectContaining({ endsAt: "18:00" }),
  );
});

it.each([true, false])("groups the shift areas by kind (existing %s)", async (existing) => {
  await mount(existing);
  const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=area]")!;
  expect(menu.options.map(({ label, group }) => [label, group])).toEqual([
    ["Restaurant", "Departments"],
    ["Kitchen", "Prep stations"],
  ]);
});

it("warns once when an edit overlaps another shift, but allows touching times", async () => {
  const api = await mount();
  await change("personId", "joan");
  button("save").click();
  await el.updateComplete;
  expect(api.updateRotaShift).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelectorAll("wt-modal")[1]?.textContent).toContain(
    "Already working 09:00–14:00 · Kitchen.",
  );
  await userEvent.click(button("keep"));
  await expect.poll(() => el.shadowRoot!.querySelector("[data-test=confirm]")).toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(button("save"));
  await change("startsAt", "14:00");
  button("save").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.updateRotaShift).toHaveBeenCalledTimes(1);
});

it("does not ask again for an existing clash when only the role changes", async () => {
  const api = await mount();
  el.week.shifts[1]!.personId = "ana";
  await change("staffRoleId", "sous");
  button("save").click();
  await el.updateComplete;
  expect(api.updateRotaShift).toHaveBeenCalledTimes(1);
});

it("returns to the editor when saving a confirmed clash fails", async () => {
  const api = await mount();
  api.updateRotaShift.mockRejectedValueOnce({ code: "connection.failed" });
  await change("personId", "joan");
  await userEvent.click(button("save"));
  await userEvent.click(button("confirm"));
  await expect.poll(() => api.updateRotaShift.mock.calls.length).toBe(1);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(button("save"));
});

it("returns to Save if a refresh clears the clash", async () => {
  await mount();
  await change("personId", "joan");
  await userEvent.click(button("save"));
  await expect.poll(() => button("confirm")).toBeTruthy();
  await userEvent.tab();
  el.week = { ...el.week, shifts: el.week.shifts.filter((s) => s.shiftId !== "part") };
  await el.updateComplete;
  expect(button("confirm")).toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(button("save"));
});

it("starts hand-added shifts at None without offering inheritance", async () => {
  await mount(false);
  for (const name of ["setupMinutes", "cleanupMinutes"]) {
    expect(field(name)?.value).toBe("0");
    const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      `[name=${name}]`,
    )!;
    expect(menu.options.some((option) => option.value === "")).toBe(false);
  }
});

it("keeps a shift's own times and notes and can clear cleanup independently", async () => {
  const api = await mount();
  el.open = false;
  await el.updateComplete;
  Object.assign(
    el.week.shifts.find((s) => s.shiftId === "filled")!,
    {
      setupMinutes: 30,
      setupNote: "Open",
      cleanupMinutes: 60,
      cleanupNote: "Close",
    },
  );
  el.open = true;
  await el.updateComplete;
  expect(field("cleanupMinutes")?.value).toBe("60");
  expect(field("setupNote").value).toBe("Open");
  await change("setupNote", " Open ");
  await change("cleanupNote", "Close ");
  expect(button("save").disabled).toBe(true);
  await change("cleanupNote", "Close");
  await change("setupNote", "Set tables");
  expect(button("save").disabled).toBe(false);
  await change("setupNote", "Open");
  expect(button("save").disabled).toBe(true);
  await change("cleanupMinutes", "0");
  expect(field("cleanupNote").hasAttribute("disabled")).toBe(true);
  expect(field("cleanupNote").value).toBe("");
  button("save").click();
  await vi.waitFor(() => expect(el.open).toBe(false));
  expect(api.updateRotaShift).toHaveBeenCalledWith(
    "filled",
    "filled-opened",
    expect.objectContaining({
      setupMinutes: 30,
      setupNote: "Open",
      cleanupMinutes: 0,
      cleanupNote: "",
    }),
  );
});

it("marks both lengths when setup and cleanup exceed the shift", async () => {
  const api = await mount();
  await change("setupMinutes", "300");
  await change("cleanupMinutes", "240");
  button("save").click();
  await el.updateComplete;
  expect(api.updateRotaShift).not.toHaveBeenCalled();
  expect(field("cleanupMinutes").error).toBe("Setup and cleanup exceed the shift length.");
  expect(field("setupMinutes").hasAttribute("invalid")).toBe(true);
  expect(field("setupMinutes").error).toBe("");
  await change("setupMinutes", "240");
  expect(field("cleanupMinutes").error).toBe("");
  expect(button("save").disabled).toBe(false);
});

const footer = () => el.shadowRoot!.querySelector("wt-form-actions")!;
const reload = () =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-reload]");
const deepFocus = () => {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
};
const headingFocused = () =>
  deepFocus() === el.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("h2");
const CHANGED =
  "Not saved. Someone changed this shift while you were editing. Your changes are kept until you reload.";
/** The week after another manager gave the shift to Marc. */
function givenToMarc() {
  const week = rotaWeek();
  Object.assign(week.shifts[0]!, { personId: "marc", revision: "filled-changed" });
  return week;
}
const refuse = (_: string, revision: string) =>
  revision === "filled-opened" ? Promise.reject({ code: "shift.changed" }) : Promise.resolve();

it.each([false, true])(
  "keeps what was typed when somebody else changed the shift, until Reload (week refreshed underneath: %s)",
  async (refreshed) => {
    const api = await mount();
    api.updateRotaShift.mockImplementation(refuse as never);
    api.readRota.mockImplementation(async () => givenToMarc());
    const reloaded = vi.fn();
    el.addEventListener("shift-reload", (e) => reloaded((e as CustomEvent<RotaWeek>).detail));
    expect(reload()).toBeNull();
    await change("startsAt", "08:00");
    if (refreshed) {
      el.week = givenToMarc();
      await el.updateComplete;
    }
    button("save").click();
    await expect.poll(() => footer().error).toBe(CHANGED);
    expect(api.updateRotaShift).toHaveBeenLastCalledWith(
      "filled",
      "filled-opened",
      expect.objectContaining({ personId: "ana", startsAt: "08:00" }),
    );
    expect(el.open).toBe(true);
    expect([field("personId").value, field("startsAt").value]).toEqual(["ana", "08:00"]);
    expect([reload()!.slot, reload()!.textContent!.trim()]).toEqual(["cancel", "Reload"]);
    button("save").click();
    await expect.poll(() => api.updateRotaShift.mock.calls.length).toBe(2);
    await expect.poll(() => reload()?.disabled).toBe(false);
    expect(footer().error).toBe(CHANGED);

    reload()!.click();
    await expect.poll(() => reload()).toBeNull();
    expect(api.readRota).toHaveBeenCalledExactlyOnceWith("2026-11-30");
    expect(reloaded).toHaveBeenCalledExactlyOnceWith(givenToMarc());
    expect([field("personId").value, field("startsAt").value]).toEqual(["marc", "09:00"]);
    expect(footer().error).toBe("");
    expect(button("save").disabled).toBe(true);

    await change("startsAt", "08:00");
    button("save").click();
    await expect.poll(() => el.open).toBe(false);
    expect(api.updateRotaShift).toHaveBeenLastCalledWith(
      "filled",
      "filled-changed",
      expect.objectContaining({ personId: "marc", startsAt: "08:00" }),
    );
  },
);

it("keeps a week refreshed while Reload is reading instead of Reload's older answer", async () => {
  const api = await mount();
  api.updateRotaShift.mockImplementation(refuse as never);
  let answer!: (week: RotaWeek) => void;
  api.readRota.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  let reloaded: RotaWeek | undefined;
  el.addEventListener("shift-reload", (e) => (reloaded = (e as CustomEvent<RotaWeek>).detail));
  await change("startsAt", "08:00");
  button("save").click();
  await expect.poll(reload).toBeTruthy();
  reload()!.click();
  const newer = rotaWeek();
  Object.assign(newer.shifts[0]!, { personId: "joan", revision: "filled-again" });
  el.week = newer;
  await el.updateComplete;
  answer(givenToMarc());
  await expect.poll(reload).toBeNull();
  expect([field("personId").value, field("startsAt").value]).toEqual(["joan", "09:00"]);
  expect(reloaded === newer).toBe(true);
  await change("setupMinutes", "30");
  button("save").click();
  await expect.poll(() => api.updateRotaShift.mock.calls.length).toBe(2);
  expect(api.updateRotaShift).toHaveBeenLastCalledWith(
    "filled",
    "filled-again",
    expect.objectContaining({ personId: "joan" }),
  );
});

it("closes a refused delete's question and offers Reload in the shift window", async () => {
  const api = await mount();
  api.removeRotaShift.mockImplementation(refuse as never);
  api.readRota.mockImplementation(async () => givenToMarc());
  await change("startsAt", "08:00");
  await askDelete();
  deletePart("delete-confirm").click();
  await expect.poll(deleteDialog).toBeNull();
  expect(el.open).toBe(true);
  expect(footer().error).toBe(CHANGED.replace("Not saved.", "Not deleted."));
  expect(field("startsAt").value).toBe("08:00");
  reload()!.click();
  await expect.poll(() => reload()).toBeNull();
  await askDelete();
  deletePart("delete-confirm").click();
  await expect.poll(() => el.open).toBe(false);
  expect(api.removeRotaShift.mock.calls).toEqual([
    ["filled", "filled-opened"],
    ["filled", "filled-changed"],
  ]);
});

it("moves the focus from Reload to the window's heading", async () => {
  const api = await mount();
  api.updateRotaShift.mockImplementation(refuse as never);
  api.readRota.mockImplementation(async () => givenToMarc());
  await change("startsAt", "08:00");
  button("save").click();
  await expect.poll(() => reload()?.disabled).toBe(false);
  await userEvent.click(reload()!);
  await expect.poll(reload).toBeNull();
  await expect.poll(headingFocused).toBe(true);
  expect(reload()).toBeNull();
  await change("startsAt", "08:00");
  expect(button("save").disabled).toBe(false);
});

it("puts the focus on Reload after a refused delete", async () => {
  const api = await mount();
  api.removeRotaShift.mockImplementation(refuse as never);
  await askDelete();
  await userEvent.click(deletePart("delete-confirm"));
  await expect.poll(deleteDialog).toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement === reload()).toBe(true);
  expect(deepFocus()?.localName).toBe("button");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => api.readRota.mock.calls.length).toBe(1);
});

it("has Cancel, Delete and Reload at the left and Save alone at the right", async () => {
  const api = await mount();
  api.removeRotaShift.mockImplementation(refuse as never);
  await askDelete();
  deletePart("delete-confirm").click();
  await expect.poll(reload).toBeTruthy();
  expect([...footer().children].map((b) => [b.slot, b.textContent!.trim()])).toEqual([
    ["cancel", "Cancel"],
    ["cancel", "Delete"],
    ["cancel", "Reload"],
    ["", "Save"],
  ]);
});

it.each(Object.entries(STAFFING_STRINGS))(
  "says what was refused, and that changes are kept only while something is typed: %s",
  async (locale, words) => {
    const notDeleted = words["staffing.shift.delete_changed"];
    const notSaved = words["staffing.shift.changed"];
    const kept = words["staffing.shift.changes_kept"];
    expect(new Set([notDeleted, notSaved, kept]).size).toBe(3);
    setLocale(locale);
    const api = await mount();
    api.removeRotaShift.mockImplementation(refuse as never);
    api.updateRotaShift.mockImplementation(refuse as never);
    await askDelete();
    deletePart("delete-confirm").click();
    await expect.poll(() => footer().error).toBe(notDeleted);
    await change("startsAt", "08:00");
    expect(footer().error).toBe(`${notDeleted} ${kept}`);
    button("save").click();
    await expect.poll(() => footer().error).toBe(`${notSaved} ${kept}`);
    await change("startsAt", "09:00");
    expect(footer().error).toBe(notSaved);
  },
);

it.each([
  ["save", "shift.not_found", "This shift is no longer available."],
  ["save after the overlap question", "shift.not_found", "This shift is no longer available."],
  ["delete", "roster.not_draft", "This week is already published."],
  ["delete", "shift.not_found", "This shift is no longer available."],
] as const)("offers Reload with the focus on it: %s refused with %s", async (act, code, said) => {
  const api = await mount();
  const refused = async () => Promise.reject({ code });
  api.updateRotaShift.mockImplementation(refused);
  api.removeRotaShift.mockImplementation(refused);
  if (act === "save after the overlap question") {
    await change("personId", "joan");
    await userEvent.click(button("save"));
    await userEvent.click(button("confirm"));
  } else if (act === "save") {
    await change("startsAt", "08:00");
    await userEvent.click(button("save"));
  } else {
    await askDelete();
    await userEvent.click(deletePart("delete-confirm"));
  }
  await expect.poll(() => footer().error).toBe(said);
  expect(deleteDialog()).toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement === reload()).toBe(true);
  await new Promise((done) => requestAnimationFrame(done));
  expect(el.shadowRoot!.activeElement === reload()).toBe(true);
  expect(reload()!.disabled).toBe(false);
});

it("keeps the typed time when Enter is pressed again after a refused save", async () => {
  const api = await mount();
  api.updateRotaShift.mockImplementation(refuse as never);
  api.readRota.mockImplementation(async () => givenToMarc());
  const input = field("startsAt").shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "08:00");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => reload()?.disabled).toBe(false);
  await expect.poll(() => el.shadowRoot!.activeElement === button("save")).toBe(true);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => api.updateRotaShift.mock.calls.length).toBe(2);
  expect(field("startsAt").value).toBe("08:00");
  expect(api.readRota).not.toHaveBeenCalled();
});

it("returns to Save when a confirmed clash is refused because the shift changed", async () => {
  const api = await mount();
  api.updateRotaShift.mockImplementation(refuse as never);
  await change("personId", "joan");
  await userEvent.click(button("save"));
  await userEvent.click(button("confirm"));
  await expect.poll(() => footer().error).toBe(CHANGED);
  await expect.poll(() => el.shadowRoot!.activeElement === button("save")).toBe(true);
  await new Promise((done) => requestAnimationFrame(done));
  expect(el.shadowRoot!.activeElement === button("save")).toBe(true);
});

it("keeps what was typed and Reload when the week cannot be read again", async () => {
  const api = await mount();
  api.updateRotaShift.mockImplementation(refuse as never);
  let fail!: (error: unknown) => void;
  api.readRota.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  await change("startsAt", "08:00");
  button("save").click();
  await expect.poll(reload).toBeTruthy();
  reload()!.click();
  await expect.poll(() => reload()!.loading).toBe(true);
  expect(button("save").disabled).toBe(true);
  fail({ code: "connection.failed" });
  await expect.poll(() => footer().error).toBe(codeMessage("connection.failed"));
  expect(reload()!.loading).toBe(false);
  expect(field("startsAt").value).toBe("08:00");
});

it("saves twice in a row and deletes, each time from the shift as the window reopened it", async () => {
  const api = await mount();
  const reopen = async (revision: string) => {
    await expect.poll(() => el.open).toBe(false);
    const week = rotaWeek();
    week.shifts[0]!.revision = revision;
    el.week = week;
    el.open = true;
    await el.updateComplete;
  };
  await change("startsAt", "08:00");
  button("save").click();
  await reopen("second");
  await change("startsAt", "07:00");
  button("save").click();
  await reopen("third");
  await askDelete();
  deletePart("delete-confirm").click();
  await expect.poll(() => el.open).toBe(false);
  expect((api.updateRotaShift.mock.calls as unknown[][]).map((call) => call[1])).toEqual([
    "filled-opened",
    "second",
  ]);
  expect(api.removeRotaShift).toHaveBeenCalledExactlyOnceWith("filled", "third");
});
