// The special day editor loads, edits and saves staffing for one date.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens, registerIcons, DROPDOWN_ICONS } from "@waitron/ui";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { StaffingApi } from "./client.js";
import type { StaffingBlock } from "../slots.js";
import type { SpecialDayStaffing, SpecialDayStaffingEdit } from "../staffing-types.js";
import type { StaffingGrid } from "./staffing-grid.js";
import type { StaffingSpecialDayPainter } from "./staffing-special-day-painter.js";
import "./staffing-special-day-painter.js";
import { STAFFING_STRINGS } from "./strings.js";
import { STAFF_ROLES, headChef, sous } from "../testing/season-staffing-fixture.js";
import {
  specialDayApi,
  specialDayStaffing,
  type SpecialDayApiOptions,
} from "../testing/special-day-staffing-fixture.js";

import { LUNCH_GUIDE, BAR_GUIDE, useStaffingGrid } from "../testing/season-staffing-fixture.js";

useStaffingGrid();
registerIcons({
  ...DROPDOWN_ICONS,
  close:
    "M3.7 2.6 8 6.9l4.3-4.3 1.1 1.1L9.1 8l4.3 4.3-1.1 1.1L8 9.1l-4.3 4.3-1.1-1.1L6.9 8 2.6 3.7Z",
  kebab:
    "M6.7 3a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 8a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 13a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0",
  plus: "M7.25 2.5H8.75V7.25H13.5V8.75H8.75V13.5H7.25V8.75H2.5V7.25H7.25Z",
  minus: "M2.5 7.25H13.5V8.75H2.5Z",
});

let painter: StaffingSpecialDayPainter | undefined;
beforeEach(() => setLocale("en"));
afterEach(() => {
  painter?.remove();
  painter = undefined;
  setLocale("en");
});

interface Options extends SpecialDayApiOptions {
  date?: string;
  area?: string;
  readOnly?: boolean;
  liveData?: LiveData;
}
async function mount(options: Options = {}) {
  const { api: fixtureApi, request } = specialDayApi(options);
  const api = options.liveData
    ? new StaffingApi(request as unknown as DashboardRequest, options.liveData)
    : fixtureApi;
  const open = vi.fn();
  painter = document.createElement("staffing-special-day-painter");
  painter.api = api;
  painter.specialDayId = "xmas";
  painter.date = options.date ?? "";
  painter.month = "2026-12";
  if (options.area) painter.area = options.area;
  painter.readOnly = options.readOnly ?? false;
  painter.open = open;
  applyTokens(painter);
  document.body.append(painter);
  await settle(painter);
  return { painter, request, open };
}
async function settle(el: StaffingSpecialDayPainter) {
  for (let i = 0; i < 4; i++) {
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
  }
}
const root = (el: StaffingSpecialDayPainter) => el.shadowRoot!;
const frame = (el: StaffingSpecialDayPainter) =>
  root(el).querySelector<HTMLElementTagNameMap["painter-frame"]>("painter-frame")!;
/** The frame sends painter-close from wt-modal's wt-close, which the browser fires on the next
 *  rendered frame, so a test waits for it rather than for a timer. */
function closed(painter: StaffingSpecialDayPainter) {
  return new Promise<void>((resolve) =>
    frame(painter).addEventListener("painter-close", () => resolve(), { once: true }),
  );
}
const grid = (el: StaffingSpecialDayPainter) =>
  root(el).querySelector<StaffingGrid>("staffing-grid")!;
const byTest = (el: StaffingSpecialDayPainter, test: string) =>
  root(el).querySelector<HTMLElement>(`[data-test="${test}"]`);
