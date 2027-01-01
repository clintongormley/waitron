import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { applyTokens } from "@waitron/ui";
import { LiveData, setLocale } from "@waitron/dashboard-kit";
import { barProfile, rotaApi, rotaWeek } from "../testing/rota-fixture.js";
import type { RotaWeek } from "../staffing-types.js";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import type { PublishDialog } from "./publish-dialog.js";
import "./rota-view.js";
import { STAFFING_STRINGS, tf } from "./strings.js";
const frames: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  frames.splice(0).forEach((f) => f.remove());
  setLocale("en");
});
type View = LitElement & {
  api: ReturnType<typeof rotaApi>["api"];
  week: string;
  params: Record<string, string>;
  canWrite: boolean;
  open: ReturnType<typeof vi.fn>;
};
async function mount(
  published = false,
  width = "1280px",
  prepare: (week: RotaWeek) => RotaWeek = (r) => r,
  live?: LiveData,
) {
  const frame = document.createElement("div");
  frame.style.width = width;
  frames.push(frame);
  document.body.append(frame);
  applyTokens(frame);
  const el = document.createElement("staffing-rota") as View;
  const client = rotaApi(async (w) => {
    const r = rotaWeek(w);
    if (published) r.version = { id: "pub", status: "published", changedSincePublished: false };
    return prepare(r);
  }, live);
  el.api = client.api;
  el.week = "2026-11-30";
  el.params = { area: "everyone" };
  el.canWrite = true;
  el.open = vi.fn();
  frame.append(el);
  const drawn = parseInt(width) < 560 ? "rota-day" : "rota-by-person";
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector(drawn)).toBeTruthy());
  const grid = el.shadowRoot!.querySelector<
    LitElement & { week: RotaWeek; breaches: RosterBreach[] }
  >(drawn)!;
  await grid.updateComplete;
  return { el, grid, root: grid.shadowRoot!, request: client.request };
}
type Menu = LitElement & { personId: string; businessDay: string };
async function menu(el: LitElement) {
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("rota-popup > rota-open-slots")).toBeTruthy(),
  );
  const found = el.shadowRoot!.querySelector<Menu>("rota-open-slots")!;
  await found.updateComplete;
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("rota-popup")!
        .shadowRoot!.querySelector("[popover]")!
        .matches(":popover-open"),
    ).toBe(true),
  );
  return found;
}
const dayAdd = (root: ShadowRoot, person: string, day: string) =>
  root.querySelector<HTMLElement>(
    `[data-person=${person}] [data-day="${day}"] [data-test=day-add]`,
  )!;
