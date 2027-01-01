import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { calendarRadios, spanOption } from "../testing/dashboard-choices.js";
import { html, LitElement } from "lit";
import { userEvent } from "vitest/browser";
import {
  CALENDAR_OWN_VIEW_IDS,
  registerCatalogue,
  setLocale,
  type CalendarViewHost,
  type DashboardCalendarView,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { applyTokens, NavigationGuard } from "@waitron/ui";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { OpeningHoursYear } from "../opening-hours-calendar.js";
import type { SpecialDayDetail, SpecialDayInput } from "../special-days.js";
import { OpeningHoursApi } from "./opening-hours-client.js";
import type { SpecialDayPainter } from "./special-day-painter.js";
import { frame, settle, summaryOf } from "../testing/special-day-painter-fixture.js";
import { emptyPageAtTop, resizeViewport } from "../testing/window-settled.js";
import { t, VENUE_SERVICE_STRINGS } from "./strings.js";

import "./opening-hours-screen.js";

type Screen = LitElement & { api: OpeningHoursApi; readOnly: boolean };
const hosts: HTMLElement[] = [];
const originalUrl = location.href;
beforeEach(() => {
  setLocale("en");
  history.replaceState(null, "", "/opening-hours/view/year");
});
async function useViewport(width: number, height: number) {
  const before = [innerWidth, innerHeight] as const;
  await resizeViewport(width, height);
  onTestFinished(() => resizeViewport(...before));
}
afterEach(async () => {
  vi.useRealTimers();
  await emptyPageAtTop(() => {
    for (const host of hosts.splice(0)) host.remove();
  });
  setLocale("en");
  history.replaceState(null, "", originalUrl);
});

function model(): OpeningHoursModel {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 0,
    currentBusinessDay: "2026-10-12",
    pending: null,
    timeZone: "Europe/Madrid",
    clockReadable: true,
    dayCutover: "06:00",
    menus: [
      { id: "lunch", name: "Lunch menu", active: true, includes: ["desserts", "drinks"] },
      { id: "desserts", name: "Desserts", active: true, includes: [] },
      { id: "drinks", name: "Drinks", active: true, includes: [] },
      { id: "staff", name: "Staff snacks", active: true, includes: [] },
    ],
    seasons: [],
    currentSeasonId: null,
    departments: [
      {
        id: "restaurant",
        name: "Restaurant",
        active: true,
        runningPeriodId: null,
        zones: [],
        periods: [
          {
            id: "p1",
            name: "Lunch",
            colour: "green",
            menuId: "lunch",
            staffMenuIds: ["staff"],
            floorPlanSetId: null,
          },
        ],
        seasonWeeks: [],
      },
      {
        id: "deli",
        name: "Deli",
        active: false,
        runningPeriodId: null,
        zones: [],
        periods: [],
        seasonWeeks: [],
      },
    ],
  };
}

/** Answers the special-day painter's season read with no season hours and the station list with
 *  no stations; the rest goes to `request`. */
function withSeasonDays(request: DashboardRequest): DashboardRequest {
  return (async (path, method, body, options) =>
    method === "GET" && path === "/management-api/stations"
      ? []
      : method === "GET" && path.includes("/opening-hours/season-days?")
        ? {
            days: new URL(path, "http://x").searchParams
              .get("dates")!
              .split(",")
              .map((date) => ({ date, seasonId: null, dayCutover: "06:00", departments: [] })),
          }
        : request(path, method, body, options)) as DashboardRequest;
}
/** A special-day write's answer as the server gives it: the stored day the request describes. */
function savedDay(path: string, method: string, body: unknown): SpecialDayDetail {
  const input = body as SpecialDayInput;
  return {
    id: method === "POST" ? "new" : decodeURIComponent(path.split("/").pop()!),
    name: input.name,
    repeatsYearly: input.repeatsYearly,
    dates: [...input.dates],
    paint: [],
    zonePaint: [],
  };
}
async function specialPainter(el: Screen) {
  await expect
    .poll(() =>
      el
        .shadowRoot!.querySelector("special-day-painter")
        ?.shadowRoot?.querySelector("painter-frame"),
    )
    .toBeTruthy();
  const form = el.shadowRoot!.querySelector<SpecialDayPainter>("special-day-painter")!;
  await expect.poll(() => form.shadowRoot!.querySelector("[data-test=loading]")).toBeNull();
  await settle(form);
  return form;
}
const painterSave = (form: SpecialDayPainter) =>
  frame(form).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
const painterChips = (form: SpecialDayPainter) =>
  [...form.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=date-chip]")].map(
    (chip) => chip.dataset.date,
  );

async function mount(request?: DashboardRequest, readOnly = false) {
  expect(
    customElements.get("dashboard-opening-hours-screen"),
    "Opening hours screen registered",
  ).toBeDefined();
  const el = document.createElement("dashboard-opening-hours-screen") as Screen;
  el.api = new OpeningHoursApi(
    withSeasonDays(
      request ??
        ((async (path: string) =>
          path.includes("/opening-hours/year?")
            ? yearRead(2026)
            : structuredClone(model())) as DashboardRequest),
    ),
  );
  el.readOnly = readOnly;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await expect.poll(() => drawnView(el)).toBeDefined();
  await el.updateComplete;
  return el;
}
const dayBox = (el: Screen) => el.shadowRoot!.querySelector("calendar-day-box");
const boxOpen = (el: Screen) =>
  dayBox(el)?.shadowRoot?.querySelector("[popover]")?.matches(":popover-open") ?? false;
const boxButtons = (el: Screen) =>
  [...(dayBox(el)?.querySelectorAll<HTMLElement>("wt-button, a[data-test=edit-week]") ?? [])].map(
    (button) => (button.textContent ?? "").trim(),
  );
const boxButton = (el: Screen, test: string) =>
  dayBox(el)?.querySelector<HTMLElement>(`[data-test=${test}]`) ?? null;
/** Which Opening hours view is drawn, known by its own heading. */
const drawnView = (el: Screen) =>
  el.shadowRoot!.querySelector("opening-hours-year")?.shadowRoot?.querySelector("[data-test=year]")
    ? "year"
    : el
          .shadowRoot!.querySelector("opening-hours-month")
          ?.shadowRoot?.querySelector("[data-test=month]")
      ? "month"
      : el
            .shadowRoot!.querySelector("opening-hours-week")
            ?.shadowRoot?.querySelector("[data-test=week]")
        ? "week"
        : undefined;
const chooseSpan = (el: Screen, span: string) => userEvent.click(spanOption(el, span));
it("falls back to an active department for an unknown link", async () => {
  history.replaceState(null, "", "/opening-hours/view/unknown/department/missing");
  const el = await mount();
  expect(drawnView(el)).toBe("year");
  await expect
    .poll(() => location.pathname)
    .toBe("/opening-hours/view/season/department/restaurant");
  expect(el.shadowRoot!.querySelector("season-painter")!.departmentId).toBe("restaurant");
});

it("ignores another screen's department link while Opening hours is mounted", async () => {
  history.replaceState(null, "", "/other-screen/view/periods/department/deli");
  const el = await mount();
  expect(drawnView(el)).toBe("year");
  expect(el.shadowRoot!.querySelector("season-painter")).toBeNull();
  expect(location.pathname).toBe("/other-screen/view/periods/department/deli");
});

it("recovers a failed initial load and ignores model reads that settle after removal", async () => {
  // Madrid's civil date is still 31 December; Kiritimati's is already 1 January.
  vi.setSystemTime(new Date("2026-12-31T22:30:00Z"));
  let reads = 0;
  let resolve!: (data: OpeningHoursModel) => void;
  const el = document.createElement("dashboard-opening-hours-screen");
  el.api = new OpeningHoursApi((async (path: string) => {
    if (path.includes("/opening-hours/year?")) return yearRead(2026);
    if (++reads === 1) throw new Error("offline");
    if (reads === 2) return model();
    return new Promise<OpeningHoursModel>((done) => {
      resolve = done;
    });
  }) as DashboardRequest);
  hosts.push(el);
  document.body.append(el);
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]"))
    .not.toBeNull();
  el.api.rereadWatches();
  await expect.poll(() => el.shadowRoot!.querySelector("opening-hours-year")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")).toBeNull();
  expect(el.shadowRoot!.querySelector("opening-hours-year")!.year).toBe(2026);
  el.api.rereadWatches();
  el.remove();
  const data = model();
  data.businessDayClock = { ...data.businessDayClock, timeZone: "Pacific/Kiritimati" };
  resolve(data);
  await new Promise((settled) => setTimeout(settled, 0));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("opening-hours-year")!.year).toBe(2026);
});

it("draws grey shapes under the heading until the opening hours are first read", async () => {
  let answer!: (data: OpeningHoursModel) => void;
  const el = document.createElement("dashboard-opening-hours-screen");
  el.api = new OpeningHoursApi((async (path: string) =>
    path.includes("/opening-hours/year?")
      ? yearRead(2026)
      : new Promise<OpeningHoursModel>((done) => {
          answer = done;
        })) as DashboardRequest);
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  const shape = () => el.shadowRoot!.querySelector("[data-test=calendar-loading] wt-placeholder");
  await expect.poll(shape, { timeout: 5_000 }).not.toBeNull();
  const heading = el.shadowRoot!.querySelector("h1")!.getBoundingClientRect();
  expect(shape()!.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(shape()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(heading.bottom);
  expect(drawnView(el as Screen)).toBeUndefined();
  answer(model());
  await expect.poll(() => drawnView(el as Screen)).toBe("year");
  expect(el.shadowRoot!.querySelector("[data-test=calendar-loading]")).toBeNull();
});

it("ends the grey shapes when the first read fails", async () => {
  let refuse!: (error: Error) => void;
  const el = document.createElement("dashboard-opening-hours-screen");
  el.api = new OpeningHoursApi(
    (() =>
      new Promise((_, reject) => {
        refuse = reject;
      })) as DashboardRequest,
  );
  hosts.push(el);
  document.body.append(el);
  const loading = () => el.shadowRoot!.querySelector("[data-test=calendar-loading]");
  await expect
    .poll(() => loading()?.querySelector("wt-placeholder"), { timeout: 5_000 })
    .toBeTruthy();
  refuse(new Error("offline"));
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]"))
    .not.toBeNull();
  expect(loading()).toBeNull();
});

it("reads no prep-station list, on the Year or on an old station address", async () => {
  const paths: string[] = [];
  const read = (async (path: string) => {
    paths.push(path);
    return path.includes("/opening-hours/year?") ? yearRead(2026) : structuredClone(model());
  }) as DashboardRequest;
  const el = document.createElement("dashboard-opening-hours-screen") as Screen;
  el.api = new OpeningHoursApi(withSeasonDays(read));
  hosts.push(el);
  document.body.append(el);
  await expect.poll(() => el.shadowRoot?.querySelector("opening-hours-year")).not.toBeNull();
  history.pushState(null, "", "/opening-hours?view=week&station=bar");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => el.shadowRoot?.querySelector("season-painter")).not.toBeNull();
  expect(paths.some((path) => path.startsWith("/management-api/stations"))).toBe(false);
});

it("shows the Spanish Calendar title", async () => {
  setLocale("es");
  const el = await mount();
  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Calendario");
});

function pickerModel(): OpeningHoursModel {
  const data = model();
  data.departments[0]!.zones = [{ id: "terrace", name: "Terrace", seasonWeeks: [] }];
  return {
    ...data,
    departments: [
      ...data.departments,
      {
        id: "bar",
        name: "Bar",
        active: true,
        runningPeriodId: null,
        zones: [],
        periods: [],
        seasonWeeks: [],
      },
    ],
  };
}
it("keeps a zone through Back and Forward and clears it when choosing a department", async () => {
  history.replaceState(null, "", "/opening-hours/view/year");
  const guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async () => "proceeded",
  });
  try {
    const el = await mount((async (path: string) =>
      path.includes("/opening-hours/year?")
        ? yearRead(2026)
        : structuredClone(pickerModel())) as DashboardRequest);
    const painter = () => el.shadowRoot!.querySelector("season-painter");
    history.pushState(null, "", "/opening-hours/view/season/department/restaurant/zone/terrace");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => painter()?.zoneId).toBe("terrace");
    expect(painter()!.departmentId).toBe("restaurant");
    history.back();
    await expect.poll(() => painter()).toBeNull();
    expect(location.pathname).toBe("/opening-hours/view/year");
    history.forward();
    await expect.poll(() => painter()?.zoneId).toBe("terrace");
    painter()!.dispatchEvent(
      new CustomEvent("painter-navigate", {
        detail: { seasonId: "", departmentId: "bar", zoneId: null },
        bubbles: true,
        composed: true,
      }),
    );
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/season/department/bar");
    await expect.poll(() => painter()?.zoneId).toBe("");
    expect(painter()!.departmentId).toBe("bar");
  } finally {
    guard.dispose();
  }
});
it("ignores a zone belonging to another department", async () => {
  history.replaceState(null, "", "/opening-hours/view/season/department/bar/zone/terrace");
  const el = await mount((async (path: string) =>
    path.includes("/opening-hours/year?")
      ? yearRead(2026)
      : structuredClone(pickerModel())) as DashboardRequest);
  await expect.poll(() => location.pathname).toBe("/opening-hours/view/season/department/bar");
  const painter = el.shadowRoot!.querySelector("season-painter")!;
  expect([painter.departmentId, painter.zoneId]).toEqual(["bar", ""]);
});

