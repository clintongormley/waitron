// Week shows shifts, staffing gaps and actions for managing the rota.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import { LiveData, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { booked, barProfile, rotaApi, rotaWeek, workRules } from "../testing/rota-fixture.js";
import { StaffingApi } from "./client.js";
import { STAFFING_STRINGS } from "./strings.js";
import type { RotaWeek } from "../staffing-types.js";
import { render, type LitElement } from "lit";
import { copyNotice } from "./rota-week-actions.js";
import "./rota-view.js";

const frames: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  frames.splice(0).forEach((f) => f.remove());
  setLocale("en");
});
type View = LitElement & {
  api: StaffingApi;
  week: string;
  params: Record<string, string>;
  canWrite: boolean;
  open: ReturnType<typeof vi.fn>;
};
async function mount(
  client = rotaApi().api,
  width = "1280px",
  params: Record<string, string> = {},
  grid = parseInt(width) < 560 ? "rota-day" : "rota-by-role",
) {
  const f = document.createElement("div");
  f.style.width = width;
  document.body.append(f);
  frames.push(f);
  applyTokens(f);
  const el = document.createElement("staffing-rota") as View;
  el.api = client;
  el.week = "2026-11-30";
  el.params = params;
  el.canWrite = true;
  el.open = vi.fn();
  f.append(el);
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector(grid)).toBeTruthy());
  return el;
}
type Combobox = HTMLElementTagNameMap["wt-combobox"];
const show = (el: View) => {
  const boxes = el.shadowRoot!.querySelectorAll<Combobox>("wt-combobox");
  expect(boxes).toHaveLength(1);
  return boxes[0]!;
};
const normal = (s: string) => s.replace(/\s+/g, " ").trim();
const title = (el: View) => normal(el.shadowRoot!.querySelector("[data-test=week]")!.textContent!);
const area = (el: View) => el.shadowRoot!.querySelector<LitElement>("rota-by-role")!;
const text = (el: View) => area(el).shadowRoot!.textContent!;
async function everyone(el: View) {
  const grid = el.shadowRoot!.querySelector<LitElement>("rota-by-person")!;
  await grid.updateComplete;
  return grid.shadowRoot!;
}

describe("the Rota by area", () => {
  it("marks today and names a closed special day even with a painted slot", async () => {
    const read = rotaWeek();
    read.days[4]!.specialDay = { id: "fest", name: "Festival" };
    read.days[4]!.hasHours = false;
    read.days[4]!.closedAllDay = true;
    const el = await mount(rotaApi(async () => read).api);
    Object.assign(el, { today: "2026-12-04" });
    await el.updateComplete;
    await area(el).updateComplete;
    const head = area(el).shadowRoot!.querySelector('[data-day-head="2026-12-04"]')!;
    expect(normal(head.textContent!)).toContain("Festival");
    expect(head.textContent).toContain("Closed");
    expect(head.textContent).not.toContain("unfilled");
    expect(head.querySelector("[aria-current=date]")?.textContent).toContain("Today");
  });
  it("does not label an open special day with no opening hours Closed", async () => {
    const read = rotaWeek();
    read.days[0]!.specialDay = { id: "fest", name: "Festival" };
    const el = await mount(rotaApi(async () => read).api);
    expect(
      area(el).shadowRoot!.querySelector('[data-day-head="2026-11-30"]')!.textContent,
    ).not.toContain("Closed");
  });
  it("marks the business day in Everyone and on the phone even when viewing another day", async () => {
    const wide = await mount(undefined, "1280px", { area: "everyone" }, "rota-by-person");
    Object.assign(wide, { today: "2026-12-04" });
    await wide.updateComplete;
    expect((await everyone(wide)).querySelector("[aria-current=date]")?.textContent).toContain(
      "Today",
    );
    const phone = await mount(undefined, "358px", { area: "everyone" });
    Object.assign(phone, { today: "2026-12-04" });
    await phone.updateComplete;
    const mark = phone.shadowRoot!.querySelector<HTMLButtonElement>(
      "[data-test=strip] [aria-current=date]",
    )!;
    expect(mark?.dataset.day).toBe("2026-12-04");
    mark.click();
    await phone.updateComplete;
    const day = phone.shadowRoot!.querySelector<LitElement>("rota-day")!;
    await day.updateComplete;
    expect(day.shadowRoot!.querySelector("[aria-current=date]")?.textContent).toContain("Today");
    expect(
      day.shadowRoot!.querySelector(".person .add")!.getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
  });
  it("keeps card text legible and gives shifts a full tap target", async () => {
    const root = area(await mount()).shadowRoot!;
    expect(
      Math.min(...[...root.querySelectorAll(".card")].map((c) => c.getBoundingClientRect().height)),
    ).toBeGreaterThanOrEqual(44);
    expect(
      parseFloat(getComputedStyle(root.querySelector(".card small")!).fontSize),
    ).toBeGreaterThanOrEqual(12);
  });
  it("draws staff roles by name and every slot state, overflow, closed days and week hours", async () => {
    const el = await mount();
    const r = area(el).shadowRoot!;
    expect([...r.querySelectorAll("th[scope=row]")].map((n) => n.textContent!.trim())).toEqual([
      "Head chef",
      "Sous chef",
      "Not in a slot",
    ]);
    for (const label of [
      "Ana",
      "uncovered 14:00–17:00",
      "outside staff role",
      "not needed",
      "Fill",
      "belongs to the previous week",
      "Closed",
    ])
      expect(text(el)).toContain(label);
    expect(normal(r.querySelector("[data-slot=empty]")!.textContent!)).toBe("09:00–17:00 · Fill");
    const attention = el.shadowRoot!.querySelector("[data-test=attention]")!;
    expect(normal(attention.textContent!)).toContain(
      "1 unfilled · 1 partly uncovered · 1 not needed",
    );
    expect(
      [...attention.querySelectorAll(".count")].map((b) => [b.localName, normal(b.textContent!)]),
    ).toEqual([
      ["button", "1 unfilled"],
      ["button", "1 partly uncovered"],
      ["button", "1 not needed"],
    ]);
    expect(el.shadowRoot!.querySelector("[data-person]")).toBeNull();
    expect(area(el).shadowRoot!.querySelector("[data-person]")).toBeNull();
    el.params = { area: "everyone" };
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-by-person")).toBeTruthy());
    const people = await everyone(el);
    const joan = people.querySelector("[data-person=joan] th")!;
    expect(joan.textContent).toContain("41 / 40 h");
    for (const person of ["joan", "marc"])
      expect(getComputedStyle(people.querySelector(`[data-person=${person}] .hours`)!).color).toBe(
        tokenColour("--wt-color-text-muted"),
      );
  });
  it("a staff role row appears only when the area has slots or shifts for it that week; Not in a slot only when it has a shift", async () => {
    const rows = (el: View) =>
      [...area(el).shadowRoot!.querySelectorAll("th[scope=row]")].map((n) => n.textContent!.trim());
    let unlinked = true;
    const el = await mount(
      rotaApi(async (week) => {
        const r = rotaWeek(week);
        r.staffRoles.push({
          id: "pastry",
          name: "Pastry chef",
          colour: "blue",
          worksIn: null,
          holderIds: ["ibra"],
        });
        if (!unlinked) {
          r.shifts = r.shifts.filter((s) => s.shiftId !== "unlinked");
          for (const day of r.days) day.notInSlot = [];
        }
        return r;
      }).api,
    );
    expect(rows(el)).toEqual(["Head chef", "Sous chef", "Not in a slot"]);
    unlinked = false;
    el.week = "2026-12-07";
    await vi.waitFor(() => expect(rows(el)).toEqual(["Head chef", "Sous chef"]));
  });
  it("an unfilled slot reads its time and Fill, dashed", async () => {
    const el = await mount();
    const slot = area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!;
    expect(normal(slot.textContent!)).toBe("09:00–17:00 · Fill");
    expect(getComputedStyle(slot).borderTopStyle).toBe("dashed");
    expect(getComputedStyle(slot).borderInlineStartStyle).toBe("dashed");
  });
  it("the empty part of a cell always shows + Add shift and opens the editor with the day, area and staff role", async () => {
    const el = await mount();
    const r = area(el).shadowRoot!;
    const row = [...r.querySelectorAll("tbody tr")].find(
      (tr) => tr.querySelector("th")!.textContent!.trim() === "Sous chef",
    )!;
    const cell = row.querySelectorAll("td")[4]!;
    const add = cell.querySelector<HTMLElement>("[data-test=cell-add]")!;
    expect(normal(add.textContent!)).toBe("+ Add shift");
    expect(add.getAttribute("aria-label")).toBe("Add shift: Sous chef, Fri 4 Dec");
    expect(getComputedStyle(add).opacity).toBe("1");
    const box = add.getBoundingClientRect(),
      td = cell.getBoundingClientRect(),
      slot = cell.querySelector("[data-slot=empty]")!.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(slot.bottom);
    expect(td.bottom - box.bottom).toBeLessThanOrEqual(
      parseFloat(getComputedStyle(cell).paddingBottom) + 1,
    );
    await userEvent.hover(add);
    expect(getComputedStyle(add).opacity).toBe("1");
    await userEvent.unhover(add);
    expect(getComputedStyle(add).opacity).toBe("1");
    cell.querySelector<HTMLElement>("[data-slot=empty]")!.focus();
    await userEvent.tab();
    expect(r.activeElement).toBe(add);
    expect(getComputedStyle(add).opacity).toBe("1");
    await userEvent.click(add);
    const dialog = el.shadowRoot!.querySelector("rota-shift-dialog") as LitElement & {
      open: boolean;
      businessDay: string;
      area: string;
      staffRoleId: string;
      personId: string;
    };
    await vi.waitFor(() => expect(dialog.open).toBe(true));
    expect(dialog.businessDay).toBe("2026-12-04");
    expect(dialog.area).toBe("station:kitchen");
    expect(dialog.staffRoleId).toBe("sous");
    expect(dialog.personId).toBe("");
    const published = await mount(
      rotaApi(async (w) => {
        const read = rotaWeek(w);
        read.version = { id: "pub", status: "published", changedSincePublished: false };
        return read;
      }).api,
    );
    expect(area(published).shadowRoot!.querySelector("[data-slot=empty]")).toBeTruthy();
    expect(area(published).shadowRoot!.querySelector("[data-test=cell-add]")).toBeNull();
  });
  it("paints a staff role's swatch in a calendar colour beyond the first six", async () => {
    const el = await mount(
      rotaApi(async (week) => {
        const r = rotaWeek(week);
        r.staffRoles[0]!.colour = "brown";
        return r;
      }).api,
    );
    const swatch = area(el).shadowRoot!.querySelector<HTMLElement>(".swatch")!;
    expect(swatch.dataset.colour).toBe("brown");
    const painted = getComputedStyle(swatch).backgroundColor;
    const probe = document.createElement("span");
    probe.style.background = "var(--wt-color-palette-brown)";
    frames[0]!.append(probe);
    expect(painted).toBe(getComputedStyle(probe).backgroundColor);
    expect(painted).not.toBe("rgba(0, 0, 0, 0)");
  });
  it("steps real weeks through the host and keeps the selected area in the address", async () => {
    const el = await mount();
    el.params = { area: "station:kitchen" };
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    expect(el.open).toHaveBeenCalledWith("rota", { week: "2026-12-07", area: "station:kitchen" });
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox",
    )!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "department:restaurant" } }));
    expect(el.open).toHaveBeenCalledWith("rota", {
      week: "2026-11-30",
      area: "department:restaurant",
      by: "role",
    });
  });
  it("opens a slot picker, fills the slot with a non-passive request and refreshes", async () => {
    let filled = false;
    const { api, request } = rotaApi(async (week) => {
      const r = rotaWeek(week);
      const work = {
        setupMinutes: 30,
        cleanupMinutes: 45,
        setupNote: "Open",
        cleanupNote: "Sweep",
      };
      Object.assign(r.days[4]!.areas[0]!.match.slots[0]!.slot, work);
      if (filled)
        r.days[4]!.areas[0]!.match.slots[0]!.status = {
          kind: "filled",
          shiftId: "filled",
          outsideRole: false,
        };
      return r;
    });
    const el = await mount(api);
    area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<LitElement>("slot-picker")!;
    await picker.updateComplete;
    expect(picker).toHaveProperty("today", "2026-12-01");
    expect(picker.shadowRoot!.textContent).toContain("Everyone");
    filled = true;
    picker.shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!.click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("slot-picker")).toBeNull());
    expect(request).toHaveBeenCalledWith("/management-api/staffing/rota/shifts", "POST", {
      week: "2026-11-30",
      businessDay: "2026-12-04",
      area: { kind: "station", id: "kitchen" },
      staffRoleId: "sous",
      startsAt: "09:00",
      endsAt: "17:00",
      personId: "marc",
      setupMinutes: 30,
      cleanupMinutes: 45,
      setupNote: "Open",
      cleanupNote: "Sweep",
    });
    await vi.waitFor(() =>
      expect(area(el).shadowRoot!.querySelector("[data-slot=empty]")!.textContent).toContain("Ana"),
    );
    expect(request.mock.calls.slice(-3)).toEqual([
      ["/management-api/staffing/rota?week=2026-11-30", "GET", undefined, { passive: true }],
      ["/management-api/roster/time-off?week=2026-11-30", "GET", undefined, { passive: true }],
      ["/management-api/roster/breaches?period=2026-11-30", "GET", undefined, { passive: true }],
    ]);
  });
  it.each(["900px", "1600px"])(
    "shows published weeks without slot actions at %s",
    async (width) => {
      const el = await mount(
        rotaApi(async (w) => {
          const r = rotaWeek(w);
          r.version = { id: "pub", status: "published", changedSincePublished: false };
          return r;
        }).api,
        width,
      );
      expect(area(el).shadowRoot!.querySelector("button[data-slot], a[data-slot]")).toBeNull();
      expect(area(el).shadowRoot!.querySelector("[data-slot=empty]")!.textContent).toContain(
        "Unfilled",
      );
      const card = area(el).shadowRoot!.querySelector("[data-slot=empty]")!;
      const range = document.createRange();
      range.selectNodeContents(card);
      const words = range.getBoundingClientRect();
      expect(
        Math.abs(words.top + words.height / 2 - box(card).top - box(card).height / 2),
      ).toBeLessThanOrEqual(1);
      expect(el.shadowRoot!.textContent).toContain("Published");
    },
  );
  it("keeps the new week's snapshot when an older read answers late", async () => {
    let old!: (r: RotaWeek) => void;
    const el = await (async () => {
      const { api } = rotaApi((w) =>
        w === "2026-11-30"
          ? new Promise((resolve) => (old = resolve))
          : Promise.resolve(rotaWeek(w)),
      );
      const f = document.createElement("div");
      f.style.width = "1280px";
      document.body.append(f);
      frames.push(f);
      applyTokens(f);
      const v = document.createElement("staffing-rota") as View;
      v.api = api;
      v.week = "2026-11-30";
      v.open = vi.fn();
      f.append(v);
      await vi.waitFor(() => expect(old).toBeTypeOf("function"));
      return v;
    })();
    el.week = "2026-12-07";
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-by-role")).toBeTruthy());
    old(rotaWeek());
    await el.updateComplete;
    await Promise.resolve();
    expect(title(el)).toBe("7 – 13 Dec 2026");
  });
  it("updates from live changes and recovers load errors without hiding action errors", async () => {
    const live = new LiveData();
    const { api, request } = rotaApi(undefined, live);
    const el = await mount(api);
    expect(live.interests.map((i) => i.type)).toContain("shifts");
    request.mockRejectedValueOnce({ code: "connection.failed" });
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy(),
    );
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull(),
    );
  });
  it.each(["900px", "1280px"])(
    "keeps the page width at %s and lets the grid scroll",
    async (width) => {
      const el = await mount(undefined, width);
      const r = area(el).shadowRoot!;
      const scroller = r.querySelector<HTMLElement>("[data-test=grid-scroll]")!;
      expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(parseInt(width));
      expect(scroller.scrollWidth).toBeGreaterThanOrEqual(scroller.clientWidth);
      if (parseInt(width) >= 900) expect(scroller.scrollWidth).toBe(scroller.clientWidth);
    },
  );
  it("keeps the page width at 390px, drawing one day with nothing wider than the view", async () => {
    const el = await mount(undefined, "390px");
    expect(el.shadowRoot!.querySelector("rota-day")).toBeTruthy();
    expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
  });
});

