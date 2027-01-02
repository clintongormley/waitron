// The season editor loads, edits and saves staffing for a standard week.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens, registerIcons, DROPDOWN_ICONS } from "@waitron/ui";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { StaffingApi } from "./client.js";
import type { StaffingBlock } from "../slots.js";
import type { SeasonStaffing, SeasonStaffingEdit } from "../staffing-types.js";
import type { StaffingGrid } from "./staffing-grid.js";
import type { StaffingSeasonPainter } from "./staffing-season-painter.js";
import "./staffing-season-painter.js";
import { useStaffingGrid } from "../testing/season-staffing-fixture.js";
import { STAFFING_STRINGS } from "./strings.js";
import {
  STAFF_ROLES,
  headChef,
  seasonApi,
  seasonStaffing,
  sous,
  type SeasonApiOptions,
} from "../testing/season-staffing-fixture.js";

import { LUNCH_GUIDE, BAR_GUIDE } from "../testing/season-staffing-fixture.js";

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

let painter: StaffingSeasonPainter | undefined;
beforeEach(() => setLocale("en"));
afterEach(() => {
  painter?.remove();
  painter = undefined;
  setLocale("en");
});

interface Options extends SeasonApiOptions {
  seasonId?: string;
  area?: string;
  readOnly?: boolean;
  liveData?: LiveData;
}
async function mount(options: Options = {}) {
  const { api: fixtureApi, request } = seasonApi(options);
  const api = options.liveData
    ? new StaffingApi(request as unknown as DashboardRequest, options.liveData)
    : fixtureApi;
  const open = vi.fn();
  painter = document.createElement("staffing-season-painter");
  painter.api = api;
  painter.seasonId = options.seasonId ?? "winter";
  painter.month = "2026-12";
  if (options.area) painter.area = options.area;
  painter.readOnly = options.readOnly ?? false;
  painter.open = open;
  applyTokens(painter);
  document.body.append(painter);
  await settle(painter);
  return { painter, request, open };
}
async function settle(el: StaffingSeasonPainter) {
  for (let i = 0; i < 4; i++) {
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
  }
}
const root = (el: StaffingSeasonPainter) => el.shadowRoot!;
const frame = (el: StaffingSeasonPainter) =>
  root(el).querySelector<HTMLElementTagNameMap["painter-frame"]>("painter-frame")!;
/** The frame sends painter-close from wt-modal's wt-close, which the browser fires on the next
 *  rendered frame, so a test waits for it rather than for a timer. */
function closed(painter: StaffingSeasonPainter) {
  return new Promise<void>((resolve) =>
    frame(painter).addEventListener("painter-close", () => resolve(), { once: true }),
  );
}
const grid = (el: StaffingSeasonPainter) => root(el).querySelector<StaffingGrid>("staffing-grid")!;
const byTest = (el: StaffingSeasonPainter, test: string) =>
  root(el).querySelector<HTMLElement>(`[data-test="${test}"]`);