function yearRead(
  year: number,
  days: OpeningHoursYear["days"] = [],
  overrides: Partial<OpeningHoursYear> = {},
): OpeningHoursYear {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 0,
    currentBusinessDay: "2026-10-07",
    pending: null,
    year,
    timeZone: "Europe/Madrid",
    today: "2026-10-07",
    seasons: [],
    days,
    publicHolidaysAvailable: true,
    holidayCoverage: [],
    area: {
      addressKey: "fixture-address",
      readiness: "ready",
      options: [],
      required: false,
      chosen: null,
    },
    ...overrides,
  };
}
const yearHeading = (el: Screen) =>
  el.shadowRoot!.querySelector("opening-hours-year")?.shadowRoot?.querySelector("[data-test=year]")
    ?.textContent;

it("restores the Year URL and writes year navigation without a department picker", async () => {
  vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
  history.replaceState(null, "", "/opening-hours/view/year/year/2027?keep=yes");
  const years: string[] = [];
  const el = await mount((async (path: string) => {
    const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
    if (asked) {
      years.push(asked[1]!);
      return yearRead(Number(asked[1]));
    }
    if (path.endsWith("/special-days")) return [];
    return model();
  }) as DashboardRequest);
  expect(drawnView(el)).toBe("year");
  const year = el.shadowRoot!.querySelector("opening-hours-year");
  expect(year).not.toBeNull();
  await expect.poll(() => yearHeading(el)).toBe("2027");
  expect(el.shadowRoot!.querySelector("[name=departmentId]")).toBeNull();
  expect(years[0]).toBe("2027");
  (year!.shadowRoot!.querySelector("[data-step=next]") as HTMLElement).click();
  await expect.poll(() => location.pathname).toBe("/opening-hours/view/year/year/2028");
  expect(location.search).toBe("?keep=yes");
  await expect.poll(() => yearHeading(el)).toBe("2028");
  expect(el.shadowRoot!.querySelector("opening-hours-year")).toBe(year);
  history.replaceState(null, "", "/opening-hours/view/year/year/2025");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => yearHeading(el)).toBe("2025");
  expect(el.shadowRoot!.querySelector("opening-hours-year")).toBe(year);
  history.replaceState(null, "", "/opening-hours/view/year/year/2027-13");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => yearHeading(el)).toBe("2026");
  expect(years).toEqual(["2027", "2028", "2025", "2026"]);
});

describe("Year venue year fallback", () => {
  /** At 2027-01-01T10:00Z the venue's civil date is still 2026-12-31; the browser's year is 2027. */
  function venueModel(readable = true, timeZone = "Pacific/Pago_Pago") {
    return {
      ...model(),
      businessDayClock: { timeZone, dayCutover: "06:00", cutoverChanges: [] },
      timeZone,
      clockReadable: readable,
    };
  }
  function yearRequest(years: string[], opening: () => OpeningHoursModel) {
    return (async (path: string) => {
      const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
      if (asked) {
        years.push(asked[1]!);
        return yearRead(Number(asked[1]));
      }
      if (path.endsWith("/special-days")) return [];
      return opening();
    }) as DashboardRequest;
  }
  it("replaces the browser's year with the venue's year when no year is chosen", async () => {
    vi.setSystemTime(new Date("2027-01-01T10:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year");
    const years: string[] = [];
    const el = await mount(yearRequest(years, () => venueModel()));
    await expect.poll(() => yearHeading(el)).toBe("2026");
    expect(years).toEqual(["2026"]);
    expect(location.pathname).toBe("/opening-hours/view/year");
  });
  it("opens the venue's civil year before New Year's Day cutover", async () => {
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    history.replaceState(null, "", "/opening-hours");
    const years: string[] = [];
    const el = await mount(yearRequest(years, () => venueModel(true, "Europe/Madrid")));
    await expect.poll(() => yearHeading(el)).toBe("2027");
    expect(years).toEqual(["2027"]);
  });
  it("uses the venue's year after an invalid-year popstate", async () => {
    vi.setSystemTime(new Date("2027-01-01T10:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year/year/2028");
    const el = await mount(yearRequest([], () => venueModel()));
    await expect.poll(() => yearHeading(el)).toBe("2028");
    history.replaceState(null, "", "/opening-hours/view/year/year/2028x");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => yearHeading(el)).toBe("2026");
  });
  it("keeps a valid explicit year across later venue-date reads", async () => {
    vi.setSystemTime(new Date("2027-01-01T10:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year/year/2028");
    let timeZone = "Pacific/Pago_Pago";
    const years: string[] = [];
    const el = await mount(yearRequest(years, () => venueModel(true, timeZone)));
    await expect.poll(() => yearHeading(el)).toBe("2028");
    timeZone = "Pacific/Kiritimati";
    el.api.rereadWatches();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(yearHeading(el)).toBe("2028");
    expect(new Set(years)).toEqual(new Set(["2028"]));
  });
  it("keeps an operator's year choice when the venue's first readable date arrives", async () => {
    vi.setSystemTime(new Date("2027-01-01T10:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year");
    let readable = false;
    const el = await mount(yearRequest([], () => venueModel(readable)));
    await expect.poll(() => yearHeading(el)).toBe("2027");
    el.shadowRoot!.querySelector("opening-hours-year")!
      .shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!
      .click();
    await expect.poll(() => yearHeading(el)).toBe("2028");
    readable = true;
    el.api.rereadWatches();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(yearHeading(el)).toBe("2028");
    expect(location.pathname).toBe("/opening-hours/view/year/year/2028");
    history.replaceState(null, "", "/opening-hours/view/year/year/2028x");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => yearHeading(el)).toBe("2026");
  });
});

describe("Year special-day actions", () => {
  const stored = {
    id: "annual/day",
    name: "Anniversary",
    repeatsYearly: true,
    dates: [
      { date: "2025-10-13", closedAllDay: false },
      { date: "2025-10-14", closedAllDay: true },
    ],
    paint: [
      {
        departmentId: "restaurant",
        date: "2025-10-13",
        ranges: [{ periodId: "lunch", startsAt: "12:00", endsAt: "16:00" }],
      },
    ],
    zonePaint: [],
  };
  const feast = {
    id: "feast/2025",
    name: "Public feast",
    repeatsYearly: false,
    dates: [{ date: "2025-10-12", closedAllDay: true, holidayName: "Public feast" }],
    paint: [],
    zonePaint: [],
  };
  const olderFeast = { id: "feast/2024", name: "Public feast", latestDate: "2024-10-12" };
  async function yearMount(
    options: {
      withFeast?: boolean;
      refuse?: unknown;
      readFails?: boolean;
      listFails?: boolean;
      oneOff?: boolean;
    } = {},
  ) {
    const {
      withFeast = false,
      refuse,
      readFails = false,
      listFails = false,
      oneOff = false,
    } = options;
    history.replaceState(null, "", "/opening-hours/view/year/year/2026");
    const writes: unknown[][] = [];
    const created = new Map<string, SpecialDayDetail>();
    let reads = 0;
    let stationReads = 0;
    const el = await mount((async (path, method, body) => {
      if (method !== "GET") {
        writes.push([path, method, body]);
        if (refuse) throw refuse;
        if (method === "DELETE") return undefined;
        const saved = savedDay(path, method, body);
        if (method === "POST") created.set(saved.id, saved);
        return saved;
      }
      const createdDay = created.get(decodeURIComponent(path.split("/").pop()!));
      if (path.includes("/special-days/") && createdDay) return structuredClone(createdDay);
      if (path.includes("/hours?")) stationReads++;
      if (path.includes("/opening-hours/month?")) return { days: [] };
      if (path.endsWith("/special-days") && listFails) throw { code: "connection.failed" };
      if (path.endsWith("/special-days"))
        return withFeast
          ? [{ ...olderFeast }, summaryOf(feast), summaryOf(stored)]
          : [summaryOf(stored)];
      if (path.split("?")[0]!.endsWith("/special-days/annual%2Fday")) {
        if (readFails) throw { code: "connection.failed" };
        return { ...structuredClone(stored), repeatsYearly: !oneOff };
      }
      if (path.endsWith("/special-days/feast%2F2025")) return structuredClone(feast);
      if (path.endsWith("/opening-hours/year?year=2026")) {
        reads++;
        return yearRead(2026, [
          {
            date: "2026-10-13",
            seasonId: null,
            specialDay: { id: stored.id, name: stored.name },
            holidays: [],
            tone: "special_day",
            closed: false,
          },
          {
            date: "2026-10-12",
            seasonId: null,
            specialDay: null,
            holidays: [
              {
                id: "public",
                date: "2026-10-12",
                name: "Public feast",
                scope: "national",
                sourceId: "official",
              },
            ],
            tone: "public_holiday",
            closed: false,
          },
        ]);
      }
      return model();
    }) as DashboardRequest);
    const cal = el.shadowRoot!.querySelector("opening-hours-year")!;
    await expect
      .poll(() => cal.shadowRoot!.querySelector("td[data-date='2026-10-13']"))
      .not.toBeNull();
    return { el, cal, writes, reads: () => reads, stationReads: () => stationReads };
  }
  async function action(
    cal: HTMLElementTagNameMap["opening-hours-year"],
    date: string,
    kind: string,
  ) {
    const trigger = cal.shadowRoot!.querySelector<HTMLElement>(`td[data-date='${date}'] button`);
    expect(trigger, "the year offers the date").not.toBeNull();
    trigger!.click();
    const el = cal.getRootNode() as ShadowRoot;
    await expect.poll(() => boxButton(el.host as Screen, `special-${kind}`)).not.toBeNull();
    boxButton(el.host as Screen, `special-${kind}`)!.click();
  }
  function field(form: SpecialDayPainter, name: string) {
    return form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      `wt-input[name=${name}]`,
    )!;
  }
  async function change(form: SpecialDayPainter, name: string, value: string) {
    field(form, name).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await settle(form);
  }
  const save = (form: SpecialDayPainter) => painterSave(form).click();

  it("Edit opens the stored special day in the painter and a name change sends its dates unchanged and no paint", async () => {
    const { el, cal, writes, reads, stationReads } = await yearMount();
    await action(cal, "2026-10-13", "edit");
    const form = await specialPainter(el);
    expect(form.specialDayId).toBe("annual/day");
    expect(field(form, "name").value).toBe("Anniversary");
    await change(form, "name", "New anniversary");
    save(form);
    await expect
      .poll(() => writes)
      .toEqual([
        [
          "/management-api/venue-service/special-days/annual%2Fday",
          "PUT",
          {
            expectedClockRevision: 0,
            name: "New anniversary",
            repeatsYearly: true,
            dates: stored.dates,
          },
        ],
      ]);
    await expect.poll(() => painterSave(form).disabled).toBe(true);
    await expect.poll(reads).toBe(2);
    expect(stationReads()).toBe(0);
  });
  it("a public holiday opens the painter pre-filled with its name and date and creates a special day", async () => {
    const { el, cal, writes, reads } = await yearMount();
    await action(cal, "2026-10-12", "add");
    const form = await specialPainter(el);
    expect(form.shadowRoot!.querySelector("[data-test=add-to]")).toBeNull();
    expect(field(form, "name").value).toBe("Public feast");
    save(form);
    await expect
      .poll(() => writes)
      .toEqual([
        [
          "/management-api/venue-service/special-days",
          "POST",
          {
            expectedClockRevision: 0,
            name: "Public feast",
            repeatsYearly: false,
            dates: [{ date: "2026-10-12", closedAllDay: false }],
          },
        ],
      ]);
    await expect.poll(reads).toBe(2);
  });
  it("Add to <name> opens the venue's latest same-named special day with the date added, written only on Save", async () => {
    const { el, cal, writes, reads } = await yearMount({ withFeast: true });
    await action(cal, "2026-10-12", "add");
    let form = await specialPainter(el);
    await expect.poll(() => form.shadowRoot!.querySelector("[data-test=add-to]")).not.toBeNull();
    expect(form.shadowRoot!.querySelector("[data-test=add-to]")!.textContent).toContain(
      "Add to Public feast",
    );
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=add-to]")!.click();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/special-day/feast%2F2025");
    form = await specialPainter(el);
    await expect.poll(() => painterChips(form)).toEqual(["2025-10-12", "2026-10-12"]);
    expect(writes).toEqual([]);
    save(form);
    await expect
      .poll(() => writes)
      .toEqual([
        [
          "/management-api/venue-service/special-days/feast%2F2025",
          "PUT",
          {
            expectedClockRevision: 0,
            name: "Public feast",
            repeatsYearly: false,
            dates: [
              { date: "2025-10-12", closedAllDay: true },
              { date: "2026-10-12", closedAllDay: false },
            ],
          },
        ],
      ]);
    await expect.poll(reads).toBe(2);
  });
  it("opens a public holiday's painter with no offer when the special-day list cannot be read", async () => {
    const { el, cal } = await yearMount({ withFeast: true, listFails: true });
    await action(cal, "2026-10-12", "add");
    const form = await specialPainter(el);
    expect(form.shadowRoot!.querySelector("[data-test=add-to]")).toBeNull();
    expect(field(form, "name").value).toBe("Public feast");
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
  });
  it("shows a refused save of the date Add to added beside Save, keeping the painter open", async () => {
    const { el, cal, writes } = await yearMount({
      withFeast: true,
      refuse: { code: "hours.clock_changed" },
    });
    await action(cal, "2026-10-12", "add");
    let form = await specialPainter(el);
    await expect.poll(() => form.shadowRoot!.querySelector("[data-test=add-to]")).not.toBeNull();
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=add-to]")!.click();
    await expect.poll(() => painterChips(form)).toEqual(["2025-10-12", "2026-10-12"]);
    form = await specialPainter(el);
    save(form);
    await expect.poll(() => writes.length).toBe(1);
    await expect.poll(() => frame(form).refusal).toBe(t("hours.clock_changed"));
    expect(el.shadowRoot!.querySelector("special-day-painter")).toBe(form);
  });
  it("shows the holiday-name note when a date added in the painter is a holiday the year shows", async () => {
    const { el, cal } = await yearMount();
    await action(cal, "2026-10-11", "add");
    const form = await specialPainter(el);
    expect(form.shadowRoot!.querySelector("[data-test=holiday-note]")).toBeNull();
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=add-dates]")!.click();
    await settle(form);
    form.shadowRoot!.querySelector("add-dates-calendar")!.dispatchEvent(
      new CustomEvent("add-dates", {
        detail: { dates: ["2026-10-12"] },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(form);
    expect(form.shadowRoot!.querySelector("[data-test=holiday-note]")).not.toBeNull();
  });
  it("says in the painter when the special day cannot be read", async () => {
    const { el, cal } = await yearMount({ readFails: true });
    await action(cal, "2026-10-13", "edit");
    const form = await specialPainter(el);
    expect(
      form.shadowRoot!.querySelector('[slot="hint"] [data-first-read-failed]')?.textContent,
    ).toContain(readStateCopy("en").unreachable);
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
  });
  it("Make on a plain date creates a special day in the painter and refreshes the year", async () => {
    const { el, cal, writes, reads } = await yearMount();
    await action(cal, "2026-10-16", "add");
    const form = await specialPainter(el);
    await change(form, "name", "World cup final");
    save(form);
    await expect
      .poll(() => writes)
      .toEqual([
        [
          "/management-api/venue-service/special-days",
          "POST",
          {
            expectedClockRevision: 0,
            name: "World cup final",
            repeatsYearly: false,
            dates: [{ date: "2026-10-16", closedAllDay: false }],
          },
        ],
      ]);
    await expect.poll(reads).toBe(2);
  });
});