const picker = (el: StaffingSpecialDayPainter) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=area]")!;
const saveButton = (el: StaffingSpecialDayPainter) =>
  frame(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
async function pick(el: StaffingSpecialDayPainter, value: string) {
  picker(el).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await settle(el);
}
async function paint(el: StaffingSpecialDayPainter, key: string, blocks: StaffingBlock[] | null) {
  grid(el).dispatchEvent(
    new CustomEvent("staffing-change", { detail: { key, blocks }, bubbles: true, composed: true }),
  );
  await settle(el);
}
const reads = (request: ReturnType<typeof specialDayApi>["request"]) =>
  request.mock.calls.filter(([path, method]) => path.endsWith("/xmas") && method === "GET");
const dinner: StaffingBlock = {
  staffRoleId: "sc",
  headcount: 1,
  startsAt: "19:00",
  endsAt: "23:00",
};
/** A read that answers at once the first time and, after that, only when `answer` is called. */
function heldRereads() {
  let count = 0;
  const held: { answer: (read: SpecialDayStaffing) => void } = { answer: () => undefined };
  const read = () =>
    ++count === 1
      ? Promise.resolve(specialDayStaffing())
      : new Promise<SpecialDayStaffing>((resolve) => (held.answer = resolve));
  return { read, held, count: () => count };
}

it("titles the special day and draws one column per date, which may follow the season, from one passive read", async () => {
  const { painter, request } = await mount();
  expect(frame(painter).open).toBe(true);
  expect(frame(painter).heading).toBe("Christmas: special day, 24–⁠25 Dec");
  expect(grid(painter).columns).toEqual([
    { key: "eve", label: "Thu 24 Dec", cutover: "06:00" },
    { key: "day", label: "Fri 25 Dec", cutover: "06:00" },
  ]);
  expect(grid(painter).followable).toBe(true);
  expect(grid(painter).days.get("eve")).toEqual([headChef]);
  expect(grid(painter).days.get("day")).toBeNull();
  expect(grid(painter).cutover).toBe("06:00");
  expect(grid(painter).target).toBe("xmas/department:dep-restaurant");
  expect(request).toHaveBeenCalledWith(
    "/management-api/staffing/special-days/xmas",
    "GET",
    undefined,
    { passive: true },
  );
});

it("draws each date's scale and inherited blocks from its own business-day start", async () => {
  const read = specialDayStaffing();
  read.dates[1]!.cutover = "08:15";
  read.areas[0]!.dates[1]!.seasonBlocks = [headChef];
  read.guides["department:dep-restaurant"]!.day = [{ ...LUNCH_GUIDE, startsAt: "09:00" }];
  const { painter } = await mount({ read: async () => read });
  const root = grid(painter).shadowRoot!;
  const rulers = [...root.querySelectorAll(".times")];
  expect(rulers.map((ruler) => ruler.querySelector(".hour")?.textContent)).toEqual([
    "06:00",
    "09:00",
  ]);
  const day = root.querySelector('.day[data-column="day"]')!;
  const box = day.getBoundingClientRect();
  const nine = box.top + box.height / 32;
  for (const selector of [".inherited", ".guide", ".line"]) {
    expect(day.querySelector(selector)!.getBoundingClientRect().top, selector).toBeCloseTo(nine, 0);
  }
});

it("shows inherited blocks only while the date follows, and lets staff edit them", async () => {
  const read = specialDayStaffing();
  const dates = read.areas[0]!.dates;
  dates[0]!.seasonBlocks = [sous];
  dates[1]!.seasonBlocks = [{ ...headChef, startsAt: "06:00" }];
  const { painter } = await mount({ read: async () => read });
  const inherited = (key: string) =>
    grid(painter).shadowRoot!.querySelector(`.day[data-column="${key}"] button.inherited`);
  expect(inherited("eve")).toBeNull();
  expect(inherited("day")?.getAttribute("aria-label") ?? "").toContain("Head chef");
  const note = grid(painter).shadowRoot!.querySelector(".follows")!;
  expect(note.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    inherited("day")!.getBoundingClientRect().top,
  );
  expect(grid(painter).shadowRoot!.querySelector('.day[data-column="day"] button.block')).toBe(
    inherited("day"),
  );
  await paint(painter, "eve", null);
  expect(inherited("eve")?.getAttribute("aria-label") ?? "").toContain("Sous chef");
  await paint(painter, "day", []);
  expect(inherited("day")).toBeNull();
});

it("keeps the same columns from one render to the next", async () => {
  const { painter } = await mount();
  const columns = grid(painter).columns;
  await paint(painter, "day", [dinner]);
  expect(grid(painter).columns).toBe(columns);
});

it("has no stepping between special days", async () => {
  const { painter } = await mount();
  expect(byTest(painter, "previous-season")).toBeNull();
  expect(byTest(painter, "next-season")).toBeNull();
  expect(byTest(painter, "season")).toBeNull();
});

it("lists the departments and then the prep stations, grouped, and starts from the address's area", async () => {
  const { painter } = await mount({ area: "station:st-kitchen" });
  expect(picker(painter).options).toEqual([
    { value: "department:dep-restaurant", label: "Restaurant", group: "Departments" },
    { value: "department:dep-bar", label: "Bar", group: "Departments" },
    { value: "station:st-kitchen", label: "Kitchen", group: "Prep stations" },
  ]);
  expect(picker(painter).value).toBe("station:st-kitchen");
  expect(grid(painter).days.get("eve")).toEqual([sous]);
  expect(grid(painter).days.get("day")).toEqual([]);
});

it("starts from the first area when the address names one the venue does not have", async () => {
  const { painter } = await mount({ area: "station:gone" });
  expect(picker(painter).value).toBe("department:dep-restaurant");
});

it("keeps each area's edits while the picker moves between them, never writing the address", async () => {
  const { painter, open } = await mount();
  await paint(painter, "day", [dinner]);
  await pick(painter, "department:dep-bar");
  expect(grid(painter).days.get("day")).toBeNull();
  await paint(painter, "eve", []);
  await pick(painter, "department:dep-restaurant");
  expect(grid(painter).days.get("day")).toEqual([dinner]);
  await pick(painter, "department:dep-bar");
  expect(grid(painter).days.get("eve")).toEqual([]);
  await pick(painter, "station:nowhere");
  expect(picker(painter).value).toBe("department:dep-bar");
  expect(open).not.toHaveBeenCalled();
});

it("hands the grid the same hours map until the read, the area or the columns change", async () => {
  const { painter } = await mount();
  const guides = grid(painter).guides;
  await paint(painter, "eve", [dinner]);
  expect(grid(painter).days.get("eve")).toEqual([dinner]);
  expect(grid(painter).guides).toBe(guides);
  await pick(painter, "station:st-kitchen");
  expect(grid(painter).guides).not.toBe(guides);
});

it("draws a department's opening hours that date behind it, and sending hours behind a prep station", async () => {
  const { painter } = await mount();
  expect(grid(painter).guides.get("eve")).toEqual([{ ...LUNCH_GUIDE }]);
  expect(grid(painter).guides.get("day")).toEqual([]);
  await pick(painter, "station:st-kitchen");
  expect(grid(painter).guides.get("eve")).toEqual([
    { ...LUNCH_GUIDE, endsAt: "15:30" },
    { ...BAR_GUIDE, endsAt: "17:30" },
  ]);
  expect(grid(painter).guides.get("day")).toEqual([]);
});

it("draws no hours behind a date the read gives no guide for", async () => {
  const { painter } = await mount({
    read: async () => ({ ...specialDayStaffing(), guides: {} }),
  });
  expect(grid(painter).guides.get("eve")).toEqual([]);
});

it("offers only roles that work in the shown area and changes an ineligible selected chip", async () => {
  const { painter } = await mount({
    staffRoles: async () => [
      { ...STAFF_ROLES[0]!, worksIn: [{ kind: "station" as const, id: "st-kitchen" }] },
      { ...STAFF_ROLES[1]!, worksIn: null },
    ],
  });
  const chips = () =>
    [...root(painter).querySelectorAll<HTMLElement>("[data-test^=staff-role-]")].map((chip) =>
      chip.shadowRoot!.querySelector("button")!.innerText.trim(),
    );
  expect(chips()).toEqual(["Sous chef"]);
  expect(grid(painter).chosen).toBe("sc");
  await pick(painter, "station:st-kitchen");
  expect(chips()).toEqual(["Head chef", "Sous chef"]);
  byTest(painter, "staff-role-hc")!.click();
  await settle(painter);
  expect(grid(painter).chosen).toBe("hc");
  await pick(painter, "department:dep-restaurant");
  expect(grid(painter).chosen).toBe("sc");
});

it("offers the staff roles as chips, the first chosen, with Add staff role and How many", async () => {
  const { painter } = await mount();
  const chips = [...root(painter).querySelectorAll<HTMLElement>("[data-test^=staff-role-]")];
  expect(chips.map((chip) => chip.shadowRoot!.querySelector("button")!.innerText.trim())).toEqual([
    "Head chef",
    "Sous chef",
  ]);
  expect(grid(painter).chosen).toBe("hc");
  expect(grid(painter).staffRoles).toEqual(STAFF_ROLES);
  chips[1]!.click();
  await settle(painter);
  expect(grid(painter).chosen).toBe("sc");
  expect(byTest(painter, "new-staff-role")!.textContent!.trim()).toBe("Add staff role");
  const howMany = root(painter).querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=headcount]",
  )!;
  howMany.value = "60";
  howMany.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "60" }, bubbles: true, composed: true }),
  );
  await settle(painter);
  expect(grid(painter).headcount).toBe(50);
  expect(howMany.value).toBe("50");
});

