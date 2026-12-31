import { html, render } from "lit";
import { showPicker } from "./calendar-show.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { PrepStation } from "./routing-client.js";
import { DEPARTMENTS } from "../testing/opening-hours-month-fixture.js";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import type { LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import { monthModel } from "../testing/opening-hours-month-fixture.js";
import { OpeningHoursApi } from "./opening-hours-client.js";
import "./opening-hours-screen.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
type Calendar = HTMLElementTagNameMap["dashboard-opening-hours-screen"];
const originalUrl = location.href;

const hosts: HTMLElement[] = [];
beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
});
afterEach(() => {
  DINNER = { periodId: "dinner", startsAt: "19:00", endsAt: "01:00" };
  ALL_DAY = { periodId: "allday", startsAt: "10:00", endsAt: "02:00" };
  extraHours = [];
  vi.useRealTimers();
  hosts.splice(0).forEach((host) => host.remove());
  setLocale("en");
  history.replaceState(null, "", originalUrl);
});

const STATIONS: PrepStation[] = [
  { id: "pass", name: "Pass", active: true, isDefault: false },
  { id: "kitchen", name: "Kitchen", active: true, isDefault: true },
  { id: "grill", name: "Grill", active: true, isDefault: false },
  { id: "off", name: "Off", active: false, isDefault: false },
].map((station) => ({
  ...station,
  colour: "red",
  printMovedSlips: true,
  ticketGrouping: "combined",
  printHeldWork: false,
  waitsForPass: false,
  bumpMode: "line",
  changesAfterSending: "held-or-waiting",
  whenClosedSendsTo: null,
  showsRestOfOrder: false,
  warmAfterMinutes: 5,
  overdueAfterMinutes: 10,
  forgottenAfterMinutes: 15,
  readyWarningAfterMinutes: 3,
}));
/** Each month's whole Monday-to-Sunday weeks, as the server reads them. */
const WEEKS: Record<string, [LocalDate, LocalDate]> = {
  "2026-12": ["2026-11-30", "2027-01-03"],
  "2027-01": ["2026-12-28", "2027-01-31"],
};
function meta(month: string): OpeningHoursMonth {
  const december = monthModel();
  if (month === "2026-12") return december;
  const [from, to] = WEEKS[month]!;
  const template = december.days[1]!;
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1))
    days.push({
      ...template,
      date,
      inMonth: date.startsWith(month),
      specialDay: null,
      holidays: [],
      closedAllDay: false,
    });
  return { ...december, month, days };
}

let extraHours: (typeof ALL_DAY)[] = [];
const sunday = (date: LocalDate) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
let DINNER = { periodId: "dinner", startsAt: "19:00", endsAt: "01:00" };
let ALL_DAY = { periodId: "allday", startsAt: "10:00", endsAt: "02:00" };
/** The Grill makes the Restaurant's dinners, never on a Sunday; the Pass gets the Restaurant's
 *  dinners, never on a Sunday, and the Bar's all-day orders, and nothing on 15 December. Neither
 *  gets anything on 25 December. */
function stationDay(stationId: string, date: LocalDate) {
  if (date === "2026-12-25") return [];
  if (stationId === "grill")
    return sunday(date) ? [] : [{ departmentId: "rest", ranges: [DINNER] }];
  if (date === "2026-12-15") return [];
  return [
    { departmentId: "bar", ranges: [ALL_DAY, ...extraHours] },
    ...(sunday(date) ? [] : [{ departmentId: "rest", ranges: [DINNER] }]),
  ];
}

type Kind = "month" | "times";
function harness(live?: LiveData) {
  const state = {
    departments: DEPARTMENTS,
    stations: STATIONS,
    readOnly: false,
    theme: "light" as "light" | "dark",
  };
  const calls: { path: string; options: unknown }[] = [];
  const failing: Record<Kind, boolean> = { month: false, times: false };
  const held: Partial<Record<Kind, Promise<void>>> = {};
  const request = (async (path: string, _method: string, _body: unknown, options: unknown) => {
    calls.push({ path, options });
    const url = new URL(path, location.origin);
    if (url.pathname === "/management-api/stations") return state.stations;
    if (url.pathname.endsWith("/opening-hours")) {
      const read = meta("2026-12");
      return {
        businessDayClock: read.businessDayClock,
        clockRevision: read.clockRevision,
        currentBusinessDay: "2026-12-10",
        pending: null,
        timeZone: "Europe/Madrid",
        clockReadable: true,
        dayCutover: "06:00",
        menus: [],
        seasons: read.seasons,
        currentSeasonId: "winter",
        departments: state.departments,
      } satisfies OpeningHoursModel;
    }
    if (url.pathname.endsWith("/special-days")) return [];
    const kind: Kind = url.pathname.endsWith("/opening-hours/month") ? "month" : "times";
    const wait = held[kind];
    if (wait) await wait;
    if (failing[kind]) throw new Error(`${kind} refused`);
    if (kind === "month") return meta(url.searchParams.get("month")!);
    if (url.pathname.endsWith("/stations/service-times")) {
      return Object.fromEntries(
        state.stations
          .filter((row) => row.active)
          .map((station) => {
            const days = [];
            for (
              let date = url.searchParams.get("from")!;
              date <= url.searchParams.get("to")!;
              date = addDays(date, 1)
            )
              days.push({ date, departments: stationDay(station.id, date) });
            return [station.id, { days }];
          }),
      );
    }
    const stationId = url.pathname.split("/").at(-2)!;
    const days = [];
    const to = url.searchParams.get("to")!;
    for (let date = url.searchParams.get("from")!; date <= to; date = addDays(date, 1))
      days.push({ date, departments: stationDay(stationId, date) });
    return { days };
  }) as DashboardRequest;
  const hold = (kind: Kind) => {
    let release!: () => void;
    held[kind] = new Promise<void>((resolve) => (release = resolve));
    return () => {
      delete held[kind];
      release();
    };
  };
  return { api: new OpeningHoursApi(request, live), calls, failing, hold, state };
}