describe("the Rota's Show menu", () => {
  it("one Show menu offers Everyone then each area, and sends the choice as the area word", async () => {
    const el = await mount();
    const menu = show(el);
    expect(menu.getAttribute("name")).toBe("area");
    expect(menu.label).toBe("Show");
    expect(menu.options.map((o) => o.value)).toEqual([
      "everyone",
      "department:restaurant",
      "station:kitchen",
    ]);
    expect(menu.options.map((o) => o.label)).toEqual(["Everyone", "Restaurant", "Kitchen"]);
    expect(menu.options.map((o) => o.group)).toEqual([undefined, "Departments", "Prep stations"]);
    menu.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "everyone" } }));
    expect(el.open).toHaveBeenCalledWith("rota", {
      week: "2026-11-30",
      area: "everyone",
      by: "role",
    });
    expect(el.shadowRoot!.querySelector("[data-test=by-area]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=by-person]")).toBeNull();
    el.params = { area: "everyone" };
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-by-person")).toBeTruthy());
    expect(el.shadowRoot!.querySelector("rota-by-role")).toBeNull();
    expect(show(el).value).toBe("everyone");
  });
  it("a week step keeps Everyone", async () => {
    const el = await mount(undefined, "1280px", { area: "everyone" }, "rota-by-person");
    el.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    expect(el.open).toHaveBeenCalledWith("rota", { week: "2026-12-07", area: "everyone" });
  });
  it.each<Record<string, string>>([{}, { area: "station:kitchen" }])(
    "with no active area it shows Everyone: Show offers only Everyone, the grid lists people, and no day offers to add (%o)",
    async (params) => {
      const client = rotaApi(async (week) => {
        const read = rotaWeek(week);
        read.areas = [];
        return read;
      }).api;
      const el = await mount(client, "1280px", params, "rota-by-person");
      const menu = show(el);
      expect(menu.options.map((o) => o.value)).toEqual(["everyone"]);
      expect(menu.value).toBe("everyone");
      const grid = el.shadowRoot!.querySelector<LitElement>("rota-by-person")!;
      await grid.updateComplete;
      expect(grid.shadowRoot!.querySelectorAll("[data-person]")).toHaveLength(5);
      expect(el.shadowRoot!.textContent).toContain("No active areas.");
      expect(grid.shadowRoot!.querySelector("[data-test=day-add]")).toBeNull();
    },
  );
});

describe("the Rota's request lifecycle", () => {
  it.each([{ setupNote: "Open" }, { cleanupMinutes: 45 }])(
    "closes the picker when only the slot work changes %o",
    async (change) => {
      const live = new LiveData();
      let changed = false;
      const client = rotaApi(async (w) => {
        const r = rotaWeek(w);
        if (changed) Object.assign(r.days[4]!.areas[0]!.match.slots[0]!.slot, change);
        return r;
      }, live);
      const el = await mount(client.api);
      area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("slot-picker")).toBeTruthy();
      changed = true;
      live.invalidate([{ type: "setupNote" in change ? "staffing_blocks" : "menu_periods" }]);
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector("slot-picker")).toBeNull());
    },
  );
  it("closes a picker when its week is published on another screen", async () => {
    const live = new LiveData();
    let published = false;
    const client = rotaApi(async (w) => {
      const r = rotaWeek(w);
      if (published) r.version = { id: "pub", status: "published", changedSincePublished: false };
      return r;
    }, live);
    const el = await mount(client.api);
    area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("slot-picker")).toBeTruthy();
    published = true;
    live.invalidate([{ type: "roster_versions" }]);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("slot-picker")).toBeNull());
  });
  it("retains a refused fill for retry, and closes the picker after a successful write even when refresh fails", async () => {
    const client = rotaApi();
    const el = await mount(client.api);
    area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<LitElement>("slot-picker")!;
    await picker.updateComplete;
    client.request.mockRejectedValueOnce({ code: "connection.failed" });
    picker.shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!.click();
    await vi.waitFor(() => expect(picker.shadowRoot!.querySelector("[role=alert]")).toBeTruthy());
    client.request
      .mockResolvedValueOnce({ shiftId: "new" })
      .mockRejectedValueOnce({ code: "connection.failed" });
    picker.shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!.click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("slot-picker")).toBeNull());
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy(),
    );
  });
});

describe("Rota address and person details", () => {
  it("shows only timed notes on the assigned shift in Role and Person", async () => {
    const week = rotaWeek();
    Object.assign(week.shifts[0]!, {
      setupMinutes: 15,
      setupNote: "Set tables",
      cleanupMinutes: 30,
      cleanupNote: "Close terrace",
    });
    Object.assign(week.shifts[1]!, {
      setupMinutes: 0,
      setupNote: "Hidden",
      cleanupMinutes: 15,
      cleanupNote: "  ",
    });
    const { api } = rotaApi(async () => week);
    const role = area(await mount(api)).shadowRoot!;
    const person = await everyone(
      await mount(api, "1280px", { area: "everyone" }, "rota-by-person"),
    );
    for (const grid of [role, person]) {
      const row = grid.querySelector("[data-shift=filled]")!;
      expect(row.textContent).toContain("Setup time 09:00–\u206009:15 · Set tables");
      expect(row.textContent).toContain("Cleanup time 16:30–\u206017:00 · Close terrace");
      expect(grid.querySelector("[data-shift=part]")!.textContent).not.toMatch(
        /Setup time|Cleanup time|Hidden/,
      );
    }
  });
  it("leaves staff roles off the name in Person", async () => {
    const el = await mount(undefined, "1280px", { area: "everyone" }, "rota-by-person");
    expect((await everyone(el)).querySelector("[data-person=ana] th")!.textContent).not.toContain(
      "Head chef",
    );
  });
  it("does not show a picker for another area after an address change", async () => {
    const el = await mount();
    area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await el.updateComplete;
    el.params = { area: "department:restaurant" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("slot-picker")).toBeNull();
  });
});

const rest: RosterBreach = {
  kind: "rest_too_short",
  personId: "ana",
  previousShiftId: "previous",
  shiftId: "filled",
  businessDay: "2026-12-01",
  startsAt: "2026-12-01T08:00:00Z",
  startsOffsetMinutes: 60,
  restMinutes: 540,
  requiredMinutes: 720,
  source: barProfile,
};
function withWarnings(
  read: (week: string) => Promise<RotaWeek> = async (w) => rotaWeek(w),
  rules = workRules(),
  breaches: RosterBreach[] = [rest],
) {
  const client = rotaApi(read);
  const original = client.request.getMockImplementation()!;
  client.request.mockImplementation((async (path: string, method: string, body: unknown) => {
    if (path.includes("/roster/breaches?")) return { breaches, rules, clock: rules.clock };
    if (path.endsWith("/change-week"))
      return {
        versionId: "draft",
        openSwaps: [
          { swapId: "s1", fromShiftId: "filled" },
          { swapId: "s2", fromShiftId: "over" },
        ],
      };
    return original(path, method, body);
  }) as unknown as typeof original);
  return client;
}
function allFilled(week?: string, overShift = false) {
  const read = rotaWeek(week);
  for (const day of read.days)
    for (const a of day.areas) {
      a.match.over = [];
      for (const s of a.match.slots)
        s.status = { kind: "filled", shiftId: "filled", outsideRole: false };
    }
  if (overShift) read.days[3]!.areas[0]!.match.over = ["over"];
  return read;
}
function noShifts(week?: string) {
  const read = rotaWeek(week);
  for (const day of read.days) {
    day.notInSlot = [];
    for (const a of day.areas) a.match = { slots: [], over: [] };
  }
  read.shifts = [];
  return read;
}
async function useViewport(width: number, height: number) {
  const before = [innerWidth, innerHeight] as const;
  await page.viewport(width, height);
  await vi.waitFor(() => expect(innerWidth).toBe(width));
  onTestFinished(() => page.viewport(...before));
}
const q = <T extends Element = HTMLElement>(el: View, selector: string) =>
  el.shadowRoot!.querySelector<T & Element>(selector);
const box = (n: Element) => n.getBoundingClientRect();
const centre = (n: Element) => box(n).top + box(n).height / 2;
const tokenColour = (name: string) => {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  frames[0]!.append(probe);
  return getComputedStyle(probe).color;
};
type Button = HTMLElementTagNameMap["wt-button"];
const counts = (el: View) => [...q(el, "[data-test=attention]")!.querySelectorAll(".count")];

describe("the Rota's bar", () => {
  const barParts = (el: View) => {
    const shown = counts(el);
    expect(shown.map((b) => [b.localName, normal(b.textContent!)])).toEqual([
      ["button", "1 unfilled"],
      ["button", "1 partly uncovered"],
      ["button", "1 not needed"],
    ]);
    const still = q(el, "[data-test=still-published]");
    const left = [
      q(el, "[data-step=previous]")!,
      q(el, "[data-test=week]")!,
      q(el, "[data-step=next]")!,
      show(el),
      q(el, "[name=by]")!,
    ];
    const right = [
      q(el, "[data-test=state]")!,
      ...(still ? [still] : []),
      ...shown,
      q(el, "[data-test=labour-count]")!,
      q(el, "[data-test=publish-week]")!,
    ];
    return { left, right };
  };
  const inOrder = (parts: Element[]) => {
    const lefts = parts.map((n) => box(n).left);
    for (let i = 1; i < lefts.length; i++) expect(lefts[i]).toBeGreaterThan(lefts[i - 1]!);
  };
  const oneRow = (parts: Element[]) => {
    const first = centre(parts[0]!);
    for (const n of parts) expect(Math.abs(centre(n) - first)).toBeLessThanOrEqual(1);
  };
  const changing = () => withWarnings().api;
  const ordinary = () =>
    withWarnings(async (w) => {
      const r = rotaWeek(w);
      r.version = { id: "draft", status: "draft", changedSincePublished: false };
      return r;
    }).api;
  async function barAt(width: number, api: StaffingApi) {
    await useViewport(width, 900);
    const el = await mount(api, `${width}px`);
    await vi.waitFor(() => expect(q(el, "[data-test=labour-count]")).toBeTruthy());
    await el.updateComplete;
    return el;
  }
  // The bar's one-row width depends on the fonts that draw it, and CI's are wider than macOS's.
  async function wordsOf(api: StaffingApi) {
    await useViewport(4000, 900);
    const el = await mount(api, "4000px");
    await vi.waitFor(() => expect(q(el, "[data-test=labour-count]")).toBeTruthy());
    await el.updateComplete;
    const bar = q(el, "[data-test=bar]")!;
    const gap = parseFloat(getComputedStyle(bar).columnGap);
    const words = box(q(el, "[name=by]")!).right - box(bar).left + gap + box(q(el, ".end")!).width;
    el.parentElement!.remove();
    return Math.ceil(words);
  }
  it("the bar holds the week, Show, then the state, the counts, the labour count and Publish, in that order, on one row when the view is wider than its words while the week is being changed", async () => {
    const room = 72;
    const el = await barAt((await wordsOf(changing())) + room, changing());
    const { left, right } = barParts(el);
    expect(right).toHaveLength(7);
    oneRow([...left, ...right]);
    inOrder([...left, ...right]);
    expect(box(right[0]!).left - box(q(el, "[name=by]")!).right).toBeGreaterThanOrEqual(room);
  });
  it("a week being changed in a view narrower than its words moves the whole right-hand group below the week and Show, right-aligned, in order, overlapping nothing", async () => {
    const el = await barAt((await wordsOf(changing())) - 64, changing());
    const { left, right } = barParts(el);
    oneRow(left);
    oneRow(right);
    inOrder(left);
    inOrder(right);
    const leftBottom = Math.max(...left.map((n) => box(n).bottom));
    for (const n of right) expect(box(n).top).toBeGreaterThanOrEqual(leftBottom);
    const all = [...left, ...right];
    for (const a of all)
      for (const b of all) {
        if (a === b) continue;
        const [p, r] = [box(a), box(b)];
        const overlap =
          p.left < r.right && r.left < p.right && p.top < r.bottom && r.top < p.bottom;
        expect(overlap).toBe(false);
      }
    const bar = box(q(el, "[data-test=bar]")!);
    expect(Math.abs(bar.right - box(right.at(-1)!).right)).toBeLessThanOrEqual(1);
    expect(box(right[0]!).left - bar.left).toBeGreaterThanOrEqual(64);
  });
  it("an ordinary draft with counts and a labour count fits on one row in a view wider than its words", async () => {
    const room = 64;
    const el = await barAt((await wordsOf(ordinary())) + room, ordinary());
    const { left, right } = barParts(el);
    expect(q(el, "[data-test=still-published]")).toBeNull();
    oneRow([...left, ...right]);
    inOrder([...left, ...right]);
    expect(box(right[0]!).left - box(q(el, "[name=by]")!).right).toBeGreaterThanOrEqual(room);
  });
  it("shows a newly late shift before publishing a week left open across the venue day change", async () => {
    const { api, request } = rotaApi(async (week) => allFilled(week), new LiveData());
    const original = request.getMockImplementation()!;
    let today = "2026-11-30";
    const late: RosterBreach = {
      kind: "short_notice",
      personId: "ana",
      businessDay: "2026-12-01",
      shiftId: "filled",
      days: 0,
      leastDays: 1,
      published: false,
      source: barProfile,
    };
    request.mockImplementation(async (...args) => {
      if (!args[0].includes("/roster/breaches?")) return original(...args);
      const rules = workRules();
      return {
        today,
        rules,
        clock: rules.clock,
        breaches: today === "2026-12-01" ? [late] : [],
      } as never;
    });
    const el = await mount(api);
    Object.assign(el, { today });
    const count = () => normal(q(el, "[data-test=labour-count]")!.textContent!);
    await vi.waitFor(() => expect(count()).toBe("No rules broken · All wishes kept"));
    today = "2026-12-01";
    Object.assign(el, { today });
    await vi.waitFor(() => expect(count()).toBe("⚠ 1 rule broken · All wishes kept"));
    q<HTMLElement>(el, "[data-test=publish-week]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "rota-publish-dialog")).toMatchObject({ open: true, breaches: [late] }),
    );
  });
  it("the labour count leads with a warning sign and is drawn in the danger colour", async () => {
    const el = await mount(withWarnings().api);
    await vi.waitFor(() => expect(q(el, "[data-test=labour-count]")).toBeTruthy());
    const labour = q(el, "[data-test=labour-count]")!;
    const sign = labour.firstElementChild!;
    expect(sign.nodeType).toBe(Node.ELEMENT_NODE);
    expect(sign.textContent).toBe("⚠");
    expect(sign.getAttribute("aria-hidden")).toBe("true");
    expect(normal(labour.textContent!)).toBe("⚠ 1 rule broken · All wishes kept");
    expect(q(el, ".visually-hidden[role=status][data-test=warning-status]")?.textContent).toBe(
      "1 rule broken, All wishes kept",
    );
    expect(getComputedStyle(labour).color).toBe(tokenColour("--wt-color-danger"));
    expect(getComputedStyle(labour.lastElementChild!).color).toBe(
      tokenColour("--wt-color-text-muted"),
    );
  });
  it("shows only staffing counts while nobody on the week has a contract", async () => {
    await useViewport(1280, 900);
    const el = await mount(rotaApi().api);
    await vi.waitFor(() => expect(counts(el)).toHaveLength(3));
    expect(q(el, "[data-test=labour-count]")).toBeNull();
    expect(normal(q(el, "[data-test=bar]")!.textContent!)).toContain(
      "1 unfilled · 1 partly uncovered · 1 not needed",
    );
  });
  it("keeps Publish disabled until there is a shift in an unpublished week", async () => {
    for (const version of [null, { id: "draft", status: "draft", changedSincePublished: false }]) {
      const client = withWarnings(async (w) => {
        const r = noShifts(w);
        r.version = version as RotaWeek["version"];
        if (!version) r.days[4]!.areas[0]!.match.slots = rotaWeek(w).days[4]!.areas[0]!.match.slots;
        return r;
      });
      const el = await mount(
        client.api,
        "1280px",
        {},
        version ? "[data-test=unpainted]" : "rota-by-role",
      );
      await vi.waitFor(() =>
        expect(client.request.mock.calls.map(([path]) => path)).toContain(
          "/management-api/roster/breaches?period=2026-11-30",
        ),
      );
      await new Promise((resolve) => setTimeout(resolve));
      await el.updateComplete;
      expect(q(el, "[data-test=labour-count]")).toBeNull();
      const publish = q<Button>(el, "[data-test=bar] [data-test=publish-week]")!;
      expect(publish.variant).toBe("secondary");
      expect(publish.disabled).toBe(true);
    }
    const el = await mount(withWarnings().api);
    const publish = q<Button>(el, "[data-test=bar] [data-test=publish-week]")!;
    await vi.waitFor(() => expect(q(el, "[data-test=labour-count]")).toBeTruthy());
    await el.updateComplete;
    expect(publish.variant).toBe("primary");
    expect(publish.disabled).toBe(false);
  });
  it("a week being changed says staff still see the published week, before the counts, and offers Publish changes", async () => {
    await useViewport(1280, 900);
    const el = await mount(withWarnings().api);
    await vi.waitFor(() => expect(q(el, "[data-test=labour-count]")).toBeTruthy());
    const still = q(el, "[data-test=bar] [data-test=still-published]")!;
    expect(normal(still.textContent!)).toBe("Staff still see the published week");
    expect(box(still).left).toBeGreaterThan(box(q(el, "[data-test=state]")!).left);
    expect(box(still).left).toBeLessThan(box(counts(el)[0]!).left);
    expect(normal(q(el, "[data-test=publish-week]")!.textContent!)).toBe("Publish changes");

    const unchanged = await mount(
      withWarnings(async (w) => {
        const r = rotaWeek(w);
        r.version = { id: "draft", status: "draft", changedSincePublished: false };
        return r;
      }).api,
    );
    await vi.waitFor(() => expect(q(unchanged, "[data-test=labour-count]")).toBeTruthy());
    expect(q(unchanged, "[data-test=still-published]")).toBeNull();
    expect(unchanged.shadowRoot!.textContent).not.toContain("Staff still see the published week");
    expect(normal(q(unchanged, "[data-test=publish-week]")!.textContent!)).toBe("Publish week");
  });
  it("a published week shows Published in the success colour, its summary and Change this week", async () => {
    const el = await mount(
      withWarnings(async (w) => {
        const r = allFilled(w);
        r.version = { id: "pub", status: "published", changedSincePublished: false };
        return r;
      }).api,
    );
    const state = q<HTMLElement & { tone?: string }>(el, "[data-test=state]")!;
    expect(normal(state.textContent!)).toBe("Published");
    expect([state.localName, state.tone]).toEqual(["wt-lozenge", "success"]);
    const summary = q(el, "[data-test=attention] [data-test=summary]")!;
    expect(normal(summary.textContent!)).toBe("All slots filled");
    expect(getComputedStyle(summary).color).toBe(tokenColour("--wt-color-success"));
    const change = q<Button>(el, "[data-test=bar] [data-test=change-week]")!;
    expect(change.variant).toBe("secondary");
    expect(q(el, "[data-test=publish-week]")).toBeNull();
  });
  it("draws Draft as the state with no version yet", async () => {
    const el = await mount(
      rotaApi(async (w) => {
        const r = rotaWeek(w);
        r.version = null;
        return r;
      }).api,
    );
    const state = q<HTMLElement & { tone?: string }>(el, "[data-test=state]")!;
    expect(normal(state.textContent!)).toBe("Draft");
    expect([state.localName, state.tone]).toEqual(["wt-lozenge", "neutral"]);
  });
  it("zero counts are left out; with none it reads All slots filled", async () => {
    const some = await mount(rotaApi(async (w) => allFilled(w, true)).api);
    expect(counts(some).map((b) => normal(b.textContent!))).toEqual(["1 not needed"]);
    expect(normal(q(some, "[data-test=attention]")!.textContent!)).toBe("1 not needed");
    expect(getComputedStyle(counts(some)[0]!).color).toBe(tokenColour("--wt-color-warning"));
    const none = await mount(rotaApi(async (w) => allFilled(w)).api);
    expect(counts(none)).toEqual([]);
    expect(normal(q(none, "[data-test=attention]")!.textContent!)).toBe("All slots filled");
  });
  it("says no shifts yet for Everyone with nothing in the week, and nothing to fill for an area with no slot", async () => {
    const empty = async (w: string) => noShifts(w);
    const everyone = await mount(
      rotaApi(empty).api,
      "1280px",
      { area: "everyone" },
      "rota-by-person",
    );
    expect(normal(q(everyone, "[data-test=attention]")!.textContent!)).toBe("No shifts yet");
    const kitchen = await mount(rotaApi(empty).api, "1280px", {}, "[data-test=unpainted]");
    expect(normal(q(kitchen, "[data-test=attention]")!.textContent!)).toBe("Nothing to fill");
  });
  it("a week whose only shift is carried in from the previous week reads No shifts yet and keeps Publish quiet", async () => {
    const carried = async (w: string) => {
      const r = noShifts(w);
      const prior = rotaWeek(w).shifts.find((x) => x.shiftId === "unlinked")!;
      r.shifts = [prior];
      r.days[0]!.notInSlot = [{ shiftId: "unlinked", outsideWeek: true }];
      return r;
    };
    const el = await mount(
      withWarnings(carried).api,
      "1280px",
      { area: "everyone" },
      "rota-by-person",
    );
    await vi.waitFor(() => expect(q(el, "[data-test=labour-count]")).toBeTruthy());
    expect(normal(q(el, "[data-test=attention]")!.textContent!)).toBe("No shifts yet");
    const publish = q<Button>(el, "[data-test=publish-week]")!;
    expect(publish.variant).toBe("secondary");
    expect(publish.disabled).toBe(true);
  });
  it("the counts are not a live region; their words are announced from a hidden status", async () => {
    const el = await mount();
    expect(q(el, "[data-test=attention]")!.hasAttribute("role")).toBe(false);
    const status = q(el, "[data-test=attention-status]")!;
    expect(status.getAttribute("role")).toBe("status");
    expect(normal(status.textContent!)).toBe("1 unfilled · 1 partly uncovered · 1 not needed");
    expect(box(status).width).toBeLessThanOrEqual(1);
    const filled = await mount(rotaApi(async (w) => allFilled(w)).api);
    expect(normal(q(filled, "[data-test=attention-status]")!.textContent!)).toBe(
      "All slots filled",
    );
  });
  it("keeps Change this week focused while waiting for the draft", async () => {
    const read = rotaWeek();
    read.version = { id: "pub", status: "published", changedSincePublished: false };
    const { api } = rotaApi(async () => read);
    const el = await mount(api);
    vi.spyOn(api, "changeRotaWeek").mockReturnValueOnce(new Promise(() => undefined));
    const change = q<Button>(el, "[data-test=change-week]")!;
    change.focus();
    change.click();
    await el.updateComplete;
    expect(change.loading).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(change);
  });
  it("the open-swaps notice sits under the bar", async () => {
    await useViewport(1280, 900);
    let changed = false;
    const el = await mount(
      withWarnings(async (w) => {
        const r = rotaWeek(w);
        r.version = changed
          ? { id: "draft", status: "draft", changedSincePublished: true }
          : { id: "pub", status: "published", changedSincePublished: false };
        return r;
      }).api,
    );
    await vi.waitFor(() => expect(q(el, "[data-test=change-week]")).toBeTruthy());
    changed = true;
    q(el, "[data-test=change-week]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=swap-notice]")).toBeTruthy());
    await vi.waitFor(() => expect(q(el, "[data-test=publish-week]")).toBeTruthy());
    expect(box(q(el, "[data-test=swap-notice]")!).top).toBeGreaterThanOrEqual(
      box(q(el, "[data-test=bar]")!).bottom,
    );
  });
  it("a ' · ' in the bar sits on the line of the words after it, at every width, in English and Spanish", async () => {
    await useViewport(1280, 900);
    const el = await mount(withWarnings(undefined, workRules(undefined, {})).api);
    await vi.waitFor(() => expect(counts(el)).toHaveLength(3));
    const frame = frames[0]!;
    const charBox = (node: Text, at: number) => {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      return range.getBoundingClientRect();
    };
    const stranded: string[] = [];
    for (const language of ["en", "es"]) {
      setLocale(language);
      el.requestUpdate();
      for (let width = 300; width <= 1200; width += 20) {
        frame.style.width = `${width}px`;
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        await el.updateComplete;
        const walker = document.createTreeWalker(q(el, "[data-test=bar]")!, NodeFilter.SHOW_TEXT);
        const texts: Text[] = [];
        while (walker.nextNode()) texts.push(walker.currentNode as Text);
        texts.forEach((node, i) => {
          const at = node.data.indexOf("·");
          if (at < 0) return;
          const after = texts.slice(i + 1).find((n) => n.data.trim() !== "")!;
          const dot = charBox(node, at);
          const word = charBox(after, after.data.search(/\S/));
          if (Math.abs(dot.top + dot.height / 2 - (word.top + word.height / 2)) > 2)
            stranded.push(`${language} ${width}px before "${after.data.trim()}"`);
        });
      }
    }
    expect(stranded).toEqual([]);
  }, 60_000);
});

