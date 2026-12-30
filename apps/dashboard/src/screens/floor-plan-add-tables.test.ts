import { EMPTY_REQUIRED } from "@waitron/ui";
import { proposeShortName } from "@waitron/shared";
import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import type { WtButton, WtFormActions, WtModal } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./floor-plan-add-tables.js";
import type { FloorPlanAddTables } from "./floor-plan-add-tables.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import type { DraftTable, FloorPlanDraft } from "./floor-plan-draft.js";

let originalLocale = currentLocale();
beforeEach(() => {
  originalLocale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  setLocale(originalLocale);
  cleanupWidgets();
});

const table = (key: string, label: string): DraftTable => ({
  key,
  id: key,
  liveTableId: null,
  label,
  shortName: proposeShortName(label),
  seats: null,
  fixed: false,
  placement: null,
  parts: null,
  keptSize: null,
});

const draft: FloorPlanDraft = {
  tables: [
    table("m1", "Terrace 1"),
    table("m2", "Terrace 10"),
    table("m3", "Terrace 2"),
    table("m4", "Terrace bar 3"),
  ],
};

function listen(el: FloorPlanAddTables) {
  const changes: FloorPlanDraft[] = [];
  el.addEventListener("floor-plan-change", (e) =>
    changes.push((e as CustomEvent<{ draft: FloorPlanDraft }>).detail.draft),
  );
  return { changes };
}

async function mount(props: Partial<FloorPlanAddTables> = {}): Promise<FloorPlanAddTables> {
  let n = 0;
  const { el } = await mountWidget<FloorPlanAddTables>("floor-plan-add-tables", {
    draft,
    zoneName: "Terrace",
    types: [
      { id: "two", name: "Small", seats: 2 },
      { id: "four", name: "Square", seats: 4 },
    ],
    nextKey: () => `new:${++n}`,
    ...props,
  });
  await el.updateComplete;
  return el;
}

async function show(el: FloorPlanAddTables): Promise<void> {
  el.show();
  await el.updateComplete;
  await addDialog(el).updateComplete;
}

const addDialog = (el: FloorPlanAddTables) =>
  el.shadowRoot!.querySelector<WtModal>("wt-modal[data-dialog=add-tables]")!;
const addField = <T extends HTMLElement = HTMLElement & { value: string; error: string }>(
  el: FloorPlanAddTables,
  name: string,
) => addDialog(el).querySelector<T>(`[name=${name}]`)!;
const nameFields = (el: FloorPlanAddTables) => [
  ...addDialog(el).querySelectorAll<HTMLElement & { value: string; label: string; error: string }>(
    "[name=table-name]",
  ),
];
const addAction = (el: FloorPlanAddTables, action: string) =>
  addDialog(el).querySelector<WtButton>(`wt-button[data-action=${action}]`)!;
const formError = (el: FloorPlanAddTables) =>
  addDialog(el).querySelector<WtFormActions>("wt-form-actions")!.error;

async function openAdd(props: Partial<FloorPlanAddTables> = {}) {
  const el = await mount(props);
  await show(el);
  return el;
}

/** The names preview as a sighted person sees it: its text, drawn with a box. */
function preview(el: FloorPlanAddTables): string {
  const line = addDialog(el).querySelector<HTMLElement>("[data-preview]")!;
  const box = line.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  return line.textContent!.trim();
}

const shortNameFields = (el: FloorPlanAddTables) => [
  ...addDialog(el).querySelectorAll<
    HTMLElement & { value: string; label: string; error: string; placeholder: string }
  >("[name=short-name]"),
];

function shortPreview(el: FloorPlanAddTables): string {
  const line = addDialog(el).querySelector<HTMLElement>("[data-short-preview]")!;
  const box = line.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  return line.textContent!.trim();
}

async function set(el: FloorPlanAddTables, field: Element, value: string): Promise<void> {
  await chooseOption(field, value);
  await el.updateComplete;
}

async function setNames(el: FloorPlanAddTables, names: string[]): Promise<void> {
  await set(el, addField(el, "table-count"), String(names.length));
  await set(el, addField(el, "naming"), "custom");
  for (const [i, name] of names.entries()) await set(el, nameFields(el)[i]!, name);
}