async function makeFromYear(el: Screen, date: string) {
  const year = el.shadowRoot!.querySelector("opening-hours-year")!;
  await expect
    .poll(() => year.shadowRoot!.querySelector(`td[data-date='${date}'] button`))
    .not.toBeNull();
  year.shadowRoot!.querySelector<HTMLElement>(`td[data-date='${date}'] button`)!.click();
  await expect.poll(() => boxButton(el, "special-add")).not.toBeNull();
  boxButton(el, "special-add")!.click();
}
it("Make over the Year pre-fills a holiday the year read names when the month read holds no row for the date", async () => {
  history.replaceState(null, "", "/opening-hours/view/year");
  const el = await mount((async (path, method) => {
    if (method !== "GET") throw new Error(`unexpected ${method} ${path}`);
    if (path.endsWith("/special-days")) return [];
    if (path.includes("/opening-hours/month?")) return { days: [] };
    if (path.includes("/opening-hours/year?"))
      return yearRead(2026, [
        {
          date: "2026-11-04",
          seasonId: null,
          specialDay: null,
          holidays: [
            {
              id: "h",
              date: "2026-11-04",
              name: "Town feast",
              scope: "local",
              sourceId: "official",
            },
          ],
          tone: "public_holiday",
          closed: false,
        },
      ]);
    return structuredClone(model());
  }) as DashboardRequest);
  await makeFromYear(el, "2026-11-04");
  const editor = await specialPainter(el);
  expect(
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
      .value,
  ).toBe("Town feast");
});
it("a special-day painter opened from the Year keeps its revision through a passive replacement", async () => {
  const data = model();
  data.clockRevision = 7;
  const calendar = { clockRevision: 7 };
  const writes: unknown[] = [];
  let openingReads = 0;
  history.replaceState(null, "", "/opening-hours/view/year");
  const el = await mount((async (path, method, body) => {
    if (method === "GET") {
      if (path.endsWith("/opening-hours")) openingReads++;
      if (path.endsWith("/special-days")) return [];
      if (path.includes("/opening-hours/month?")) return { days: [] };
      if (path.includes("/opening-hours/year?"))
        return yearRead(2026, [], { clockRevision: calendar.clockRevision });
      return structuredClone(data);
    }
    writes.push(body);
    throw { code: "hours.clock_changed" };
  }) as DashboardRequest);
  await makeFromYear(el, "2026-11-04");
  const editor = await specialPainter(el);
  editor.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "Festival" },
      bubbles: true,
      composed: true,
    }),
  );
  await settle(editor);
  data.clockRevision = 8;
  calendar.clockRevision = 8;
  data.departments[0]!.name = "Updated Restaurant";
  el.api.rereadWatches();
  await expect.poll(() => openingReads).toBe(2);
  await el.updateComplete;
  await expect.poll(() => editor.model.departments[0]!.name).toBe("Updated Restaurant");
  painterSave(editor).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    name: "Festival",
    dates: [{ date: "2026-11-04", closedAllDay: false }],
    expectedClockRevision: 7,
  });
  await expect.poll(() => frame(editor).refusal).toBe(t("hours.clock_changed"));
});

