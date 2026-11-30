import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { CALENDAR_COLOURS } from "../hours-types.js";
import type { PeriodDialog } from "./period-dialog.js";
import "./period-dialog.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const hosts: HTMLElement[] = [];
const menus = [
  { id: "lunch", name: "Lunch", active: true, includes: ["Drinks"] },
  { id: "drinks", name: "Drinks", active: true, includes: [] },
  { id: "deli", name: "Deli", active: true, includes: [] },
  { id: "old", name: "Old menu", active: false, includes: [] },
];
const period = {
  id: "p1",
  name: "Lunch",
  colour: "blue" as const,
  menuId: "lunch",
  staffMenuIds: ["deli"],
  floorPlanSetId: null,
};
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});
async function mount(edit = false, configure?: (el: PeriodDialog) => void) {
  const el = document.createElement("period-dialog");
  el.menus = menus;
  el.departmentName = "Restaurant";
  if (edit) el.period = structuredClone(period);
  configure?.(el);
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
function field(el: PeriodDialog, name: string) {
  const control = el.shadowRoot!.querySelector<
    HTMLElement &
      Pick<
        HTMLElementTagNameMap["wt-input"],
        "value" | "required" | "error" | "disabled" | "label"
      > &
      Pick<HTMLElementTagNameMap["wt-combobox"], "values" | "options">
  >(`[name="${name}"]`);
  expect(control, `period field ${name}`).not.toBeNull();
  return control!;
}
function chooser(el: PeriodDialog) {
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
    "wt-colour-chooser[name=colour]",
  );
  expect(control, "colour chooser").not.toBeNull();
  return control!;
}
const chooserTrigger = (el: PeriodDialog) =>
  chooser(el).shadowRoot!.querySelector<HTMLButtonElement>("button.trigger")!;
const chooserPanel = (el: PeriodDialog) =>
  chooser(el).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const chooserTile = (el: PeriodDialog, colour: string) =>
  chooser(el).shadowRoot!.querySelector<HTMLButtonElement>(`[role=radio][data-value="${colour}"]`)!;
