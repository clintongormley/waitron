import type { SizeLimitsTable } from "./size-limits-table.js";
import "./size-limits-table.js";
import { afterEach, expect, it } from "vitest";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../test-helpers.js";
import { tf } from "../strings.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";

const initialLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(initialLocale);
});

const zones = [
  { zoneId: "room", sizes: [2, null, null, null], walkInTables: 2 },
  { zoneId: "deck", sizes: [0, 0, 0, 0], walkInTables: 0 },
];

async function table() {
  setLocale("en");
  const { el, host } = await mountWidget<SizeLimitsTable>("booking-size-limits", {
    zones,
    names: new Map([
      ["room", "Dining room"],
      ["deck", "Terrace"],
    ]),
  });
  expect(el.shadowRoot).toBeTruthy();
  return { el, host, root: el.shadowRoot! };
}

it("shows words until opened and edits just one size in one zone before regrouping", async () => {
  const { el, root } = await table();
  const group = root.querySelector("button")!;
  expect(group.textContent).toContain("2 to 4 guests");
  const row = group.closest("tr")!;
  expect(
    Array.from(row.cells)
      .slice(1)
      .map((cell) => cell.textContent.trim()),
  ).toEqual(["No limit", "None"]);
  expect(row.querySelector("wt-combobox")).toBeNull();
  group.click();
  await el.updateComplete;
  expect(group.getAttribute("aria-expanded")).toBe("true");
  expect(row.cells[1]!.textContent.trim()).toBe("");
  const lists = root.querySelectorAll("wt-combobox");
  expect(lists).toHaveLength(8);
  expect(lists[5]!.label).toContain("Terrace");
  expect(lists[5]!.label).toContain("3 guests");
  await chooseOption(lists[5]!, "4");
  await el.updateComplete;
  expect(el.zones[1]!.sizes).toEqual([0, 0, 4, 0]);
  expect(el.zones[0]).toEqual(zones[0]);
  expect(zones[1]!.sizes).toEqual([0, 0, 0, 0]);
  expect(root.querySelector("button")!.getAttribute("aria-expanded")).toBe("true");
  root.querySelector("button")!.click();
  await el.updateComplete;
  expect(root.querySelector("button")).toBeNull();
  expect(root.querySelectorAll("wt-combobox")[5]!.value).toBe("4");
});

it("keeps party sizes visible when the zone columns scroll", async () => {
  const { host, root } = await table();
  host.style.width = "280px";
  const scroll = root.querySelector("table")!.parentElement!;
  const label = root.querySelector("tbody th")!;
  const x = label.getBoundingClientRect().left;
  scroll.scrollLeft = 80;
  expect(scroll.scrollLeft).toBeGreaterThan(0);
  expect(label.getBoundingClientRect().left).toBeCloseTo(x);
  expect(host.scrollWidth).toBe(host.clientWidth);
});

it("reports the changed walk-in reserve for the selected zone to the editor", async () => {
  const { el, root } = await table();
  let changed;
  el.addEventListener("limits-change", () => {
    changed = el.zones;
  });
  root
    .querySelectorAll("wt-number-stepper")[1]!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "3" } }));
  expect(changed).toEqual([zones[0], { ...zones[1], walkInTables: 3 }]);
});

it("leaves a single size editable when its new answer matches the group below", async () => {
  const { el, root } = await table();
  await chooseOption(root.querySelector("wt-combobox")!, "all");
  await el.updateComplete;
  expect(el.zones[0]!.sizes[0]).toBeNull();
  expect(root.querySelectorAll("wt-combobox")).toHaveLength(2);
  expect(root.querySelector("button")!.textContent).toContain("2 to 4 guests");
});

it("names the reserve buttons in the staff language with their zone", async () => {
  const { el, root } = await table();
  setLocale("es-ES");
  el.requestUpdate();
  await el.updateComplete;
  const stepper = root.querySelector("wt-number-stepper")!;
  await stepper.updateComplete;
  expect(
    stepper.shadowRoot!.querySelector('button[data-step="1"]')!.getAttribute("aria-label"),
  ).toBe(tf("booking.increase", { label: stepper.label }));
});