describe("Year view", () => {
  type YearModel = OpeningHoursYear;
  function yearModel(year: number, overrides: Partial<YearModel> = {}): YearModel {
    return {
      businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
      clockRevision: 4,
      currentBusinessDay: "2026-10-12",
      pending: null,
      year,
      timeZone: "Europe/Madrid",
      today: "2026-10-12",
      seasons: [
        { id: "all", name: "All year", startsOn: "01-01", lastDay: "12-31", colour: "grey" },
      ],
      days: [
        {
          date: `${year}-10-13`,
          seasonId: "all",
          specialDay: { id: "annual/day", name: "Anniversary" },
          holidays: [],
          tone: "special_day",
          closed: false,
        },
      ],
      publicHolidaysAvailable: true,
      holidayCoverage: [],
      area: {
        addressKey: "fixture-address",
        readiness: "ready",
        options: [
          { key: "bcn", name: "Barcelona" },
          { key: "gir", name: "Girona" },
        ],
        required: false,
        chosen: "bcn",
      },
      ...overrides,
    };
  }
  async function yearMount(address: string, readOnly = false, failYear = 0) {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", address);
    const years: string[] = [];
    const writes: unknown[][] = [];
    let openingReads = 0;
    let listReads: unknown[] = [];
    const months: string[] = [];
    let failures = failYear;
    const el = await mount(
      (async (path: string, method: string, body: unknown, options) => {
        if (method !== "GET") {
          writes.push([path, method, body]);
          return { id: "new" };
        }
        if (path.includes("/opening-hours/month?")) {
          const { monthModel } = await import("../testing/opening-hours-month-fixture.js");
          months.push(new URL(path, location.href).searchParams.get("month")!);
          return monthModel({ month: new URL(path, location.href).searchParams.get("month")! });
        }
        const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
        if (asked) {
          years.push(asked[1]!);
          if (failures-- > 0) throw { code: "connection.failed" };
          return yearModel(Number(asked[1]));
        }
        if (path.endsWith("/special-days")) {
          listReads = [...listReads, options];
          return [
            { id: "annual/day", name: "Anniversary", latestDate: null },
            { id: "later", name: "Later fair", latestDate: null },
          ];
        }
        if (path.endsWith("/opening-hours")) openingReads++;
        return model();
      }) as DashboardRequest,
      readOnly,
    );
    const view = () => el.shadowRoot!.querySelector("opening-hours-year");
    return {
      el,
      view,
      years,
      writes,
      months,
      openingReads: () => openingReads,
      listReads: () => listReads,
    };
  }

  it("leaves Year at the top on entry and scrolls when Today returns from another year", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    onTestFinished(() => scroll.mockRestore());
    const { view, years } = await yearMount("/opening-hours");
    const october = () => view()?.shadowRoot?.querySelector('[data-month="2026-10"]');
    const scrolledToOctober = () =>
      scroll.mock.contexts.filter((context) => context === october()).length;
    await expect.poll(() => view()?.model?.year).toBe(2026);
    await view()!.updateComplete;
    expect(scroll).not.toHaveBeenCalled();
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect.poll(() => view()?.model?.year).toBe(2027);
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!.click();
    await expect.poll(() => years).toEqual(["2026", "2027", "2026"]);
    await expect.poll(scrolledToOctober).toBe(1);
    vi.setSystemTime(new Date("2026-10-31T23:30:00Z"));
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!.click();
    await expect
      .poll(() => (scroll.mock.contexts.at(-1) as HTMLElement)?.dataset.month)
      .toBe("2026-11");
    expect(
      view()!.shadowRoot!.querySelector("[data-current-month]")?.getAttribute("data-month"),
    ).toBe("2026-11");
  });

  it("switches to Today's Month after Today replaced a picked date in the same Year", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year/date/2026-12-10/year/2026");
    await expect.poll(() => view()?.model?.year).toBe(2026);
    await userEvent.click(view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!);
    await chooseSpan(el, "month");
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-month")?.month)
      .toBe("2026-10");
  });

  it("opens the picked day in Week when End selects the last Calendar view", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year/date/2026-12-10/year/2026");
    await expect.poll(() => view()?.model?.year).toBe(2026);
    spanOption(el, "year").focus();
    await userEvent.keyboard("{End}");
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-week")?.date)
      .toBe("2026-12-10");
  });

  it("keeps a future Year in view when switching to Month", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year/year/2028");
    await expect.poll(() => view()?.model?.year).toBe(2028);
    await chooseSpan(el, "month");
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-month")?.month)
      .toBe("2028-01");
  });

  it("opens on the venue's current year when the address names no view and no week parameter", async () => {
    const { el, view, years } = await yearMount("/opening-hours");
    expect(drawnView(el)).toBe("year");
    expect(spanOption(el, "year").getAttribute("aria-checked")).toBe("true");
    await expect.poll(() => view()?.model?.year).toBe(2026);
    expect(years).toEqual(["2026"]);
    expect(el.shadowRoot!.querySelector("[name=departmentId]")).toBeNull();
    expect(el.shadowRoot!.querySelector("hours-calendar")).toBeNull();
    expect(location.pathname).toBe("/opening-hours");
  });

  it.each([
    ["a department", "/opening-hours/department/restaurant"],
    ["a zone", "/opening-hours/zone/z1"],
    ["an unknown view", "/opening-hours/view/nonsense"],
  ])("opens the painter over the Year when the address names %s", async (_, address) => {
    const { el, years } = await yearMount(address);
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/season/department/restaurant");
    expect(drawnView(el)).toBe("year");
    expect(el.shadowRoot!.querySelector("season-painter")!.departmentId).toBe("restaurant");
    await expect.poll(() => years).toEqual(["2026"]);
  });

  it("keeps the Year and explains a missing season in a short address", async () => {
    const { el, years } = await yearMount("/opening-hours/season/winter");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year");
    expect(drawnView(el)).toBe("year");
    expect(el.shadowRoot!.querySelector("season-painter")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-banner")?.message).toBe(
      "This season is no longer available.",
    );
    await expect.poll(() => years).toEqual(["2026"]);
  });

  it("hands the Year its model and read-only", async () => {
    const { el, view, years, listReads } = await yearMount("/opening-hours/view/year/year/2027");
    await expect.poll(() => view()?.model?.year).toBe(2027);
    expect(view()!.readOnly).toBe(false);
    for (const gone of ["api", "specialDays"]) expect(gone in view()!).toBe(false);
    el.api.rereadWithSpecialDays();
    await expect.poll(() => years).toEqual(["2027", "2027"]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(listReads()).toEqual([]);
  });

  async function heldMount(address: string, hold: (path: string) => boolean, readOnly = false) {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", address);
    const held: { path: string; release: (value: unknown) => void }[] = [];
    const el = await mount(
      (async (path: string) => {
        const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
        const answer = asked
          ? yearModel(Number(asked[1]))
          : path.endsWith("/special-days")
            ? []
            : model();
        if (!hold(path)) return answer;
        return new Promise<unknown>((release) => held.push({ path, release }));
      }) as DashboardRequest,
      readOnly,
    );
    const view = () => el.shadowRoot!.querySelector("opening-hours-year")!;
    return { el, view, held };
  }

  const yearDate = (view: HTMLElementTagNameMap["opening-hours-year"], date: string) =>
    view.shadowRoot!.querySelector<HTMLElement>(`td[data-date="${date}"] button`)!;
  async function shownYear(view: () => HTMLElementTagNameMap["opening-hours-year"] | null) {
    await expect.poll(() => view()?.model?.year).toBe(2026);
    await view()!.updateComplete;
    return view()!;
  }

  it("a date opens its box over the real Year, from that date's month", async () => {
    await useViewport(1280, 800);
    const { el, view, months } = await yearMount("/opening-hours/view/year/year/2026");
    // December is the Year's last row, too near the page's foot for the filled box below it on CI's
    // fonts (A771). The room lets the date sit mid-window; a box at the page's foot is "keeps a box
    // near the bottom on screen when its month arrives".
    const room = document.createElement("div");
    room.style.height = `${innerHeight}px`;
    hosts.push(room);
    document.body.append(room);
    const year = await shownYear(view);
    const button = yearDate(year, "2026-12-10");
    button.scrollIntoView({ block: "center" });
    await userEvent.click(button);
    await expect.poll(() => boxOpen(el)).toBe(true);
    const box = dayBox(el)!;
    expect(button.getRootNode()).toBe(year.shadowRoot);
    expect(box.getRootNode()).toBe(el.shadowRoot);
    expect(box.heading).toBe("Thu 10 Dec");
    // Placed again once the month's hours arrive, so measured after them.
    await expect.poll(() => box.line).toBe("Winter's standard hours");
    await box.updateComplete;
    const placed = box.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
    expect(Math.abs(placed.top - button.getBoundingClientRect().bottom - 4)).toBeLessThanOrEqual(1);
    expect(box.rows.length).toBeGreaterThan(0);
    expect(box.loading).toBe(false);
    expect(months).toEqual(["2026-10", "2026-12"]);
    await userEvent.click(yearDate(year, "2026-12-11"));
    await expect.poll(() => dayBox(el)?.heading).toBe("Fri 11 Dec");
    await expect.poll(() => dayBox(el)?.line).toBe("Winter's standard hours");
    expect(months).toEqual(["2026-10", "2026-12"]);
  });

  it("a holiday's box names it and Make pre-fills it", async () => {
    const { el, view, writes } = await yearMount("/opening-hours/view/year/year/2026");
    await userEvent.click(yearDate(await shownYear(view), "2026-12-08"));
    await expect.poll(() => dayBox(el)?.name).toBe("Immaculate Conception");
    boxButton(el, "special-add")!.click();
    const form = await specialPainter(el);
    expect(form.specialDayId).toBeNull();
    expect(form.date).toBe("2026-12-08");
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!
        .value,
    ).toBe("Immaculate Conception");
    expect(writes).toEqual([]);
  });

  it("shows loading shapes until the date's month answers", async () => {
    const { el, view, held } = await heldMount("/opening-hours/view/year/year/2026", (path) =>
      path.endsWith("/opening-hours/month?month=2026-12"),
    );
    await userEvent.click(yearDate(await shownYear(view), "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    expect(dayBox(el)!.loading).toBe(true);
    expect(dayBox(el)!.line).toBe("");
    expect(boxButtons(el)).toEqual(["Make a special day", "Open this week"]);
    await expect.poll(() => held.length).toBe(1);
    const { monthModel } = await import("../testing/opening-hours-month-fixture.js");
    held[0]!.release(monthModel({ month: "2026-12" }));
    await expect.poll(() => dayBox(el)?.line).toBe("Winter's standard hours");
    expect(dayBox(el)!.loading).toBe(false);
    expect(dayBox(el)!.rows.length).toBeGreaterThan(0);
  });

  it("keeps a box near the bottom on screen when its month arrives", async () => {
    await useViewport(390, 640);
    expect([window.innerWidth, window.innerHeight]).toEqual([390, 640]);
    const { el, view, held } = await heldMount("/opening-hours/view/year/year/2026", (path) =>
      path.endsWith("/opening-hours/month?month=2026-12"),
    );
    const button = yearDate(await shownYear(view), "2026-12-28");
    button.scrollIntoView({ block: "end" });
    await userEvent.click(button);
    await expect.poll(() => boxOpen(el)).toBe(true);
    await expect.poll(() => held.length).toBe(1);
    const { monthModel } = await import("../testing/opening-hours-month-fixture.js");
    held[0]!.release(monthModel({ month: "2026-12" }));
    await expect.poll(() => dayBox(el)?.rows.length).toBeGreaterThan(0);
    const placed = () =>
      dayBox(el)!.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
    await expect.poll(() => placed().bottom).toBeLessThanOrEqual(640);
    expect(placed().top).toBeGreaterThanOrEqual(0);
    expect(placed().left).toBeGreaterThanOrEqual(0);
    expect(placed().right).toBeLessThanOrEqual(390);
  });

  it("shows the same month failure only in the open day window", async () => {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year/year/2026");
    const el = await mount((async (path: string) => {
      if (path.includes("/opening-hours/month?")) throw { code: "server.internal" };
      if (path.includes("/opening-hours/year?")) return yearModel(2026);
      return path.endsWith("/special-days") ? [] : model();
    }) as DashboardRequest);
    const panel = () => el.shadowRoot!.querySelector("[data-first-read-failed]");
    await expect.poll(panel).not.toBeNull();
    yearDate(
      await shownYear(() => el.shadowRoot!.querySelector("opening-hours-year")),
      "2026-10-13",
    ).click();
    await expect.poll(() => dayBox(el)?.failure?.message).toBe(t("opening.load_error"));
    expect(panel()).toBeNull();
    dayBox(el)!.hide();
    await expect.poll(panel).not.toBeNull();
  });

  it("says when the date's month cannot be read", async () => {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year/year/2026");
    let offline = false;
    let monthReads = 0;
    const el = await mount((async (path: string) => {
      if (path.includes("/opening-hours/month?")) {
        monthReads++;
        throw { code: "connection.failed" };
      }
      const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
      if (asked && offline) throw { code: "connection.failed" };
      if (asked) return yearModel(Number(asked[1]));
      return path.endsWith("/special-days") ? [] : model();
    }) as DashboardRequest);
    const view = () => el.shadowRoot!.querySelector("opening-hours-year");
    const retries = () => el.shadowRoot!.querySelectorAll("[data-first-read-retry]");
    await expect.poll(() => retries().length).toBe(1);
    expect(
      el.shadowRoot!.querySelector("[data-test=calendar-now] [data-first-read-retry]"),
    ).toBeNull();
    const before = monthReads;
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => monthReads).toBe(before + 1);
    yearDate(await shownYear(view), "2026-10-13").click();
    await expect.poll(() => boxOpen(el)).toBe(true);
    await expect.poll(() => dayBox(el)?.failure?.message).toBe(t("opening.load_error"));
    expect(dayBox(el)!.loading).toBe(false);
    expect(dayBox(el)!.line).toBe("Anniversary");
    expect(boxButtons(el)).toEqual(["Open this week", "Edit Anniversary"]);
    offline = true;
    el.api.rereadWatches();
    await expect.poll(() => view()?.readFailed).toBe(true);
    expect(dayBox(el)!.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    dayBox(el)!.hide();
    await expect.poll(() => retries().length).toBe(1);
  });

  it("fills the box once a reread of its failed month succeeds", async () => {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year/year/2026");
    let failures = 1;
    const { monthModel } = await import("../testing/opening-hours-month-fixture.js");
    const el = await mount((async (path: string) => {
      if (path.includes("/opening-hours/month?")) {
        if (path.endsWith("month=2026-12") && failures-- > 0) throw { code: "connection.failed" };
        return monthModel({ month: "2026-12" });
      }
      const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
      if (asked) return yearModel(Number(asked[1]));
      return path.endsWith("/special-days") ? [] : model();
    }) as DashboardRequest);
    const view = () => el.shadowRoot!.querySelector("opening-hours-year");
    await userEvent.click(yearDate(await shownYear(view), "2026-12-10"));
    await expect.poll(() => dayBox(el)?.failure?.message).toBe(t("opening.load_error"));
    const root = dayBox(el)!.shadowRoot!;
    const retry = root.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(retry).not.toBeNull();
    retry!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => dayBox(el)?.line).toBe("Winter's standard hours");
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h2"));
    expect(dayBox(el)!.loading).toBe(false);
    expect(dayBox(el)!.failure).toBeNull();
  });

  it("keeps the Year box's hours beside an error when a later reread of its month fails, until a reread succeeds", async () => {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year/year/2026");
    let failures = 0;
    const { monthModel } = await import("../testing/opening-hours-month-fixture.js");
    const el = await mount((async (path: string) => {
      if (path.includes("/opening-hours/month?")) {
        if (path.endsWith("month=2026-12") && failures-- > 0) throw { code: "connection.failed" };
        return monthModel({ month: "2026-12" });
      }
      const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
      if (asked) return yearModel(Number(asked[1]));
      return path.endsWith("/special-days") ? [] : model();
    }) as DashboardRequest);
    const view = () => el.shadowRoot!.querySelector("opening-hours-year");
    await userEvent.click(yearDate(await shownYear(view), "2026-12-10"));
    await expect.poll(() => dayBox(el)?.line).toBe("Winter's standard hours");
    expect(dayBox(el)!.failure).toBeNull();
    failures = 1;
    el.api.rereadWithSpecialDays();
    await expect.poll(() => dayBox(el)?.failure?.message).toBe(t("opening.load_error"));
    expect(dayBox(el)!.line).toBe("Winter's standard hours");
    expect(dayBox(el)!.rows.length).toBeGreaterThan(0);
    expect(dayBox(el)!.loading).toBe(false);
    el.api.rereadWithSpecialDays();
    await expect.poll(() => dayBox(el)?.failure).toBeNull();
    expect(dayBox(el)!.line).toBe("Winter's standard hours");
  });

  function watchLog(el: Screen) {
    const log: string[] = [];
    const watch = el.api.watchMonth.bind(el.api);
    vi.spyOn(el.api, "watchMonth").mockImplementation((month, ...rest) => {
      log.push(`+${month}`);
      const detach = watch(month, ...rest);
      return () => {
        log.push(`-${month}`);
        detach();
      };
    });
    return log;
  }
  const redated = async (month: string) => {
    const { monthModel } = await import("../testing/opening-hours-month-fixture.js");
    return JSON.parse(JSON.stringify(monthModel()).replaceAll("2026-12", month));
  };

  it("closing the box releases its month's read", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year/year/2026");
    const year = await shownYear(view);
    const log = watchLog(el);
    await userEvent.click(yearDate(year, "2026-12-10"));
    await expect.poll(() => dayBox(el)?.line).toBe("Winter's standard hours");
    expect(log).toEqual(["+2026-12"]);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dayBox(el)).toBeNull();
    expect(log).toEqual(["+2026-12", "-2026-12"]);
  });

  it("a read that answers after the box moved to another month does not fill the new box", async () => {
    const { el, view, held } = await heldMount(
      "/opening-hours/view/year/year/2026",
      (path) => path.includes("/opening-hours/month?") && !path.endsWith("month=2026-10"),
    );
    const year = await shownYear(view);
    await userEvent.click(yearDate(year, "2026-12-10"));
    await expect.poll(() => held.length).toBe(1);
    await userEvent.click(yearDate(year, "2026-11-04"));
    await expect.poll(() => dayBox(el)?.heading).toBe("Wed 4 Nov");
    await expect.poll(() => held.length).toBe(2);
    // A probe read released just after December's travels the same promise chain behind it, so
    // once the probe's answer arrives December's has been applied or dropped.
    const probed = new Promise((resolve) => {
      const detach = el.api.watchMonth("2027-05", resolve, resolve, () => {});
      onTestFinished(detach);
    });
    await expect.poll(() => held.length).toBe(3);
    // December's answer carries November's dates, so it would fill the November box if applied.
    held[0]!.release(await redated("2026-11"));
    held[2]!.release(await redated("2027-05"));
    await probed;
    await el.updateComplete;
    expect(dayBox(el)!.line).toBe("");
    expect(dayBox(el)!.loading).toBe(true);
    held[1]!.release(await redated("2026-11"));
    await expect.poll(() => dayBox(el)?.line).toBe("Winter's standard hours");
  });

  it("removing the screen releases the box's month read", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year/year/2026");
    const year = await shownYear(view);
    const log = watchLog(el);
    await userEvent.click(yearDate(year, "2026-12-10"));
    await expect.poll(() => dayBox(el)?.line).toBe("Winter's standard hours");
    el.remove();
    expect(log).toContain("-2026-12");
  });

  it("a viewer's box over the Year offers only the season's week, from the year read while its month loads", async () => {
    const { el, view, held } = await heldMount(
      "/opening-hours/view/year/year/2026",
      (path) => path.endsWith("/opening-hours/month?month=2026-10"),
      true,
    );
    await userEvent.click(yearDate(await shownYear(view), "2026-10-13"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    expect(dayBox(el)!.loading).toBe(true);
    expect(dayBox(el)!.line).toBe("Anniversary");
    expect(boxButtons(el)).toEqual(["Open this week", "View All year's standard week"]);
    await expect.poll(() => held.length).toBe(2);
    for (const read of held) read.release(await redated("2026-10"));
    await expect.poll(() => dayBox(el)?.line).not.toBe("");
    expect(boxButtons(el)).toEqual(["Open this week", "View Winter's standard week"]);
    expect(boxButton(el, "special-edit")).toBeNull();
    expect(boxButton(el, "special-add")).toBeNull();
  });

  it.each(["slow", "instant"])(
    "keeps keyboard focus on › while the next year loads (%s read)",
    async (speed) => {
      const { el, view, held } = await heldMount(
        "/opening-hours/view/year/year/2027",
        (path) => speed === "slow" && path.endsWith("year=2028"),
      );
      await expect.poll(() => view().model?.year).toBe(2027);
      const next = () => view().shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!;
      const focused = () => view().shadowRoot!.activeElement?.getAttribute("data-step");
      next().focus();
      expect(focused()).toBe("next");
      next().click();
      await expect.poll(() => location.pathname).toBe("/opening-hours/view/year/year/2028");
      if (speed === "slow") {
        await expect.poll(() => held.length).toBe(1);
        await el.updateComplete;
        await view().updateComplete;
        expect(focused()).toBe("next");
        held[0]!.release(yearModel(2028));
      }
      await expect.poll(() => view().model?.year).toBe(2028);
      await view().updateComplete;
      expect(el.shadowRoot!.activeElement).toBe(view());
      expect(focused()).toBe("next");
    },
  );

  it("steps ‹ and › from the year asked for while that year is still loading", async () => {
    const { view } = await heldMount("/opening-hours/view/year/year/2027", (path) =>
      /year=20(28|29)$/.test(path),
    );
    await expect.poll(() => view().model?.year).toBe(2027);
    const press = (test: string) =>
      userEvent.click(view().shadowRoot!.querySelector<HTMLElement>(`[data-step=${test}]`)!);
    await press("next");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year/year/2028");
    await press("next");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year/year/2029");
    expect(view().model?.year).toBe(2027);
    await press("previous");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year/year/2028");
  });

  it("stops drawing the last year when the next year cannot be read", async () => {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/year/year/2027");
    const el = await mount((async (path: string) => {
      const asked = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
      if (asked?.[1] === "2028") throw { code: "connection.failed" };
      if (asked) return yearModel(Number(asked[1]));
      return path.endsWith("/special-days") ? [] : model();
    }) as DashboardRequest);
    const view = () => el.shadowRoot!.querySelector("opening-hours-year")!;
    await expect.poll(() => view().model?.year).toBe(2027);
    view().shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect
      .poll(() =>
        el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim(),
      )
      .toContain("Can't reach the box.");
    await el.updateComplete;
    expect(view().model).toBeUndefined();
    expect(view().shadowRoot!.querySelector("table")).toBeNull();
    expect(view().shadowRoot!.querySelector("[data-test=year]")?.textContent?.trim()).toBe("2028");
  });

  it("opens the Year from an old Calendar address", async () => {
    const { el, view } = await yearMount("/opening-hours/view/calendar");
    expect(drawnView(el)).toBe("year");
    await expect.poll(() => view()?.model?.year).toBe(2026);
  });

  it("opens the Year from an old Calendar address that names a month", async () => {
    const { el, view, years } = await yearMount("/opening-hours/view/calendar/month/2027-02");
    expect(drawnView(el)).toBe("year");
    await expect.poll(() => view()?.model?.year).toBe(2026);
    expect(years).toEqual(["2026"]);
  });

  it.each(["0000", "9999"])(
    "opens the current year when the address names the out-of-range year %s",
    async (year) => {
      const { view, years } = await yearMount(`/opening-hours/view/year/year/${year}`);
      await expect.poll(() => view()?.model?.year).toBe(2026);
      expect(years).toEqual(["2026"]);
    },
  );

  it("passes read-only to the year view", async () => {
    const { view } = await yearMount("/opening-hours/view/year", true);
    await expect.poll(() => view()?.model).toBeDefined();
    expect(view()!.readOnly).toBe(true);
  });

  it("steps years through the address, reads each, and falls back to the current year on a bad one", async () => {
    const { view, years } = await yearMount("/opening-hours/view/year/year/2027?keep=yes");
    await expect.poll(() => view()?.model?.year).toBe(2027);
    const shown = view()!;
    shown.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year/year/2028");
    expect(location.search).toBe("?keep=yes");
    await expect.poll(() => view()?.model?.year).toBe(2028);
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=previous]")!.click();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year/year/2027");
    await expect.poll(() => view()?.model?.year).toBe(2027);
    history.replaceState(null, "", "/opening-hours/view/year/year/20x7");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => view()?.model?.year).toBe(2026);
    expect(view()).toBe(shown);
    expect(years).toEqual(["2027", "2028", "2027", "2026"]);
  });

  it("opens that month when a month's name is chosen", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year/year/2027");
    await expect.poll(() => view()?.model?.year).toBe(2027);
    view()!.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=month-name]")[2]!.click();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2027-03");
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-month")?.month)
      .toBe("2027-03");
    expect(drawnView(el)).toBe("month");
  });

  it("re-reads the year after the year view saves the holiday area", async () => {
    const { view, years, writes } = await yearMount("/opening-hours/view/year");
    await expect.poll(() => view()?.model?.year).toBe(2026);
    await view()!.updateComplete;
    view()!
      .shadowRoot!.querySelector("[name=holidayArea]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "gir" }, bubbles: true, composed: true }),
      );
    await expect
      .poll(() => writes)
      .toEqual([["/management-api/venue-service/holiday-area", "PUT", { areaKey: "gir" }]]);
    await expect.poll(() => years).toEqual(["2026", "2026"]);
  });

  it("says when the year cannot be read, and clears it once a reread succeeds", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year", false, 1);
    const alert = () =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim();
    await expect.poll(alert).toContain("Can't reach the box.");
    expect(view()!.model).toBeUndefined();
    expect(view()!.shadowRoot!.querySelector("table")).toBeNull();
    expect(view()!.shadowRoot!.querySelector("[data-test=year]")?.textContent?.trim()).toBe("2026");
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    onTestFinished(() => scroll.mockRestore());
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!.click();
    const october = view()!.shadowRoot!.querySelector('[data-month="2026-10"]');
    await expect.poll(() => scroll.mock.contexts.at(-1)).toBe(october);
    scroll.mockClear();
    el.api.rereadWithSpecialDays();
    await expect.poll(() => view()?.model?.year).toBe(2026);
    await view()!.updateComplete;
    expect(scroll).not.toHaveBeenCalled();
    expect(alert()).toBeUndefined();
  });

  it("offers every month by name when the year cannot be read, and a name opens that month", async () => {
    const { el, view } = await yearMount("/opening-hours/view/year", false, Infinity);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]"))
      .not.toBeNull();
    await view()!.updateComplete;
    expect(view()!.model).toBeUndefined();
    expect(view()!.readFailed).toBe(true);
    expect(view()!.shadowRoot!.querySelector("table")).toBeNull();
    expect(view()!.shadowRoot!.querySelector("[data-test=year]")?.textContent?.trim()).toBe("2026");
    const names = [...view()!.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=month-name]")];
    expect(names).toHaveLength(12);
    const box = names[4]!.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
    names[4]!.click();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2026-05");
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-month")?.month)
      .toBe("2026-05");
  });
});