it("Add staff role opens the staff role dialog beside the frame, and a saved one becomes the chip", async () => {
  const { painter } = await mount();
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  const dialog = root(painter).querySelector<HTMLElementTagNameMap["staff-role-dialog"]>(
    "painter-frame + staff-role-dialog",
  )!;
  expect(dialog.open).toBe(true);
  expect(dialog.staffRoles).toEqual(STAFF_ROLES);
  const created = {
    id: "dw",
    name: "Dishwasher",
    colour: "amber" as const,
    worksIn: null,
    holderIds: [],
  };
  dialog.dispatchEvent(
    new CustomEvent("staff-role-saved", { detail: created, bubbles: true, composed: true }),
  );
  dialog.dispatchEvent(
    new CustomEvent("staff-role-close", { detail: { wrote: true }, bubbles: true, composed: true }),
  );
  await settle(painter);
  expect(dialog.open).toBe(false);
  expect(grid(painter).chosen).toBe("dw");
});

it("explains why the shown place has no paint tool when every role works elsewhere", async () => {
  const { painter } = await mount({
    staffRoles: async () => STAFF_ROLES.map((role) => ({ ...role, worksIn: [] })),
  });
  expect(grid(painter).chosen).toBeUndefined();
  expect(byTest(painter, "hint")?.textContent?.trim()).toBe("No staff roles work here.");
});

it("adds a role for other places without promising to paint it here", async () => {
  const { painter } = await mount();
  byTest(painter, "staff-role-sc")!.click();
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  const dialog = root(painter).querySelector("staff-role-dialog")!;
  const mode = dialog.shadowRoot!.querySelector("wt-segmented-control[name=worksIn]")!;
  const save = dialog.shadowRoot!.querySelector("[data-test=save-staff-role]")!;
  mode.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "restricted" } }));
  await dialog.updateComplete;
  expect(save.textContent?.trim()).toBe("Add staff role");
  dialog.dispatchEvent(
    new CustomEvent("staff-role-saved", {
      detail: { id: "dw", name: "Dishwasher", colour: "amber", worksIn: [], holderIds: [] },
    }),
  );
  await settle(painter);
  expect(grid(painter).chosen).toBe("sc");
});

it("says why the staff roles could not be read", async () => {
  const { painter } = await mount({
    staffRoles: () => Promise.reject({ code: "connection.failed" }),
  });
  expect(byTest(painter, "roles-error")!.textContent).toContain("Can't reach the box.");
});

it("Save sends only the edited area dates in one write, Follow the season as null and Clear as empty, then reads again", async () => {
  const sent: SpecialDayStaffingEdit[][] = [];
  const { painter, request } = await mount({
    save: async (_, edits) => {
      sent.push(edits);
    },
  });
  expect(saveButton(painter).disabled).toBe(true);
  await paint(painter, "eve", null);
  await paint(painter, "day", null);
  await pick(painter, "department:dep-bar");
  await paint(painter, "day", []);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "eve", [dinner]);
  await paint(painter, "eve", [sous]);
  expect(saveButton(painter).disabled).toBe(false);
  saveButton(painter).click();
  await settle(painter);
  expect(sent).toEqual([
    [
      { area: { kind: "department", id: "dep-restaurant" }, dateId: "eve", blocks: null },
      { area: { kind: "department", id: "dep-bar" }, dateId: "day", blocks: [] },
    ],
  ]);
  expect(request).toHaveBeenCalledWith(
    "/management-api/staffing/special-days/xmas",
    "PUT",
    expect.anything(),
  );
  expect(reads(request)).toHaveLength(2);
  expect(saveButton(painter).disabled).toBe(true);
});

it("following the season again on a date that followed it is no change", async () => {
  const { painter } = await mount();
  await paint(painter, "day", [dinner]);
  expect(saveButton(painter).disabled).toBe(false);
  await paint(painter, "day", null);
  expect(saveButton(painter).disabled).toBe(true);
});

