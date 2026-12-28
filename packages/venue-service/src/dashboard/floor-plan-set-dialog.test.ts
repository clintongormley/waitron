import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens, EMPTY_REQUIRED } from "@waitron/ui";
import { casaMarina } from "./floor-plans-fixture.js";
import type { FloorPlanSetDialog, FloorPlanSetSave } from "./floor-plan-set-dialog.js";
import "./floor-plan-set-dialog.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const hosts: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

async function mount(setup: (el: FloorPlanSetDialog) => void) {
  const el = document.createElement("dashboard-floor-plan-set-dialog");
  el.department = casaMarina().departments[0]!;
  setup(el);
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  const saves: FloorPlanSetSave[] = [];
  el.addEventListener("floor-plan-set-save", (event) =>
    saves.push((event as CustomEvent<FloorPlanSetSave>).detail),
  );
  return { el, saves };
}
type Field = HTMLElement &
  Pick<
    HTMLElementTagNameMap["wt-combobox"],
    "value" | "required" | "error" | "options" | "label" | "hint"
  >;
const field = (el: FloorPlanSetDialog, name: string) =>
  el.shadowRoot!.querySelector<Field>(`[name="${name}"]`);
async function change(el: FloorPlanSetDialog, name: string, value: string) {
  field(el, name)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
const save = (el: FloorPlanSetDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save-set]")!;
const heading = (el: FloorPlanSetDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal")!.heading;
const bottom = (el: FloorPlanSetDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!.error;

it("Add set names the selected department and waits for a name", async () => {
  const { el } = await mount((el) => (el.mode = "add"));
  expect(heading(el)).toBe("Add a set to Restaurant");
  expect(field(el, "departmentId")).toBeNull();
  expect(field(el, "name")!.label).toBe("Name");
  expect(field(el, "name")!.required).toBe(true);
  expect(field(el, "name")!.getAttribute("placeholder")).toBe("For example, Summer terrace");
  expect(save(el).textContent?.trim()).toBe("Add set");
  expect(save(el).disabled).toBe(true);
  expect(save(el).variant).toBe("secondary");
  await change(el, "name", "Terrace");
  expect(save(el).disabled).toBe(false);
  expect(save(el).variant).toBe("primary");
});

it("explains an invalid copy source beside the field", async () => {
  const { el, saves } = await mount((el) => (el.mode = "add"));
  await change(el, "name", "Brunch");
  await change(el, "fromSetId", "");
  save(el).click();
  await el.updateComplete;
  expect(saves).toEqual([]);
  expect(field(el, "fromSetId")!.error).toBe(EMPTY_REQUIRED);
  expect(field(el, "name")!.error).toBe("");
  expect(bottom(el)).toBe("");
  expect(save(el).disabled).toBe(true);
  const from = field(el, "fromSetId")!;
  await expect
    .poll(() => from.shadowRoot!.activeElement)
    .toBe(from.shadowRoot!.querySelector("button.trigger"));
  await change(el, "fromSetId", "standard");
  expect(field(el, "fromSetId")!.error).toBe("");
  expect(bottom(el)).toBe("");
  expect(save(el).disabled).toBe(false);
  await change(el, "name", " ");
  expect(field(el, "name")!.error).toBe(EMPTY_REQUIRED);
});

it("a department's first set asks no Start from and sends no fromSetId", async () => {
  const { el, saves } = await mount((el) => (el.department = casaMarina().departments[2]!));
  expect(field(el, "fromSetId")).toBeNull();
  await change(el, "name", "  Standard ");
  save(el).click();
  expect(saves).toEqual([{ mode: "add", departmentId: "deli", name: "Standard" }]);
});

it("offers the department's sets, preselects its default and explains the copy", async () => {
  const { el, saves } = await mount((el) => (el.mode = "add"));
  const from = field(el, "fromSetId")!;
  expect(from).not.toBeNull();
  expect(from.label).toBe("Start as a copy of");
  expect(from.hint).toBe(
    "Every set shares the same tables. You move them around in the new set afterwards.",
  );
  expect(el.shadowRoot!.querySelector(".copy-hint")?.textContent?.trim()).toBe(from.hint);
  expect(from.required).toBe(true);
  expect(from.value).toBe("standard");
  expect(from.options.map(({ value }) => value)).toEqual(["standard", "dinner", "private"]);
  await change(el, "fromSetId", "dinner");
  expect(save(el).disabled).toBe(false);
  expect(save(el).variant).toBe("primary");
  save(el).click();
  await el.updateComplete;
  expect(saves).toEqual([]);
  expect(field(el, "name")!.error).toBe(EMPTY_REQUIRED);
  expect(save(el).disabled).toBe(true);
  expect(save(el).variant).toBe("primary");
  await change(el, "name", "Brunch");
  save(el).click();
  expect(saves).toEqual([
    { mode: "add", departmentId: "restaurant", name: "Brunch", fromSetId: "dinner" },
  ]);
});

it("Rename asks only Name, opened with the set's name, and Save waits for a change", async () => {
  const { el, saves } = await mount((el) => {
    el.mode = "rename";
    el.set = { id: "dinner", name: "Dinner" };
  });
  expect(heading(el)).toBe("Rename Dinner in Restaurant");
  expect(field(el, "departmentId")).toBeNull();
  expect(field(el, "fromSetId")).toBeNull();
  expect(field(el, "name")!.value).toBe("Dinner");
  expect(save(el).disabled).toBe(true);
  await change(el, "name", "Evening");
  save(el).click();
  expect(saves).toEqual([{ mode: "rename", setId: "dinner", name: "Evening" }]);
});

it("Copy asks a name, starting empty", async () => {
  const { el, saves } = await mount((el) => {
    el.mode = "copy";
    el.set = { id: "dinner", name: "Dinner" };
  });
  expect(heading(el)).toBe("Copy Dinner");
  expect(field(el, "name")!.value).toBe("");
  expect(field(el, "departmentId")).toBeNull();
  expect(save(el).disabled).toBe(true);
  await change(el, "name", "Dinner for 40");
  save(el).click();
  expect(saves).toEqual([{ mode: "copy", setId: "dinner", name: "Dinner for 40" }]);
});

it("marks Name when another set already has the name", async () => {
  const { el } = await mount((el) => {
    el.mode = "copy";
    el.set = { id: "dinner", name: "Dinner" };
  });
  await change(el, "name", "Standard");
  save(el).click();
  el.refusal = {
    code: "floor_plan_set.name_taken",
    params: { departmentId: "restaurant", name: "Standard" },
  };
  await el.updateComplete;
  expect(field(el, "name")!.error).toBe("Another set of this department already has this name.");
  expect(bottom(el)).toBe("");
  await change(el, "name", "Standard 2");
  expect(field(el, "name")!.error).toBe("");
  expect(bottom(el)).toBe("");
});

it("says when the source or department is refused or a set is gone", async () => {
  const { el } = await mount((el) => (el.mode = "add"));
  await change(el, "name", "Standard");
  el.refusal = { code: "floor_plan_set.invalid", params: { field: "fromSetId" } };
  await el.updateComplete;
  expect(field(el, "fromSetId")!.error).toBe("Check this value.");
  el.refusal = { code: "floor_plan_set.invalid", params: { field: "departmentId" } };
  await el.updateComplete;
  expect(field(el, "fromSetId")!.error).toBe("");
  expect(bottom(el)).toBe("Request unsuccessful, please try again.");
  el.refusal = { code: "floor_plan_set.not_found", params: { setId: "x" } };
  await el.updateComplete;
  expect(field(el, "fromSetId")!.error).toBe("");
  expect(bottom(el)).toBe("This set no longer exists.");
  el.refusal = { code: "server.unavailable" };
  await el.updateComplete;
  expect(bottom(el)).toBe("Request unsuccessful, please try again.");
});

it("speaks Spanish", async () => {
  setLocale("es");
  const { el } = await mount((el) => (el.mode = "add"));
  expect(heading(el)).toBe(
    VENUE_SERVICE_STRINGS.es["floor_plans.add_heading"].replace("{department}", "Restaurant"),
  );
  expect(save(el).textContent?.trim()).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.add_set"]);
  expect(field(el, "fromSetId")!.label).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.start_from"]);
  expect(field(el, "name")!.label).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.name"]);
  el.refusal = { code: "floor_plan_set.name_taken" };
  await el.updateComplete;
  expect(field(el, "name")!.error).toBe("Otro conjunto de este departamento ya tiene este nombre.");
  el.mode = "rename";
  el.set = { id: "dinner", name: "Dinner" };
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  expect(heading(el)).toBe("Renombrar Dinner en Restaurant");
  el.mode = "copy";
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  expect(heading(el)).toBe("Copiar Dinner");
});

it("reopens Copy quietly after Add was refused by its own checks", async () => {
  const { el } = await mount((dialog) => {
    dialog.mode = "add";
  });
  await change(el, "name", "Brunch");
  await change(el, "fromSetId", "");
  save(el).click();
  await el.updateComplete;
  expect(field(el, "fromSetId")!.error).toBe(EMPTY_REQUIRED);
  el.open = false;
  await el.updateComplete;
  el.mode = "copy";
  el.set = casaMarina().departments[0]!.sets[0]!;
  el.open = true;
  await el.updateComplete;
  expect(field(el, "name")!.value).toBe("");
  expect(field(el, "name")!.error).toBe("");
  expect(bottom(el)).toBe("");
  expect(save(el).disabled).toBe(true);
});