describe("Month view", () => {
  const company: SpecialDayDetail = {
    id: "company",
    name: "Company dinners",
    repeatsYearly: false,
    dates: [{ date: "2026-12-14", closedAllDay: false }],
    paint: [],
    zonePaint: [],
  };
  async function monthMount(
    address: string,
    readOnly = false,
    adjust: (data: OpeningHoursModel) => void = () => {},
  ) {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", address);
    const { DEPARTMENTS, monthModel } = await import("../testing/opening-hours-month-fixture.js");
    const data: OpeningHoursModel = { ...model(), departments: structuredClone(DEPARTMENTS) };
    adjust(data);
    const months: string[] = [];
    const writes: unknown[][] = [];
    let failures = 0;
    let failureMonth = "";
    let yearHold: Promise<void> | undefined;
    const el = await mount(
      (async (path: string, method: string, body: unknown) => {
        if (method !== "GET") {
          writes.push([path, method, body]);
          return savedDay(path, method, body);
        }
        const asked = /\/opening-hours\/month\?month=([\d-]+)$/.exec(path);
        if (asked) {
          months.push(asked[1]!);
          if (asked[1] === failureMonth && failures-- > 0) throw { code: "connection.failed" };
          return monthModel({ month: asked[1]! });
        }
        if (path.endsWith("/special-days"))
          return [summaryOf(company), { id: "xmas", name: "Christmas Day", latestDate: null }];
        if (path.split("?")[0]!.endsWith("/special-days/company")) return structuredClone(company);
        const year = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
        if (year) {
          await yearHold;
          return yearRead(Number(year[1]));
        }
        return structuredClone(data);
      }) as DashboardRequest,
      readOnly,
    );
    const view = () => el.shadowRoot!.querySelector("opening-hours-month");
    return {
      el,
      view,
      data,
      months,
      writes,
      failNext: (count: number, month = view()?.month) => {
        failureMonth = month ?? "";
        failures = count;
      },
      /** Holds every year read asked for from now until the returned release is called. */
      holdYears: () => {
        let open!: () => void;
        yearHold = new Promise((resolve) => (open = resolve));
        return () => {
          yearHold = undefined;
          open();
        };
      },
    };
  }
  const dateButton = (view: HTMLElementTagNameMap["opening-hours-month"], date: string) =>
    view.shadowRoot!.querySelector<HTMLElement>(`td[data-date="${date}"] button`)!;
  async function shown(
    view: () => HTMLElementTagNameMap["opening-hours-month"] | null,
    month = "2026-12",
  ) {
    await expect.poll(() => view()?.model?.month).toBe(month);
    await view()!.updateComplete;
    return view()!;
  }
  async function openBox(
    el: Screen,
    view: HTMLElementTagNameMap["opening-hours-month"],
    date = "2026-12-10",
  ) {
    dateButton(view, date).click();
    await expect.poll(() => boxOpen(el)).toBe(true);
    const box = dayBox(el)!;
    await box.updateComplete;
    return box;
  }

  it("keeps an open day box and its return focus with its date when Month changes layout", async () => {
    await useViewport(1280, 1000);
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
    const month = await shown(view);
    const date = "2026-12-03";
    const box = await openBox(el, month, date);
    const popup = box.shadowRoot!.querySelector("[popover]")!;

    await resizeViewport(390, 1000);
    await expect
      .poll(() => month.shadowRoot!.querySelector("table")?.getAttribute("role"))
      .toBe("grid");
    expect(box.shown).toBe(true);
    const dateAt = () => dateButton(month, date);
    await expect
      .poll(() =>
        Math.abs(popup.getBoundingClientRect().top - dateAt().getBoundingClientRect().bottom - 4),
      )
      .toBeLessThanOrEqual(1);

    await userEvent.keyboard("{Escape}");
    await expect.poll(() => month.shadowRoot!.activeElement).toBe(dateAt());
  });

  it("closes a day box when the resized Month moves its date off screen", async () => {
    await useViewport(1280, 1000);
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
    const month = await shown(view);
    const date = "2026-12-20";
    const box = await openBox(el, month, date);

    await resizeViewport(390, 1000);
    await expect
      .poll(() => dateButton(month, date).getBoundingClientRect().top)
      .toBeGreaterThan(innerHeight);
    await expect.poll(() => box.shown).toBe(false);
  });

  it("draws the month the address names from that month's read", async () => {
    const { el, view, data, months } = await monthMount("/opening-hours/view/month/month/2026-12");
    const month = await shown(view);
    expect(months).toEqual(["2026-10", "2026-12"]);
    expect(month.month).toBe("2026-12");
    expect(month.departments).toEqual(data.departments);
    expect(month.departmentId).toBe("");
    expect(month.readOnly).toBe(false);
    expect(drawnView(el)).toBe("month");
    expect(spanOption(el, "month").getAttribute("aria-checked")).toBe("true");
    expect(el.shadowRoot!.querySelector("opening-hours-month")).toBe(month);
    expect(el.shadowRoot!.querySelector("opening-hours-year")).toBeNull();
    expect(el.shadowRoot!.querySelector("[name=departmentId]")).toBeNull();
  });

  it.each([
    ["no month", "/opening-hours/view/month"],
    ["a month that is not one", "/opening-hours/view/month/month/2026-13"],
    ["the first year's January", "/opening-hours/view/month/month/0100-01"],
  ])("opens the venue's current month when the address names %s", async (_, address) => {
    const { view, months } = await monthMount(address);
    await shown(view, "2026-10");
    expect(months).toEqual(["2026-10"]);
  });

  it("steps months through the address, goes back to the year, and writes the chosen department", async () => {
    const { el, view, months } = await monthMount(
      "/opening-hours/view/month/month/2026-12?keep=yes",
    );
    await shown(view);
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2027-01");
    expect(location.search).toBe("?keep=yes");
    await shown(view, "2027-01");
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=previous]")!.click();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2026-12");
    await shown(view);
    view()!
      .shadowRoot!.querySelector("[name=departmentId]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "bar" }, bubbles: true, composed: true }),
      );
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/month/department/bar/month/2026-12");
    await expect.poll(() => view()?.departmentId).toBe("bar");
    view()!
      .shadowRoot!.querySelector("[name=departmentId]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "all" }, bubbles: true, composed: true }),
      );
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2026-12");
    await expect.poll(() => view()?.departmentId).toBe("");
    await chooseSpan(el, "year");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/year/year/2026/month/2026-12");
    await expect.poll(view).toBeNull();
    expect(months).toEqual(["2026-10", "2026-12", "2027-01", "2026-12"]);
  });

  it("says when the month cannot be read, and clears it once a reread succeeds", async () => {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    const { el, view, failNext } = await monthMount("/opening-hours/view/year");
    failNext(1, "2026-12");
    history.replaceState(null, "", "/opening-hours/view/month/month/2026-12");
    window.dispatchEvent(new PopStateEvent("popstate"));
    const alert = () =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim();
    await expect.poll(alert).toContain("Can't reach the box.");
    expect(view()!.model).toBeUndefined();
    el.api.rereadWithSpecialDays();
    await expect.poll(() => view()?.model?.month).toBe("2026-12");
    expect(alert()).toBeUndefined();
  });

  it("opens the browser's current month when the venue's clock cannot be read", async () => {
    const { view, months } = await monthMount("/opening-hours/view/month", false, (data) => {
      data.clockReadable = false;
      vi.setSystemTime(new Date("2027-03-05T12:00:00Z"));
    });
    await shown(view, "2027-03");
    expect(months).toEqual(["2027-03"]);
  });

  it("takes the browser's own month, not UTC's, when the venue's clock cannot be read", async () => {
    // Fails only in a browser east of UTC: there this moment is still February in UTC; at UTC both read March.
    const { view, months } = await monthMount("/opening-hours/view/month", false, (data) => {
      data.clockReadable = false;
      vi.setSystemTime(new Date(2027, 2, 1, 0, 30));
    });
    await shown(view, "2027-03");
    expect(months).toEqual(["2027-03"]);
  });

  it("keeps the month drawn beside the message when a later reread of it fails", async () => {
    const { el, view, failNext } = await monthMount("/opening-hours/view/month/month/2026-12");
    await shown(view);
    failNext(1);
    el.api.rereadWithSpecialDays();
    const alert = () =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim();
    await expect.poll(alert).toContain("Can't reach the box.");
    const panel = el.shadowRoot!.querySelector("[data-first-read-failed]")!;
    expect(panel.getBoundingClientRect().bottom + 16).toBeLessThanOrEqual(
      view()!.getBoundingClientRect().top,
    );
    expect(view()!.model?.month).toBe("2026-12");
    vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    onTestFinished(() => scroll.mockRestore());
    view()!.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!.click();
    await expect
      .poll(() => (scroll.mock.contexts.at(-1) as HTMLElement)?.dataset.date)
      .toBe("2026-12-29");
  });

  it("an open Month box keeps its hours and leaves the failed reread to the screen's one alert, until a reread succeeds", async () => {
    const { el, view, failNext } = await monthMount("/opening-hours/view/month/month/2026-12");
    const box = await openBox(el, await shown(view));
    expect(box.failure).toBeNull();
    const alert = () =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim();
    failNext(1);
    el.api.rereadWithSpecialDays();
    await expect.poll(alert).toContain("Can't reach the box.");
    await dayBox(el)!.updateComplete;
    expect(boxOpen(el)).toBe(true);
    expect(dayBox(el)!.rows.length).toBeGreaterThan(0);
    expect(dayBox(el)!.failure).toBeNull();
    expect(dayBox(el)!.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    el.api.rereadWithSpecialDays();
    await expect.poll(alert).toBeUndefined();
    expect(boxOpen(el)).toBe(true);
  });

  it.each([
    ["Edit Winter's standard week", "edit-week"],
    ["Make a special day", "special-add"],
  ])(
    "does nothing with %s when the screen has gone before the box's button acts",
    async (_, test) => {
      const { el, view, writes } = await monthMount("/opening-hours/view/month/month/2026-12");
      const box = await openBox(el, await shown(view));
      const closed = new Promise((resolve) =>
        box.addEventListener("calendar-day-box-close", resolve, { once: true }),
      );
      boxButton(el, test)!.click();
      el.remove();
      await closed;
      await el.updateComplete;
      expect(location.pathname).toBe("/opening-hours/view/month/date/2026-12-10/month/2026-12");
      expect(el.shadowRoot!.querySelector("special-day-painter")).toBeNull();
      expect(el.shadowRoot!.querySelector("season-painter")).toBeNull();
      expect(writes).toEqual([]);
    },
  );

  it.each([
    ["Edit Winter's standard week", "edit-week"],
    ["Make a special day", "special-add"],
  ])(
    "does nothing with %s when the screen has gone before the box's button acts, under the dashboard's navigation guard",
    async (_, test) => {
      const { el, view, writes } = await monthMount("/opening-hours/view/month/month/2026-12");
      const guard = new NavigationGuard(window, {
        isDirty: () => false,
        request: async () => "proceeded",
      });
      onTestFinished(() => guard.dispose());
      const box = await openBox(el, await shown(view));
      const closed = new Promise((resolve) =>
        box.addEventListener("calendar-day-box-close", resolve, { once: true }),
      );
      boxButton(el, test)!.click();
      el.remove();
      await closed;
      await el.updateComplete;
      expect(location.pathname).toBe("/opening-hours/view/month/date/2026-12-10/month/2026-12");
      expect(el.shadowRoot!.querySelector("special-day-painter")).toBeNull();
      expect(el.shadowRoot!.querySelector("season-painter")).toBeNull();
      expect(writes).toEqual([]);
    },
  );

  it("a Year date's box lists every department after one was picked in the Month", async () => {
    const { el, view } = await monthMount("/opening-hours/view/month/department/bar/month/2026-12");
    await shown(view);
    await chooseSpan(el, "year");
    const yearView = () => el.shadowRoot!.querySelector("opening-hours-year");
    await expect.poll(() => yearView()?.model?.year).toBe(2026);
    await yearView()!.updateComplete;
    yearView()!
      .shadowRoot!.querySelector<HTMLElement>('td[data-date="2026-12-15"] button')!
      .click();
    await expect.poll(() => dayBox(el)?.rows.length).toBeGreaterThan(0);
    expect(dayBox(el)!.rows.map((row) => row.name)).toEqual(
      expect.arrayContaining(["Restaurant", "Bar"]),
    );
  });

  const withWinter = (data: OpeningHoursModel) => {
    data.seasons = [
      { id: "autumn", name: "Autumn", startsOn: "09-01", colour: "orange" },
      { id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" },
    ];
    data.currentSeasonId = "autumn";
  };
  it("a date opens its box over the real Month", async () => {
    await useViewport(1280, 800);
    const { el, view } = await monthMount(
      "/opening-hours/view/month/month/2026-12",
      false,
      withWinter,
    );
    const month = await shown(view);
    const box = await openBox(el, month);
    const button = dateButton(month, "2026-12-10");
    expect(button.getRootNode()).toBe(month.shadowRoot);
    expect(box.getRootNode()).toBe(el.shadowRoot);
    const placed = box.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
    const anchor = button.getBoundingClientRect();
    expect(Math.abs(placed.top - anchor.bottom - 4)).toBeLessThanOrEqual(1);
    expect(placed.top).toBeGreaterThanOrEqual(0);
    expect(placed.left).toBeGreaterThanOrEqual(0);
    expect(placed.right).toBeLessThanOrEqual(innerWidth);
    expect(placed.bottom).toBeLessThanOrEqual(innerHeight);
    expect(box.heading).toBe("Thu 10 Dec");
    expect(box.line).toBe("Winter's standard hours");
    expect(boxButton(el, "special-add")!.slot).toBe("");
    expect(boxButtons(el)).toEqual([
      "Make a special day",
      "Open this week",
      "Edit Winter's standard week",
    ]);
  });

  it("Edit the standard week opens the season painter on that season, keeping the month's department", async () => {
    const { el, view } = await monthMount(
      "/opening-hours/view/month/department/bar/month/2026-12",
      false,
      withWinter,
    );
    await openBox(el, await shown(view));
    boxButton(el, "edit-week")!.click();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/season/season/winter/department/bar");
    await expect
      .poll(() => el.shadowRoot!.querySelector("season-painter")?.seasonId)
      .toBe("winter");
    expect(el.shadowRoot!.querySelector("season-painter")!.departmentId).toBe("bar");
    expect(el.shadowRoot!.querySelector("opening-hours-month")).toBe(view());
    expect(boxOpen(el)).toBe(false);
  });

  it("Edit the standard week carries a department chosen in the month's picker, and none after All departments", async () => {
    const { el, view } = await monthMount(
      "/opening-hours/view/month/month/2026-12",
      false,
      withWinter,
    );
    const pick = async (value: string, path: string) => {
      view()!
        .shadowRoot!.querySelector("[name=departmentId]")!
        .dispatchEvent(
          new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
        );
      await expect.poll(() => location.pathname).toBe(path);
    };
    await pick("bar", "/opening-hours/view/month/department/bar/month/2026-12");
    await openBox(el, await shown(view));
    boxButton(el, "edit-week")!.click();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/season/season/winter/department/bar");
    history.replaceState(null, "", "/opening-hours/view/month/department/bar/month/2026-12");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await shown(view);
    await pick("all", "/opening-hours/view/month/month/2026-12");
    await openBox(el, await shown(view));
    boxButton(el, "edit-week")!.click();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/season/season/winter/department/rest");
    await expect
      .poll(() => el.shadowRoot!.querySelector("season-painter")?.departmentId)
      .toBe("rest");
  });

  it("Make a special day opens a new special day holding the date", async () => {
    const { el, view, writes } = await monthMount("/opening-hours/view/month/month/2026-12");
    await openBox(el, await shown(view));
    boxButton(el, "special-add")!.click();
    const form = await specialPainter(el);
    expect(form.specialDayId).toBeNull();
    expect(form.date).toBe("2026-12-10");
    expect(writes).toEqual([]);
  });

  it("a special date's box offers Edit special day, which opens its painter over the month", async () => {
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
    await openBox(el, await shown(view), "2026-12-14");
    expect(boxButtons(el).at(-1)).toBe("Edit Company dinners");
    boxButton(el, "special-edit")!.click();
    const form = await specialPainter(el);
    expect(form.specialDayId).toBe("company");
    expect(location.pathname).toBe(
      "/opening-hours/view/special-day/special-day/company/occurrence/2026-12-14",
    );
    expect(view()?.model?.month).toBe("2026-12");
    expect(drawnView(el)).toBe("month");
  });

  it.each([
    ["names no date", "/opening-hours/view/date"],
    ["names a date that is not one", "/opening-hours/view/date/date/2026-02-30"],
  ])("opens the Month of the venue's business day when an old date view %s", async (_, address) => {
    const { view, months } = await monthMount(address);
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month");
    await expect.poll(() => view()?.month).toBe("2026-10");
    expect(months).toEqual(["2026-10"]);
  });

  it("passes read-only to the month, whose box offers no special-day button and opens no painter", async () => {
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12", true);
    const month = await shown(view);
    expect(month.readOnly).toBe(true);
    for (const [date, heading] of [
      ["2026-12-10", "Thu 10 Dec"],
      ["2026-12-14", "Mon 14 Dec"],
    ] as const) {
      month.dispatchEvent(
        new CustomEvent("calendar-day-open", {
          detail: { date, returnTo: () => dateButton(month, date) },
          bubbles: true,
          composed: true,
        }),
      );
      await expect.poll(() => dayBox(el)?.heading).toBe(heading);
      expect(boxButton(el, "special-add")).toBeNull();
      expect(boxButton(el, "special-edit")).toBeNull();
    }
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("special-day-painter")).toBeNull();
    expect(location.pathname).toBe("/opening-hours/view/month/date/2026-12-14/month/2026-12");
  });

  it("a viewer's box opens the read-only standard week", async () => {
    const { el, view } = await monthMount(
      "/opening-hours/view/month/month/2026-12",
      true,
      withWinter,
    );
    await openBox(el, await shown(view));
    expect(boxButtons(el)).toEqual(["Open this week", "View Winter's standard week"]);
    boxButton(el, "edit-week")!.click();
    await expect
      .poll(() => el.shadowRoot!.querySelector("season-painter")?.seasonId)
      .toBe("winter");
    expect(el.shadowRoot!.querySelector("season-painter")!.readOnly).toBe(true);
    expect(location.pathname).toMatch(/^\/opening-hours\/view\/season\/season\/winter/);
  });

  it("the season link and its plain click both drop an inactive selected department", async () => {
    const { el, view } = await monthMount(
      "/opening-hours/view/month/department/bar/month/2026-12",
      false,
      (data) => {
        withWinter(data);
        data.departments.find((department) => department.id === "bar")!.active = false;
      },
    );
    await openBox(el, await shown(view));
    const link = dayBox(el)!.querySelector<HTMLAnchorElement>("a[data-test=edit-week]")!;
    expect(link.href).not.toContain("department/bar");
    await userEvent.click(link);
    await expect
      .poll(() => el.shadowRoot!.querySelector("season-painter")?.departmentId)
      .toBe("rest");
  });

  it("Escape closes the box and focus returns to the date", async () => {
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
    const month = await shown(view);
    await userEvent.click(dateButton(month, "2026-12-10"));
    await expect.poll(() => boxOpen(el)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => boxOpen(el)).toBe(false);
    await expect.poll(() => month.shadowRoot!.activeElement).toBe(dateButton(month, "2026-12-10"));
    await expect.poll(() => dayBox(el)).toBeNull();
  });

  it("a second date's click shows that date's box", async () => {
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
    const month = await shown(view);
    await userEvent.click(dateButton(month, "2026-12-14"));
    await expect.poll(() => dayBox(el)?.heading).toBe("Mon 14 Dec");
    expect(dayBox(el)!.line).toBe("Company dinners");
    await userEvent.click(dateButton(month, "2026-12-08"));
    await expect.poll(() => dayBox(el)?.heading).toBe("Tue 8 Dec");
    await expect.poll(() => boxOpen(el)).toBe(true);
    expect(dayBox(el)!.name).toBe("Immaculate Conception");
    dateButton(month, "2026-12-09").click();
    await expect.poll(() => dayBox(el)?.heading).toBe("Wed 9 Dec");
    expect(boxOpen(el)).toBe(true);
    expect(dayBox(el)!.heading).toBe("Wed 9 Dec");
    // A close the first box sent arrives after the next date's click.
    const first = dayBox(el)!;
    dateButton(month, "2026-12-10").click();
    first.dispatchEvent(
      new CustomEvent("calendar-day-box-close", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(boxOpen(el)).toBe(true);
    expect(dayBox(el)!.heading).toBe("Thu 10 Dec");
  });

  it("an open box follows a department the address changes to, placed again beside its date", async () => {
    await useViewport(390, 640);
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
    const month = await shown(view);
    const button = dateButton(month, "2026-12-31");
    button.scrollIntoView({ block: "end" });
    await userEvent.click(button);
    await expect.poll(() => boxOpen(el)).toBe(true);
    const box = dayBox(el)!;
    await expect.poll(() => box.rows.length).toBeGreaterThan(1);
    const popup = () => box.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
    const touches = () => {
      const anchor = button.getBoundingClientRect();
      return (
        Math.abs(popup().top - anchor.bottom - 4) <= 1 ||
        Math.abs(popup().bottom - anchor.top + 4) <= 1
      );
    };
    await expect.poll(touches).toBe(true);
    history.pushState(null, "", "/opening-hours/view/month/department/bar/month/2026-12");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => box.rows.length).toBe(1);
    expect(boxOpen(el)).toBe(true);
    await expect.poll(touches).toBe(true);
  });

  it("the box near the bottom of the screen", async () => {
    await useViewport(390, 640);
    expect([window.innerWidth, window.innerHeight]).toEqual([390, 640]);
    const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
    const month = await shown(view);
    const button = dateButton(month, "2026-12-31");
    button.scrollIntoView({ block: "end" });
    await userEvent.click(button);
    await expect.poll(() => boxOpen(el)).toBe(true);
    const placed = dayBox(el)!.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
    expect(placed.top).toBeGreaterThanOrEqual(0);
    expect(placed.left).toBeGreaterThanOrEqual(0);
    expect(placed.right).toBeLessThanOrEqual(390);
    expect(placed.bottom).toBeLessThanOrEqual(640);
  });

  describe("moving between the Year and the Month", () => {
    const year = (el: Screen) => el.shadowRoot!.querySelector("opening-hours-year");
    const monthName = (el: Screen, month: string) =>
      year(el)?.shadowRoot!.querySelector<HTMLElement>(
        `[data-month="${month}"] [data-test=month-name]`,
      ) ?? null;

    it("remembers a picked day after changing months, changing department and reloading", async () => {
      const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
      const month = await shown(view);
      await userEvent.click(dateButton(month, "2026-12-17"));
      await expect.poll(() => boxOpen(el)).toBe(true);
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => boxOpen(el)).toBe(false);
      await userEvent.click(month.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!);
      await shown(view, "2027-01");
      await userEvent.click(month.shadowRoot!.querySelector<HTMLElement>("[data-step=previous]")!);
      await shown(view, "2026-12");
      month
        .shadowRoot!.querySelector("wt-combobox")!
        .dispatchEvent(
          new CustomEvent("wt-change", { detail: { value: "bar" }, bubbles: true, composed: true }),
        );
      await expect.poll(() => month.departmentId).toBe("bar");
      const saved = location.pathname;
      el.remove();
      const reloaded = await monthMount(saved);
      await shown(reloaded.view);
      await chooseSpan(reloaded.el, "week");
      await expect
        .poll(() => reloaded.el.shadowRoot!.querySelector("opening-hours-week")?.date)
        .toBe("2026-12-17");
    });

    it("leaves Year at the top on reload with a picked date", async () => {
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      onTestFinished(() => scroll.mockRestore());
      const { el } = await monthMount(
        "/opening-hours/view/year/date/2026-12-17/year/2026/month/2026-10",
      );
      await expect.poll(() => year(el)?.model?.year).toBe(2026);
      await year(el)!.updateComplete;
      expect(scroll).not.toHaveBeenCalled();
    });

    it("a Year month button keeps a picked day in that month", async () => {
      const { el, view } = await monthMount("/opening-hours/view/year/date/2026-12-17/year/2026");
      await expect.poll(() => monthName(el, "2026-12")).not.toBeNull();
      monthName(el, "2026-12")!.focus();
      await userEvent.keyboard("{Enter}");
      await shown(view, "2026-12");
      await chooseSpan(el, "week");
      await expect
        .poll(() => el.shadowRoot!.querySelector("opening-hours-week")?.date)
        .toBe("2026-12-17");
    });

    it("uses Today after a fallback used only to locate the shown Month in Year", async () => {
      const { el, view } = await monthMount("/opening-hours/view/month/month/2026-12");
      await shown(view);
      await chooseSpan(el, "year");
      await expect.poll(() => year(el)?.model?.year).toBe(2026);
      await chooseSpan(el, "week");
      await expect
        .poll(() => el.shadowRoot!.querySelector("opening-hours-week")?.date)
        .toBe("2026-10-12");
    });

    it("opens the Year of the shown Month, keeping the department and query", async () => {
      const { el, view } = await monthMount(
        "/opening-hours/view/month/department/bar/month/2027-03?keep=yes",
      );
      const month = await shown(view, "2027-03");
      expect(month.shadowRoot!.querySelector("h2 button")).toBeNull();
      await chooseSpan(el, "year");
      await expect.poll(() => year(el)?.model?.year).toBe(2027);
      expect(location.pathname).toBe(
        "/opening-hours/view/year/department/bar/year/2027/month/2027-03",
      );
      expect(location.search).toBe("?keep=yes");
      expect(view()).toBeNull();
    });

    it("a month name pressed with the keyboard leaves focus on the Month option", async () => {
      const { el, view } = await monthMount("/opening-hours/view/year/year/2026");
      await expect.poll(() => year(el)?.model).toBeDefined();
      await year(el)!.updateComplete;
      monthName(el, "2026-03")!.focus();
      await userEvent.keyboard("{Enter}");
      await shown(view, "2026-03");
      await expect
        .poll(() => calendarRadios(el, "view-switch").activeElement)
        .toBe(spanOption(el, "month"));
    });

    it("keeps Year at the top when returning from Month after a delayed read", async () => {
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      onTestFinished(() => scroll.mockRestore());
      const { el, view, holdYears } = await monthMount("/opening-hours/view/month/month/2026-03");
      await shown(view, "2026-03");
      const release = holdYears();
      spanOption(el, "month").focus();
      await userEvent.keyboard("{ArrowLeft}");
      await expect.poll(() => year(el)).not.toBeNull();
      expect(year(el)!.model).toBeUndefined();
      release();
      await expect.poll(() => year(el)?.model?.year).toBe(2026);
      await year(el)!.updateComplete;
      expect(scroll).not.toHaveBeenCalled();
      expect(calendarRadios(el, "view-switch").activeElement).toBe(spanOption(el, "year"));
    });

    it("keeps the previous selection when the guard refuses a view switch", async () => {
      const { el, view } = await monthMount("/opening-hours/view/month/month/2026-03");
      await shown(view, "2026-03");
      const request = vi.fn(async () => "kept" as const);
      const guard = new NavigationGuard(window, { isDirty: () => true, request });
      onTestFinished(() => guard.dispose());
      spanOption(el, "month").focus();
      await userEvent.keyboard("{ArrowLeft}");
      await expect.poll(() => request.mock.calls.length).toBe(1);
      await expect.poll(() => spanOption(el, "month").getAttribute("aria-checked")).toBe("true");
      expect(location.pathname).toBe("/opening-hours/view/month/month/2026-03");
    });

    it("drops a failed Today request before a later Month read", async () => {
      const { el, view, failNext } = await monthMount("/opening-hours/view/month/month/2026-11");
      const month = await shown(view, "2026-11");
      vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
      failNext(1, "2026-12");
      month.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!.click();
      await expect.poll(() => el.shadowRoot!.querySelector("[role=alert]")).not.toBeNull();
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      onTestFinished(() => scroll.mockRestore());
      el.api.rereadWithSpecialDays();
      await shown(view);
      expect(scroll).not.toHaveBeenCalled();
    });

    it("leaves Year at the top if Month is still loading Today", async () => {
      const { el, view } = await monthMount("/opening-hours/view/month/month/2026-11");
      const month = await shown(view, "2026-11");
      vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
      const watch = vi.spyOn(el.api, "watchMonth").mockImplementation(() => () => {});
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      onTestFinished(() => scroll.mockRestore());
      month.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!.click();
      await expect.poll(() => watch.mock.calls[0]?.[0]).toBe("2026-12");
      spanOption(el, "month").focus();
      await userEvent.keyboard("{ArrowLeft}");
      await expect.poll(() => year(el)?.model?.year).toBe(2026);
      await year(el)!.updateComplete;
      expect(scroll).not.toHaveBeenCalled();
    });

    it.each([390, 1280])("scrolls Month only on Today at %i px", async (width) => {
      await useViewport(width, 600);
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
      onTestFinished(() => scroll.mockRestore());
      const { view } = await monthMount("/opening-hours/view/month/month/2026-12", false, () =>
        vi.setSystemTime(new Date("2026-12-29T12:00:00Z")),
      );
      const month = await shown(view);
      expect(scroll).not.toHaveBeenCalled();
      const today = () =>
        month.shadowRoot!.querySelector<HTMLElement>("[data-step=today]")!.click();
      month.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!.click();
      await shown(view, "2027-01");
      today();
      await shown(view);
      const cell = month.shadowRoot!.querySelector('td[data-date="2026-12-29"]');
      expect(cell).not.toBeNull();
      await expect.poll(() => scroll.mock.contexts.at(-1)).toBe(cell);
      scroll.mockClear();
      today();
      await expect.poll(() => scroll.mock.contexts.at(-1)).toBe(cell);
    });

    it("Today opens the venue's civil month before its business day changes", async () => {
      const { view } = await monthMount("/opening-hours/view/month/month/2026-12");
      const month = await shown(view, "2026-12");
      vi.setSystemTime(new Date("2026-10-31T23:30:00Z"));
      const today = month.shadowRoot!.querySelector<HTMLElement>("[data-step=today]");
      expect(today).not.toBeNull();
      await userEvent.click(today!);
      await shown(view, "2026-11");
    });

    it("fits a phone's width", async () => {
      await useViewport(390, 800);
      expect(window.innerWidth).toBe(390);
      const { view } = await monthMount("/opening-hours/view/month/month/2026-12");
      const month = await shown(view);
      const head = month.shadowRoot!.querySelector(".head")!;
      const parts = [...head.children];
      expect(parts.length).toBeGreaterThanOrEqual(4);
      for (const part of parts)
        expect(part.getBoundingClientRect().right, part.outerHTML.slice(0, 60)).toBeLessThanOrEqual(
          390,
        );
    });
  });
});

