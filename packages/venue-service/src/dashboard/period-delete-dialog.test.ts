import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import type { PeriodDeleteImpact } from "./opening-hours-client.js";
import type { PeriodDeleteDialog } from "./period-delete-dialog.js";
import "./period-delete-dialog.js";
import {
  clockChangeConflict,
  clockChangeConflictSentence,
} from "../testing/clock-change-conflict.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const hosts: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

const replacements = [
  { id: "p2", name: "Dinner" },
  { id: "p3", name: "Brunch" },
];
function impactOf(overrides: Partial<PeriodDeleteImpact> = {}): PeriodDeleteImpact {
  return {
    seasons: [],
    specialDays: 0,
    routing: { stations: [], noPreparation: false },
    replacements,
    clockRevision: 0,
    ...overrides,
  };
}
async function mount(impact?: PeriodDeleteImpact) {
  const el = document.createElement("period-delete-dialog");
  el.period = { id: "p1", name: "Lunch" };
  el.schedule = { department: "Restaurant", season: "Winter", seasonCount: 4, hours: [] };
  el.impact = impact;
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const body = (el: PeriodDeleteDialog) =>
  (el.shadowRoot!.querySelector("[data-test=body]")?.textContent ?? "").replace(/\s+/g, " ").trim();
const picker = (el: PeriodDeleteDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=replacementPeriodId]",
  );
const sharedRoot = (el: PeriodDeleteDialog) =>
  el.shadowRoot!.querySelector("wt-delete-dialog")!.shadowRoot!;
const confirm = (el: PeriodDeleteDialog) =>
  sharedRoot(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=delete-confirm]")!;
const retry = (el: PeriodDeleteDialog) =>
  sharedRoot(el).querySelector<HTMLElement>("[data-first-read-retry]");
const previewError = (el: PeriodDeleteDialog) =>
  sharedRoot(el).querySelector('.first-read-notice [role="alert"]')?.textContent?.trim();
const bottom = (el: PeriodDeleteDialog) => sharedRoot(el).querySelector("wt-form-actions")!.error;
const heading = (el: PeriodDeleteDialog) => sharedRoot(el).querySelector("wt-modal")!.heading;
async function choose(el: PeriodDeleteDialog, value: string) {
  picker(el)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
function listen(el: PeriodDeleteDialog, name: string) {
  const seen: unknown[] = [];
  el.addEventListener(name, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

it("shows the named shared confirmation and keeps Delete inactive until the hours are resolved", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  const shared = el.shadowRoot!.querySelector("wt-delete-dialog");
  expect(shared, "The saved period must use the shared confirmation").not.toBeNull();
  const modal = shared!.shadowRoot!.querySelector("wt-modal")!;
  expect(modal.heading).toBe("Delete Lunch?");
  expect(body(el)).toContain("Lunch is open in Winter.");
  const irreversible = shared!.shadowRoot!.querySelector("[data-irreversible]");
  expect(irreversible?.textContent).toBe(VENUE_SERVICE_STRINGS.en["venue.delete_irreversible"]);
  expect(irreversible?.querySelector("strong")).toBeNull();
  const action = shared!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=delete-confirm]",
  )!;
  expect(action.textContent!.trim()).toBe("Delete");
  expect(action.disabled).toBe(true);
});

it("names affected seasons and special days, and labels the hours with their season", async () => {
  const el = await mount(
    impactOf({
      seasons: ["Spring", "Summer", "Autumn", "Winter"],
      specialDays: 2,
      routing: { stations: ["Kitchen"], noPreparation: false },
    }),
  );
  el.schedule = {
    ...el.schedule,
    hours: [
      { start: 1, end: 4, spans: ["20:00–23:00"] },
      { start: 5, end: 6, spans: ["20:00–00:30"] },
    ],
  };
  await el.updateComplete;
  expect(body(el)).toContain("Lunch is open in all four seasons and on 2 special days.");
  expect(body(el)).toContain("Winter: Mon–Thu 20:00–23:00 and Fri–Sat 20:00–00:30");
  expect(body(el)).toContain("Its prep-station routing (Kitchen) is removed either way.");
  expect(heading(el)).toBe("Delete Lunch?");
});