function checkedColour(el: PeriodDialog) {
  const value = chooser(el).value;
  return (CALENDAR_COLOURS as readonly string[]).includes(value) ? value : null;
}
function errorOf(el: PeriodDialog, name: string) {
  if (name !== "colour") return field(el, name).error;
  return chooser(el).error;
}
async function change(el: PeriodDialog, name: string, detail: object) {
  (name === "colour" ? chooser(el) : field(el, name)).dispatchEvent(
    new CustomEvent("wt-change", { detail, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
function save(el: PeriodDialog) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=save-period]",
  )!;
}

it("opens the required fields quiet and blocks an unchanged programmatic save", async () => {
  const el = await mount(true);
  const writes: unknown[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  expect(field(el, "name").value).toBe("Lunch");
  expect(field(el, "name").required).toBe(true);
  expect(field(el, "menuId").required).toBe(true);
  expect(checkedColour(el)).toBe("blue");
  expect(field(el, "staffMenuIds").values).toEqual(["deli"]);
  expect(save(el).variant).toBe("secondary");
  expect(save(el).disabled).toBe(true);
  save(el).click();
  await el.updateComplete;
  expect(writes).toEqual([]);
});

it("shows no end offset field", async () => {
  const el = await mount(true);
  expect(el.shadowRoot!.querySelector("[name=endOffsetMinutes]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=offset-explanation]")).toBeNull();
  expect(save(el).disabled).toBe(true);
});

it("a save sends no end offset", async () => {
  const sent: { periodId: string | null; input: Record<string, unknown> }[] = [];
  const listen = (el: PeriodDialog) =>
    el.addEventListener("period-save", (e) => sent.push((e as CustomEvent).detail));
  const fresh = await mount();
  listen(fresh);
  await change(fresh, "name", { value: "Dinner" });
  await change(fresh, "menuId", { value: "lunch" });
  save(fresh).click();
  await fresh.updateComplete;
  fresh.remove();
  const stored = await mount(true);
  listen(stored);
  await change(stored, "name", { value: "Late lunch" });
  save(stored).click();
  await stored.updateComplete;
  expect(sent.map(({ periodId }) => periodId)).toEqual([null, "p1"]);
  for (const { input } of sent) expect(Object.keys(input)).not.toContain("endOffsetMinutes");
});

it("headed Edit period · Restaurant for a period and Add period · Restaurant for a new one", async () => {
  const edit = await mount(true);
  expect(edit.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Edit period · Restaurant");
  edit.remove();
  const fresh = await mount();
  expect(fresh.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Add period · Restaurant");
});

it("shows what the chosen customer menu includes under it, and nothing for a menu that includes none", async () => {
  const el = await mount(true);
  el.menus = [
    { id: "lunch", name: "Lunch", active: true, includes: ["Desserts", "Drinks"] },
    { id: "desserts", name: "Desserts", active: true, includes: [] },
    { id: "drinks", name: "Drinks", active: true, includes: [] },
  ];
  await el.updateComplete;
  const includes = () => el.shadowRoot!.querySelector("[data-test=menu-includes]");
  expect(includes()).not.toBeNull();
  expect(includes()!.textContent!.trim()).toBe("Includes Desserts, Drinks");
  await change(el, "menuId", { value: "desserts" });
  expect(includes()).toBeNull();
});

it("orders Name, Colour, Customer menu, Staff-only menus, in English and Spanish", async () => {
  const el = await mount(true);
  const order = () =>
    [...el.shadowRoot!.querySelectorAll("[name]")].map((node) => node.getAttribute("name"));
  expect(order()).toEqual(["name", "colour", "menuId", "staffMenuIds"]);
  expect(field(el, "menuId").label).toBe("Customer menu");
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(field(el, "menuId").label).toBe(VENUE_SERVICE_STRINGS.es["period.customer_menu"]);
  expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Editar periodo · Restaurant");
  expect(el.shadowRoot!.querySelector("[data-test=menu-includes]")!.textContent!.trim()).toBe(
    "Incluye Drinks",
  );
});

it("offers active customer menus by name and excludes the customer choice from staff menus", async () => {
  const el = await mount(true);
  expect(field(el, "menuId").options).toEqual([
    { value: "lunch", label: "Lunch" },
    { value: "drinks", label: "Drinks" },
    { value: "deli", label: "Deli" },
  ]);
  expect(field(el, "staffMenuIds").options.map((o) => o.value)).toEqual(["drinks", "deli"]);
  await change(el, "menuId", { value: "deli" });
  expect(field(el, "staffMenuIds").values).toEqual([]);
  expect(field(el, "staffMenuIds").options.map((o) => o.value)).toEqual(["lunch", "drinks"]);
});

it("sends the changed period's trimmed name, colour and staff menus once", async () => {
  const el = await mount();
  const writes: unknown[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "name", { value: "  Dinner  " });
  await change(el, "menuId", { value: "lunch" });
  await change(el, "colour", { value: "green" });
  await change(el, "staffMenuIds", { values: ["deli", "drinks"] });
  expect(save(el).variant).toBe("primary");
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await el.updateComplete;
  expect(writes).toEqual([
    {
      periodId: null,
      input: {
        name: "Dinner",
        colour: "green",
        menuId: "lunch",
        staffMenuIds: ["deli", "drinks"],
      },
    },
  ]);
});

it("marks every missing required field after submission and rechecks until corrected", async () => {
  const el = await mount();
  await change(el, "colour", { value: "green" });
  save(el).click();
  await el.updateComplete;
  expect(field(el, "name").error).toBe("Enter a name.");
  expect(field(el, "menuId").error).toBe("Choose a menu.");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("Correct the highlighted fields to continue.");
  expect(save(el).disabled).toBe(true);
  await change(el, "name", { value: "Dinner" });
  expect(field(el, "name").error).toBe("");
  expect(save(el).disabled).toBe(true);
  await change(el, "menuId", { value: "lunch" });
  expect(save(el).disabled).toBe(false);
});

it("reopens Edit quietly after Add was refused by its own checks", async () => {
  const el = await mount();
  await change(el, "colour", { value: "green" });
  save(el).click();
  await el.updateComplete;
  expect(field(el, "name").error).toBe("Enter a name.");
  el.open = false;
  await el.updateComplete;
  el.period = structuredClone(period);
  el.open = true;
  await el.updateComplete;
  await change(el, "name", { value: "" });
  expect(field(el, "name").error).toBe("");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("");
});

it.each(["name", "colour", "menuId", "staffMenuIds"])(
  "places a server refusal under %s and keeps retry enabled",
  async (name) => {
    const el = await mount(true);
    await change(el, "name", { value: "Dinner" });
    el.refusal = { code: "menu_period.invalid", params: { field: name } };
    await el.updateComplete;
    expect(errorOf(el, name)).toBe("Check this value.");
    expect(save(el).disabled).toBe(false);
    const detail =
      name === "staffMenuIds"
        ? { values: [] }
        : { value: name === "name" ? "Evening" : name === "colour" ? "green" : "drinks" };
    await change(el, name, detail);
    expect(errorOf(el, name)).toBe("");
  },
);

it("names a duplicate under Name and maps a missing menu by the submitted menu id", async () => {
  const el = await mount(true);
  await change(el, "name", { value: "Dinner" });
  save(el).click();
  el.refusal = { code: "menu_period.name_taken" };
  await el.updateComplete;
  expect(field(el, "name").error).toBe("Another period of this department already has this name.");
  el.refusal = { code: "menu.not_found", params: { menuId: "deli" } };
  await el.updateComplete;
  expect(field(el, "staffMenuIds").error).toBe("Choose active menus.");
  expect(field(el, "menuId").error).toBe("");
});

it("shows an unnamed refusal once at the bottom, keeps values and blocks only while busy", async () => {
  const el = await mount(true);
  await change(el, "name", { value: "Dinner" });
  el.refusal = { code: "connection.failed" };
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("This could not be saved. Try again.");
  expect(field(el, "name").value).toBe("Dinner");
  expect(save(el).disabled).toBe(false);
  el.busy = true;
  await el.updateComplete;
  expect(save(el).variant).toBe("primary");
  expect(save(el).disabled).toBe(true);
  expect(field(el, "name").disabled).toBe(true);
});

it("compares staff selections by values and resets when a different period opens", async () => {
  const el = await mount(true);
  await change(el, "staffMenuIds", { values: ["deli", "drinks"] });
  save(el).click();
  expect(
    el.commitSubmitted({
      name: "Lunch",
      colour: "blue",
      menuId: "lunch",
      staffMenuIds: ["drinks", "deli"],
    }),
  ).toBe(true);
  await el.updateComplete;
  expect(save(el).variant).toBe("secondary");
  el.period = { ...period, id: "p2", name: "Evening" };
  await el.updateComplete;
  expect(field(el, "name").value).toBe("Evening");
  expect(save(el).disabled).toBe(true);
});

it("Enter on the native name field submits the changed period", async () => {
  const el = await mount(true);
  const writes: unknown[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "name", { value: "Dinner" });
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  await control.updateComplete;
  control
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await el.updateComplete;
  expect(writes).toEqual([
    {
      periodId: "p1",
      input: {
        name: "Dinner",
        colour: "blue",
        menuId: "lunch",
        staffMenuIds: ["deli"],
      },
    },
  ]);
});

it("draws Save in the footer and a native click submits the changed period", async () => {
  const el = await mount(true);
  const writes: unknown[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "name", { value: "Dinner" });
  const modal = el.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  await expect
    .poll(() => modal.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!.open)
    .toBe(true);
  await save(el).updateComplete;
  const native = save(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!;
  expect(native.getBoundingClientRect().width).toBeGreaterThan(0);
  await userEvent.click(native);
  expect(writes).toEqual([
    {
      periodId: "p1",
      input: {
        name: "Dinner",
        colour: "blue",
        menuId: "lunch",
        staffMenuIds: ["deli"],
      },
    },
  ]);
});

it("Cancel closes without a coordinator, and reopening clears earlier edits and errors", async () => {
  const el = await mount(true);
  await change(el, "name", { value: "Dinner" });
  el.refusal = { code: "menu_period.name_taken" };
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  await expect.poll(() => el.open).toBe(false);
  el.period = undefined;
  el.open = true;
  await el.updateComplete;
  expect(field(el, "name").value).toBe("");
  expect(field(el, "name").error).toBe("");
  expect(save(el).disabled).toBe(true);
});

it.each([
  ["menu_period.not_found", "This period no longer exists."],
  ["department.not_found", "This department no longer exists."],
])("places %s at the bottom rather than on a field", async (code, message) => {
  const el = await mount(true);
  await change(el, "name", { value: "Dinner" });
  el.refusal = { code };
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe(message);
  expect(field(el, "name").error).toBe("");
  expect(save(el).disabled).toBe(false);
});

it("maps a refused customer menu before a submission, but an unrelated menu stays at the bottom", async () => {
  const el = await mount(true);
  await change(el, "name", { value: "Dinner" });
  el.refusal = { code: "menu.not_found", params: { menuId: "lunch" } };
  await el.updateComplete;
  expect(field(el, "menuId").error).toBe("Choose active menus.");
  expect(field(el, "staffMenuIds").error).toBe("");
  await change(el, "colour", { value: "green" });
  expect(field(el, "menuId").error).toBe("Choose active menus.");
  el.refusal = { code: "menu.not_found", params: { menuId: "other" } };
  await el.updateComplete;
  expect(field(el, "menuId").error).toBe("");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("This could not be saved. Try again.");
});

it("a stored colour outside the palette is refused by the form's own check", async () => {
  const el = document.createElement("period-dialog");
  el.menus = menus;
  el.departmentName = "Restaurant";
  el.period = { ...structuredClone(period), colour: "beige" as never };
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  const writes: unknown[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  expect(checkedColour(el)).toBeNull();
  await change(el, "name", { value: "Dinner" });
  save(el).click();
  await el.updateComplete;
  expect(errorOf(el, "colour")).toBe("Choose a colour.");
  expect(writes).toEqual([]);
  expect(save(el).disabled).toBe(true);
  await change(el, "colour", { value: "green" });
  expect(errorOf(el, "colour")).toBe("");
  expect(save(el).disabled).toBe(false);
});

it("colour is the shared chooser of the period colours; choosing one makes Save ready", async () => {
  const el = await mount(true);
  expect(chooser(el).label).toBe("Colour");
  expect(chooser(el).choices.map((choice) => [choice.value, choice.label])).toEqual([
    ["red", "Red"],
    ["orange", "Orange"],
    ["amber", "Amber"],
    ["yellow", "Yellow"],
    ["lime", "Lime"],
    ["green", "Green"],
    ["teal", "Teal"],
    ["cyan", "Cyan"],
    ["sky", "Sky"],
    ["blue", "Blue"],
    ["indigo", "Indigo"],
    ["purple", "Purple"],
    ["magenta", "Magenta"],
    ["pink", "Pink"],
    ["brown", "Brown"],
    ["grey", "Grey"],
  ]);
  expect(chooser(el).value).toBe("blue");
  expect(save(el).disabled).toBe(true);
  await change(el, "colour", { value: "green" });
  expect(chooser(el).value).toBe("green");
  expect(save(el).variant).toBe("primary");
  expect(save(el).disabled).toBe(false);
});

it("a pointer opens the colour chooser and picks green, which Save sends", async () => {
  const el = await mount(true);
  const writes: { input: { colour: string } }[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await userEvent.click(chooserTrigger(el));
  await expect.poll(() => chooserPanel(el).matches(":popover-open")).toBe(true);
  await userEvent.click(chooserTile(el, "green"));
  await el.updateComplete;
  expect(chooser(el).value).toBe("green");
  expect(save(el).variant).toBe("primary");
  expect(save(el).disabled).toBe(false);
  await userEvent.click(save(el));
  await el.updateComplete;
  expect(writes).toHaveLength(1);
  expect(writes[0]!.input.colour).toBe("green");
});

it("Escape with the colour panel open closes only the panel, and the dialog stays", async () => {
  const el = await mount(true);
  await userEvent.click(chooserTrigger(el));
  await expect.poll(() => chooserPanel(el).matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await el.updateComplete;
  expect(chooserPanel(el).matches(":popover-open")).toBe(false);
  expect(el.open).toBe(true);
  expect(el.shadowRoot!.querySelector("wt-modal")).not.toBeNull();
  expect(chooser(el).shadowRoot!.activeElement).toBe(chooserTrigger(el));
});

it("the colour chooser is required and draws its mark", async () => {
  const el = await mount(true);
  expect(chooser(el).required).toBe(true);
  await chooser(el).updateComplete;
  expect(chooser(el).shadowRoot!.querySelector("[data-required]")).not.toBeNull();
});

it("the keyboard opens the colour chooser, an arrow chooses the next colour and Escape closes it", async () => {
  const el = await mount(true);
  chooserTrigger(el).focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(() => chooserPanel(el).matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{ArrowRight}");
  await el.updateComplete;
  await userEvent.keyboard("{Escape}");
  await el.updateComplete;
  expect(chooserPanel(el).matches(":popover-open")).toBe(false);
  expect(checkedColour(el)).toBe("indigo");
  expect(save(el).disabled).toBe(false);
});

it("with no colour chosen, the chooser shows none and its first tile is the tab stop", async () => {
  const el = document.createElement("period-dialog");
  el.menus = menus;
  el.departmentName = "Restaurant";
  el.period = { ...structuredClone(period), colour: "beige" as never };
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  expect(checkedColour(el)).toBeNull();
  await userEvent.click(chooserTrigger(el));
  await expect.poll(() => chooserPanel(el).matches(":popover-open")).toBe(true);
  expect(
    [
      "red",
      "orange",
      "amber",
      "yellow",
      "lime",
      "green",
      "teal",
      "cyan",
      "sky",
      "blue",
      "indigo",
      "purple",
      "magenta",
      "pink",
      "brown",
      "grey",
    ].map((colour) => chooserTile(el, colour).tabIndex),
  ).toEqual([0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]);
});

it("a Save refused only for its colour moves focus to the colour field", async () => {
  const el = document.createElement("period-dialog");
  el.menus = menus;
  el.departmentName = "Restaurant";
  el.period = { ...structuredClone(period), colour: "beige" as never };
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  await change(el, "name", { value: "Dinner" });
  save(el).click();
  await expect.poll(() => chooser(el).shadowRoot!.activeElement).toBe(chooserTrigger(el));
});

it("a refusal naming colour shows on the colour field", async () => {
  const el = await mount(true);
  await change(el, "name", { value: "Dinner" });
  el.refusal = { code: "menu_period.invalid", params: { field: "colour" } };
  await el.updateComplete;
  expect(chooser(el).error).toBe("Check this value.");
  await chooser(el).updateComplete;
  expect(chooserTrigger(el).getAttribute("aria-invalid")).toBe("true");
});

it("no Floor plan field when adding or editing, and a save sends no floor plan", async () => {
  const el = await mount(true);
  const writes: { input: object }[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  const fresh = await mount();
  const edit = await mountEdit(() => {});
  for (const dialog of [el, fresh, edit]) {
    expect(dialog.shadowRoot!.querySelector("[name=floorPlanId]")).toBeNull();
    expect(dialog.shadowRoot!.innerHTML).not.toContain("Floor plan");
  }
  await change(el, "name", { value: "Dinner" });
  save(el).click();
  await el.updateComplete;
  expect(writes).toHaveLength(1);
  expect(Object.keys(writes[0]!.input).sort()).toEqual([
    "colour",
    "menuId",
    "name",
    "staffMenuIds",
  ]);
  setLocale("es");
  for (const dialog of [el, fresh, edit]) {
    dialog.requestUpdate();
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelector("[name=floorPlanId]")).toBeNull();
    expect(dialog.shadowRoot!.innerHTML).not.toContain(
      VENUE_SERVICE_STRINGS.es["period.floor_plan"],
    );
  }
});

it("committing an input without colour keeps the submitted colour as the saved baseline", async () => {
  const el = await mount(true);
  await change(el, "name", { value: "Dinner" });
  save(el).click();
  expect(el.commitSubmitted({ name: "Dinner", menuId: "lunch", staffMenuIds: ["deli"] })).toBe(
    true,
  );
  await el.updateComplete;
  expect(save(el).variant).toBe("secondary");
  expect(checkedColour(el)).toBe("blue");
});

it("an included menu absent from a read still leaves the customer menu selectable", async () => {
  const el = await mount(true);
  el.menus = [{ id: "lunch", name: "Lunch", active: true, includes: ["missing"] }];
  await el.updateComplete;
  expect(field(el, "menuId").options).toEqual([{ value: "lunch", label: "Lunch" }]);
  expect(el.shadowRoot!.querySelector("[data-test=menu-includes]")!.textContent!.trim()).toBe(
    "Includes missing",
  );
});

it("departed controls cannot edit, submit or close a reopened period", async () => {
  const el = await mount(true);
  const oldName = field(el, "name");
  const oldColour = chooser(el);
  const oldMenu = field(el, "menuId");
  const oldStaffMenus = field(el, "staffMenuIds");
  const oldSave = save(el);
  const oldCancel = el.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!;
  const oldModal = el.shadowRoot!.querySelector("wt-modal")!;
  el.open = false;
  await el.updateComplete;
  el.period = { ...period, id: "p2", name: "Evening" };
  el.open = true;
  await el.updateComplete;
  await change(el, "name", { value: "Evening changed" });
  const writes: unknown[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  oldName.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Stale" } }));
  oldColour.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "red" } }));
  oldMenu.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "drinks" } }));
  oldStaffMenus.dispatchEvent(new CustomEvent("wt-change", { detail: { values: [] } }));
  oldSave.click();
  oldCancel.click();
  oldModal.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  oldModal.dispatchEvent(new CustomEvent("wt-close"));
  await el.updateComplete;
  expect(el.open).toBe(true);
  expect(field(el, "name").value).toBe("Evening changed");
  expect(checkedColour(el)).toBe("blue");
  expect(field(el, "menuId").value).toBe("lunch");
  expect(field(el, "staffMenuIds").values).toEqual(["deli"]);
  expect(writes).toEqual([]);
});

it("labels its submit with submitLabel when one is given, else Save", async () => {
  const el = await mount();
  expect(save(el).textContent!.trim()).toBe("Save");
  el.submitLabel = "Add and paint with it";
  await el.updateComplete;
  expect(save(el).textContent!.trim()).toBe("Add and paint with it");
});

const seasons = [
  { id: "summer", startsOn: "06-01", colour: "amber" },
  { id: "winter", startsOn: "12-01", colour: "blue" },
  { id: "spring", startsOn: "03-01", colour: "green" },
];
async function mountEdit(setup: (el: PeriodDialog) => void) {
  const el = await mount(true);
  el.open = false;
  await el.updateComplete;
  setup(el);
  el.open = true;
  await el.updateComplete;
  return el;
}
function paintedChips(el: PeriodDialog) {
  return [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=painted-in] .chip")].map(
    (chip) => ({
      text: chip.textContent!.trim(),
      tag: chip.localName,
      href: chip.getAttribute("href"),
      tint: chip.getAttribute("data-tint"),
      special: chip.hasAttribute("data-special-day"),
    }),
  );
}

it("Open in shows season chips in the order given with their tints, then special days; as links when paintedInLinks, plain otherwise", async () => {
  const paintedIn = {
    seasons: [
      { id: "winter", name: "Winter" },
      { id: "summer", name: "Summer" },
    ],
    specialDays: [{ id: "sd1", name: "Company dinners" }],
  };
  const el = await mountEdit((el) => {
    el.paintedIn = paintedIn;
    el.seasons = seasons;
    el.departmentId = "restaurant";
    el.paintedInLinks = true;
  });
  expect(
    el.shadowRoot!.querySelector("[data-test=painted-in]")!.textContent!.includes("Open in"),
  ).toBe(true);
  expect(paintedChips(el)).toEqual([
    {
      text: "Winter",
      tag: "a",
      href: "/opening-hours/view/season/season/winter/department/restaurant?back=/periods",
      tint: "blue",
      special: false,
    },
    {
      text: "Summer",
      tag: "a",
      href: "/opening-hours/view/season/season/summer/department/restaurant?back=/periods",
      tint: "amber",
      special: false,
    },
    {
      text: "Company dinners",
      tag: "a",
      href: "/opening-hours/view/special-day/special-day/sd1?back=/periods",
      tint: null,
      special: true,
    },
  ]);
  for (const chip of el.shadowRoot!.querySelectorAll("[data-test=painted-in] a.chip"))
    expect(getComputedStyle(chip).textDecorationLine).toBe("none");
  const winter = el.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=painted-in] a.chip")!;
  expect(winter.getAttribute("aria-label")).toBe("Lunch in Winter");
  expect(winter.getBoundingClientRect().height).toBeGreaterThanOrEqual(28);
  el.paintedInLinks = false;
  await el.updateComplete;
  expect(paintedChips(el).map(({ tag, href }) => ({ tag, href }))).toEqual([
    { tag: "span", href: null },
    { tag: "span", href: null },
    { tag: "span", href: null },
  ]);
  expect(paintedChips(el).map(({ tint }) => tint)).toEqual(["blue", "amber", null]);
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(
    el
      .shadowRoot!.querySelector("[data-test=painted-in]")!
      .textContent!.includes(VENUE_SERVICE_STRINGS.es["period.painted_in"]),
  ).toBe(true);
});