it("after a save, takes in the fresh read but keeps a date edited while it was on its way", async () => {
  const { read, held } = heldRereads();
  const { painter } = await mount({ read });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await paint(painter, "eve", null);
  const fresh = specialDayStaffing();
  fresh.areas[0]!.dates = [
    { dateId: "eve", date: "2026-12-24", blocks: [headChef, dinner], seasonBlocks: [] },
    { dateId: "day", date: "2026-12-25", blocks: [dinner], seasonBlocks: [] },
  ];
  held.answer(fresh);
  await settle(painter);
  expect(grid(painter).days.get("eve")).toBeNull();
  expect(grid(painter).days.get("day")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(false);
});

it("a refusal naming an edit shows that area and marks its date, keeping the draft", async () => {
  const { painter } = await mount({
    save: () => Promise.reject({ code: "staffing.invalid", params: { field: "edits.1.blocks.0" } }),
  });
  await paint(painter, "day", [dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "day", [dinner]);
  await pick(painter, "department:dep-bar");
  saveButton(painter).click();
  await settle(painter);
  expect(picker(painter).value).toBe("station:st-kitchen");
  expect(grid(painter).columnErrors).toEqual(
    new Map([["day", "Some of the details are not valid"]]),
  );
  expect(frame(painter).refusal).toBe("Kitchen, Fri 25 Dec: Some of the details are not valid");
  expect(
    grid(painter).shadowRoot!.querySelector<HTMLElement>(".column-error")!.getBoundingClientRect()
      .height,
  ).toBe(1);
  await pick(painter, "department:dep-restaurant");
  expect(grid(painter).columnErrors.size).toBe(0);
  expect(grid(painter).days.get("day")).toEqual([dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "day", null);
  expect(grid(painter).columnErrors.size).toBe(0);
  expect(frame(painter).refusal).toBe("");
});

it("hands the grid the same column errors while only something else changes", async () => {
  const { painter } = await mount({
    save: () => Promise.reject({ code: "staffing.invalid", params: { field: "edits.1.blocks.0" } }),
  });
  await paint(painter, "day", [dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "day", [dinner]);
  await pick(painter, "department:dep-bar");
  saveButton(painter).click();
  await settle(painter);
  const errors = grid(painter).columnErrors;
  expect(errors.size).toBe(1);
  root(painter).querySelectorAll<HTMLElement>("[data-test^=staff-role-]")[1]!.click();
  await settle(painter);
  expect(grid(painter).chosen).toBe("sc");
  expect(grid(painter).columnErrors).toBe(errors);
});

it("any other refusal shows its message beside Save and keeps the draft", async () => {
  const { painter } = await mount({
    save: () => Promise.reject({ code: "special_day.not_found" }),
  });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(frame(painter).refusal).not.toBe("");
  expect(grid(painter).columnErrors.size).toBe(0);
  expect(grid(painter).days.get("day")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(false);
});

it("opens Opening hours for the same stored special day", async () => {
  const { painter, open } = await mount({ readOnly: true });
  const control = root(painter).querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "wt-segmented-control[slot=picker]",
  )!;
  expect(control.value).toBe("staffing");
  await page.getByRole("radio", { name: "Opening hours", exact: true }).click();
  expect(open).toHaveBeenCalledWith(
    "special-day",
    { "special-day": painter.specialDayId, department: "dep-restaurant" },
    { replace: true },
  );
});

it("✕ returns to the month at the address's area", async () => {
  const { painter, open } = await mount({ area: "department:dep-bar" });
  const close = closed(painter);
  frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
  await close;
  await vi.waitFor(() =>
    expect(open).toHaveBeenCalledWith(
      "staffing",
      { month: "2026-12", area: "department:dep-bar" },
      { replace: true },
    ),
  );
});

it("✕ without an area in the address returns to the month alone", async () => {
  const { painter, open } = await mount();
  const close = closed(painter);
  frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
  await close;
  await vi.waitFor(() =>
    expect(open).toHaveBeenCalledWith("staffing", { month: "2026-12" }, { replace: true }),
  );
});

it("read-only: only ✕, no chips, and a grid that cannot change", async () => {
  const { painter } = await mount({ readOnly: true });
  expect(frame(painter).readOnly).toBe(true);
  expect(byTest(painter, "paint-row")).toBeNull();
  expect(root(painter).querySelector("staff-role-dialog")).toBeNull();
  expect(grid(painter).readOnly).toBe(true);
});

it("says it is loading, then why the special day could not be read", async () => {
  let fail: (error: unknown) => void = () => undefined;
  const { painter } = await mount({
    read: () => new Promise((_, reject) => (fail = reject)),
  });
  expect(frame(painter).heading).toBe("Special day");
  await expect.poll(() => byTest(painter, "loading")?.querySelector("wt-placeholder")).toBeTruthy();
  expect(grid(painter)).toBeNull();
  fail({ code: "server.internal" });
  await settle(painter);
  expect(byTest(painter, "loading")).toBeNull();
  expect(byTest(painter, "load-error")!.textContent).toContain("The staffing could not be loaded.");
});

it("ignores a read that answers after the address has moved to another special day", async () => {
  let first: (read: SpecialDayStaffing) => void = () => undefined;
  const { painter } = await mount({
    read: (specialDayId) =>
      specialDayId === "xmas"
        ? new Promise((resolve) => (first = resolve))
        : Promise.resolve({ ...specialDayStaffing(), name: "New Year" }),
  });
  painter.specialDayId = "new-year";
  await settle(painter);
  first(specialDayStaffing());
  await settle(painter);
  expect(frame(painter).heading).toBe("New Year: special day, 24–⁠25 Dec");
});

it.each(["succeeds", "is refused"])(
  "a save that %s after the address moved to another special day changes nothing there",
  async (outcome) => {
    let finish: () => void = () => undefined;
    let refuse: (error: unknown) => void = () => undefined;
    const { painter } = await mount({
      save: () =>
        new Promise<void>((resolve, reject) => {
          finish = resolve;
          refuse = reject;
        }),
    });
    await paint(painter, "day", [dinner]);
    saveButton(painter).click();
    await settle(painter);
    painter.specialDayId = "new-year";
    await settle(painter);
    if (outcome === "succeeds") finish();
    else refuse({ code: "staffing.invalid", params: { field: "edits.0" } });
    await settle(painter);
    expect(frame(painter).refusal).toBe("");
    expect(frame(painter).busy).toBe(false);
    expect(grid(painter).days.get("day")).toBeNull();
    expect(saveButton(painter).disabled).toBe(true);
  },
);

it("sends nothing more while a save is on its way", async () => {
  let finish: () => void = () => undefined;
  const save = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const { painter } = await mount({ save });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(frame(painter).busy).toBe(true);
  expect(grid(painter).readOnly).toBe(true);
  frame(painter).dispatchEvent(new CustomEvent("painter-save", { bubbles: true, composed: true }));
  await settle(painter);
  expect(save).toHaveBeenCalledTimes(1);
  finish();
  await settle(painter);
  expect(frame(painter).busy).toBe(false);
});

it("keeps its draft when taken off the page and put back, reading only the staff roles again", async () => {
  const { painter, request } = await mount();
  await paint(painter, "day", [dinner]);
  const parent = painter.parentNode!;
  painter.remove();
  await new Promise((resolve) => setTimeout(resolve, 20));
  parent.append(painter);
  await settle(painter);
  expect(reads(request)).toHaveLength(1);
  expect(
    request.mock.calls.filter(([path]) => path.split("?")[0]!.endsWith("/staff-roles")),
  ).toHaveLength(2);
  expect(grid(painter).days.get("day")).toEqual([dinner]);
  expect(frame(painter).dirty).toBe(true);
});

it("says the save went through but the staffing could not be read again, until a read succeeds", async () => {
  let count = 0;
  const { painter } = await mount({
    read: () =>
      ++count === 2
        ? Promise.reject({ code: "connection.failed" })
        : Promise.resolve(specialDayStaffing()),
  });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(byTest(painter, "load-error")).toBeNull();
  expect(grid(painter).days.get("day")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(true);
  expect(
    byTest(painter, "refresh-error")!
      .querySelector('[role="alert"]')!
      .textContent!.trim()
      .replace(/\s+/g, " "),
  ).toBe("Can't reach the box. Saved.");
  await paint(painter, "eve", []);
  saveButton(painter).click();
  await settle(painter);
  expect(count).toBe(3);
  expect(byTest(painter, "refresh-error")).toBeNull();
  expect(frame(painter).refusal).toBe("");
});

it("takes only the latest re-read after two saves, whatever order they answer in", async () => {
  const answers: ((read: SpecialDayStaffing) => void)[] = [];
  let count = 0;
  const { painter } = await mount({
    read: () =>
      ++count === 1
        ? Promise.resolve(specialDayStaffing())
        : new Promise((resolve) => answers.push(resolve)),
  });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await paint(painter, "day", [sous]);
  saveButton(painter).click();
  await settle(painter);
  expect(answers).toHaveLength(2);
  const older = specialDayStaffing();
  older.areas[0]!.dates[1]!.blocks = [dinner];
  answers[0]!(older);
  await settle(painter);
  expect(grid(painter).days.get("day")).toEqual([sous]);
  const newer = specialDayStaffing();
  newer.areas[0]!.dates[1]!.blocks = [sous];
  answers[1]!(newer);
  await settle(painter);
  expect(grid(painter).days.get("day")).toEqual([sous]);
  expect(saveButton(painter).disabled).toBe(true);
});

it.each(["fails", "succeeds"])(
  "a re-read that %s after a later save was refused leaves the refusal shown",
  async (outcome) => {
    let answer: (read: SpecialDayStaffing) => void = () => undefined;
    let fail: (error: unknown) => void = () => undefined;
    let count = 0;
    let saves = 0;
    const { painter } = await mount({
      read: () =>
        ++count === 1
          ? Promise.resolve(specialDayStaffing())
          : new Promise((resolve, reject) => {
              answer = resolve;
              fail = reject;
            }),
      save: () =>
        ++saves === 1 ? Promise.resolve() : Promise.reject({ code: "special_day.not_found" }),
    });
    await paint(painter, "day", [dinner]);
    saveButton(painter).click();
    await settle(painter);
    await paint(painter, "eve", []);
    saveButton(painter).click();
    await settle(painter);
    const refusal = frame(painter).refusal;
    expect(refusal).not.toBe("");
    if (outcome === "fails") fail({ code: "connection.failed" });
    else answer(specialDayStaffing());
    await settle(painter);
    expect(frame(painter).refusal).toBe(refusal);
  },
);

it("says the venue has no departments or prep stations, and draws no grid to paint", async () => {
  const { painter } = await mount({
    read: async () => ({ ...specialDayStaffing(), areas: [], guides: {} }),
  });
  expect(frame(painter).heading).toBe("Christmas: special day, 24–⁠25 Dec");
  expect(byTest(painter, "no-areas")!.querySelector("wt-card .empty-read-message")).toBeTruthy();
  expect(byTest(painter, "no-areas")!.textContent).toContain("no departments or prep stations");
  expect(grid(painter)).toBeNull();
  expect(picker(painter)).toBeNull();
  expect(byTest(painter, "paint-row")).toBeNull();
});

it("drops the edits of an area a re-read no longer has, and says so in the header", async () => {
  const { read, held } = heldRereads();
  const { painter } = await mount({ read });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await pick(painter, "department:dep-bar");
  await paint(painter, "eve", [dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "day", null);
  const fresh = specialDayStaffing();
  fresh.areas = fresh.areas.filter(({ name }) => name === "Restaurant");
  held.answer(fresh);
  await settle(painter);
  expect(frame(painter).notice).toBe("Bar and Kitchen were removed; their changes were dropped.");
  expect(picker(painter).value).toBe("department:dep-restaurant");
  expect(saveButton(painter).disabled).toBe(true);
  await paint(painter, "eve", [dinner]);
  expect(frame(painter).notice).toBe("");
});

it("drops an edit on a date a re-read no longer has, and names the date in the header", async () => {
  const { read, held } = heldRereads();
  const { painter } = await mount({ read });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await paint(painter, "eve", []);
  const fresh = specialDayStaffing();
  fresh.dates = fresh.dates.filter(({ dateId }) => dateId !== "eve");
  for (const area of fresh.areas) area.dates = area.dates.filter(({ dateId }) => dateId !== "eve");
  held.answer(fresh);
  await settle(painter);
  expect(grid(painter).columns.map(({ key }) => key)).toEqual(["day"]);
  expect(frame(painter).notice).toBe(
    "Thu 24 Dec was removed from this special day; its changes were dropped.",
  );
  expect(saveButton(painter).disabled).toBe(true);
});

it("names a removed area and removed dates together, and in Spanish", async () => {
  setLocale("es");
  const { read, held } = heldRereads();
  const { painter } = await mount({ read });
  await paint(painter, "day", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await paint(painter, "eve", []);
  await paint(painter, "day", []);
  await pick(painter, "department:dep-bar");
  await paint(painter, "eve", [dinner]);
  const fresh = specialDayStaffing();
  fresh.areas = fresh.areas
    .filter(({ name }) => name !== "Bar")
    .map((area) => ({ ...area, dates: [] }));
  fresh.dates = [];
  held.answer(fresh);
  await settle(painter);
  expect(frame(painter).notice).toBe(
    "Bar se eliminó; sus cambios se descartaron. " +
      "jue 24 dic y vie 25 dic se quitaron de este día especial; sus cambios se descartaron.",
  );
});

it("says the special day has no dates, and draws no grid to paint", async () => {
  const { painter } = await mount({
    read: async () => ({
      ...specialDayStaffing(),
      dates: [],
      areas: specialDayStaffing().areas.map((area) => ({ ...area, dates: [] })),
      guides: {},
    }),
  });
  expect(frame(painter).heading).toBe("Christmas: special day");
  expect(byTest(painter, "no-dates")!.querySelector("wt-card .empty-read-message")).toBeTruthy();
  expect(byTest(painter, "no-dates")!.querySelector(".empty-read-message")!.textContent).toBe(
    "This special day has no dates yet.",
  );
  expect(grid(painter)).toBeNull();
  expect(picker(painter)).toBeNull();
  expect(byTest(painter, "paint-row")).toBeNull();
});

it("says in Spanish that the special day has no dates", async () => {
  setLocale("es");
  const { painter } = await mount({
    read: async () => ({
      ...specialDayStaffing(),
      dates: [],
      areas: specialDayStaffing().areas.map((area) => ({ ...area, dates: [] })),
    }),
  });
  // Read from the menu: its word for dates is on the English-only list.
  const text = byTest(painter, "no-dates")!.querySelector(".empty-read-message")!.textContent;
  expect(text).toBe(STAFFING_STRINGS.es["staffing.painter.no_dates"]);
  expect(text).not.toBe(STAFFING_STRINGS.en["staffing.painter.no_dates"]);
});

it("How many shows the number just chosen when it is left before the painter draws again", async () => {
  const { painter } = await mount();
  const howMany = root(painter).querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=headcount]",
  )!;
  howMany.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "5" }, bubbles: true, composed: true }),
  );
  howMany.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
  expect(howMany.value).toBe("5");
  howMany.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "2.5" }, bubbles: true, composed: true }),
  );
  expect(howMany.value).toBe("5");
  await settle(painter);
  expect(grid(painter).headcount).toBe(5);
});

