import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { calendarRadios, spanOption } from "../testing/dashboard-choices.js";
import { html } from "lit";
import { commands, userEvent } from "vitest/browser";
import {
  LiveData,
  registerCatalogue,
  setLocale,
  type DashboardCalendarView,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { applyTokens, captureAppLinks, NavigationGuard } from "@waitron/ui";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { OpeningHoursYear } from "../opening-hours-calendar.js";
import { addDays } from "../hours-rules.js";
import { frame } from "../testing/season-painter-fixture.js";
import { DEPARTMENTS, monthModel } from "../testing/opening-hours-month-fixture.js";
import { emptyPageAtTop, resizeViewport } from "../testing/window-settled.js";
import { OpeningHoursApi } from "./opening-hours-client.js";
import type { StationShow } from "./station-show.js";
import { t, VENUE_SERVICE_STRINGS } from "./strings.js";
import { weekDates } from "./week-rows.js";
import "./opening-hours-screen.js";

type Screen = HTMLElementTagNameMap["dashboard-opening-hours-screen"];

function model(): OpeningHoursModel {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 7,
    currentBusinessDay: "2026-12-02",
    pending: null,
    timeZone: "Europe/Madrid",
    clockReadable: true,
    dayCutover: "06:00",
    menus: [],
    seasons: [
      { id: "autumn", name: "Autumn", startsOn: "09-01", colour: "orange" },
      { id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" },
    ],
    currentSeasonId: "winter",
    departments: DEPARTMENTS,
  };
}

function yearRead(year: number): OpeningHoursYear {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 7,
    currentBusinessDay: "2026-12-02",
    pending: null,
    year,
    timeZone: "Europe/Madrid",
    today: "2026-12-02",
    seasons: [],
    days: [],
    publicHolidaysAvailable: true,
    holidayCoverage: [],
    area: {
      addressKey: "fixture-address",
      readiness: "ready",
      options: [],
      required: false,
      chosen: null,
    },
  };
}

const hosts: HTMLElement[] = [];
const originalUrl = location.href;
beforeEach(async () => {
  await resizeViewport(1280, 800);
  expect(window.innerWidth).toBe(1280);
  setLocale("en");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
});
afterEach(() => commands.parkTouch());
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await emptyPageAtTop(() => {
    for (const host of hosts.splice(0)) host.remove();
  });
  history.replaceState(null, "", originalUrl);
});

const STATIONS = [
  {
    id: "s2",
    name: "Default",
    colour: "purple",
    active: true,
    isDefault: true,
    displayOrder: 0,
    changesAfterSending: "never",
  },
  {
    id: "s1",
    name: "Grill",
    colour: "green",
    active: true,
    isDefault: false,
    displayOrder: 1,
    changesAfterSending: "held",
  },
];
/** The Grill's days from `from` to `to`: the Restaurant sends it lunch, the Bar all day. The
 *  default station uses the same dated demand fixture. */
function stationTimes(_stationId: string, from: string, to: string) {
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1))
    days.push({
      date,
      departments:
        date === "2026-12-25"
          ? []
          : [
              {
                departmentId: "rest",
                ranges: [{ periodId: "lunch", startsAt: "13:00", endsAt: "15:30" }],
              },
              {
                departmentId: "bar",
                ranges: [
                  { periodId: "allday", startsAt: "10:00", endsAt: "02:00" },
                  ...(date === "2026-12-09"
                    ? [{ periodId: "allday", startsAt: "04:00", endsAt: "05:00" }]
                    : []),
                ],
              },
            ],
    });
  return { days };
}
interface Answers {
  liveData?: LiveData;
  monthFail?: unknown;
  stations?: typeof STATIONS;
  /** Thrown by the station list read, or by every station-times read. */
  stationsFail?: unknown;
  /** The station list never answers. */
  holdStations?: boolean;
  /** The combined station times read never answers. */
  holdBatch?: boolean;
  timesFail?: unknown;
  /** Stations whose times reads never answer. */
  holdTimes?: readonly string[];
  /** Month reads that never answer. */
  holdMonths?: readonly string[];
  /** Station-times reads answer December's dates, whatever they asked for. */
  timesAsDecember?: boolean;
  readOnly?: boolean;
}
const REFUSED = { code: "authorization.not_permitted", status: 403 };

/** Every month read is answered with the fixture's December, which holds 30 November to
 *  3 January, so it serves each week these tests draw; with `hold`, the opening-hours read never
 *  answers. The station list holds the Grill and the default station. */
async function mount(
  address: string,
  calendar?: Screen["calendar"],
  hold = false,
  answers: Answers = {},
) {
  history.replaceState(null, "", address);
  const months: string[] = [];
  const paths: string[] = [];
  const request = (async (path: string) => {
    paths.push(path);
    if (path === "/management-api/stations") {
      if (answers.stationsFail) throw answers.stationsFail;
      if (answers.holdStations) return new Promise(() => {});
      return answers.stations ?? STATIONS;
    }
    const batch = /\/stations\/service-times\?from=([\d-]+)&to=([\d-]+)$/.exec(path);
    if (batch) {
      if (answers.holdBatch) return new Promise(() => {});
      if (answers.timesFail) throw answers.timesFail;
      return Object.fromEntries(
        (answers.stations ?? STATIONS)
          .filter((row) => row.active)
          .map((station) => [station.id, stationTimes(station.id, batch[1]!, batch[2]!)]),
      );
    }
    const times = /\/stations\/([^/]+)\/service-times\?from=([\d-]+)&to=([\d-]+)$/.exec(path);
    if (times) {
      if (answers.timesFail) throw answers.timesFail;
      if (answers.holdTimes?.includes(times[1]!)) return new Promise(() => {});
      return answers.timesAsDecember
        ? stationTimes(times[1]!, "2026-11-30", "2027-01-03")
        : stationTimes(times[1]!, times[2]!, times[3]!);
    }
    const month = /\/opening-hours\/month\?month=([\d-]+)$/.exec(path);
    if (month) {
      months.push(month[1]!);
      if (answers.monthFail) throw answers.monthFail;
      if (answers.holdMonths?.includes(month[1]!)) return new Promise(() => {});
      return monthModel({ month: month[1]! });
    }
    const year = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
    if (year) return yearRead(Number(year[1]));
    if (hold) return new Promise(() => {});
    return model();
  }) as DashboardRequest;
  const el = document.createElement("dashboard-opening-hours-screen") as Screen;
  el.api = new OpeningHoursApi(request, answers.liveData);
  el.readOnly = answers.readOnly ?? false;
  if (calendar) el.calendar = { ...calendar, ctx: { request } };
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  if (hold) await expect.poll(() => el.shadowRoot?.querySelector("h1")).not.toBeNull();
  else
    await expect
      .poll(() => week(el)?.model ?? monthView(el)?.model ?? yearView(el)?.model)
      .toBeDefined();
  await el.updateComplete;
  return { el, months, paths };
}
const week = (el: Screen) => el.shadowRoot!.querySelector("opening-hours-week");
const painter = (el: Screen) => el.shadowRoot!.querySelector("season-painter");
function pushedPaths() {
  const pushed = vi.spyOn(history, "pushState");
  return () => pushed.mock.calls.map((call) => new URL(String(call[2]), location.href).pathname);
}
const dayBox = (el: Screen) => el.shadowRoot!.querySelector("calendar-day-box");
const boxOpen = (el: Screen) =>
  dayBox(el)?.shadowRoot?.querySelector("[popover]")?.matches(":popover-open") ?? false;
const boxButtons = (el: Screen) =>
  [...(dayBox(el)?.querySelectorAll<HTMLElement>("wt-button, a[data-test=edit-week]") ?? [])].map(
    (button) => (button.textContent ?? "").trim(),
  );