describe("the Rota's week title", () => {
  type Linked = View & { canOpenStaffing: boolean };
  const months = (el: View) => [
    ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-test=week] button"),
  ];
  it("the title is the week's range", async () => {
    const el = await mount();
    expect(title(el)).toBe("30 Nov – 6 Dec 2026");
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(title(el)).toBe("30 nov – 6 dic 2026");
  });
  it("the title keeps one width across weeks", async () => {
    await useViewport(1280, 900);
    const el = await mount();
    const width = () => box(q(el, ".fixed-title")!).width;
    await el.updateComplete;
    const first = width();
    el.week = "2026-12-28";
    await vi.waitFor(() => {
      expect(title(el)).toBe("28 Dec 2026 – 3 Jan 2027");
      expect(q(el, "rota-by-role")).toBeTruthy();
    });
    await el.updateComplete;
    expect(first).toBeGreaterThan(0);
    expect(Math.abs(width() - first)).toBeLessThanOrEqual(0.5);
  });
  it("draws no title and asks for nothing before it is given a week", async () => {
    const { api, request } = rotaApi();
    const f = document.createElement("div");
    document.body.append(f);
    frames.push(f);
    applyTokens(f);
    const el = document.createElement("staffing-rota") as View;
    el.api = api;
    el.params = {};
    el.open = vi.fn();
    f.append(el);
    await el.updateComplete;
    expect(normal(q(el, "[data-test=week]")!.textContent!)).toBe("");
    expect(request).not.toHaveBeenCalled();
  });
  it("keeps a cross-month title as plain text when Month is available", async () => {
    const el = (await mount()) as Linked;
    el.canOpenStaffing = true;
    await el.updateComplete;
    expect(months(el)).toHaveLength(0);
    expect(title(el)).toBe("30 Nov – 6 Dec 2026");
  });
});

describe("the Rota's slot picker beside its slot", () => {
  type Popup = HTMLElementTagNameMap["rota-popup"];
  type Picker = LitElement & { pickedSlot: { key: string } };
  const popupBox = (el: View) =>
    q<Popup>(el, "rota-popup")!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  const slotIn = (el: View, key: string) =>
    area(el).shadowRoot!.querySelector<HTMLElement>(`[data-slot=${key}]`)!;
  async function opened(el: View) {
    await vi.waitFor(() =>
      expect(
        q<Picker>(el, "slot-picker")?.shadowRoot?.querySelector("[data-person=marc]"),
      ).toBeTruthy(),
    );
    await vi.waitFor(() => expect(popupBox(el).matches(":popover-open")).toBe(true));
    return q<Picker>(el, "slot-picker")!;
  }
  function beside(el: View, slot: HTMLElement) {
    const s = box(slot),
      p = box(popupBox(el));
    expect(Math.abs(p.top - s.top)).toBeLessThanOrEqual(1);
    expect(near(p.left, s.right + 4) || near(p.right, s.left - 4)).toBe(true);
    expect(p.left >= s.right - 1 || p.right <= s.left + 1).toBe(true);
  }
  it("the picker opens beside the slot that was clicked, not in a side panel, and the grid takes the full width", async () => {
    await useViewport(1280, 900);
    const el = await mount();
    const slot = slotIn(el, "empty");
    await userEvent.click(slot);
    await opened(el);
    expect(q(el, "rota-popup > slot-picker")).toBeTruthy();
    beside(el, slot);
    expect(q(el, "aside")).toBeNull();
    const scroller = area(el).shadowRoot!.querySelector("[data-test=grid-scroll]")!;
    expect(Math.abs(box(scroller).width - box(el).width)).toBeLessThanOrEqual(1);
  });
  it("the picker moves with its slot when the grid scrolls, and closes once the slot leaves the window", async () => {
    await useViewport(1280, 900);
    onTestFinished(() => scrollTo(0, 0));
    const el = await mount(undefined, "700px");
    const scroller = area(el).shadowRoot!.querySelector<HTMLElement>("[data-test=grid-scroll]")!;
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    const slot = slotIn(el, "empty");
    await userEvent.click(slot);
    await opened(el);
    beside(el, slot);
    const before = box(slot).left;
    scroller.scrollLeft = 40;
    await vi.waitFor(() => {
      expect(box(slot).left).toBeLessThan(before - 1);
      beside(el, slot);
    });
    const spacer = document.createElement("div");
    spacer.style.height = "3000px";
    frames[0]!.append(spacer);
    scrollTo(0, scrollY + box(slot).bottom + 10);
    await vi.waitFor(() => expect(q(el, "slot-picker")).toBeNull());
    expect(popupBox(el).matches(":popover-open")).toBe(false);
  });
  it("clicking a second slot while a picker is open opens the second slot's picker", async () => {
    await useViewport(1280, 900);
    const el = await mount(
      rotaApi(async (week) => {
        const read = rotaWeek(week);
        const empty = read.days[4]!.areas[0]!.match.slots[0]!;
        read.days[3]!.areas[0]!.match.slots.push({
          slot: { ...empty.slot, key: "empty2", businessDay: "2026-12-03" },
          status: { kind: "unfilled" },
        });
        return read;
      }).api,
    );
    await userEvent.click(slotIn(el, "empty"));
    await opened(el);
    await userEvent.click(slotIn(el, "empty2"));
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    expect(q<Picker>(el, "slot-picker")?.pickedSlot.key).toBe("empty2");
    expect(popupBox(el).matches(":popover-open")).toBe(true);
    beside(el, slotIn(el, "empty2"));
  });
  it("a close from the earlier popup that arrives after a new pick leaves the new pick open", async () => {
    await useViewport(1280, 900);
    const el = await mount(
      rotaApi(async (week) => {
        const read = rotaWeek(week);
        const empty = read.days[4]!.areas[0]!.match.slots[0]!;
        read.days[3]!.areas[0]!.match.slots.push({
          slot: { ...empty.slot, key: "empty2", businessDay: "2026-12-03" },
          status: { kind: "unfilled" },
        });
        return read;
      }).api,
    );
    await userEvent.click(slotIn(el, "empty"));
    await opened(el);
    const lateClose = () =>
      q(el, "rota-popup")!.dispatchEvent(
        new CustomEvent("rota-popup-close", { detail: {}, bubbles: true, composed: true }),
      );
    slotIn(el, "empty2").click();
    lateClose();
    // A popup's close is delivered in a later task than the click that made the new pick.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(popupBox(el).matches(":popover-open")).toBe(true);
    lateClose();
    await el.updateComplete;
    await new Promise(requestAnimationFrame);
    expect(q<Picker>(el, "slot-picker")?.pickedSlot.key).toBe("empty2");
    expect(popupBox(el).matches(":popover-open")).toBe(true);
    beside(el, slotIn(el, "empty2"));
  });
  it("a fill refused after the picker was dismissed shows under the bar", async () => {
    await useViewport(1280, 900);
    const client = rotaApi();
    const original = client.request.getMockImplementation()!;
    let refuse!: (e: unknown) => void;
    client.request.mockImplementation((async (path: string, method: string, body: unknown) => {
      if (method === "POST" && path.endsWith("/rota/shifts"))
        return new Promise((_, reject) => (refuse = reject));
      return original(path, method, body);
    }) as unknown as typeof original);
    const el = await mount(client.api);
    const top = box(slotIn(el, "empty")).top;
    await userEvent.click(slotIn(el, "empty"));
    const picker = await opened(el);
    picker.shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!.click();
    await vi.waitFor(() => expect(refuse).toBeTypeOf("function"));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(q(el, "slot-picker")).toBeNull());
    refuse({ code: "connection.failed" });
    await vi.waitFor(() => expect(q(el, "[role=alert]")).toBeTruthy());
    const alert = el.shadowRoot!.querySelector("wt-banner")!;
    expect(box(slotIn(el, "empty")).top).toBe(top);
    expect(alert.message).toContain("Could not fill the slot");
    expect(box(alert).top).toBeGreaterThanOrEqual(box(q(el, "[data-test=bar]")!).bottom);
    await vi.waitFor(() =>
      expect(area(el).shadowRoot!.activeElement?.getAttribute("data-slot")).toBe("empty"),
    );
    expect(document.activeElement).not.toBe(document.body);
    alert.dispatchEvent(new CustomEvent("wt-close"));
    await el.updateComplete;
    expect(q(el, "wt-banner")).toBeNull();
    expect(box(slotIn(el, "empty")).top).toBe(top);
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=bar]"));
  });
  it("the picker stays inside the window when Everyone lengthens it", async () => {
    await useViewport(1280, 900);
    const el = await mount(
      rotaApi(async (week) => {
        const read = rotaWeek(week);
        for (let n = 0; n < 20; n++)
          read.people.push({
            personId: `extra${n}`,
            name: `Extra ${n}`,
            staffRoleIds: [],
            plannedMinutes: 0,
            contractedMinutes: null,
          });
        return read;
      }).api,
    );
    frames[0]!.style.paddingTop = "350px";
    await userEvent.click(slotIn(el, "empty"));
    const picker = await opened(el);
    await new Promise(requestAnimationFrame);
    expect(box(popupBox(el)).bottom).toBeLessThanOrEqual(900 - 8 + 0.5);
    await userEvent.click(
      picker.shadowRoot!.querySelector<HTMLElement>("[data-test=show-everyone]")!,
    );
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelector("[data-person=extra19]")).toBeTruthy(),
    );
    await expect.poll(() => box(popupBox(el)).bottom).toBeLessThanOrEqual(900 - 8 + 0.5);
    expect(box(popupBox(el)).top).toBeGreaterThanOrEqual(8 - 0.5);
    expect(popupBox(el).matches(":popover-open")).toBe(true);
  });
  it("a fill refused while a click outside is dismissing the picker still shows under the bar, until the next pick", async () => {
    await useViewport(1280, 900);
    const client = rotaApi();
    let refuse!: (e: unknown) => void;
    client.api.addRotaShift = vi.fn(() => new Promise<never>((_, reject) => (refuse = reject)));
    const el = await mount(client.api);
    await userEvent.click(slotIn(el, "empty"));
    const picker = await opened(el);
    picker.shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!.click();
    await vi.waitFor(() => expect(refuse).toBeTypeOf("function"));
    // The refusal settles after the dismissal has begun and before its close event is delivered.
    popupBox(el).addEventListener("beforetoggle", (event) => {
      if ((event as ToggleEvent).newState === "closed") refuse({ code: "connection.failed" });
    });
    const outside = document.createElement("button");
    outside.textContent = "Outside";
    outside.style.cssText = "position: fixed; top: 0; left: 0";
    frames[0]!.append(outside);
    await userEvent.click(outside);
    await vi.waitFor(() => expect(q(el, "slot-picker")).toBeNull());
    await el.updateComplete;
    await new Promise(requestAnimationFrame);
    expect(el.shadowRoot!.querySelector("wt-banner")?.message).toContain("Could not fill the slot");
    await userEvent.click(slotIn(el, "empty"));
    await opened(el);
    expect(q(el, "wt-banner")).toBeNull();
    expect(q<Picker>(el, "slot-picker")!.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });
  it("a picker stays beside its slot through a fill and its refusal, and Escape then returns to the slot", async () => {
    await useViewport(1280, 900);
    onTestFinished(() => scrollTo(0, 0));
    const client = rotaApi();
    const original = client.request.getMockImplementation()!;
    let refuse!: (e: unknown) => void;
    client.request.mockImplementation((async (path: string, method: string, body: unknown) => {
      if (method === "POST" && path.endsWith("/rota/shifts"))
        return new Promise((_, reject) => (refuse = reject));
      return original(path, method, body);
    }) as unknown as typeof original);
    const el = await mount(client.api, "700px");
    const scroller = area(el).shadowRoot!.querySelector<HTMLElement>("[data-test=grid-scroll]")!;
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    const first = slotIn(el, "empty");
    await userEvent.click(first);
    const picker = await opened(el);
    picker.shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!.click();
    await vi.waitFor(() => expect(refuse).toBeTypeOf("function"));
    await vi.waitFor(() => expect(area(el).inert).toBe(true));
    expect(slotIn(el, "empty")).toBe(first);
    expect(first.textContent).toContain("Fill");
    expect(area(el).shadowRoot!.querySelector(".add")).toBeTruthy();
    const during = box(slotIn(el, "empty")).left;
    scroller.scrollLeft = 40;
    await vi.waitFor(() => {
      expect(box(slotIn(el, "empty")).left).toBeLessThan(during - 1);
      beside(el, slotIn(el, "empty"));
    });
    refuse({ code: "connection.failed" });
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
        "Could not fill the slot",
      ),
    );
    await vi.waitFor(() => expect(area(el).inert).toBe(false));
    expect(slotIn(el, "empty").localName).toBe("button");
    const after = box(slotIn(el, "empty")).left;
    scroller.scrollLeft = 80;
    await vi.waitFor(() => {
      expect(box(slotIn(el, "empty")).left).toBeLessThan(after - 1);
      beside(el, slotIn(el, "empty"));
    });
    expect(q(el, "slot-picker")).toBe(picker);
    expect(picker.shadowRoot!.querySelector("[role=alert]")!.textContent).toContain(
      "Could not fill the slot",
    );
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(q(el, "slot-picker")).toBeNull());
    expect(area(el).shadowRoot!.activeElement).toBe(slotIn(el, "empty"));
    expect(document.activeElement).not.toBe(document.body);
  });
  it("a screen reader hears the slot's heading once: the picker repeats it for the eye only", async () => {
    await useViewport(1280, 900);
    const el = await mount();
    await userEvent.click(slotIn(el, "empty"));
    const picker = await opened(el);
    const headings = "h1, h2, h3, h4, h5, h6, [role=heading]";
    const popup = q(el, "rota-popup")!;
    expect(
      [...popup.shadowRoot!.querySelectorAll(headings)].map((h) => normal(h.textContent!)),
    ).toEqual(["Fri 4 Dec · Sous chef · 09:00–17:00"]);
    expect(picker.shadowRoot!.querySelector(headings)).toBeNull();
    expect(picker.shadowRoot!.querySelector("[aria-labelledby]")).toBeNull();
    const title = picker.shadowRoot!.querySelector<HTMLElement>("[data-test=picker-title]")!;
    expect(normal(title.textContent!)).toBe("Fri 4 Dec · Sous chef · 09:00–17:00");
    expect(title.getAttribute("aria-hidden")).toBe("true");
    expect(box(title).width).toBeGreaterThan(0);
    expect(box(title).height).toBeGreaterThan(0);
  });
});