async function mount(
  props: { stationId?: string; stations?: PrepStation[]; show?: string } = {},
  h: ReturnType<typeof harness> = harness(),
) {
  if (props.stations) h.state.stations = props.stations;
  history.replaceState(
    null,
    "",
    `/opening-hours/view/month/${props.show ? `show/${props.show}` : `station/${props.stationId ?? "grill"}`}/month/2026-12`,
  );
  const el = document.createElement("dashboard-opening-hours-screen");
  el.api = h.api;
  el.readOnly = h.state.readOnly;
  applyTokens(el);
  el.setAttribute("data-theme", h.state.theme);
  el.style.background = "var(--wt-color-bg)";
  el.style.color = "var(--wt-color-text)";
  hosts.push(el);
  document.body.append(el);
  await expect.poll(() => month(el)).toBeDefined();
  await el.updateComplete;
  return { el, ...h };
}

const month = (el: Calendar) => el.shadowRoot!.querySelector("opening-hours-month") ?? undefined;
const monthRoot = (el: Calendar) => month(el)?.shadowRoot;
const cell = (el: Calendar, date: LocalDate) =>
  monthRoot(el)?.querySelector<HTMLElement>(`[data-date="${date}"]`) ?? null;
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const titles = (el: Calendar, date: LocalDate) =>
  [...(cell(el, date)?.querySelectorAll<HTMLElement>(".segment") ?? [])].map((s) => s.title);
const alerts = (el: Calendar) => [...el.shadowRoot!.querySelectorAll('[role="alert"]')];
const picker = (el: Calendar) =>
  monthRoot(el)?.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox");
const readsOf = (calls: { path: string }[], kind: "month?" | "service-times?") =>
  calls.filter(({ path }) => path.includes(kind)).map(({ path }) => path);
const segmentsOf = (track: Element) => [...track.querySelectorAll<HTMLElement>(".segment")];
const percent = (value: string) => Number.parseFloat(value);
const drawn = (el: Calendar, date: LocalDate, row: string) =>
  expect.poll(() => cell(el, date)?.querySelector(`.track[data-row="${row}"]`) ?? null);