it("a season chip whose season is not in seasons stays a season chip, untinted", async () => {
  const el = await mountEdit((el) => {
    el.paintedIn = {
      seasons: [{ id: "autumn", name: "Autumn" }],
      specialDays: [{ id: "sd1", name: "Company dinners" }],
    };
    el.departmentId = "restaurant";
  });
  expect(paintedChips(el).map(({ text, tint, special }) => ({ text, tint, special }))).toEqual([
    { text: "Autumn", tint: null, special: false },
    { text: "Company dinners", tint: null, special: true },
  ]);
});

it("Open in draws plain chips when links are asked for but no department is given", async () => {
  const el = await mountEdit((el) => {
    el.paintedIn = {
      seasons: [{ id: "winter", name: "Winter" }],
      specialDays: [{ id: "sd1", name: "Company dinners" }],
    };
    el.seasons = seasons;
    el.paintedInLinks = true;
  });
  expect(paintedChips(el).map(({ text, tag, href }) => ({ text, tag, href }))).toEqual([
    { text: "Winter", tag: "span", href: null },
    { text: "Company dinners", tag: "span", href: null },
  ]);
});

it("a period painted nowhere says Nowhere yet", async () => {
  const el = await mountEdit((el) => {
    el.paintedIn = { seasons: [], specialDays: [] };
    el.seasons = seasons;
    el.departmentId = "restaurant";
  });
  const note = () => el.shadowRoot!.querySelector("[data-test=not-painted]");
  expect(note()?.textContent?.trim()).toBe("Nowhere yet");
  expect(paintedChips(el)).toEqual([]);
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(note()?.textContent?.trim()).toBe(VENUE_SERVICE_STRINGS.es["period.not_painted"]);
});