/** A second unfilled slot, on Tuesday in the Head chef row, beside the fixture's Friday one. */
function twoUnfilled(published = false) {
  return rotaApi(async (w) => {
    const r = rotaWeek(w);
    const empty = r.days[4]!.areas[0]!.match.slots[0]!;
    r.days[1]!.areas[0]!.match.slots.push({
      slot: { ...empty.slot, key: "tue", businessDay: r.days[1]!.businessDay, staffRoleId: "head" },
      status: { kind: "unfilled" },
    });
    if (published) r.version = { id: "pub", status: "published", changedSincePublished: false };
    return r;
  }).api;
}
const countButton = (el: View, kind: string) =>
  q<HTMLButtonElement>(el, `[data-test=attention] .count[data-kind=${kind}]`)!;
const dayHead = (root: ShadowRoot, day: string) =>
  root.querySelector<HTMLElement>(`th[data-day-head="${day}"]`)!;

describe("the Rota's count buttons and day headers", () => {
  it("shows a counted shift clear of the pinned first column", async () => {
    await useViewport(640, 800);
    const el = await mount(undefined, "600px");
    const root = area(el).shadowRoot!;
    root.querySelector(".scroll")!.scrollLeft = 300;
    await userEvent.click(countButton(el, "partly"));
    const card = root.querySelector("[data-slot=part]")!;
    expect(card.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      root.querySelector("th")!.getBoundingClientRect().right + 4,
    );
  });

  it("shows a counted shift above the pinned Publish bar", async () => {
    await useViewport(390, 700);
    const el = await mount(undefined, "358px", { area: "everyone" });
    await userEvent.click(countButton(el, "over"));
    const card = q(el, "rota-day")!.shadowRoot!.querySelector("[data-shift=over]")!;
    expect(card.getBoundingClientRect().bottom + 4).toBeLessThanOrEqual(
      q(el, "[data-test=foot]")!.getBoundingClientRect().top,
    );
  });

  it("a mouse click outlines the shift until another click", async () => {
    const el = await mount();
    const card = area(el).shadowRoot!.querySelector<HTMLElement>("[data-shift=over]")!;
    await userEvent.click(countButton(el, "over"));
    expect(getComputedStyle(card).outlineStyle).toBe("solid");
    expect(getComputedStyle(card).outlineWidth).toBe("2px");
    await userEvent.click(countButton(el, "partly"));
    expect(getComputedStyle(card).outlineStyle).toBe("none");
    expect(
      getComputedStyle(area(el).shadowRoot!.querySelector("[data-slot=part]")!).outlineStyle,
    ).toBe("solid");
  });

  it("each count button focuses the next such slot, wrapping", async () => {
    const el = await mount(twoUnfilled());
    const r = area(el).shadowRoot!;
    for (const key of ["tue", "empty", "tue"]) {
      countButton(el, "unfilled").click();
      await vi.waitFor(() => expect(r.activeElement).toBe(r.querySelector(`[data-slot=${key}]`)));
    }
    countButton(el, "partly").click();
    await vi.waitFor(() => expect(r.activeElement).toBe(r.querySelector("[data-slot=part]")));
    expect((r.activeElement as HTMLElement).tabIndex).toBe(0);
    countButton(el, "over").click();
    await vi.waitFor(() => expect(r.activeElement).toBe(r.querySelector("[data-shift=over]")));
    countButton(el, "unfilled").click();
    await vi.waitFor(() => expect(r.activeElement).toBe(r.querySelector("[data-slot=empty]")));
  });
  it("in a published week a count focuses a card that is not a button", async () => {
    const el = await mount(twoUnfilled(true));
    const r = area(el).shadowRoot!;
    countButton(el, "unfilled").click();
    const card = r.querySelector<HTMLElement>("[data-slot=tue]")!;
    expect(card.localName).toBe("div");
    await vi.waitFor(() => expect(r.activeElement).toBe(card));
    expect(card.getAttribute("tabindex")).toBe("-1");
    countButton(el, "over").click();
    const over = r.querySelector<HTMLElement>("[data-shift=over]")!;
    await vi.waitFor(() => expect(r.activeElement).toBe(over));
    expect(over.getAttribute("tabindex")).toBe("-1");
  });
  it("in Everyone a count whose only target belongs to someone no longer listed leaves focus on the count", async () => {
    const { api } = rotaApi(async (w) => {
      const r = rotaWeek(w);
      r.people = r.people.filter((p) => p.personId !== "laia");
      return r;
    });
    const el = await mount(api, "1280px", { area: "everyone" }, "rota-by-person");
    const r = await everyone(el);
    expect(r.querySelector("[data-shift=over]")).toBeNull();
    const over = countButton(el, "over");
    over.focus();
    over.click();
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(over);
    expect(r.activeElement).toBeNull();
  });
  it("in Everyone the unfilled count steps to the next day header that says it has unfilled slots", async () => {
    const el = await mount(twoUnfilled(), "1280px", { area: "everyone" }, "rota-by-person");
    const r = await everyone(el);
    for (const day of ["2026-12-01", "2026-12-04", "2026-12-01"]) {
      await userEvent.click(countButton(el, "unfilled"));
      await vi.waitFor(() => expect(r.activeElement).toBe(dayHead(r, day)));
      expect(getComputedStyle(dayHead(r, day)).outlineStyle).toBe("solid");
      const style = getComputedStyle(dayHead(r, day));
      expect(parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth)).toBeLessThanOrEqual(
        0,
      );
      expect(r.activeElement!.textContent).toContain("unfilled");
      expect(r.activeElement!.getAttribute("tabindex")).toBe("-1");
    }
    countButton(el, "over").click();
    await vi.waitFor(() => expect(r.activeElement).toBe(r.querySelector("[data-shift=over]")));
    countButton(el, "partly").click();
    await vi.waitFor(() => expect(r.activeElement).toBe(r.querySelector("[data-shift=part]")));
    expect(el.open).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("rota-by-person")).toBeTruthy();
  });
  it("a day header names its attention and a closed day reads Closed once", async () => {
    const el = await mount();
    const r = area(el).shadowRoot!;
    expect(normal(dayHead(r, "2026-12-04").textContent!)).toContain("1 unfilled");
    expect(normal(dayHead(r, "2026-12-01").textContent!)).toContain("1 partly uncovered");
    expect(normal(dayHead(r, "2026-12-03").textContent!)).toContain("1 not needed");
    expect(normal(dayHead(r, "2026-12-02").textContent!)).toBe("Wed 2");
    expect(normal(dayHead(r, "2026-11-30").textContent!)).toContain("Closed");
    expect([...r.querySelectorAll("td")].filter((c) => c.textContent!.includes("Closed"))).toEqual(
      [],
    );
    expect(normal(r.textContent!).match(/Closed/g)).toHaveLength(1);
  });
  it("a day header joins several counts with a dot", async () => {
    const el = await mount(twoUnfilled());
    expect(normal(dayHead(area(el).shadowRoot!, "2026-12-01").textContent!)).toContain(
      "1 unfilled · 1 partly uncovered",
    );
  });
});