describe("A725 Calendar station month, migrated from Times", () => {
  it.each(["en", "es"] as const)(
    "offers active stations in the Calendar Show picker in %s",
    async (locale) => {
      setLocale(locale);
      const { el } = await mount();
      await drawn(el, "2026-12-01", "grill").not.toBeNull();
      expect(picker(el)!.name).toBe("departmentId");
      expect(picker(el)!.label).toBe(
        locale === "en" ? "Show" : VENUE_SERVICE_STRINGS.es["opening.show"],
      );
      expect(picker(el)!.search).toBe("never");
      expect(picker(el)!.options.filter(({ value }) => value.startsWith("station:"))).toEqual([
        {
          value: "station:grill",
          label: "Grill",
          depth: 1,
          icon: "prep-station",
          iconPosition: "end",
          iconLabel:
            locale === "en" ? "Prep station" : VENUE_SERVICE_STRINGS.es["opening.prep_station"],
        },
        {
          value: "station:kitchen",
          label: "Kitchen",
          depth: 1,
          icon: "prep-station",
          iconPosition: "end",
          iconLabel:
            locale === "en" ? "Prep station" : VENUE_SERVICE_STRINGS.es["opening.prep_station"],
        },
        {
          value: "station:pass",
          label: "Pass",
          depth: 1,
          icon: "prep-station",
          iconPosition: "end",
          iconLabel:
            locale === "en" ? "Prep station" : VENUE_SERVICE_STRINGS.es["opening.prep_station"],
        },
      ]);
      expect(picker(el)!.value).toBe("station:grill");
      expect(
        picker(el)!.compareDocumentPosition(monthRoot(el)!.querySelector("table")!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it("keeps the Spanish Show label visible beside a short station name at phone width", async () => {
    await page.viewport(390, 900);
    setLocale("es");
    const { el } = await mount({ stationId: "grill" });
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    const show = picker(el)!;
    const label = show.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
    expect(label.textContent).toBe(VENUE_SERVICE_STRINGS.es["opening.show"]);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(show.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
  });

  it("a viewer can read the station's rule and open a date from Month", async () => {
    const h = harness();
    h.state.readOnly = true;
    const { el } = await mount({ stationId: "grill" }, h);
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    expect(picker(el)!.value).toBe("station:grill");
    expect(titles(el, "2026-12-01")).toEqual(["19:00–01:00"]);
    expect(text(el.shadowRoot!.querySelector("[data-test=station-change-policy]"))).toBe(
      "Changes after sending: While held or waiting",
    );
    expect(monthRoot(el)!.querySelector("[data-test=station-explanation]")).toBeNull();
    cell(el, "2026-12-01")!.querySelector<HTMLElement>(".day")!.click();
    const box = () => el.shadowRoot!.querySelector("calendar-day-box");
    await expect.poll(() => box()?.shown).toBe(true);
    await expect.poll(() => box()?.rows.map((row) => row.name)).toContain("Grill");
    expect(box()!.querySelector("[data-test=special-add], [data-test=special-edit]")).toBeNull();
    expect(text(box()!.querySelector('a[href="/periods"]'))).toBe("View Periods");
  });

  it("draws a station with one sender from passive month and station reads", async () => {
    await page.viewport(1280, 900);
    const { el, calls } = await mount({ stationId: "grill" });
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    const view = month(el)!;
    expect(view.station?.state).toBe("ready");
    expect(view.readOnly).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-test=station-change-policy]")).toBeNull();
    expect(monthRoot(el)!.querySelector("[data-test=station-explanation]")).toBeNull();
    expect(readsOf(calls, "month?")).toEqual([
      "/management-api/venue-service/opening-hours/month?month=2026-12",
    ]);
    expect(readsOf(calls, "service-times?")).toEqual([
      "/management-api/venue-service/stations/grill/service-times?from=2026-11-30&to=2027-01-03",
    ]);
    for (const { options } of calls) expect(options).toEqual({ passive: true });
    expect(text(monthRoot(el)!.querySelector('[data-test="month"]'))).toBe("December 2026");
    expect(month(el)!.station).toMatchObject({
      state: "ready",
      departments: [{ id: "grill", name: "Grill" }],
    });
    expect(cell(el, "2026-12-01")!.querySelectorAll(".track")).toHaveLength(1);
    expect(titles(el, "2026-12-01")).toEqual(["19:00–01:00"]);
    expect(cell(el, "2026-12-01")!.querySelector(".day")!.textContent).toContain(
      "Prep station Grill: 19:00–01:00",
    );
    // A Sunday the station gets nothing still carries its row.
    expect(text(cell(el, "2026-12-06")!.querySelector('[data-test="no-orders"]'))).toBe("Closed");
    expect(cell(el, "2026-12-25")!.hasAttribute("data-closed")).toBe(true);
    expect(text(cell(el, "2026-12-25")!.querySelector('[data-test="name"]'))).toBe(
      "Christmas Day · Closed",
    );
    expect(text(cell(el, "2026-12-14")!.querySelector('[data-test="name"]'))).toBe(
      "Company dinners",
    );
  });

  it("draws the overnight union and a separate stretch in the station colour", async () => {
    DINNER = { periodId: "dinner", startsAt: "19:00", endsAt: "02:00" };
    ALL_DAY = { periodId: "allday", startsAt: "10:00", endsAt: "00:00" };
    extraHours = [{ periodId: "allday", startsAt: "04:00", endsAt: "05:00" }];
    const { el } = await mount({ stationId: "pass" });
    await expect.poll(() => month(el)?.station?.state).toBe("ready");
    const day = cell(el, "2026-12-01")!;
    const tracks = [...day.querySelectorAll<HTMLElement>(".track")];
    expect(tracks.map((track) => track.dataset.row)).toEqual(["pass"]);
    const [overnight, separate] = segmentsOf(tracks[0]!);
    expect(titles(el, "2026-12-01")).toEqual(["10:00–02:00", "04:00–05:00"]);
    expect(overnight!.dataset.colour).toBe("red");
    expect(separate!.dataset.colour).toBe("red");
    expect(percent(overnight!.style.left)).toBeCloseTo((4 / 24) * 100, 3);
    expect(percent(overnight!.style.width)).toBeCloseTo((16 / 24) * 100, 3);
    expect(percent(separate!.style.left)).toBeCloseTo((22 / 24) * 100, 3);
    expect(percent(separate!.style.width)).toBeCloseTo((1 / 24) * 100, 3);
    expect(text(day.querySelector(".day"))).toContain(
      "Prep station Pass: 10:00–02:00, 04:00–05:00",
    );
  });

  it("draws the station if only one department sends and reads Closed once when none sends", async () => {
    await page.viewport(1280, 900);
    const { el } = await mount({ stationId: "pass" });
    await drawn(el, "2026-12-06", "pass").not.toBeNull();
    const sunday = cell(el, "2026-12-06")!;
    expect(titles(el, "2026-12-06")).toEqual(["10:00–02:00"]);
    expect(sunday.querySelector('[data-test="no-orders"]')).toBeNull();
    expect(text(sunday.querySelector(".day"))).toContain("Prep station Pass: 10:00–02:00");
    for (const date of ["2026-12-15", "2026-12-25"] as const) {
      const none = cell(el, date)!;
      expect([...none.querySelectorAll('[data-test="no-orders"]')].map(text)).toEqual(
        date === "2026-12-25" ? [] : ["Closed"],
      );
      expect(none.querySelectorAll(".track")).toHaveLength(0);
    }
    const label = text(cell(el, "2026-12-15")!.querySelector(".day"))!;
    await expect
      .element(cell(el, "2026-12-15")!.querySelector<HTMLElement>(".day")!, { timeout: 1000 })
      .toHaveAccessibleName(/^(?!.*Closed.*Closed).*Closed$/);
    expect(label).not.toContain("Restaurant");
    expect(label).not.toContain("Bar");
  });

  it.each([{ stationId: "grill" }, { show: "all" }])(
    "keeps Today in view after station hours arrive for %o",
    async (choice) => {
      await page.viewport(390, 600);
      vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
      const { el, hold } = await mount(choice);
      await drawn(el, "2026-12-10", "grill").not.toBeNull();
      monthRoot(el)!.querySelector<HTMLElement>("[data-step=next]")!.click();
      await drawn(el, "2027-01-04", "grill").not.toBeNull();
      const release = hold("times");
      monthRoot(el)!.querySelector<HTMLElement>("[data-step=today]")!.click();
      await expect.poll(() => month(el)?.model?.month).toBe("2026-12");
      await month(el)!.updateComplete;
      release();
      await drawn(el, "2026-12-29", "grill").not.toBeNull();
      const row = cell(el, "2026-12-29")!.getBoundingClientRect();
      expect(row.top).toBeLessThan(innerHeight);
      expect(row.bottom).toBeGreaterThan(0);
    },
  );

  it("steps to the next month and reads that month's whole weeks for the station", async () => {
    await page.viewport(1280, 800);
    const { el, calls } = await mount({ stationId: "grill" });
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    monthRoot(el)!.querySelector<HTMLElement>('[data-step="next"]')!.click();
    await drawn(el, "2027-01-04", "grill").not.toBeNull();
    expect(readsOf(calls, "month?").at(-1)).toBe(
      "/management-api/venue-service/opening-hours/month?month=2027-01",
    );
    expect(readsOf(calls, "service-times?").at(-1)).toBe(
      "/management-api/venue-service/stations/grill/service-times?from=2026-12-28&to=2027-01-31",
    );
    expect(text(monthRoot(el)!.querySelector('[data-test="month"]'))).toBe("January 2027");
    expect(monthRoot(el)!.querySelectorAll("[data-date]")).toHaveLength(35);
  });

  for (const pending of ["month", "times"] as const) {
    it(`draws no day of the old month while the new month's ${pending} read is pending`, async () => {
      const h = harness();
      const { el } = await mount({ stationId: "grill" }, h);
      await drawn(el, "2026-12-01", "grill").not.toBeNull();
      const release = h.hold(pending);
      monthRoot(el)!.querySelector<HTMLElement>('[data-step="next"]')!.click();
      await expect
        .poll(() => text(monthRoot(el)!.querySelector('[data-test="month"]')))
        .toBe("January 2027");
      await expect
        .poll(
          () =>
            h.calls.filter(
              ({ path }) => path.includes("month=2027-01") || path.includes("to=2027-01-31"),
            ).length,
        )
        .toBe(2);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(month(el)!.station?.state).toBe("loading");
      expect(monthRoot(el)!.querySelectorAll("[data-date]")).toHaveLength(0);
      release();
      await drawn(el, "2027-01-04", "grill").not.toBeNull();
      expect(monthRoot(el)!.querySelector('[data-date="2026-11-30"]')).toBeNull();
    });
  }

  it("redraws for a new station, and draws none of the old station's bars under its name meanwhile", async () => {
    const h = harness();
    const { el } = await mount({ stationId: "grill" }, h);
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    const release = h.hold("times");
    picker(el)!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "station:pass" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    await expect
      .poll(() => h.calls.filter(({ path }) => path.includes("/stations/pass/")).length)
      .toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(month(el)!.station?.state).toBe("loading");
    expect(monthRoot(el)!.querySelectorAll(".track")).toHaveLength(0);
    expect(picker(el)!.value).toBe("station:pass");
    release();
    await drawn(el, "2026-12-01", "pass").not.toBeNull();
    expect(monthRoot(el)!.querySelector('.track[data-row="grill"]')).toBeNull();
    expect(
      [...cell(el, "2026-12-01")!.querySelectorAll<HTMLElement>(".track")].map(
        (track) => track.dataset.row,
      ),
    ).toEqual(["pass"]);
  });

  it("changes station through Show, supports Back, and reloads the chosen address", async () => {
    const { el } = await mount();
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    const push = vi.spyOn(history, "pushState");
    picker(el)!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "station:pass" },
        bubbles: true,
        composed: true,
      }),
    );
    await expect.poll(() => picker(el)!.value).toBe("station:pass");
    expect(location.pathname).toBe("/opening-hours/view/month/station/pass/month/2026-12");
    expect(push).toHaveBeenCalledTimes(1);
    history.back();
    await expect.poll(() => picker(el)!.value).toBe("station:grill");
    el.remove();
    const again = await mount({ stationId: "pass" });
    await drawn(again.el, "2026-12-01", "pass").not.toBeNull();
    expect(picker(again.el)!.value).toBe("station:pass");
  });

  it("drops a removed station's ranges and choice after a fresh station-list answer", async () => {
    const { el, api, state, calls } = await mount({ stationId: "pass" });
    await drawn(el, "2026-12-01", "pass").not.toBeNull();
    state.stations = STATIONS.filter((station) => station.id !== "pass");
    const before = calls.filter(({ path }) => path === "/management-api/stations").length;
    api.rereadWatches();
    await expect
      .poll(() => calls.filter(({ path }) => path === "/management-api/stations").length)
      .toBe(before + 1);
    await expect.poll(() => picker(el)!.value).toBe("all");
    expect(picker(el)!.options.map(({ value }) => value)).not.toContain("station:pass");
    expect(month(el)!.station).toBeUndefined();
    expect(titles(el, "2026-12-01")).toContain("13:00–16:00");
    expect(titles(el, "2026-12-01")).not.toContain("19:00–01:00");
  });

  it("draws the default station's dated demand in both languages", async () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const { el } = await mount({ stationId: "kitchen" });
      await drawn(el, "2026-12-01", "kitchen").not.toBeNull();
      expect(titles(el, "2026-12-01")).toEqual(["10:00–02:00"]);
      expect(cell(el, "2026-12-25")!.querySelector(".segment")).toBeNull();
      expect(monthRoot(el)!.querySelector('[data-test="always-open"]')).toBeNull();
      el.remove();
    }
  });

  it("keeps departments available and makes no station read when no station is active", async () => {
    const { el, calls } = await mount({ stations: [STATIONS[3]!] });
    await expect.poll(() => cell(el, "2026-12-01")).not.toBeNull();
    expect(picker(el)!.options.map(({ value }) => value)).toEqual(["all", "rest", "bar"]);
    expect(picker(el)!.value).toBe("all");
    expect(month(el)!.station).toBeUndefined();
    expect(readsOf(calls, "service-times?")).toEqual([]);
  });

  for (const failed of ["month", "times"] as const) {
    it(`shows the ${failed} read's failure, then clears it and draws on a good reread`, async () => {
      for (const locale of ["en", "es"] as const) {
        setLocale(locale);
        const h = harness();
        h.failing[failed] = true;
        const { el } = await mount({ stationId: "grill" }, h);
        await expect
          .poll(() => alerts(el).map(text))
          .toEqual([
            failed === "month"
              ? locale === "en"
                ? "Opening hours could not be loaded."
                : VENUE_SERVICE_STRINGS.es["opening.load_error"]
              : locale === "en"
                ? "This station's times could not be loaded."
                : VENUE_SERVICE_STRINGS.es["prep.times.load_error"],
          ]);
        expect(monthRoot(el)?.querySelectorAll("[data-date]").length ?? 0).toBe(0);
        h.failing[failed] = false;
        h.api.rereadWatches();
        await drawn(el, "2026-12-01", "grill").not.toBeNull();
        expect(alerts(el)).toEqual([]);
        el.remove();
      }
    });
  }

  it("keeps the station read's failure shown after the month read recovers", async () => {
    const h = harness();
    h.failing.month = true;
    h.failing.times = true;
    const { el } = await mount({ stationId: "grill" }, h);
    await expect.poll(() => alerts(el)).toHaveLength(1);
    h.failing.month = false;
    // The station read waits, so only the month read answers.
    const release = h.hold("times");
    h.api.rereadWatches();
    await expect
      .poll(() => month(el)?.shadowRoot?.querySelector('[data-test="month"]'))
      .not.toBeNull();
    await expect.poll(() => h.calls.filter(({ path }) => path.includes("month?")).length).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(alerts(el)).toHaveLength(1);
    release();
    h.failing.times = false;
    h.api.rereadWatches();
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    expect(alerts(el)).toEqual([]);
  });

  it("reads both again when it is attached again, and draws the new answer", async () => {
    const { el, calls } = await mount({ stationId: "grill" });
    await drawn(el, "2026-12-01", "grill").not.toBeNull();
    expect(titles(el, "2026-12-01")).toEqual(["19:00–01:00"]);
    el.remove();
    DINNER = { ...DINNER, startsAt: "20:00" };
    const before = calls.length;
    document.body.append(el);
    await expect.poll(() => readsOf(calls.slice(before), "month?")).toHaveLength(1);
    await expect.poll(() => readsOf(calls.slice(before), "service-times?")).toHaveLength(1);
    expect(readsOf(calls.slice(before), "month?")).toHaveLength(1);
    expect(readsOf(calls.slice(before), "service-times?")).toHaveLength(1);
    await expect.poll(() => titles(el, "2026-12-01")).toEqual(["20:00–01:00"]);
  });
});