it("names a single season and special day, and condenses a week with more than three runs", async () => {
  const el = await mount(
    impactOf({
      seasons: ["Winter"],
      specialDays: 1,
      routing: { stations: ["Kitchen", "Bar"], noPreparation: true },
    }),
  );
  el.schedule = {
    ...el.schedule,
    hours: [1, 3, 5, 7].map((day) => ({ start: day, end: day, spans: ["12:00–14:00"] })),
  };
  await el.updateComplete;
  expect(body(el)).toContain("Lunch is open in Winter and on 1 special day.");
  expect(body(el)).toContain("Winter: Varies by day");
  expect(body(el)).not.toContain("12:00");
  expect(body(el)).toContain("Bar, Kitchen and No preparation");
});

it("warns that deleting the only painted period closes the department every day", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"], replacements: [] }));
  expect(body(el)).toContain("Lunch is the only period for Restaurant.");
  expect(el.shadowRoot!.querySelector(".body strong")!.textContent).toBe(
    "Deleting it closes Restaurant every day of the year",
  );
  expect(body(el)).toContain("To keep Restaurant open, add another period for it first.");
  expect(confirm(el).textContent!.trim()).toBe("Delete");
  expect(confirm(el).disabled).toBe(false);
  expect(picker(el)).toBeNull();
});

it("avoids a gendered adjective in the Spanish only-period hint", async () => {
  setLocale("es");
  const el = await mount(impactOf({ seasons: ["Winter"], replacements: [] }));
  const hint = el.shadowRoot!.querySelector(".body .hint")?.textContent;
  expect(hint).toContain("Restaurant");
  expect(hint).not.toContain(VENUE_SERVICE_STRINGS.es["special.open"].toLowerCase().slice(0, -1));
});

it("a period painted nowhere and named nowhere says only that no hours change", async () => {
  const el = await mount(impactOf());
  expect(body(el)).toBe("Not painted anywhere. No hours change.");
  expect(picker(el)).toBeNull();
  expect(heading(el)).toBe("Delete Lunch?");
  expect(confirm(el).textContent!.trim()).toBe("Delete");
});

it("a period named only in routing says its lines are deleted and offers no replacement", async () => {
  const el = await mount(impactOf({ routing: { stations: ["Kitchen"], noPreparation: false } }));
  const text = body(el);
  expect(text).toContain("Its prep-station routing (Kitchen) is removed.");
  expect(text).toContain("No hours change.");
  expect(picker(el)).toBeNull();
});

it("requires an explicit choice and sends the chosen replacement or closure", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  expect(confirm(el).disabled).toBe(true);
  const choices = el.shadowRoot!.querySelectorAll<HTMLInputElement>("input[type=radio]");
  expect([...choices].map((choice) => choice.checked)).toEqual([false, false]);
  const field = picker(el)!;
  expect(field.label).toBe("Replace with");
  expect(field.showEmptyOption).toBe(false);
  expect(field.value).toBe("");
  expect(field.options).toEqual([
    { value: "p2", label: "Dinner" },
    { value: "p3", label: "Brunch" },
  ]);
  const confirmed = listen(el, "period-delete-confirm");
  confirm(el).click();
  choices[0]!.click();
  await el.updateComplete;
  expect(confirm(el).disabled).toBe(true);
  await choose(el, "p2");
  expect(field.value).toBe("p2");
  expect(choices[0]!.checked).toBe(true);
  expect(body(el)).toContain("Dinner’s menus and last orders apply then instead.");
  confirm(el).click();
  choices[1]!.click();
  await el.updateComplete;
  expect(body(el)).toContain("No orders can be taken then.");
  confirm(el).click();
  expect(confirmed).toEqual([
    { periodId: "p1", replacementPeriodId: "p2" },
    { periodId: "p1", replacementPeriodId: null },
  ]);
});

it("gives the disabled Delete button a description for both incomplete choices", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  const button = confirm(el);
  const body = () => el.shadowRoot!.querySelector(".body")!.textContent;
  await button.updateComplete;
  expect(body()).not.toContain("Choose what happens to the hours to enable Delete.");
  await expect
    .element(button.shadowRoot!.querySelector("button")!)
    .toHaveAccessibleDescription("Choose what happens to the hours to enable Delete.");
  el.shadowRoot!.querySelector<HTMLInputElement>("#transfer-hours")!.click();
  await el.updateComplete;
  expect(body()).not.toContain("Choose a replacement period to enable Delete.");
  await expect
    .element(button.shadowRoot!.querySelector("button")!)
    .toHaveAccessibleDescription("Choose a replacement period to enable Delete.");
  await choose(el, "p2");
  expect(body()).not.toContain("Choose a replacement period to enable Delete.");
  await expect.element(button.shadowRoot!.querySelector("button")!).toHaveAccessibleDescription("");
});