it("no Open in section while paintedIn is not given, nor when adding", async () => {
  const edit = await mount(true);
  expect(edit.shadowRoot!.querySelector("[data-test=painted-in]")).toBeNull();
  expect(edit.shadowRoot!.querySelector("[data-test=not-painted]")).toBeNull();
  edit.remove();
  const add = await mount();
  add.open = false;
  await add.updateComplete;
  add.paintedIn = { seasons: [], specialDays: [] };
  add.open = true;
  await add.updateComplete;
  expect(add.shadowRoot!.querySelector("[data-test=painted-in]")).toBeNull();
  expect(add.shadowRoot!.querySelector("[data-test=not-painted]")).toBeNull();
});

const departments = [
  {
    id: "restaurant",
    name: "Restaurant",
    colourUsers: [
      { name: "Lunch", colour: "red" },
      { name: "Dinner", colour: "orange" },
    ],
  },
  { id: "bar", name: "Bar", colourUsers: [{ name: "All day", colour: "red" }] },
];
async function mountAdd(list: typeof departments | (typeof departments)[number][]) {
  const el = document.createElement("period-dialog");
  el.menus = menus;
  el.departments = list;
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

it("from the Periods page, Add asks for the department first, preselects a lone department, and sends it", async () => {
  const el = await mountAdd([departments[1]!]);
  const names = [...el.shadowRoot!.querySelectorAll("[name]")].map((n) => n.getAttribute("name"));
  expect(names[0]).toBe("departmentId");
  expect(field(el, "departmentId").required).toBe(true);
  expect(field(el, "departmentId").label).toBe("Department");
  expect(field(el, "departmentId").value).toBe("bar");
  expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Add period");
  const writes: { departmentId?: string; input: object }[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "name", { value: "Dinner" });
  await change(el, "menuId", { value: "lunch" });
  save(el).click();
  await el.updateComplete;
  expect(writes).toHaveLength(1);
  expect(writes[0]!.departmentId).toBe("bar");
  expect(writes[0]!.input).toEqual({
    name: "Dinner",
    colour: "blue",
    menuId: "lunch",
    staffMenuIds: [],
  });
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
    VENUE_SERVICE_STRINGS.es["period.add"],
  );
});