async function pressAdd(el: FloorPlanAddTables): Promise<void> {
  addAction(el, "add-confirm").click();
  await el.updateComplete;
}

const added = (changes: FloorPlanDraft[]) => changes[0]!.tables.slice(draft.tables.length);

it("Add tables opens with one table, four seats and the zone's name as prefix", async () => {
  const el = await openAdd();
  expect(addDialog(el).open).toBe(true);
  expect(addField(el, "table-count").value).toBe("1");
  expect(addField(el, "typeId").value).toBe("four");
  expect(addField(el, "naming").value).toBe("automatic");
  expect(addField(el, "prefix").value).toBe("Terrace");
  expect(addField<HTMLElement & { hint: string }>(el, "prefix").hint).toBe("");
  expect(preview(el)).toBe("Terrace 11");
  const moveable = addField<HTMLElement & { checked: boolean; label: string }>(el, "moveable");
  expect([moveable.checked, moveable.label]).toEqual([true, "Moveable"]);
  expect(addField(el, "fixed")).toBeNull();
  expect(addAction(el, "add-confirm").variant).toBe("primary");
  expect(addAction(el, "add-confirm").disabled).toBe(false);
  expect(addAction(el, "add-confirm").textContent!.trim()).toBe("Save");
});

it("Add tables opens a standard-width modal at the medium height", async () => {
  const el = await openAdd();
  expect(addDialog(el).getAttribute("size")).toBe("standard");
  expect(addDialog(el).getAttribute("height")).toBe("medium");
});

it("the preview gives the first and last names for more than one table", async () => {
  const el = await openAdd();
  await set(el, addField(el, "table-count"), "5");
  expect(preview(el)).toBe("Terrace 11 to Terrace 15");
});

it("automatic names number on from the highest with the prefix", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await set(el, addField(el, "table-count"), "3");
  await pressAdd(el);
  expect(changes).toHaveLength(1);
  expect(added(changes)).toEqual(
    ["Terrace 11", "Terrace 12", "Terrace 13"].map((label, i) => ({
      key: `new:${i + 1}`,
      id: null,
      liveTableId: null,
      label,
      shortName: `T${i + 11}`,
      typeId: "four",
      seats: 4,
      fixed: false,
      placement: null,
      parts: null,
      keptSize: null,
    })),
  );
  expect(addDialog(el).open).toBe(false);
});

it("a name used in another zone counts for the numbering", async () => {
  const el = await openAdd({ takenElsewhere: new Set(["Terrace 40"]) });
  expect(preview(el)).toBe("Terrace 41");
});

it("a changed prefix names the tables with it", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await set(el, addField(el, "prefix"), "Terrace bar");
  expect(preview(el)).toBe("Terrace bar 4");
  await pressAdd(el);
  expect(added(changes).map((t) => t.label)).toEqual(["Terrace bar 4"]);
});

it("custom naming shows one name field per table", async () => {
  const el = await openAdd();
  await set(el, addField(el, "table-count"), "3");
  await set(el, addField(el, "naming"), "custom");
  expect(addField(el, "prefix")).toBeNull();
  expect(nameFields(el).map((f) => f.label)).toEqual(["Name 1", "Name 2", "Name 3"]);
  expect(nameFields(el).every((f) => f.hasAttribute("required"))).toBe(true);
});

it("adds the custom names as typed, trimmed", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await setNames(el, [" Patio 1 ", "Patio 2"]);
  await pressAdd(el);
  expect(added(changes).map((t) => t.label)).toEqual(["Patio 1", "Patio 2"]);
});

it("a custom name in use is refused beside its field", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await setNames(el, ["Patio 1", "Terrace 2"]);
  await pressAdd(el);
  expect(nameFields(el)[0]!.error).toBe("");
  expect(nameFields(el)[1]!.error).toBe("A table with that name already exists");
  expect(formError(el)).toBe("");
  expect(changes).toEqual([]);
  expect(addDialog(el).open).toBe(true);
  expect(addAction(el, "add-confirm").disabled).toBe(true);
  await set(el, nameFields(el)[1]!, "Patio 2");
  expect(nameFields(el)[1]!.error).toBe("");
  expect(formError(el)).toBe("");
  expect(addAction(el, "add-confirm").disabled).toBe(false);
});

