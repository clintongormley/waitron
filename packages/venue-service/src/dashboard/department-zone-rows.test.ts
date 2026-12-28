import { afterEach, beforeEach, expect, it } from "vitest";
import { render } from "lit";
import { userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import { zonesModel } from "../testing/department-zones-fixture.js";
import { departmentZones, zoneChanges } from "./department-zones.js";
import "./department-zone-rows.js";

beforeEach(() => setLocale("en"));
afterEach(cleanup);

async function setup() {
  const el = (await mount(
    "<department-zone-rows></department-zone-rows>",
  )) as HTMLElementTagNameMap["department-zone-rows"];
  el.rows = departmentZones(zonesModel, "d1");
  await el.updateComplete;
  return el;
}

it("adds an empty row without a default service and restores both edits on Undo", async () => {
  const el = await setup();
  const root = el.shadowRoot!;
  const saved = el.rows;
  const add = root.querySelector<HTMLElement>("[data-test=add-zone]")!;
  expect(add.getBoundingClientRect().top).toBeGreaterThan(
    root.querySelector(".row:last-of-type")!.getBoundingClientRect().bottom,
  );
  await userEvent.click(add!);
  const name = () => [...root.querySelectorAll("wt-input")].at(-1)!;
  const service = () => [...root.querySelectorAll("wt-segmented-control")].at(-1)!;
  expect(name().value).toBe("");
  expect(name().getAttribute("name")).toBe("zoneName");
  expect(service().getAttribute("name")).toBe("orderStart");
  expect(service().label).toBe("Service");
  expect(service().value).toBe("");
  expect(root.activeElement).toBe(name());
  el.attempted = true;
  await el.updateComplete;
  expect(name().invalid).toBe(true);
  expect(service().invalid).toBe(true);
  await userEvent.fill(name().shadowRoot!.querySelector("input")!, "Garden");
  await userEvent.click(service().shadowRoot!.querySelectorAll("[role=radio]")[1]!);
  expect(service().invalid).toBe(false);
  await userEvent.click(root.querySelector("[data-test=remove-zone]")!);
  expect(el.rows).toEqual(saved);
  expect(root.activeElement).toBe(add);
  const footer = document.createElement("div");
  el.parentElement!.append(footer);
  render(el.renderUndo(), footer);
  const toast = footer.querySelector("wt-toast")!;
  await toast.updateComplete;
  expect(toast.message).toBe("Garden removed");
  expect(toast.duration).toBe(0);
  await userEvent.click(toast.querySelector("button")!);
  expect(name().value).toBe("Garden");
  expect(service().value).toBe("counter");
  expect(zoneChanges(el.rows, saved)).toEqual([
    {
      index: 3,
      input: { name: "Garden", orderStart: "counter", paidWhen: null, collectionNumber: null },
    },
  ]);
});

it("keeps the saved zone identity when requesting deletion after a rename", async () => {
  const el = await setup();
  const root = el.shadowRoot!;
  const bin = root.querySelector("wt-row-actions");
  expect(bin).toBeTruthy();
  const deletions: string[] = [];
  el.addEventListener("delete-zone", (event) =>
    deletions.push((event as CustomEvent).detail.zoneId),
  );
  await userEvent.fill(
    root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
    "Patio",
  );
  await userEvent.click(bin!.shadowRoot!.querySelector("button")!);
  expect(deletions).toEqual(["z2"]);
  expect(el.rows.map((row) => row.name)).toEqual(["Patio", "Same", "Terrace"]);
});

it("keeps zone names aligned beside a long refusal, a setup note and Remove", async () => {
  const el = await setup();
  el.style.width = "576px";
  el.model = {
    ...zonesModel,
    readiness: [{ code: "zone.menu_unpublished", zoneId: "z2", zoneName: "Bar" }],
  };
  const root = el.shadowRoot!;
  await userEvent.click(root.querySelector("[data-test=add-zone]")!);
  const action = root.querySelector("wt-row-actions")!;
  const top = action.getBoundingClientRect().top;
  el.refusal = {
    index: 0,
    field: "orderStart",
    message: "Dining room has tables, and Counter service needs a zone without tables.",
  };
  await el.updateComplete;
  expect(action.getBoundingClientRect().top).toBe(top);
  const widths = [...root.querySelectorAll("wt-input")].map((n) => n.offsetWidth);
  expect(new Set(widths).size).toBe(1);
  expect(widths[0]).toBeGreaterThan(180);
  const note = root.querySelector("[part=setup-issue]")!;
  expect(getComputedStyle(note, "::before").content).not.toBe("none");
});

it("leaves one gap above Add zone without zones", async () => {
  const el = await setup();
  el.rows = [];
  await el.updateComplete;
  const root = el.shadowRoot!;
  const add = root.querySelector("[data-test=add-zone]")!.getBoundingClientRect();
  const heading = root.querySelector("h2")!.getBoundingClientRect();
  expect(add.top - heading.bottom).toBeCloseTo(parseFloat(getComputedStyle(el).rowGap), 0);
});