it("with two departments, the preselected colour follows the department chosen until a colour is picked; after a pick, changing department keeps it", async () => {
  const el = await mountAdd([
    { ...departments[0]!, colourUsers: [{ name: "Lunch", colour: "blue" }] },
    departments[1]!,
  ]);
  expect(field(el, "departmentId").value).toBe("");
  await change(el, "departmentId", { value: "restaurant" });
  expect(checkedColour(el)).toBe("green");
  await change(el, "departmentId", { value: "bar" });
  expect(checkedColour(el)).toBe("blue");
  await change(el, "colour", { value: "purple" });
  await change(el, "departmentId", { value: "restaurant" });
  expect(checkedColour(el)).toBe("purple");
});

it("a missing department marks the field after Save and keeps Save disabled until chosen", async () => {
  const el = await mountAdd(departments);
  await change(el, "name", { value: "Dinner" });
  await change(el, "menuId", { value: "lunch" });
  save(el).click();
  await el.updateComplete;
  expect(field(el, "departmentId").error).toBe("Choose a department.");
  expect(save(el).disabled).toBe(true);
  await change(el, "departmentId", { value: "bar" });
  expect(field(el, "departmentId").error).toBe("");
  expect(save(el).disabled).toBe(false);
});

it("a chosen department dropped from the list counts as no choice: Save marks it, keeps the other values and stays disabled until one is chosen", async () => {
  const el = await mountAdd(departments);
  const writes: { departmentId?: string }[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "departmentId", { value: "bar" });
  await change(el, "name", { value: "Dinner" });
  await change(el, "menuId", { value: "lunch" });
  el.departments = [departments[0]!];
  await el.updateComplete;
  save(el).click();
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(field(el, "departmentId").error).toBe("Choose a department.");
  expect(save(el).disabled).toBe(true);
  expect(field(el, "name").value).toBe("Dinner");
  expect(field(el, "menuId").value).toBe("lunch");
  await change(el, "departmentId", { value: "restaurant" });
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await el.updateComplete;
  expect(writes.map(({ departmentId }) => departmentId)).toEqual(["restaurant"]);
});