describe.each(["en", "es"] as const)("A725 Calendar station accessibility (%s)", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([
      "one department",
      "several departments",
      "default",
      "error",
      "no stations",
      "all stations",
    ] as const)("%s", async (state) => {
      await page.viewport(1280, 900);
      setLocale(locale);
      const h = harness();
      h.state.theme = theme;
      if (state === "no stations") h.state.stations = [];
      if (state === "error") h.failing.times = true;
      const { el } = await mount(
        {
          show: state === "all stations" ? "stations" : undefined,
          stationId:
            state === "default" ? "kitchen" : state === "several departments" ? "pass" : "grill",
        },
        h,
      );
      const view = month(el)!;
      if (state === "error") {
        await expect.poll(() => alerts(el).length).toBe(1);
        expect(view.shadowRoot!.querySelector("table")).toBeNull();
      } else if (state === "default") {
        await drawn(el, "2026-12-01", "kitchen").not.toBeNull();
        expect(view.shadowRoot!.querySelector("table")).not.toBeNull();
      } else if (state === "no stations") {
        await expect.poll(() => cell(el, "2026-12-01")).not.toBeNull();
        expect(picker(el)!.options.map(({ value }) => value)).toEqual(["all", "rest", "bar"]);
        expect(readsOf(h.calls, "service-times?")).toEqual([]);
      } else if (state === "all stations") {
        await drawn(el, "2026-12-01", "pass").not.toBeNull();
      } else {
        await drawn(
          el,
          "2026-12-01",
          state === "several departments" ? "pass" : "grill",
        ).not.toBeNull();
      }
      if (state === "one department" || state === "several departments") {
        await expect
          .element(
            cell(
              el,
              state === "one department" ? "2026-12-06" : "2026-12-15",
            )!.querySelector<HTMLElement>(".day")!,
            { timeout: 1000 },
          )
          .toHaveAccessibleName(
            locale === "en"
              ? /^(?!.*Closed.*Closed).*Closed$/
              : /^(?!.*Cerrada.*Cerrada).*Cerrada$/,
          );
      }
      await expectNoA11yViolations(el);
    });
  });
});