it("a custom name used in another zone, or twice in the batch, is refused the same way", async () => {
  const el = await openAdd({ takenElsewhere: new Set(["Bar 1"]) });
  const { changes } = listen(el);
  await setNames(el, ["Bar 1", "Patio", " Patio"]);
  await pressAdd(el);
  expect(nameFields(el).map((f) => f.error)).toEqual([
    "A table with that name already exists",
    "",
    "A table with that name already exists",
  ]);
  expect(formError(el)).toBe("");
  expect(changes).toEqual([]);
});

it("an empty custom name is marked silently", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await setNames(el, ["Patio 1", " "]);
  await pressAdd(el);
  expect(nameFields(el)[1]!.error).toBe(EMPTY_REQUIRED);
  expect(formError(el)).toBe("");
  expect(addAction(el, "add-confirm").disabled).toBe(true);
  expect(changes).toEqual([]);
});

it("a count outside 1 to 100 is refused beside its field", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  for (const value of ["", "0", "101", "2.5"]) {
    await set(el, addField(el, "table-count"), value);
    await pressAdd(el);
    expect(addField(el, "table-count").error).toBe(
      value === "" ? EMPTY_REQUIRED : "Enter 1 to 100.",
    );
    expect(addAction(el, "add-confirm").disabled).toBe(true);
  }
  await set(el, addField(el, "table-count"), "100");
  expect(addField(el, "table-count").error).toBe("");
  expect(addAction(el, "add-confirm").disabled).toBe(false);
  expect(changes).toEqual([]);
});

it("adds ten tables of the selected type", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await set(el, addField(el, "table-count"), "10");
  await set(el, addField(el, "typeId"), "two");
  await pressAdd(el);
  expect(added(changes).map((t) => [t.typeId, t.seats])).toEqual(Array(10).fill(["two", 2]));
});

it("turning Moveable off adds fixed tables", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await set(el, addField(el, "table-count"), "2");
  const moveable = addField<HTMLElement & { checked: boolean }>(el, "moveable");
  moveable.checked = false;
  moveable.dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked: false }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  await pressAdd(el);
  expect(added(changes).map((t) => t.fixed)).toEqual([true, true]);
});

it("requires a type when the department has none", async () => {
  const el = await openAdd({ types: [] });
  const { changes } = listen(el);
  await pressAdd(el);
  expect(addField(el, "typeId").error).toBe(EMPTY_REQUIRED);
  expect(changes).toEqual([]);
});

it("Cancel adds nothing", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await set(el, addField(el, "table-count"), "3");
  addAction(el, "add-cancel").click();
  await expect.poll(() => addDialog(el).open).toBe(false);
  expect(changes).toEqual([]);
});

it("opens afresh after an add", async () => {
  const el = await openAdd();
  await set(el, addField(el, "table-count"), "3");
  await pressAdd(el);
  el.draft = { tables: [...draft.tables, table("x", "Terrace 11")] };
  await show(el);
  expect(addField(el, "table-count").value).toBe("1");
  expect(preview(el)).toBe("Terrace 12");
});

it("a refused Save moves focus to the first field it marks", async () => {
  const el = await openAdd();
  await setNames(el, ["Patio 1", "Terrace 2"]);
  await pressAdd(el);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(nameFields(el)[1]);
  await set(el, addField(el, "table-count"), "0");
  await pressAdd(el);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(addField(el, "table-count"));
});

it("a count written as other than plain digits is refused", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  for (const value of ["1e1", " 5", "0x2"]) {
    await set(el, addField(el, "table-count"), value);
    await pressAdd(el);
    expect(addField(el, "table-count").error).toBe("Enter 1 to 100.");
  }
  await set(el, addField(el, "table-count"), "2");
  expect(addField(el, "table-count").error).toBe("");
  expect(changes).toEqual([]);
});

it("the preview shows a prefix holding $& as typed", async () => {
  const el = await openAdd();
  await set(el, addField(el, "prefix"), "A$&B");
  await set(el, addField(el, "table-count"), "3");
  expect(preview(el)).toBe("A$&B 1 to A$&B 3");
});