const chooseSpan = (el: Screen, span: string) => userEvent.click(spanOption(el, span));
const dayName = (el: Screen, date: string) =>
  week(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-test=day-name][data-date="${date}"]`)!;
const monthView = (el: Screen) => el.shadowRoot!.querySelector("opening-hours-month");
const yearView = (el: Screen) => el.shadowRoot!.querySelector("opening-hours-year");
const dayNames = (el: Screen) =>
  [...week(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=day-name]")].map(
    (name) => name.dataset["date"],
  );
/** Narrows the window to a phone's and waits for the Week to draw one day. */
async function toPhone(el?: Screen) {
  await resizeViewport(390, 800);
  expect(window.innerWidth).toBe(390);
  if (el) await expect.poll(() => week(el)?.narrow).toBe(true);
}
/** The element holding focus, through every shadow root. */
function focused() {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}
function closed(target: EventTarget, name: string) {
  return new Promise<void>((resolve) =>
    target.addEventListener(name, () => resolve(), { once: true }),
  );
}
function chooseShown(el: Screen, value: string) {
  const show = week(el)!.shadowRoot!.querySelector("wt-combobox")!;
  show.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

describe("the Week at its address", () => {
  it("opens a fresh Edit link over Week and keeps the week on close", async () => {
    const origin = "/opening-hours/view/week/week/2026-12-09";
    const { el } = await mount(origin + "/edit-season/autumn");
    const editor = el.shadowRoot!.querySelector("seasons-window");
    expect(editor?.seasonId).toBe("autumn");
    await userEvent.click(
      editor!.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-seasons]")!,
    );
    await expect.poll(() => location.pathname).toBe(origin);
    expect(week(el)!.date).toBe("2026-12-09");
  });

  it("/view/week/week/2026-12-09 draws that week from December's read", async () => {
    const { el, months } = await mount("/opening-hours/view/week/week/2026-12-09");
    expect(months).toEqual(["2026-12"]);
    expect(week(el)!.date).toBe("2026-12-09");
    expect(painter(el)).toBeNull();
  });

  it("says when the week's month cannot be read", async () => {
    history.replaceState(null, "", "/opening-hours/view/week/week/2026-12-09");
    const request = (async (path: string) => {
      if (path === "/management-api/stations") return [];
      if (/\/opening-hours\/month\?/.test(path)) throw { code: "connection.failed" };
      return model();
    }) as DashboardRequest;
    const el = document.createElement("dashboard-opening-hours-screen") as Screen;
    el.api = new OpeningHoursApi(request);
    applyTokens(el);
    hosts.push(el);
    document.body.append(el);
    const alert = () =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim();
    await expect.poll(alert).toContain("Can't reach the box.");
    expect(week(el)!.date).toBe("2026-12-09");
    expect(week(el)!.model).toBeUndefined();
  });

  it("/view/week alone draws the week holding the venue's today", async () => {
    const { el, months } = await mount("/opening-hours/view/week");
    expect(week(el)!.date).toBe("2026-12-02");
    expect(months).toEqual(["2026-11"]);
    expect(location.pathname).toBe("/opening-hours/view/week");
  });

  it.each(["2026-13-40", "abc", "0099-12-28", "0100-01-15", "9999-01-15"])(
    "/view/week/week/%s draws the week holding the venue's today and leaves the address as written",
    async (value) => {
      const address = `/opening-hours/view/week/week/${value}`;
      const pushed = pushedPaths();
      const replaced = vi.spyOn(history, "replaceState");
      const { el } = await mount(address);
      expect(week(el)!.date).toBe("2026-12-02");
      await el.updateComplete;
      expect(location.pathname).toBe(address);
      expect(pushed()).toEqual([]);
      expect(
        replaced.mock.calls.map((call) => new URL(String(call[2]), location.href).pathname),
      ).toEqual([address]);
      expect(painter(el)).toBeNull();
    },
  );

  it("a week across two years reads the month of its Monday", async () => {
    const { el, months } = await mount("/opening-hours/view/week/week/2027-01-02");
    expect(week(el)!.date).toBe("2027-01-02");
    await el.updateComplete;
    expect(months).toEqual(["2026-12"]);
  });

  it("› pushes the next week", async () => {
    const { el } = await mount("/opening-hours/view/week/week/2026-12-09");
    const pushed = pushedPaths();
    week(el)!.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect.poll(() => week(el)!.date).toBe("2026-12-16");
    expect(pushed()).toEqual(["/opening-hours/view/week/week/2026-12-16"]);
    history.back();
    await expect.poll(() => week(el)?.date).toBe("2026-12-09");
    expect(location.pathname).toBe("/opening-hours/view/week/week/2026-12-09");
  });

  it("Show writes the department and keeps the week", async () => {
    const { el } = await mount("/opening-hours/view/week/week/2026-12-09");
    chooseShown(el, "bar");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/week/department/bar/week/2026-12-09");
    await expect.poll(() => week(el)!.departmentId).toBe("bar");
    chooseShown(el, "all");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/week/week/2026-12-09");
    await expect.poll(() => week(el)!.departmentId).toBe("");
  });

  it("a department the read does not carry draws All departments", async () => {
    const { el } = await mount("/opening-hours/view/week/department/gone/week/2026-12-09");
    await week(el)!.updateComplete;
    expect(week(el)!.shadowRoot!.querySelector("wt-combobox")!.value).toBe("all");
    expect(painter(el)).toBeNull();
  });

  it.each([
    "/opening-hours/view/week/department/d3",
    "/opening-hours/view/week/department/d1/zone/z1/season/spring",
    "/opening-hours/view/week/department/all",
  ])("an old Week address %s opens the Week", async (address) => {
    const pushed = pushedPaths();
    const { el } = await mount(address);
    expect(week(el)!.date).toBe("2026-12-02");
    expect(painter(el)).toBeNull();
    expect(pushed()).toEqual([]);
  });

  it("/view/week?station=s1 drops the query and draws the Week", async () => {
    const pushed = pushedPaths();
    const replaced = vi.spyOn(history, "replaceState");
    const { el } = await mount("/opening-hours/view/week?station=s1");
    expect(location.search).toBe("");
    expect(
      replaced.mock.calls.some((call) => String(call[2]).endsWith("/opening-hours/view/week")),
    ).toBe(true);
    expect(location.pathname).toBe("/opening-hours/view/week");
    expect(pushed()).toEqual([]);
    expect(week(el)).not.toBeNull();
  });
});

describe("at a phone's width", () => {
  it("› pushes the next day", async () => {
    await toPhone();
    const { el } = await mount("/opening-hours/view/week/week/2026-12-09");
    await toPhone(el);
    await week(el)!.updateComplete;
    expect(dayNames(el)).toEqual(["2026-12-09"]);
    const pushed = pushedPaths();
    week(el)!.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect.poll(() => week(el)!.date).toBe("2026-12-10");
    expect(pushed()).toEqual(["/opening-hours/view/week/week/2026-12-10"]);
  });

  it("a day crossing into the next month's read reads it", async () => {
    await toPhone();
    const { el, months } = await mount("/opening-hours/view/week/week/2027-01-03");
    await toPhone(el);
    const pushed = pushedPaths();
    week(el)!.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect.poll(() => week(el)!.date).toBe("2027-01-04");
    expect(pushed()).toEqual(["/opening-hours/view/week/week/2027-01-04"]);
    await expect.poll(() => months.filter((month) => month === "2027-01")).toEqual(["2027-01"]);
    await week(el)!.updateComplete;
    expect(months.filter((month) => month === "2027-01")).toEqual(["2027-01"]);
    expect(dayNames(el)).toEqual(["2027-01-04"]);
  });
});

describe("the Calendar switch from the Week", () => {
  registerCatalogue({
    en: { "test.view.staffing": "Staffing" },
    es: { "test.view.staffing": "Personal" },
  });
  const staffing: DashboardCalendarView = {
    id: "staffing",
    labelKey: "test.view.staffing",
    order: 10,
    requiresPermission: "staffing.write",
    create: (_ctx, host) => ({
      render: () => html`<p data-test="stub-staffing">${host.month}</p>`,
    }),
  };

  it("a module view's switch from the Week carries the week's month", async () => {
    const { el } = await mount("/opening-hours/view/week/week/2027-01-02", {
      ctx: { request: (async () => undefined) as DashboardRequest },
      views: [{ view: staffing, canWrite: true }],
    });
    await userEvent.click(
      calendarRadios(el, "calendar-switch").querySelector<HTMLButtonElement>(
        "button[value=staffing]",
      )!,
    );
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/staffing/month/2026-12");
  });

  it("a module view's switch from a phone's day carries that day's month", async () => {
    await toPhone();
    const { el } = await mount("/opening-hours/view/week/week/2026-12-01", {
      ctx: { request: (async () => undefined) as DashboardRequest },
      views: [{ view: staffing, canWrite: true }],
    });
    await toPhone(el);
    await userEvent.click(
      calendarRadios(el, "calendar-switch").querySelector<HTMLButtonElement>(
        "button[value=staffing]",
      )!,
    );
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/staffing/month/2026-12");
  });

  it("a module view chosen on the Week before the opening-hours read answers carries no month", async () => {
    const errors: unknown[] = [];
    const caught = (event: ErrorEvent) => errors.push(event.error);
    addEventListener("error", caught);
    onTestFinished(() => removeEventListener("error", caught));
    const { el } = await mount(
      "/opening-hours/view/week/week/2027-01-02",
      {
        ctx: { request: (async () => undefined) as DashboardRequest },
        views: [{ view: staffing, canWrite: true }],
      },
      true,
    );
    await userEvent.click(
      calendarRadios(el, "calendar-switch").querySelector<HTMLButtonElement>(
        "button[value=staffing]",
      )!,
    );
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/staffing");
    expect(errors).toEqual([]);
  });
});

it("names the overnight period and puts the time on the business-day row", async () => {
  vi.setSystemTime(new Date("2026-12-02T00:30:00Z"));
  const { el } = await mount("/opening-hours/view/week/week/2026-12-02");
  const line = () => el.shadowRoot!.querySelector("[data-test=calendar-now]");
  await expect
    .poll(() => (line()?.textContent ?? "").replace(/\s+/g, " ").trim())
    .toContain("Now, Wed 01:30");
  expect(line()!.textContent).toContain("All day");
  const root = week(el)!.shadowRoot!;
  expect(root.querySelector('[data-date="2026-12-02"] [data-test=today]')?.textContent).toBe(
    "Today",
  );
  expect(
    root.querySelector('[data-date="2026-12-01"] [data-row=bar] [data-test=now-mark]'),
  ).not.toBeNull();
});

it("shows the marked season from the live model on Week and opens its editor", async () => {
  const { el } = await mount("/opening-hours/view/week/week/2026-12-02");
  const chips = () => el.shadowRoot!.querySelector("season-chips");
  await expect.poll(chips).not.toBeNull();
  const winter = chips()!.shadowRoot!.querySelector("[data-season=winter]")!;
  expect(winter.getAttribute("aria-current")).toBe("true");
  await userEvent.click(
    winter.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!,
  );
  await userEvent.click(winter.querySelector<HTMLElement>("[data-test=season-edit]")!);
  await expect.poll(() => el.shadowRoot!.querySelector("seasons-window")).not.toBeNull();
  expect(week(el)?.date).toBe("2026-12-02");
});

describe("from the Week to the Month, the Year and the day box", () => {
  const twoYears = "/opening-hours/view/week/department/rest/week/2027-01-02";

  it.each([
    [false, "2026-12"],
    [true, "2027-01"],
  ])("switches a New Year week to its shown month (phone: %s) and back", async (phone, month) => {
    if (phone) await toPhone();
    const { el } = await mount(twoYears);
    if (phone) await expect.poll(() => week(el)?.narrow).toBe(true);
    await chooseSpan(el, "month");
    await expect.poll(() => monthView(el)?.month).toBe(month);
    expect(location.pathname).toBe(`/opening-hours/view/month/department/rest/month/${month}`);
    history.back();
    await expect.poll(() => week(el)?.date).toBe("2027-01-02");
    history.forward();
    await expect.poll(() => monthView(el)?.month).toBe(month);
  });

  it("keeps a picked Wednesday when switching Week to Month and back", async () => {
    const { el } = await mount("/opening-hours/view/week/week/2026-12-07");
    await userEvent.click(dayName(el, "2026-12-09"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    await chooseSpan(el, "month");
    await expect.poll(() => monthView(el)?.month).toBe("2026-12");
    await chooseSpan(el, "week");
    await expect.poll(() => week(el)?.date).toBe("2026-12-09");
  });

  it("switches a New Year week to the year of its picked day", async () => {
    const { el } = await mount(twoYears);
    await userEvent.click(dayName(el, "2027-01-01"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    await chooseSpan(el, "year");
    await expect.poll(() => yearView(el)?.model?.year).toBe(2027);
    expect(location.pathname).toBe(
      "/opening-hours/view/year/department/rest/date/2027-01-01/year/2027/month/2027-01",
    );
  });

  it("Today goes to the venue's civil day even before cutover", async () => {
    vi.setSystemTime(new Date("2026-12-02T00:30:00Z"));
    const { el } = await mount(twoYears);
    const today = week(el)!.shadowRoot!.querySelector<HTMLElement>("[data-step=today]");
    expect(today).not.toBeNull();
    await userEvent.click(today!);
    await expect.poll(() => week(el)?.date).toBe("2026-12-02");
  });

  it.each(["pointer", "keyboard"])(
    "switching to Month with the day box open closes it for good by %s",
    async (press) => {
      const { el } = await mount(twoYears);
      await userEvent.click(dayName(el, "2026-12-30"));
      await expect.poll(() => boxOpen(el)).toBe(true);
      const close = closed(dayBox(el)!, "calendar-day-box-close");
      if (press === "pointer") await chooseSpan(el, "month");
      else {
        spanOption(el, "week").focus();
        expect(boxOpen(el)).toBe(true);
        await userEvent.keyboard("{ArrowLeft}");
      }
      await close;
      await expect.poll(() => monthView(el)?.month).toBe("2026-12");
      await monthView(el)!.updateComplete;
      expect(dayBox(el)).toBeNull();
      if (press === "keyboard") expect(focused()).toBe(spanOption(el, "month"));
    },
  );

  it("a day's name opens the day box over the Week, with the Week's department", async () => {
    const { el } = await mount("/opening-hours/view/week/department/rest/week/2026-12-09");
    await week(el)!.updateComplete;
    const button = dayName(el, "2026-12-09");
    await userEvent.click(button);
    await expect.poll(() => boxOpen(el)).toBe(true);
    const box = dayBox(el)!;
    await expect
      .poll(() => box.rows.map((row) => row.name))
      .toEqual(["Restaurant", "Prep stations", "Default · Grill"]);
    await box.updateComplete;
    const popup = () => box.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
    const anchor = button.getBoundingClientRect();
    expect(Math.max(popup().top - anchor.bottom, anchor.top - popup().bottom)).toBeCloseTo(4, 0);
    expect(boxButtons(el)).toEqual(["Edit Winter's standard week", "Make a special day"]);
  });

  it("offers the Galician day actions for the selected season", async () => {
    setLocale("gl-ES");
    onTestFinished(() => setLocale("en"));
    const { el } = await mount("/opening-hours/view/week/department/rest/week/2026-12-09");
    await week(el)!.updateComplete;
    await userEvent.click(dayName(el, "2026-12-09"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    const words = VENUE_SERVICE_STRINGS["gl-ES"];
    await expect
      .poll(() => boxButtons(el))
      .toEqual([words["day.edit_week"].replace("{season}", "Winter"), words["day.make_special"]]);
  });

  it("a painter opened from the Week's box closes back onto the Week", async () => {
    const { el } = await mount("/opening-hours/view/week/department/rest/week/2026-12-09");
    await week(el)!.updateComplete;
    await userEvent.click(dayName(el, "2026-12-09"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    expect(dayBox(el)!.querySelector("[data-test=edit-week]")!.hasAttribute("data-primary")).toBe(
      true,
    );
    await userEvent.click(dayBox(el)!.querySelector<HTMLElement>("[data-test=edit-week]")!);
    await expect.poll(() => painter(el)).not.toBeNull();
    const shown = painter(el)!;
    await shown.updateComplete;
    await expect
      .poll(() => frame(shown).shadowRoot?.querySelector("[data-test=cancel]"))
      .toBeTruthy();
    const close = closed(shown, "painter-close");
    frame(shown).shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await close;
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/week/department/rest/date/2026-12-09/week/2026-12-09");
    await expect.poll(() => painter(el)).toBeNull();
    expect(week(el)!.date).toBe("2026-12-09");
  });
});

describe("Month and Year, including Open this week from the day box", () => {
  it("keeps the Year season key wrapped on phones", async () => {
    await toPhone();
    const el = await mountView("/opening-hours/view/year/year/2026");
    const row = el.shadowRoot!.querySelector("season-chips")!.shadowRoot!.querySelector(".row")!;
    expect(getComputedStyle(row).flexWrap).toBe("wrap");
  });

  /** Mounts the Month or the Year; with `holdMonths`, no month read ever answers, and with
   *  `monthGate`, a month read answers once the gate settles. */
  async function mountView(
    address: string,
    {
      readOnly = false,
      holdMonths = false,
      monthGate,
    }: { readOnly?: boolean; holdMonths?: boolean; monthGate?: Promise<void> } = {},
  ) {
    history.replaceState(null, "", address);
    const request = (async (path: string) => {
      if (path === "/management-api/stations") return [];
      const month = /\/opening-hours\/month\?month=([\d-]+)$/.exec(path);
      if (month && monthGate) await monthGate;
      if (month) return holdMonths ? new Promise(() => {}) : monthModel({ month: month[1]! });
      const year = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
      if (year) return yearRead(Number(year[1]));
      return model();
    }) as DashboardRequest;
    const el = document.createElement("dashboard-opening-hours-screen") as Screen;
    el.api = new OpeningHoursApi(request);
    el.readOnly = readOnly;
    applyTokens(el);
    hosts.push(el);
    document.body.append(el);
    await expect.poll(() => (monthView(el) ?? yearView(el))?.model).toBeDefined();
    await el.updateComplete;
    await (monthView(el) ?? yearView(el))!.updateComplete;
    return el;
  }
  const dateIn = (view: HTMLElement, date: string) =>
    view.shadowRoot!.querySelector<HTMLElement>(`td[data-date="${date}"] button`)!;
  const openWeek = (el: Screen) => dayBox(el)!.querySelector<HTMLElement>("[data-test=open-week]");

  it("a show key alone retains the Year address and reads no station", async () => {
    const watched = vi.spyOn(OpeningHoursApi.prototype, "watchStations");
    const address = "/opening-hours/show/stations/year/2026";
    const el = await mountView(address);
    expect(yearView(el)).not.toBeNull();
    expect(location.pathname).toBe(address);
    expect(watched).not.toHaveBeenCalled();
  });

  it("Open this week from the Month opens that date's week, keeping the department", async () => {
    const el = await mountView("/opening-hours/view/month/department/rest/month/2026-12");
    await userEvent.click(dateIn(monthView(el)!, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    const pushed = pushedPaths();
    const close = closed(dayBox(el)!, "calendar-day-box-close");
    await userEvent.click(openWeek(el)!);
    await close;
    await expect
      .poll(() => pushed().at(-1))
      .toBe("/opening-hours/view/week/department/rest/week/2026-12-10");
    await expect.poll(() => week(el)?.model).toBeDefined();
    await week(el)!.updateComplete;
    expect(
      [...week(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=day-name]")].map(
        (name) => name.dataset["date"],
      ),
    ).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    await expect.poll(focused).toBe(dayName(el, "2026-12-10"));
  });

  it("Open this week from the Year, while the box's month still loads", async () => {
    const el = await mountView("/opening-hours/view/year/year/2026", { holdMonths: true });
    await userEvent.click(dateIn(yearView(el)!, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    expect(dayBox(el)!.loading).toBe(true);
    expect(boxButtons(el)).toEqual(["Make a special day", "Open this week"]);
    const pushed = pushedPaths();
    const close = closed(dayBox(el)!, "calendar-day-box-close");
    await userEvent.click(openWeek(el)!);
    await close;
    await expect.poll(() => pushed().at(-1)).toBe("/opening-hours/view/week/week/2026-12-10");
    await expect.poll(() => week(el)?.date).toBe("2026-12-10");
  });

  /** Lets every update and animation frame the hand-off could wait on run. */
  async function settled(el: Screen) {
    for (let i = 0; i < 3; i++) {
      await el.updateComplete;
      await week(el)?.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }

  it("focus the user moves while the Week's month loads stays where they put it", async () => {
    let release!: () => void;
    const monthGate = new Promise<void>((resolve) => (release = resolve));
    const el = await mountView("/opening-hours/view/year/year/2026", { monthGate });
    await userEvent.click(dateIn(yearView(el)!, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    const close = closed(dayBox(el)!, "calendar-day-box-close");
    await userEvent.click(openWeek(el)!);
    await close;
    await expect.poll(() => week(el)?.date).toBe("2026-12-10");
    await week(el)!.updateComplete;
    expect(week(el)!.model).toBeUndefined();
    const link = spanOption(el, "month");
    link.focus();
    expect(focused()).toBe(link);
    release();
    await expect.poll(() => week(el)?.model).toBeDefined();
    await settled(el);
    expect(dayName(el, "2026-12-10")).not.toBeNull();
    expect(focused()).toBe(link);
  });

  it("Back while the Week's month loads drops the focus hand-off", async () => {
    let release!: () => void;
    const monthGate = new Promise<void>((resolve) => (release = resolve));
    const el = await mountView("/opening-hours/view/year/year/2026", { monthGate });
    await userEvent.click(dateIn(yearView(el)!, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    const close = closed(dayBox(el)!, "calendar-day-box-close");
    await userEvent.click(openWeek(el)!);
    await close;
    await expect.poll(() => week(el)?.date).toBe("2026-12-10");
    history.back();
    await expect.poll(() => yearView(el)).not.toBeNull();
    await settled(el);
    history.forward();
    await expect.poll(() => week(el)?.date).toBe("2026-12-10");
    release();
    await expect.poll(() => week(el)?.model).toBeDefined();
    await settled(el);
    expect(dayName(el, "2026-12-10")).not.toBeNull();
    expect(focused()).not.toBe(dayName(el, "2026-12-10"));
  });

  it("Open this week refused by unsaved changes drops its focus hand-off", async () => {
    const el = await mountView("/opening-hours/view/month/month/2026-12");
    await userEvent.click(dateIn(monthView(el)!, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    let asked = 0;
    const guard = new NavigationGuard(window, {
      isDirty: () => true,
      request: async () => {
        asked++;
        return "kept";
      },
    });
    onTestFinished(() => guard.dispose());
    const close = closed(dayBox(el)!, "calendar-day-box-close");
    await userEvent.click(openWeek(el)!);
    await close;
    await expect.poll(() => asked).toBe(1);
    await settled(el);
    expect(location.pathname).toBe("/opening-hours/view/month/date/2026-12-10/month/2026-12");
    guard.dispose();
    // A later arrival at that week by another way must not take the refused hand-off's focus.
    history.pushState(null, "", "/opening-hours/view/week/week/2026-12-10");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => week(el)?.model).toBeDefined();
    await settled(el);
    expect(dayName(el, "2026-12-10")).not.toBeNull();
    expect(focused()).not.toBe(dayName(el, "2026-12-10"));
  });

  it("a viewer's box offers Open this week too", async () => {
    const el = await mountView("/opening-hours/view/month/month/2026-12", {
      readOnly: true,
    });
    await userEvent.click(dateIn(monthView(el)!, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    await expect
      .poll(() => boxButtons(el))
      .toEqual(["View Winter's standard week", "Open this week"]);
  });

  it("Open this week from a Month box at a phone's width shows that day", async () => {
    await toPhone();
    const el = await mountView("/opening-hours/view/month/month/2026-12");
    await userEvent.click(dateIn(monthView(el)!, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    const pushed = pushedPaths();
    const close = closed(dayBox(el)!, "calendar-day-box-close");
    await userEvent.click(openWeek(el)!);
    await close;
    await expect.poll(() => pushed().at(-1)).toBe("/opening-hours/view/week/week/2026-12-10");
    await expect.poll(() => week(el)?.model).toBeDefined();
    await toPhone(el);
    await week(el)!.updateComplete;
    expect(week(el)!.date).toBe("2026-12-10");
    expect(dayNames(el)).toEqual(["2026-12-10"]);
  });
});

describe("a prep station in the Calendar", () => {
  const grillWeek = "/opening-hours/view/week/station/s1/week/2026-12-09";
  const showValues = (el: Screen) =>
    week(el)!
      .shadowRoot!.querySelector("wt-combobox")!
      .options.map(({ value }) => value);
  const rowKeys = (el: Screen, date: string) =>
    [
      ...week(el)!.shadowRoot!.querySelectorAll<HTMLElement>(`section[data-date="${date}"] .row`),
    ].map((row) => row.dataset["row"]);
  const timesReads = (paths: readonly string[]) =>
    paths.filter((path) => path.includes("/service-times"));
  const STATION_LOAD_ERROR = "This station's times could not be loaded.";

  it("A725 offers stations by name in Calendar Week and Month with Default in place", async () => {
    const { el } = await mount(grillWeek, undefined, false, {
      stations: [
        { ...STATIONS[0]!, name: "Zulu", displayOrder: 0 },
        { ...STATIONS[1]!, id: "alpha", name: "Alpha", displayOrder: 2 },
        { ...STATIONS[1]!, name: "Bar", displayOrder: 1 },
        { ...STATIONS[1]!, id: "gone", name: "A deleted", active: false },
      ],
    });
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    const expected = [
      {
        value: "station:alpha",
        label: "Alpha",
        depth: 1,
        icon: "prep-station",
        iconPosition: "end",
        iconLabel: "Prep station",
      },
      {
        value: "station:s1",
        label: "Bar",
        depth: 1,
        icon: "prep-station",
        iconPosition: "end",
        iconLabel: "Prep station",
      },
      {
        value: "station:s2",
        label: "Zulu",
        depth: 1,
        icon: "prep-station",
        iconPosition: "end",
        iconLabel: "Prep station",
      },
    ];
    expect(
      week(el)!
        .shadowRoot!.querySelector("wt-combobox")!
        .options.filter(({ value }) => value.startsWith("station:")),
    ).toEqual(expected);
    await chooseSpan(el, "month");
    await expect.poll(() => monthView(el)?.station?.state).toBe("ready");
    await monthView(el)!.updateComplete;
    expect(
      monthView(el)!
        .shadowRoot!.querySelector("wt-combobox")!
        .options.filter(({ value }) => value.startsWith("station:")),
    ).toEqual(expected);
    expect(monthView(el)!.shadowRoot!.querySelector("wt-combobox")!.value).toBe("station:s1");
  });

  it("choosing a station in Week draws the overnight union and a separate stretch in its colour", async () => {
    const { el } = await mount("/opening-hours/view/week/week/2026-12-09");
    await expect.poll(() => showValues(el)).toContain("station:s1");
    chooseShown(el, "station:s1");
    await expect.poll(() => location.pathname).toBe(grillWeek);
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    await week(el)!.updateComplete;
    expect(rowKeys(el, "2026-12-09")).toEqual(["s1"]);
    const blocks = [
      ...week(el)!.shadowRoot!.querySelectorAll<HTMLElement>(
        '[data-date="2026-12-09"] [data-row="s1"] .block',
      ),
    ];
    expect(blocks.map((block) => block.textContent?.trim())).toEqual([
      "10:00–02:00",
      "04:00–05:00",
    ]);
    expect(blocks.map((block) => block.dataset.colour)).toEqual(["green", "green"]);
    expect(week(el)!.shadowRoot!.querySelector("wt-combobox")!.value).toBe("station:s1");
  });

  it("the Month keeps the station", async () => {
    const { el, paths } = await mount(grillWeek);
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    const pushed = pushedPaths();
    await chooseSpan(el, "month");
    await expect.poll(() => monthView(el)?.station?.state).toBe("ready");
    expect(pushed()).toEqual(["/opening-hours/view/month/station/s1/month/2026-12"]);
    await monthView(el)!.updateComplete;
    expect(monthView(el)!.shadowRoot!.querySelector("wt-combobox")!.value).toBe("station:s1");
    expect(timesReads(paths)).toEqual([
      "/management-api/venue-service/stations/s1/service-times?from=2026-11-30&to=2027-01-03",
    ]);
  });

  it("choosing a department clears the station", async () => {
    const { el } = await mount(grillWeek);
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    chooseShown(el, "bar");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/week/department/bar/week/2026-12-09");
    await expect.poll(() => week(el)!.station).toBeUndefined();
    expect(week(el)!.departmentId).toBe("bar");
  });

  it("an unknown station shows All departments and is never read", async () => {
    const { el, paths } = await mount("/opening-hours/view/week/station/gone/week/2026-12-09");
    await expect.poll(() => showValues(el)).toContain("station:s1");
    await week(el)!.updateComplete;
    expect(week(el)!.station).toBeUndefined();
    expect(week(el)!.shadowRoot!.querySelector("wt-combobox")!.value).toBe("all");
    expect(timesReads(paths)).toEqual([]);
  });

  it.each([
    ["a station", grillWeek],
    [
      "a station named beside a department",
      "/opening-hours/view/week/department/rest/show/stations/station/s1/week/2026-12-09",
    ],
  ])("the day box over %s shows only the chosen station", async (_, address) => {
    const { el } = await mount(address);
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    await week(el)!.updateComplete;
    await userEvent.click(dayName(el, "2026-12-09"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    await expect
      .poll(() => dayBox(el)!.rows.map((row) => row.name))
      .toEqual(["Prep stations", "Grill"]);
    expect(dayBox(el)!.rows.find((row) => row.name === "Grill")?.text).toBe(
      "10:00–02:00 · 04:00–05:00",
    );
    expect(dayBox(el)!.heading).toBe("Wed 9 Dec");
    expect(dayBox(el)!.querySelector("a[data-test=edit-week]")).not.toBeNull();
  });

  it("a station waits for the station list before drawing anything", async () => {
    const { el, paths } = await mount(grillWeek, undefined, false, { holdStations: true });
    await expect.poll(() => paths).toContain("/management-api/stations");
    await week(el)!.updateComplete;
    expect(week(el)!.station).toEqual({ id: "s1", state: "loading" });
    expect(week(el)!.shadowRoot!.querySelector("section")).toBeNull();
    expect(timesReads(paths)).toEqual([]);
  });

  it("the default station draws its dated hours", async () => {
    const { el } = await mount("/opening-hours/view/week/station/s2/week/2026-12-09");
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    await week(el)!.updateComplete;
    expect(week(el)!.shadowRoot!.querySelector('[data-row="s2"] .block')).not.toBeNull();
    expect(week(el)!.shadowRoot!.querySelector("[data-test=always-open]")).toBeNull();
    const hint = () =>
      week(el)!.shadowRoot!.querySelector("[data-test=station-explanation]")?.textContent;
    expect(hint()).toBeUndefined();
    await toPhone(el);
    expect(hint()).toBeUndefined();
  });

  it.each([
    ["fails", { code: "connection.failed" }],
    ["is refused", REFUSED],
  ])("a station-times read that %s shows the load error above the view", async (_, error) => {
    const { el } = await mount(grillWeek, undefined, false, { timesFail: error });
    const alert = () => el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]");
    await expect
      .poll(
        () =>
          alert()?.querySelector("[data-danger-title]")?.textContent ??
          alert()?.textContent?.trim(),
      )
      .toBe(error === REFUSED ? STATION_LOAD_ERROR : "Can't reach the box.");
    expect(alert()!.getAttribute("role")).toBe("alert");
    expect(
      alert()!.compareDocumentPosition(week(el)!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(week(el)!.station?.state).toBe("loading");
  });

  it.each([
    ["fails", { code: "connection.failed" }, grillWeek],
    [
      "fails for All prep stations",
      { code: "connection.failed" },
      "/opening-hours/view/week/show/stations/week/2026-12-09",
    ],
    [
      "fails for Show all",
      { code: "connection.failed" },
      "/opening-hours/view/week/show/all/week/2026-12-09",
    ],
    ["is refused", REFUSED, grillWeek],
  ])(
    "a station list that %s leaves Show with departments only, and the page works",
    async (_, error, address) => {
      const { el, paths } = await mount(address as string, undefined, false, {
        stationsFail: error,
      });
      await expect.poll(() => paths).toContain("/management-api/stations");
      await week(el)!.updateComplete;
      expect(showValues(el)).toEqual(["all", "rest", "bar"]);
      expect(week(el)!.station).toBeUndefined();
      expect(rowKeys(el, "2026-12-09")).toEqual(["rest", "bar"]);
      expect(
        week(el)!.shadowRoot!.querySelector(
          'section[data-date="2026-12-09"] .row[data-row="rest"]',
        )!.textContent,
      ).toContain("Lunch 13:00–16:00");
      expect(timesReads(paths)).toEqual([]);
      chooseShown(el, "bar");
      await expect.poll(() => week(el)!.departmentId).toBe("bar");
    },
  );

  it("a viewer reads a station's hours and the selected station's saved rule", async () => {
    const { el } = await mount(grillWeek, undefined, false, { readOnly: true });
    const policy = () => el.shadowRoot!.querySelector("[data-test=station-change-policy]");
    await expect.poll(() => showValues(el)).toContain("station:s1");
    expect(showValues(el)).toContain("show:all");
    expect(week(el)!.shadowRoot!.querySelector("wt-combobox")!.value).toBe("station:s1");
    await expect.poll(() => rowKeys(el, "2026-12-09")).toEqual(["s1"]);
    expect(
      week(el)!.shadowRoot!.querySelector('[data-date="2026-12-09"] [data-row="s1"] .block')
        ?.textContent,
    ).toContain("10:00–02:00");
    expect(policy()?.textContent?.trim()).toBe("Changes after sending: While held");
    expect(policy()!.tagName).toBe("P");
    expect(policy()!.children).toHaveLength(0);
    const hint = () =>
      week(el)!.shadowRoot!.querySelector("[data-test=station-explanation]")?.textContent;
    expect(hint()).toBeUndefined();
    for (const date of ["2026-12-09", "2026-12-14"]) {
      if (date === "2026-12-14") {
        week(el)!.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
        await expect.poll(() => dayName(el, date)).not.toBeNull();
      }
      await userEvent.click(dayName(el, date));
      await expect.poll(() => boxOpen(el)).toBe(true);
      await expect.poll(() => dayBox(el)?.rows.map((row) => row.name)).toContain("Grill");
      expect(
        dayBox(el)!.querySelector("[data-test=special-add], [data-test=special-edit]"),
      ).toBeNull();
      dayBox(el)!.hide();
      await expect.poll(() => dayBox(el)).toBeNull();
    }

    chooseShown(el, "station:s2");
    await expect
      .poll(() => policy()?.textContent?.trim())
      .toBe("Changes after sending: Not allowed");
    chooseShown(el, "bar");
    await expect.poll(policy).toBeNull();

    await toPhone(el);
    expect(hint()).toBeUndefined();
  });

  it.each(["pointer", "keyboard"] as const)(
    "a painter opened from Show all closes back onto the combined address (%s)",
    async (by) => {
      const press = async (target: HTMLElement) => {
        if (by === "pointer") return userEvent.click(target);
        target.focus();
        await userEvent.keyboard("{Enter}");
      };
      const combined = "/opening-hours/view/week/show/all/week/2026-12-09";
      const { el } = await mount(combined);
      await expect.poll(() => week(el)!.station?.state).toBe("ready");
      await week(el)!.updateComplete;
      await press(dayName(el, "2026-12-09"));
      await expect.poll(() => boxOpen(el)).toBe(true);
      const boxClosed = closed(dayBox(el)!, "calendar-day-box-close");
      await press(dayBox(el)!.querySelector<HTMLElement>("[data-test=edit-week]")!);
      await boxClosed;
      await expect.poll(() => painter(el)).not.toBeNull();
      const shown = painter(el)!;
      await shown.updateComplete;
      await expect
        .poll(() => frame(shown).shadowRoot?.querySelector("[data-test=cancel]"))
        .toBeTruthy();
      const close = closed(shown, "painter-close");
      await press(frame(shown).shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!);
      await close;
      await expect
        .poll(() => location.pathname)
        .toBe("/opening-hours/view/week/show/all/date/2026-12-09/week/2026-12-09");
      await expect.poll(() => painter(el)).toBeNull();
      expect(week(el)!.station?.state).toBe("ready");
    },
  );

  it("a station read for the next month, beside the last month's read, draws as loading", async () => {
    const { el, paths } = await mount(
      "/opening-hours/view/week/station/s1/week/2026-12-28",
      undefined,
      false,
      { holdMonths: ["2027-01"], timesAsDecember: true },
    );
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    week(el)!.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect.poll(() => week(el)!.date).toBe("2027-01-04");
    await expect
      .poll(() => timesReads(paths))
      .toContain(
        "/management-api/venue-service/stations/s1/service-times?from=2026-12-28&to=2027-01-31",
      );
    await new Promise((settled) => setTimeout(settled, 50));
    await el.updateComplete;
    expect(week(el)!.model?.month).toBe("2026-12");
    expect(week(el)!.station?.state).toBe("loading");
  });

  it("a station whose times have not answered draws as loading, not with the last station's", async () => {
    const { el, paths } = await mount(grillWeek, undefined, false, { holdTimes: ["s2"] });
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    chooseShown(el, "station:s2");
    await expect
      .poll(() => timesReads(paths))
      .toContain(
        "/management-api/venue-service/stations/s2/service-times?from=2026-11-30&to=2027-01-03",
      );
    await el.updateComplete;
    await week(el)!.updateComplete;
    expect(week(el)!.station).toEqual({ id: "s2", state: "loading" });
  });

  it("a station list delivered again unchanged hands the Week the same station", async () => {
    const watched = vi.spyOn(OpeningHoursApi.prototype, "watchStations");
    const { el } = await mount(grillWeek);
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    const shown = week(el)!.station;
    // STATIONS holds only the fields the Calendar reads, as the mocked station list does.
    const deliver = watched.mock.calls[0]![0] as (stations: readonly object[]) => void;
    deliver(structuredClone(STATIONS));
    await el.updateComplete;
    expect(week(el)!.station).toBe(shown);
    deliver(STATIONS.map((station) => ({ ...station, name: `${station.name} renamed` })));
    await el.updateComplete;
    const renamed = week(el)!.station;
    expect(renamed).not.toBe(shown);
    deliver(
      STATIONS.map((station) => ({ ...station, name: station.name + " renamed", colour: "red" })),
    );
    await expect
      .poll(
        () =>
          week(el)!.shadowRoot!.querySelector<HTMLElement>('[data-row="s1"] .block')?.dataset
            .colour,
      )
      .toBe("red");
  });

  it("a week across two months draws the station on every one of its days", async () => {
    const { el } = await mount("/opening-hours/view/week/station/s1/week/2026-12-28");
    await expect.poll(() => week(el)!.station?.state).toBe("ready");
    await week(el)!.updateComplete;
    const dates = weekDates("2026-12-28");
    expect(dates).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    for (const date of dates) expect(rowKeys(el, date), date).toEqual(["s1"]);
    const station = week(el)!.station as Extract<StationShow, { state: "ready" }>;
    const read = monthModel();
    for (const date of dates) {
      const day = station.model.days.find((row) => row.date === date)!;
      const { endMinute, dayCutover, holidays, specialDay, seasonId, closedAllDay } =
        read.days.find((row) => row.date === date)!;
      expect(day, date).toMatchObject({
        endMinute,
        dayCutover,
        holidays,
        specialDay,
        seasonId,
        closedAllDay,
      });
    }
  });
});

it("Show all draws departments before stations, preserves department actions and remembers its address through Month", async () => {
  const { el, paths } = await mount("/opening-hours/view/week/show/all/week/2026-12-09");
  await expect.poll(() => week(el)!.shadowRoot!.querySelector('[data-row="s1"]')).not.toBeNull();
  const rows = () => [
    ...week(el)!
      .shadowRoot!.querySelector('[data-date="2026-12-09"]')!
      .querySelectorAll<HTMLElement>(".row"),
  ];
  expect(rows().map((row) => row.dataset.row)).toEqual(["rest", "bar", "s2", "s1"]);
  expect(paths.filter((path) => path.includes("service-times?"))).toEqual([
    "/management-api/venue-service/stations/service-times?from=2026-11-30&to=2027-01-03",
  ]);
  expect(
    week(el)!.shadowRoot!.querySelector('[data-row="s1"] wt-icon[name="prep-station"]'),
  ).not.toBeNull();
  dayName(el, "2026-12-09").click();
  await expect.poll(() => boxOpen(el)).toBe(true);
  expect(boxButtons(el)).toContain("Make a special day");
  expect(dayBox(el)!.querySelector('a[href="/periods"]')?.textContent).toContain(
    "Change last orders",
  );
  expect(dayBox(el)!.rows.at(-1)?.name).toBe("Default · Grill");
  dayBox(el)!.hide();
  await expect.poll(() => boxOpen(el)).toBe(false);
  await chooseSpan(el, "month");
  await expect.poll(() => monthView(el)?.model).toBeDefined();
  expect(location.pathname).toContain("/show/all");
  expect(monthView(el)!.station).toMatchObject({ state: "ready", mixed: true });
  const optionValues = monthView(el)!
    .shadowRoot!.querySelector("wt-combobox")!
    .options.map((row) => row.value);
  expect(optionValues).toContain("show:all");
  history.back();
  await expect
    .poll(() => week(el)?.shadowRoot!.querySelector('[data-row="s1"]') ?? null)
    .not.toBeNull();
  expect(week(el)!.shadowRoot!.querySelector("wt-combobox")!.value).toBe("show:all");
});

it("a viewer can compare all prep stations", async () => {
  const { el } = await mount(
    "/opening-hours/view/week/show/stations/week/2026-12-09",
    undefined,
    false,
    { readOnly: true },
  );
  const rows = () => week(el)!.shadowRoot!;
  await expect.poll(() => rows().querySelector('[data-row="s1"]')).not.toBeNull();
  expect(rows().querySelector('[data-row="s2"]')).not.toBeNull();
  expect(rows().querySelector("wt-combobox")!.value).toBe("show:stations");
  expect(el.shadowRoot!.querySelector("[data-test=station-change-policy]")).toBeNull();
});

it("choosing a group, station or department keeps only that choice in the address", async () => {
  const { el } = await mount("/opening-hours/view/week/show/all/week/2026-12-09");
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  chooseShown(el, "bar");
  await expect
    .poll(() => location.pathname)
    .toBe("/opening-hours/view/week/department/bar/week/2026-12-09");
  expect(week(el)!.station).toBeUndefined();
  chooseShown(el, "show:stations");
  await expect
    .poll(() => location.pathname)
    .toBe("/opening-hours/view/week/show/stations/week/2026-12-09");
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  expect(
    [
      ...week(el)!
        .shadowRoot!.querySelector('section[data-date="2026-12-09"]')!
        .querySelectorAll<HTMLElement>(".row"),
    ].map((row) => row.dataset.row),
  ).toEqual(["s2", "s1"]);
  chooseShown(el, "station:s1");
  await expect
    .poll(() => location.pathname)
    .toBe("/opening-hours/view/week/station/s1/week/2026-12-09");
  await expect.poll(() => week(el)!.station?.id).toBe("s1");
});

it("retries the month and station times together when both lose the box", async () => {
  const answers: Answers = { liveData: new LiveData() };
  const { el, paths } = await mount(
    "/opening-hours/view/week/show/all/week/2026-12-09",
    undefined,
    false,
    answers,
  );
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  answers.monthFail = answers.timesFail = { code: "connection.failed" };
  el.api.rereadWatches();
  const panels = () => el.shadowRoot!.querySelectorAll("[data-first-read-failed]");
  await expect.poll(() => panels().length).toBe(1);
  expect(panels()[0]!.textContent).toContain("Can't reach the box.");
  expect(week(el)!.model).toBeDefined();
  answers.monthFail = answers.timesFail = undefined;
  paths.length = 0;
  await userEvent.click(el.shadowRoot!.querySelector("[data-first-read-retry]")!);
  await expect.poll(() => panels().length).toBe(0);
  expect(paths.some((path) => path.includes("/opening-hours/month?"))).toBe(true);
  expect(paths.some((path) => path.includes("/stations/service-times?"))).toBe(true);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
});

it("keeps loaded departments visible when Show all's station times fail, then adds recovered stations", async () => {
  const answers: Answers = { timesFail: REFUSED };
  const { el } = await mount(
    "/opening-hours/view/week/show/all/week/2026-12-09",
    undefined,
    false,
    answers,
  );
  await expect
    .poll(() =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim(),
    )
    .toBe("Prep-station times could not be loaded.");
  const rows = () =>
    [
      ...week(el)!.shadowRoot!.querySelectorAll<HTMLElement>(
        'section[data-date="2026-12-09"] .row',
      ),
    ].map((row) => row.dataset.row);
  expect(rows()).toEqual(["rest", "bar"]);
  expect(week(el)!.shadowRoot!.querySelector('[data-test="no-orders"]')).toBeNull();
  await userEvent.click(dayName(el, "2026-12-09"));
  await expect.poll(() => boxOpen(el)).toBe(true);
  expect(dayBox(el)!.rows.map((row) => row.name)).toEqual(["Restaurant", "Bar", "Prep stations"]);
  expect(dayBox(el)!.failure?.message).toBe("Prep-station times could not be loaded.");
  expect(dayBox(el)!.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
  expect(dayBox(el)!.rows.at(-1)!.text).toBe("");
  expect(dayBox(el)!.rows.at(-1)!.note).toBeUndefined();
  dayBox(el)!.hide();
  await expect.poll(() => boxOpen(el)).toBe(false);
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
  answers.timesFail = undefined;
  el.api.rereadWatches();
  await expect.poll(rows).toEqual(["rest", "bar", "s2", "s1"]);
  expect(el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")).toBeNull();
});

it("keeps departments distinct from station orders on a closed phone day, and keeps every station row", async () => {
  const { el } = await mount("/opening-hours/view/week/show/all/week/2026-12-25");
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  await toPhone(el);
  const card = () => week(el)!.shadowRoot!.querySelector('[data-test="day-card"]')!;
  const row = (id: string) => card().querySelector<HTMLElement>(`.row[data-row="${id}"]`)!;
  const words = (id: string) => row(id).querySelector<HTMLElement>(".words")!;
  expect(words("rest").textContent).toBe("Closed");
  expect(getComputedStyle(words("rest")).color).toBe(
    getComputedStyle(row("rest").querySelector(".row-name")!).color,
  );
  chooseShown(el, "show:stations");
  await expect
    .poll(() => [...card().querySelectorAll<HTMLElement>(".row")].map((item) => item.dataset.row))
    .toEqual(["s2", "s1"]);
  for (const id of ["s2", "s1"]) expect(words(id).textContent).toBe("Closed");
});

it.each([
  ["manager", "year", false, ""],
  ["manager", "month", false, ""],
  ["manager", "week", false, ""],
  ["viewer", "year", true, ""],
  ["viewer with a station in the address", "year", true, "station/s1/"],
  ["viewer with a station group in the address", "year", true, "show/stations/"],
] as const)(
  "a %s sees department sections and all planned stations in the %s day box",
  async (_, view, readOnly, filter) => {
    const suffix =
      view === "year" ? "year/2026" : view === "month" ? "month/2026-12" : "week/2026-12-09";
    const { el, paths } = await mount(
      `/opening-hours/view/${view}/${filter}${suffix}`,
      undefined,
      false,
      { readOnly },
    );
    if (view === "year") expect(paths.filter((path) => path.includes("/stations"))).toEqual([]);
    await expect.poll(() => el.shadowRoot!.querySelector(`opening-hours-${view}`)).not.toBeNull();
    const calendar = el.shadowRoot!.querySelector(`opening-hours-${view}`)!;
    await calendar.updateComplete;
    const date = "2026-12-09";
    const button =
      view === "week"
        ? dayName(el, date)
        : calendar.shadowRoot!.querySelector<HTMLElement>(`td[data-date="${date}"] button`)!;
    await userEvent.click(button);
    await expect
      .poll(() => dayBox(el)?.rows.map((row) => row.name))
      .toEqual(["Restaurant", "Bar", "Prep stations", "Default · Grill"]);
    expect(dayBox(el)!.sectioned).toBe(true);
    expect(
      dayBox(el)!
        .rows.filter((row) => row.strong)
        .map((row) => row.name),
    ).toEqual(["Restaurant", "Bar", "Prep stations"]);
    expect(paths.filter((path) => path.includes("/service-times?"))).toEqual([
      "/management-api/venue-service/stations/service-times?from=2026-11-30&to=2027-01-03",
    ]);
    const explanation = dayBox(el)!.shadowRoot!.querySelector(
      "section[aria-label='Prep stations']",
    )!;
    expect(explanation.textContent).toContain(
      "A station takes orders while its periods run, plus their last orders.",
    );
    const periods = dayBox(el)!.querySelector<HTMLAnchorElement>("a[href='/periods']")!;
    expect(periods.textContent?.trim()).toBe(
      readOnly ? "View Periods" : "Change last orders in Periods",
    );
    const season = dayBox(el)!.querySelector<HTMLAnchorElement>("a[data-test=edit-week]")!;
    expect(season.textContent!.trim()).toBe(
      readOnly ? "View Winter's standard week" : "Edit Winter's standard week",
    );
    expect(season.href).toContain("/view/season/season/winter");
    expect(dayBox(el)!.querySelector("[data-test=open-week]") !== null).toBe(view !== "week");
  },
);

it.each([
  ["show/all", "/periods"],
  ["department/rest", "/venue-operations/department/rest/view/periods"],
])(
  "closes the day box before the navigation guard handles its Periods link for %s",
  async (filter, destination) => {
    const { el } = await mount("/opening-hours/view/week/" + filter + "/week/2026-12-09");
    await userEvent.click(dayName(el, "2026-12-09"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    const guard = new NavigationGuard(window, {
      isDirty: () => false,
      request: async () => "proceeded",
    });
    onTestFinished(() => guard.dispose());
    onTestFinished(captureAppLinks(el, (path) => path === destination));
    const write = guard.write.bind(guard);
    const openDuringNavigation: boolean[] = [];
    vi.spyOn(guard, "write").mockImplementation((url, replace) => {
      if (new URL(url, location.href).pathname === destination)
        openDuringNavigation.push(boxOpen(el));
      return write(url, replace);
    });
    const link = dayBox(el)!.querySelector<HTMLAnchorElement>('a[slot="station-action"]')!;
    expect(link.getAttribute("href")).toBe(destination);
    await userEvent.click(link);
    await expect.poll(() => location.pathname).toBe(destination);
    expect(openDuringNavigation).toEqual([false]);
  },
);

it.each(["en", "es"])("groups stations with confirmed matching hours in %s", async (locale) => {
  setLocale(locale);
  const { el } = await mount("/opening-hours/view/week/show/all/week/2026-12-25");
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  await userEvent.click(dayName(el, "2026-12-25"));
  await expect
    .poll(() =>
      dayBox(el)
        ?.rows.slice(-2)
        .map(({ name, text }) => [name, text]),
    )
    .toEqual([
      [t("nav.prep_stations"), ""],
      ["Default · Grill", t("month.no_orders")],
    ]);
});

it("shows a bar in the day window while station times are pending", async () => {
  const { el } = await mount("/opening-hours/view/year/year/2026", undefined, false, {
    readOnly: true,
    holdBatch: true,
  });
  const year = yearView(el)!;
  await year.updateComplete;
  await userEvent.click(
    year.shadowRoot!.querySelector<HTMLElement>('td[data-date="2026-12-09"] button')!,
  );
  await expect
    .poll(() => dayBox(el)?.shadowRoot?.querySelector("section wt-placeholder"))
    .toBeTruthy();
});

it("names a failed Year station batch in the day box", async () => {
  const { el } = await mount("/opening-hours/view/year/show/stations/year/2026", undefined, false, {
    readOnly: true,
    timesFail: REFUSED,
  });
  const year = yearView(el)!;
  await year.updateComplete;
  await userEvent.click(
    year.shadowRoot!.querySelector<HTMLElement>('td[data-date="2026-12-09"] button')!,
  );
  await expect
    .poll(() => dayBox(el)?.shadowRoot?.querySelector('[role="alert"]')?.textContent?.trim())
    .toBe("Prep-station times could not be loaded.");
});

it("a manager goes straight to the special-day editor from a special station day", async () => {
  const { el } = await mount("/opening-hours/view/week/station/s1/week/2026-12-14");
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  await week(el)!.updateComplete;
  await userEvent.click(dayName(el, "2026-12-14"));
  await expect.poll(() => boxOpen(el)).toBe(true);
  expect(dayBox(el)!.rows.map((row) => row.name)).toEqual(["Prep stations", "Grill"]);
  expect(dayBox(el)!.querySelector("[data-test=special-edit]")).not.toBeNull();
  expect(dayBox(el)!.querySelector("a[data-test=edit-week]")).toBeNull();
  expect(dayBox(el)!.querySelector("[data-test=open-week]")).toBeNull();
});

it("a fully closed station day opens its box from the closed stretch", async () => {
  const { el } = await mount("/opening-hours/view/week/station/s1/week/2026-12-25");
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  await week(el)!.updateComplete;
  const closed = dayName(el, "2026-12-25")
    .closest("section")!
    .querySelector<HTMLElement>("[data-test=no-orders]")!;
  await userEvent.click(closed);
  await expect.poll(() => boxOpen(el)).toBe(true);
  expect(dayBox(el)!.line).toBe("Christmas Day");
});

it("keeps the phone Week pop-up open while its date heading remains visible on resize", async () => {
  const { el } = await mount("/opening-hours/view/week/week/2026-12-09");
  await toPhone(el);
  await userEvent.click(dayName(el, "2026-12-09"));
  await expect.poll(() => boxOpen(el)).toBe(true);
  window.dispatchEvent(new Event("resize"));
  expect(boxOpen(el)).toBe(true);
});

it("keeps a clicked station row anchored while its date heading is above a phone viewport", async () => {
  const stations = Array.from({ length: 12 }, (_, index) => ({
    ...STATIONS[0]!,
    id: `s${index}`,
    name: `Kitchen ${index}`,
    isDefault: index === 0,
  }));
  const { el } = await mount(
    "/opening-hours/view/week/show/all/week/2026-12-09",
    undefined,
    false,
    { stations },
  );
  await toPhone(el);
  await expect.poll(() => week(el)!.station?.state).toBe("ready");
  await week(el)!.updateComplete;
  const rows = week(el)!.shadowRoot!.querySelectorAll<HTMLElement>(".row");
  const row = rows[rows.length - 1]!;
  row.scrollIntoView({ block: "center" });
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const heading = dayName(el, "2026-12-09");
  expect(heading.getBoundingClientRect().bottom).toBeLessThan(0);
  await userEvent.click(row);
  await expect.poll(() => boxOpen(el)).toBe(true);
  window.scrollBy(0, -2);
  window.dispatchEvent(new Event("scroll"));
  expect(boxOpen(el)).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(focused()).toBe(heading);
});

it.each([
  "/opening-hours/view/week/station/s1/week/2026-12-09",
  "/opening-hours/view/week/week/2026-12-09?station=s1",
])("Year drops a station filter from %s", async (address) => {
  const { el } = await mount(address);
  const pushed = pushedPaths();
  await chooseSpan(el, "year");
  await expect.poll(() => yearView(el)?.model).toBeDefined();
  expect(location.pathname).toBe("/opening-hours/view/year/year/2026/month/2026-12");
  expect(location.search).toBe("");
  expect(pushed().at(-1)).toBe("/opening-hours/view/year/year/2026/month/2026-12");
  history.back();
  await expect.poll(() => week(el)?.model).toBeDefined();
  history.forward();
  await expect.poll(() => yearView(el)?.model).toBeDefined();
  yearView(el)!.dispatchEvent(
    new CustomEvent("year-month-open", {
      detail: { date: "2026-12-01" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => monthView(el)?.model).toBeDefined();
  expect(monthView(el)!.station).toBeUndefined();
  expect(location.pathname).toBe("/opening-hours/view/month/month/2026-12");
});

it("swiping the seasons scrolls to Add without changing Week", async () => {
  await toPhone();
  const { el } = await mount("/opening-hours/view/week/week/2026-12-02");
  const chips = el.shadowRoot!.querySelector("season-chips")!;
  const row = chips.shadowRoot!.querySelector<HTMLElement>(".row")!;
  await commands.touchGesture({
    at: 'season-chips [data-season="winter"]',
    moveBy: { x: -200, y: 0 },
  });
  const add = row.querySelector("[data-test=add-season]")!;
  await expect
    .poll(() => add.getBoundingClientRect().right)
    .toBeLessThanOrEqual(row.getBoundingClientRect().right + 1);
  expect(week(el)!.date).toBe("2026-12-02");
});