async function useViewport(width: number, height: number) {
  const before = [innerWidth, innerHeight] as const;
  await page.viewport(width, height);
  await vi.waitFor(() => expect(innerWidth).toBe(width));
  onTestFinished(() => page.viewport(...before));
}
describe("the Rota by person", () => {
  it.each(["1280px", "390px"])("shows leave on an otherwise empty day at %s", async (width) => {
    const { root } = await mount(false, width, (week) => {
      week.absences = [
        {
          id: "leave-ibra",
          kind: "leave",
          personId: "ibra",
          startsOn: week.week,
          endsOn: week.week,
        },
      ];
      return week;
    });
    const row = root.querySelector("[data-person=ibra]")!;
    if (width === "390px") {
      expect(row.querySelector(".person-label")!.textContent).toContain("On leave");
    } else {
      expect(row.querySelector('[data-day="2026-11-30"]')!.textContent).toContain("On leave");
      expect(row.querySelector('[data-day="2026-12-01"]')!.textContent).not.toContain("On leave");
    }
    expect(root.querySelector("[data-person=ana]")!.textContent).not.toContain("On leave");
  });

  it("lists each person with staff roles, contract hours, shifts and business-day overflow", async () => {
    const { root } = await mount();
    expect([...root.querySelectorAll("th[scope=row]")].map((e) => e.textContent)).toHaveLength(5);
    expect(root.querySelector("[data-person=ana] th")!.textContent).not.toContain("Head chef");
    expect(root.querySelector("[data-person=joan]")!.textContent).toContain("41 / 40 h");
    expect(root.querySelector("[data-shift=filled]")!.textContent).toContain("09:00–17:00");
    expect(root.querySelector("[data-shift=filled]")!.textContent).toContain("Kitchen · Head chef");
    expect(root.querySelector("[data-shift=unlinked]")!.textContent).toContain(
      "belongs to the previous week",
    );
  });
  it("places shift warnings, daily warnings and week warnings on their named targets", async () => {
    const { grid, root } = await mount();
    grid.breaches = [
      {
        kind: "rest_too_short",
        personId: "ana",
        shiftId: "filled",
        previousShiftId: "past",
        businessDay: "2026-12-01",
        startsAt: "2026-12-01T08:00:00Z",
        startsOffsetMinutes: 60,
        restMinutes: 540,
        requiredMinutes: 720,
        source: barProfile,
      },
      {
        kind: "split_gap_too_long",
        personId: "ana",
        businessDay: "2026-12-01",
        shiftId: "filled",
        gapMinutes: 300,
        maxMinutes: 240,
        source: barProfile,
      },
      {
        kind: "split_not_allowed",
        personId: "ana",
        businessDay: "2026-12-01",
        shiftId: "filled",
        source: barProfile,
      },
      {
        kind: "exceeds_daily_max",
        personId: "ana",
        businessDay: "2026-12-01",
        plannedMinutes: 600,
        maxMinutes: 540,
        source: barProfile,
      },
      {
        kind: "days_off",
        personId: "joan",
        weekStart: "2026-11-30",
        pattern: "two_together",
        source: barProfile,
      },
      {
        kind: "exceeds_weekly_max",
        personId: "joan",
        weekStart: "2026-11-30",
        plannedMinutes: 2460,
        maxMinutes: 2400,
        source: barProfile,
      },
    ];
    await grid.updateComplete;
    const shift = root.querySelector("[data-shift=filled]")!.textContent!;
    const rest = root.querySelector<HTMLElement>("[data-shift=filled] .danger")!;
    rest.style.cssText =
      "display:block;width:2ch;overflow-wrap:normal;font:14px monospace;line-height:20px";
    const range = document.createRange();
    range.selectNodeContents(rest);
    const lines = [...range.getClientRects()];
    expect(lines[0]!.width).toBeGreaterThan(20);
    expect(root.querySelector("[data-person=joan] th")!.textContent).toContain(
      "No 2 days off together. Bar.",
    );
    expect(shift).toContain("9 h rest");
    expect(shift).toContain("5 h between parts. Bar: at most 4 h.");
    expect(shift).toContain("Split shift. Bar: not allowed.");
    expect(root.querySelector('[data-person=ana] [data-day="2026-12-01"]')!.textContent).toContain(
      "Bar: at most 9 h",
    );
    const hours = root.querySelector("[data-person=joan] th .hours")!;
    expect(hours.textContent).toContain("41 / 40 h · 1 h over the limit");
    const warning = hours.querySelector(".danger")!;
    hours.setAttribute("style", "display:block;width:17ch;font:14px monospace");
    expect(warning.getClientRects()).toHaveLength(1);
    expect(getComputedStyle(warning).fontWeight).toBe("400");
    expect(getComputedStyle(warning).color).toBe(
      getComputedStyle(root.querySelector("[data-shift=filled] .danger")!).color,
    );
    expect(root.querySelector("[data-person=marc]")!.textContent).not.toContain("9 h rest");
    grid.breaches = [
      {
        kind: "exceeds_weekly_max",
        personId: "joan",
        weekStart: grid.week.week,
        plannedMinutes: 2460,
        maxMinutes: 2400,
        source: { kind: "contract" },
        allowance: { minutes: 183 * 60, limitMinutes: 182 * 60, source: barProfile },
      },
    ];
    await grid.updateComplete;
    expect(root.querySelector("[data-person=joan] th")!.textContent).toContain(
      "183 extra hours to give back this year. Bar: up to 182 h.",
    );
  });
  it("opens prefilled new shifts and existing shifts, preserving the view in week navigation", async () => {
    const { el, root } = await mount();
    root
      .querySelector<HTMLElement>('[data-person=ana] [data-day="2026-12-04"] [data-test=day-add]')!
      .click();
    (await menu(el)).shadowRoot!.querySelector<HTMLElement>("[data-test=another-shift]")!.click();
    await el.updateComplete;
    const editor = el.shadowRoot!.querySelector<
      LitElement & { businessDay: string; personId: string; shiftId?: string }
    >("rota-shift-dialog")!;
    await editor.updateComplete;
    expect(editor.businessDay).toBe("2026-12-04");
    expect(editor.personId).toBe("ana");
    expect(editor.shiftId).toBeUndefined();
    el.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    expect(el.open).toHaveBeenCalledWith("rota", { week: "2026-12-07", area: "everyone" });
  });
  it("offers no add or edit controls in a published week", async () => {
    const { root } = await mount(true);
    expect(root.querySelector("button[data-shift], a[data-shift]")).toBeNull();
    expect(root.querySelector("[data-test=day-add]")).toBeNull();
  });
  it("keeps the week controls within a 320px phone even with longer translated titles", async () => {
    const { el } = await mount(false, "320px");
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
  });
  it("at 390px Everyone's one day fits within the view", async () => {
    const { el, grid } = await mount(false, "390px");
    expect(grid.localName).toBe("rota-day");
    expect(el.shadowRoot!.querySelector("rota-by-person")).toBeNull();
    expect(grid.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
  });
  it.each(["1280px"])("contains its scrolling grid at %s", async (width) => {
    const { grid, root } = await mount(false, width);
    expect(grid.getBoundingClientRect().width).toBeLessThanOrEqual(parseInt(width));
    const scroll = root.querySelector<HTMLElement>("[data-test=grid-scroll]")!;
    expect(scroll.clientWidth).toBeLessThanOrEqual(parseInt(width));
    if (width === "1280px") expect(scroll.scrollWidth).toBe(scroll.clientWidth);
  });
});

it("offers only the Show menu, set to Everyone, in the all-areas person view", async () => {
  const { el } = await mount();
  const boxes =
    el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox");
  expect(boxes).toHaveLength(1);
  expect(boxes[0]!.getAttribute("name")).toBe("area");
  expect(boxes[0]!.value).toBe("everyone");
  expect(el.shadowRoot!.querySelector("[data-test=by-area]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=by-person]")).toBeNull();
});

it("counts every area's open slots in the person view", async () => {
  const { el } = await mount(false, "1280px", (r) => {
    r.days[4]!.areas.push({
      area: r.areas[1]!.area,
      match: {
        slots: [
          {
            slot: {
              ...r.days[4]!.areas[0]!.match.slots[0]!.slot,
              key: "restaurant",
              area: r.areas[1]!.area,
            },
            status: { kind: "unfilled" },
          },
        ],
        over: [],
      },
    });
    return r;
  });
  expect(el.shadowRoot!.querySelector("[data-test=attention]")!.textContent).toContain(
    "2 unfilled",
  );
});
it("shows a daily warning once on its calendar date when the shift starts before changeover", async () => {
  const { grid, root } = await mount();
  grid.week = {
    ...grid.week,
    shifts: grid.week.shifts.map((s) =>
      s.shiftId === "filled"
        ? { ...s, businessDay: "2026-11-30", startsAt: "2026-12-01T00:00:00Z" }
        : s,
    ),
  };
  grid.breaches = [
    {
      kind: "exceeds_daily_max",
      personId: "ana",
      businessDay: "2026-12-01",
      plannedMinutes: 600,
      maxMinutes: 540,
      source: barProfile,
    },
  ];
  await grid.updateComplete;
  expect(
    root.querySelector('[data-person=ana] [data-day="2026-11-30"]')!.textContent,
  ).not.toContain("Bar: at most 9 h");
  expect(root.querySelector('[data-person=ana] [data-day="2026-12-01"]')!.textContent).toContain(
    "Bar: at most 9 h",
  );
});
it("Everyone's day headers name their attention across areas and a closed day reads Closed once", async () => {
  const { root } = await mount();
  const head = (day: string) =>
    root.querySelector(`th[data-day-head="${day}"]`)!.textContent!.replace(/\s+/g, " ");
  expect(head("2026-12-04")).toContain("1 unfilled");
  expect(head("2026-12-03")).toContain("1 not needed");
  expect(head("2026-11-30")).toContain("Closed");
  expect([...root.querySelectorAll("td")].filter((c) => c.textContent!.includes("Closed"))).toEqual(
    [],
  );
});
it("a grid reports a target it does not draw", async () => {
  const { el, grid } = await mount();
  const people = grid as unknown as { focusTarget(t: object): boolean };
  expect(people.focusTarget({ businessDay: "2026-12-04", slotKey: "empty" })).toBe(false);
  expect(people.focusTarget({ businessDay: "2026-12-04", shiftId: "gone" })).toBe(false);
  el.params = { area: "station:kitchen" };
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-by-role")).toBeTruthy());
  const byArea = el.shadowRoot!.querySelector("rota-by-role") as unknown as {
    focusTarget(t: object): boolean;
  };
  expect(byArea.focusTarget({ businessDay: "2026-12-04", slotKey: "gone" })).toBe(false);
  expect(byArea.focusTarget({ businessDay: "2026-12-04", slotKey: "empty" })).toBe(true);
});
it("rows follow each person's first staff role, then name", async () => {
  const { root } = await mount();
  expect(
    [...root.querySelectorAll<HTMLElement>("[data-person]")].map((r) => r.dataset.person),
  ).toEqual(["ana", "marc", "joan", "laia", "ibra"]);
});
it("each card carries its staff role's colour, its time, its area and staff role, and keeps its warnings", async () => {
  const { root, grid } = await mount();
  const filled = root.querySelector<HTMLElement>("[data-shift=filled]")!;
  const swatch = filled.querySelector<HTMLElement>(".swatch")!;
  expect(swatch.dataset.colour).toBe("purple");
  const probe = document.createElement("span");
  probe.style.background = "var(--wt-color-palette-purple)";
  frames[0]!.append(probe);
  const painted = getComputedStyle(swatch).backgroundColor;
  expect(painted).toBe(getComputedStyle(probe).backgroundColor);
  expect(painted).not.toBe("rgba(0, 0, 0, 0)");
  expect(filled.textContent).toContain("09:00–17:00");
  expect(filled.textContent).toContain("Kitchen · Head chef");
  expect(root.querySelector("[data-shift=part] .swatch")!.getAttribute("data-colour")).toBe(
    "green",
  );
  expect(root.querySelector("[data-shift=over]")!.textContent).toContain("not needed");
  expect(root.querySelector("[data-shift=part]")!.textContent!.replace(/\s+/g, " ")).toContain(
    "uncovered 14:00–17:00",
  );
  expect(root.querySelector("[data-shift=filled]")!.textContent).not.toContain("uncovered");
  expect(root.querySelector("[data-shift=unlinked] .swatch")).toBeNull();
  grid.breaches = [
    {
      kind: "split_not_allowed",
      personId: "ana",
      businessDay: "2026-12-01",
      shiftId: "filled",
      source: barProfile,
    },
  ];
  await grid.updateComplete;
  expect(root.querySelector("[data-shift=filled]")!.textContent).toContain(
    "Split shift. Bar: not allowed.",
  );
});
it("a card lists every uncovered time of its shift across the week in reading order, and is over when any day lists it over", async () => {
  const { root } = await mount(false, "1280px", (r) => {
    const part = r.days[1]!.areas[0]!.match.slots[1]!;
    if (part.status.kind === "partly_uncovered")
      part.status.uncovered = [
        { start: 0, end: 60 },
        { start: 480, end: 660 },
      ];
    r.days[2]!.cutover = "05:00";
    r.days[2]!.areas[0]!.match.slots.push({
      slot: { ...part.slot, key: "part-late", businessDay: r.days[2]!.businessDay },
      status: {
        kind: "partly_uncovered",
        shiftId: "part",
        outsideRole: false,
        uncovered: [{ start: 1200, end: 1260 }],
      },
    });
    r.days[5]!.areas[0]!.match.over = ["part"];
    return r;
  });
  const card = root.querySelector<HTMLElement>("[data-person=joan] [data-shift=part]")!;
  expect(card.textContent!.replace(/\s+/g, " ")).toContain(
    "uncovered 06:00–07:00, 14:00–17:00, 01:00–02:00",
  );
  expect(card.textContent).toContain("not needed");
  expect(card.dataset.kind).toBe("over");
  expect(root.querySelector<HTMLElement>("[data-shift=filled]")!.dataset.kind).toBeUndefined();
});
it("does not mark casual staff over a zero-hour contract", async () => {
  const { root } = await mount(false, "1280px", (week) => {
    week.people.find((p) => p.personId === "joan")!.contractedMinutes = 0;
    return week;
  });
  const row = root.querySelector("[data-person=joan] th")!;
  expect(row.textContent).toContain("41 h");
  expect(row.textContent).not.toContain("/ 0 min");
  expect(row.textContent).not.toContain("extra");
  expect(row.querySelector(".danger")).toBeNull();
});
it("keeps hours plain when the rules allow extra time", async () => {
  const { root } = await mount();
  const joan = root.querySelector("[data-person=joan] th")!;
  expect(joan.textContent).not.toContain("Sous chef");
  expect(joan.textContent).toContain("41 / 40 h · 1 h extra");
  for (const person of ["joan", "ana", "ibra"]) {
    const hours = root.querySelector(`[data-person=${person}] .hours`)!;
    expect(getComputedStyle(hours).fontWeight).toBe("400");
    expect(hours.querySelector(".danger")).toBeNull();
  }
});
it("names its scrolling grid Everyone", async () => {
  const { root } = await mount();
  expect(root.querySelector("[data-test=grid-scroll]")!.getAttribute("aria-label")).toBe(
    "Everyone",
  );
});

describe("filling the rota from Everyone", () => {
  const normal = (s: string) => s.replace(/\s+/g, " ").trim();
  it("the empty part of a day always shows + Add shift, named with the person and day", async () => {
    const { root } = await mount();
    const add = dayAdd(root, "marc", "2026-12-04");
    expect(normal(add.textContent!)).toBe("+ Add shift");
    expect(add.getAttribute("aria-label")).toBe("Add shift: Marc, Fri 4 Dec");
    expect(getComputedStyle(add).opacity).toBe("1");
    await userEvent.hover(add);
    expect(getComputedStyle(add).opacity).toBe("1");
    const cell = root.querySelector('[data-person=ana] [data-day="2026-12-01"]')!;
    const inCell = cell.querySelector("[data-test=day-add]")!.getBoundingClientRect();
    expect(inCell.top).toBeGreaterThanOrEqual(
      cell.querySelector("[data-shift=filled]")!.getBoundingClientRect().bottom,
    );
    expect(cell.getBoundingClientRect().bottom - inCell.bottom).toBeLessThanOrEqual(
      parseFloat(getComputedStyle(cell).paddingBottom) + 1,
    );
    setLocale("es");
    const es = await mount();
    const spanish = dayAdd(es.root, "marc", "2026-12-04");
    expect(normal(spanish.textContent!)).toBe(STAFFING_STRINGS.es["staffing.rota.add_here"]);
    expect(spanish.getAttribute("aria-label")).toBe(
      tf("staffing.rota.add_label_person", { name: "Marc", day: "vie 4 dic" }, "es"),
    );
  });
  it("clicking the empty part of a day opens that day's open slots beside it, and choosing one fills it for that person", async () => {
    await useViewport(1280, 900);
    const { el, root, request } = await mount();
    const add = dayAdd(root, "marc", "2026-12-04");
    await userEvent.click(add);
    const found = await menu(el);
    expect(found.personId).toBe("marc");
    expect(found.businessDay).toBe("2026-12-04");
    expect(el.shadowRoot!.querySelector("rota-popup")!.heading).toBe("Fri 4 Dec · Marc");
    const popup = el
      .shadowRoot!.querySelector("rota-popup")!
      .shadowRoot!.querySelector("[popover]")!
      .getBoundingClientRect();
    const at = add.getBoundingClientRect();
    expect(Math.abs(popup.top - at.top)).toBeLessThanOrEqual(1);
    expect(Math.max(popup.left - at.right, at.left - popup.right)).toBeCloseTo(4, 0);
    found.shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull());
    expect(request).toHaveBeenCalledWith("/management-api/staffing/rota/shifts", "POST", {
      week: "2026-11-30",
      businessDay: "2026-12-04",
      area: { kind: "station", id: "kitchen" },
      staffRoleId: "sous",
      startsAt: "09:00",
      endsAt: "17:00",
      personId: "marc",
    });
    await vi.waitFor(() => expect(root.activeElement).toBe(dayAdd(root, "marc", "2026-12-04")));
  });
  it("a refused fill stays in the menu beside its day, and once the menu is dismissed shows under the bar", async () => {
    await useViewport(1280, 900);
    const { el, root, request } = await mount();
    const original = request.getMockImplementation()!;
    let refuse!: (e: unknown) => void;
    request.mockImplementation((async (path: string, method: string, body: unknown) => {
      if (method === "POST" && path.endsWith("/rota/shifts"))
        return new Promise((_, reject) => (refuse = reject));
      return original(path, method, body);
    }) as unknown as typeof original);
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    let found = await menu(el);
    found.shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await vi.waitFor(() => expect(refuse).toBeTypeOf("function"));
    await vi.waitFor(() => expect((root.host as HTMLElement).inert).toBe(true));
    onTestFinished(() => scrollTo(0, 0));
    const spacer = document.createElement("div");
    spacer.style.height = "3000px";
    frames[0]!.append(spacer);
    const cell = dayAdd(root, "marc", "2026-12-04");
    const before = cell.getBoundingClientRect().top;
    scrollTo(0, 30);
    await vi.waitFor(() => {
      expect(cell.getBoundingClientRect().top).toBeLessThan(before - 1);
      expect(
        Math.abs(
          el
            .shadowRoot!.querySelector("rota-popup")!
            .shadowRoot!.querySelector("[popover]")!
            .getBoundingClientRect().top - cell.getBoundingClientRect().top,
        ),
      ).toBeLessThanOrEqual(1);
    });
    expect(el.shadowRoot!.querySelector("rota-open-slots")).toBe(found);
    refuse({ code: "connection.failed" });
    await vi.waitFor(() =>
      expect(found.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
        "Could not fill the slot",
      ),
    );
    await vi.waitFor(() => expect((root.host as HTMLElement).inert).toBe(false));
    expect(dayAdd(root, "marc", "2026-12-04")).toBe(cell);
    const popupBox = () =>
      el
        .shadowRoot!.querySelector("rota-popup")!
        .shadowRoot!.querySelector("[popover]")!
        .getBoundingClientRect();
    await vi.waitFor(() =>
      expect(
        Math.abs(popupBox().top - dayAdd(root, "marc", "2026-12-04").getBoundingClientRect().top),
      ).toBeLessThanOrEqual(1),
    );
    expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
    refuse = undefined as unknown as typeof refuse;
    found.shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await vi.waitFor(() => expect(refuse).toBeTypeOf("function"));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull());
    refuse({ code: "connection.failed" });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-banner")?.message).toContain(
        "Could not fill the slot",
      ),
    );
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    found = await menu(el);
    expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
  });
  it("Another shift… opens the shift editor for that person and day", async () => {
    const { el, root } = await mount();
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    (await menu(el)).shadowRoot!.querySelector<HTMLElement>("[data-test=another-shift]")!.click();
    const editor = el.shadowRoot!.querySelector<
      LitElement & { open: boolean; businessDay: string; personId: string; shiftId?: string }
    >("rota-shift-dialog")!;
    await vi.waitFor(() => expect(editor.open).toBe(true));
    expect(editor.businessDay).toBe("2026-12-04");
    expect(editor.personId).toBe("marc");
    expect(editor.shiftId).toBeUndefined();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull());
  });
  it("closes the open-slots menu when its week is published on another screen", async () => {
    const live = new LiveData();
    let published = false;
    const { el, root } = await mount(
      false,
      "1280px",
      (r) => {
        if (published) r.version = { id: "pub", status: "published", changedSincePublished: false };
        return r;
      },
      live,
    );
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    await menu(el);
    published = true;
    live.invalidate([{ type: "roster_versions" }]);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull());
  });
  it("closes the open-slots menu when its last offered slot is filled on another screen, and keeps a menu that offered none", async () => {
    const live = new LiveData();
    let filled = false;
    const { el, root } = await mount(
      false,
      "1280px",
      (r) => {
        if (filled)
          r.days[4]!.areas[0]!.match.slots[0]!.status = {
            kind: "filled",
            shiftId: "filled",
            outsideRole: false,
          };
        return r;
      },
      live,
    );
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    await menu(el);
    filled = true;
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull());

    await userEvent.click(dayAdd(root, "marc", "2026-12-02"));
    const none = await menu(el);
    expect(none.shadowRoot!.querySelector("[data-slot]")).toBeNull();
    const before = (none as unknown as { week: RotaWeek }).week;
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() => expect((none as unknown as { week: RotaWeek }).week).not.toBe(before));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("rota-open-slots")).toBe(none);
    expect(none.businessDay).toBe("2026-12-02");
  });
  it("closes the open-slots menu when its person leaves the rota on another screen, and keeps it when someone else leaves", async () => {
    const live = new LiveData();
    const gone = new Set<string>();
    const { el, root } = await mount(
      false,
      "1280px",
      (r) => {
        r.people = r.people.filter((p) => !gone.has(p.personId));
        r.shifts = r.shifts.filter((s) => !gone.has(s.personId));
        return r;
      },
      live,
    );
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    const found = await menu(el);
    gone.add("ibra");
    live.invalidate([{ type: "persons" }]);
    await vi.waitFor(() => expect(root.querySelector("[data-person=ibra]")).toBeNull());
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("rota-open-slots")).toBe(found);
    gone.add("marc");
    live.invalidate([{ type: "persons" }]);
    await vi.waitFor(() => expect(root.querySelector("[data-person=marc]")).toBeNull());
    expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull();
  });
  it("closes the open-slots menu when its person leaves the rota while a fill from it is in flight", async () => {
    const live = new LiveData();
    const gone = new Set<string>();
    const { el, root, request } = await mount(
      false,
      "1280px",
      (r) => {
        r.people = r.people.filter((p) => !gone.has(p.personId));
        r.shifts = r.shifts.filter((s) => !gone.has(s.personId));
        return r;
      },
      live,
    );
    const original = request.getMockImplementation()!;
    let refuse!: (e: unknown) => void;
    request.mockImplementation((async (path: string, method: string, body: unknown) => {
      if (method === "POST" && path.endsWith("/rota/shifts"))
        return new Promise((_, reject) => (refuse = reject));
      return original(path, method, body);
    }) as unknown as typeof original);
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    (await menu(el)).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await vi.waitFor(() => expect(refuse).toBeTypeOf("function"));
    gone.add("marc");
    live.invalidate([{ type: "persons" }]);
    await vi.waitFor(() => expect(root.querySelector("[data-person=marc]")).toBeNull());
    expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull();
    refuse({ code: "connection.failed" });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-banner")?.message).toContain(
        "Could not fill the slot",
      ),
    );
  });
  it("a fill that settles while focus is on another control leaves focus there", async () => {
    const { el, root, request } = await mount();
    const original = request.getMockImplementation()!;
    let accept!: (v: unknown) => void;
    request.mockImplementation((async (path: string, method: string, body: unknown) => {
      if (method === "POST" && path.endsWith("/rota/shifts"))
        return new Promise((resolve) => (accept = resolve));
      return original(path, method, body);
    }) as unknown as typeof original);
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "elsewhere";
    frames[0]!.append(elsewhere);
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    (await menu(el)).shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.click();
    await vi.waitFor(() => expect(accept).toBeTypeOf("function"));
    elsewhere.focus();
    accept({ shiftId: "new" });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeNull());
    await vi.waitFor(() => expect((root.host as HTMLElement).inert).toBe(false));
    expect(dayAdd(root, "marc", "2026-12-04")).toBeTruthy();
    await el.updateComplete;
    await new Promise(requestAnimationFrame);
    expect(document.activeElement).toBe(elsewhere);
    expect(root.activeElement).toBeNull();
  });
  it("a day picked before the previous day's menu has drawn shows only the newer day's menu", async () => {
    const { el, root } = await mount();
    const popup = el.shadowRoot!.querySelector("rota-popup")!;
    const show = vi.spyOn(popup, "show");
    const ana = dayAdd(root, "ana", "2026-12-03");
    dayAdd(root, "marc", "2026-12-04").click();
    await el.updateComplete;
    // Marc's menu has been asked for but has not drawn yet: pick another day now.
    ana.click();
    const found = await menu(el);
    expect([found.personId, found.businessDay]).toEqual(["ana", "2026-12-03"]);
    expect(show.mock.calls).toEqual([[ana]]);
  });
  it("clicking another day while a menu is open opens that day's menu", async () => {
    await useViewport(1280, 900);
    const { el, root } = await mount();
    await userEvent.click(dayAdd(root, "marc", "2026-12-04"));
    await menu(el);
    await userEvent.click(dayAdd(root, "ana", "2026-12-03"));
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    const found = await menu(el);
    expect([found.personId, found.businessDay]).toEqual(["ana", "2026-12-03"]);
    expect(normal(found.shadowRoot!.querySelector("[data-test=open-title]")!.textContent!)).toBe(
      "Thu 3 Dec · Ana",
    );
  });
});

