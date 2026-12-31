import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens, EMPTY_REQUIRED } from "@waitron/ui";
import { warningList } from "./rota-warning-list.js";
import { render, type LitElement } from "lit";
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
  day.areas.unshift({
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
    expect(cards[1]!.querySelector("small")!.textContent).toBe("Kitchen");
    expect(cards[2]!.textContent).toContain("Restaurant");
    if (width === 1280) {
      expect(root.querySelector("[data-slot=part] small")!.textContent).toBe("Kitchen");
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
  expect(view.shadowRoot!.querySelector("[data-test=unpainted] h3")!.textContent?.trim()).toBe(
    "No area has staffing needs this week",
  );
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

it.each([1280, 390])("steps through role cards in their drawn order at %i", async (width) => {
  const week = twoAreas();
  const slots = week.days[3]!.areas[0]!.match.slots;
  slots.push({
    slot: { ...slots[1]!.slot, key: "short", end: 360, endsAt: "12:00" },
    status: { kind: "unfilled" },
  });
  const root = await mount(week, width);
  expect(
    Array.from(root.querySelectorAll("[data-slot=early],[data-slot=short]"), (c) =>
      c.getAttribute("data-slot"),
    ),
  ).toEqual(["short", "early"]);
  for (const [kind, key] of [
    ["unfilled", "short"],
    ["unfilled", "early"],
    ["partly", "part"],
    ["over", "over"],
  ] as const) {
    view
      .shadowRoot!.querySelector<HTMLElement>(`[data-test=attention] [data-kind=${kind}]`)!
      .click();
    await vi.waitFor(() =>
      expect(root.activeElement?.getAttribute(kind === "over" ? "data-shift" : "data-slot")).toBe(
        key,
      ),
    );
  }
  if (width === 390) {
    root.querySelector<HTMLElement>("button.add")!.click();
    await view.updateComplete;
    expect(view.shadowRoot!.querySelector("rota-shift-dialog")).toMatchObject({
      open: true,
      area: "",
    });
  }
});

it("shows only the no-active-areas message when no staffing page can be painted", async () => {
  const week = rotaWeek();
  week.areas = [];
  for (const day of week.days) day.areas = [];
  await mount(week);
  expect(view.shadowRoot!.textContent).toContain("No active areas.");
  expect(view.shadowRoot!.querySelector("[data-test=unpainted]")).toBeNull();
});

it.each(["closed", "removed"])("does not ask for a second area for a %s location", async (kind) => {
  const week = rotaWeek();
  if (kind === "closed")
    week.days[0]!.areas.push({
      area: week.areas[1]!.area,
      match: { slots: [], over: [], closedRoleIds: ["head"] },
    });
  else
    week.shifts.push({
      ...week.shifts[0]!,
      shiftId: "gone",
      area: { kind: "station", id: "gone" },
    });
  const root = await mount(week);
  expect(root.querySelector("[data-slot=filled]")!.textContent).not.toContain("Kitchen");
  root.querySelector<HTMLElement>("[data-test=cell-add]")!.click();
  await view.updateComplete;
  expect(view.shadowRoot!.querySelector("rota-shift-dialog")).toMatchObject({
    area: "station:kitchen",
  });
});

it("puts names in order when both times match", async () => {
  const week = twoAreas();
  const shift = week.shifts.find((s) => s.shiftId === "over")!;
  week.shifts.push({ ...shift, shiftId: "second", personId: "joan" });
  week.shifts.push({
    ...shift,
    shiftId: "shorter",
    personId: "marc",
    end: 540,
    endsAt: shift.businessDay + "T14:00:00Z",
  });
  week.days[3]!.areas[1]!.match.over.push("second", "shorter");
  const root = await mount(week);
  expect(
    Array.from(root.querySelectorAll("[data-kind=over] strong"), (e) => e.textContent),
  ).toEqual(["Marc", "Joan", "Marta"]);
  for (const id of ["shorter", "second", "over"]) {
    view.shadowRoot!.querySelector<HTMLElement>("[data-test=attention] [data-kind=over]")!.click();
    await vi.waitFor(() => expect(root.activeElement?.getAttribute("data-shift")).toBe(id));
  }
});

it("prefills the only area when the role has places only on a closed day", async () => {
  const week = rotaWeek();
  for (const day of week.days) day.areas[0]!.match = { slots: [], over: [] };
  week.shifts = week.shifts.filter((s) => s.shiftId === "unlinked");
  week.days[0]!.areas[0]!.match.closedRoleIds = ["head"];
  const root = await mount(week);
  root.querySelector<HTMLElement>("[data-test=cell-add]")!.click();
  await view.updateComplete;
  expect(view.shadowRoot!.querySelector("rota-shift-dialog")).toMatchObject({
    area: "station:kitchen",
  });
});

it("names the chosen area below the title when filling a place across areas", async () => {
  const root = await mount();
  root.querySelector<HTMLElement>("[data-slot=early]")!.click();
  await vi.waitFor(() =>
    expect(
      view
        .shadowRoot!.querySelector("slot-picker")
        ?.shadowRoot?.querySelector("[data-test=picker-sub]")?.textContent,
    ).toBe("Restaurant"),
  );
});

it("can start an empty week from every role when showing Everyone on a wide screen", async () => {
  const week = rotaWeek();
  week.shifts = [];
  for (const day of week.days) {
    day.areas = [];
    day.notInSlot = [];
  }
  const root = await mount(week);
  const rows = root.querySelectorAll("tbody tr");
  expect(Array.from(rows, (row) => row.querySelector("th")!.textContent.trim())).toEqual([
    "Head chef",
    "Sous chef",
  ]);
  for (const row of rows) expect(row.querySelectorAll("[data-test=cell-add]")).toHaveLength(7);
  rows[1]!.querySelector<HTMLElement>("[data-test=cell-add]")!.click();
  await view.updateComplete;
  expect(view.shadowRoot!.querySelector("rota-shift-dialog")).toMatchObject({
    area: "",
    staffRoleId: "sous",
  });
});

it.each([390, 1280])("keeps a former person's warning in Everyone only at %i", async (width) => {
  const week = rotaWeek();
  week.people = week.people.filter((p) => p.personId !== "laia");
  Object.assign(
    week.shifts.find((s) => s.shiftId === "over")!,
    { inactiveName: "Laia", cleanupMinutes: 30, cleanupNote: "Sweep" },
  );
  week.absences[0]!.startsOn = "2026-12-03";
  const root = await mount(week, width);
  const card = () => root.querySelector("[data-kind=over]")!;
  expect(card().querySelector("strong")?.textContent).toBe("Laia");
  expect(card().textContent).toContain("on leave");
  Object.assign(view, { params: { area: "station:kitchen" } });
  await view.updateComplete;
  await (root.host as LitElement).updateComplete;
  expect(card().textContent).toContain("Laia");
  expect(card().textContent).not.toContain("on leave");
  expect(card().textContent).toContain("Sweep");
});

it("keeps a weekly days-off warning in the list and off the role grid", async () => {
  const week = twoAreas();
  const root = await mount(week);
  const grid = root.host as LitElement;
  const breaches = [
    {
      kind: "days_off",
      personId: "ana",
      weekStart: week.week,
      pattern: "two_days",
      source: { kind: "profile", name: "Bar" },
    },
  ] as const;
  Object.assign(grid, { breaches });
  await grid.updateComplete;
  const list = document.createElement("div");
  render(
    warningList(week, [
      ...breaches,
      {
        kind: "days_in_row",
        personId: "ana",
        businessDay: "2026-12-01",
        shiftId: "filled",
        days: 8,
        mostDays: 6,
        source: { kind: "profile", name: "Bar" },
      },
    ]).list,
    list,
  );
  expect(list.textContent).toContain(
    "Tue 1 Dec · 09:00–\u206017:00 · Kitchen · 8 days in a row. Bar: at most 6.",
  );
  expect(list.textContent).toContain("Fewer than 2 days off. Bar.");
  expect(root.textContent).not.toContain("Fewer than 2 days off.");
});