it("keeps All above named departments when there are no station groups", async () => {
  const host = document.createElement("div");
  hosts.push(host);
  document.body.append(host);
  render(
    showPicker({
      model: { days: [{ departments: [{ departmentId: "bar" }] }] } as unknown as OpeningHoursMonth,
      chosen: "",
      names: { name: () => "A bar" } as never,
      stations: [],
      stationId: "",
      onDepartment: () => {},
      onStation: () => {},
    }),
    host,
  );
  const field = host.querySelector("wt-combobox")!;
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await field.updateComplete;
  expect(
    [...field.shadowRoot!.querySelectorAll('[role="option"]')].map((row) =>
      row.textContent!.trim(),
    ),
  ).toEqual(["All departments", "A bar"]);
});

it("draws one row per station from one batch and keeps the default bounded on closed days", async () => {
  const { el, calls } = await mount({ show: "stations" });
  await drawn(el, "2026-12-01", "pass").not.toBeNull();
  expect(readsOf(calls, "service-times?")).toEqual([
    "/management-api/venue-service/stations/service-times?from=2026-11-30&to=2027-01-03",
  ]);
  expect(
    [...cell(el, "2026-12-01")!.querySelectorAll<HTMLElement>(".track")].map(
      (row) => row.dataset.row,
    ),
  ).toEqual(["grill", "kitchen", "pass"]);
  expect(titles(el, "2026-12-01")).toEqual(["19:00–01:00", "10:00–02:00", "10:00–02:00"]);
  await expect
    .element(cell(el, "2026-12-01")!.querySelector<HTMLElement>(".day")!, { timeout: 1000 })
    .toHaveAccessibleName(/Prep station Grill/);
  expect(cell(el, "2026-12-25")!.querySelectorAll(".track")).toHaveLength(3);
  expect(cell(el, "2026-12-25")!.querySelectorAll(".segment")).toHaveLength(0);
  await expect
    .element(cell(el, "2026-12-25")!.querySelector<HTMLElement>(".day")!, { timeout: 1000 })
    .toHaveAccessibleName(/^(?!.*Closed.*Closed).*Closed/);
  expect(picker(el)!.value).toBe("show:stations");
  expect(picker(el)!.options.map(({ value }) => value)).toEqual([
    "show:all",
    "all",
    "rest",
    "bar",
    "show:stations",
    "station:grill",
    "station:kitchen",
    "station:pass",
  ]);
  cell(el, "2026-12-01")!.querySelector<HTMLElement>(".day")!.click();
  await expect.poll(() => el.shadowRoot!.querySelector("calendar-day-box")?.shown).toBe(true);
  const box = el.shadowRoot!.querySelector("calendar-day-box")!;
  expect(box.rows.map(({ name }) => name)).toEqual(["Prep stations", "Grill", "Kitchen · Pass"]);
  expect(box.querySelector('[data-test="special-add"]')).not.toBeNull();
  expect(box.querySelector('a[data-test="edit-week"]')).not.toBeNull();
  expect(text(box.querySelector('a[href="/periods"]'))).toBe("Change last orders in Periods");
});

it("keeps batch loading and errors distinct from Closed and recovers on reread", async () => {
  const h = harness();
  h.failing.times = true;
  const { el } = await mount({ show: "stations" }, h);
  await expect.poll(() => alerts(el)).toHaveLength(1);
  expect(monthRoot(el)!.querySelector('[data-test="no-orders"]')).toBeNull();
  expect(monthRoot(el)!.querySelectorAll(".track")).toHaveLength(0);
  h.failing.times = false;
  h.api.rereadWatches();
  await drawn(el, "2026-12-01", "grill").not.toBeNull();
  expect(alerts(el)).toEqual([]);
});