it("a hidden job role keeps its name and outside-role warning on an existing shift", async () => {
  const { root } = await mount(false, "1280px", (r) => ({
    ...r,
    staffRoles: r.staffRoles.map((role) =>
      role.id === "head" ? { ...role, hidden: true, holderIds: [] } : role,
    ),
    people: r.people.map((p) => ({
      ...p,
      staffRoleIds: p.staffRoleIds.filter((id) => id !== "head"),
    })),
  }));
  const card = root.querySelector('[data-shift="filled"]')!;
  expect(card.textContent).toContain("Head chef");
  expect(card.textContent).toContain("outside staff role");
});

it("links a saved shift in everyone and opens it once", async () => {
  const { grid } = await mount();
  const edits = vi.fn();
  grid.addEventListener("edit-shift", edits);
  const card = grid.shadowRoot!.querySelector<HTMLAnchorElement>("a[data-shift=filled]")!;
  expect(card?.getAttribute("href")).toBe(
    "/rota/view/week/week/2026-11-30/area/everyone/by/person/shift/filled",
  );
  card.click();
  expect(edits).toHaveBeenCalledTimes(1);
});

it("names an area only once when its staff role has the same name", async () => {
  const { root } = await mount(false, "1280px", (week) => {
    week.staffRoles.find((role) => role.id === "head")!.name = "Kitchen";
    return week;
  });
  expect(root.querySelector("[data-shift=filled] small")!.textContent).toBe("Kitchen");
});