const picker = (el: StaffingSeasonPainter) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=area]")!;
const saveButton = (el: StaffingSeasonPainter) =>
  frame(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
async function pick(el: StaffingSeasonPainter, value: string) {
  picker(el).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await settle(el);
}
async function paint(el: StaffingSeasonPainter, key: string, blocks: StaffingBlock[]) {
  grid(el).dispatchEvent(
    new CustomEvent("staffing-change", { detail: { key, blocks }, bubbles: true, composed: true }),
  );
  await settle(el);
}
const dinner: StaffingBlock = {
  staffRoleId: "sc",
  headcount: 1,
  startsAt: "19:00",
  endsAt: "23:00",
};

it("titles the season's week and draws the first area's weekdays, Monday first, from one passive read", async () => {
  const { painter, request } = await mount();
  expect(frame(painter).open).toBe(true);
  expect(frame(painter).heading).toBe("Winter: standard week");
  expect(byTest(painter, "season")!.textContent!.trim()).toBe("Winter · 1 Dec – 28 Feb");
  expect(grid(painter).columns.map(({ key }) => key)).toEqual(["1", "2", "3", "4", "5", "6", "0"]);
  expect(grid(painter).columns.map(({ label }) => label)).toEqual([
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ]);
  expect(grid(painter).days.get("2")).toEqual([headChef]);
  expect(grid(painter).days.get("1")).toEqual([]);
  expect(grid(painter).cutover).toBe("06:00");
  expect(grid(painter).target).toBe("winter/department:dep-restaurant");
  expect(request).toHaveBeenCalledWith(
    "/management-api/staffing/seasons/winter?month=2026-12",
    "GET",
    undefined,
    {
      passive: true,
    },
  );
});

it("marks crossing blocks before saving and clears the mark when corrected", async () => {
  const read = seasonStaffing();
  read.cutover = "04:00";
  read.cutoverChanges = [{ effectiveBusinessDay: "2027-01-05", dayCutover: "02:00" }];
  read.weekdayCutovers[2] = ["04:00", "02:00"];
  read.areas[0]!.weekdays[2] = [{ ...headChef, startsAt: "01:00", endsAt: "03:00" }];
  const { painter, request } = await mount({ read: async () => read });
  expect(grid(painter).columnErrors.get("2")).toBe(
    "This block crosses the 02:00 business-day start.",
  );
  const error = grid(painter).shadowRoot!.querySelector<HTMLElement>(".column-error")!;
  expect(error.getBoundingClientRect().height).toBeGreaterThan(1);
  expect(getComputedStyle(error).clip).toBe("auto");
  expect(error.getBoundingClientRect().width).toBeLessThan(200);
  expect(byTest(painter, "cutover-changes")!.textContent).toContain("02:00");
  expect(byTest(painter, "cutover-changes")!.textContent).toContain("5 Jan 2027");
  await paint(painter, "3", [dinner]);
  expect(saveButton(painter).disabled).toBe(true);
  expect(saveButton(painter).variant).toBe("primary");
  frame(painter).dispatchEvent(new CustomEvent("painter-save"));
  await settle(painter);
  expect(request.mock.calls.filter((call) => call[1] === "PUT")).toHaveLength(0);
  await paint(painter, "2", [headChef]);
  expect(grid(painter).columnErrors.size).toBe(0);
  expect(saveButton(painter).disabled).toBe(false);
  read.weekdayCutovers[4] = [];
  await paint(painter, "4", [{ ...headChef, startsAt: "03:00", endsAt: "05:00" }]);
  expect(grid(painter).columnErrors.get("4")).toContain("04:00");
  await page.viewport(390, 844);
  try {
    await expect.poll(() => root(painter).querySelector("painter-day-strip")).toBeTruthy();
    const strip = root(painter).querySelector("painter-day-strip")!;
    expect(strip.days.find((d) => d.key === "4")?.invalid).toBe(true);
    expect(strip.selected).toBe("4");
    expect(root(painter).querySelector("painter-day-list")!.rows[0]!.invalid).toBe(true);
    const actions = root(painter).querySelectorAll<HTMLElement>("wt-row-actions wt-button");
    [...actions].find((b) => b.textContent!.trim() === "Clear")!.click();
    await settle(painter);
    expect(strip.selected).toBe("4");
  } finally {
    await page.viewport(1280, 900);
  }
});

it.each([false, true])(
  "locates invalid areas without instructing viewers to edit (readOnly=%s)",
  async (readOnly) => {
    const read = seasonStaffing();
    read.weekdayCutovers[2] = ["06:00", "02:00"];
    read.areas[1]!.weekdays[2] = [{ ...headChef, startsAt: "01:00", endsAt: "03:00" }];
    const { painter } = await mount({
      read: async () => read,
      readOnly,
      area: readOnly ? "department:dep-bar" : undefined,
    });
    if (readOnly) {
      expect(frame(painter).refusal).toBe("");
      expect(grid(painter).columnErrors.size).toBe(0);
    } else {
      await paint(painter, "3", [dinner]);
      expect(grid(painter).columnErrors.size).toBe(0);
      expect(frame(painter).refusal).toBe(
        "Staffing blocks cross the start of the working day in Bar.",
      );
      expect(saveButton(painter).disabled).toBe(true);
    }
  },
);

it("reloads the same season when the Calendar month changes", async () => {
  let reads = 0;
  const { painter, request } = await mount({
    read: async () => ({
      ...seasonStaffing(),
      month: ++reads === 1 ? "2026-12" : "2027-01",
      cutover: reads === 1 ? "04:00" : "02:00",
    }),
  });
  painter.month = "2027-01";
  await settle(painter);
  expect(grid(painter).cutover).toBe("02:00");
  expect(request).toHaveBeenCalledWith(
    "/management-api/staffing/seasons/winter?month=2027-01",
    "GET",
    undefined,
    { passive: true },
  );
});

it("the season chip takes the season's stored colour", async () => {
  const { painter } = await mount();
  expect(byTest(painter, "season")!.dataset.tint).toBe("blue");
  painter.remove();
  const autumn = await mount({ seasonId: "autumn" });
  expect(byTest(autumn.painter, "season")!.dataset.tint).toBe("orange");
});

it("the band takes the season's stored colour and follows the address to another season", async () => {
  let answer: (read: SeasonStaffing) => void = () => undefined;
  const { painter } = await mount({
    read: () => new Promise<SeasonStaffing>((resolve) => (answer = resolve)),
  });
  expect(frame(painter).band, "no band while the read is out").toBe("");
  answer(seasonStaffing());
  await settle(painter);
  expect(frame(painter).band).toBe("blue");
  painter.remove();
  const autumn = await mount({ seasonId: "autumn" });
  expect(frame(autumn.painter).band).toBe("orange");
});

it("keeps the band without repeating the season dates for viewers", async () => {
  const { painter } = await mount({ readOnly: true });
  expect(frame(painter).band).toBe("blue");
  const band = frame(painter).shadowRoot!.querySelector<HTMLElement>('[data-test="band"]')!;
  expect(band.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(byTest(painter, "covers")).toBeNull();
});

it("keeps the same columns from one render to the next", async () => {
  const { painter } = await mount();
  const columns = grid(painter).columns;
  await paint(painter, "3", [dinner]);
  expect(grid(painter).columns).toBe(columns);
});

it("steps to the previous and next season through the address, keeping the month and area", async () => {
  const { painter, open } = await mount({ area: "station:st-kitchen" });
  byTest(painter, "next-season")!.click();
  expect(open).toHaveBeenLastCalledWith(
    "staffing",
    {
      month: "2026-12",
      area: "station:st-kitchen",
      painter: "season",
      season: "spring",
    },
    { replace: true },
  );
  byTest(painter, "previous-season")!.click();
  expect(open).toHaveBeenLastCalledWith(
    "staffing",
    {
      month: "2026-12",
      area: "station:st-kitchen",
      painter: "season",
      season: "autumn",
    },
    { replace: true },
  );
});

it("reads the new season when the address steps to it", async () => {
  const { painter, request } = await mount();
  painter.seasonId = "spring";
  await settle(painter);
  expect(frame(painter).heading).toBe("Spring: standard week");
  expect(grid(painter).days.get("2")).toEqual([]);
  expect(request).toHaveBeenCalledWith(
    "/management-api/staffing/seasons/spring?month=2026-12",
    "GET",
    undefined,
    { passive: true },
  );
});

it("cannot step with only one season", async () => {
  const one = async () => ({ ...seasonStaffing(), seasons: [seasonStaffing().seasons[2]!] });
  const { painter, open } = await mount({ read: one });
  const previous = byTest(painter, "previous-season") as HTMLElementTagNameMap["wt-button"];
  expect(previous.disabled).toBe(true);
  previous.click();
  byTest(painter, "next-season")!.click();
  expect(open).not.toHaveBeenCalled();
});

it("lists the departments and then the prep stations, grouped, and starts from the address's area", async () => {
  const { painter } = await mount({ area: "station:st-kitchen" });
  expect(picker(painter).shadowRoot!.querySelector("label")?.innerText).toBe(
    "Department or prep station",
  );
  expect(picker(painter).options).toEqual([
    { value: "department:dep-restaurant", label: "Restaurant", group: "Departments" },
    { value: "department:dep-bar", label: "Bar", group: "Departments" },
    { value: "station:st-kitchen", label: "Kitchen", group: "Prep stations" },
  ]);
  expect(picker(painter).value).toBe("station:st-kitchen");
  expect(grid(painter).days.get("5")).toEqual([sous]);
});

it("starts from the first area when the address names one the season does not have", async () => {
  const { painter } = await mount({ area: "station:gone" });
  expect(picker(painter).value).toBe("department:dep-restaurant");
});

it("keeps each area's edits while the picker moves between them, never writing the address", async () => {
  const { painter, open } = await mount();
  await paint(painter, "3", [dinner]);
  await pick(painter, "department:dep-bar");
  expect(grid(painter).days.get("3")).toEqual([]);
  await paint(painter, "4", [dinner]);
  await pick(painter, "department:dep-restaurant");
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  await pick(painter, "department:dep-bar");
  expect(grid(painter).days.get("4")).toEqual([dinner]);
  await pick(painter, "station:nowhere");
  expect(picker(painter).value).toBe("department:dep-bar");
  expect(open).not.toHaveBeenCalled();
});

it("hands the grid the same hours map until the read, the area or the columns change", async () => {
  const { painter } = await mount();
  const guides = grid(painter).guides;
  await paint(painter, "3", [dinner]);
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  expect(grid(painter).guides).toBe(guides);
  await pick(painter, "station:st-kitchen");
  expect(grid(painter).guides).not.toBe(guides);
});

it("draws a department's opening hours behind its weekdays, and sending hours behind a prep station", async () => {
  const { painter } = await mount();
  expect(grid(painter).guides.get("2")).toEqual([{ ...LUNCH_GUIDE }]);
  expect(grid(painter).guides.get("3")).toEqual([]);
  await pick(painter, "station:st-kitchen");
  expect(grid(painter).guides.get("1")).toEqual([{ ...LUNCH_GUIDE, endsAt: "15:30" }]);
  expect(grid(painter).guides.get("2")).toEqual([
    { ...LUNCH_GUIDE, endsAt: "15:30" },
    { ...BAR_GUIDE, endsAt: "17:30" },
  ]);
  expect(grid(painter).guides.get("0")).toEqual([]);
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
  expect(
    chips.map((chip) => chip.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed")),
  ).toEqual(["true", "false"]);
  expect(grid(painter).chosen).toBe("hc");
  expect(grid(painter).staffRoles).toEqual(STAFF_ROLES);
  const add = byTest(painter, "new-staff-role")!;
  const positions = () =>
    [...chips, add].map((chip) => {
      const { left, top, width } = chip.getBoundingClientRect();
      return { left, top, width };
    });
  const before = positions();
  chips[1]!.click();
  await settle(painter);
  expect(grid(painter).chosen).toBe("sc");
  expect(positions()).toEqual(before);
  expect(add.textContent!.trim()).toBe("Add staff role");
  const howMany = root(painter).querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=headcount]",
  )!;
  expect(howMany.min).toBe(1);
  expect(howMany.max).toBe(50);
  expect(grid(painter).headcount).toBe(1);
  howMany.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "3" }, bubbles: true, composed: true }),
  );
  await settle(painter);
  expect(grid(painter).headcount).toBe(3);
  howMany.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "" }, bubbles: true, composed: true }),
  );
  await settle(painter);
  expect(grid(painter).headcount).toBe(3);
});