it("keeps station row order and draws closed stations as empty tracks on a phone", async () => {
  await page.viewport(390, 1100);
  const { el } = await mount({ show: "stations" });
  await drawn(el, "2026-12-01", "grill").not.toBeNull();
  expect(text(monthRoot(el)!.querySelector('[data-test="rows"]'))).toBe(
    "Top bar: Grill · Kitchen · Bottom: Pass",
  );
  const closed = cell(el, "2026-12-06")!.querySelector<HTMLElement>('[data-row="grill"]')!;
  const open = cell(el, "2026-12-01")!.querySelector<HTMLElement>('[data-row="grill"]')!;
  expect(text(closed)).toBe("");
  expect(segmentsOf(closed)).toHaveLength(0);
  expect(getComputedStyle(closed).backgroundColor).toBe(getComputedStyle(open).backgroundColor);
  await expect
    .element(cell(el, "2026-12-06")!.querySelector<HTMLElement>("button.day")!)
    .toHaveAccessibleName(/Prep station Grill: Closed/);
});

it("keeps a station's day box beside the resized date regardless of where it was clicked", async () => {
  await page.viewport(390, 900);
  const { el } = await mount({ stationId: "grill" });
  const date = "2026-12-01";
  await drawn(el, date, "grill").not.toBeNull();
  const row = () => cell(el, date)!.querySelector<HTMLElement>("button.day")!;
  await userEvent.click(row(), { position: { x: 220, y: 20 } });
  const box = el.shadowRoot!.querySelector("calendar-day-box")!;
  await expect.poll(() => box.shown).toBe(true);

  await page.viewport(1280, 900);
  await expect.poll(() => monthRoot(el)!.querySelector("thead")).not.toBeNull();
  const popup = box.shadowRoot!.querySelector("[popover]")!;
  await expect
    .poll(() => Math.abs(popup.getBoundingClientRect().left - row().getBoundingClientRect().left))
    .toBeLessThanOrEqual(1);
});

it("Month Show all keeps station colours beside time-only department rows", async () => {
  const { el } = await mount({ show: "all" });
  await drawn(el, "2026-12-01", "pass").not.toBeNull();
  const day = cell(el, "2026-12-01")!;
  const department = day.querySelector('[data-row="rest"] .segment')!;
  expect(department.getAttribute("title")).toBe("08:00–11:00");
  const station = day.querySelector('[data-row="pass"] .segment')!;
  expect(station.getAttribute("title")).toBe("10:00–02:00");
  expect(station.getAttribute("data-colour")).toBe("red");
});

it("keeps a long station name readable in the phone Month's row order", async () => {
  await page.viewport(390, 900);
  const h = harness();
  const long = "Kitchen for the restaurant and takeaway";
  h.state.stations = STATIONS.map((row) => (row.id === "kitchen" ? { ...row, name: long } : row));
  const { el } = await mount({ show: "stations" }, h);
  await drawn(el, "2026-12-01", "kitchen").not.toBeNull();
  const rows = monthRoot(el)!.querySelector<HTMLElement>('[data-test="rows"]')!;
  expect(text(rows)).toBe(`Top bar: Grill · ${long} · Bottom: Pass`);
  expect(rows.scrollWidth).toBeLessThanOrEqual(rows.clientWidth);
});

it.each(["all", "stations"])(
  "names each station and its hours in the spoken Month for %s",
  async (show) => {
    const { el } = await mount({ show });
    await drawn(el, "2026-12-01", "pass").not.toBeNull();
    await expect
      .element(cell(el, "2026-12-01")!.querySelector<HTMLElement>(".day")!, { timeout: 1000 })
      .toHaveAccessibleName(
        /Prep station Grill: 19:00–01:00.*Prep station Kitchen: 10:00–02:00.*Prep station Pass: 10:00–02:00/,
      );
  },
);

function onlineCalendar(
  el: Calendar,
  failing: () => boolean | Promise<boolean> = () => false,
  sitting = () => "12:15, 13:30",
  sameColour = false,
) {
  el.calendar = {
    views: [
      {
        canWrite: true,
        view: {
          id: "online",
          order: 20,
          labelKey: "booking.paint.online",
          painterOnly: true,
          requiresPermission: "venue.configure",
          create: () => ({ render: () => html`<p data-test="editor">Editor</p>` }),
        },
      },
    ],
    ctx: {
      request: vi.fn(),
      calendarPainter: [
        {
          id: "staffing",
          order: 10,
          labelKey: "staffing",
          readPermission: "venue.view",
          path: () => "/staffing",
        },
        {
          id: "online",
          order: 20,
          labelKey: "booking.paint.online",
          readPermission: "venue.view",
          path: ({ kind, id, departmentId, date }) =>
            "/opening-hours/view/online/" +
            kind +
            "/" +
            id +
            (departmentId ? "/department/" + departmentId : "") +
            (date ? "/date/" + date : ""),
          async show(_, department, days) {
            if (await failing()) throw new Error("hours unavailable");
            const bar = department === "bar";
            return {
              periods: [
                {
                  id: department,
                  name: bar ? "Quiet" : "Busy",
                  colour: bar && !sameColour ? "blue" : "orange",
                },
                { id: department + "early", name: "Standard", colour: "purple" },
                { id: department + "unused", name: "Unused", colour: "red" },
              ],
              ranges: days.map(({ date, weekday }) => {
                const ranges = [];
                if (
                  date === "2026-12-01" ||
                  date === "2026-12-25" ||
                  (date === "2026-12-13" && !bar)
                )
                  ranges.push({
                    periodId: department + "early",
                    startsAt: "10:00",
                    endsAt: "12:00",
                  });
                if (weekday === 2)
                  ranges.push({
                    detail: sitting(),
                    periodId: department,
                    startsAt: "12:00",
                    endsAt: "14:00",
                  });
                return ranges;
              }),
            };
          },
        },
      ],
    },
  };
}