it("a department.not_found refusal for the chosen department shows under Department, and choosing again clears it", async () => {
  const el = await mountAdd(departments);
  await change(el, "departmentId", { value: "bar" });
  await change(el, "name", { value: "Dinner" });
  await change(el, "menuId", { value: "lunch" });
  save(el).click();
  el.refusal = { code: "department.not_found", params: { departmentId: "bar" } };
  await el.updateComplete;
  const bottom = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error;
  expect(field(el, "departmentId").error).toBe("This department no longer exists.");
  expect(bottom()).not.toContain("This department no longer exists.");
  expect(field(el, "name").error).toBe("");
  await change(el, "departmentId", { value: "restaurant" });
  expect(field(el, "departmentId").error).toBe("");
  expect(bottom()).toBe("");
});

const usedBy = (el: PeriodDialog) =>
  Object.fromEntries(chooser(el).choices.map((choice) => [choice.value, choice.usedBy ?? []]));

it("adding, the chooser names the periods that use each colour, and the new period starts on the first unused one", async () => {
  const el = document.createElement("period-dialog");
  el.menus = menus;
  el.departmentName = "Restaurant";
  el.colourUsers = [
    { name: "Lunch", colour: "red" },
    { name: "Dinner", colour: "orange" },
  ];
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  expect(usedBy(el)).toEqual({
    red: ["Lunch"],
    orange: ["Dinner"],
    amber: [],
    yellow: [],
    lime: [],
    green: [],
    teal: [],
    cyan: [],
    sky: [],
    blue: [],
    indigo: [],
    purple: [],
    magenta: [],
    pink: [],
    brown: [],
    grey: [],
  });
  expect(checkedColour(el)).toBe("blue");
});

it("with two departments, no colour is marked until one is chosen, then the chosen department's periods are", async () => {
  const el = await mountAdd(departments);
  expect(usedBy(el)).toEqual({
    red: [],
    orange: [],
    amber: [],
    yellow: [],
    lime: [],
    green: [],
    teal: [],
    cyan: [],
    sky: [],
    blue: [],
    indigo: [],
    purple: [],
    magenta: [],
    pink: [],
    brown: [],
    grey: [],
  });
  await change(el, "departmentId", { value: "restaurant" });
  expect(usedBy(el).red).toEqual(["Lunch"]);
  expect(usedBy(el).orange).toEqual(["Dinner"]);
  await change(el, "departmentId", { value: "bar" });
  expect(usedBy(el).red).toEqual(["All day"]);
  expect(usedBy(el).orange).toEqual([]);
});

it("in Spanish a marked tile is named by its colour and the period using it", async () => {
  setLocale("es");
  try {
    const el = await mountAdd([departments[0]!]);
    await chooser(el).updateComplete;
    expect(chooserTile(el, "red").getAttribute("aria-label")).toBe("Rojo, en uso por Lunch");
  } finally {
    setLocale("en");
  }
});

it("typing in another field keeps the chooser's choices; a language change rebuilds their labels", async () => {
  const el = await mountAdd(departments);
  await change(el, "departmentId", { value: "restaurant" });
  const before = chooser(el).choices;
  const label = chooser(el).usedByLabel;
  await change(el, "name", { value: "Brunch" });
  expect(chooser(el).choices).toBe(before);
  expect(chooser(el).usedByLabel).toBe(label);
  setLocale("es");
  try {
    el.requestUpdate();
    await el.updateComplete;
    expect(chooser(el).choices).not.toBe(before);
    expect(chooser(el).choices.map((choice) => [choice.value, choice.label])).toEqual([
      ["red", "Rojo"],
      ["orange", "Naranja"],
      ["amber", "Ámbar"],
      ["yellow", "Amarillo"],
      ["lime", "Lima"],
      ["green", "Verde"],
      ["teal", "Turquesa"],
      ["cyan", "Cian"],
      ["sky", "Celeste"],
      ["blue", "Azul"],
      ["indigo", "Índigo"],
      ["purple", "Morado"],
      ["magenta", "Magenta"],
      ["pink", "Rosa"],
      ["brown", "Marrón"],
      ["grey", "Gris"],
    ]);
  } finally {
    setLocale("en");
  }
});