it("the Replace-with choice resets when another period is shown", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  await choose(el, "p2");
  el.period = { id: "p9", name: "Tea" };
  el.impact = impactOf({ seasons: ["Winter"] });
  await el.updateComplete;
  expect(picker(el)!.value).toBe("");
  expect(confirm(el).disabled).toBe(true);
});

it("a new impact replaces the stations and seasons shown, keeps a refusal, and drops a replacement it no longer lists", async () => {
  const el = await mount(
    impactOf({
      seasons: ["Spring", "Summer", "Autumn", "Winter"],
      routing: { stations: ["Kitchen"], noPreparation: false },
    }),
  );
  await choose(el, "p2");
  el.refusal = { code: "hours.clock_changed" };
  await el.updateComplete;
  el.impact = impactOf({
    seasons: ["Summer", "Autumn", "Winter"],
    routing: { stations: ["Bar"], noPreparation: false },
    replacements: [{ id: "p3", name: "Brunch" }],
  });
  await el.updateComplete;
  const text = body(el);
  expect(text).toContain("in Summer, Autumn and Winter.");
  expect(text).not.toContain("all four seasons");
  expect(text).toContain("Its prep-station routing (Bar) is removed either way.");
  expect(text).not.toContain("Kitchen");
  expect(picker(el)!.value).toBe("");
  expect(confirm(el).disabled).toBe(true);
  expect(bottom(el)).toBe(
    "The business-day start changed. Check what deleting it changes, then delete it again.",
  );
  const confirmed = listen(el, "period-delete-confirm");
  confirm(el).click();
  expect(confirmed).toEqual([]);
});

it("a new impact that still lists the chosen replacement keeps it", async () => {
  const el = await mount(impactOf({ seasons: ["Spring", "Summer", "Autumn", "Winter"] }));
  await choose(el, "p3");
  el.impact = impactOf({ seasons: ["Summer", "Winter"] });
  await el.updateComplete;
  expect(picker(el)!.value).toBe("p3");
});

it("keeps the Replace-with choice while the impact is read again, and while the new impact lists it", async () => {
  const el = await mount(impactOf({ seasons: ["Spring", "Summer", "Autumn", "Winter"] }));
  await choose(el, "p3");
  el.impact = undefined;
  await el.updateComplete;
  expect(confirm(el).disabled).toBe(true);
  el.impact = impactOf({ seasons: ["Summer", "Winter"] });
  await el.updateComplete;
  expect(picker(el)!.value).toBe("p3");
  expect(body(el)).toContain("Brunch’s menus and last orders apply then instead.");
  const confirmed = listen(el, "period-delete-confirm");
  confirm(el).click();
  expect(confirmed).toEqual([{ periodId: "p1", replacementPeriodId: "p3" }]);
});

it("a failed read is shown at the bottom over a refusal, with Try again, and the refusal returns once the read succeeds", async () => {
  const el = await mount();
  el.refusal = { code: "hours.clock_changed" };
  el.readError = "What deleting it changes could not be read.";
  await el.updateComplete;
  expect(previewError(el)).toBe("What deleting it changes could not be read.");
  expect(retry(el)).not.toBeNull();
  expect(confirm(el).disabled).toBe(true);
  el.readError = "";
  el.impact = impactOf();
  await el.updateComplete;
  expect(bottom(el)).toBe(
    "The business-day start changed. Check what deleting it changes, then delete it again.",
  );
  expect(confirm(el).disabled).toBe(false);
});