describe("the Rota's empty weeks", () => {
  type Staffing = View & { canWriteStaffing: boolean; canOpenStaffing: boolean };
  it.each([false, true])(
    "keeps the planned role when its only places fall on a closed day (draft %s)",
    async (draft) => {
      const read = noShifts();
      if (!draft) read.version = null;
      const day = read.days[4]!;
      day.specialDay = { id: "fest", name: "Festival" };
      day.closedAllDay = true;
      day.hasHours = false;
      day.areas[0]!.match.closedRoleIds = ["sous"];
      const el = await mount(
        rotaApi(async () => read).api,
        "1280px",
        {},
        "rota-by-role, [data-test=unpainted], [data-test=rota-setup-steps]",
      );
      expect(q(el, "[data-test=rota-setup-steps]")).toBeNull();
      expect(q(el, "[data-test=unpainted]")).toBeNull();
      expect(text(el)).toContain("Sous chef");
      expect(text(el)).toContain("Festival");
      expect(area(el).shadowRoot!.querySelector(".add")).toBeTruthy();
      area(el).shadowRoot!.querySelector<HTMLElement>(".add")!.click();
      await el.updateComplete;
      expect(q(el, "rota-shift-dialog")).toMatchObject({ area: "station:kitchen" });
      expect(normal(q(el, "[data-test=attention]")!.textContent!)).toBe("Nothing to fill");
    },
  );
  const unpainted = (change: (r: RotaWeek) => void = () => undefined) =>
    rotaApi(async (w) => {
      const r = noShifts(w);
      change(r);
      return r;
    }).api;
  async function mountUnpainted(
    client: StaffingApi,
    access: { canOpenStaffing?: boolean; canWriteStaffing?: boolean } = {},
    grid = "[data-test=unpainted]",
  ) {
    const el = (await mount(client, "1280px", {}, grid)) as Staffing;
    el.canOpenStaffing = access.canOpenStaffing ?? true;
    el.canWriteStaffing = access.canWriteStaffing ?? true;
    await el.updateComplete;
    return el;
  }
  const message = (el: View) => q(el, "[data-test=unpainted]")!;
  const paint = (el: View) => q<Button>(el, "[data-test=unpainted] [data-test=paint]");
  it("an area with no paint this week says why and offers its season's painter and Everyone", async () => {
    const el = await mountUnpainted(unpainted());
    expect(normal(message(el).querySelector("h3")!.textContent!)).toBe(
      "No staffing is painted for Kitchen this week",
    );
    expect(normal(message(el).querySelector("p")!.textContent!)).toBe(
      "Slots come from the staffing you paint: who Kitchen needs, and when. Paint Winter's standard week once and every week of the season gets its slots. You can still add shifts in Everyone.",
    );
    expect(q(el, "rota-by-role")).toBeNull();
    const button = paint(el)!;
    expect(normal(button.textContent!)).toBe("Paint Winter's standard week");
    expect(button.variant).toBe("primary");
    expect(button.hasAttribute("data-own-click")).toBe(true);
    expect(button.shadowRoot!.querySelector("a")?.pathname).toBe(
      "/rota/view/month/month/2026-11/area/station%3Akitchen/painter/season/season/winter",
    );
    button.click();
    expect(el.open).toHaveBeenCalledWith("staffing", {
      month: "2026-11",
      area: "station:kitchen",
      painter: "season",
      season: "winter",
    });
    const everyoneButton = q<Button>(el, "[data-test=unpainted] [data-test=show-everyone]")!;
    expect(normal(everyoneButton.textContent!)).toBe("Everyone");
    expect(everyoneButton.variant).toBe("secondary");
    expect(everyoneButton.nextElementSibling).toBe(button);
    everyoneButton.click();
    expect(el.open).toHaveBeenLastCalledWith("rota", {
      week: "2026-11-30",
      area: "everyone",
      by: "person",
    });
    expect(normal(q(el, "[data-test=attention]")!.textContent!)).toBe("Nothing to fill");
    const publish = q<Button>(el, "[data-test=publish-week]")!;
    expect(publish.variant).toBe("secondary");
    expect(publish.disabled).toBe(true);
  });
  it("an area with no paint this week points to Everyone in Spanish too", async () => {
    const el = await mountUnpainted(unpainted());
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(show(el).options[0]?.label).toBe("Todo el equipo");
    expect(normal(message(el).querySelector("p")!.textContent!)).toMatch(
      /\. Puedes seguir añadiendo \S+ en Todo el equipo\.$/,
    );
  });
  it("an area with no paint this week: shifts it already has show beneath, marked not needed", async () => {
    const client = unpainted((r) => {
      r.shifts = rotaWeek(r.week).shifts.filter((s) => s.shiftId === "over");
      r.days[3]!.areas[0]!.match.over = ["over"];
    });
    const el = await mountUnpainted(client, {}, "rota-by-role");
    expect(message(el)).toBeTruthy();
    const r = area(el).shadowRoot!;
    await area(el).updateComplete;
    expect([...r.querySelectorAll("th[scope=row]")].map((n) => n.textContent!.trim())).toEqual([
      "Sous chef",
    ]);
    expect(normal(r.querySelector("[data-shift=over]")!.textContent!)).toContain("not needed");
    expect(
      message(el).compareDocumentPosition(area(el)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
  it("an area with no paint this week keeps a carried-in shift's Not in a slot row beneath", async () => {
    const client = unpainted((r) => {
      r.shifts = rotaWeek(r.week).shifts.filter((s) => s.shiftId === "unlinked");
      r.days[0]!.notInSlot = [{ shiftId: "unlinked", outsideWeek: true }];
    });
    const el = await mountUnpainted(client, {}, "rota-by-role");
    expect(message(el)).toBeTruthy();
    await area(el).updateComplete;
    expect(
      [...area(el).shadowRoot!.querySelectorAll("th[scope=row]")].map((n) => n.textContent!.trim()),
    ).toEqual(["Not in a slot"]);
  });
  it("an area with no paint this week: a week of special days offers the special day's editor", async () => {
    const client = unpainted((r) =>
      r.days.forEach((d) => {
        d.specialDay = { id: "nadal", name: "Nadal" };
      }),
    );
    const el = await mountUnpainted(client);
    expect(normal(message(el).querySelector("p")!.textContent!)).toBe(
      "Slots come from the staffing you paint: who Kitchen needs, and when. You can still add shifts in Everyone.",
    );
    const button = paint(el)!;
    expect(normal(button.textContent!)).toBe("Edit Nadal staffing");
    expect(button.variant).toBe("primary");
    button.click();
    expect(el.open).toHaveBeenCalledWith("staffing", {
      month: "2026-11",
      area: "station:kitchen",
      painter: "special-day",
      "special-day": "nadal",
    });
    el.canWriteStaffing = false;
    await el.updateComplete;
    expect(normal(paint(el)!.textContent!)).toBe("Show Nadal staffing");
  });
  it("on a phone an unpainted area offers the shown day's painter: a special day's editor, else the season's", async () => {
    await useViewport(390, 844);
    const client = unpainted((r) => {
      r.days[2]!.specialDay = { id: "nadal", name: "Nadal" };
    });
    const el = (await mount(client, "390px", {}, "[data-test=unpainted]")) as Staffing;
    el.canOpenStaffing = true;
    el.canWriteStaffing = true;
    await el.updateComplete;
    const days = () => [
      ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-test=strip] button"),
    ];
    await userEvent.click(days()[2]!);
    await el.updateComplete;
    expect(normal(paint(el)!.textContent!)).toBe("Edit Nadal staffing");
    expect(paint(el)!.variant).toBe("primary");
    paint(el)!.click();
    expect(el.open).toHaveBeenLastCalledWith("staffing", {
      month: "2026-11",
      area: "station:kitchen",
      painter: "special-day",
      "special-day": "nadal",
    });
    el.canWriteStaffing = false;
    await el.updateComplete;
    expect(normal(paint(el)!.textContent!)).toBe("Show Nadal staffing");
    await userEvent.click(days()[0]!);
    await el.updateComplete;
    expect(normal(paint(el)!.textContent!)).toBe("Show Winter's standard week");
    el.canWriteStaffing = true;
    await el.updateComplete;
    expect(normal(paint(el)!.textContent!)).toBe("Paint Winter's standard week");
    paint(el)!.click();
    expect(el.open).toHaveBeenLastCalledWith("staffing", {
      month: "2026-11",
      area: "station:kitchen",
      painter: "season",
      season: "winter",
    });
  });
  it("an area with no paint this week: without the Staffing view it offers no paint button", async () => {
    const el = await mountUnpainted(unpainted(), {
      canOpenStaffing: false,
      canWriteStaffing: false,
    });
    expect(message(el)).toBeTruthy();
    expect(paint(el)).toBeNull();
    expect(q(el, "[data-test=unpainted] [data-test=show-everyone]")).toBeTruthy();
    const seasonless = await mountUnpainted(
      unpainted((r) => r.days.forEach((d) => (d.seasonId = null))),
    );
    expect(paint(seasonless)).toBeNull();
    expect(normal(message(seasonless).querySelector("p")!.textContent!)).toBe(
      "Slots come from the staffing you paint: who Kitchen needs, and when. You can still add shifts in Everyone.",
    );
  });
  it("an area with no paint this week: a person who may only read Staffing gets Show {season}'s standard week", async () => {
    const el = await mountUnpainted(unpainted(), { canWriteStaffing: false });
    const button = paint(el)!;
    expect(normal(button.textContent!)).toBe("Show Winter's standard week");
    expect(button.variant).toBe("primary");
    button.click();
    expect(el.open).toHaveBeenCalledWith("staffing", {
      month: "2026-11",
      area: "station:kitchen",
      painter: "season",
      season: "winter",
    });
  });
  it("Everyone with no shifts keeps everyone's rows with one line saying how to add one", async () => {
    const el = await mount(
      rotaApi(async (w) => noShifts(w)).api,
      "1280px",
      { area: "everyone" },
      "rota-by-person",
    );
    const hint = q(el, "[data-test=no-shifts-hint]")!;
    expect(normal(hint.textContent!)).toBe(
      "No shifts this week yet. Click a day in someone's row to fill a slot or add a shift.",
    );
    const grid = q(el, "rota-by-person")!;
    expect(hint.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((await everyone(el)).querySelectorAll("[data-person]")).toHaveLength(5);
    expect(normal(q(el, "[data-test=attention]")!.textContent!)).toBe("No shifts yet");
    const publish = q<Button>(el, "[data-test=publish-week]")!;
    expect(publish.variant).toBe("secondary");
    expect(publish.disabled).toBe(true);
    expect(q(el, "[data-test=unpainted]")).toBeNull();
    el.canWrite = false;
    await el.updateComplete;
    expect(q(el, "[data-test=no-shifts-hint]")).toBeNull();
  });
  it("shows shared loading shapes before a confirmed empty area list", async () => {
    let answer!: (read: RotaWeek) => void;
    const el = await mount(
      rotaApi(() => new Promise<RotaWeek>((resolve) => (answer = resolve))).api,
      "1280px",
      {},
      "[data-test=bar]",
    );
    expect(q(el, "[data-step=next]")).not.toBeNull();
    await expect.poll(() => q(el, "[aria-hidden=true] > wt-placeholder")).not.toBeNull();
    expect(q(el, ".empty-read-message")).toBeNull();
    const read = noShifts();
    read.areas = [];
    answer(read);
    await expect
      .poll(() => q(el, "wt-card .empty-read-message")?.textContent)
      .toBe("No active areas.");
    expect(q(el, "wt-placeholder")).toBeNull();
    expect(q(el, "rota-by-person")).not.toBeNull();
    expect(q(el, "[data-test=no-shifts-hint]")).toBeNull();
    expect(q(el, "[data-test=unpainted]")).toBeNull();
  });
  it("Everyone with a shift this week draws no hint", async () => {
    const el = await mount(undefined, "1280px", { area: "everyone" }, "rota-by-person");
    expect(q(el, "[data-test=no-shifts-hint]")).toBeNull();
  });
});

describe("the Rota on a phone", () => {
  type Day = LitElement & { businessDay: string };
  const day = (el: View) => q<Day>(el, "rota-day")!;
  const strip = (el: View) => [
    ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-test=strip] button"),
  ];
  async function phone(client = rotaApi().api, params: Record<string, string> = {}) {
    await useViewport(390, 844);
    return mount(client, "390px", params);
  }
  it("offers Add shift on the selected area day even without slots", async () => {
    const el = await phone();
    await userEvent.click(strip(el)[0]!);
    const add = day(el).shadowRoot!.querySelector<HTMLButtonElement>(".add");
    expect(add).toBeTruthy();
    expect(add!.textContent).toContain("+ Add shift");
    await userEvent.click(add!);
    const dialog = q<LitElement & { open: boolean; businessDay: string; area: string }>(
      el,
      "rota-shift-dialog",
    )!;
    await vi.waitFor(() => expect(dialog.open).toBe(true));
    expect([dialog.businessDay, dialog.area]).toEqual(["2026-11-30", "station:kitchen"]);
  });
  it("below 560 px it draws one day: the strip, Show, the bar's words, the day, and the action at the foot", async () => {
    const el = (await phone()) as View & { canOpenStaffing: boolean };
    el.canOpenStaffing = true;
    await vi.waitFor(() => expect(q(el, "[data-test=publish-week]")).toBeTruthy());
    await el.updateComplete;
    expect(q(el, "rota-by-role")).toBeNull();
    const group = q(el, "[data-test=strip]")!;
    expect(group.getAttribute("role")).toBe("group");
    expect(group.getAttribute("aria-label")).toBe("Days");
    await userEvent.click(strip(el)[3]!);
    const days = strip(el);
    expect(days.map((b) => b.dataset.day)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    const friday = days[4]!;
    expect(friday.hasAttribute("data-attention")).toBe(true);
    expect(normal(friday.textContent!)).toBe("Fri 4 needs attention");
    expect(days[2]!.hasAttribute("data-attention")).toBe(false);
    expect(normal(days[2]!.textContent!)).toBe("Wed 2");
    expect(days[0]!.hasAttribute("data-closed")).toBe(true);
    expect(getComputedStyle(days[0]!).color).toBe(tokenColour("--wt-color-text-muted"));
    expect(getComputedStyle(days[1]!).color).toBe(tokenColour("--wt-color-text"));
    const pressed = days.filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed.map((b) => b.dataset.day)).toEqual([day(el).businessDay]);
    expect(show(el)).toBeTruthy();
    expect(q(el, "[data-test=state]")).toBeTruthy();
    expect(normal(q(el, "[data-test=attention]")!.textContent!)).toBe(
      "1 unfilled · 1 partly uncovered · 1 not needed",
    );
    const week = q(el, "[data-test=week]")!;
    expect(week.querySelector("button")).toBeNull();
    expect(normal(week.textContent!)).toBe("30 Nov – 6 Dec 2026");
    expect(getComputedStyle(week).textDecorationLine).toBe("none");
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
    expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    const foot = el.shadowRoot!.lastElementChild as HTMLElement;
    const publish = q(el, "[data-test=publish-week]")!;
    expect(foot.contains(publish)).toBe(true);
    expect(q(el, "[data-test=bar]")!.contains(publish)).toBe(false);
    expect(Math.abs(box(publish).width - box(el).width)).toBeLessThanOrEqual(1);
    const frame = frames[0]!;
    frame.style.height = "250px";
    frame.style.overflow = "auto";
    await new Promise(requestAnimationFrame);
    expect(box(el).bottom).toBeGreaterThan(box(frame).bottom + 50);
    expect(Math.abs(box(foot).bottom - box(frame).bottom)).toBeLessThanOrEqual(1);
    expect(foot.contains(publish) && box(publish).bottom <= box(frame).bottom).toBe(true);
    frame.scrollTop = frame.scrollHeight;
    await new Promise(requestAnimationFrame);
    expect(Math.abs(box(foot).bottom - box(el).bottom)).toBeLessThanOrEqual(1);
  });
  it("a strip button shows its day; the week arrows step a week and keep the weekday", async () => {
    // In none of the weeks shown: the Rota opens a week holding today on today.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T10:00:00Z") });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const el = await phone(undefined, { area: "station:kitchen" });
    await userEvent.click(strip(el)[3]!);
    await el.updateComplete;
    expect(day(el).businessDay).toBe("2026-12-03");
    expect(strip(el)[3]!.getAttribute("aria-pressed")).toBe("true");
    expect(strip(el)[0]!.getAttribute("aria-pressed")).toBe("false");
    q(el, "[data-step=next]")!.click();
    expect(el.open).toHaveBeenCalledWith("rota", { week: "2026-12-07", area: "station:kitchen" });
    el.week = "2026-12-07";
    await vi.waitFor(() => expect(day(el)?.businessDay).toBe("2026-12-10"));
    q(el, "[data-step=previous]")!.click();
    expect(el.open).toHaveBeenLastCalledWith("rota", {
      week: "2026-11-30",
      area: "station:kitchen",
    });
    el.week = "2026-11-30";
    await vi.waitFor(() => expect(day(el)?.businessDay).toBe("2026-12-03"));
    el.week = "2026-12-14";
    await vi.waitFor(() => expect(day(el)?.businessDay).toBe("2026-12-14"));
  });
  it("the shown day starts on the venue's business day today when it is in the week, else Monday", async () => {
    await useViewport(390, 844);
    const at = async (now: string, client?: StaffingApi) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(now));
      try {
        return await mount(client, "390px");
      } finally {
        vi.useRealTimers();
      }
    };
    // The fixture's days change over at 06:00. Friday 06:30 in Europe/Madrid, the read's zone, is
    // Friday's business day; in UTC it is 05:30, still Thursday's.
    expect(day(await at("2026-12-04T05:30:00Z")).businessDay).toBe("2026-12-04");
    // Friday 00:30 in Madrid is before the changeover, so Thursday's business day.
    expect(day(await at("2026-12-03T23:30:00Z")).businessDay).toBe("2026-12-03");
    const midnight = rotaApi(async (w) => {
      const read = rotaWeek(w);
      for (const d of read.days) if (d.businessDay >= "2026-12-04") d.cutover = "00:00";
      return read;
    }).api;
    // From Friday the venue changes over at midnight, so Friday 00:30 is Friday's.
    expect(day(await at("2026-12-03T23:30:00Z", midnight)).businessDay).toBe("2026-12-04");
    expect(day(await at("2026-12-10T10:00:00Z")).businessDay).toBe("2026-11-30");
  });
  it("on a phone a count shows the target's day before focusing it", async () => {
    const el = await phone(undefined, { area: "station:kitchen" });
    await userEvent.click(strip(el)[0]!);
    const count = (kind: string) => q(el, `[data-test=attention] [data-kind=${kind}]`)!;
    const focused = () => day(el).shadowRoot!.activeElement as HTMLElement | null;
    count("unfilled").click();
    await vi.waitFor(() => expect(focused()?.dataset.slot).toBe("empty"));
    expect(day(el).businessDay).toBe("2026-12-04");
    count("over").click();
    await vi.waitFor(() => expect(focused()?.dataset.shift).toBe("over"));
    expect(day(el).businessDay).toBe("2026-12-03");
    count("partly").click();
    await vi.waitFor(() => expect(focused()?.dataset.slot).toBe("part"));
    expect(day(el).businessDay).toBe("2026-12-01");
  });
  it("in Everyone on a phone the unfilled count selects the next day with unfilled slots and focuses its strip button", async () => {
    const el = await phone(
      rotaApi(async (w) => {
        const read = rotaWeek(w);
        const empty = read.days[4]!.areas[0]!.match.slots[0]!;
        read.days[5]!.areas[0]!.match.slots.push({
          slot: { ...empty.slot, key: "empty2", businessDay: "2026-12-05" },
          status: { kind: "unfilled" },
        });
        return read;
      }).api,
      { area: "everyone" },
    );
    await userEvent.click(strip(el)[0]!);
    const unfilled = q(el, "[data-test=attention] [data-kind=unfilled]")!;
    await userEvent.click(unfilled);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(strip(el)[4]));
    expect(getComputedStyle(strip(el)[4]!).outlineStyle).toBe("solid");
    expect(strip(el)[4]!.getAttribute("aria-pressed")).toBe("true");
    expect(day(el).businessDay).toBe("2026-12-04");
    await userEvent.click(unfilled);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(strip(el)[5]));
    expect(getComputedStyle(strip(el)[4]!).outlineStyle).toBe("none");
    expect(day(el).businessDay).toBe("2026-12-05");
    unfilled.click();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(strip(el)[4]));
    q(el, "[data-test=attention] [data-kind=over]")!.click();
    await vi.waitFor(() =>
      expect((day(el).shadowRoot!.activeElement as HTMLElement | null)?.dataset.shift).toBe("over"),
    );
    expect(day(el).businessDay).toBe("2026-12-03");
  });
  it("in Everyone with no shifts a phone says to tap a person", async () => {
    const el = await phone(rotaApi(async (w) => noShifts(w)).api, { area: "everyone" });
    await vi.waitFor(() => expect(q(el, "[data-test=no-shifts-hint]")).toBeTruthy());
    expect(normal(q(el, "[data-test=no-shifts-hint]")!.textContent!)).toBe(
      "No shifts this week yet. Tap a person to fill a slot or add a shift.",
    );
  });
  it("the phone's day sends its picks, open days and edits to the wide grids' handlers", async () => {
    const el = await phone(undefined, { area: "station:kitchen" });
    await userEvent.click(strip(el)[4]!);
    await day(el).updateComplete;
    await userEvent.click(day(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!);
    await vi.waitFor(() =>
      expect(
        q<LitElement & { pickedSlot: { key: string } }>(el, "slot-picker")?.pickedSlot.key,
      ).toBe("empty"),
    );
    const popup = () =>
      q(el, "rota-popup")!.shadowRoot!.querySelector("[popover]")!.matches(":popover-open");
    await vi.waitFor(() => expect(popup()).toBe(true));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(q(el, "slot-picker")).toBeNull());
    el.params = { area: "everyone" };
    await vi.waitFor(() =>
      expect(day(el).shadowRoot!.querySelector("[data-test=person]")).toBeTruthy(),
    );
    await userEvent.click(
      day(el).shadowRoot!.querySelector<HTMLElement>("[data-person=marc] [data-test=person]")!,
    );
    const menu = () =>
      q<LitElement & { personId: string; businessDay: string }>(el, "rota-open-slots");
    await vi.waitFor(() => expect(menu()).toBeTruthy());
    expect([menu()!.personId, menu()!.businessDay]).toEqual(["marc", "2026-12-04"]);
    await vi.waitFor(() => expect(popup()).toBe(true));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(menu()).toBeNull());
    await userEvent.click(strip(el)[1]!);
    await day(el).updateComplete;
    await userEvent.click(day(el).shadowRoot!.querySelector<HTMLElement>("[data-shift=filled]")!);
    const dialog = q<LitElement & { open: boolean; shiftId?: string }>(el, "rota-shift-dialog")!;
    await vi.waitFor(() => expect(dialog.open).toBe(true));
    expect(dialog.shiftId).toBe("filled");
  });
  it("on a phone a slot's picker and a person's open slots open as pop-ups next to their triggers", async () => {
    let filled = false;
    const { api, request } = rotaApi(async (week) => {
      const r = rotaWeek(week);
      const work = {
        setupMinutes: 30,
        cleanupMinutes: 45,
        setupNote: "Open",
        cleanupNote: "Sweep",
      };
      Object.assign(r.days[4]!.areas[0]!.match.slots[0]!.slot, work);
      if (filled)
        r.days[4]!.areas[0]!.match.slots[0]!.status = {
          kind: "filled",
          shiftId: "filled",
          outsideRole: false,
        };
      return r;
    });
    const el = await phone(api, { area: "station:kitchen" });
    await userEvent.click(strip(el)[4]!);
    await day(el).updateComplete;
    const slot = day(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!;
    await userEvent.click(slot);
    const popup = () => q<HTMLElementTagNameMap["rota-popup"]>(el, "rota-popup")!;
    const panel = () => popup().shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const atTrigger = (trigger: HTMLElement) => {
      expect(panel().matches(":popover-open")).toBe(true);
      const placed = box(panel());
      const anchor = box(trigger);
      expect(placed.left).toBeGreaterThanOrEqual(7);
      expect(placed.right).toBeLessThanOrEqual(383);
      expect(placed.bottom).toBeLessThanOrEqual(837);
      const gaps = [
        anchor.left - placed.right,
        placed.left - anchor.right,
        anchor.top - placed.bottom,
        placed.top - anchor.bottom,
      ];
      expect(gaps.some((gap) => gap >= -1 && gap <= 5)).toBe(true);
    };
    await vi.waitFor(() => atTrigger(slot));
    const picker = q<LitElement>(el, "slot-picker")!;
    await picker.updateComplete;
    expect(normal(picker.shadowRoot!.querySelector("[data-test=picker-title]")!.textContent!)).toBe(
      "Fri 4 Dec · Sous chef · 09:00–17:00",
    );
    expect(picker.shadowRoot!.querySelector("[data-test=show-everyone]")).toBeTruthy();
    const cancel = picker.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!;
    expect(normal(cancel.textContent!)).toBe("Cancel");
    await userEvent.click(cancel);
    await vi.waitFor(() => expect(q(el, "slot-picker")).toBeNull());
    expect(panel().matches(":popover-open")).toBe(false);

    el.params = { area: "everyone" };
    await vi.waitFor(() =>
      expect(day(el).shadowRoot!.querySelector("[data-test=person]")).toBeTruthy(),
    );
    const person = day(el).shadowRoot!.querySelector<HTMLElement>(
      "[data-person=marc] [data-test=person]",
    )!;
    await userEvent.click(person);
    await vi.waitFor(() => atTrigger(person));
    const menu = q<LitElement>(el, "rota-open-slots")!;
    await menu.updateComplete;
    const menuCancel = menu.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!;
    expect(normal(menuCancel.textContent!)).toBe("Cancel");
    await userEvent.click(menuCancel);
    await vi.waitFor(() => expect(q(el, "rota-open-slots")).toBeNull());
    expect(panel().matches(":popover-open")).toBe(false);

    await userEvent.click(person);
    await vi.waitFor(() => atTrigger(person));
    filled = true;
    const again = q<LitElement>(el, "rota-open-slots")!;
    await again.updateComplete;
    await userEvent.click(again.shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!);
    await vi.waitFor(() => expect(q(el, "rota-open-slots")).toBeNull());
    expect(request).toHaveBeenCalledWith("/management-api/staffing/rota/shifts", "POST", {
      week: "2026-11-30",
      businessDay: "2026-12-04",
      area: { kind: "station", id: "kitchen" },
      staffRoleId: "sous",
      startsAt: "09:00",
      endsAt: "17:00",
      personId: "marc",
      setupMinutes: 30,
      cleanupMinutes: 45,
      setupNote: "Open",
      cleanupNote: "Sweep",
    });
  });
  it("a week arrow pressed before the week has loaded steps the week", async () => {
    await useViewport(390, 844);
    const f = document.createElement("div");
    f.style.width = "390px";
    document.body.append(f);
    frames.push(f);
    applyTokens(f);
    const el = document.createElement("staffing-rota") as View;
    el.api = rotaApi(() => new Promise(() => undefined)).api;
    el.week = "2026-11-30";
    el.open = vi.fn();
    f.append(el);
    await el.updateComplete;
    q(el, "[data-step=next]")!.click();
    expect(el.open).toHaveBeenCalledWith("rota", { week: "2026-12-07" });
    el.week = "2026-12-07";
    await el.updateComplete;
    expect(title(el)).toBe("7 – 13 Dec 2026");
  });
  it("growing past 560 px goes back to the week grid", async () => {
    const el = (await phone()) as View & { canOpenStaffing: boolean };
    el.canOpenStaffing = true;
    frames[0]!.style.width = "1280px";
    await vi.waitFor(() => expect(q(el, "rota-by-role")).toBeTruthy());
    expect(q(el, "rota-day")).toBeNull();
    expect(q(el, "[data-test=strip]")).toBeNull();
    expect(title(el)).toBe("30 Nov – 6 Dec 2026");
    frames[0]!.style.width = "390px";
    await vi.waitFor(() => expect(q(el, "rota-day")).toBeTruthy());
    expect(q(el, "rota-by-role")).toBeNull();
  });
  describe("a swipe across the day", () => {
    afterEach(async () => {
      await commands.parkTouch();
    });
    const at = "staffing-rota rota-day";
    const shown = (el: View) => day(el).businessDay;
    async function on(el: View, n: number) {
      await userEvent.click(strip(el)[n]!);
      await el.updateComplete;
    }
    it("swiping to the same person's next shift clears the card outline", async () => {
      const client = rotaApi(async (week) => {
        const read = rotaWeek(week);
        read.shifts.find((s) => s.shiftId === "outside")!.personId = "joan";
        return read;
      });
      const el = await phone(client.api, { area: "everyone" });
      const card = (id: string) =>
        day(el).shadowRoot!.querySelector(`[data-person=joan] [data-shift=${id}]`)!;
      await userEvent.click(countButton(el, "partly"));
      expect(getComputedStyle(card("part")).outlineStyle).toBe("solid");
      await commands.touchGesture({ at, moveBy: { x: -150, y: 0 } });
      await vi.waitFor(() => expect(shown(el)).toBe("2026-12-02"));
      expect(getComputedStyle(card("outside")).outlineStyle).toBe("none");
    });
    it("swiping away clears the previous day's count outline", async () => {
      const el = await phone(undefined, { area: "everyone" });
      await userEvent.click(countButton(el, "unfilled"));
      expect(getComputedStyle(strip(el)[4]!).outlineStyle).toBe("solid");
      await commands.touchGesture({ at, moveBy: { x: -150, y: 0 } });
      await vi.waitFor(() => expect(shown(el)).toBe("2026-12-05"));
      expect(getComputedStyle(strip(el)[4]!).outlineStyle).toBe("none");
    });
    it("a swipe left shows the next day and a swipe right the day before", async () => {
      const el = await phone();
      await on(el, 1);
      expect(shown(el)).toBe("2026-12-01");
      await commands.touchGesture({ at, moveBy: { x: -150, y: 0 } });
      await vi.waitFor(() => expect(shown(el)).toBe("2026-12-02"));
      expect(strip(el)[2]!.getAttribute("aria-pressed")).toBe("true");
      await commands.touchGesture({ at, moveBy: { x: 150, y: 0 } });
      await vi.waitFor(() => expect(shown(el)).toBe("2026-12-01"));
      expect(el.open).not.toHaveBeenCalled();
      expect(getComputedStyle(day(el)).touchAction).toBe("pan-y");
    });
    it("a swipe past Sunday opens the next week on its Monday, and past Monday the previous week on its Sunday", async () => {
      const el = await phone(undefined, { area: "station:kitchen" });
      await on(el, 6);
      await commands.touchGesture({ at, moveBy: { x: -150, y: 0 } });
      await vi.waitFor(() =>
        expect(el.open).toHaveBeenCalledWith("rota", {
          week: "2026-12-07",
          area: "station:kitchen",
        }),
      );
      expect(shown(el)).toBe("2026-12-06");
      el.week = "2026-12-07";
      await vi.waitFor(() => expect(shown(el)).toBe("2026-12-07"));
      await commands.touchGesture({ at, moveBy: { x: 150, y: 0 } });
      await vi.waitFor(() =>
        expect(el.open).toHaveBeenLastCalledWith("rota", {
          week: "2026-11-30",
          area: "station:kitchen",
        }),
      );
      el.week = "2026-11-30";
      await vi.waitFor(() => expect(shown(el)).toBe("2026-12-06"));
      expect(el.open).toHaveBeenCalledTimes(2);
    });
    it("a short, slanted or mouse move steps nothing", async () => {
      const el = await phone();
      await on(el, 1);
      await commands.touchGesture({ at, moveBy: { x: -30, y: 0 } });
      await commands.touchGesture({ at, moveBy: { x: -60, y: -50 } });
      // Two marks over the day's left and right at one height; the press lands on the day beneath.
      const middle = box(day(el)).top + Math.min(box(day(el)).height / 2, 40);
      for (const [mark, left] of [
        ["left", 30],
        ["right", 330],
      ] as const) {
        const m = document.createElement("div");
        m.dataset.mark = mark;
        m.style.cssText = `position: fixed; left: ${left}px; top: ${middle}px; width: 4px; height: 4px; pointer-events: none`;
        frames[0]!.append(m);
      }
      expect(document.elementFromPoint(332, middle + 2)?.localName).toBe("staffing-rota");
      await commands.mouseDrag(["[data-mark=right]", "[data-mark=left]"]);
      await new Promise(requestAnimationFrame);
      await el.updateComplete;
      expect(shown(el)).toBe("2026-12-01");
      expect(el.open).not.toHaveBeenCalled();
    });
    /** Synthetic touch events of finger `pointerId` at `clientX`, on one line across the day. */
    function fingersOn(el: View) {
      const y = box(day(el)).top + 20;
      return (type: string, pointerId: number, clientX: number, at: Element = day(el)) =>
        at.dispatchEvent(
          new PointerEvent(type, {
            pointerId,
            pointerType: "touch",
            isPrimary: pointerId === 1,
            clientX,
            clientY: y,
            bubbles: true,
            composed: true,
          }),
        );
    }
    it("a second finger cancels the swipe", async () => {
      const el = await phone();
      await on(el, 1);
      const finger = fingersOn(el);
      finger("pointerdown", 1, 300);
      finger("pointerdown", 2, 200);
      finger("pointerup", 2, 100);
      finger("pointerup", 1, 50);
      await el.updateComplete;
      expect(shown(el)).toBe("2026-12-01");
      // A cancelled finger steps nothing, and a lift no finger on the day began is not heard.
      finger("pointerdown", 1, 300);
      finger("pointerup", 3, 50, document.body);
      finger("pointercancel", 1, 50, document.body);
      await el.updateComplete;
      expect(shown(el)).toBe("2026-12-01");
      // The control: the same lift of one finger steps.
      finger("pointerdown", 1, 300);
      finger("pointerup", 1, 50, document.body);
      await el.updateComplete;
      expect(shown(el)).toBe("2026-12-02");
    });
    it("a finger down when the view leaves the page or grows wide steps nothing when lifted", async () => {
      const el = await phone();
      await on(el, 6);
      let finger = fingersOn(el);
      finger("pointerdown", 1, 300);
      const frame = frames[0]!;
      el.remove();
      finger("pointerup", 1, 50, document.body);
      frame.append(el);
      await vi.waitFor(() => expect(day(el)).toBeTruthy());
      expect(el.open).not.toHaveBeenCalled();
      await on(el, 6);
      finger = fingersOn(el);
      finger("pointerdown", 1, 300);
      frame.style.width = "1280px";
      await vi.waitFor(() => expect(q(el, "rota-by-role")).toBeTruthy());
      frame.style.width = "390px";
      await vi.waitFor(() => expect(day(el)).toBeTruthy());
      finger("pointerup", 1, 50, document.body);
      await el.updateComplete;
      expect(shown(el)).toBe("2026-12-06");
      expect(el.open).not.toHaveBeenCalled();
    });
  });
});