it("speaks Spanish", async () => {
  setLocale("es");
  const { painter } = await mount();
  expect(grid(painter).columns.map(({ label }) => label)).toEqual(["jue 24 dic", "vie 25 dic"]);
  expect(byTest(painter, "new-staff-role")!.textContent!.trim()).toBe("Añadir rol de personal");
});

it("at 1280×900 the grid fills the frame's height under the paint row, still showing the whole day", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(1280, 900);
    const { painter } = await mount();
    const slot = grid(painter).getBoundingClientRect();
    const scroll = grid(painter).shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    expect(slot.height).toBeGreaterThan(600);
    expect(Math.abs(scroll.getBoundingClientRect().bottom - slot.bottom)).toBeLessThan(1);
    expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight);
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

it.each([
  { locale: "en", readOnly: false },
  { locale: "es", readOnly: false },
  { locale: "en", readOnly: true },
  { locale: "es", readOnly: true },
])(
  "A724 explains department and station shading ($locale, readOnly=$readOnly)",
  async ({ locale, readOnly }) => {
    setLocale(locale);
    const { painter } = await mount({ readOnly });
    expect(STAFFING_STRINGS.es["staffing.painter.guide_department"]).not.toBe(
      STAFFING_STRINGS.en["staffing.painter.guide_department"],
    );
    expect(STAFFING_STRINGS.es["staffing.painter.guide_station"]).not.toBe(
      STAFFING_STRINGS.en["staffing.painter.guide_station"],
    );
    expect(frame(painter).heading).toBe(
      locale === "es"
        ? "Christmas: día especial, 24–⁠25 dic"
        : "Christmas: special day, 24–⁠25 Dec",
    );
    const help = () => root(painter).querySelector("wt-help-tooltip");
    const words = STAFFING_STRINGS[locale === "es" ? "es" : "en"];
    if (!readOnly) {
      expect(help()?.closest(".paint")).toBeTruthy();
      expect(help()?.getAttribute("mode")).toBe("help-mode");
      expect(help()?.guideHref).toBe(`/help/${locale}/opening-hours#staffing`);
      expect(help()?.textContent?.trim()).toBe(words["staffing.painter.guide_department"]);
    } else expect(help()).toBeNull();
    await pick(painter, "station:st-kitchen");
    expect(grid(painter).guideKind).toBe("station");
    expect(grid(painter).guideDepartmentIds).toEqual(["dep-restaurant", "dep-bar"]);
    if (readOnly) expect(help()).toBeNull();
    else expect(help()?.textContent?.trim()).toBe(words["staffing.painter.guide_station"]);
    expect(root(painter).querySelector('[data-test="paint-row"]') === null).toBe(readOnly);
  },
);