it("a failed re-read beside a shown impact keeps a refusal's sentence at the bottom, and offers Try again", async () => {
  const el = await mount(impactOf({ seasons: ["Summer", "Winter"] }));
  await choose(el, "p2");
  el.refusal = clockChangeConflict;
  el.readError = "What deleting it changes could not be read.";
  await el.updateComplete;
  expect(bottom(el)).toBe(clockChangeConflictSentence);
  expect(retry(el)).not.toBeNull();
  expect(body(el)).toContain("in Summer and Winter.");
  expect(confirm(el).disabled).toBe(false);

  el.refusal = { code: "menu_period.invalid", params: { field: "replacementPeriodId" } };
  await el.updateComplete;
  expect(previewError(el)).toBe("What deleting it changes could not be read.");
  expect(picker(el)!.error).toBe("Choose another period.");
  expect(retry(el)).not.toBeNull();
});

it("a Replace-with choice is dropped when a new impact no longer offers the picker", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  await choose(el, "p2");
  expect(body(el)).toContain("Dinner’s menus and last orders apply then instead.");
  el.impact = impactOf();
  await el.updateComplete;
  expect(picker(el)).toBeNull();
  expect(body(el)).toBe("Not painted anywhere. No hours change.");
  const confirmed = listen(el, "period-delete-confirm");
  confirm(el).click();
  expect(confirmed).toEqual([{ periodId: "p1", replacementPeriodId: null }]);
});

it.each([false, true])(
  "a replacement refusal marks Replace with and keeps Confirm enabled (busy: %s)",
  async (busy) => {
    const el = await mount(impactOf({ seasons: ["Winter"] }));
    await choose(el, "p2");
    const remove = confirm(el);
    await remove.updateComplete;
    remove.shadowRoot!.querySelector("button")!.focus();
    expect(sharedRoot(el).activeElement).toBe(remove);
    el.busy = busy;
    await el.updateComplete;
    el.refusal = { code: "menu_period.invalid", params: { field: "replacementPeriodId" } };
    await el.updateComplete;
    expect(picker(el)!.error).toBe("Choose another period.");
    expect(bottom(el)).toBe("");
    if (busy) {
      expect(el.shadowRoot!.activeElement).not.toBe(picker(el));
      el.busy = false;
    }
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(picker(el));
    expect(confirm(el).disabled).toBe(false);
  },
);

it("any other refusal shows one sentence at the bottom and keeps Confirm", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  await choose(el, "p2");
  const cases: [Record<string, unknown>, string][] = [
    [
      { code: "hours.clock_changed" },
      "The business-day start changed. Check what deleting it changes, then delete it again.",
    ],
    [clockChangeConflict, clockChangeConflictSentence],
    [{ code: "menu_period.not_found" }, "This period no longer exists."],
    [{ code: "department.not_found" }, "This department no longer exists."],
    [{ code: "network" }, "Request unsuccessful, please try again."],
  ];
  for (const [refusal, sentence] of cases) {
    el.refusal = refusal as PeriodDeleteDialog["refusal"];
    await el.updateComplete;
    expect(bottom(el), String(refusal.code)).toBe(sentence);
    expect(picker(el)!.error).toBe("");
    expect(confirm(el).disabled).toBe(false);
  }
});

it("choosing another replacement clears a refusal that named Replace with", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  el.refusal = { code: "menu_period.invalid", params: { field: "replacementPeriodId" } };
  await el.updateComplete;
  await choose(el, "p3");
  expect(picker(el)!.error).toBe("");
  expect(bottom(el)).toBe("");
});

it("Spanish: the delete heading, routing and replacement picker", async () => {
  setLocale("es");
  const strings = VENUE_SERVICE_STRINGS.es;
  const list = new Intl.ListFormat("es");
  const el = await mount(
    impactOf({
      seasons: ["Summer", "Winter"],
      routing: { stations: ["Bar", "Wine", "bakery"], noPreparation: true },
    }),
  );
  expect(heading(el)).toBe(strings["opening.delete_confirm"].replace("{name}", "Lunch"));
  expect(confirm(el).textContent!.trim()).toBe(strings["venue.delete"]);
  const text = body(el);
  const seasons = strings["period.delete_in_seasons"].replace(
    "{seasons}",
    list.format(["Summer", "Winter"]),
  );
  expect(text).toContain(
    strings["period.delete_open_in"].replace("{name}", "Lunch").replace("{where}", seasons),
  );
  expect(text).toContain(
    `(${list.format(["bakery", "Bar", "Wine", strings["prep.no_preparation"]])})`,
  );
  expect(picker(el)!.label).toBe(VENUE_SERVICE_STRINGS.es["period.replace_with"]);
  expect(picker(el)!.placeholder).toBe(VENUE_SERVICE_STRINGS.es["period.replace_pick"]);
  el.impact = impactOf();
  await el.updateComplete;
  expect(body(el)).toBe(VENUE_SERVICE_STRINGS.es["period.delete_nothing"]);
  el.refusal = { code: "hours.clock_changed" };
  await el.updateComplete;
  expect(bottom(el)).toBe(VENUE_SERVICE_STRINGS.es["period.delete_clock_changed"]);
});