it("shows the break once at the end of two touching shifts", async () => {
  const { root } = await mount(false, "1280px", (week) => {
    week.breakRule = { minutes: 15, overMinutes: 360, counts: false };
    const first = week.shifts[0]!;
    first.endsAt = "2026-12-01T12:00:00Z";
    first.end = 420;
    week.shifts.push({
      ...first,
      shiftId: "later",
      startsAt: first.endsAt,
      endsAt: "2026-12-01T16:00:00Z",
      start: 420,
      end: 660,
    });
    return week;
  });
  expect(root.querySelector("[data-shift=filled]")!.textContent).not.toContain("break");
  expect(root.querySelector("[data-shift=later] small")!.textContent).toContain(
    "Kitchen · Head chef · 15 min break",
  );
});

it("shows a broken limit in red and an unmet preference in amber on the shift and in Publish", async () => {
  const { el, grid, root } = await mount(false, "900px");
  grid.breaches = (["prefers_not", "cannot"] as const).map((kind) => ({
    kind: "limit",
    source: { kind: "limit" },
    personId: "ana",
    shiftId: "filled",
    businessDay: "2026-12-01",
    preference: kind === "prefers_not",
    limits: [
      {
        id: kind,
        kind,
        personId: "ana",
        weekdays: [2],
        startsAt: kind === "cannot" ? "09:00" : null,
        endsAt: kind === "cannot" ? "14:00" : null,
        fromDate: null,
        untilDate: null,
      },
    ],
  }));
  await grid.updateComplete;
  const dialog = el.shadowRoot!.querySelector<PublishDialog>("rota-publish-dialog")!;
  dialog.week = grid.week;
  dialog.breaches = [...grid.breaches, ...grid.breaches];
  dialog.open = true;
  await dialog.updateComplete;
  expect(dialog.shadowRoot!.querySelectorAll(".person-warnings li")).toHaveLength(2);
  expect(dialog.shadowRoot!.querySelector(".person-warnings li")!.textContent).toContain("Cannot");
  const notes = [...root.querySelectorAll("[data-shift=filled] small")].map((el) => el.textContent);
  expect(notes.slice(-2)).toEqual([
    "Cannot work on Tuesdays, 09:00–\u206014:00.",
    "Prefers not to work on Tuesdays.",
  ]);
  const warning = root.querySelector("[data-shift=filled] small.danger")!;
  const text = document.createTreeWalker(warning, NodeFilter.SHOW_TEXT).nextNode()!;
  const hours = document.createRange();
  hours.setStart(text, text.textContent!.indexOf("09:00"));
  hours.setEnd(text, text.textContent!.length);
  expect(hours.getClientRects(), "time range and full stop on one line").toHaveLength(1);
  const probe = document.createElement("span");
  root.append(probe);
  for (const [text, token] of [
    ["Cannot work on Tuesdays, 09:00–\u206014:00.", "danger"],
    ["Prefers not to work on Tuesdays.", "warning"],
  ] as const) {
    const line = [...root.querySelectorAll("small")].find((el) => el.textContent === text);
    expect(line, text).toBeDefined();
    probe.style.color = "var(--wt-color-" + token + ")";
    expect(getComputedStyle(line!).color).toBe(getComputedStyle(probe).color);
    const item = [...dialog.shadowRoot!.querySelectorAll(".person-warnings li")].find(
      (li) => li.textContent === text.slice(0, -1) + " · Tue\u00a01\u00a0Dec",
    );
    expect(item, text).toBeDefined();
    expect(getComputedStyle(item!).color, text).toBe(getComputedStyle(probe).color);
  }
});
