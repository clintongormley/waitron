import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { calendarColourName } from "@waitron/dashboard-kit";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED, applyTokens, setHelpMode } from "@waitron/ui";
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

it("uses the period name or Add period as the standard modal title, with the department below", async () => {
  for (const [editing, heading] of [
    [true, "Lunch"],
    [false, "Add period"],
  ] as const) {
    const el = await mount(editing);
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    expect(modal.heading).toBe(heading);
    expect(modal.size).toBe("standard");
    expect(modal.querySelector(".department")?.textContent?.trim()).toBe("Restaurant");
    el.remove();
  }
});

it("shows only the customer menu's name even when it includes other menus", async () => {
  const el = await mount(true);
  el.menus = [
    { id: "lunch", name: "Lunch", active: true, includes: ["Desserts", "Drinks"] },
    { id: "desserts", name: "Desserts", active: true, includes: [] },
    { id: "drinks", name: "Drinks", active: true, includes: [] },
  ];
  await el.updateComplete;
  const includes = () => el.shadowRoot!.querySelector("[data-test=menu-includes]");
  expect(includes()).toBeNull();
  expect(field(el, "menuId").value).toBe("lunch");
  await change(el, "menuId", { value: "desserts" });
  expect(includes()).toBeNull();
});

it("orders Colour, Name, Customer menu, Staff-only menus, in English and Spanish", async () => {
  const el = await mount(true);
  const order = () =>
    [...el.shadowRoot!.querySelectorAll("[name]")].map((node) => node.getAttribute("name"));
  expect(order()).toEqual(["colour", "name", "menuId", "staffMenuIds"]);
  expect(el.shadowRoot!.querySelectorAll("wt-card[raised]")).toHaveLength(2);
  expect(field(el, "menuId").label).toBe("Customer menu");
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(field(el, "menuId").label).toBe(VENUE_SERVICE_STRINGS.es["period.customer_menu"]);
  expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Lunch");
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
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "menuId").error).toBe(EMPTY_REQUIRED);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("");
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
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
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
  expect(field(el, "staffMenuIds").error).toBe("This menu is no longer available.");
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
  ).toBe("Request unsuccessful, please try again.");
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

it.each([false, true])(
  "Enter on the native name field submits the changed period (page: %s)",
  async (isPage) => {
    const el = await mount(true, (dialog) => {
      dialog.page = isPage;
    });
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
  },
);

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
  expect(field(el, "menuId").error).toBe("This menu is no longer available.");
  expect(field(el, "staffMenuIds").error).toBe("");
  await change(el, "colour", { value: "green" });
  expect(field(el, "menuId").error).toBe("This menu is no longer available.");
  el.refusal = { code: "menu.not_found", params: { menuId: "other" } };
  await el.updateComplete;
  expect(field(el, "menuId").error).toBe("");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("Request unsuccessful, please try again.");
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