const a724LookCases = ([720, 1200, 1280] as const).flatMap((width) =>
  (["light", "dark"] as const).flatMap((theme) =>
    (["en", "es"] as const).flatMap((locale) =>
      (["department", "station"] as const).map((kind) => ({ width, theme, locale, kind })),
    ),
  ),
);
it.each(a724LookCases)(
  "A724 LOOK $width $theme $locale $kind",
  async ({ width, theme, locale, kind }) => {
    const previous = [innerWidth, innerHeight];
    try {
      await page.viewport(width, 900);
      setLocale(locale);
      const read = specialDayStaffing();
      const area = read.areas[kind === "department" ? 0 : 2]!;
      area.dates[1]!.blocks = null;
      area.dates[1]!.seasonBlocks = [
        { ...headChef, startsAt: "06:00", endsAt: "15:00" },
        { ...sous, startsAt: "11:00", endsAt: "16:00" },
      ];
      const longName = "Restaurant and terrace with a long department name";
      read.areas[0]!.name = longName;
      for (const columns of Object.values(read.guides))
        for (const ranges of Object.values(columns))
          for (const range of ranges)
            if (range.departmentId === "dep-restaurant") range.departmentName = longName;
      read.guides["department:dep-restaurant"]!.eve!.push(
        {
          ...LUNCH_GUIDE,
          periodId: "tea",
          periodName: "Tea",
          periodColour: "amber",
          departmentName: longName,
          startsAt: "16:00",
          endsAt: "16:15",
        },
        {
          ...LUNCH_GUIDE,
          periodId: "dinner",
          periodName: "Dinner",
          periodColour: "purple",
          departmentName: longName,
          startsAt: "19:00",
          endsAt: "00:00",
        },
      );
      read.guides["station:st-kitchen"]!.eve!.push({
        ...LUNCH_GUIDE,
        periodId: "dinner",
        periodName: "Dinner",
        periodColour: "purple",
        departmentName: longName,
        startsAt: "19:00",
        endsAt: "23:30",
      });
      const { painter } = await mount({
        read: async () => read,
        area: kind === "department" ? "department:dep-restaurant" : "station:st-kitchen",
      });
      painter.setAttribute("data-theme", theme);
      await settle(painter);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(innerWidth).toBe(width);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      const label = picker(painter).shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
      expect(byTest(painter, "guide-hint")).toBeNull();
      const gridEl = grid(painter);
      await gridEl.updateComplete;
      expect(
        gridEl.shadowRoot!.querySelector<HTMLElement>(".day")!.getBoundingClientRect().height,
      ).toBeGreaterThan(300);
      const save = saveButton(painter)
        .shadowRoot!.querySelector<HTMLButtonElement>("button")!
        .getBoundingClientRect();
      expect(save.width).toBeGreaterThan(0);
      expect(save.right).toBeLessThanOrEqual(width);
      expect(save.bottom).toBeLessThanOrEqual(900);
      await page.screenshot({
        path: `__screenshots__/look/a724-special-${kind}-${locale}-${theme}-${width}.png`,
      });
      if (width === 720) {
        const scroll = gridEl.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        const ruler = gridEl.shadowRoot!.querySelector<HTMLElement>(".times")!;
        const left = ruler.getBoundingClientRect().left;
        scroll.scrollLeft = scroll.scrollWidth;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(ruler.getBoundingClientRect().left).toBeCloseTo(left, 0);
        await page.screenshot({
          path: `__screenshots__/look/a724-special-${kind}-${locale}-${theme}-${width}-scrolled.png`,
        });
      }
    } finally {
      await page.viewport(previous[0]!, previous[1]!);
      setLocale("en");
    }
  },
);

it.each(["en", "es"])("keeps the guide without a painting instruction in %s", async (locale) => {
  setLocale(locale);
  const { painter } = await mount();
  expect(byTest(painter, "hint")).toBeNull();
  expect(byTest(painter, "guide-hint")).toBeNull();
});
for (const [locale, action] of [
  ["en", "Add and paint with it"],
  ["es", "Añadir y pintar con él"],
] as const)
  it(`A710 labels the painter's staff-role creation action in ${locale}`, async () => {
    setLocale(locale);
    const { painter } = await mount();
    byTest(painter, "new-staff-role")!.click();
    await settle(painter);
    const dialog = root(painter).querySelector("staff-role-dialog")!;
    await dialog.updateComplete;
    const save = dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=save-staff-role]",
    )!;
    expect(save.textContent?.trim()).toBe(action);
  });

it("A710 restores the native paint-row How many text, including a correction equal to its last render", async () => {
  const { painter } = await mount();
  const control = root(painter).querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=headcount]",
  )!;
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector("input")!;
  for (const [typed, shown] of [
    ["0", "1"],
    ["60", "50"],
    ["2.5", "50"],
  ] as const) {
    input.value = typed;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await settle(painter);
    expect(input.value, typed).toBe(shown);
    expect(grid(painter).headcount).toBe(Number(shown));
  }
  input.value = "";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(painter);
  expect(input.value).toBe("");
  input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
  await settle(painter);
  expect(input.value).toBe("50");
  expect(grid(painter).headcount).toBe(50);
});

