import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import type {
  FloorPlanSetDeleteDialog,
  FloorPlanSetDeleteImpact,
} from "./floor-plan-set-delete-dialog.js";
import "./floor-plan-set-delete-dialog.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const hosts: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

const impactOf = (overrides: Partial<FloorPlanSetDeleteImpact> = {}): FloorPlanSetDeleteImpact => ({
  periods: [{ id: "dinner-period", name: "Dinner" }],
  zonesShowing: [],
  ...overrides,
});
async function mount(impact?: FloorPlanSetDeleteImpact) {
  const el = document.createElement("dashboard-floor-plan-set-delete-dialog");
  el.set = { id: "dinner", name: "Dinner" };
  el.defaultSet = { id: "standard", name: "House" };
  el.replacements = [{ id: "private", name: "Private party" }];
  el.impact = impact;
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const lines = (el: FloorPlanSetDeleteDialog) =>
  [...el.shadowRoot!.querySelectorAll("[data-test=body] p")].map((p) =>
    p.textContent!.replace(/\s+/g, " ").trim(),
  );
const picker = (el: FloorPlanSetDeleteDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=replaceWith]",
  );
const sharedDialog = (el: FloorPlanSetDeleteDialog) =>
  el.shadowRoot!.querySelector("wt-delete-dialog");
const dialogRoot = (el: FloorPlanSetDeleteDialog) => sharedDialog(el)!.shadowRoot!;
const confirm = (el: FloorPlanSetDeleteDialog) =>
  dialogRoot(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=delete-confirm]")!;
const bottom = (el: FloorPlanSetDeleteDialog) =>
  dialogRoot(el).querySelector("wt-form-actions")!.error;