describe("no Day tab, and a week query ignored", () => {
  it("draws the week holding today for `/view/week?week=…`, ignoring the query", async () => {
    vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/week?week=2026-10-12");
    const el = await mount((async (path: string) =>
      path.includes("/opening-hours/month?")
        ? { days: [] }
        : structuredClone(model())) as DashboardRequest);
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-week")?.date)
      .toBe("2026-10-20");
    expect(el.shadowRoot!.querySelector("[name=realWeek]")).toBeNull();
    expect(location.search).toBe("?week=2026-10-12");
  });

  it("opens the Year when the address names only a week", async () => {
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours?week=2026-10-12");
    const el = await mount((async (path: string) =>
      path.includes("/opening-hours/year?")
        ? yearRead(2026)
        : structuredClone(model())) as DashboardRequest);
    await expect.poll(() => el.shadowRoot!.querySelector("opening-hours-year")).not.toBeNull();
  });

  it("treats the retired Day view as an unknown view", async () => {
    history.replaceState(null, "", "/opening-hours/view/day/date/2026-12-25");
    const el = await mount();
    await expect.poll(() => el.shadowRoot!.querySelector("season-painter")).not.toBeNull();
    expect(drawnView(el)).toBe("year");
  });
});

it("treats the retired Periods view as an unknown view", async () => {
  history.replaceState(null, "", "/opening-hours/view/periods");
  const el = await mount();
  await expect.poll(() => el.shadowRoot!.querySelector("season-painter")).not.toBeNull();
  expect(drawnView(el)).toBe("year");
});