it("reads the staff roles again when a role changes, not when a person does", async () => {
  const liveData = new LiveData();
  const { painter, request } = await mount({ liveData });
  const roleReads = () =>
    request.mock.calls.filter(([path]) => path.split("?")[0]!.endsWith("/staff-roles"));
  expect(roleReads()).toHaveLength(1);
  liveData.invalidate([{ type: "persons" }]);
  await settle(painter);
  expect(roleReads()).toHaveLength(1);
  liveData.invalidate([{ type: "staff_roles" }]);
  await vi.waitFor(() => expect(roleReads()).toHaveLength(2));
  liveData.clear();
});

it("the block editor's Save reaches the special day's draft", async () => {
  const { painter } = await mount();

  await userEvent.click(
    grid(painter).shadowRoot!.querySelector<HTMLElement>(
      '.day[data-column="eve"] button.block[data-index="0"]',
    )!,
  );
  await grid(painter).updateComplete;
  await settle(painter);
  const editor = root(painter).querySelector("wt-modal")!;
  expect(editor.open).toBe(true);
  expect(saveButton(painter).disabled).toBe(true);
  editor
    .querySelector<HTMLElementTagNameMap["wt-number-stepper"]>("wt-number-stepper")!
    .shadowRoot!.querySelector<HTMLButtonElement>('button[data-step="1"]')!
    .click();
  await settle(painter);
  editor.querySelector<HTMLElement>('[data-test="apply-hours"]')!.click();
  await settle(painter);
  expect(grid(painter).days.get("eve")).toEqual([{ ...headChef, headcount: 2 }]);
  expect(saveButton(painter).disabled).toBe(false);
});