describe.each(["light", "dark"] as const)("the Rota's warning colours (%s)", (theme) => {
  async function themed(params: Record<string, string> = {}, width = 1280, grid?: string) {
    await useViewport(width, 900);
    const el = await mount(rotaApi().api, `${width}px`, params, grid);
    frames[0]!.setAttribute("data-theme", theme);
    await el.updateComplete;
    return el;
  }
  const inner = async (el: View, selector: string) => {
    const grid = q<LitElement>(el, selector)!;
    await grid.updateComplete;
    return grid.shadowRoot!;
  };
  const barCount = (el: View) => getComputedStyle(counts(el)[0]!).color;
  it("an unfilled slot is dashed and drawn in the bar counts' colour, and so is a day header's count; Closed stays muted", async () => {
    const el = await themed();
    const warning = barCount(el);
    expect(warning).toBe(tokenColour("--wt-color-warning"));
    const grid = await inner(el, "rota-by-role");
    const slot = getComputedStyle(grid.querySelector("[data-slot=empty]")!);
    expect(slot.color).toBe(warning);
    expect(slot.borderTopStyle).toBe("dashed");
    expect(slot.borderTopColor).toBe(warning);
    const friday = grid.querySelector("[data-day-head='2026-12-04'] small")!;
    expect(normal(friday.textContent!)).toBe("1 unfilled");
    expect(getComputedStyle(friday).color).toBe(warning);
    const monday = grid.querySelector("[data-day-head='2026-11-30'] small")!;
    expect(normal(monday.textContent!)).toBe("Closed");
    expect(getComputedStyle(monday).color).toBe(tokenColour("--wt-color-text-muted"));
  });
  it("in Everyone a day header's count is drawn in the bar counts' colour", async () => {
    const el = await themed({ area: "everyone" }, 1280, "rota-by-person");
    const grid = await inner(el, "rota-by-person");
    const friday = grid.querySelector("[data-day-head='2026-12-04'] small")!;
    expect(normal(friday.textContent!)).toBe("1 unfilled");
    expect(getComputedStyle(friday).color).toBe(barCount(el));
  });
  it("on a phone the day's unfilled slot and its heading's count are drawn in the bar counts' colour", async () => {
    const el = await themed({}, 390);
    q<HTMLButtonElement>(el, "[data-test=strip] [data-day='2026-12-04']")!.click();
    await el.updateComplete;
    const day = await inner(el, "rota-day");
    const slot = getComputedStyle(day.querySelector("[data-slot=empty]")!);
    expect(slot.color).toBe(barCount(el));
    expect(slot.borderTopColor).toBe(barCount(el));
    const heading = day.querySelector("[data-day-head='2026-12-04'] small")!;
    expect(getComputedStyle(heading).color).toBe(barCount(el));
  });
});

describe("the phone's day strip", () => {
  it("marks broken rules red even with a staffing gap, and a gap alone amber", async () => {
    const el = await mount(
      withWarnings(undefined, workRules(), [
        rest,
        { ...rest, personId: "marc", shiftId: "outside", businessDay: "2026-12-02" },
      ]).api,
      "390px",
    );
    const dot = (day: string) => q(el, `[data-test=strip] [data-day="${day}"] .dot`);
    expect(getComputedStyle(dot("2026-12-04")!).backgroundColor).toBe(
      tokenColour("--wt-color-warning"),
    );
    expect(getComputedStyle(dot("2026-12-01")!).backgroundColor).toBe(
      tokenColour("--wt-color-danger"),
    );
    expect(dot("2026-12-02")).toBeTruthy();
    expect(getComputedStyle(dot("2026-12-02")!).backgroundColor).toBe(
      tokenColour("--wt-color-danger"),
    );
  });
  it("a day's attention dot sits clear of its weekday, for every weekday in English and Spanish", async () => {
    await useViewport(390, 844);
    const el = await mount(
      rotaApi(async (w) => {
        const r = rotaWeek(w);
        const empty = r.days[4]!.areas[0]!.match.slots[0]!;
        r.days.forEach((day, n) => {
          day.hasHours = true;
          day.areas[0]!.match.slots.push({
            slot: { ...empty.slot, key: `unfilled-${n}`, businessDay: day.businessDay },
            status: { kind: "unfilled" },
          });
        });
        return r;
      }).api,
      "390px",
    );
    const clashes: string[] = [];
    for (const language of ["en", "es"]) {
      setLocale(language);
      el.requestUpdate();
      await el.updateComplete;
      const buttons = [...el.shadowRoot!.querySelectorAll("[data-test=strip] button")];
      expect(buttons).toHaveLength(7);
      for (const button of buttons) {
        const weekday = button.querySelector("span")!;
        const range = document.createRange();
        range.selectNodeContents(weekday);
        const text = range.getBoundingClientRect();
        const dot = button.querySelector(".dot")!.getBoundingClientRect();
        const overlap =
          dot.left < text.right &&
          text.left < dot.right &&
          dot.top < text.bottom &&
          text.top < dot.bottom;
        expect(text.width).toBeGreaterThan(0);
        if (overlap) clashes.push(`${language} ${weekday.textContent}`);
      }
    }
    expect(clashes).toEqual([]);
  });
});

describe.each(["light", "dark"] as const)("the Rota's Draft badge (%s)", (theme) => {
  it("is filled in a colour other than the page's behind it", async () => {
    const el = await mount();
    const frame = frames[0]!;
    frame.setAttribute("data-theme", theme);
    frame.style.background = "var(--wt-color-bg)";
    await el.updateComplete;
    const badge = q(el, "[data-test=state]")!;
    expect(normal(badge.textContent!)).toBe("Draft");
    let behind: Element | null = badge.parentElement;
    while (behind && getComputedStyle(behind).backgroundColor === "rgba(0, 0, 0, 0)")
      behind = behind.parentElement ?? (behind.getRootNode() as ShadowRoot).host ?? null;
    expect(behind).toBe(frame);
    expect(getComputedStyle(frame).backgroundColor).toBe(tokenColour("--wt-color-bg"));
    const fill = getComputedStyle(badge.shadowRoot!.querySelector("span")!).backgroundColor;
    expect(fill).not.toBe(getComputedStyle(frame).backgroundColor);
    expect(fill).not.toBe("rgba(0, 0, 0, 0)");
  });
});