it("Add staff role opens the staff role dialog beside the frame, and a saved one becomes the chip", async () => {
  const { painter } = await mount();
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  const dialog = root(painter).querySelector<HTMLElementTagNameMap["staff-role-dialog"]>(
    "painter-frame + staff-role-dialog",
  )!;
  expect(dialog.open).toBe(true);
  expect(dialog.staffRole).toBeUndefined();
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
  expect(
    byTest(painter, "staff-role-dw")!
      .shadowRoot!.querySelector("button")!
      .getAttribute("aria-pressed"),
  ).toBe("true");
});

it("offers Nuria's role before \u00d1aki's in Spanish, and keeps that order when one is added", async () => {
  setLocale("es");
  const named = ["\u00d1aki", "Nuria"].map((name) => ({ ...STAFF_ROLES[0]!, id: name, name }));
  const { painter } = await mount({ staffRoles: async () => named });
  const names = () => grid(painter).staffRoles.map(({ name }) => name);
  expect.soft(names()).toEqual(["Nuria", "\u00d1aki"]);
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  root(painter)
    .querySelector("staff-role-dialog")!
    .dispatchEvent(
      new CustomEvent("staff-role-saved", {
        detail: { ...STAFF_ROLES[0]!, id: "o", name: "Oslo" },
      }),
    );
  await settle(painter);
  expect(names()).toEqual(["Nuria", "\u00d1aki", "Oslo"]);
});

it("explains why the shown place has no paint tool when every role works elsewhere", async () => {
  const { painter } = await mount({
    staffRoles: async () => STAFF_ROLES.map((role) => ({ ...role, worksIn: [] })),
  });
  expect(grid(painter).chosen).toBeUndefined();
  expect(byTest(painter, "hint")?.textContent?.trim()).toBe("No staff roles work here.");
});

it("adds a role for other places without promising to paint it here or changing the tool", async () => {
  const { painter } = await mount();
  byTest(painter, "staff-role-sc")!.click();
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  const dialog = root(painter).querySelector("staff-role-dialog")!;
  const mode = dialog.shadowRoot!.querySelector("wt-segmented-control[name=worksIn]")!;
  const save = dialog.shadowRoot!.querySelector("[data-test=save-staff-role]")!;
  expect(save.textContent?.trim()).toBe("Add and paint with it");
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
  expect(byTest(painter, "staff-role-dw")).toBeNull();
});