function brokenWords(el: Element): string[] {
  const text = [...el.childNodes].find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
  )!;
  const broken: string[] = [];
  for (const match of text.textContent!.matchAll(/\S+/g)) {
    const range = document.createRange();
    range.setStart(text, match.index);
    range.setEnd(text, match.index + match[0].length);
    const tops = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
    if (tops.size > 1) broken.push(match[0]);
  }
  return broken;
}
/** Each line of the element's text, read through a range over every character. */
function lines(el: Element): string[] {
  const text = [...el.childNodes].find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
  )!;
  const rows = new Map<number, string>();
  for (let index = 0; index < text.textContent!.length; index++) {
    const range = document.createRange();
    range.setStart(text, index);
    range.setEnd(text, index + 1);
    const box = range.getClientRects()[0];
    if (!box) continue;
    const top = Math.round(box.top);
    rows.set(top, (rows.get(top) ?? "") + text.textContent![index]);
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row.trim());
}
const titleOf = (el: StaffingSpecialDayPainter) => frame(el).shadowRoot!.querySelector("h2")!;
const frameButton = (el: StaffingSpecialDayPainter, test: string) =>
  frame(el).shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`)!;

it("titles the special day '<name>: special day, <dates>'", async () => {
  const { painter } = await mount();
  expect(frame(painter).heading).toBe("Christmas: special day, 24–⁠25 Dec");
  painter.remove();
  setLocale("es");
  const spanish = (await mount()).painter;
  expect(frame(spanish).heading).toBe("Christmas: día especial, 24–⁠25 dic");
});

it("with no areas the heading names the dates; with no dates it is '<name>: special day'", async () => {
  const noAreas = (
    await mount({ read: async () => ({ ...specialDayStaffing(), areas: [], guides: {} }) })
  ).painter;
  expect(frame(noAreas).heading).toBe("Christmas: special day, 24–⁠25 Dec");
  noAreas.remove();
  const noDates = (
    await mount({
      read: async () => ({
        ...specialDayStaffing(),
        dates: [],
        areas: specialDayStaffing().areas.map((area) => ({ ...area, dates: [] })),
        guides: {},
      }),
    })
  ).painter;
  expect(frame(noDates).heading).toBe("Christmas: special day");
  await page.viewport(390, 844);
  await expect.poll(() => frame(noDates).phoneList).toBe(true);
  expect(frame(noDates).shadowRoot!.querySelector("[data-edge]")).toBeTruthy();
  expect(frame(noDates).heading).toContain("Christmas");
  await page.viewport(1280, 900);
  noDates.remove();
  setLocale("es");
  const spanish = (
    await mount({ read: async () => ({ ...specialDayStaffing(), areas: [], guides: {} }) })
  ).painter;
  expect(frame(spanish).heading).toBe("Christmas: día especial, 24–⁠25 dic");
});

it("carries the special-day band from the moment it opens, while loading, and to a viewer", async () => {
  let answer: (read: SpecialDayStaffing) => void = () => undefined;
  const loading = (await mount({ read: () => new Promise((resolve) => (answer = resolve)) }))
    .painter;
  expect(frame(loading).heading, "loading").toBe("Special day");
  expect(frame(loading).band, "loading").toBe("special");
  await expect
    .poll(() => loading.shadowRoot!.querySelector("[data-test=loading] wt-placeholder"))
    .not.toBeNull();
  answer(specialDayStaffing());
  await settle(loading);
  expect(frame(loading).band, "loaded").toBe("special");
  loading.remove();
  const viewer = (await mount({ readOnly: true })).painter;
  expect(frame(viewer).band, "viewer").toBe("special");
  expect(
    frame(viewer)
      .shadowRoot!.querySelector<HTMLElement>("[data-test=band]")!
      .getBoundingClientRect().height,
  ).toBeGreaterThan(0);
});

it("a day of scattered dates at 390 px wraps its heading and keeps ✕, Cancel and Save on screen", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(390, 844);
    const scattered = [11, 13, 15, 17, 19, 21, 23, 25, 27, 29].map((d) => `2026-12-${d}`);
    const { painter } = await mount({
      read: async () => {
        const read = specialDayStaffing();
        read.dates = scattered.map((date) => ({ dateId: date, date, cutover: "06:00" }));
        for (const area of read.areas)
          area.dates = scattered.map((date) => ({
            dateId: date,
            date,
            blocks: null,
            seasonBlocks: date === scattered[1] ? [sous] : [],
          }));
        read.guides = {};
        return read;
      },
    });
    expect(titleOf(painter).textContent).toBe("Edit special day");
    const title = root(painter).querySelector(".staffing-hours")!;
    expect(title.textContent?.trim().replace(/\s+/g, " ")).toBe(
      "Christmas 11 Dec, 13 Dec, 15 Dec, 17 Dec, 19 Dec, 21 Dec, 23 Dec, 25 Dec, 27 Dec, 29 Dec",
    );
    expect(getComputedStyle(title.querySelector("h3")!).fontSize).toBe(
      getComputedStyle(title.parentElement!).fontSize,
    );
    expect(lines(title).length).toBeGreaterThan(1);
    expect(brokenWords(title)).toEqual([]);
    for (const each of [
      frameButton(painter, "dismiss"),
      frameButton(painter, "cancel"),
      frameButton(painter, "save"),
      title,
    ]) {
      const box = each.getBoundingClientRect();
      expect(box.width).toBeGreaterThan(0);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(391);
    }
    await page.viewport(360, 800);
    setLocale("es");
    const strip = root(painter).querySelector("painter-day-strip")!;
    strip.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
    await settle(painter);
    expect(strip.days[1]!.label).toBe("13 dic");
    const list = root(painter).querySelector("painter-day-list")!;
    expect(list.rows).toMatchObject([{ name: "Sous chef\u00a0×\u00a02", inherited: true }]);
    expect(list.shadowRoot!.querySelector("button")).not.toBeNull();
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

it("retries both failures together then only the remaining roles read, returning focus to the heading", async () => {
  let roles = 0,
    grids = 0;
  const { painter, request } = await mount({
    read: async () => {
      if (++grids === 1) throw { code: "server.internal" };
      return specialDayStaffing();
    },
    staffRoles: async () => {
      if (++roles === 1) throw { code: "connection.failed" };
      if (roles === 2) throw { code: "server.internal" };
      return STAFF_ROLES;
    },
  });
  const panels = () => root(painter).querySelectorAll("[data-first-read-failed]");
  const retry = () => root(painter).querySelector<HTMLElement>("[data-first-read-retry]")!;
  expect(panels()).toHaveLength(1);
  expect(panels()[0]!.querySelector('[role="alert"]')!.textContent!.trim()).toBe(
    "Can't reach the box.",
  );
  retry().focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => root(painter).activeElement).toBe(retry());
  expect(panels()[0]!.textContent).toContain("The staff roles could not be loaded.");
  expect(grid(painter)).toBeTruthy();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => frame(painter).shadowRoot!.activeElement?.localName).toBe("h2");
  expect(panels()).toHaveLength(0);
  expect(reads(request)).toHaveLength(2);
  expect(roles).toBe(3);
});

it("keeps keyboard focus on Try again if staffing alone fails again", async () => {
  const { painter } = await mount({ read: () => Promise.reject({ code: "server.internal" }) });
  const retry = () => root(painter).querySelector<HTMLElement>("[data-first-read-retry]")!;
  retry().focus();
  await userEvent.keyboard("{Enter}");
  await settle(painter);
  expect(root(painter).activeElement === retry()).toBe(true);
});

it("the block window retains inherited neighbours at both ends of a move", async () => {
  const data = specialDayStaffing();
  const neighbour = { ...sous, startsAt: "09:00" };
  for (const [i, blocks] of [
    [0, [neighbour, headChef]],
    [2, [sous]],
  ] as const) {
    Object.assign(data.areas[i]!.dates[0]!, { blocks: null, seasonBlocks: blocks });
  }
  const save = vi.fn(async () => {});
  const { painter } = await mount({ read: async () => data, save });
  const button = grid(painter).shadowRoot!.querySelector<HTMLElement>(
    "button.block[data-index='1']",
  );
  expect(button).toBeTruthy();
  button!.click();
  await settle(painter);
  root(painter)
    .querySelector("wt-modal [name=area]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "station:st-kitchen" } }));
  await settle(painter);
  byTest(painter, "apply-hours")!.click();
  await settle(painter);
  expect(picker(painter).value).toBe("station:st-kitchen");
  saveButton(painter).click();
  await settle(painter);
  expect(save).toHaveBeenCalledWith("xmas", [
    { area: { kind: "department", id: "dep-restaurant" }, dateId: "eve", blocks: [neighbour] },
    { area: { kind: "station", id: "st-kitchen" }, dateId: "eve", blocks: [sous, headChef] },
  ]);
});

it("Delete on an inherited block keeps the rest of the date", async () => {
  const data = specialDayStaffing();
  data.areas[0]!.dates[1]!.seasonBlocks = [headChef, sous];
  const { painter } = await mount({ read: async () => data });
  grid(painter)
    .shadowRoot!.querySelector("button.inherited")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Delete" }));
  await settle(painter);
  expect(grid(painter).days.get("day")).toEqual([sous]);
});

it("Delete targets the named role when an earlier inherited row has no full quarter left", async () => {
  const data = specialDayStaffing();
  data.dates[1]!.cutover = "06:10";
  data.areas[0]!.dates[1]!.seasonBlocks = [
    { ...sous, startsAt: "06:00", endsAt: "07:00" },
    headChef,
    sous,
  ];
  const { painter } = await mount({ read: async () => data });
  grid(painter)
    .shadowRoot!.querySelector('button.inherited[aria-label*="Head chef"]')!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Delete" }));
  await settle(painter);
  expect(grid(painter).days.get("day")).toEqual([sous]);
});

it("copies staffing to another phone date, clears it and restores the season", async () => {
  await page.viewport(360, 800);
  const read = specialDayStaffing();
  read.areas[0]!.dates[1]!.seasonBlocks = [sous];
  const { painter } = await mount({ read: async () => read });
  const view = root(painter);
  const action = async (label: string) => {
    const button = [...view.querySelectorAll("wt-row-actions wt-button")].find(
      (b) => b.textContent?.trim() === label,
    );
    expect(button, label).toBeDefined();
    (button as HTMLElement).click();
    await settle(painter);
  };
  await action("Copy to…");
  const copy = view.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-modal wt-form-actions wt-button:not([slot])",
  )!;
  expect(copy.disabled).toBe(true);
  await userEvent.click(view.querySelector<HTMLInputElement>("[name=copyTo-day]")!);
  await userEvent.click(copy);
  await settle(painter);
  view
    .querySelector("painter-day-strip")!
    .shadowRoot!.querySelectorAll("wt-choice-tile")[1]!
    .click();
  await settle(painter);
  const rows = () => view.querySelector("painter-day-list")!.rows;
  expect(rows()[0]!.times).toContain(headChef.startsAt);
  await action("Clear");
  expect(rows()).toMatchObject([{ name: "No staffing" }]);
  await action("Follow the season");
  expect(rows()).toMatchObject([{ name: "Sous chef\u00a0×\u00a02", inherited: true }]);
  expect(saveButton(painter).disabled).toBe(true);
});

it("opens the pressed date on a phone even when it comes second", async () => {
  await page.viewport(390, 844);
  try {
    const { painter } = await mount({ date: "2026-12-25" });
    expect(root(painter).querySelector("painter-day-strip")?.selected).toBe("day");
  } finally {
    await page.viewport(1280, 900);
  }
});