it.each(["month", "week"])(
  "shows painted hours and their key in %s without prep stations",
  async (view) => {
    await page.viewport(1280, 920);
    const { el, calls } = await mount({ show: "online", stations: [] });
    onlineCalendar(el);
    if (view === "week") {
      history.replaceState(null, "", "/opening-hours/view/week/show/online/week/2026-12-08");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    const root = () => el.shadowRoot!.querySelector("opening-hours-" + view)?.shadowRoot;
    const show = () => root()?.querySelector("wt-combobox");
    await expect.poll(() => show()?.value).toBe("show:online");
    expect(show()!.options.map((o) => o.value)).toEqual(["all", "rest", "bar", "show:online"]);
    await expect.poll(() => text(root()?.querySelector(".key"))).toContain("Quiet");
    expect(text(root()?.querySelector(".key"))).toContain("Busy");
    const key = root()!.querySelector(".calendar-key")!;
    expect
      .soft(text(key.querySelector(".closed")?.parentElement))
      .toBe(view === "week" ? "No booking hours" : "Closed");
    expect.soft(key.querySelector(".zone-closed")).toBeNull();
    expect
      .soft(
        Array.from(key.querySelectorAll(".sample[data-colour]"), (mark) =>
          text(mark.parentElement),
        ),
      )
      .toEqual(
        view === "week"
          ? ["Busy", "Quiet"]
          : ["Busy", "Standard (Restaurant)", "Quiet", "Standard (Bar)"],
      );
    expect
      .soft(root()!.querySelectorAll('.track [data-colour="purple"]'))
      .toHaveLength(view === "week" ? 0 : 2);
    expect
      .soft(text(root()?.querySelector('[data-date="2026-12-13"]')))
      .toContain(view === "week" ? "Closed all day" : "Restaurant closed");
    const tuesday = root()!.querySelector('[data-date="2026-12-08"]')!;
    expect.soft(text(tuesday)).toContain("Restaurant: Busy 12:15, 13:30");
    if (view === "week") {
      expect.soft(text(tuesday.querySelector(".period-time"))).toBe("12:15, 13:30");
    } else {
      expect
        .soft(tuesday.querySelector(".segment")?.getAttribute("title"))
        .toBe("Busy 12:15, 13:30");
      expect
        .soft(text(cell(el, "2026-12-01")))
        .toContain("Standard 10:00–12:00, Busy 12:15, 13:30");
    }
    const help = key.querySelector("wt-help-tooltip");
    expect.soft(text(help)).toContain("Guests can book to arrive during these hours.");
    expect.soft(help?.getAttribute("guide-href")).toBe("/help/en/opening-hours#calendar-marks");
    expect(text(root()?.querySelector('[data-date="2026-12-09"]'))).toContain("No booking hours");
    for (const colour of ["orange", "blue"]) {
      expect(root()!.querySelector('.sample[data-colour="' + colour + '"]')).toBeTruthy();
      expect(root()!.querySelectorAll('.track [data-colour="' + colour + '"]')).toHaveLength(
        view === "week" ? 1 : 5,
      );
    }
    expect(root()!.querySelector('.track [data-colour="green"]')).toBeNull();
    expect(readsOf(calls, "service-times?")).toEqual([]);
    await expectNoA11yViolations(el);
  },
);

it.each([
  ["2026-12-01", "season/winter"],
  ["2026-12-14", "special-day/company"],
])("opens the online editor for %s and keeps the selected Calendar view", async (date, target) => {
  const { el } = await mount({ show: "online" });
  onlineCalendar(el);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  const origin = location.pathname;
  cell(el, date)!.querySelector<HTMLElement>(".day")!.click();
  await expect
    .poll(() => location.pathname)
    .toBe("/opening-hours/view/online/" + target + "/date/" + date);
  expect(new URL(location.href).searchParams.get("back")).toBe(origin);
  expect(el.shadowRoot!.querySelector('[data-test="editor"]')).toBeTruthy();
});

it("links a season to online booking only while Show has it selected", async () => {
  const { el } = await mount({ show: "online" });
  onlineCalendar(el);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  const chips = el.shadowRoot!.querySelector("season-chips")!;
  expect(new URL(chips.weekHref("winter")).pathname).toBe(
    "/opening-hours/view/online/season/winter",
  );
  picker(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "all" } }));
  await expect.poll(() => picker(el)?.value).toBe("all");
  expect(new URL(chips.weekHref("winter")).pathname).toContain("/view/season/");
  expect(text(monthRoot(el)?.querySelector(".key"))).not.toContain("Busy");
});

it("offers the booking layer only when its reader is available and recovers after a failed read", async () => {
  const { el, api } = await mount({ show: "online" });
  await drawn(el, "2026-12-01", "rest").not.toBeNull();
  expect(picker(el)!.options.map((o) => o.value)).not.toContain("show:online");
  let failed = true;
  onlineCalendar(el, () => failed);
  await expect.poll(() => alerts(el).length).toBe(1);
  expect(alerts(el).map(text)).toEqual(["Online booking hours could not be loaded."]);
  expect(cell(el, "2026-12-01")).toBeNull();
  expect(monthRoot(el)?.querySelector(".calendar-key")).toBeNull();
  failed = false;
  await userEvent.click(el.shadowRoot!.querySelector("[data-first-read-retry]")!);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  api.rereadWatches();
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  expect(alerts(el)).toEqual([]);
});

it.each(["booking_profiles", "booking_paint_days", "booking_paint_blocks"])(
  "shows a new sitting after another device changes %s while Month stays open",
  async (type) => {
    const live = new LiveData();
    const { el } = await mount({ show: "online" }, harness(live));
    let times = "12:15";
    onlineCalendar(el, undefined, () => times);
    const day = () => text(cell(el, "2026-12-08"));
    await expect.poll(day).toContain("Busy 12:15");
    times = "12:15, 13:30";
    live.invalidate([{ type }]);
    await expect.poll(day).toContain("Busy 12:15, 13:30");
  },
);

it("keeps the same painted day on screen when a background refresh fails", async () => {
  const { el, api } = await mount({ show: "online" });
  let failed = false;
  onlineCalendar(el, () => failed);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  const day = cell(el, "2026-12-01")!;
  expect(day.querySelector('.track [data-colour="orange"]')).toBeTruthy();
  failed = true;
  api.rereadWatches();
  await expect.poll(() => alerts(el).length).toBe(1);
  expect(cell(el, "2026-12-01")).toBe(day);
  expect(day.querySelector('.track [data-colour="orange"]')).toBeTruthy();
});

it("shows loading shapes only until the first booking hours arrive", async () => {
  const { el } = await mount({ show: "online" });
  let release!: (failed: boolean) => void;
  const held = new Promise<boolean>((resolve) => (release = resolve));
  onlineCalendar(el, () => held);
  const shape = () => el.shadowRoot!.querySelector("[data-test=calendar-loading] wt-placeholder");
  await expect.poll(shape).not.toBeNull();
  expect(shape()!.getBoundingClientRect().height).toBeGreaterThan(0);
  release(false);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  expect(shape()).toBeNull();
});