it("typing a name before a department is chosen keeps the chooser's choices", async () => {
  const el = await mountAdd(departments);
  const before = chooser(el).choices;
  await change(el, "name", { value: "Brunch" });
  expect(chooser(el).choices).toBe(before);
});

/** As the server lists them: Bar has no zone with a table, so it is absent. */
const floorPlans = [
  {
    id: "restaurant",
    sets: [
      { id: "house", name: "House", isDefault: true },
      { id: "banquet", name: "Banquet", isDefault: false },
      { id: "dinner", name: "Dinner", isDefault: false },
    ],
  },
];
const barSets = [{ id: "bar-standard", name: "Standard", isDefault: true }];
async function mountPlanned(floorPlanSetId: string | null = null, departmentId = "restaurant") {
  return mountEdit((el) => {
    el.period = { ...structuredClone(period), floorPlanSetId };
    el.departmentId = departmentId;
    el.floorPlans = floorPlans;
  });
}
it("draws Floor plan after Staff-only menus and before Open in, not required, for a department with tables", async () => {
  const el = await mountEdit((dialog) => {
    dialog.period = { ...structuredClone(period), floorPlanSetId: null };
    dialog.departmentId = "restaurant";
    dialog.floorPlans = floorPlans;
    dialog.paintedIn = { seasons: [], specialDays: [] };
  });
  const order = [...el.shadowRoot!.querySelectorAll("[name], [data-test=painted-in]")].map(
    (node) => node.getAttribute("name") ?? node.getAttribute("data-test"),
  );
  expect(order).toEqual([
    "name",
    "colour",
    "menuId",
    "staffMenuIds",
    "floorPlanSetId",
    "painted-in",
  ]);
  expect(field(el, "floorPlanSetId").label).toBe("Floor plan");
  expect(field(el, "floorPlanSetId").required).toBe(false);
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(field(el, "floorPlanSetId").label).toBe(VENUE_SERVICE_STRINGS.es["period.floor_plan"]);
});

it("offers inheritance first and each set under its own ID", async () => {
  const el = await mountPlanned();
  const control = field(el, "floorPlanSetId");
  expect(control.options).toEqual([
    { value: "", label: "Inherit: House", valueLabel: "House", inherited: true },
    { value: "house", label: "House" },
    { value: "banquet", label: "Banquet" },
    { value: "dinner", label: "Dinner" },
  ]);
  expect(control.value).toBe("");
  expect(control.hasAttribute("show-empty-option")).toBe(false);
  expect((control as unknown as HTMLElementTagNameMap["wt-combobox"]).inheritedSuffix).toBe(
    "inherited",
  );
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(field(el, "floorPlanSetId").options[0]).toEqual({
    value: "",
    label: VENUE_SERVICE_STRINGS.es["inherit.value"].replace("{value}", "House"),
    valueLabel: "House",
    inherited: true,
  });
});

it("names a default called Standard in English and Spanish", async () => {
  const el = await mountPlanned(null, "bar");
  el.floorPlans = [{ id: "bar", sets: barSets }];
  await el.updateComplete;
  expect(field(el, "floorPlanSetId").options).toEqual([
    { value: "", label: "Inherit: Standard", valueLabel: "Standard", inherited: true },
    { value: "bar-standard", label: "Standard" },
  ]);
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(field(el, "floorPlanSetId").options[0]!.label).toBe(
    VENUE_SERVICE_STRINGS.es["inherit.value"].replace("{value}", "Standard"),
  );
});

it("no Floor plan field for a department with no zone holding tables, nor with no read of the sets", async () => {
  const bar = await mountPlanned(null, "bar");
  expect(bar.shadowRoot!.querySelector("[name=floorPlanSetId]")).toBeNull();
  const unread = await mountEdit((el) => {
    el.period = { ...structuredClone(period), floorPlanSetId: null };
    el.departmentId = "restaurant";
  });
  expect(unread.shadowRoot!.querySelector("[name=floorPlanSetId]")).toBeNull();
  const writes: { input: object }[] = [];
  bar.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(bar, "name", { value: "Evening" });
  save(bar).click();
  await bar.updateComplete;
  expect(writes).toHaveLength(1);
  expect(writes[0]!.input).not.toHaveProperty("floorPlanSetId");
});

it("saves an alternative, inheritance, and the fixed default distinctly", async () => {
  const el = await mountPlanned("dinner");
  expect(field(el, "floorPlanSetId").value).toBe("dinner");
  expect(save(el).disabled).toBe(true);
  const writes: { input: Record<string, unknown> }[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "floorPlanSetId", { value: "banquet" });
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await el.updateComplete;
  expect(writes[0]!.input.floorPlanSetId).toBe("banquet");
  expect(el.commitSubmitted(writes[0]!.input as never)).toBe(true);
  await change(el, "floorPlanSetId", { value: "" });
  save(el).click();
  await el.updateComplete;
  expect(writes).toHaveLength(2);
  expect(writes[1]!.input.floorPlanSetId).toBeNull();
  expect(el.commitSubmitted(writes[1]!.input as never)).toBe(true);
  await change(el, "floorPlanSetId", { value: "house" });
  expect(save(el).disabled).toBe(false);
  save(el).click();
  await el.updateComplete;
  expect(writes[2]!.input.floorPlanSetId).toBe("house");
});