it("the preview gives the short names the tables will get", async () => {
  const el = await openAdd();
  expect(shortPreview(el)).toBe("Short names: T11");
  await set(el, addField(el, "table-count"), "5");
  expect(preview(el)).toBe("Terrace 11 to Terrace 15");
  expect(shortPreview(el)).toBe("Short names: T11 to T15");
  setLocale("es-ES");
  await el.updateComplete;
  expect(preview(el)).toBe(
    es["floor_plan_editor.name_range"]
      .replace("{first}", "Terrace 11")
      .replace("{last}", "Terrace 15"),
  );
  const range = es["floor_plan_editor.short_name_range"]
    .replace("{first}", "T11")
    .replace("{last}", "T15");
  expect(shortPreview(el)).toBe(
    es["floor_plan_editor.short_names_preview"].replace("{names}", range),
  );
  expect(shortPreview(el)).not.toContain(
    es["floor_plan_editor.name_range"].replace("{first}", "T11").replace("{last}", "T15"),
  );
});

it("automatic short names the draft already holds are refused beside Prefix", async () => {
  const holding: FloorPlanDraft = {
    tables: [...draft.tables, { ...table("p", "Patio"), shortName: "T11" }],
  };
  const el = await openAdd({ draft: holding });
  const { changes } = listen(el);
  expect(preview(el)).toBe("Terrace 11");
  await pressAdd(el);
  expect(addField(el, "prefix").error).toBe("Patio already uses T11");
  expect(formError(el)).toBe("");
  expect(addAction(el, "add-confirm").disabled).toBe(true);
  expect(changes).toEqual([]);
  expect(addDialog(el).open).toBe(true);
  await set(el, addField(el, "prefix"), "Window");
  expect(addField(el, "prefix").error).toBe("");
  expect(formError(el)).toBe("");
  await pressAdd(el);
  expect(
    changes[0]!.tables.slice(holding.tables.length).map((t) => [t.label, t.shortName]),
  ).toEqual([["Window 1", "W1"]]);
});

it("custom naming shows a short name beside each name, following it until typed", async () => {
  const el = await openAdd();
  await set(el, addField(el, "table-count"), "3");
  await set(el, addField(el, "naming"), "custom");
  const shorts = shortNameFields(el);
  expect(shorts.map((f) => f.label)).toEqual(["Short name 1", "Short name 2", "Short name 3"]);
  expect(shorts.every((f) => f.hasAttribute("required"))).toBe(true);
  expect(shorts.map((f) => f.placeholder)).toEqual(Array(3).fill("Shown where space is tight"));
  await set(el, nameFields(el)[0]!, "Patio 1");
  expect(shortNameFields(el)[0]!.value).toBe("P1");
  await set(el, shortNameFields(el)[0]!, "Pt1");
  await set(el, nameFields(el)[0]!, "Patio 9");
  expect(shortNameFields(el)[0]!.value).toBe("Pt1");
});

it("adds the custom short names as typed, trimmed", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await setNames(el, ["Patio 1", "Patio 2"]);
  await set(el, shortNameFields(el)[0]!, " Pt1 ");
  await pressAdd(el);
  expect(added(changes).map((t) => [t.label, t.shortName])).toEqual([
    ["Patio 1", "Pt1"],
    ["Patio 2", "P2"],
  ]);
});

it("a custom short name blank, too long, used by the draft or twice in the batch is refused beside its field", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await setNames(el, ["Patio 1"]);
  await set(el, shortNameFields(el)[0]!, "");
  await pressAdd(el);
  expect(shortNameFields(el)[0]!.error).toBe(EMPTY_REQUIRED);
  expect(formError(el)).toBe("");
  await set(el, shortNameFields(el)[0]!, "ABCDEF");
  expect(shortNameFields(el)[0]!.error).toBe("Enter up to 5 characters.");
  await set(el, shortNameFields(el)[0]!, "t1");
  expect(shortNameFields(el)[0]!.error).toBe("Terrace 1 already uses t1");
  expect(formError(el)).toBe("");
  await setNames(el, ["Bar 1", "Bar 2"]);
  await set(el, shortNameFields(el)[0]!, "X1");
  await set(el, shortNameFields(el)[1]!, "X1");
  expect(shortNameFields(el).map((f) => f.error)).toEqual(["", "Bar 1 already uses X1"]);
  await set(el, nameFields(el)[0]!, "");
  expect(shortNameFields(el).map((f) => f.error)).toEqual(["", "Unnamed already uses X1"]);
  expect(formError(el)).toBe("");
  await pressAdd(el);
  expect(changes).toEqual([]);
  expect(addDialog(el).open).toBe(true);
});