const heading = (el: FloorPlanSetDeleteDialog) => dialogRoot(el).querySelector("wt-modal")!.heading;
async function choose(el: FloorPlanSetDeleteDialog, value: string) {
  picker(el)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

it("asks to delete the set, lists its periods, says the tables stay and offers the default", async () => {
  const el = await mount(impactOf());
  const shared = sharedDialog(el);
  expect(shared).not.toBeNull();
  expect(shared!.copy?.heading).toBe("Delete Dinner?");
  expect(shared!.impact?.target).toEqual({ id: "dinner", name: "Dinner" });
  const body = el.shadowRoot!.querySelector("[data-test=body]")!;
  expect(getComputedStyle(body).paddingBlockStart).toBe("0px");
  const irreversible = shared!.shadowRoot!.querySelector("[data-irreversible]");
  expect(irreversible?.textContent).toBe(VENUE_SERVICE_STRINGS.en["venue.delete_irreversible"]);
  expect(irreversible?.querySelector("strong")).toBeNull();
  expect(heading(el)).toBe("Delete Dinner?");
  expect(lines(el)).toEqual([
    "Periods that use it: Dinner.",
    "The tables stay: every set shares them.",
  ]);
  const field = picker(el)!;
  expect(field.label).toBe("Replace with");
  expect(field.value).toBe("");
  expect(field.showEmptyOption).toBe(false);
  expect(field.inheritedSuffix).toBe("inherited");
  expect(field.options).toEqual([
    { value: "", label: "Inherit: House", valueLabel: "House", inherited: true },
    { value: "private", label: "Private party" },
  ]);
  expect(confirm(el).textContent!.trim()).toBe("Delete");
  expect(confirm(el).variant).toBe("danger");
  expect(confirm(el).disabled).toBe(false);
});

it("joins two periods in Galician when deleting a floor plan", async () => {
  setLocale("gl-ES");
  const el = await mount(
    impactOf({
      periods: [
        { id: "lunch", name: "Lunch" },
        { id: "dinner", name: "Dinner" },
      ],
    }),
  );
  expect(lines(el)[0]).toContain("Lunch e Dinner");
});

it("adds the floor line only while a zone shows the set today", async () => {
  const el = await mount(impactOf({ zonesShowing: [{ id: "inside", name: "Inside" }] }));
  expect(lines(el)).toContain(
    "On the till, today's layout stays in Inside until someone presses Update layout.",
  );
  el.impact = impactOf({
    zonesShowing: [
      { id: "inside", name: "Inside" },
      { id: "terrace", name: "Terrace" },
    ],
  });
  await el.updateComplete;
  expect(lines(el)).toContain(
    "On the till, today's layout stays in Inside and Terrace until someone presses Update layout.",
  );
  el.impact = impactOf();
  await el.updateComplete;
  expect(lines(el).some((line) => line.startsWith("On the till"))).toBe(false);
});

it("asks no Replace with when no period uses the set", async () => {
  const el = await mount(impactOf({ periods: [] }));
  expect(lines(el)).toEqual(["No period uses it.", "The tables stay: every set shares them."]);
  expect(picker(el)).toBeNull();
});

it("sends null for the default and the chosen set's id otherwise", async () => {
  const el = await mount(impactOf());
  const sent: unknown[] = [];
  const sharedConfirm = vi.fn();
  el.addEventListener("wt-delete-confirm", sharedConfirm);
  el.addEventListener("floor-plan-set-delete-confirm", (event) =>
    sent.push((event as CustomEvent).detail),
  );
  confirm(el).click();
  await choose(el, "private");
  confirm(el).click();
  expect(sent).toEqual([
    { setId: "dinner", replaceWith: null },
    { setId: "dinner", replaceWith: "private" },
  ]);
  expect(sharedConfirm).not.toHaveBeenCalled();
});

it("draws Delete quiet and inert while the impact loads", async () => {
  const el = await mount();
  expect(dialogRoot(el).querySelector("[role=status]")!.textContent!.trim()).toBe(
    "Checking what changes…",
  );
  expect(confirm(el).variant).toBe("secondary");
  expect(confirm(el).disabled).toBe(true);
});

it("the loading line is spoken by changing the text of a status line already in the page", async () => {
  const el = await mount(impactOf());
  const before = dialogRoot(el).querySelector<HTMLElement>("[role=status]");
  expect(before).not.toBeNull();
  expect(before!.textContent!.trim()).toBe("");
  expect(before!.getBoundingClientRect().height).toBe(0);
  el.impact = undefined;
  await el.updateComplete;
  expect(dialogRoot(el).querySelector("[role=status]")).toBe(before);
  expect(before!.textContent!.trim()).toBe("Checking what changes…");
  expect(before!.querySelector("wt-spinner")).not.toBeNull();
  expect(before!.getBoundingClientRect().height).toBeGreaterThan(0);
});

it("says the read failed and offers Try again", async () => {
  const el = await mount();
  el.readError = "What deleting it changes could not be read.";
  await el.updateComplete;
  expect(
    dialogRoot(el).querySelector('.first-read-notice [role="alert"]')?.textContent?.trim(),
  ).toBe("What deleting it changes could not be read.");
  const retries: Event[] = [];
  const sharedRetry = vi.fn();
  el.addEventListener("wt-delete-retry", sharedRetry);
  el.addEventListener("floor-plan-set-delete-retry", (event) => retries.push(event));
  dialogRoot(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  expect(retries).toHaveLength(1);
  expect(sharedRetry).not.toHaveBeenCalled();
  expect(confirm(el).disabled).toBe(true);
});

it.each([false, true])(
  "marks Replace with and keeps Delete live after a refusal (busy: %s)",
  async (busy) => {
    const el = await mount(impactOf());
    await choose(el, "private");
    const remove = confirm(el);
    await remove.updateComplete;
    remove.shadowRoot!.querySelector("button")!.focus();
    expect(dialogRoot(el).activeElement).toBe(remove);
    el.busy = busy;
    await el.updateComplete;
    el.refusal = { code: "floor_plan_set.invalid", params: { field: "replaceWith" } };
    await el.updateComplete;
    expect(picker(el)!.error).toBe("This set can’t be used as the replacement.");
    expect(bottom(el)).toBe("");
    if (busy) {
      expect(el.shadowRoot!.activeElement).not.toBe(picker(el));
      el.busy = false;
    }
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(picker(el));
    expect(confirm(el).disabled).toBe(false);
    await choose(el, "");
    expect(picker(el)!.error).toBe("");
    for (const [code, words] of [
      ["floor_plan_set.not_found", "This set no longer exists."],
      ["floor_plan_set.is_default", "The default set cannot be deleted."],
      ["server.unavailable", "Request unsuccessful, please try again."],
    ] as const) {
      el.refusal = { code, params: {} };
      await el.updateComplete;
      expect(bottom(el), code).toBe(words);
      expect(confirm(el).disabled, code).toBe(false);
    }
  },
);

it("closes on Cancel and stays while a delete is sent", async () => {
  const el = await mount(impactOf());
  const closes: Event[] = [];
  const sharedClose = vi.fn();
  el.addEventListener("wt-close", sharedClose);
  el.addEventListener("floor-plan-set-delete-close", (event) => closes.push(event));
  el.busy = true;
  await el.updateComplete;
  dialogRoot(el).querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
  await el.updateComplete;
  expect(closes).toHaveLength(0);
  el.busy = false;
  await el.updateComplete;
  dialogRoot(el).querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
  await expect.poll(() => closes.length).toBe(1);
  expect(sharedClose).not.toHaveBeenCalled();
});

it("speaks Spanish", async () => {
  setLocale("es");
  const el = await mount(impactOf({ zonesShowing: [{ id: "inside", name: "Inside" }] }));
  expect(heading(el)).toBe("¿Eliminar Dinner?");
  expect(lines(el)).toEqual([
    "Periodos que lo usan: Dinner.",
    VENUE_SERVICE_STRINGS.es["floor_plans.delete_tables_stay"],
    "En el TPV, el plano de hoy sigue en Inside hasta que alguien pulse Actualizar plano.",
  ]);
  expect(picker(el)!.label).toBe(VENUE_SERVICE_STRINGS.es["period.replace_with"]);
  expect(picker(el)!.options[0]).toEqual({
    value: "",
    label: VENUE_SERVICE_STRINGS.es["inherit.value"].replace("{value}", "House"),
    valueLabel: "House",
    inherited: true,
  });
  expect(confirm(el).textContent!.trim()).toBe("Eliminar");
  el.refusal = { code: "floor_plan_set.invalid", params: { field: "replaceWith" } };
  await el.updateComplete;
  expect(picker(el)!.error).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.replace_invalid"]);
  el.refusal = { code: "floor_plan_set.is_default", params: {} };
  await el.updateComplete;
  expect(bottom(el)).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.is_default"]);
  el.impact = impactOf({ periods: [] });
  await el.updateComplete;
  expect(lines(el)[0]).toBe(VENUE_SERVICE_STRINGS.es["floor_plans.delete_unused"]);
  el.impact = impactOf({
    periods: [
      { id: "a", name: "Supper" },
      { id: "b", name: "Brunch" },
    ],
    zonesShowing: [
      { id: "inside", name: "Inside" },
      { id: "terrace", name: "Terrace" },
    ],
  });
  await el.updateComplete;
  expect(lines(el)).toEqual([
    "Periodos que lo usan: Supper y Brunch.",
    VENUE_SERVICE_STRINGS.es["floor_plans.delete_tables_stay"],
    "En el TPV, el plano de hoy sigue en Inside y Terrace hasta que alguien pulse Actualizar plano.",
  ]);
});