describe.each(["light", "dark"] as const)("the Rota's card warnings (%s)", (theme) => {
  async function themed(params: Record<string, string>, grid: string) {
    await useViewport(1280, 900);
    // Marc holds only Sous chef here, so his Head chef shift is outside his staff roles in
    // Everyone too, as its slot says it is in the area.
    const read = async (w: string) => {
      const r = rotaWeek(w);
      r.people.find((p) => p.personId === "marc")!.staffRoleIds = ["sous"];
      return r;
    };
    const el = await mount(withWarnings(read).api, "1280px", params, grid);
    frames[0]!.setAttribute("data-theme", theme);
    await vi.waitFor(() => expect(q(el, "[data-test=labour-count]")).toBeTruthy());
    const inner = q<LitElement>(el, grid)!;
    await inner.updateComplete;
    return inner.shadowRoot!;
  }
  const words = (root: ShadowRoot, card: string, start: string) => {
    const found = [...root.querySelectorAll(`${card} small`)].find((s) =>
      normal(s.textContent!).startsWith(start),
    );
    expect(found, `${card} "${start}"`).toBeTruthy();
    return getComputedStyle(found!).color;
  };
  const kinds = (root: ShadowRoot, at: (id: string) => string) => {
    expect(words(root, at("part"), "uncovered")).toBe(tokenColour("--wt-color-danger"));
    expect(words(root, at("filled"), "9 h rest")).toBe(tokenColour("--wt-color-danger"));
    expect(words(root, at("outside"), "outside staff role")).toBe(
      tokenColour("--wt-color-warning"),
    );
    expect(words(root, "[data-shift=over]", "not needed")).toBe(
      tokenColour("--wt-color-text-muted"),
    );
  };
  it("in an area, uncovered times and labour warnings are drawn in the danger colour, outside staff role in the warning colour, not needed muted", async () => {
    const root = await themed({}, "rota-by-role");
    kinds(root, (id) => `[data-slot=${id}]`);
  });
  it("in Everyone the same words take the same colours, and a partly uncovered or over shift's card takes the area grid's warning edge", async () => {
    const root = await themed({ area: "everyone" }, "rota-by-person");
    kinds(root, (id) => `[data-shift=${id}]`);
    for (const [shift, kind] of [
      ["part", "partly_uncovered"],
      ["over", "over"],
    ]) {
      const card = root.querySelector<HTMLElement>(`[data-shift=${shift}]`)!;
      expect(card.dataset.kind).toBe(kind);
      expect(getComputedStyle(card).borderLeftColor).toBe(tokenColour("--wt-color-warning"));
      expect(getComputedStyle(card).borderLeftWidth).toBe(
        getComputedStyle(root.querySelector("[data-shift=part]")!).borderLeftWidth,
      );
    }
    expect(root.querySelector<HTMLElement>("[data-shift=filled]")!.dataset.kind).toBeUndefined();
    expect(getComputedStyle(root.querySelector("[data-shift=filled]")!).borderLeftColor).toBe(
      tokenColour("--wt-color-border"),
    );
  });
});

describe("the sheets' foot", () => {
  it("on a phone the picker's Everyone and the open-slots menu's Another shift… are underlined links at the start of the foot, and Cancel sits at its end", async () => {
    await useViewport(390, 844);
    const el = await mount(rotaApi().api, "390px", { area: "station:kitchen" });
    await userEvent.click(q(el, "[data-test=strip] [data-day='2026-12-04']")!);
    const day = q<LitElement>(el, "rota-day")!;
    await day.updateComplete;
    await userEvent.click(day.shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!);
    const sheet = () =>
      q<LitElement>(el, "rota-popup")!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await vi.waitFor(() => expect(sheet().matches(":popover-open")).toBe(true));
    const foot = async (menu: LitElement, link: string) => {
      await menu.updateComplete;
      const start = menu.shadowRoot!.querySelector<HTMLElement>(`[data-test=${link}]`)!;
      const cancel = menu.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!;
      const style = getComputedStyle(sheet());
      const contentEnd =
        box(sheet()).right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
      expect(box(start).left).toBeLessThan(box(cancel).left);
      expect(Math.abs(centre(start) - centre(cancel))).toBeLessThanOrEqual(1);
      expect(Math.abs(box(cancel).right - contentEnd)).toBeLessThanOrEqual(1);
      const inner = getComputedStyle(start.shadowRoot!.querySelector("button")!);
      expect(inner.textDecorationLine).toContain("underline");
      expect(inner.color).toBe(tokenColour("--wt-color-primary-text"));
      await userEvent.click(cancel);
    };
    await foot(q<LitElement>(el, "slot-picker")!, "show-everyone");
    await vi.waitFor(() => expect(q(el, "slot-picker")).toBeNull());
    el.params = { area: "everyone" };
    await vi.waitFor(() =>
      expect(
        q<LitElement>(el, "rota-day")!.shadowRoot!.querySelector("[data-test=person]"),
      ).toBeTruthy(),
    );
    await userEvent.click(
      q<LitElement>(el, "rota-day")!.shadowRoot!.querySelector<HTMLElement>(
        "[data-person=marc] [data-test=person]",
      )!,
    );
    await vi.waitFor(() => expect(sheet().matches(":popover-open")).toBe(true));
    await foot(q<LitElement>(el, "rota-open-slots")!, "another-shift");
    await vi.waitFor(() => expect(q(el, "rota-open-slots")).toBeNull());
  });
});

it("the area grid draws nothing until it has a week and an area", async () => {
  const grid = document.createElement("rota-by-role") as LitElement & {
    week?: RotaWeek;
  };
  document.body.append(grid);
  onTestFinished(() => grid.remove());
  await grid.updateComplete;
  expect(grid.shadowRoot!.children).toHaveLength(0);
  grid.week = rotaWeek();
  await grid.updateComplete;
  expect(grid.shadowRoot!.children).toHaveLength(0);
});

it("links a saved shift in station%3Akitchen and opens it once", async () => {
  const grid = area(await mount());
  const edits = vi.fn();
  grid.addEventListener("edit-shift", edits);
  const card = grid.shadowRoot!.querySelector<HTMLAnchorElement>("a[data-slot=filled]")!;
  expect(card?.getAttribute("href")).toBe(
    "/rota/view/week/week/2026-11-30/area/station%3Akitchen/by/role/shift/filled",
  );
  card.click();
  expect(edits).toHaveBeenCalledTimes(1);
});

describe("Copy previous week", () => {
  function emptyWeek() {
    const week = noShifts();
    week.version = null;
    week.previousWeekHasShifts = true;
    week.days[4]!.areas[0]!.match = rotaWeek().days[4]!.areas[0]!.match;
    return week;
  }
  it.each(["1280px", "390px"])(
    "copies once, groups omissions by name and reason and focuses the notice at %s",
    async (width) => {
      let read = emptyWeek();
      const { api, request } = rotaApi(async () => read);
      const el = await mount(api, width);
      const button = q(
        el,
        width === "390px" ? ".foot [data-test=copy-week]" : ".end [data-test=copy-week]",
      );
      expect(button?.textContent?.trim()).toBe("Copy previous week");
      const item = {
        personId: "lucy",
        name: "Lucy",
        reason: "leave",
        startsOn: "2026-12-01",
        endsOn: "2026-12-03",
      };
      read = rotaWeek();
      request.mockResolvedValueOnce({
        leftOut: [item, item, { ...item, personId: "alex", name: "Alex", reason: "pending" }],
      } as never);
      button!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=copy-week]")).toBeNull());
      expect(request).toHaveBeenCalledWith(
        "/management-api/staffing/rota/copy-previous-week",
        "POST",
        { week: el.week },
      );
      const notice = q(el, "[data-test=copy-notice]");
      expect(el.shadowRoot!.activeElement).toBe(notice);
      expect(normal(notice!.textContent!)).toMatch(
        /Not copied: Alex \(invitation pending\).*Not copied: Lucy, 1.*3 Dec 2026 \(on leave\)/,
      );
      expect(notice!.textContent!.split("Lucy")).toHaveLength(2);
      await vi.waitFor(() =>
        expect(q<Button>(el, "[data-test=publish-week]")!.disabled).toBe(false),
      );
    },
  );
  it("names Nuria before \u00d1aki in Spanish among those not copied", () => {
    setLocale("es");
    const host = document.createElement("div");
    render(
      copyNotice(
        ["\u00d1aki", "Nuria"].map((name) => ({
          personId: name,
          name,
          reason: "disabled",
          startsOn: "2026-12-01",
          endsOn: "2026-12-01",
        })),
      ),
      host,
    );
    const lines = [...host.querySelectorAll("[data-test=copy-notice] > div")];
    expect(lines.map((line) => /Nuria|\u00d1aki/.exec(line.textContent)?.[0])).toEqual([
      "Nuria",
      "\u00d1aki",
    ]);
  });
  it("keeps the loading button focused and clears the notice after a live edit", async () => {
    let read = emptyWeek();
    const live = new LiveData();
    const { api } = rotaApi(async () => read, live);
    const el = await mount(api);
    const button = q<Button>(el, "[data-test=copy-week]")!;
    type CopyResult = Awaited<ReturnType<StaffingApi["copyPreviousWeek"]>>;
    let finish!: (value: CopyResult) => void;
    const pending = new Promise<CopyResult>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(api, "copyPreviousWeek").mockReturnValueOnce(pending);
    button.focus();
    button.click();
    await el.updateComplete;
    expect(button.loading).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(button);
    read = rotaWeek();
    finish({
      leftOut: [
        { personId: "alex", name: "Alex", reason: "disabled", startsOn: el.week, endsOn: el.week },
      ],
    });
    await vi.waitFor(() => expect(q(el, "[data-test=copy-notice]")).toBeTruthy());
    read = emptyWeek();
    live.invalidate([{ type: "roster_versions" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=copy-week]")).toBeTruthy());
    expect(q(el, "[data-test=copy-notice]")).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=week]"));
  });
  it("keeps the names when the first read of the copied shifts needs a retry", async () => {
    const live = new LiveData();
    let read = emptyWeek(),
      offline = false;
    const { api, request } = rotaApi(async () => {
      if (offline) throw { code: "connection.failed" };
      return read;
    }, live);
    const el = await mount(api);
    offline = true;
    request.mockResolvedValueOnce({
      leftOut: [
        { personId: "alex", name: "Alex", reason: "disabled", startsOn: el.week, endsOn: el.week },
      ],
    } as never);
    q(el, "[data-test=copy-week]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=copy-notice]")).toBeTruthy());
    offline = false;
    read = rotaWeek();
    live.invalidate([{ type: "roster_versions" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=copy-week]")).toBeNull());
    expect(q(el, "[data-test=copy-notice]")?.textContent).toContain("Alex");
  });
  it("does not claim nothing was copied if the refreshed week could not be read", async () => {
    let offline = false;
    const { api, request } = rotaApi(async () => {
      if (offline) throw { code: "connection.failed" };
      return emptyWeek();
    });
    const el = await mount(api);
    offline = true;
    request.mockResolvedValueOnce({ leftOut: [] } as never);
    q(el, "[data-test=copy-week]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).toBeTruthy());
    await vi.waitFor(() => expect(q<Button>(el, "[data-test=copy-week]")!.loading).toBe(false));
    expect(q(el, "[data-test=copy-notice]")).toBeNull();
  });
  it("explains an empty copy and shows the hours reason instead when available", async () => {
    const read = emptyWeek();
    const { api, request } = rotaApi(async () => read);
    const el = await mount(api);
    request.mockResolvedValueOnce({ leftOut: [] } as never);
    q(el, "[data-test=copy-week]")!.click();
    const notice = () => q(el, "[data-test=copy-notice]");
    await vi.waitFor(() => expect(notice()?.textContent?.trim()).toBe("No shifts copied"));
    expect(el.shadowRoot!.activeElement).toBe(notice());
    request.mockResolvedValueOnce({
      leftOut: [
        {
          personId: "alex",
          name: "Alex",
          reason: "hours",
          startsOn: "2026-12-01",
          endsOn: "2026-12-01",
        },
      ],
    } as never);
    q(el, "[data-test=copy-week]")!.click();
    await vi.waitFor(() =>
      expect(normal(notice()!.textContent!)).toBe(
        "Not copied: Alex, 1 Dec 2026 (hours do not fit that day)",
      ),
    );
  });
  it("returns focus to the week when everyone was copied", async () => {
    let read = emptyWeek();
    const { api, request } = rotaApi(async () => read);
    const el = await mount(api);
    read = rotaWeek();
    request.mockResolvedValueOnce({ leftOut: [] } as never);
    q(el, "[data-test=copy-week]")!.click();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=week]")));
  });
  it("hides copy for a viewer, a published week, a draft changing it, another area's shift or an empty source", async () => {
    const read = emptyWeek();
    const live = new LiveData();
    const el = await mount(rotaApi(async () => ({ ...read }), live).api);
    expect(q(el, "[data-test=copy-week]")).toBeTruthy();
    el.canWrite = false;
    await el.updateComplete;
    expect(q(el, "[data-test=copy-week]")).toBeNull();
    el.canWrite = true;
    for (const patch of [
      { version: { id: "old", status: "published", changedSincePublished: false } },
      { version: rotaWeek().version },
      {
        version: null,
        shifts: [{ ...rotaWeek().shifts[0]!, area: { kind: "department", id: "other" } }],
      },
      { shifts: [], previousWeekHasShifts: false },
    ]) {
      Object.assign(read, patch);
      live.invalidate([{ type: "roster_versions" }]);
      await vi.waitFor(() =>
        expect((area(el) as LitElement & { week: RotaWeek }).week).toMatchObject(patch),
      );
      expect(q(el, "[data-test=copy-week]")).toBeNull();
    }
  });
  it("refreshes a filled week on refusal and leaves the reason visible", async () => {
    let read = emptyWeek();
    const { api, request } = rotaApi(async () => read);
    const el = await mount(api);
    read = rotaWeek();
    request.mockRejectedValueOnce({ code: "roster.week_not_empty", status: 409, params: {} });
    expect(q(el, "[data-test=copy-week]")).toBeTruthy();
    q(el, "[data-test=copy-week]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=copy-week]")).toBeNull());
    expect(el.shadowRoot!.querySelector("wt-banner")?.message).toContain("Could not copy the week");
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=week]"));
  });
});

it.each(["1280px", "390px"])(
  "interleaves shifts with unfilled places by time in one area at %s",
  async (width) => {
    const week = rotaWeek();
    const day = week.days[3]!;
    const match = day.areas[0]!.match;
    const slot = week.days[4]!.areas[0]!.match.slots[0]!.slot;
    match.slots.push({
      slot: { ...slot, businessDay: day.businessDay, startsAt: "12:00", start: 360 },
      status: { kind: "unfilled" },
    });
    const el = await mount(rotaApi(async () => week).api, width);
    Object.assign(el, { day: day.businessDay });
    await el.updateComplete;
    const grid = el.shadowRoot!.querySelector<LitElement>("rota-day,rota-by-role")!;
    await grid.updateComplete;
    const cards = grid.shadowRoot!.querySelectorAll('[data-kind="over"], [data-slot="empty"]');
    expect(Array.from(cards, (c) => c.getAttribute("data-kind")).slice(0, 2)).toEqual([
      "over",
      "unfilled",
    ]);
  },
);

it("counts warnings for the people shown and keeps other areas' shifts and hours", async () => {
  const api = withWarnings(async (w) => {
    const read = rotaWeek(w);
    read.shifts.push({ ...read.shifts[0]!, shiftId: "second", area: read.areas[1]!.area });
    return read;
  }).api;
  const el = await mount(api, "1280px", { area: "department:restaurant" }, "wt-combobox");
  Object.assign(el, { layout: "person" });
  await el.updateComplete;
  const root = await everyone(el);
  expect(
    [...root.querySelectorAll<HTMLElement>("[data-person]")].map((r) => r.dataset.person),
  ).toEqual(["ana"]);
  expect(root.querySelector("[data-person=ana] th")!.textContent).toContain("38 / 40 h");
  expect(root.querySelector("[data-shift=filled]")).toBeTruthy();
  expect(root.querySelector("[data-shift=second]")).toBeTruthy();
  const button = q(el, "[data-test=labour-count]")!.closest("button")!;
  expect(normal(button?.textContent ?? "")).toBe("⚠ 2 rules broken · All wishes kept");
  button.click();
  await el.updateComplete;
  const dialog = q<HTMLElement>(el, "wt-modal[data-test=warnings]")!;
  expect(dialog).toMatchObject({ open: true, heading: "2 rules broken · All wishes kept" });
  expect(dialog.querySelector("strong")?.textContent).toBe("Ana");
  expect(normal(dialog.textContent!)).toContain("9 h rest before Tue 09:00");
  expect(dialog.textContent).toContain("also working");
  dialog.querySelector<HTMLElement>("wt-button")!.click();
  await el.updateComplete;
  expect(dialog).toMatchObject({ open: false });
});

it("excludes other people's warnings from Show but keeps them for Publish", async () => {
  const el = await mount(
    withWarnings(async (w) => {
      const read = rotaWeek(w);
      read.shifts.push({
        ...read.shifts[3]!,
        personId: "marc",
        shiftId: "second",
        area: read.areas[1]!.area,
      });
      return read;
    }).api,
    "1280px",
    { area: "department:restaurant" },
    "wt-combobox",
  );
  await vi.waitFor(() =>
    expect(normal(q(el, "[data-test=labour-count]")!.textContent!)).toBe(
      "No rules broken · All wishes kept",
    ),
  );
  q<HTMLElement>(el, "[data-test=publish-week]")!.click();
  await vi.waitFor(() =>
    expect(q(el, "rota-publish-dialog")).toMatchObject({ open: true, breaches: [rest] }),
  );
});

it("gives no number for an area where nobody has a contract, though somebody elsewhere does", async () => {
  const el = await mount(
    withWarnings(
      async (w) => {
        const read = rotaWeek(w);
        read.shifts.push({
          ...read.shifts[3]!,
          personId: "marc",
          shiftId: "second",
          area: read.areas[1]!.area,
        });
        return read;
      },
      workRules(undefined, { ana: 2400 }),
    ).api,
    "1280px",
    { area: "department:restaurant" },
    "wt-combobox",
  );
  await vi.waitFor(() =>
    expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=publish-week]")!.disabled).toBe(
      false,
    ),
  );
  expect(q(el, "[data-test=labour-count]")).toBeNull();
  el.params = { area: "everyone" };
  await vi.waitFor(() =>
    expect(normal(q(el, "[data-test=labour-count]")!.textContent!)).toBe(
      "⚠ 1 rule broken · All wishes kept",
    ),
  );
});