it("the colour field exposes its required state to screen readers", async () => {
  const el = await mount(true);
  expect(chooser(el).required).toBe(true);
  await chooser(el).updateComplete;
  expect(chooserTrigger(el).getAttribute("aria-required")).toBe("true");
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

it.each([true, false])(
  "the full colour field and its error fit above the name (%s)",
  async (isPage) => {
    const [width, height] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(390, 844);
    const el = document.createElement("period-dialog");
    el.page = isPage;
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
    const colour = chooser(el);
    const row = colour.parentElement!.getBoundingClientRect();
    const button = chooserTrigger(el).getBoundingClientRect();
    const name = field(el, "name").getBoundingClientRect();
    const error = colour.shadowRoot!.querySelector('[part="error"]')!;
    expect(error.textContent?.trim()).toBe("Choose a colour.");
    expect(button.bottom).toBeLessThanOrEqual(name.top);
    expect(button.width).toBeCloseTo(name.width, 0);
    expect(button.width).toBeGreaterThan(button.height);
    expect(error.getBoundingClientRect().right).toBeLessThanOrEqual(row.right + 0.5);
  },
);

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
  expect(field(el, "menuId").value).toBe("lunch");
  expect(el.shadowRoot!.querySelector("[data-test=menu-includes]")).toBeNull();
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

async function mountEdit(setup: (el: PeriodDialog) => void) {
  const el = await mount(true);
  el.open = false;
  await el.updateComplete;
  setup(el);
  el.open = true;
  await el.updateComplete;
  return el;
}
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

it("offers the online choice only while adding to the collection department", async () => {
  const el = await mountAdd(departments);
  el.collectionDepartmentIds = ["bar"];
  await change(el, "departmentId", { value: "bar" });
  expect(field(el, "onlineMenu").value).toBe("customer");
  await change(el, "onlineMenu", { value: "drinks" });
  await change(el, "departmentId", { value: "restaurant" });
  expect(el.shadowRoot!.querySelector("[name=onlineMenu]")).toBeNull();
  await change(el, "departmentId", { value: "bar" });
  expect(field(el, "onlineMenu").value).toBe("customer");
});

it("Add displays the lone department below the title and sends it", async () => {
  const el = await mountAdd([departments[1]!]);
  expect(el.shadowRoot!.querySelector('[name="departmentId"]')).toBeNull();
  expect(el.shadowRoot!.querySelector(".department")?.textContent?.trim()).toBe("Bar");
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
  expect(field(el, "departmentId").error).toBe(EMPTY_REQUIRED);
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
    expect(chooser(el).choices.map(({ value, label }) => ({ value, label }))).toEqual(
      CALENDAR_COLOURS.map((value) => ({
        value,
        label: calendarColourName(value, "es"),
      })),
    );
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
it("draws optional Floor plan in the first card before the menus for a department with tables", async () => {
  const el = await mountEdit((dialog) => {
    dialog.period = { ...structuredClone(period), floorPlanSetId: null };
    dialog.departmentId = "restaurant";
    dialog.floorPlans = floorPlans;
  });
  const cards = [...el.shadowRoot!.querySelectorAll("wt-card")];
  const order = cards.map((card) =>
    [...card.querySelectorAll("[name]")].map((node) => node.getAttribute("name")),
  );
  expect(order).toEqual([
    ["colour", "name", "floorPlanSetId"],
    ["menuId", "staffMenuIds"],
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
  el.zoneDepartments = zoneDepartments;
  el.floorPlans = floorPlans;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[name=floorPlanSetId]")).toBeNull();
  await change(el, "departmentId", { value: "restaurant" });
  await change(el, "zone-outside", { value: "drinks" });
  await change(el, "floorPlanSetId", { value: "dinner" });
  await change(el, "departmentId", { value: "bar" });
  expect(el.shadowRoot!.querySelector("[name=floorPlanSetId]")).toBeNull();
  await change(el, "departmentId", { value: "restaurant" });
  expect(field(el, "zone-outside").value).toBe("");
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
  const fold = lastOrders(el);
  expect(fold?.heading).toBe("Last orders");
  expect(fold!.open).toBe(false);
  setHelpMode(true);
  onTestFinished(() => setHelpMode(false));
  const help = fold!.querySelector("wt-help-tooltip")!;
  await help.updateComplete;
  await expect
    .element(page.elementLocator(help.shadowRoot!.querySelector("button")!))
    .toHaveAccessibleName("Help with last orders");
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

it("saves At the end by removing the station's last-order override", async () => {
  const el = await mount(true, lastOrderDraft);
  await userEvent.click(foldButton(el));
  const control = field(el, "lastOrders.bar");
  await userEvent.click(control.shadowRoot!.querySelector<HTMLElement>("[role=combobox]")!);
  await page.getByRole("option", { name: "At the end", exact: true }).click();
  expect(control.value).toBe("0");
  expect(submittedInput(el).lastOrders).toEqual([]);
});

it("lists last-order times from earliest to latest", async () => {
  const el = await mount(true, lastOrderDraft);
  await userEvent.click(foldButton(el));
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

function lastOrders(el: PeriodDialog) {
  return el.shadowRoot!.querySelector("wt-disclosure");
}

function foldButton(el: PeriodDialog) {
  return lastOrders(el)!.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
}

it.each([true, false])(
  "opens Last orders after the first menu is chosen (page: %s)",
  async (isPage) => {
    let answer!: LastOrderRead[1];
    const el = await mount(false, (dialog) => {
      dialog.page = isPage;
      dialog.departmentId = "restaurant";
      dialog.watchLastOrderChoices = (_draft, apply) => {
        answer = apply;
        return () => {};
      };
    });
    expect(lastOrders(el)).toBeNull();
    await change(el, "menuId", { value: "lunch" });
    expect(lastOrders(el)?.open).toBe(true);
    answer([]);
    await el.updateComplete;
    expect(lastOrders(el)).toBeNull();
  },
);

it("marks a changed cutoff in bold and restores normal weight on changing it back", async () => {
  const el = await mount(true, lastOrderDraft);
  await userEvent.click(foldButton(el));
  const control = field(el, "lastOrders.bar");
  const value = control.shadowRoot!.querySelector('[part="value"]')!;
  const weight = () => getComputedStyle(value).fontWeight;
  const initial = weight();
  expect(control.hasAttribute("hide-label")).toBe(true);
  await change(el, "lastOrders.bar", { value: "-45" });
  const bold = getComputedStyle(el).getPropertyValue("--wt-font-weight-bold").trim();
  expect(initial).not.toBe(bold);
  expect(weight()).toBe(bold);
  await change(el, "lastOrders.bar", { value: "60" });
  expect(weight()).toBe(initial);
  expect(save(el).disabled).toBe(true);
});

it.each(["en", "es"] as const)(
  "summarises zero, uniform and mixed cutoffs in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mount(true, (dialog) => {
      lastOrderDraft(dialog);
      dialog.period = { ...dialog.period!, lastOrders: [] };
    });
    const fold = lastOrders(el);
    expect(fold).not.toBeNull();
    const summary = () =>
      fold!.querySelector('[slot="summary"]')?.textContent?.replace(/\s+/g, " ").trim();
    const words = VENUE_SERVICE_STRINGS[locale];
    const before = words["period.last_orders_before"].replace(
      "{duration}",
      words["period.last_orders_minutes"].replace("{minutes}", "45"),
    );
    const after = words["period.last_orders_after"].replace(
      "{duration}",
      words["period.last_orders_hour_half"],
    );
    const first = words["period.last_orders_summary_first"].replace("{offset}", before);
    const mixed = (offset: string) =>
      `Bar: ${first} · ${words["prep.no_preparation"]}: ${words["period.last_orders_summary_next"].replace("{offset}", offset)}`;
    expect(summary()).toBe(words["period.last_orders_summary_zero"]);
    await change(el, "lastOrders.bar", { value: "-45" });
    expect(summary()).toBe(mixed(words["period.last_orders_summary_end"]));
    await change(el, "lastOrders.noPreparation", { value: "90" });
    expect(summary()).toBe(mixed(after));
    await change(el, "lastOrders.noPreparation", { value: "-45" });
    expect(summary()).toBe(words["period.last_orders_summary_uniform"].replace("{offset}", before));
  },
);

it("notes who may still order once the period ends", async () => {
  const el = await mount(true, lastOrderDraft);
  const text = () => lastOrders(el)!.textContent!.replace(/\s+/g, " ");
  expect(text()).toContain(
    "After Lunch ends, its dishes stay on sale only for tables that ordered during Lunch.",
  );
  await change(el, "name", { value: "Brunch" });
  expect(text()).toContain(
    "After Brunch ends, its dishes stay on sale only for tables that ordered during Brunch.",
  );
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(text()).toContain(
    VENUE_SERVICE_STRINGS.es["period.last_orders_after_end"].replaceAll("{period}", "Brunch"),
  );
  await change(el, "name", { value: " " });
  expect(lastOrders(el)!.querySelector(".after-end")).toBeNull();
});

it("puts the note straight under the Last orders heading, above the station rows", async () => {
  const el = await mount(true, lastOrderDraft);
  const body = [...lastOrders(el)!.children].filter((child) => !child.hasAttribute("slot"));
  expect(body[0]!.classList.contains("after-end")).toBe(true);
  expect(body[1]!.classList.contains("station-rows")).toBe(true);
});

type LastOrderRead = Parameters<NonNullable<PeriodDialog["watchLastOrderChoices"]>>;
it.each(["pending", "refused", "outdated"] as const)(
  "keeps Last orders through %s choices without sending unavailable offsets",
  async (readState) => {
    const watches: LastOrderRead[] = [];
    const retry = vi.fn();
    const el = await mount(true, (dialog) => {
      lastOrderDraft(dialog);
      dialog.retryLastOrders = retry;
      dialog.watchLastOrderChoices = (...args) => {
        watches.push(args);
        return () => {};
      };
    });
    const choices = [{ kind: "station" as const, stationId: "bar", name: "Bar" }];
    await vi.waitFor(() => expect(watches).toHaveLength(1));
    const fold = lastOrders(el);
    expect(fold).not.toBeNull();
    expect(fold!.querySelector('[slot="summary"]')).toBeNull();
    if (readState === "refused") {
      watches[0]![2](new Error("read failed"));
      await el.updateComplete;
      expect(fold!.textContent).toContain("Last orders could not be loaded");
      const button = fold!.querySelector<HTMLElement>("[data-first-read-retry]");
      expect(button).not.toBeNull();
      button!.focus();
      await userEvent.keyboard("{Enter}");
      expect(retry).toHaveBeenCalledOnce();
      expect(fold!.open).toBe(true);
      expect(fold!.hasError).toBe(true);
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    }
    if (readState === "outdated") {
      watches[0]![1](choices);
      await el.updateComplete;
      await userEvent.click(foldButton(el));
      await change(el, "lastOrders.bar", { value: "30" });
      await change(el, "menuId", { value: "drinks" });
      expect(lastOrders(el)).toBe(fold);
      expect(fold!.open).toBe(true);
      expect(fold!.querySelector('[slot="summary"]')).toBeNull();
      await vi.waitFor(() => expect(watches).toHaveLength(2));
      watches[0]![1](choices);
      watches[0]![2](new Error("old read failed"));
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('[name="lastOrders.bar"]')).toBeNull();
      expect(fold!.hasError).toBe(false);
    }
    await change(el, "name", { value: "Early lunch" });
    expect(submittedInput(el)).not.toHaveProperty("lastOrders");
    if (readState === "refused") {
      watches[0]![1](choices);
      await el.updateComplete;
      const root = el.shadowRoot!.querySelector("wt-modal")!.shadowRoot!;
      await expect.poll(() => root.activeElement?.localName).toBe("h2");
      expect(lastOrders(el)).toBe(fold);
      expect(fold!.open).toBe(true);
      expect(fold!.hasError).toBe(false);
      expect(field(el, "lastOrders.bar").value).toBe("60");
    }
    if (readState === "outdated") {
      await change(el, "menuId", { value: "lunch" });
      watches[2]![1](choices);
      await el.updateComplete;
      expect(lastOrders(el)).toBe(fold);
      expect(field(el, "lastOrders.bar").value).toBe("30");
    }
  },
);

it("leaves the online menu alone when collection is unavailable", async () => {
  const el = await mount(true, (dialog) => {
    dialog.period = { ...period, onlineMenu: { menuId: "drinks" } };
  });
  expect(el.shadowRoot!.querySelector("[name=onlineMenu]")).toBeNull();
  const writes: unknown[] = [];
  el.addEventListener("period-save", (event) => writes.push((event as CustomEvent).detail.input));
  await change(el, "name", { value: "Late lunch" });
  save(el).click();
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toHaveProperty("onlineMenu");
});

it("reopens and changes a fixed online menu, no orders and the customer default", async () => {
  let onlineMenu: { menuId: string | null } | null = null;
  for (const [before, choice, expected] of [
    ["customer", "Drinks", { menuId: "drinks" }],
    ["drinks", "No online collection in this period", { menuId: null }],
    ["off", "Use the customer menu", null],
  ] as const) {
    const el = await mount(true, (dialog) => {
      dialog.departmentId = "restaurant";
      dialog.collectionDepartmentIds = ["restaurant"];
      dialog.period = { ...period, onlineMenu };
    });
    const control = field(el, "onlineMenu");
    expect(control.getAttribute("label")).toBe("Online collection menu");
    expect(control.value).toBe(before);
    await userEvent.click(control.shadowRoot!.querySelector<HTMLElement>("[role=combobox]")!);
    const rows = [...control.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")];
    expect(rows.map((row) => row.textContent?.trim())).toEqual([
      "Use the customer menu",
      "Deli",
      "Drinks",
      "Lunch",
      "No online collection in this period",
    ]);
    const writes: unknown[] = [];
    el.addEventListener("period-save", (event) => writes.push((event as CustomEvent).detail.input));
    await page.getByRole("option", { name: choice, exact: true }).click();
    save(el).click();
    expect(writes).toMatchObject([
      { menuId: "lunch", staffMenuIds: ["deli"], onlineMenu: expected },
    ]);
    onlineMenu = expected;
    el.remove();
  }
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "shows the full no-orders choice on a phone in %s",
  async (locale) => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...previous));
    await page.viewport(390, 844);
    setLocale(locale);
    const el = await mount(true, (dialog) => {
      dialog.departmentId = "restaurant";
      dialog.collectionDepartmentIds = ["restaurant"];
      dialog.period = { ...period, onlineMenu: { menuId: null } };
    });
    const control = field(el, "onlineMenu");
    const value = control.shadowRoot!.querySelector<HTMLElement>(".value")!;
    expect(value.textContent?.trim()).toBe(VENUE_SERVICE_STRINGS["ca-ES"]["period.online_off"]);
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
  },
);

const zoneDepartments = [
  {
    id: "restaurant",
    zones: [
      { id: "outside", name: "Terrace" },
      { id: "counter", name: "Bar" },
    ],
  },
];

it.each(["ca-ES", "ca-ES-valencia"])(
  "announces inherited menus and plans in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mountPlanned();
    el.zoneDepartments = zoneDepartments;
    await el.updateComplete;
    for (const name of ["zone-counter", "floorPlanSetId"])
      expect(field(el, name).getAttribute("inherited-suffix")).toBe(
        VENUE_SERVICE_STRINGS["ca-ES"]["period.inherited"],
      );
  },
);

it("keeps table and counter choices separate, restores on cancel and sends an empty list to clear", async () => {
  const terrace = { zoneId: "outside", menuId: "drinks" };
  const el = await mount(true, (dialog) => {
    dialog.departmentId = "restaurant";
    dialog.zoneDepartments = zoneDepartments;
    dialog.period = { ...period, zoneMenus: [terrace] };
  });
  const writes: unknown[] = [];
  el.addEventListener("period-save", (event) => writes.push((event as CustomEvent).detail.input));
  expect(field(el, "zone-outside").value).toBe("drinks");
  expect
    .soft(field(el, "zone-outside").closest('[role="group"]')?.getAttribute("aria-label"))
    .toBe("Menu by zone");
  expect(field(el, "staffMenuIds").options).not.toContainEqual(
    expect.objectContaining({ value: "drinks" }),
  );
  expect(field(el, "zone-counter").options).toEqual([
    expect.objectContaining({ value: "", inherited: true, valueLabel: "Lunch" }),
    { value: "drinks", label: "Drinks" },
  ]);
  el.menus = [...menus, { id: "summer", name: "Summer", active: true, includes: [] }];
  await el.updateComplete;
  await change(el, "zone-outside", { value: "summer" });
  expect(save(el).disabled).toBe(false);
  save(el).click();
  expect(writes.pop()).toMatchObject({ zoneMenus: [{ zoneId: "outside", menuId: "summer" }] });
  el.refusal = { code: "menu.not_found", params: { menuId: "summer" } };
  await el.updateComplete;
  expect(field(el, "zone-outside").error).toBe("This menu is no longer available.");
  expect(field(el, "zone-counter").error).toBe("");
  await change(el, "zone-outside", { value: "" });
  expect(field(el, "zone-outside").error).toBe("");
  await el.requestClose();
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(field(el, "zone-outside").value).toBe("drinks");
  await change(el, "zone-counter", { value: "drinks" });
  save(el).click();
  expect(writes).toEqual([
    expect.objectContaining({ zoneMenus: [terrace, { zoneId: "counter", menuId: "drinks" }] }),
  ]);
  await change(el, "zone-counter", { value: "" });
  expect(save(el).disabled).toBe(true);
  await change(el, "zone-outside", { value: "" });
  save(el).click();
  expect(writes.at(-1)).toMatchObject({ zoneMenus: [] });
  await change(el, "zone-counter", { value: "drinks" });
  await change(el, "menuId", { value: "drinks" });
  expect(field(el, "zone-counter").value).toBe("");
  expect(field(el, "zone-counter").options[0]).toMatchObject({ valueLabel: "Drinks" });

  await change(el, "menuId", { value: "lunch" });
  expect.soft(field(el, "zone-counter").value).toBe("drinks");
});

it("saves only zones still in the department after a live update", async () => {
  const el = await mount(true, (dialog) => {
    dialog.departmentId = "restaurant";
    dialog.zoneDepartments = zoneDepartments;
    dialog.period = { ...period, zoneMenus: [{ zoneId: "outside", menuId: "drinks" }] };
  });
  const writes: unknown[] = [];
  el.addEventListener("period-save", (event) => writes.push((event as CustomEvent).detail.input));
  el.zoneDepartments = [{ id: "restaurant", zones: [{ id: "counter", name: "Bar" }] }];
  await el.updateComplete;
  expect.soft(save(el).disabled).toBe(true);
  el.zoneDepartments = zoneDepartments;
  await el.updateComplete;
  expect.soft(field(el, "zone-outside").value).toBe("");
  await change(el, "zone-counter", { value: "drinks" });
  save(el).click();
  expect(writes.at(-1)).toMatchObject({ zoneMenus: [{ zoneId: "counter", menuId: "drinks" }] });
});

it("warns under each unpublished menu without preventing a seasonal save", async () => {
  const el = await mount(true, (dialog) => {
    dialog.period = { ...period, staffMenuIds: [] };
    dialog.departmentId = "shop";
    dialog.collectionDepartmentIds = ["shop"];
    dialog.menus = [
      menus[0]!,
      { ...menus[1]!, firstSale: null },
      { ...menus[2]!, firstSale: { at: "2027-05-31T22:30:00.000Z", timeZone: "Europe/Madrid" } },
    ];
  });
  const warnings = () =>
    [...el.shadowRoot!.querySelectorAll("wt-banner[tone=warning]")].map((b) =>
      b.textContent!.trim(),
    );
  expect(warnings()).toEqual([]);
  await change(el, "menuId", { value: "deli" });
  await change(el, "onlineMenu", { value: "drinks" });
  expect(warnings()).toEqual([
    "Deli is not on sale until 1\u00a0Jun\u00a02027\u00a000:30. Until then nothing can be ordered from this menu.",
    "Drinks is not published. Nothing can be ordered from this menu until it is.",
  ]);
  expect(save(el).disabled).toBe(false);
  const writes: unknown[] = [];
  el.addEventListener("period-save", (event) => writes.push((event as CustomEvent).detail.input));
  save(el).click();
  expect(writes).toMatchObject([{ menuId: "deli", onlineMenu: { menuId: "drinks" } }]);
  el.collectionDepartmentIds = ["other"];
  await el.updateComplete;
  expect(warnings()).toHaveLength(1);
  el.collectionDepartmentIds = ["shop"];
  await el.updateComplete;
  await change(el, "onlineMenu", { value: "off" });
  await change(el, "menuId", { value: "lunch" });
  expect(warnings()).toEqual([]);
});
