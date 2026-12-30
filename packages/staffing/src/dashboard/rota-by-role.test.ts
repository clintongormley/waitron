import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens, EMPTY_REQUIRED } from "@waitron/ui";
import type { LitElement } from "lit";
import { rotaApi, rotaWeek } from "../testing/rota-fixture.js";
import "./rota-view.js";

let view: LitElement;
beforeEach(() => setLocale("en"));
afterEach(() => {
  view.remove();
  setLocale("en");
});

function twoAreas() {
  const week = rotaWeek();
  const day = week.days[3]!;
  const shift = week.shifts.find((s) => s.shiftId === "over")!;
  week.people.find((p) => p.personId === shift.personId)!.name = "Marta";
  Object.assign(shift, { start: 360, startsAt: day.businessDay + "T11:00:00Z" });
  const area = week.areas[1]!.area;
  const slot = {
    ...week.days[4]!.areas[0]!.match.slots[0]!.slot,
    area,
    businessDay: day.businessDay,
  };
  day.areas.push({
    area,
    match: {
      over: [],
      slots: [
        {
          slot: { ...slot, key: "late", start: 360, startsAt: "12:00" },
          status: { kind: "unfilled" },
        },
        { slot: { ...slot, key: "early" }, status: { kind: "unfilled" } },
      ],
    },
  });
  return week;
}
async function mount(week = twoAreas(), width = 1280) {
  view = document.createElement("staffing-rota") as LitElement;
  view.style.width = width + "px";
  Object.assign(view, {
    week: week.week,
    api: rotaApi(async () => week).api,
    canWrite: true,
    canOpenStaffing: true,
    layout: "role",
    params: { area: "everyone" },
  });
  document.body.append(view);
  applyTokens(view);
  await vi.waitFor(() =>
    expect(view.shadowRoot?.querySelector("rota-day,rota-by-role,rota-by-person")).toBeTruthy(),
  );
  Object.assign(view, { day: week.days[3]!.businessDay });
  await view.updateComplete;
  const grid = view.shadowRoot!.querySelector<LitElement>("rota-day,rota-by-role,rota-by-person")!;
  await grid.updateComplete;
  return grid.shadowRoot!;
}
it.each([1280, 390])(
  "shows the area only where a role spans areas and sorts by time then name at %i",
  async (width) => {
    const root = await mount(twoAreas(), width);
    const cards = Array.from(
      root.querySelectorAll("[data-slot=early],[data-slot=late],[data-kind=over]"),
    );
    expect(cards.map((c) => c.getAttribute("data-slot") ?? "shift")).toEqual([
      "early",
      "shift",
      "late",
    ]);
    expect(cards[0]!.textContent).toContain("Restaurant");
    expect(cards[1]!.textContent).toContain("Marta");
    expect(cards[1]!.textContent).toContain("Kitchen");
    expect(cards[2]!.textContent).toContain("Restaurant");
    if (width === 1280) {
      expect(root.querySelector("[data-slot=filled]")!.textContent).not.toContain("Kitchen");
      expect(root.querySelector("tbody tr:last-child th")!.textContent).toContain("Not in a slot");
    }
  },
);
it("keeps the only area and asks for a choice when two are possible", async () => {
  const root = await mount();
  const rows = root.querySelectorAll("tbody tr");
  for (const [index, expected] of ["station:kitchen", ""].entries()) {
    rows[index]!.querySelector<HTMLElement>("[data-test=cell-add]")!.click();
    await view.updateComplete;
    const dialog = view.shadowRoot!.querySelector<LitElement>("rota-shift-dialog")!;
    await dialog.updateComplete;
    const field =
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=area]")!;
    expect(field.value).toBe(expected);
    if (!expected) {
      const start = dialog.shadowRoot!.querySelector("[name=startsAt]")!;
      start.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "09:00" } }));
      await dialog.updateComplete;
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
      await dialog.updateComplete;
      expect(field.error).toBe(EMPTY_REQUIRED);
    } else {
      dialog.dispatchEvent(new CustomEvent("shift-close"));
      await view.updateComplete;
    }
  }
});
it("offers painting when no area has needs and keeps existing shifts", async () => {
  const week = twoAreas();
  for (const day of week.days) for (const a of day.areas) a.match.slots = [];
  const root = await mount(week);
  expect(view.shadowRoot!.textContent).toContain("No area has staffing needs this week.");
  expect(view.shadowRoot!.querySelector("[data-test=paint]")).toBeTruthy();
  expect(root.textContent).toContain("Marta");
});

it("keeps the day count in the chosen area when drawing people", async () => {
  const week = twoAreas();
  await mount(week);
  Object.assign(view, { layout: "person", params: { area: "station:kitchen" } });
  await view.updateComplete;
  const grid = view.shadowRoot!.querySelector<LitElement>("rota-by-person")!;
  await grid.updateComplete;
  const note = grid.shadowRoot!.querySelector('[data-day-head="2026-12-03"]')!;
  expect(note.textContent).toContain("1 not needed");
  expect(note.textContent).not.toContain("unfilled");
});