it("gives the number of warnings when no contract has started by the week", async () => {
  const client = withWarnings(undefined, workRules(undefined, {}));
  const el = await mount(client.api, "1280px", { area: "everyone" }, "rota-by-person");
  await vi.waitFor(() =>
    expect(normal(q(el, "[data-test=labour-count]")!.textContent!)).toBe(
      "⚠ 1 rule broken · All wishes kept",
    ),
  );
});

it("offers Everyone instead of pointing at a missing person row", async () => {
  const el = await mount(
    rotaApi(async (w) => noShifts(w)).api,
    "1280px",
    { area: "station:kitchen" },
    "wt-combobox",
  );
  Object.assign(el, { layout: "person" });
  await el.updateComplete;
  expect(q(el, "[data-test=no-shifts-hint]")).toBeNull();
  expect(q(el, "rota-by-person")).toBeNull();
  q<HTMLElement>(el, "[data-test=unpainted] [data-test=show-everyone]")!.click();
  expect(el.open).toHaveBeenCalledWith("rota", {
    week: "2026-11-30",
    area: "everyone",
    by: "person",
  });
});

it("counts a warning for an inactive employee's shift in Everyone", async () => {
  const client = withWarnings(async (w) => {
    const read = rotaWeek(w);
    read.people = read.people.filter((p) => p.personId !== "ana");
    return read;
  });
  const el = await mount(client.api, "1280px", { area: "everyone" }, "rota-by-person");
  expect(normal(q(el, "[data-test=labour-count]")!.textContent!)).toBe(
    "⚠ 1 rule broken · All wishes kept",
  );
});

it("marks a conflict in another area on the phone only when Person shows that shift", async () => {
  const api = rotaApi(async (w) => {
    const read = rotaWeek(w);
    read.shifts.push({
      ...read.shifts[2]!,
      personId: "ana",
      shiftId: "bar",
      area: read.areas[1]!.area,
    });
    const day = read.days[1]!.businessDay;
    read.absences.push(booked("ana", day));
    return read;
  }).api;
  const el = await mount(api, "390px", { area: "department:restaurant" });
  const marked = () =>
    q(el, '[data-test=strip] [data-day="2026-12-01"]')!.hasAttribute("data-attention");
  expect(marked()).toBe(false);
  Object.assign(el, { layout: "person" });
  await el.updateComplete;
  expect(marked()).toBe(true);
  const clash = q(el, '[data-test=strip] [data-day="2026-12-01"] .dot')!;
  expect(getComputedStyle(clash).backgroundColor).toBe(tokenColour("--wt-color-danger"));
});

it("closes the slot picker when switching layouts in the same area", async () => {
  const el = await mount();
  area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
  await el.updateComplete;
  expect(q(el, "slot-picker")).toBeTruthy();
  Object.assign(el, { layout: "person" });
  await el.updateComplete;
  expect(q(el, "slot-picker")).toBeNull();
});

describe("missing contracts on the rota", () => {
  const notice = (el: View) => el.shadowRoot!.querySelector("[data-test=missing-contracts]");
  async function byRole(read: RotaWeek) {
    const el = await mount(
      rotaApi(async () => read).api,
      "1280px",
      { area: "everyone" },
      "rota-by-person",
    );
    Object.assign(el, { layout: "role" });
    await el.updateComplete;
    return el;
  }
  it("omits a person without planned time from the Role summary", async () => {
    const el = await byRole(rotaWeek());
    expect(notice(el)).toBeNull();
  });
  it("names one person and skips a person with a partial week of contract hours", async () => {
    const read = rotaWeek();
    read.people[1]!.contractedMinutes = 1200;
    read.people[4]!.plannedMinutes = 60;
    const el = await byRole(read);
    expect(notice(el)?.textContent?.trim()).toBe("Ibra has no contract.");
    expect(notice(el)?.querySelector("a")?.getAttribute("href")).toBe("/contracts/person/ibra");
    el.canWrite = false;
    await el.updateComplete;
    expect(notice(el)).toBeNull();
  });
  it("links both people, follows Show and moves the message to the person on published weeks", async () => {
    const read = rotaWeek();
    read.version = { id: "pub", status: "published", changedSincePublished: false };
    read.people[0]!.contractedMinutes = null;
    read.people[4]!.plannedMinutes = 60;
    const el = await byRole(read);
    expect(notice(el)?.textContent?.trim()).toBe("Ana and Ibra have no contract.");
    expect([...notice(el)!.querySelectorAll("a")].map((a) => a.pathname)).toEqual([
      "/contracts/person/ana",
      "/contracts/person/ibra",
    ]);
    el.params = { area: "station:kitchen" };
    await el.updateComplete;
    expect(notice(el)?.textContent?.trim()).toBe("Ana has no contract.");
    Object.assign(el, { layout: "person" });
    await el.updateComplete;
    expect(notice(el)).toBeNull();
    const row = (await everyone(el)).querySelector("[data-person=ana]")!;
    expect(row.querySelector(".hours")?.textContent).toBe("38 h · No contract");
    expect(row.querySelector("wt-row-actions")).toBeTruthy();
  });
  it("joins two linked names using the Spanish conjunction before Ibra", async () => {
    setLocale("es");
    const read = rotaWeek();
    read.people[0]!.contractedMinutes = null;
    read.people[4]!.plannedMinutes = 60;
    const el = await byRole(read);
    expect(notice(el)?.textContent?.trim()).toBe(
      STAFFING_STRINGS.es["staffing.rota.missing_two"].replace("{names}", "Ana e Ibra"),
    );
  });
  it("links the count to Contracts for more than two people", async () => {
    const read = rotaWeek();
    for (const person of read.people.slice(0, 3)) person.contractedMinutes = null;
    read.people[4]!.plannedMinutes = 60;
    const el = await byRole(read);
    expect(notice(el)?.textContent?.trim()).toBe("4 people have no contract.");
    expect(notice(el)?.querySelector("a")?.textContent).toBe("4");
    expect(notice(el)?.querySelector("a")?.getAttribute("href")).toBe("/contracts");
  });
  it("has no summary on the phone and keeps the menu on a published week", async () => {
    const read = rotaWeek();
    read.people[0]!.contractedMinutes = null;
    read.version = { id: "pub", status: "published", changedSincePublished: false };
    const el = await mount(rotaApi(async () => read).api, "390px");
    expect(notice(el)).toBeNull();
    el.params = { area: "everyone" };
    await el.updateComplete;
    const day = el.shadowRoot!.querySelector<LitElement>("rota-day")!;
    await day.updateComplete;
    expect(day.shadowRoot!.querySelector("[data-person=ibra] wt-row-actions")).toBeTruthy();
  });
});

describe("personal warning count", () => {
  const wish = {
    id: "wish",
    personId: "ana",
    kind: "prefers_not" as const,
    weekdays: [2],
    startsAt: null,
    endsAt: null,
    fromDate: null,
    untilDate: null,
  };
  const preference: RosterBreach = {
    kind: "limit",
    source: { kind: "limit" },
    personId: "ana",
    shiftId: "filled",
    businessDay: "2026-12-01",
    preference: true,
    limits: [wish],
  };
  it.each([
    { breaches: [preference], title: "No rules broken · 1 wish not kept", tone: "text-muted" },
    { breaches: [preference, rest], title: "⚠ 1 rule broken · 1 wish not kept", tone: "danger" },
  ])("separates rules from wishes in $title", async ({ breaches, title, tone }) => {
    const rules = workRules();
    rules.limits = [wish];
    const el = await mount(withWarnings(undefined, rules, breaches).api);
    const count = q(el, "[data-test=labour-count]")!;
    expect(normal(count.textContent!)).toBe(title);
    expect(getComputedStyle(count).color).toBe(tokenColour(`--wt-color-${tone}`));
    const wishes = count.lastElementChild!;
    expect(normal(wishes.textContent!)).toBe("· 1 wish not kept");
    expect(getComputedStyle(wishes).color).toBe(tokenColour("--wt-color-warning"));
    expect(q(el, "[data-test=warning-status]")?.textContent).toBe(
      title.replace("⚠ ", "").replace(" · ", ", "),
    );
  });

  it("does not claim a check for a whole-day wish, a later rule or someone else's rule", async () => {
    const rules = workRules(null, {});
    rules.limits = [
      { ...wish, kind: "prefers" },
      { ...wish, id: "later", fromDate: "2026-12-07" },
      { ...wish, id: "other", personId: "other" },
    ];
    const el = await mount(withWarnings(undefined, rules, []).api);
    expect(q(el, "[data-test=labour-count]")).toBeNull();
  });

  it("shows the two clear counts for a checked personal limit without a contract, only in its week", async () => {
    for (const untilDate of ["2026-11-29", "2026-12-06"]) {
      const rules = workRules(null, {});
      rules.limits = [{ ...wish, kind: "cannot", weekdays: [0], untilDate }];
      const el = await mount(withWarnings(undefined, rules, []).api);
      expect(q(el, "[data-test=labour-count]")?.textContent).toBe(
        untilDate === "2026-12-06" ? "No rules broken · All wishes kept" : undefined,
      );
    }
  });
});

it("counts and shows a shift after the only contract ended", async () => {
  const rules = workRules(null, { ana: 2400 });
  const endedOn = "2026-11-29";
  rules.contracts[0]!.endDate = endedOn;
  const read = rotaWeek();
  read.people[0]!.contractOutsideWeek = true;
  read.people[0]!.contractedMinutes = null;
  const client = withWarnings(async () => read, rules, [
    {
      kind: "outside_contract",
      shiftId: "filled",
      personId: "ana",
      businessDay: "2026-12-01",
      source: { kind: "contract" },
      endedOn,
    },
  ]);
  const el = await mount(client.api, "1280px", { area: "everyone" }, "rota-by-person");
  const root = await everyone(el);
  expect(normal(q(el, "[data-test=labour-count]")?.textContent ?? "")).toBe(
    "⚠ 1 rule broken · All wishes kept",
  );
  expect(root.querySelector("[data-shift=filled]")!.textContent).toContain(
    "Contract ended on 29\u00a0Nov 2026.",
  );
  expect.soft(root.querySelector("[data-person=ana] .hours")?.textContent).toBe("38 h");
  Object.assign(el, { layout: "role" });
  await el.updateComplete;
  expect(q(el, "[data-test=missing-contracts]")).toBeNull();
});

describe("time off on the rota", () => {
  const balances = [
    {
      personId: "marc",
      totalMinutes: 540,
      owed: [
        { minutes: 240, by: "2026-12-28" },
        { minutes: 300, by: "2026-12-29" },
      ],
    },
    { personId: "joan", totalMinutes: -360, owed: [] },
    {
      personId: "laia",
      totalMinutes: 30,
      owed: [
        { minutes: 15, by: "2026-11-29" },
        { minutes: 15, by: "2026-11-29" },
      ],
    },
  ];
  function withBalances(rows = balances) {
    return new StaffingApi(async <T>(url: string) => {
      if (url.includes("/staffing/rota?")) return rotaWeek() as T;
      if (url.includes("/roster/breaches?")) return { breaches: [], rules: workRules({}, {}) } as T;
      if (url === "/management-api/roster/time-off?week=2026-11-30") return rows as T;
      throw new Error(url);
    });
  }
  it.each([
    ["1280px", "rota-by-person"],
    ["358px", "rota-day"],
  ])(
    "shows only past and next four weeks under names at %s without adding warnings",
    async (width, grid) => {
      const el = await mount(withBalances(), width, { area: "everyone" }, grid);
      const root = el.shadowRoot!.querySelector(grid)!.shadowRoot!;
      const row = (id: string) => root.querySelector('[data-person="' + id + '"]')!.textContent!;
      await expect.poll(() => row("marc")).toContain("4\u00a0h off owed by 28\u00a0Dec");
      const due = [...root.querySelectorAll("small")].find((line) =>
        line.textContent?.includes("off owed"),
      )!;
      expect(getComputedStyle(due).fontWeight).toBe("400");
      expect(row("marc")).not.toContain("29\u00a0Dec");
      expect(row("laia")).toContain("30\u00a0min of time off were due by 29\u00a0Nov");
      expect(row("joan")).not.toContain("make up");
      expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeNull();
      el.canWrite = false;
      await expect.poll(() => row("marc")).not.toContain("off owed");
    },
  );
  it("uses the singular for an overdue hour or minute", async () => {
    const api = withBalances([
      {
        personId: "laia",
        totalMinutes: 61,
        owed: [
          { minutes: 60, by: "2026-11-28" },
          { minutes: 1, by: "2026-11-29" },
        ],
      },
    ]);
    const el = await mount(api, "1280px", { area: "everyone" }, "rota-by-person");
    const root = await everyone(el);
    const row = () => normal(root.querySelector('[data-person="laia"]')!.textContent!);
    await expect.poll(row).toContain("1 h of time off was due by 28 Nov");
    expect(row()).toContain("1 min of time off was due by 29 Nov");
  });
  it("shows the total and first deadline or hours to make up when choosing a person", async () => {
    const el = await mount(withBalances());
    area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<LitElement>("slot-picker")!;
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "9\u00a0h off owed, of which 4\u00a0h by 28\u00a0Dec",
    );
    expect(picker.shadowRoot!.querySelector("[data-person=laia]")!.textContent).toContain(
      "30\u00a0min off owed, by 29\u00a0Nov",
    );
    expect(picker.shadowRoot!.querySelector("[data-person=joan]")!.textContent).toContain(
      "6\u00a0h to make up",
    );
  });
});

it.each(["role", "person"])("opens Ana's hours from the %s warning list", async (by) => {
  const { api, request } = withWarnings(undefined, workRules(), [
    {
      kind: "exceeds_weekly_max",
      personId: "ana",
      weekStart: "2026-11-30",
      plannedMinutes: 480,
      maxMinutes: 300,
      source: { kind: "contract" },
    },
  ]);
  const original = request.getMockImplementation()!;
  const cost = { totalCents: 10000, lines: [], leftOut: [] };
  request.mockImplementation(async (...args) =>
    args[0].includes("/roster/cost")
      ? ({ week: cost, people: { ana: cost }, days: {} } as never)
      : original(...args),
  );
  const el = await mount(api);
  Object.assign(el, { layout: by, canSeePay: by === "person" });
  await el.updateComplete;
  q<HTMLElement>(el, ".labour")!.click();
  await el.updateComplete;
  const hours = q<HTMLElement>(el, ".person-warnings button");
  expect.soft(hours!.getAttribute("aria-haspopup")).toBe("dialog");
  expect.soft(getComputedStyle(hours!).textDecorationStyle).toBe("dotted");
  expect(hours).toBeTruthy();
  expect(hours!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  const closed = new Promise<boolean>((resolve) => {
    q(el, "[data-test=warnings]")!.addEventListener(
      "wt-close",
      () => {
        resolve(!q(el, "rota-popup rota-cost"));
      },
      { once: true },
    );
  });
  hours!.click();
  expect(await closed).toBe(true);
  await expect.poll(() => q(el, "rota-cost")?.closest("rota-popup")?.shown).toBe(true);
  const detail = q(el, "rota-popup rota-cost")!;
  expect(detail).toHaveProperty("person.personId", "ana");
  expect(detail).toHaveProperty("cost", by === "person" ? cost : undefined);
  detail.closest("rota-popup")!.hide();
  if (by === "role") {
    area(el).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await expect.poll(() => q(el, "slot-picker")?.closest("rota-popup")?.shown).toBe(true);
    q<LitElement>(el, "slot-picker")!
      .shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!
      .click();
    await expect.poll(() => q(el, "slot-picker")).toBeNull();
  }
});

it("leaves missing shifts, former staff hours and published weeks as text", async () => {
  for (const mode of ["missing", "published", "read-only"]) {
    const { api } = withWarnings(
      async (w) => {
        const read = rotaWeek(w);
        if (mode === "published")
          read.version = { id: "pub", status: "published", changedSincePublished: false };
        else if (mode === "missing") {
          read.people = read.people.filter((p) => p.personId !== "ana");
          read.shifts = [];
        }
        return read;
      },
      workRules(),
      [
        rest,
        {
          kind: "exceeds_daily_max",
          personId: "ana",
          businessDay: "2026-12-01",
          plannedMinutes: 600,
          maxMinutes: 540,
          source: barProfile,
        },
      ],
    );
    const el = await mount(api, "1280px", { area: "everyone" }, "rota-by-person");
    el.canWrite = mode !== "read-only";
    await el.updateComplete;
    q<HTMLElement>(el, ".labour")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll(".person-warnings li")).toHaveLength(2);
    expect(q(el, ".person-warnings :is(a,button)")).toBeNull();
    el.remove();
  }
});

it("keeps a days-off rule plain beside the shift that breaks a rest rule", async () => {
  const el = await mount(
    withWarnings(undefined, workRules(), [
      rest,
      {
        kind: "days_off",
        personId: "ana",
        weekStart: "2026-11-30",
        pattern: "two_days",
        source: barProfile,
      },
    ]).api,
  );
  q<HTMLElement>(el, ".labour")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll(".person-warnings li")).toHaveLength(2);
  expect(q(el, ".person-warnings a")).toBeTruthy();
  expect(q(el, ".person-warnings button")).toBeNull();
  const rows = el.shadowRoot!.querySelectorAll(".person-warnings li");
  expect(rows[0]!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(getComputedStyle(rows[1]!).marginTop).toBe("0px");
});