it("while loading Confirm is quiet (secondary) and disabled; a failed read shows Retry, which emits period-delete-retry", async () => {
  const el = await mount();
  expect(confirm(el).variant).toBe("secondary");
  expect(confirm(el).disabled).toBe(true);
  expect(sharedRoot(el).querySelector("[role=status]")!.textContent!.trim()).toBe(
    "Checking what changes…",
  );
  expect(retry(el)).toBeNull();

  el.readError = "The deletion impact could not be loaded.";
  await el.updateComplete;
  expect(previewError(el)).toBe("The deletion impact could not be loaded.");
  const retries = listen(el, "period-delete-retry");
  const action = retry(el)!;
  expect(action.textContent!.trim()).toBe("Try again");
  action.click();
  expect(retries).toEqual([{}]);
  expect(confirm(el).disabled).toBe(true);

  el.readError = "";
  el.impact = impactOf();
  await el.updateComplete;
  expect(confirm(el).variant).toBe("danger");
  expect(confirm(el).disabled).toBe(false);
  const status = sharedRoot(el).querySelector("[role=status]")!;
  expect(status.querySelector("wt-spinner")).toBeNull();
  expect(status.textContent!.trim()).toBe("");
});

it("a failed re-read while an earlier impact is on screen shows the error and Retry, and keeps the impact", async () => {
  const el = await mount(impactOf({ seasons: ["Summer", "Winter"] }));
  await choose(el, "p2");
  expect(retry(el)).toBeNull();
  el.readError = "What deleting it changes could not be read.";
  await el.updateComplete;
  expect(previewError(el)).toBe("What deleting it changes could not be read.");
  expect(body(el)).toContain("in Summer and Winter.");
  const retries = listen(el, "period-delete-retry");
  const action = retry(el);
  expect(action, "Retry beside a shown impact").not.toBeNull();
  action!.click();
  expect(retries).toEqual([{}]);
  expect(confirm(el).disabled).toBe(false);
});

it("disables the period choices and Cancel while Delete is in flight", async () => {
  const el = await mount(impactOf({ seasons: ["Winter"] }));
  await choose(el, "p2");
  const transfer = el.shadowRoot!.querySelector<HTMLInputElement>("#transfer-hours")!;
  expect(confirm(el).disabled).toBe(false);
  expect(getComputedStyle(transfer).opacity).toBe("1");
  const shared = el.shadowRoot!.querySelector("wt-delete-dialog")!;
  const cancel = shared.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=delete-cancel]",
  )!;
  await cancel.updateComplete;
  const nativeCancel = cancel.shadowRoot!.querySelector("button")!;
  expect(nativeCancel.disabled).toBe(false);
  el.busy = true;
  await el.updateComplete;
  await shared.updateComplete;
  await cancel.updateComplete;
  expect(nativeCancel.disabled).toBe(true);
  expect(confirm(el).loading).toBe(true);
  expect(picker(el)!.disabled).toBe(true);
  expect(transfer.matches(":disabled")).toBe(true);
  expect(getComputedStyle(transfer).opacity).toBe("0.5");
});

it("joins affected seasons and stations in Galician when deleting a period", async () => {
  setLocale("gl-ES");
  const el = await mount(
    impactOf({
      seasons: ["Spring", "Winter"],
      routing: { stations: ["Kitchen", "Bar"], noPreparation: false },
    }),
  );
  el.schedule = {
    ...el.schedule,
    hours: [
      { start: 1, end: 1, spans: ["12:00–14:00"] },
      { start: 2, end: 2, spans: ["19:00–22:00"] },
    ],
  };
  await el.updateComplete;
  expect(body(el)).toContain("Lun 12:00–14:00 e Mar 19:00–22:00");
  expect(body(el)).toContain("Spring e Winter");
  expect(body(el)).toContain("Bar e Kitchen");
});