it.each(["month", "week"])(
  "opens Bar from its painted %s row and returns focus to the date",
  async (view) => {
    await page.viewport(390, 844);
    const { el } = await mount({ show: "online", stations: [] });
    onlineCalendar(el);
    if (view === "week") {
      history.replaceState(null, "", "/opening-hours/view/week/show/online/week/2026-12-08");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    const origin = location.href;
    const root = () => el.shadowRoot!.querySelector("opening-hours-" + view)?.shadowRoot;
    const bar = () =>
      root()?.querySelector<HTMLElement>(
        view === "month"
          ? '[data-date="2026-12-08"] [data-row="bar"] .segment'
          : '[data-row="bar"] .block',
      );
    await expect.poll(bar).toBeTruthy();
    await userEvent.click(bar()!);
    await expect.poll(() => location.pathname).toContain("/view/online/");
    expect.soft(location.pathname).toContain("/department/bar/date/2026-12-08");
    history.replaceState(null, "", origin);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(bar).toBeTruthy();
    await expect
      .poll(() => root()?.activeElement?.closest("[data-date]")?.getAttribute("data-date"), {
        timeout: 1000,
      })
      .toBe("2026-12-08");
    if (view === "month") {
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => location.pathname).toContain("/view/online/");
      expect(location.pathname).toContain("/date/2026-12-08");
    }
  },
);

it.each([390, 1280])("opens Bar's empty Week row at %i", async (width) => {
  await page.viewport(width, 844);
  const { el } = await mount({ show: "online", stations: [] });
  onlineCalendar(el);
  history.replaceState(null, "", "/opening-hours/view/week/show/online/week/2026-12-09");
  window.dispatchEvent(new PopStateEvent("popstate"));
  const bar = () =>
    el
      .shadowRoot!.querySelector("opening-hours-week")
      ?.shadowRoot?.querySelector<HTMLElement>(
        (width === 390 ? "" : '[data-date="2026-12-09"] ') + '[data-row="bar"]',
      );
  await expect.poll(bar).toBeTruthy();
  expect(bar()!.querySelector(".block")).toBeNull();
  expect.soft(bar()!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  if (width === 390) await userEvent.click(bar()!.querySelector(".row-name")!);
  else {
    expect(text(bar()!.querySelector(".spoken"))).toContain("9 December");
    expect(getComputedStyle(bar()!).fontSize).toBe("12px");
    const toggle = el.shadowRoot!.querySelector<HTMLElement>("[data-test=select-days]")!;
    await userEvent.click(toggle);
    await expect.poll(() => bar()?.tagName === "DIV" && bar()!.offsetHeight).toBe(44);
    await userEvent.click(toggle);
    bar()!.focus();
    await userEvent.keyboard("{Enter}");
  }
  await expect.poll(() => location.pathname).toContain("/department/bar/date/2026-12-09");
});

it("opens Bar from its name in desktop Month", async () => {
  await page.viewport(1280, 920);
  const { el } = await mount({ show: "online" });
  onlineCalendar(el);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  const bar = cell(el, "2026-12-07")!.querySelector<HTMLElement>('[title="Bar"] .row-name')!;
  await userEvent.click(bar);
  await expect.poll(() => location.pathname).toContain("/view/online/");
  expect(location.pathname).toContain("/department/bar/date/2026-12-07");
});

it("updates online names when the department list arrives after the month", async () => {
  const { el, state, api, hold } = await mount({ show: "online" });
  state.departments = DEPARTMENTS.filter((d) => d.id !== "bar");
  api.rereadWatches();
  await expect
    .poll(() => picker(el)?.options.find((o) => o.value === "bar")?.label)
    .not.toBe("Bar");
  onlineCalendar(el);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Busy");
  expect(text(monthRoot(el)?.querySelector(".key"))).not.toContain("Standard ()");
  const release = hold("month");
  state.departments = DEPARTMENTS.map((d) => (d.id === "bar" ? { ...d, name: "Lounge" } : d));
  api.rereadWatches();
  await expect
    .poll(() => text(monthRoot(el)?.querySelector(".key")))
    .toContain("Standard (Lounge)");
  release();
});

it("names departments when different profiles share a colour", async () => {
  const { el } = await mount({ show: "online" });
  onlineCalendar(el, undefined, undefined, true);
  await expect.poll(() => text(monthRoot(el)?.querySelector(".key"))).toContain("Quiet (Bar)");
});

it("ignores booking hours returned after switching to all departments", async () => {
  const { el } = await mount({ show: "online" });
  let release!: (failed: boolean) => void;
  const held = new Promise<boolean>((resolve) => (release = resolve));
  const read = vi.fn(() => held);
  onlineCalendar(el, read);
  await expect.poll(() => read.mock.calls.length).toBe(2);
  picker(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "all" } }));
  await expect.poll(() => picker(el)?.value).toBe("all");
  release(false);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await el.updateComplete;
  expect(text(monthRoot(el)?.querySelector(".key"))).not.toContain("Busy");
});

it("Week hides the opening hours key while online hours load and after a failed read", async () => {
  await page.viewport(1280, 920);
  const { el } = await mount({ show: "online", stations: [] });
  let release!: (failed: boolean) => void;
  const held = new Promise<boolean>((resolve) => (release = resolve));
  onlineCalendar(el, () => held);
  history.replaceState(null, "", "/opening-hours/view/week/show/online/week/2026-12-08");
  window.dispatchEvent(new PopStateEvent("popstate"));
  const week = () => el.shadowRoot!.querySelector("opening-hours-week")?.shadowRoot;
  const show = () => week()?.querySelector("wt-combobox")?.value;
  await expect.poll(show).toBe("show:online");
  expect.soft(week()!.querySelector(".calendar-key")).toBeNull();
  release(true);
  await expect
    .poll(() => alerts(el).map(text))
    .toEqual(["Online booking hours could not be loaded."]);
  expect(show()).toBe("show:online");
  expect.soft(week()!.querySelector(".calendar-key")).toBeNull();
});

it("stops listening to booking changes when the same month shows Opening hours again", async () => {
  const live = new LiveData();
  const { el } = await mount({ show: "online" }, harness(live));
  onlineCalendar(el);
  const bookings = () =>
    live.interests.map(({ type }) => type).filter((type) => type.startsWith("booking_"));
  await expect.poll(bookings).toContain("booking_profiles");
  picker(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "all" } }));
  await expect.poll(() => picker(el)?.value).toBe("all");
  expect(bookings()).toEqual([]);
});