it("a custom short name holding + is refused beside its field", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await setNames(el, ["Patio 1"]);
  await set(el, shortNameFields(el)[0]!, "A+B");
  await pressAdd(el);
  expect(shortNameFields(el)[0]!.error).toBe("Leave out +: it marks joined tables.");
  expect(formError(el)).toBe("");
  expect(changes).toEqual([]);
});

it("automatic short names read a + in the prefix as a space", async () => {
  const el = await openAdd();
  const { changes } = listen(el);
  await set(el, addField(el, "prefix"), "1+");
  expect(preview(el)).toBe("1+ 1");
  await pressAdd(el);
  expect(added(changes).map((t) => [t.label, t.shortName])).toEqual([["1+ 1", "1 1"]]);
});

async function atViewport(width: number, height: number): Promise<void> {
  const before = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(...before));
}

const box = (el: Element) => el.getBoundingClientRect();
const labelText = (field: Element) =>
  field.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;

it("a narrow dialog stacks each Short name under its Name, its label shown whole", async () => {
  await atViewport(390, 844);
  setLocale("es-ES");
  const el = await openAdd();
  await setNames(
    el,
    Array.from({ length: 10 }, (_, i) => `Patio ${i + 1}`),
  );
  const names = nameFields(el);
  const shorts = shortNameFields(el);
  expect(shorts.at(-1)!.label).toBe(es["floor_plan_editor.short_name_n"].replace("{n}", "10"));
  for (const [i, short] of shorts.entries()) {
    expect(box(short).top).toBeGreaterThanOrEqual(box(names[i]!).bottom);
    const text = labelText(short);
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  }
});

it("a wide dialog keeps each Short name beside its Name", async () => {
  await atViewport(1280, 860);
  const el = await openAdd();
  await setNames(el, ["Patio 1", "Patio 2"]);
  const names = nameFields(el);
  for (const [i, short] of shortNameFields(el).entries()) {
    expect(box(short).top).toBe(box(names[i]!).top);
    expect(box(short).left).toBeGreaterThan(box(names[i]!).right);
  }
});

for (const [width, height] of [
  [1280, 860],
  [390, 844],
] as const) {
  it(`at ${width} px a Name and Short name row ends where the dialog's other fields end`, async () => {
    await atViewport(width, height);
    const el = await openAdd();
    await setNames(el, ["Patio 1", "Patio 2"]);
    const end = box(addField(el, "naming")).right;
    expect(box(addField(el, "table-count")).right).toBeCloseTo(end, 0);
    for (const short of shortNameFields(el)) expect(box(short).right).toBeCloseTo(end, 0);
  });
}

it("offers Add table type last and selects the type saved in the dialog", async () => {
  const el = await openAdd({ departmentId: "d1" });
  const field = addField<
    HTMLElement & { options: { label: string; value: string }[]; value: string }
  >(el, "typeId");
  expect(field.options.map((o) => o.label)).toEqual(["Small", "Square", "Add table type…"]);
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await el.updateComplete;
  const rows = [...field.shadowRoot!.querySelectorAll<HTMLElement>("li[role=option]")];
  expect(rows.at(-1)!.textContent).toContain("Add table type…");
  expect(rows[0]!.textContent).toContain("2 seats");
  rows.at(-1)!.click();
  await el.updateComplete;
  const dialog = addDialog(el).querySelector("wt-table-type-dialog")!;
  expect(dialog.departmentId).toBe("d1");
  dialog.dispatchEvent(
    new CustomEvent("wt-table-type-saved", {
      detail: { id: "oval", name: "Oval", seats: 8, lostPerSide: 1, tables: 0 },
    }),
  );
  await el.updateComplete;
  expect(field.value).toBe("oval");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(field);
  expect(addDialog(el).querySelector("wt-table-type-dialog")).toBeNull();
});