it("says why the staff roles could not be read", async () => {
  const { painter } = await mount({
    staffRoles: () => Promise.reject({ code: "connection.failed" }),
  });
  const block = grid(painter).shadowRoot!.querySelector(".block")!;
  const probe = document.createElement("div");
  probe.style.background = "var(--wt-color-palette-grey)";
  root(painter).append(probe);
  expect(getComputedStyle(block).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
  expect(byTest(painter, "roles-error")!.textContent).toContain("Can't reach the box.");
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  expect(byTest(painter, "roles-error")).toBeNull();
  expect(
    root(painter)
      .querySelector("staff-role-dialog")!
      .shadowRoot!.querySelector("[data-first-read-retry]"),
  ).toBeTruthy();
});

it("Save sends only the edited area weekdays in one write, then reads the season again", async () => {
  const sent: SeasonStaffingEdit[][] = [];
  const { painter, request } = await mount({
    save: async (_, edits) => {
      sent.push(edits);
    },
  });
  expect(saveButton(painter).disabled).toBe(true);
  await paint(painter, "3", [dinner]);
  await paint(painter, "2", [headChef]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "0", [dinner]);
  expect(saveButton(painter).disabled).toBe(false);
  saveButton(painter).click();
  await settle(painter);
  expect(sent).toEqual([
    [
      { area: { kind: "department", id: "dep-restaurant" }, weekday: 3, blocks: [dinner] },
      { area: { kind: "station", id: "st-kitchen" }, weekday: 0, blocks: [dinner] },
    ],
  ]);
  expect(request).toHaveBeenCalledWith(
    "/management-api/staffing/seasons/winter?month=2026-12",
    "PUT",
    expect.anything(),
  );
  expect(
    request.mock.calls.filter(
      ([path, method]) => path.endsWith("/winter?month=2026-12") && method === "GET",
    ),
  ).toHaveLength(2);
  expect(saveButton(painter).disabled).toBe(true);
});

it("after a save, takes in the fresh read but keeps a day edited while it was on its way", async () => {
  let answer: (read: SeasonStaffing) => void = () => undefined;
  let reads = 0;
  const { painter } = await mount({
    read: (seasonId) =>
      ++reads === 1
        ? Promise.resolve(seasonStaffing(seasonId))
        : new Promise((resolve) => (answer = resolve)),
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await paint(painter, "4", [dinner]);
  const fresh = seasonStaffing();
  fresh.areas[0]!.weekdays = { 1: [headChef], 3: [dinner], 4: [headChef] };
  answer(fresh);
  await settle(painter);
  expect(grid(painter).days.get("1")).toEqual([headChef]);
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  expect(grid(painter).days.get("4")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(false);
});

it("a refusal naming an edit shows that area and marks its day, keeping the draft", async () => {
  const { painter } = await mount({
    save: () => Promise.reject({ code: "staffing.invalid", params: { field: "edits.1.blocks.0" } }),
  });
  await paint(painter, "3", [dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "6", [dinner]);
  await pick(painter, "department:dep-bar");
  saveButton(painter).click();
  await settle(painter);
  expect(picker(painter).value).toBe("station:st-kitchen");
  expect(grid(painter).columnErrors).toEqual(new Map([["6", "Some of the details are not valid"]]));
  expect(frame(painter).refusal).toBe("Kitchen, Saturday: Some of the details are not valid");
  expect(grid(painter).days.get("6")).toEqual([dinner]);
  await pick(painter, "department:dep-restaurant");
  expect(grid(painter).columnErrors.size).toBe(0);
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "6", []);
  expect(grid(painter).columnErrors.size).toBe(0);
  expect(frame(painter).refusal).toBe("");
});

it("hands the grid the same column errors while only something else changes", async () => {
  const { painter } = await mount({
    save: () => Promise.reject({ code: "staffing.invalid", params: { field: "edits.1.blocks.0" } }),
  });
  await paint(painter, "3", [dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "6", [dinner]);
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
    save: () => Promise.reject({ code: "staffing.invalid", params: { field: "edits.9" } }),
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(frame(painter).refusal).toBe("Some of the details are not valid");
  expect(grid(painter).columnErrors.size).toBe(0);
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(false);
});

it("a refusal with no field shows the code's message", async () => {
  const { painter } = await mount({ save: () => Promise.reject({ code: "connection.failed" }) });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(frame(painter).refusal).not.toBe("");
  expect(grid(painter).columnErrors.size).toBe(0);
});

it.each([
  ["department:dep-bar", { season: "winter", department: "dep-bar" }],
  ["station:st-kitchen", { season: "winter" }],
])("opens the matching Opening hours season from %s", async (area, params) => {
  const { painter, open } = await mount({ readOnly: true });
  await pick(painter, area);
  const control = root(painter).querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "wt-segmented-control[slot=picker]",
  )!;
  expect(control.value).toBe("staffing");
  await page.getByRole("radio", { name: "Opening hours", exact: true }).click();
  expect(open).toHaveBeenCalledWith("season", params, { replace: true });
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
  expect(grid(painter).readOnly).toBe(true);
});

it("says it is loading, then why the season could not be read", async () => {
  let fail: (error: unknown) => void = () => undefined;
  const { painter } = await mount({
    read: () => new Promise((_, reject) => (fail = reject)),
  });
  expect(frame(painter).heading).toBe("Standard week");
  await expect.poll(() => byTest(painter, "loading")?.querySelector("wt-placeholder")).toBeTruthy();
  expect(grid(painter)).toBeNull();
  const top = byTest(painter, "loading")!.getBoundingClientRect().top;
  fail({ code: "server.internal" });
  await settle(painter);
  expect(byTest(painter, "loading")).toBeNull();
  expect(byTest(painter, "load-error")!.getBoundingClientRect().top).toBe(top);
  expect(byTest(painter, "load-error")!.textContent).toContain("The staffing could not be loaded.");
});

it("ignores a read that answers after the address has stepped to another season", async () => {
  let first: (read: SeasonStaffing) => void = () => undefined;
  const { painter } = await mount({
    read: (seasonId) =>
      seasonId === "winter"
        ? new Promise((resolve) => (first = resolve))
        : Promise.resolve(seasonStaffing(seasonId)),
  });
  painter.seasonId = "spring";
  await settle(painter);
  first(seasonStaffing("winter"));
  await settle(painter);
  expect(frame(painter).heading).toBe("Spring: standard week");
  expect(grid(painter).days.get("2")).toEqual([]);
});

it("keeps its draft when taken off the page and put back, reading only the staff roles again", async () => {
  const { painter, request } = await mount();
  await paint(painter, "3", [dinner]);
  const parent = painter.parentNode!;
  painter.remove();
  parent.append(painter);
  await settle(painter);
  expect(
    request.mock.calls.filter(
      ([path, method]) => path.endsWith("/winter?month=2026-12") && method === "GET",
    ),
  ).toHaveLength(1);
  expect(
    request.mock.calls.filter(([path]) => path.split("?")[0]!.endsWith("/staff-roles")),
  ).toHaveLength(2);
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(false);
});

it("keeps the saved draft when the read after a save fails", async () => {
  let reads = 0;
  const { painter } = await mount({
    read: (seasonId) =>
      ++reads === 1
        ? Promise.resolve(seasonStaffing(seasonId))
        : Promise.reject({ code: "connection.failed" }),
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(reads).toBe(2);
  expect(byTest(painter, "load-error")).toBeNull();
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(true);
});

it("sends nothing more while a save is on its way", async () => {
  let finish: () => void = () => undefined;
  const save = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const { painter } = await mount({ save });
  await paint(painter, "3", [dinner]);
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

it.each(["succeeds", "is refused"])(
  "a save that %s after the address stepped to another season changes nothing there",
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
    await paint(painter, "3", [dinner]);
    saveButton(painter).click();
    await settle(painter);
    painter.seasonId = "spring";
    await settle(painter);
    if (outcome === "succeeds") finish();
    else refuse({ code: "staffing.invalid", params: { field: "edits.0" } });
    await settle(painter);
    expect(frame(painter).heading).toBe("Spring: standard week");
    expect(frame(painter).refusal).toBe("");
    expect(frame(painter).busy).toBe(false);
    expect(grid(painter).days.get("3")).toEqual([]);
    expect(saveButton(painter).disabled).toBe(true);
  },
);

it("a cleared day is an empty day", async () => {
  const { painter } = await mount();
  grid(painter).dispatchEvent(
    new CustomEvent("staffing-change", {
      detail: { key: "2", blocks: null },
      bubbles: true,
      composed: true,
    }),
  );
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([]);
});

it("a saved staff role the chips already show is chosen, not added again", async () => {
  const { painter } = await mount();
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  root(painter)
    .querySelector("staff-role-dialog")!
    .dispatchEvent(
      new CustomEvent("staff-role-saved", {
        detail: STAFF_ROLES[1],
        bubbles: true,
        composed: true,
      }),
    );
  await settle(painter);
  expect(grid(painter).staffRoles).toEqual(STAFF_ROLES);
  expect(grid(painter).chosen).toBe("sc");
});

it("speaks Spanish", async () => {
  setLocale("es");
  const { painter } = await mount();
  expect(frame(painter).heading).toBe("Winter: semana estándar");
  expect(grid(painter).columns[0]!.label).toBe("lunes");
  expect(byTest(painter, "new-staff-role")!.textContent!.trim()).toBe("Añadir rol de personal");
  expect(picker(painter).options[2]!.group).toBe("Estaciones de preparación");
  expect(grid(painter).shadowRoot!.textContent).toContain("Lunes");
  await page.viewport(390, 844);
  await expect.poll(() => root(painter).querySelector("h3")?.textContent).toBe("Lunes");
  await page.viewport(1280, 900);
});

it("keeps its draft dirty when put back on the page in a later task", async () => {
  const { painter, request } = await mount();
  await paint(painter, "3", [dinner]);
  const parent = painter.parentNode!;
  painter.remove();
  await new Promise((resolve) => setTimeout(resolve, 20));
  parent.append(painter);
  await settle(painter);
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  expect(frame(painter).dirty).toBe(true);
  expect(saveButton(painter).disabled).toBe(false);
  expect(
    request.mock.calls.filter(([path]) => path.split("?")[0]!.endsWith("/staff-roles")),
  ).toHaveLength(2);
});

it("takes only the latest re-read after two saves, whatever order they answer in", async () => {
  const answers: ((read: SeasonStaffing) => void)[] = [];
  let reads = 0;
  const { painter } = await mount({
    read: (seasonId) =>
      ++reads === 1
        ? Promise.resolve(seasonStaffing(seasonId))
        : new Promise((resolve) => answers.push(resolve)),
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await paint(painter, "3", [sous]);
  saveButton(painter).click();
  await settle(painter);
  expect(answers).toHaveLength(2);
  const older = seasonStaffing();
  older.areas[0]!.weekdays = { 2: [headChef], 3: [dinner] };
  answers[0]!(older);
  await settle(painter);
  expect(grid(painter).days.get("3")).toEqual([sous]);
  const newer = seasonStaffing();
  newer.areas[0]!.weekdays = { 2: [headChef], 3: [sous] };
  answers[1]!(newer);
  await settle(painter);
  expect(grid(painter).days.get("3")).toEqual([sous]);
  expect(saveButton(painter).disabled).toBe(true);
});

it("says the save went through but the staffing could not be read again, until a read succeeds", async () => {
  let reads = 0;
  const { painter } = await mount({
    read: (seasonId) =>
      ++reads === 2
        ? Promise.reject({ code: "connection.failed" })
        : Promise.resolve(seasonStaffing(seasonId)),
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  const refreshMessage = () =>
    byTest(painter, "refresh-error")!
      .querySelector('[role="alert"]')!
      .textContent!.trim()
      .replace(/\s+/g, " ");
  expect(refreshMessage()).toBe("Can't reach the box. Saved.");
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  const role = root(painter).querySelector("staff-role-dialog")!;
  expect(role.shadowRoot!.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
    "Can't reach the box.",
  );
  role.dispatchEvent(new CustomEvent("staff-role-close", { detail: { wrote: false } }));
  await settle(painter);
  await paint(painter, "4", [{ ...dinner, startsAt: "05:00", endsAt: "07:00" }]);
  expect(refreshMessage()).toBe("Can't reach the box. Saved.");
  expect(saveButton(painter).disabled).toBe(true);
  await paint(painter, "4", [dinner]);
  expect(refreshMessage()).toBe("Can't reach the box. Saved.");
  saveButton(painter).click();
  await settle(painter);
  expect(reads).toBe(3);
  expect(byTest(painter, "refresh-error")).toBeNull();
  expect(frame(painter).refusal).toBe("");
});

it.each(["fails", "succeeds"])(
  "a re-read that %s after a later save was refused leaves the refusal shown",
  async (outcome) => {
    let answer: (read: SeasonStaffing) => void = () => undefined;
    let fail: (error: unknown) => void = () => undefined;
    let reads = 0;
    let saves = 0;
    const { painter } = await mount({
      read: (seasonId) =>
        ++reads === 1
          ? Promise.resolve(seasonStaffing(seasonId))
          : new Promise((resolve, reject) => {
              answer = resolve;
              fail = reject;
            }),
      save: () =>
        ++saves === 1 ? Promise.resolve() : Promise.reject({ code: "season.not_found" }),
    });
    await paint(painter, "3", [dinner]);
    saveButton(painter).click();
    await settle(painter);
    await paint(painter, "4", [dinner]);
    saveButton(painter).click();
    await settle(painter);
    const refusal = frame(painter).refusal;
    expect(refusal).not.toBe("");
    if (outcome === "fails") fail({ code: "connection.failed" });
    else answer(seasonStaffing());
    await settle(painter);
    expect(frame(painter).refusal).toBe(refusal);
  },
);

it("says the venue has no departments or prep stations, and draws no grid to paint", async () => {
  const { painter } = await mount({
    read: async () => ({ ...seasonStaffing(), areas: [], guides: {} }),
  });
  expect(byTest(painter, "no-areas")!.querySelector("wt-card .empty-read-message")).toBeTruthy();
  expect(byTest(painter, "no-areas")!.textContent).toContain("no departments or prep stations");
  expect(grid(painter)).toBeNull();
  expect(picker(painter)).toBeNull();
  expect(byTest(painter, "paint-row")).toBeNull();
  expect(byTest(painter, "season")).not.toBeNull();
  await page.viewport(390, 844);
  await expect.poll(() => frame(painter).phoneList).toBe(true);
  expect(frame(painter).shadowRoot!.querySelector("[data-edge]")).toBeTruthy();
  expect(byTest(painter, "season")).not.toBeNull();
  await page.viewport(1280, 900);
});

it("puts How many back to the number it paints when it is given one it cannot use, a blank once it is left", async () => {
  const { painter } = await mount();
  const howMany = root(painter).querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=headcount]",
  )!;
  const type = async (value: string) => {
    howMany.value = value;
    howMany.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await settle(painter);
  };
  await type("3");
  expect(howMany.value).toBe("3");
  for (const [typed, shown] of [
    ["2.5", "3"],
    ["0", "1"],
    ["60", "50"],
  ] as const) {
    await type(typed);
    expect(howMany.value).toBe(shown);
    expect(grid(painter).headcount).toBe(Number(shown));
  }
  await type("");
  expect(howMany.value).toBe("");
  expect(grid(painter).headcount).toBe(50);
  howMany.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
  await settle(painter);
  expect(howMany.value).toBe("50");
});

it("drops the edits of an area a re-read no longer has, and says so in the header", async () => {
  let answer: (read: SeasonStaffing) => void = () => undefined;
  let reads = 0;
  const { painter } = await mount({
    read: (seasonId) =>
      ++reads === 1
        ? Promise.resolve(seasonStaffing(seasonId))
        : new Promise((resolve) => (answer = resolve)),
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await pick(painter, "department:dep-bar");
  await paint(painter, "4", [dinner]);
  await pick(painter, "station:st-kitchen");
  await paint(painter, "1", [dinner]);
  const fresh = seasonStaffing();
  fresh.areas = fresh.areas.filter(({ name }) => name === "Restaurant");
  answer(fresh);
  await settle(painter);
  expect(frame(painter).notice).toBe("Bar and Kitchen were removed; their changes were dropped.");
  expect(picker(painter).value).toBe("department:dep-restaurant");
  expect(saveButton(painter).disabled).toBe(true);
  await paint(painter, "5", [dinner]);
  expect(frame(painter).notice).toBe("");
});

it("names only the removed areas that held edits, one in the singular", async () => {
  let answer: (read: SeasonStaffing) => void = () => undefined;
  let reads = 0;
  const { painter } = await mount({
    read: (seasonId) =>
      ++reads === 1
        ? Promise.resolve(seasonStaffing(seasonId))
        : new Promise((resolve) => (answer = resolve)),
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  await pick(painter, "department:dep-bar");
  await paint(painter, "4", [dinner]);
  const fresh = seasonStaffing();
  fresh.areas = fresh.areas.filter(({ name }) => name === "Restaurant");
  answer(fresh);
  await settle(painter);
  expect(frame(painter).notice).toBe("Bar was removed; its changes were dropped.");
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
      locale === "es" ? "Winter: semana estándar" : "Winter: standard week",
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

const a724LookCases = ([720, 1280] as const).flatMap((width) =>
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
      const read = seasonStaffing();
      const longName = "Restaurant and terrace with a long department name";
      read.areas[0]!.name = longName;
      for (const columns of Object.values(read.guides))
        for (const ranges of Object.values(columns))
          for (const range of ranges)
            if (range.departmentId === "dep-restaurant") range.departmentName = longName;
      read.guides["department:dep-restaurant"]![2]!.push(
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
      read.guides["station:st-kitchen"]![2]!.push({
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
        path: `__screenshots__/look/a724-season-${kind}-${locale}-${theme}-${width}.png`,
      });
      if (width === 720) {
        const scroll = gridEl.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        const ruler = gridEl.shadowRoot!.querySelector<HTMLElement>(".times")!;
        const left = ruler.getBoundingClientRect().left;
        scroll.scrollLeft = scroll.scrollWidth;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(ruler.getBoundingClientRect().left).toBeCloseTo(left, 0);
        await page.screenshot({
          path: `__screenshots__/look/a724-season-${kind}-${locale}-${theme}-${width}-scrolled.png`,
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

it("retries only the failed refresh and keeps the next edit without saving again", async () => {
  let reads = 0;
  const save = vi.fn(async () => {});
  const { painter, request } = await mount({
    save,
    read: async (id) => {
      if (++reads === 2) throw { code: "server.internal" };
      return seasonStaffing(id);
    },
  });
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(byTest(painter, "refresh-error")!.textContent).toContain(
    "Saved. The staffing could not be reloaded.",
  );
  expect(
    byTest(painter, "refresh-error")!.getBoundingClientRect().top -
      picker(painter).getBoundingClientRect().bottom,
  ).toBeCloseTo(12, 0);
  byTest(painter, "new-staff-role")!.click();
  await settle(painter);
  const role = root(painter).querySelector("staff-role-dialog")!;
  expect(role.shadowRoot!.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
    "The staffing could not be loaded.",
  );
  role.dispatchEvent(new CustomEvent("staff-role-close", { detail: { wrote: false } }));
  await settle(painter);
  await paint(painter, "4", [dinner]);
  const retry = root(painter).querySelector<HTMLElement>("[data-first-read-retry]")!;
  expect(retry).toBeTruthy();
  retry.click();
  await settle(painter);
  expect(reads).toBe(3);
  expect(save).toHaveBeenCalledTimes(1);
  expect(
    request.mock.calls.filter(([url]) => url.split("?")[0]!.endsWith("/staff-roles")),
  ).toHaveLength(1);
  expect(grid(painter).days.get("4")).toEqual([dinner]);
  expect(saveButton(painter).disabled).toBe(false);
  expect(byTest(painter, "refresh-error")).toBeNull();
});

it("keeps the editor open for a deleted season after saving", async () => {
  let reads = 0;
  const { painter } = await mount({
    read: async (id) => {
      if (++reads === 2) throw { code: "season.not_found" };
      return seasonStaffing(id);
    },
  });
  painter.missing = vi.fn();
  await paint(painter, "3", [dinner]);
  saveButton(painter).click();
  await settle(painter);
  expect(byTest(painter, "refresh-error")?.textContent).toContain(
    "Saved. The staffing could not be reloaded.",
  );
  expect(painter.missing).not.toHaveBeenCalled();
});

it("the block window stages a move and saves both areas together", async () => {
  const save = vi.fn(async () => {});
  const { painter } = await mount({ save });
  grid(painter).shadowRoot!.querySelector<HTMLElement>("button.block")!.click();
  await settle(painter);
  const modal = root(painter).querySelector("wt-modal");
  expect(modal?.heading).toBe("Change staffing on Tuesday");
  const from = modal!.querySelector("[name=from]")!.getBoundingClientRect();
  const to = modal!.querySelector("[name=to]")!.getBoundingClientRect();
  expect(to.left).toBeGreaterThan(from.right);
  const area = modal!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=area]")!;
  expect(area.getBoundingClientRect().height).toBeGreaterThan(0);
  const role = modal!.querySelector("[name=staff-role]")!.getBoundingClientRect();
  expect(area.getBoundingClientRect().height).toBe(role.height);
  expect(area.getBoundingClientRect().bottom).toBeLessThanOrEqual(role.top);
  await userEvent.click(area, { position: { x: area.clientWidth - 20, y: 6 } });
  const options = [...area.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
  await userEvent.click(options.find((row) => row.textContent!.trim() === "Kitchen")!);
  await settle(painter);
  byTest(painter, "apply-hours")!.click();
  await settle(painter);
  expect(picker(painter).value).toBe("station:st-kitchen");
  expect(save).not.toHaveBeenCalled();
  saveButton(painter).click();
  await settle(painter);
  expect(save).toHaveBeenCalledWith("winter", [
    { area: { kind: "department", id: "dep-restaurant" }, weekday: 2, blocks: [] },
    { area: { kind: "station", id: "st-kitchen" }, weekday: 2, blocks: [headChef] },
  ]);
});

for (const how of ["Enter", "click"] as const)
  it(how + " opens Add staffing and keeps Tuesday's existing block", async () => {
    const { painter } = await mount();
    const day = grid(painter).shadowRoot!.querySelector<HTMLElement>('.day[data-column="2"]')!;
    if (how === "Enter") {
      expect(day.tabIndex).toBe(0);
      day.focus();
      await userEvent.keyboard("{Enter}");
    } else {
      const box = day.getBoundingClientRect();
      await userEvent.click(day, { position: { x: 8, y: Math.round(box.height * 0.505) } });
    }
    await settle(painter);
    expect(root(painter).querySelector("wt-modal")?.heading).toBe("Add staffing on Tuesday");
    byTest(painter, "apply-hours")!.click();
    await settle(painter);
    expect(grid(painter).days.get("2")).toEqual([
      headChef,
      {
        staffRoleId: "hc",
        headcount: 1,
        startsAt: how === "Enter" ? "12:00" : "18:00",
        endsAt: how === "Enter" ? "16:00" : "18:15",
      },
    ]);
  });

it("shows only the chosen day's staffing on a phone and shares the strip between overlapping roles", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(360, 800);
    const read = seasonStaffing();
    read.cutoverChanges = [{ effectiveBusinessDay: "2027-01-05", dayCutover: "02:00" }];
    read.areas[0]!.weekdays[2]!.push({ ...sous, startsAt: "12:00", endsAt: "15:00" }, sous);
    const { painter } = await mount({ read: async () => read, readOnly: true });
    expect(root(painter).querySelector("wt-help-tooltip")).toBeNull();
    const strip = root(painter).querySelector("painter-day-strip")!;
    expect(strip?.days.map((day) => day.label).join("")).toBe("MTWTFSS");
    expect(picker(painter).getBoundingClientRect().width).toBeCloseTo(
      strip.getBoundingClientRect().width,
      0,
    );
    expect(strip.days[1]!.blocks).toEqual([
      { start: 180, end: 630, colour: "purple", lane: 0, lanes: 2 },
      { start: 360, end: 540, colour: "green", lane: 1, lanes: 2 },
      { start: 720, end: 1080, colour: "green", lane: 0, lanes: 1 },
    ]);
    strip.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
    await settle(painter);
    expect(root(painter).querySelector("h3")!.textContent).toBe("Tuesday");
    expect(root(painter).textContent).toContain("Open 12:00–16:00");
    expect(root(painter).querySelector(".staffing-hours")!.textContent).toContain(
      "The business day starts at 02:00 from 5 Jan 2027.",
    );
    const list = root(painter).querySelector("painter-day-list")!;
    expect(list.rows.map((row) => row.name)).toEqual([
      "Head chef\u00a0×\u00a01",
      "Sous chef\u00a0×\u00a02",
      "Sous chef\u00a0×\u00a02",
    ]);
    expect(list.shadowRoot!.querySelector("button")).toBeNull();
    expect(grid(painter)).toBeNull();
  } finally {
    await page.viewport(...size);
  }
});

it("opens the selected day's staffing block on a sideways phone", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(844, 390);
    const { painter } = await mount();
    const strip = root(painter).querySelector("painter-day-strip");
    expect
      .soft(root(painter).querySelector(".day-choices > wt-segmented-control:first-child"))
      .toBeTruthy();
    expect
      .soft(root(painter).querySelector(".day-help wt-help-tooltip")?.textContent?.trim())
      .toBe(
        "Say how many of each staff role you need, and when. The open times are shown under the day.",
      );
    expect(strip).toBeTruthy();
    strip!.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
    await settle(painter);
    root(painter).querySelector("painter-day-list")!.shadowRoot!.querySelector("button")!.click();
    await settle(painter);
    expect(root(painter).querySelector("wt-modal")?.heading).toBe("Change staffing on Tuesday");
    const count = root(painter).querySelector("wt-number-stepper")!.getBoundingClientRect();
    const times = root(painter).querySelector(".times-pair")!.getBoundingClientRect();
    expect(count.right).toBeLessThanOrEqual(times.left);
    expect(count.bottom).toBeCloseTo(times.bottom, 0);
  } finally {
    await page.viewport(...size);
  }
});

it("joins overlapping orders but starts Add on the first period", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const { painter } = await mount({ area: "station:st-kitchen" });
    root(painter)
      .querySelector("painter-day-strip")!
      .shadowRoot!.querySelectorAll("wt-choice-tile")[1]!
      .click();
    await settle(painter);
    expect(root(painter).textContent).toContain("Orders 12:00–17:30");
    expect(root(painter).querySelector("wt-help-tooltip")?.textContent).toContain("gets orders");
    const list = root(painter).querySelector("painter-day-list")!;
    expect(list.rows[0]?.name).toBe("No staffing");
    byTest(painter, "add-staffing")!.click();
    await settle(painter);
    byTest(painter, "apply-hours")!.click();
    await settle(painter);
    expect(list.rows[0]?.times).toBe("12:00–15:30");
  } finally {
    await page.viewport(...size);
  }
});

it("opens the refused day and focuses the named block in time order on a phone", async () => {
  const { painter } = await mount({
    save: () =>
      Promise.reject({
        code: "staffing.invalid",
        params: { field: "edits.0.blocks.0.staffRoleId" },
      }),
  });
  await paint(painter, "6", [dinner, headChef]);
  await page.viewport(360, 800);
  await settle(painter);
  saveButton(painter).click();
  await settle(painter);
  const strip = root(painter).querySelector("painter-day-strip")!;
  expect(strip.selected).toBe("6");
  expect(strip.days.find((d) => d.key === "6")?.invalid).toBe(true);
  const list = root(painter).querySelector("painter-day-list")!.shadowRoot!;
  const rows = list.querySelectorAll("button");
  expect(rows[0]!.hasAttribute("aria-invalid")).toBe(false);
  expect(rows[1]!.getAttribute("aria-invalid")).toBe("true");
  expect(list.activeElement).toBe(rows[1]);
  await page.viewport(1280, 900);
});

it("closes an edit when a refresh reorders the saved blocks or editing ends", async () => {
  let refresh!: (read: SeasonStaffing) => void;
  const pending = new Promise<SeasonStaffing>((resolve) => (refresh = resolve));
  const { painter } = await mount({
    read: vi.fn().mockResolvedValueOnce(seasonStaffing()).mockReturnValue(pending),
  });
  const early = { ...sous, startsAt: "07:00", endsAt: "08:00" };
  await paint(painter, "2", [headChef, early]);
  saveButton(painter).click();
  await settle(painter);
  const edit = async () => {
    grid(painter).shadowRoot!.querySelector<HTMLElement>("button.block")!.click();
    await settle(painter);
    expect(byTest(painter, "delete-hours")).toBeTruthy();
  };
  await edit();
  const fresh = seasonStaffing();
  fresh.areas[0]!.weekdays[2] = [early, headChef];
  refresh(fresh);
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([early, headChef]);
  expect(byTest(painter, "delete-hours")).toBeNull();
  await edit();
  painter.readOnly = true;
  await settle(painter);
  expect(byTest(painter, "delete-hours")).toBeNull();
});

it("gives the duration and note equal widths on desktop", async () => {
  await page.viewport(1280, 900);
  const { painter } = await mount();
  grid(painter).shadowRoot!.querySelector<HTMLElement>("button.block")!.click();
  await settle(painter);
  const width = (name: string) =>
    root(painter).querySelector(`[name=${name}]`)!.getBoundingClientRect().width;
  expect(width("setupMinutes")).toBeGreaterThan(0);
  expect(width("setupMinutes")).toBe(width("setupNote"));
});

it.each(
  (["es-ES", "gl-ES", "ca-ES", "ca-ES-valencia"] as const).flatMap((locale) => [
    { locale, width: 360, start: "10:30", setup: "1 h 30 min" },
    { locale, width: 390, start: "10:30", setup: "1 h 30 min" },
    { locale, width: 360, start: "09:15", setup: "2 h 45 min" },
    { locale, width: 320, start: "09:15", setup: "2 h 45 min" },
  ]),
)(
  "shows full inherited durations in $locale at $width px from $start",
  async ({ locale, width, start, setup }) => {
    const size = [innerWidth, innerHeight] as const;
    const font = document.body.style.font;
    try {
      document.body.style.font = "16px system-ui";
      await page.viewport(width, 844);
      setLocale(locale);
      const read = seasonStaffing();
      read.areas[0]!.weekdays[2]![0]!.startsAt = start;
      read.areas[0]!.weekdays[2]![0]!.endsAt = "17:30";
      const { painter } = await mount({ read: async () => read });
      painter.style.setProperty("--wt-field-text-font-size-fine", "16px");
      const strip = root(painter).querySelector("painter-day-strip")!;
      strip.shadowRoot!.querySelectorAll("wt-choice-tile")[1]!.click();
      await settle(painter);
      root(painter).querySelector("painter-day-list")!.shadowRoot!.querySelector("button")!.click();
      await settle(painter);
      await document.fonts.ready;
      for (const name of ["cleanupMinutes", "setupMinutes"]) {
        const field = root(painter).querySelector(`wt-combobox[name=${name}]`)!;
        const value = field.shadowRoot!.querySelector<HTMLElement>(".value")!;
        expect(getComputedStyle(value).fontSize).toBe("16px");
        expect(value.textContent).toContain(name === "setupMinutes" ? setup : "1 h 30 min");
        expect.soft(value.scrollWidth, value.textContent!).toBeLessThanOrEqual(value.clientWidth);
      }
    } finally {
      document.body.style.font = font;
      await page.viewport(...size);
    }
  },
);