describe("the Calendar's module views", () => {
  registerCatalogue({
    en: { "test.view.staffing": "Staffing", "test.view.rota": "Rota" },
    es: { "test.view.staffing": "Personal", "test.view.rota": "Turnos" },
  });
  type Rendered = { host: CalendarViewHost; readOnly: boolean | undefined };
  let hostsSeen: Record<string, CalendarViewHost[]>;
  let renders: Rendered[];
  beforeEach(() => {
    hostsSeen = {};
    renders = [];
  });
  function stubView(id: string, order: number): DashboardCalendarView {
    return {
      id,
      labelKey: `test.view.${id}`,
      order,
      requiresPermission: `${id}.write`,
      create: (_ctx, host) => {
        (hostsSeen[id] ??= []).push(host);
        return {
          render: (readOnly) => {
            renders.push({ host, readOnly });
            return html`<p data-test="stub-${id}">${host.month} ${JSON.stringify(host.params)}</p>`;
          },
        };
      },
    };
  }
  const staffing = stubView("staffing", 10);
  const rota = stubView("rota", 20);
  async function mountCalendar(
    views: { view: DashboardCalendarView; canWrite: boolean }[] = [
      { view: staffing, canWrite: true },
      { view: rota, canWrite: true },
    ],
    failHours = false,
  ) {
    const el = document.createElement("dashboard-opening-hours-screen") as Screen & {
      calendar?: unknown;
    };
    const request = (async (path: string) => {
      if (failHours && path === "/management-api/venue-service/opening-hours")
        throw new Error("Hours unavailable");
      return path.includes("/opening-hours/year?")
        ? yearRead(2026)
        : path.includes("/opening-hours/month?")
          ? { days: [] }
          : structuredClone(model());
    }) as DashboardRequest;
    el.api = new OpeningHoursApi(withSeasonDays(request));
    el.calendar = { ctx: { request }, views };
    applyTokens(el);
    hosts.push(el);
    document.body.append(el);
    await expect.poll(() => el.shadowRoot?.querySelector("h1")).not.toBeNull();
    await el.updateComplete;
    return el;
  }
  const switchLabels = (el: Screen) =>
    [...calendarRadios(el, "calendar-switch").querySelectorAll('button[role="radio"]')].map(
      (button) => button.textContent!.trim(),
    );
  const choose = (el: Screen, value: string) =>
    userEvent.click(
      calendarRadios(el, "calendar-switch").querySelector<HTMLButtonElement>(
        `button[value="${value}"]`,
      )!,
    );
  const checked = (el: Screen) =>
    calendarRadios(el, "calendar-switch").querySelector<HTMLButtonElement>(
      'button[aria-checked="true"]',
    )?.value;

  it("lets a contributed painter close to the month it opened over", async () => {
    history.replaceState(
      null,
      "",
      "/opening-hours/view/staffing/season/winter?back=%2Fopening-hours%2Fview%2Fmonth%2Fmonth%2F2027-01",
    );
    await mountCalendar([{ view: { ...staffing, painterOnly: true }, canWrite: true }]);
    const host = hostsSeen["staffing"]![0]!;
    expect(host.closePainter).toBeTypeOf("function");
    host.closePainter();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2027-01");
  });

  it("leaves a painter out of the Calendar heading", async () => {
    const el = await mountCalendar([{ view: { ...staffing, painterOnly: true }, canWrite: true }]);
    expect(el.shadowRoot!.querySelector("[data-test=calendar-switch]")).toBeNull();
  });

  it("keeps Opening hours selected when the guard refuses Staffing", async () => {
    const el = await mountCalendar();
    const address = location.pathname;
    const request = vi.fn(async () => "kept" as const);
    const guard = new NavigationGuard(window, { isDirty: () => true, request });
    onTestFinished(() => guard.dispose());
    await choose(el, "staffing");
    await expect.poll(() => request.mock.calls.length).toBe(1);
    await expect.poll(() => checked(el)).toBe("hours");
    expect(location.pathname).toBe(address);
  });

  it("paints the selected Calendar option with the supplied colours", async () => {
    const el = await mountCalendar();
    el.style.setProperty("--wt-segmented-selected-fill", "rgb(1, 2, 3)");
    el.style.setProperty("--wt-segmented-selected-ink", "rgb(4, 5, 6)");
    const style = getComputedStyle(
      calendarRadios(el, "calendar-switch").querySelector('button[aria-checked="true"]')!,
    );
    expect([style.backgroundColor, style.color]).toEqual(["rgb(1, 2, 3)", "rgb(4, 5, 6)"]);
  });

  it("draws Staffing with the browser month when the hours read fails at a month-less address", async () => {
    vi.setSystemTime(new Date("2027-03-05T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar(undefined, true);
    await el.updateComplete;
    const content = el.shadowRoot!.querySelector("[data-test=stub-staffing]");
    expect(content).not.toBeNull();
    expect(content!.textContent).toContain("2027-03");
    expect(hostsSeen["staffing"]![0]!.today).toBe("2027-03-05");
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")).toBeNull();
  });

  it("keeps the failed hours read announced when Opening hours is chosen", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar(undefined, true);
    await choose(el, "hours");
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]"))
      .not.toBeNull();
    const error = el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent?.trim()).toBe(t("opening.load_error"));
  });

  it("waits for a successful hours read before exposing the venue business date and month", async () => {
    vi.setSystemTime(new Date("2027-02-01T01:30:00Z"));
    history.replaceState(null, "", "/opening-hours/view/staffing");
    let release!: (value: OpeningHoursModel) => void;
    const pending = new Promise<OpeningHoursModel>((resolve) => {
      release = resolve;
    });
    const read = vi.spyOn(OpeningHoursApi.prototype, "readOpeningHours").mockReturnValue(pending);
    try {
      const el = await mountCalendar();
      await el.updateComplete;
      const before = el.shadowRoot!.querySelector("[data-test=stub-staffing]")?.textContent ?? null;
      release(model());
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]")?.textContent)
        .toContain("2027-01");
      expect(hostsSeen["staffing"]![0]!.today).toBe("2027-01-31");
      const after = el.shadowRoot!.querySelector("[data-test=stub-staffing]")!.textContent;
      expect([before, after]).toEqual([null, "2027-01 {}"]);
    } finally {
      release(model());
      read.mockRestore();
    }
  });

  it("draws no switch and titles the page Calendar when no module view is given", async () => {
    const el = await mountCalendar([]);
    await expect.poll(() => drawnView(el)).toBe("year");
    expect(el.shadowRoot!.querySelector("[data-test=calendar-switch]")).toBeNull();
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Calendar");
  });

  it("offers Opening hours first, then each view, with Opening hours chosen", async () => {
    const el = await mountCalendar();
    await expect.poll(() => drawnView(el)).toBe("year");
    expect(switchLabels(el)).toEqual(["Opening hours", "Staffing", "Rota"]);
    expect(checked(el)).toBe("hours");
    expect(el.shadowRoot!.querySelector("[data-test=stub-staffing]")).toBeNull();
  });

  it("shows a chosen view in place of the Year or the Month, in the month holding today's business date", async () => {
    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    const el = await mountCalendar();
    await expect.poll(() => drawnView(el)).toBe("year");
    await choose(el, "staffing");
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    expect(drawnView(el)).toBeUndefined();
    expect(location.pathname).toBe("/opening-hours/view/staffing");
    expect(checked(el)).toBe("staffing");
    expect(hostsSeen["staffing"]![0]!.month).toBe("2026-12");
    expect(hostsSeen["staffing"]![0]!.params).toEqual({});
  });

  it("carries the shown month from Opening hours' month into the view, and back", async () => {
    history.replaceState(null, "", "/opening-hours/view/month/month/2027-03");
    const el = await mountCalendar();
    await expect.poll(() => el.shadowRoot!.querySelector("opening-hours-month")).not.toBeNull();
    await choose(el, "staffing");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/staffing/month/2027-03");
    expect(hostsSeen["staffing"]![0]!.month).toBe("2027-03");
    await choose(el, "hours");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2027-03");
    await expect.poll(() => el.shadowRoot!.querySelector("opening-hours-month")).not.toBeNull();
    expect(checked(el)).toBe("hours");
  });

  it("omits the shown month on a tab that chooses its own default", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing/month/2027-03");
    const el = await mountCalendar([
      { view: staffing, canWrite: true },
      { view: { ...rota, carryMonthOnTab: false }, canWrite: true },
    ]);
    await expect.poll(() => hostsSeen["staffing"]?.[0]?.month).toBe("2027-03");
    await choose(el, "rota");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/rota");
    expect(hostsSeen["rota"]![0]!.params).toEqual({});
  });

  it("moves to another address through host.open and hands the view its params", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    const host = hostsSeen["staffing"]![0]!;
    host.open("staffing", { week: "2026-11-30" });
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/staffing/week/2026-11-30");
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]")!.textContent)
      .toContain('{"week":"2026-11-30"}');
    expect(host.params).toEqual({ week: "2026-11-30" });
    expect(hostsSeen["staffing"]).toHaveLength(1);
    host.pickDepartment("front/bar");
    await expect.poll(() => host.params).toEqual({ week: "2026-11-30", department: "front/bar" });
    host.open("rota", { week: "2026-12-07" });
    await expect.poll(() => el.shadowRoot!.querySelector("[data-test=stub-rota]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=stub-staffing]")).toBeNull();
    expect(host.params).toEqual({});
    host.open("hours", {});
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year");
    await expect.poll(() => drawnView(el)).toBe("year");
    history.back();
    await expect.poll(() => el.shadowRoot!.querySelector("[data-test=stub-rota]")).not.toBeNull();
    expect(hostsSeen["rota"]).toHaveLength(1);
  });

  it("opens the view an address names on load, with its params", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing/week/2026-11-30");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    expect(hostsSeen["staffing"]![0]!.params).toEqual({ week: "2026-11-30" });
    expect(checked(el)).toBe("staffing");
    expect(drawnView(el)).toBeUndefined();
  });

  it("hands a person who may read but not write the view canWrite false and a read-only render", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar([{ view: staffing, canWrite: false }]);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    expect(hostsSeen["staffing"]![0]!.canWrite).toBe(false);
    expect(renders.at(-1)!.readOnly).toBe(true);
  });

  it("gives a writer canWrite true and an editable render", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar([{ view: staffing, canWrite: true }]);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    expect(hostsSeen["staffing"]![0]!.canWrite).toBe(true);
    expect(renders.at(-1)!.readOnly).toBe(false);
    (el as Screen & { calendar?: unknown }).calendar = {
      ctx: { request: async () => ({}) },
      views: [],
    };
    expect(hostsSeen["staffing"]![0]!.canWrite).toBe(false);
    await expect.poll(() => drawnView(el)).toBe("year");
    expect(el.shadowRoot!.querySelector("[data-test=stub-staffing]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=calendar-switch]")).toBeNull();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year");
  });

  it("returns to Opening hours' month when the view it shows leaves a changed list", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing/month/2027-03");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    const push = vi.spyOn(history, "pushState");
    (el as Screen & { calendar?: unknown }).calendar = {
      ctx: { request: async () => ({}) },
      views: [{ view: rota, canWrite: true }],
    };
    await expect.poll(() => el.shadowRoot!.querySelector("opening-hours-month")).not.toBeNull();
    expect(location.pathname).toBe("/opening-hours/view/month/month/2027-03");
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
    expect(switchLabels(el)).toEqual(["Opening hours", "Rota"]);
    expect(checked(el)).toBe("hours");
  });

  it("keeps showing a view that stays in a changed list", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing/week/2026-11-30");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    (el as Screen & { calendar?: unknown }).calendar = {
      ctx: { request: async () => ({}) },
      views: [{ view: staffing, canWrite: false }],
    };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=stub-staffing]")).not.toBeNull();
    expect(location.pathname).toBe("/opening-hours/view/staffing/week/2026-11-30");
    expect(renders.at(-1)!.readOnly).toBe(true);
  });

  it("leaves a view param named view out of the address it opens", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    const host = hostsSeen["staffing"]![0]!;
    host.open("staffing", { view: "rota", week: "2026-11-30" });
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/staffing/week/2026-11-30");
    expect(host.params).toEqual({ week: "2026-11-30" });
    expect(el.shadowRoot!.querySelector("[data-test=stub-staffing]")).not.toBeNull();
  });

  // The words the screen routes itself, in `followUrl` and `openCalendarView`: the app refuses a
  // module view by these names only while the kit's list holds every one.
  it.each(["year", "month", "season", "special-day", "date", "calendar", "hours", "week"])(
    "keeps its own view word %s in the kit's list of words no module view may take",
    (word) => {
      expect(CALENDAR_OWN_VIEW_IDS).toContain(word);
    },
  );

  it("never shows a view the person may not read, not even from its address", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar([{ view: rota, canWrite: true }]);
    await expect.poll(() => drawnView(el)).toBe("year");
    expect(switchLabels(el)).toEqual(["Opening hours", "Rota"]);
    expect(el.shadowRoot!.querySelector("[data-test=stub-staffing]")).toBeNull();
    expect(hostsSeen["staffing"]).toBeUndefined();
  });

  it("ignores host.open naming a view it was not given", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar([{ view: staffing, canWrite: true }]);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    hostsSeen["staffing"]![0]!.open("rota", {});
    await el.updateComplete;
    expect(location.pathname).toBe("/opening-hours/view/staffing");
  });

  it("carries a view's month to the next view the switch chooses", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing/month/2027-03");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    await choose(el, "rota");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/rota/month/2027-03");
    expect(hostsSeen["rota"]![0]!.month).toBe("2027-03");
    await choose(el, "staffing");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/staffing/month/2027-03");
  });

  it("returns from a view with no month to Opening hours' year", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing/week/2026-11-30");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    await choose(el, "hours");
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year");
    await expect.poll(() => el.shadowRoot!.querySelector("opening-hours-year")).not.toBeNull();
  });

  it("leaves out a pair whose value is not a valid escape, and keeps the rest", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing/area/%E0%A4%A/week/2026-11-30");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    expect(hostsSeen["staffing"]![0]!.params).toEqual({ week: "2026-11-30" });
  });

  it("round-trips a value the path has to escape", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    const host = hostsSeen["staffing"]![0]!;
    host.open("staffing", { area: "station:a/b", week: "" });
    await expect.poll(() => host.params).toEqual({ area: "station:a/b", week: "" });
  });

  it("takes the browser's month when the venue's clock cannot be read", async () => {
    vi.setSystemTime(new Date("2027-05-15T12:00:00Z"));
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const unreadable = model();
    unreadable.clockReadable = false;
    const el = document.createElement("dashboard-opening-hours-screen") as Screen & {
      calendar?: unknown;
    };
    const request = (async () => structuredClone(unreadable)) as DashboardRequest;
    el.api = new OpeningHoursApi(request);
    el.calendar = { ctx: { request }, views: [{ view: staffing, canWrite: true }] };
    hosts.push(el);
    document.body.append(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    expect(hostsSeen["staffing"]![0]!.month).toBe("2027-05");
  });

  it("does nothing on host.open once the screen has gone", async () => {
    history.replaceState(null, "", "/opening-hours/view/staffing");
    const el = await mountCalendar();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=stub-staffing]"))
      .not.toBeNull();
    el.remove();
    hostsSeen["staffing"]![0]!.open("rota", {});
    expect(location.pathname).toBe("/opening-hours/view/staffing");
  });

  it("titles the Spanish page with the Calendar heading", async () => {
    setLocale("es");
    const el = await mountCalendar();
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(
      VENUE_SERVICE_STRINGS.es["nav.calendar"],
    );
    expect(switchLabels(el)).toEqual([
      VENUE_SERVICE_STRINGS.es["opening.title"],
      "Personal",
      "Turnos",
    ]);
  });
});