it("a floorPlanSetId refusal shows under Floor plan, and choosing again clears it", async () => {
  const el = await mountPlanned();
  el.refusal = { code: "menu_period.invalid", params: { field: "floorPlanSetId" } };
  await el.updateComplete;
  expect(field(el, "floorPlanSetId").error).toBe("This set no longer exists.");
  await change(el, "floorPlanSetId", { value: "dinner" });
  expect(field(el, "floorPlanSetId").error).toBe("");
});

it("adding, the field follows the chosen department and empties on a change of department", async () => {
  const el = await mountAdd(departments);
  el.floorPlans = floorPlans;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[name=floorPlanSetId]")).toBeNull();
  await change(el, "departmentId", { value: "restaurant" });
  await change(el, "floorPlanSetId", { value: "dinner" });
  await change(el, "departmentId", { value: "bar" });
  expect(el.shadowRoot!.querySelector("[name=floorPlanSetId]")).toBeNull();
  await change(el, "departmentId", { value: "restaurant" });
  expect(field(el, "floorPlanSetId").value).toBe("");
  const writes: { input: Record<string, unknown> }[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "name", { value: "Dinner" });
  await change(el, "menuId", { value: "lunch" });
  save(el).click();
  await el.updateComplete;
  expect(writes[0]!.input.floorPlanSetId).toBeNull();
});

it("a stored set that is now the default stays fixed when another field changes", async () => {
  const el = await mountPlanned("house");
  const control = field(el, "floorPlanSetId");
  expect(control.value).toBe("house");
  expect(control.options.find(({ value }) => value === "house")).toEqual({
    value: "house",
    label: "House",
  });
  expect(save(el).disabled).toBe(true);
  const writes: { input: Record<string, unknown> }[] = [];
  el.addEventListener("period-save", (e) => writes.push((e as CustomEvent).detail));
  await change(el, "name", { value: "Evening" });
  save(el).click();
  await el.updateComplete;
  expect(writes).toHaveLength(1);
  expect(writes[0]!.input).toHaveProperty("floorPlanSetId", "house");
});

function lastOrderDraft(el: PeriodDialog) {
  const bar = { kind: "station", stationId: "bar" } as const;
  el.departmentId = "restaurant";
  el.period = { ...period, lastOrders: [{ ...bar, minutes: 60 }] };
  el.watchLastOrderChoices = (_draft, apply) => {
    apply([
      { ...bar, name: "Bar" },
      { kind: "no_preparation", name: null },
    ]);
    return () => {};
  };
}

function submittedInput(el: PeriodDialog) {
  const wrote = vi.fn();
  el.addEventListener("period-save", wrote, { once: true });
  save(el).click();
  expect(wrote).toHaveBeenCalledTimes(1);
  return (wrote.mock.calls[0]![0] as CustomEvent).detail.input;
}

it("shows saved choices, saves a changed offset and keeps Save quiet until the draft changes", async () => {
  const el = await mount(true, lastOrderDraft);
  expect(el.shadowRoot!.querySelector("h2#last-orders-heading")?.textContent).toBe("Last orders");
  expect(field(el, "lastOrders.bar").value).toBe("60");
  expect(field(el, "lastOrders.noPreparation").value).toBe("0");
  expect(save(el).disabled).toBe(true);
  await change(el, "lastOrders.bar", { value: "30" });
  expect(submittedInput(el).lastOrders).toEqual([
    { kind: "station", stationId: "bar", minutes: 30 },
  ]);
});

it("preserves the saved time of a station hidden by the current menu and routing", async () => {
  const hidden = { kind: "station", stationId: "hidden", minutes: -15 } as const;
  const el = await mount(true, (dialog) => {
    lastOrderDraft(dialog);
    dialog.period = { ...dialog.period!, lastOrders: [...dialog.period!.lastOrders!, hidden] };
  });
  await change(el, "lastOrders.bar", { value: "30" });
  expect(submittedInput(el).lastOrders).toEqual([
    { kind: "station", stationId: "bar", minutes: 30 },
    hidden,
  ]);
});

it("lists last-order times from earliest to latest", async () => {
  const el = await mount(true, lastOrderDraft);
  const fieldControl = field(el, "lastOrders.bar");
  const trigger = fieldControl.shadowRoot!.querySelector<HTMLElement>("[role=combobox]")!;
  await userEvent.click(trigger);
  expect(
    [...fieldControl.shadowRoot!.querySelectorAll("[role=option]")].map((row) =>
      row.textContent?.trim(),
    ),
  ).toEqual([
    "1 hour before the end",
    "45 minutes before the end",
    "30 minutes before the end",
    "15 minutes before the end",
    "At the end",
    "15 minutes after the end",
    "30 minutes after the end",
    "45 minutes after the end",
    "1 hour after the end",
    "1½ hours after the end",
    "2 hours after the end",
  ]);
});

type LastOrderRead = Parameters<NonNullable<PeriodDialog["watchLastOrderChoices"]>>;
it.each(["pending", "refused", "outdated"] as const)(
  "omits Last orders while the choices are %s",
  async (readState) => {
    const watches: LastOrderRead[] = [];
    const el = await mount(true, (dialog) => {
      lastOrderDraft(dialog);
      dialog.watchLastOrderChoices = (...args) => {
        watches.push(args);
        return () => {};
      };
    });
    const choices = [{ kind: "station" as const, stationId: "bar", name: "Bar" }];
    await vi.waitFor(() => expect(watches).toHaveLength(1));
    if (readState === "refused") {
      watches[0]![2](new Error("read failed"));
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toContain(
        "Could not load Last orders",
      );
    }
    if (readState === "outdated") {
      watches[0]![1](choices);
      await el.updateComplete;
      await change(el, "lastOrders.bar", { value: "30" });
      await change(el, "menuId", { value: "drinks" });
      await vi.waitFor(() => expect(watches).toHaveLength(2));
      watches[0]![1](choices);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('[name="lastOrders.bar"]')).toBeNull();
    }
    await change(el, "name", { value: "Early lunch" });
    expect(submittedInput(el)).not.toHaveProperty("lastOrders");
  },
);
