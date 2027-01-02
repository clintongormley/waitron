import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { choiceButton, spanOption } from "../testing/dashboard-choices.js";
import { LitElement, html } from "lit";
import { commands, page, userEvent } from "vitest/browser";
import { setLocale, type CalendarViewHost, type DashboardRequest } from "@waitron/dashboard-kit";
import { applyTokens, captureAppLinks, LeaveController, NavigationGuard } from "@waitron/ui";
import { isDashboardPath } from "@waitron/shared";
import type { HolidayFact, LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import type { OpeningHoursYear, SeasonDays } from "../opening-hours-calendar.js";
import type { SpecialDayDetail, SpecialDayInput } from "../special-days.js";
import { OpeningHoursApi } from "./opening-hours-client.js";
import type { SpecialDayPainter } from "./special-day-painter.js";
import { monthModel } from "../testing/opening-hours-month-fixture.js";
import {
  drag,
  frame,
  grid,
  painterModel,
  part,
  settle,
  storedDay,
  summaryOf,
  widePainter,
} from "../testing/special-day-painter-fixture.js";
import "./opening-hours-screen.js";

type Screen = HTMLElementTagNameMap["dashboard-opening-hours-screen"];

const fair = storedDay({
  id: "sd2",
  name: "Fair week",
  dates: [{ date: "2027-04-20", closedAllDay: false }],
});
const labourDay = storedDay({
  id: "sd3",
  name: "Labour Day",
  dates: [{ date: "2025-05-01", closedAllDay: false, holidayName: "Labour Day" }],
});
const holiday = (date: string, name: string): HolidayFact => ({
  id: `h-${date}`,
  date,
  name,
  scope: "national",
  sourceId: "official",
});
function everyDate2026(
  day: (
    date: string,
    over: Partial<OpeningHoursYear["days"][number]>,
  ) => OpeningHoursYear["days"][number],
) {
  const facts: Record<string, Partial<OpeningHoursYear["days"][number]>> = {
    "2026-12-14": { specialDay: { id: "sd1", name: "Christmas dinners" }, tone: "special_day" },
    "2026-05-01": { holidays: [holiday("2026-05-01", "Labour Day")], tone: "public_holiday" },
    "2026-10-20": { holidays: [holiday("2026-10-20", "Harvest day")], tone: "public_holiday" },
    "2026-11-04": { holidays: [holiday("2026-11-04", "Town feast")], tone: "public_holiday" },
  };
  const days: OpeningHoursYear["days"][number][] = [];
  for (let date = "2026-01-01"; date <= "2026-12-31"; date = addDays(date, 1))
    days.push(day(date, facts[date] ?? {}));
  return days;
}
function yearRead(year: number): OpeningHoursYear {
  const day = (date: string, over: Partial<OpeningHoursYear["days"][number]>) => ({
    date,
    seasonId: null,
    specialDay: null,
    holidays: [],
    tone: "standard" as const,
    closed: false,
    ...over,
  });
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 4,
    currentBusinessDay: "2026-12-14",
    pending: null,
    year,
    timeZone: "Europe/Madrid",
    today: "2026-12-14",
    seasons: [],
    days: year === 2026 ? everyDate2026(day) : [],
    publicHolidaysAvailable: true,
    holidayCoverage: [],
    area: { addressKey: "a", readiness: "ready", options: [], required: false, chosen: null },
  };
}

interface Recorded {
  writes: unknown[][];
  months: string[];
  yearFailure?: boolean;
  monthError?: string;
  /** Months whose read fails. */
  failing: string[];
  /** Months whose read never answers: this file's year read and its December disagree on 14
   *  December, so a Year date's box is held to what the year read says. */
  holding?: string[];
}
function request(recorded: Recorded): DashboardRequest {
  const days: Record<string, SpecialDayDetail> = {
    sd1: storedDay(),
    sd2: fair,
    sd3: labourDay,
    company: storedDay({ id: "company", name: "Company dinners" }),
  };
  return (async (path: string, method: string, body: unknown) => {
    if (method !== "GET") {
      recorded.writes.push([path, method, body]);
      if (method === "DELETE") return undefined;
      const input = body as SpecialDayInput;
      return {
        id: method === "POST" ? "sd-new" : decodeURIComponent(path.split("/").pop()!),
        name: input.name,
        repeatsYearly: input.repeatsYearly,
        dates: [...input.dates],
        paint: [],
        zonePaint: [],
      } satisfies SpecialDayDetail;
    }
    if (path === "/management-api/stations") return [];
    const year = /\/opening-hours\/year\?year=(\d+)$/.exec(path);
    if (year && recorded.yearFailure) throw { code: "server.internal" };
    if (year) return yearRead(Number(year[1]));
    const month = /\/opening-hours\/month\?month=([\d-]+)$/.exec(path);
    if (month) {
      recorded.months.push(month[1]!);
      if (recorded.failing.includes(month[1]!))
        throw { code: recorded.monthError ?? "connection.failed" };
      if (recorded.holding?.includes(month[1]!)) return new Promise(() => {});
      // The fixture's December 2026, moved to the month asked for.
      const model = JSON.parse(JSON.stringify(monthModel()).replaceAll("2026-12", month[1]!));
      if (month[1] === "2026-10")
        model.days.find(({ date }: { date: LocalDate }) => date === "2026-10-20").holidays = [
          holiday("2026-10-20", "Harvest day"),
        ];
      return model;
    }
    if (path.endsWith("/special-days")) return Object.values(days).map(summaryOf);
    const day = /\/special-days\/([^/?]+)(?:\?date=202[67]-12-14)?$/.exec(path);
    if (day) {
      const found = days[decodeURIComponent(day[1]!)];
      if (day[1] === "denied") throw { code: "authorization.not_permitted" };
      if (!found) throw { code: "special_day.not_found" };
      return structuredClone(found);
    }
    if (path.includes("/opening-hours/season-days?"))
      return {
        days: new URL(path, "http://x").searchParams
          .get("dates")!
          .split(",")
          .map((date) => ({ date, seasonId: "winter", dayCutover: "06:00", departments: [] })),
      } satisfies SeasonDays;
    if (path.endsWith("/menu-periods/painted-in"))
      return [
        { periodId: "p1", seasons: [], specialDays: [{ id: "sd1", name: "Christmas dinners" }] },
      ];
    return painterModel();
  }) as DashboardRequest;
}

const hosts: HTMLElement[] = [];
const originalUrl = location.href;
beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
});
afterEach(() => commands.parkPointer());
afterEach(() => commands.parkTouch());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const host of hosts.splice(0)) host.remove();
  history.replaceState(null, "", originalUrl);
});

async function mount(
  address: string,
  readOnly = false,
  failing: string[] = [],
  holding: string[] = [],
  calendar?: Screen["calendar"],
) {
  history.replaceState(null, "", address);
  const recorded: Recorded = { writes: [], months: [], failing, holding };
  const el = document.createElement("dashboard-opening-hours-screen") as Screen;
  el.api = new OpeningHoursApi(request(recorded));
  el.readOnly = readOnly;
  el.calendar = calendar;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  if (!calendar) await expect.poll(() => drawnView(el)).toBeDefined();
  await el.updateComplete;
  return { el, recorded, ...recorded };
}
function pushedPaths() {
  const pushed = vi.spyOn(history, "pushState");
  return () => pushed.mock.calls.map((call) => new URL(String(call[2]), location.href).pathname);
}
const painterOf = (el: Screen) =>
  el.shadowRoot!.querySelector<SpecialDayPainter>("special-day-painter");
async function shownPainter(el: Screen) {
  await expect.poll(() => painterOf(el)?.shadowRoot?.querySelector("painter-frame")).toBeTruthy();
  const painter = painterOf(el)!;
  await expect.poll(() => painter.shadowRoot!.querySelector("[data-test=loading]")).toBeNull();
  await settle(painter);
  return painter;
}
const nameOf = (painter: SpecialDayPainter) =>
  painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")
    ?.value;
const chips = (painter: SpecialDayPainter) =>
  [...painter.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=date-chip]")].flatMap((chip) =>
    chip.dataset.dates!.split(" "),
  );
async function cancel(painter: SpecialDayPainter) {
  frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
  await settle(painter);
}
/** Which Opening hours view is drawn, known by its own heading. */
const drawnView = (el: Screen) =>
  el.shadowRoot!.querySelector("opening-hours-year")?.shadowRoot?.querySelector("[data-test=year]")
    ? "year"
    : el
          .shadowRoot!.querySelector("opening-hours-month")
          ?.shadowRoot?.querySelector("[data-test=month]")
      ? "month"
      : undefined;

describe("the special-day painter's address", () => {
  it("opens the third editor on the same special day and keeps the original return link", async () => {
    const { el } = await mount(
      "/opening-hours/view/special-day/special-day/sd1/occurrence/2027-12-14/month/2026-11?back=/periods",
      true,
      [],
      [],
      {
        ctx: {
          request: request({ writes: [], months: [], failing: [] }),
          calendarPainter: ["staffing", "online"].map((id, order) => ({
            order,
            id,
            labelKey: id,
            readPermission: "venue.view",
            path: ({ kind, id: day, month, departmentId, date }) =>
              `/opening-hours/view/${id}/month/${month}/${kind}/${day}/department/${departmentId}/date/${date}`,
          })),
        },
        views: [
          {
            canWrite: false,
            view: {
              id: "online",
              order: 10,
              labelKey: "online",
              requiresPermission: "venue.configure",
              create: (_, host) => ({
                render: () =>
                  html`<button
                    data-test="online"
                    @click=${() => host.open("special-day", { "special-day": "sd1", department: "d2", date: "2027-12-14" }, { replace: true })}
                  >
                    Opening hours
                  </button>`,
              }),
            },
          },
        ],
      },
    );
    const painter = await shownPainter(el);
    painter.model = {
      ...painter.model,
      departments: painter.model.departments.map((d) => ({ ...d, active: true })),
    };
    await painter.updateComplete;
    painter
      .shadowRoot!.querySelector('[name="department"]')!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "d2" } }));
    await painter.updateComplete;
    expect(painter.departmentId).toBe("d2");
    const picker = painter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      'wt-segmented-control[name="calendarView"]',
    )!;
    await picker.updateComplete;
    const buttons = picker.shadowRoot!.querySelectorAll<HTMLButtonElement>("button");
    expect([...buttons].map((button) => button.value)).toEqual(["hours", "staffing", "online"]);
    await userEvent.click(buttons[2]!);
    await expect
      .poll(() => location.pathname + location.search)
      .toBe(
        "/opening-hours/view/online/month/2026-11/special-day/sd1/department/d2/date/2027-12-14?back=%2Fperiods",
      );
    await expect.poll(() => el.shadowRoot!.querySelector('[data-test="online"]')).toBeTruthy();
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="online"]')!.click();
    const returned = await shownPainter(el);
    expect.soft(returned.occurrence).toBe("2027-12-14");
    expect.soft(returned.departmentId).toBe("d2");
    expect(location.pathname).toContain("/department/d2");
  });

  it.each([true, false])(
    "switches a saved special day to Staffing and keeps its return address (linked %s)",
    async (linked) => {
      const base = "/opening-hours/view/special-day/special-day/sd1";
      const address = linked ? `${base}/month/2026-11?back=/periods` : base;
      const { el } = await mount(address, true, [], [], {
        ctx: {
          request: request({ writes: [], months: [], failing: [] }),
          calendarPainter: [
            {
              id: "staffing",
              order: 10,
              labelKey: "staffing",
              readPermission: "venue.view",
              path: ({ kind, id, month }) =>
                `/opening-hours/view/staffing/month/${month}/painter/${kind}/${kind}/${id}`,
            },
          ],
        },
        views: [
          {
            canWrite: false,
            view: {
              id: "staffing",
              order: 10,
              labelKey: "staffing",
              requiresPermission: "schedule.manage",
              create: () => ({ render: () => html`<p data-test="staffing-view">Staffing</p>` }),
            },
          },
        ],
      });
      const painter = await shownPainter(el);
      const guard = new NavigationGuard(window, {
        isDirty: () => false,
        request: async () => "proceeded",
      });
      onTestFinished(() => guard.dispose());
      const position = guard.position;
      const picker = painter.shadowRoot!.querySelector<
        HTMLElementTagNameMap["wt-segmented-control"]
      >('wt-segmented-control[name="calendarView"]')!;
      await picker.updateComplete;
      await userEvent.click(
        picker.shadowRoot!.querySelector<HTMLElement>('button[aria-checked="false"]')!,
      );
      await expect
        .poll(() => new URL(location.href).searchParams.get("back"))
        .toBe(linked ? "/periods" : "/opening-hours/view/year");
      const month = linked ? "2026-11" : "2026-12";
      expect(location.pathname).toBe(
        `/opening-hours/view/staffing/month/${month}/painter/special-day/special-day/sd1`,
      );
      expect(guard.position).toEqual(position);
      await expect
        .poll(() => el.shadowRoot!.querySelector('[data-test="staffing-view"]'))
        .toBeTruthy();
    },
  );

  it("replaces a Staffing close and opens the stored Opening hours day through an unguarded host", async () => {
    let host: CalendarViewHost | undefined;
    const address =
      "/opening-hours/view/staffing/month/2026-12/painter/special-day/special-day/sd1";
    const { el } = await mount(address, true, [], [], {
      ctx: { request: request({ writes: [], months: [], failing: [], holding: [] }) },
      views: [
        {
          canWrite: false,
          view: {
            id: "staffing",
            order: 10,
            labelKey: "staffing",
            requiresPermission: "schedule.manage",
            create(_ctx, viewHost) {
              host = viewHost;
              return { render: () => html`<p>Staffing</p>` };
            },
          },
        },
      ],
    });
    await expect.poll(() => host).toBeDefined();
    const pushed = vi.spyOn(history, "pushState");
    const replaced = vi.spyOn(history, "replaceState");
    const month = "/opening-hours/view/staffing/month/2026-12";
    const switchTo = "/opening-hours/view/special-day/special-day/sd1/month/2026-12";
    host!.open("staffing", { month: "2026-12" }, { replace: true });
    await expect.poll(() => location.pathname).toBe(month);
    host!.open("special-day", { "special-day": "sd1" }, { replace: true });
    const painter = await shownPainter(el);
    expect(painter.specialDayId).toBe("sd1");
    expect(painter.readOnly).toBe(true);
    expect(location.pathname).toBe(switchTo);
    expect(pushed).not.toHaveBeenCalled();
    expect(
      replaced.mock.calls.map((call) => new URL(String(call[2]), location.href).pathname),
    ).toEqual([month, switchTo]);
    frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/month/month/2026-12");
  });

  it("opens a stored special day over the Year on a direct load, fed the screen's model and api, and closes to the Year", async () => {
    const { el, writes } = await mount("/opening-hours/view/special-day/special-day/sd1");
    const painter = await shownPainter(el);
    expect(painter.open).toBe(true);
    expect(painter.specialDayId).toBe("sd1");
    expect(painter.api).toBe(el.api);
    expect(painter.model.departments.map(({ id }) => id)).toEqual(["d1", "d2"]);
    expect(painter.readOnly).toBe(false);
    expect(nameOf(painter)).toBe("Christmas dinners");
    expect(drawnView(el)).toBe("year");
    await cancel(painter);
    await expect.poll(() => location.pathname).toBe("/opening-hours/view/year");
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("opening-hours-year")).not.toBeNull();
    expect(writes).toEqual([]);
  });

  it("opens a new empty special day when the address names none", async () => {
    const { el } = await mount("/opening-hours/view/special-day");
    const painter = await shownPainter(el);
    expect([painter.specialDayId, painter.date]).toEqual([null, null]);
    expect(nameOf(painter)).toBe("");
    expect(chips(painter)).toEqual([]);
  });

  it("opens a new special day on the address's date, pre-filled from that month's read when it is a public holiday", async () => {
    const { el, months } = await mount("/opening-hours/view/special-day/date/2027-01-08");
    const painter = await shownPainter(el);
    expect([painter.specialDayId, painter.date]).toEqual([null, "2027-01-08"]);
    expect(months).toEqual(["2027-01"]);
    expect(nameOf(painter)).toBe("Immaculate Conception");
    expect(chips(painter)).toEqual(["2027-01-08"]);
    await cancel(painter);
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(location.pathname).toBe("/opening-hours/view/year");
  });

  it("pre-fills a public holiday in the year it already reads without reading its month", async () => {
    const { el, months } = await mount("/opening-hours/view/special-day/date/2026-11-04");
    const painter = await shownPainter(el);
    expect(nameOf(painter)).toBe("Town feast");
    expect(months).toEqual([]);
  });

  it("opens a new special day unfilled when its month cannot be read", async () => {
    const { el, months } = await mount("/opening-hours/view/special-day/date/2027-01-08", false, [
      "2027-01",
    ]);
    const painter = await shownPainter(el);
    expect(months).toContain("2027-01");
    expect(nameOf(painter)).toBe("");
    expect(chips(painter)).toEqual(["2027-01-08"]);
  });

  it("Back to a public holiday's address over the Month pre-fills it from the month already read", async () => {
    const { el, months } = await mount("/opening-hours/view/month/month/2026-12");
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-month")?.model?.month)
      .toBe("2026-12");
    history.pushState(null, "", "/opening-hours/view/special-day/special-day/sd1");
    window.dispatchEvent(new PopStateEvent("popstate"));
    const painter = await shownPainter(el);
    expect(nameOf(painter)).toBe("Christmas dinners");
    history.replaceState(null, "", "/opening-hours/view/special-day/date/2026-12-08");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => nameOf(painter)).toBe("Immaculate Conception");
    expect(chips(painter)).toEqual(["2026-12-08"]);
    expect(months).toEqual(["2026-12"]);
  });

  it("opens a stored special day with the address's date added to its draft, saving nothing", async () => {
    const { el, writes } = await mount(
      "/opening-hours/view/special-day/special-day/sd1/date/2026-12-20",
    );
    const painter = await shownPainter(el);
    expect([painter.specialDayId, painter.addDate]).toEqual(["sd1", "2026-12-20"]);
    await expect
      .poll(() => chips(painter))
      .toEqual(["2026-12-14", "2026-12-15", "2026-12-20", "2026-12-25"]);
    expect(writes).toEqual([]);
  });

  it("opens a stored special day at once when the date to add is in a month it has not read", async () => {
    const { el } = await mount("/opening-hours/view/special-day/special-day/sd1/date/2027-01-08");
    const painter = await shownPainter(el);
    await expect
      .poll(() => chips(painter))
      .toEqual(["2026-12-14", "2026-12-15", "2026-12-25", "2027-01-08"]);
  });

  it("Back and Forward between two special days' addresses reseed the painter with the other day", async () => {
    const { el } = await mount("/opening-hours/view/special-day/special-day/sd1");
    const painter = await shownPainter(el);
    expect(nameOf(painter)).toBe("Christmas dinners");
    history.replaceState(null, "", "/opening-hours/view/special-day/special-day/sd2");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => nameOf(painter)).toBe("Fair week");
    expect(chips(painter)).toEqual(["2027-04-20"]);
    history.replaceState(null, "", "/opening-hours/view/special-day/special-day/sd1");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => nameOf(painter)).toBe("Christmas dinners");
    expect(painterOf(el)).toBe(painter);
  });

  it("gives a viewer a read-only painter", async () => {
    const { el } = await mount("/opening-hours/view/special-day/special-day/sd1", true);
    expect((await shownPainter(el)).readOnly).toBe(true);
  });

  it.each([
    ["/opening-hours/view/date/date/2026-12-14", "/opening-hours/view/month/month/2026-12"],
    ["/opening-hours/view/date", "/opening-hours/view/month"],
  ])("replaces an old date address %s with the Month view of its date", async (from, to) => {
    const { el } = await mount(from);
    await expect.poll(() => location.pathname).toBe(to);
    await expect.poll(() => el.shadowRoot!.querySelector("opening-hours-month")).not.toBeNull();
    expect(drawnView(el)).toBe("month");
  });
});

class GuardedApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly recorded: Recorded = { writes: [], months: [], failing: [] };
  readonly api = new OpeningHoursApi(request(this.recorded));
  private releaseLinks?: () => void;
  override connectedCallback() {
    super.connectedCallback();
    this.releaseLinks = captureAppLinks(this, isDashboardPath);
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    this.releaseLinks?.();
  }
  override render() {
    return html`<dashboard-opening-hours-screen .api=${this.api}></dashboard-opening-hours-screen
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("special-day-guarded-test-app", GuardedApp);

describe("Back and Forward under the app's leave guard", () => {
  const at = (date: string) => `/opening-hours/view/special-day/special-day/sd1/date/${date}`;
  async function choose(app: GuardedApp, decision: "keep" | "discard") {
    await app.updateComplete;
    const question =
      app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await expect.poll(() => question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
    await expect.poll(() => question.open).toBe(false);
  }

  it("to the same day with another date to add asks first: Keep stays, Discard opens it with that date alone, and Save sends that date", async () => {
    history.replaceState(null, "", "/before");
    let app: GuardedApp | undefined;
    const guard = new NavigationGuard(window, {
      isDirty: () => app?.leave.coordinator.isDirty() ?? false,
      request: (proceed, signal) =>
        app!.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
    });
    try {
      await guard.write(at("2026-12-16"));
      await guard.write(at("2026-12-20"));
      app = document.createElement("special-day-guarded-test-app") as GuardedApp;
      applyTokens(app);
      hosts.push(app);
      document.body.append(app);
      await app.updateComplete;
      const el = app.shadowRoot!.querySelector("dashboard-opening-hours-screen")!;
      const painter = await shownPainter(el);
      await expect
        .poll(() => chips(painter))
        .toEqual(["2026-12-14", "2026-12-15", "2026-12-20", "2026-12-25"]);
      history.back();
      await choose(app, "keep");
      await expect.poll(() => location.pathname).toBe(at("2026-12-20"));
      expect(painter.addDate).toBe("2026-12-20");
      expect(chips(painter)).toEqual(["2026-12-14", "2026-12-15", "2026-12-20", "2026-12-25"]);
      history.back();
      await choose(app, "discard");
      await expect.poll(() => location.pathname).toBe(at("2026-12-16"));
      await expect.poll(() => painter.addDate).toBe("2026-12-16");
      await expect
        .poll(() => chips(painter))
        .toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-25"]);
      frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
      await expect.poll(() => app!.recorded.writes.length).toBe(1);
      const [path, method, body] = app.recorded.writes[0]!;
      expect([path, method]).toEqual(["/management-api/venue-service/special-days/sd1", "PUT"]);
      expect((body as SpecialDayInput).dates.map(({ date }) => date)).toEqual([
        "2026-12-14",
        "2026-12-15",
        "2026-12-16",
        "2026-12-25",
      ]);
    } finally {
      guard.dispose();
    }
  });
});

describe("Select days", () => {
  const action = (el: Screen, name: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${name}"]`);
  const toggle = (el: Screen) => action(el, "select-days")!;
  const tick = (el: Screen, span: string, date: LocalDate) =>
    el
      .shadowRoot!.querySelector(`opening-hours-${span}`)
      ?.shadowRoot?.querySelector<HTMLInputElement>(`[data-date="${date}"] input[type=checkbox]`);
  async function choose(el: Screen, span: string, date: LocalDate) {
    await expect.poll(() => tick(el, span, date)).toBeTruthy();
    const checkbox = tick(el, span, date)!;
    await userEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
  }
  async function span(el: Screen, name: string) {
    await userEvent.click(spanOption(el, name));
  }

  it("fills Select days in the text colour with a decorative tick while it is on", async () => {
    const { el } = await mount("/opening-hours/view/year");
    el.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
    el.style.setProperty("--wt-color-surface", "rgb(247, 248, 249)");
    expect(toggle(el).getAttribute("aria-pressed")).toBe("false");
    expect(toggle(el).querySelector(".toggle-pill-tick")).toBeNull();
    expect(getComputedStyle(toggle(el)).backgroundColor).toBe("rgb(247, 248, 249)");
    await userEvent.click(toggle(el));
    expect(el.shadowRoot!.querySelector(".selection-hint")?.textContent).toBe(
      "The ticks stay while you move between Year, Month and Week.",
    );
    const on = getComputedStyle(toggle(el));
    expect(toggle(el).getAttribute("aria-pressed")).toBe("true");
    expect(on.backgroundColor).toBe("rgb(4, 5, 6)");
    expect(on.borderTopColor).toBe("rgb(4, 5, 6)");
    expect(on.color).toBe("rgb(247, 248, 249)");
    const tick = toggle(el).querySelector(".toggle-pill-tick")!;
    expect(tick.getAttribute("aria-hidden")).toBe("true");
    expect(toggle(el).textContent!.trim()).toBe("Selecting days");
  });

  it.each(["light", "dark"] as const)(
    "draws the Select days tick in the button's word colour in the %s theme",
    async (theme) => {
      const { el } = await mount("/opening-hours/view/year");
      el.setAttribute("data-theme", theme);
      await userEvent.click(toggle(el));
      const on = getComputedStyle(toggle(el));
      expect(on.color).not.toBe(on.backgroundColor);
      const tick = toggle(el).querySelector<SVGSVGElement>(".toggle-pill-tick")!;
      const stroke = getComputedStyle(tick.querySelector("path")!).stroke;
      expect(stroke).toBe(on.color);
      expect(stroke).not.toBe(on.backgroundColor);
    },
  );

  it("draws the Select days tick about as heavy as its bold words", async () => {
    const { el } = await mount("/opening-hours/view/year");
    await userEvent.click(toggle(el));
    const tick = toggle(el).querySelector<SVGSVGElement>("svg.toggle-pill-tick")!;
    expect(tick).not.toBeNull();
    const box = tick.getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(14);
    expect(box.height).toBeGreaterThanOrEqual(14);
    const line = getComputedStyle(tick.querySelector("path")!);
    expect(Number.parseFloat(line.strokeWidth)).toBeGreaterThanOrEqual(2);
    expect(line.fill).toBe("none");
  });

  it("keeps Clear before Done and Make a special day in the Spanish phone layout", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    onTestFinished(() => setLocale("en"));
    await page.viewport(390, 800);
    setLocale("es");
    const { el } = await mount("/opening-hours/view/year");
    await userEvent.click(toggle(el));
    await choose(el, "year", "2026-12-14");
    await document.fonts.ready;
    await expect
      .poll(() => {
        const clear = action(el, "clear-selection")!.getBoundingClientRect();
        const done = action(el, "done-selection")!.getBoundingClientRect();
        const open = action(el, "open-selection")!.getBoundingClientRect();
        return clear.bottom < done.top && done.bottom < open.top;
      })
      .toBe(true);
  });

  it("keeps a run and separate ticks across views and years and opens those exact dates", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 800);
    const { el, writes, months } = await mount("/opening-hours/view/year");
    expect(toggle(el)?.textContent?.trim()).toBe("Select days");
    await userEvent.click(toggle(el));
    await choose(el, "year", "2026-10-20");
    await span(el, "month");
    await expect.poll(() => tick(el, "month", "2026-12-14")).toBeTruthy();
    const run = ["2026-12-16", "2026-12-17", "2026-12-18"];
    await commands.mouseDrag(run.map((date) => `opening-hours-month [data-date="${date}"] label`));
    await span(el, "week");
    await expect.poll(() => tick(el, "week", "2026-12-14")).toBeTruthy();
    const week = el.shadowRoot!.querySelector("opening-hours-week")!;
    expect(week.narrow).toBe(true);
    await commands.touchGesture({
      at: 'opening-hours-week [data-test="day-card"]',
      moveBy: { x: -150, y: 0 },
    });
    await expect.poll(() => week.date).toBe("2026-12-15");
    await choose(el, "week", "2026-12-15");
    expect(action(el, "selection-bar")?.textContent?.replace(/\s/g, " ")).toContain(
      "15–18 Dec 2026",
    );
    await span(el, "year");
    const year = el.shadowRoot!.querySelector("opening-hours-year")!;
    await userEvent.click(year.shadowRoot!.querySelector<HTMLElement>("[data-step=next]")!);
    await expect.poll(() => year.model?.year).toBe(2027);
    expect(el.shadowRoot!.querySelector("calendar-day-box")).toBeNull();
    await userEvent.click(action(el, "open-selection")!);
    const painter = await shownPainter(el);
    expect(chips(painter)).toEqual(["2026-10-20", "2026-12-15", ...run]);
    expect(months).toContain("2026-10");
    expect(nameOf(painter)).toBe("Harvest day");
    expect(writes).toEqual([]);
    await cancel(painter);
    await expect.poll(() => action(el, "selection-bar")?.textContent).toContain("5 days selected");
  });

  it("drags a run on the desktop Week, skips day details, and removes one tick", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 800);
    const { el } = await mount("/opening-hours/view/month");
    await span(el, "week");
    await userEvent.click(toggle(el));
    const run = ["2026-12-14", "2026-12-15", "2026-12-16"];
    await expect.poll(() => tick(el, "week", run[0]!)).toBeTruthy();
    const week = el.shadowRoot!.querySelector("opening-hours-week")!;
    expect(tick(el, "week", run[0]!)?.getAttribute("aria-label")).toContain(
      "Today, Company dinners",
    );
    await commands.mouseDrag(run.map((date) => `opening-hours-week label[data-date="${date}"]`));
    expect(run.map((date) => tick(el, "week", date)?.checked)).toEqual([true, true, true]);
    const bar = week.shadowRoot!.querySelector<HTMLElement>(".block")!;
    await userEvent.click(bar);
    expect(el.shadowRoot!.querySelector("calendar-day-box")).toBeNull();
    await userEvent.click(tick(el, "week", run[1]!)!);
    expect(action(el, "selection-bar")?.textContent).toContain("2 days selected");
    await userEvent.click(action(el, "open-selection")!);
    expect(chips(await shownPainter(el))).toEqual(["2026-12-14", "2026-12-16"]);
  });

  it("opens the stored special day for one tick and clears ticks on Save", async () => {
    const { el, writes } = await mount("/opening-hours/view/year");
    expect(toggle(el)).toBeTruthy();
    await userEvent.click(toggle(el));
    await choose(el, "year", "2026-12-14");
    expect(action(el, "selection-bar")?.textContent).toContain("1 day selected");
    expect(tick(el, "year", "2026-12-14")?.closest("label")?.title).toBe("Christmas dinners");
    await userEvent.click(action(el, "open-selection")!);
    const painter = await shownPainter(el);
    expect(location.pathname).toContain("/special-day/special-day/sd1/occurrence/2026-12-14");
    painter.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Staff dinner" },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(painter);
    frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(writes[0]?.slice(0, 2)).toEqual([
      "/management-api/venue-service/special-days/sd1",
      "PUT",
    ]);
    expect(action(el, "selection-bar")).toBeNull();
    expect(tick(el, "year", "2026-12-14")?.checked).toBe(false);
  });

  it.each(["Done", "recover", "year failed", "mixed"])(
    "retries one offscreen date after a failed lookup then %s",
    async (finish) => {
      const { el, months, failing, writes, recorded } = await mount(
        "/opening-hours/view/year",
        false,
        ["2027-01"],
      );
      await userEvent.click(toggle(el));
      const year = el.shadowRoot!.querySelector("opening-hours-year")!;
      const step = (which: string) =>
        userEvent.click(year.shadowRoot!.querySelector<HTMLElement>(`[data-step="${which}"]`)!);
      await step("next");
      await choose(el, "year", "2027-01-05");
      await step("previous");
      await expect.poll(() => year.model?.year).toBe(2026);

      if (finish === "year failed" || finish === "mixed") {
        recorded.yearFailure = true;
        if (finish === "year failed") recorded.monthError = "server.internal";
        el.api.rereadWatches();
        await expect
          .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent)
          .toContain("Opening hours could not be loaded.");
      }
      year.scrollIntoView({ block: "end" });
      await userEvent.click(action(el, "open-selection")!);
      const panel = () => el.shadowRoot!.querySelector("[data-first-read-failed]");
      const retry = () => panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!;
      if (finish === "year failed" || finish === "mixed") {
        await expect
          .poll(() => panel()?.textContent)
          .toContain("Could not check the selected date.");
        expect(panel()?.textContent).toContain("Opening hours could not be loaded.");
        if (finish === "mixed") expect(panel()?.textContent).toContain("Can't reach the box.");
        recorded.yearFailure = false;
        failing.length = 0;
        await userEvent.click(retry());
        expect(chips(await shownPainter(el))).toEqual(["2027-01-05"]);
        expect(writes).toEqual([]);
        return;
      }
      await expect.poll(() => panel()?.textContent).toContain("Can't reach the box.");
      expect(panel()?.textContent).toContain("Could not check the selected date.");
      if (finish === "Done") {
        expect(panel()!.getBoundingClientRect().bottom).toBeGreaterThan(0);
      }
      const firstRetry = retry();
      await userEvent.click(retry());
      await expect.poll(() => months.filter((month) => month === "2027-01")).toHaveLength(2);
      await el.updateComplete;
      expect(retry()).toBe(firstRetry);
      expect(el.shadowRoot!.activeElement).toBe(retry());
      expect(painterOf(el)).toBeNull();
      if (finish === "Done") {
        await userEvent.click(action(el, "done-selection")!);
      } else {
        el.api.rereadWatches();
        await expect.poll(() => panel()?.textContent).not.toContain("Can't reach the box.");
        expect(panel()?.textContent).toContain("Could not check the selected date.");
        failing.length = 0;
        await userEvent.click(retry());
        expect(chips(await shownPainter(el))).toEqual(["2027-01-05"]);
      }
      expect(panel()).toBeNull();
      expect(writes).toEqual([]);
    },
  );

  it("Clear stays in selection mode and Done and the toolbar toggle discard the ticks", async () => {
    const { el } = await mount("/opening-hours/view/year");
    expect(toggle(el)).toBeTruthy();
    await userEvent.click(toggle(el));
    await choose(el, "year", "2026-12-14");
    await userEvent.click(action(el, "clear-selection")!);
    expect(el.shadowRoot!.activeElement).toBe(toggle(el));
    expect(tick(el, "year", "2026-12-14")?.checked).toBe(false);
    tick(el, "year", "2026-12-14")!.scrollIntoView({ block: "center" });
    await commands.mouseDrag(
      ["2026-12-14", "2026-12-16"].map((date) => `opening-hours-year [data-date="${date}"] label`),
    );
    await userEvent.click(action(el, "done-selection")!);
    expect(el.shadowRoot!.activeElement).toBe(toggle(el));
    expect(tick(el, "year", "2026-12-14")).toBeNull();
    const year = el.shadowRoot!.querySelector("opening-hours-year")!;
    expect(year.shadowRoot!.querySelector("[data-test=selection-bar]")).toBeNull();
    await userEvent.click(toggle(el));
    await choose(el, "year", "2026-12-14");
    await userEvent.click(toggle(el));
    await userEvent.click(toggle(el));
    expect(tick(el, "year", "2026-12-14")?.checked).toBe(false);
  });
});

describe("a run picked on the Year", () => {
  const daySel = (date: LocalDate) => `opening-hours-year td[data-date="${date}"] button`;
  const yearOf = (el: Screen) => el.shadowRoot!.querySelector("opening-hours-year")!;
  const dayButton = (el: Screen, date: LocalDate) =>
    yearOf(el).shadowRoot!.querySelector<HTMLButtonElement>(`td[data-date="${date}"] button`)!;
  async function yearShown(address = "/opening-hours/view/year") {
    const mounted = await mount(address);
    await expect.poll(() => yearOf(mounted.el)?.model?.year).toBe(2026);
    await yearOf(mounted.el).updateComplete;
    return mounted;
  }
  const run = ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"];
  /** The real mouse presses where the dates are drawn, so they are scrolled into view first. */
  async function drag(el: Screen, dates: LocalDate[]) {
    dayButton(el, dates[0]!).scrollIntoView({ block: "center" });
    await commands.mouseDrag(dates.map(daySel));
  }

  /** Whether a day box was drawn at all, and whether one was still drawn as the painter was. */
  function watchBox(el: Screen) {
    const seen = { box: false, boxBesidePainter: false };
    const observer = new MutationObserver(() => {
      const root = el.shadowRoot!;
      if (root.querySelector("calendar-day-box")) seen.box = true;
      if (root.querySelector("special-day-painter") && root.querySelector("calendar-day-box"))
        seen.boxBesidePainter = true;
    });
    observer.observe(el.shadowRoot!, { childList: true, subtree: true });
    return { seen, stop: () => observer.disconnect() };
  }

  it("a double-click on a run in the Year opens a new day holding it", async () => {
    const { el, writes } = await yearShown();
    await drag(el, run);
    const watched = watchBox(el);
    await userEvent.dblClick(dayButton(el, "2026-10-22"));
    const painter = await shownPainter(el);
    watched.stop();
    expect(watched.seen).toEqual({ box: true, boxBesidePainter: false });
    expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-10-20/to/2026-10-23");
    expect([painter.specialDayId, painter.date, painter.lastDate]).toEqual([
      null,
      "2026-10-20",
      "2026-10-23",
    ]);
    expect(chips(painter)).toEqual(run);
    expect(nameOf(painter)).toBe("Harvest day");
    await expect.poll(() => el.shadowRoot!.querySelector("calendar-day-box")).toBeNull();
    expect(writes).toEqual([]);
  });

  it("a multi-date open on a stored date starts a new draft holding the whole selection", async () => {
    const { el, writes } = await yearShown();
    await drag(el, ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"]);
    await userEvent.dblClick(dayButton(el, "2026-12-14"));
    const painter = await shownPainter(el);
    expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-12-12/to/2026-12-15");
    expect(painter.specialDayId).toBeNull();
    expect(chips(painter)).toEqual(["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"]);
    expect(nameOf(painter)).toBe("");
    await expect.poll(() => el.shadowRoot!.querySelector("calendar-day-box")).toBeNull();
    expect(writes).toEqual([]);
  });

  it("the selected dates survive the action bar address and Back then Forward", async () => {
    const { el, writes } = await yearShown();
    await drag(el, run);
    const modifier = /Mac|iPad|iPhone/.test(navigator.platform) ? "Meta" : "Control";
    await userEvent.keyboard(`{${modifier}>}`);
    await userEvent.click(dayButton(el, "2026-10-27"));
    await userEvent.keyboard(`{/${modifier}}`);
    await yearOf(el).updateComplete;
    await userEvent.click(
      yearOf(el).shadowRoot!.querySelector<HTMLElement>('[data-test="open-selection"]')!,
    );
    let painter = await shownPainter(el);
    const address =
      "/opening-hours/view/special-day/dates/2026-10-20%2C2026-10-21%2C2026-10-22%2C2026-10-23%2C2026-10-27";
    expect(location.pathname).toBe(address);
    expect(chips(painter)).toEqual([
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-27",
    ]);
    history.back();
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(drawnView(el)).toBe("year");
    history.forward();
    await expect.poll(() => location.pathname).toBe(address);
    painter = await shownPainter(el);
    expect(chips(painter)).toEqual([
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-27",
    ]);
    expect(writes).toEqual([]);
  });

  it.each([
    {
      label: "sorts and deduplicates",
      dates: "2026-10-23,2026-10-20,2026-10-23",
      expected: ["2026-10-20", "2026-10-23"],
    },
    { label: "rejects a malformed member", dates: "2026-10-20,invalid", expected: [] },
    {
      label: "rejects too many dates",
      dates: Array.from({ length: 367 }, (_, index) => addDays("2026-01-01", index)).join(","),
      expected: [],
    },
  ])(
    "a directly loaded date list $label and takes precedence over a single date",
    async ({ dates, expected }) => {
      const { el, writes } = await mount(
        `/opening-hours/view/special-day/date/2026-10-20/dates/${encodeURIComponent(dates)}`,
      );
      expect(chips(await shownPainter(el))).toEqual(expected);
      expect(writes).toEqual([]);
    },
  );

  it("Back from the painter returns to the Year with the address it had", async () => {
    const address = "/opening-hours/view/year/year/2026";
    const { el } = await yearShown(address);
    await drag(el, run);
    await userEvent.dblClick(dayButton(el, "2026-10-22"));
    await shownPainter(el);
    history.back();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/year/date/2026-10-22/year/2026");
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(drawnView(el)).toBe("year");
  });

  it("a run of 366 dates read from an address opens whole, and a longer one opens on its first date alone", async () => {
    const whole = await mount("/opening-hours/view/special-day/date/2026-01-01/to/2027-01-01");
    const painter = await shownPainter(whole.el);
    expect(painter.lastDate).toBe("2027-01-01");
    expect(chips(painter)).toHaveLength(366);
    expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-01-01/to/2027-01-01");
    whole.el.remove();
    const longer = await mount("/opening-hours/view/special-day/date/2026-01-01/to/2027-01-03");
    const single = await shownPainter(longer.el);
    expect([single.date, single.lastDate]).toEqual(["2026-01-01", null]);
    expect(chips(single)).toEqual(["2026-01-01"]);
  });

  it("a run of 367 dates read from an address opens on its first date alone", async () => {
    const { el } = await mount("/opening-hours/view/special-day/date/2026-01-01/to/2027-01-02");
    const painter = await shownPainter(el);
    expect([painter.date, painter.lastDate]).toEqual(["2026-01-01", null]);
    expect(chips(painter)).toEqual(["2026-01-01"]);
  });

  it.each(["2025-12-31", "bad-date", "2027-01-02"])(
    "removes an ignored range end %s from the address without pushing history",
    async (to) => {
      const pushed = vi.spyOn(history, "pushState");
      const { el } = await mount(
        `/opening-hours/view/special-day/date/2026-01-01/to/${to}?keep=yes#dates`,
      );
      const painter = await shownPainter(el);
      expect([painter.date, painter.lastDate]).toEqual(["2026-01-01", null]);
      expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-01-01");
      expect([location.search, location.hash]).toEqual(["?keep=yes", "#dates"]);
      expect(pushed).not.toHaveBeenCalled();
    },
  );

  it("a run in the year 9999 read from an address opens whole", async () => {
    const { el } = await mount("/opening-hours/view/special-day/date/9999-01-01/to/9999-01-03");
    const painter = await shownPainter(el);
    expect([painter.date, painter.lastDate]).toEqual(["9999-01-01", "9999-01-03"]);
    expect(chips(painter)).toEqual(["9999-01-01", "9999-01-02", "9999-01-03"]);
  });

  it("a run ending on 9999-12-31 read from an address opens whole", async () => {
    const { el } = await mount("/opening-hours/view/special-day/date/9999-12-30/to/9999-12-31");
    const painter = await shownPainter(el);
    expect([painter.date, painter.lastDate]).toEqual(["9999-12-30", "9999-12-31"]);
    expect(chips(painter)).toEqual(["9999-12-30", "9999-12-31"]);
  });

  it("a direct load of a run's address opens it", async () => {
    const { el } = await mount("/opening-hours/view/special-day/date/2026-10-20/to/2026-10-23");
    const painter = await shownPainter(el);
    expect([painter.date, painter.lastDate]).toEqual(["2026-10-20", "2026-10-23"]);
    expect(chips(painter)).toEqual(run);
    expect(nameOf(painter)).toBe("Harvest day");
  });
});

describe("a run picked on the Month", () => {
  const monthOf = (el: Screen) => el.shadowRoot!.querySelector("opening-hours-month")!;
  const daySel = (date: LocalDate) => `opening-hours-month [data-date="${date}"] button`;

  it("a double-click on a run in the Month opens a new day holding it", async () => {
    const { el, writes } = await mount("/opening-hours/view/month/month/2026-12");
    await expect.poll(() => monthOf(el)?.model?.month).toBe("2026-12");
    await monthOf(el).updateComplete;
    const run = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
    const button = (date: LocalDate) =>
      monthOf(el).shadowRoot!.querySelector<HTMLButtonElement>(`[data-date="${date}"] button`)!;
    button(run[0]!).scrollIntoView({ block: "center" });
    await commands.mouseDrag(run.map(daySel));
    await userEvent.dblClick(button("2026-12-03"));
    const painter = await shownPainter(el);
    expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-12-01/to/2026-12-04");
    expect(chips(painter)).toEqual(run);
    await expect.poll(() => el.shadowRoot!.querySelector("calendar-day-box")).toBeNull();
    expect(writes).toEqual([]);
  });

  it("a double-click on a special day's date in the Month opens that day", async () => {
    const { el, writes } = await mount("/opening-hours/view/month/month/2026-12");
    await expect.poll(() => monthOf(el)?.model?.month).toBe("2026-12");
    await monthOf(el).updateComplete;
    const button = monthOf(el).shadowRoot!.querySelector<HTMLButtonElement>(
      `[data-date="2026-12-14"] button`,
    )!;
    button.scrollIntoView({ block: "center" });
    await userEvent.dblClick(button);
    const painter = await shownPainter(el);
    expect(location.pathname).toBe(
      "/opening-hours/view/special-day/special-day/company/occurrence/2026-12-14",
    );
    expect(painter.specialDayId).toBe("company");
    await expect.poll(() => el.shadowRoot!.querySelector("calendar-day-box")).toBeNull();
    expect(writes).toEqual([]);
  });
});

describe("after the painter writes", () => {
  it("a new day once saved, with a paint made while the save is in flight, takes its own address without a new history entry", async () => {
    onTestFinished(await widePainter());
    const { el, writes } = await mount("/opening-hours/view/special-day/date/2026-12-10");
    const painter = await shownPainter(el);
    painter.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Staff party" },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(painter);
    const write = el.api.specialDays.writeSpecialDay.bind(el.api.specialDays);
    let succeed!: () => void;
    const gate = new Promise<void>((resolve) => {
      succeed = resolve;
    });
    const save = vi
      .spyOn(el.api.specialDays, "writeSpecialDay")
      .mockImplementationOnce((...args) => gate.then(() => write(...args)));
    const pushed = pushedPaths();
    const replaced = vi.spyOn(history, "replaceState");
    const back = vi.spyOn(history, "back");
    frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await expect.poll(() => save.mock.calls.length).toBe(1);
    await settle(painter);
    part(painter, "paint-p2")!.click();
    await settle(painter);
    // Minutes after the 06:00 changeover: 19:00 to 22:00.
    await drag(painter, "2026-12-10", 13 * 60, 16 * 60);
    succeed();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/special-day/sd-new");
    await expect.poll(() => frame(painter).busy).toBe(false);
    await settle(painter);
    expect(writes.map(([path, method]) => [path, method])).toEqual([
      ["/management-api/venue-service/special-days", "POST"],
    ]);
    expect(pushed()).toEqual([]);
    expect(
      replaced.mock.calls.map((call) => new URL(String(call[2]), location.href).pathname),
    ).toEqual(["/opening-hours/view/special-day/special-day/sd-new"]);
    expect(back).not.toHaveBeenCalled();
    expect(painterOf(el)).toBe(painter);
    expect(painter.specialDayId).toBe("sd-new");
    expect(nameOf(painter)).toBe("Staff party");
    expect(grid(painter).days.get("2026-12-10")).toEqual([
      { periodId: "p2", startsAt: "19:00", endsAt: "22:00" },
    ]);
    expect(frame(painter).dirty).toBe(true);
  });

  it("Add to the same-named day takes that day's address without a new history entry", async () => {
    const { el, writes } = await mount("/opening-hours/view/special-day/date/2026-05-01");
    const painter = await shownPainter(el);
    await expect.poll(() => painter.shadowRoot!.querySelector("[data-test=add-to]")).not.toBeNull();
    const pushed = pushedPaths();
    painter.shadowRoot!.querySelector<HTMLElement>("[data-test=add-to]")!.click();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/special-day/sd3");
    expect(pushed()).toEqual([]);
    expect(painterOf(el)).toBe(painter);
    await expect.poll(() => chips(painter)).toEqual(["2025-05-01", "2026-05-01"]);
    expect(writes).toEqual([]);
  });

  it("a deleted special day closes the painter once, back to the view it opened over", async () => {
    history.replaceState(null, "", "/before");
    history.pushState(null, "", "/opening-hours/view/year/year/2026");
    const { el, writes } = await mount(
      "/opening-hours/view/year/year/2026",
      false,
      [],
      ["2026-12"],
    );
    const year = el.shadowRoot!.querySelector("opening-hours-year")!;
    await expect
      .poll(() => year.shadowRoot!.querySelector("td[data-date='2026-12-14'] button"))
      .not.toBeNull();
    year.shadowRoot!.querySelector<HTMLElement>("td[data-date='2026-12-14'] button")!.click();
    await expect
      .poll(() => el.shadowRoot!.querySelector("calendar-day-box [data-test=special-edit]"))
      .not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("calendar-day-box [data-test=special-edit]")!.click();
    const painter = await shownPainter(el);
    painter.shadowRoot!.querySelector<HTMLElement>("[data-test=delete]")!.click();
    await settle(painter);
    const back = vi.spyOn(history, "back");
    const replaced = vi.spyOn(history, "replaceState");
    const asked = painter.shadowRoot!.querySelector("wt-delete-dialog")!;
    await asked.updateComplete;
    asked.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!.click();
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);
    expect(replaced).not.toHaveBeenCalled();
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/year/date/2026-12-14/year/2026");
    expect(writes.map(([path, method]) => [path, method])).toEqual([
      ["/management-api/venue-service/special-days/sd1", "DELETE"],
    ]);
    history.back();
    await expect.poll(() => location.pathname).toBe("/before");
  });
});

describe("Save closes the special-day editor", () => {
  const saveButton = (painter: SpecialDayPainter) =>
    frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!;
  async function rename(painter: SpecialDayPainter, value: string) {
    painter
      .shadowRoot!.querySelector("wt-input[name=name]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await settle(painter);
  }
  const monthOf = (el: Screen) => el.shadowRoot!.querySelector("opening-hours-month")!;
  async function openRunOnMonth(el: Screen, run: LocalDate[]) {
    await expect.poll(() => monthOf(el)?.model?.month).toBe("2026-12");
    await monthOf(el).updateComplete;
    const button = (date: LocalDate) =>
      monthOf(el).shadowRoot!.querySelector<HTMLButtonElement>(`[data-date="${date}"] button`)!;
    button(run[0]!).scrollIntoView({ block: "center" });
    if (run.length > 1)
      await commands.mouseDrag(
        run.map((date) => `opening-hours-month [data-date="${date}"] button`),
      );
    await userEvent.dblClick(button(run.at(-1)!));
    return shownPainter(el);
  }
  const specialPaths = (calls: unknown[][]) =>
    calls
      .map((call) => new URL(String(call[2]), location.href).pathname)
      .filter((path) => path.includes("/special-day"));

  it("Save on a new special day picked on the Month closes the editor back to the Month, and Back does not reopen it", async () => {
    history.replaceState(null, "", "/before");
    history.pushState(null, "", "/opening-hours/view/month/month/2026-12");
    const { el, writes } = await mount("/opening-hours/view/month/month/2026-12");
    const run = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
    const painter = await openRunOnMonth(el, run);
    expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-12-01/to/2026-12-04");
    await rename(painter, "Staff party");
    const back = vi.spyOn(history, "back");
    const replaced = vi.spyOn(history, "replaceState");
    const pushed = pushedPaths();
    saveButton(painter).click();
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(writes.map(([path, method]) => [path, method])).toEqual([
      ["/management-api/venue-service/special-days", "POST"],
    ]);
    expect((writes[0]![2] as SpecialDayInput).dates.map(({ date }) => date)).toEqual(run);
    expect(back).toHaveBeenCalledTimes(1);
    expect(specialPaths(replaced.mock.calls)).toEqual([]);
    expect(pushed()).toEqual([]);
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/month/date/2026-12-04/month/2026-12");
    await expect.poll(() => drawnView(el)).toBe("month");
    back.mockRestore();
    history.back();
    await expect.poll(() => location.pathname).toBe("/before");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(painterOf(el)).toBeNull();
    expect(pushed()).toEqual([]);
  });

  it("Save on a stored day closes the editor", async () => {
    const { el, writes } = await mount("/opening-hours/view/special-day/special-day/sd1");
    const painter = await shownPainter(el);
    await rename(painter, "Staff dinners");
    const back = vi.spyOn(history, "back");
    const pushed = pushedPaths();
    saveButton(painter).click();
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(writes.map(([path, method]) => [path, method])).toEqual([
      ["/management-api/venue-service/special-days/sd1", "PUT"],
    ]);
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/opening-hours/view/year");
    expect(drawnView(el)).toBe("year");
    expect(pushed()).toEqual([]);
  });

  it("a refused save keeps it open", async () => {
    const { el } = await mount("/opening-hours/view/special-day/special-day/sd1");
    const painter = await shownPainter(el);
    vi.spyOn(el.api.specialDays, "writeSpecialDay").mockRejectedValueOnce({
      code: "special_day.invalid",
      params: {},
    });
    await rename(painter, "Staff dinners");
    const back = vi.spyOn(history, "back");
    saveButton(painter).click();
    await expect.poll(() => frame(painter).refusal).toBe("Request unsuccessful, please try again.");
    await expect.poll(() => frame(painter).busy).toBe(false);
    await settle(painter);
    expect(painterOf(el)).toBe(painter);
    expect(frame(painter).dirty).toBe(true);
    expect(nameOf(painter)).toBe("Staff dinners");
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/opening-hours/view/special-day/special-day/sd1");
  });

  async function mountGuarded(...addresses: string[]) {
    history.replaceState(null, "", "/before");
    const app = document.createElement("special-day-guarded-test-app") as GuardedApp;
    const guard = new NavigationGuard(window, {
      isDirty: () => app.isConnected && app.leave.coordinator.isDirty(),
      request: (proceed, signal) =>
        app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
    });
    for (const address of addresses) await guard.write(address);
    applyTokens(app);
    hosts.push(app);
    document.body.append(app);
    await app.updateComplete;
    const el = app.shadowRoot!.querySelector("dashboard-opening-hours-screen")!;
    const question =
      app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    return { app, el, guard, question };
  }

  it("with the app's guard, an ignored range end is replaced without adding history", async () => {
    const { app, el, guard } = await mountGuarded(
      "/opening-hours/view/special-day/date/2026-01-01/to/2025-12-31?keep=yes#dates",
    );
    try {
      const painter = await shownPainter(el);
      expect([painter.date, painter.lastDate]).toEqual(["2026-01-01", null]);
      expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-01-01");
      expect([location.search, location.hash]).toEqual(["?keep=yes", "#dates"]);
      history.back();
      await expect.poll(() => location.pathname).toBe("/before");
    } finally {
      guard.dispose();
      app.remove();
    }
  });

  it("with the app's guard, Save closes a new day picked on the Month without asking", async () => {
    const { app, el, guard, question } = await mountGuarded(
      "/opening-hours/view/month/month/2026-12",
    );
    const asked: boolean[] = [];
    const sampler = setInterval(() => asked.push(question.open), 5);
    try {
      const painter = await openRunOnMonth(el, ["2026-12-03"]);
      expect(location.pathname).toBe("/opening-hours/view/special-day/date/2026-12-03");
      await rename(painter, "Staff party");
      saveButton(painter).click();
      await expect.poll(() => painterOf(el)).toBeNull();
      await expect
        .poll(() => location.pathname)
        .toBe("/opening-hours/view/month/date/2026-12-03/month/2026-12");
      await new Promise((resolve) => setTimeout(resolve, 50));
      clearInterval(sampler);
      expect(asked.length).toBeGreaterThan(0);
      expect(asked.includes(true)).toBe(false);
      expect(question.open).toBe(false);
      expect(app.recorded.writes.map(([path, method]) => [path, method])).toEqual([
        ["/management-api/venue-service/special-days", "POST"],
      ]);
      history.back();
      await expect.poll(() => location.pathname).toBe("/before");
      expect(painterOf(el)).toBeNull();
    } finally {
      clearInterval(sampler);
      guard.dispose();
    }
  });

  it("a save left in flight when Back moved to another day leaves the newer editor open", async () => {
    const { app, el, guard, question } = await mountGuarded(
      "/opening-hours/view/special-day/special-day/sd2",
      "/opening-hours/view/special-day/special-day/sd1",
    );
    try {
      const painter = await shownPainter(el);
      expect(nameOf(painter)).toBe("Christmas dinners");
      let succeed!: () => void;
      const gate = new Promise<void>((resolve) => {
        succeed = resolve;
      });
      const write = app.api.specialDays.writeSpecialDay.bind(app.api.specialDays);
      const save = vi
        .spyOn(app.api.specialDays, "writeSpecialDay")
        .mockImplementationOnce((...args) => gate.then(() => write(...args)));
      const saved = vi.fn();
      painter.addEventListener("special-day-saved", saved);
      await rename(painter, "Staff dinners");
      saveButton(painter).click();
      await expect.poll(() => save.mock.calls.length).toBe(1);
      history.back();
      await expect.poll(() => question.open).toBe(true);
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await expect.poll(() => question.open).toBe(false);
      await expect.poll(() => nameOf(painter)).toBe("Fair week");
      const back = vi.spyOn(history, "back");
      succeed();
      await new Promise((resolve) => setTimeout(resolve, 50));
      await settle(painter);
      expect(painterOf(el)).toBe(painter);
      expect(painter.specialDayId).toBe("sd2");
      expect(nameOf(painter)).toBe("Fair week");
      expect(back).not.toHaveBeenCalled();
      expect(location.pathname).toBe("/opening-hours/view/special-day/special-day/sd2");
      expect(frame(painter).dirty).toBe(false);
      expect(saved).not.toHaveBeenCalled();
    } finally {
      guard.dispose();
    }
  });
});

describe("links into the special-day painter", () => {
  async function yearBox(el: Screen, date: string, button: string) {
    const year = el.shadowRoot!.querySelector("opening-hours-year")!;
    await expect
      .poll(() => year.shadowRoot!.querySelector(`td[data-date='${date}'] button`))
      .not.toBeNull();
    year.shadowRoot!.querySelector<HTMLElement>(`td[data-date='${date}'] button`)!.click();
    await expect
      .poll(() => el.shadowRoot!.querySelector(`calendar-day-box [data-test=${button}]`))
      .not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>(`calendar-day-box [data-test=${button}]`)!.click();
  }
  async function shownMonth(el: Screen) {
    await expect
      .poll(() => el.shadowRoot!.querySelector("opening-hours-month")?.model?.month)
      .toBe("2026-12");
    const month = el.shadowRoot!.querySelector("opening-hours-month")!;
    await month.updateComplete;
    return month;
  }
  const dateButton = (month: HTMLElementTagNameMap["opening-hours-month"], date: string) =>
    month.shadowRoot!.querySelector<HTMLElement>(`td[data-date="${date}"] button`)!;
  async function monthBox(el: Screen, date: string, test: string) {
    dateButton(await shownMonth(el), date).click();
    await expect
      .poll(() => el.shadowRoot!.querySelector(`calendar-day-box [data-test=${test}]`))
      .not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>(`calendar-day-box [data-test=${test}]`)!.click();
  }

  const filtered = "/opening-hours/view/month/department/bar/month/2026-12";
  const editor = "/opening-hours/view/special-day/special-day/";
  it("links Edit to the saved day and returns to the filtered Month", async () => {
    const { el } = await mount(filtered);
    await userEvent.click(dateButton(await shownMonth(el), "2026-12-14"));
    const link = () =>
      el.shadowRoot!.querySelector("[data-test=special-edit]")?.shadowRoot?.querySelector("a");
    await expect.poll(() => link()?.pathname).toBe(editor + "company/occurrence/2026-12-14");
    const anchor = link()!;
    const origin = location.pathname;
    expect(origin).toContain("/department/bar/");
    expect(new URL(anchor.href).searchParams.get("back")).toBe(origin);
    const pushed = pushedPaths();
    const stop = captureAppLinks(el, isDashboardPath, () => {
      throw Error("Edit handles its own click");
    });
    onTestFinished(stop);
    for (const [type, init] of [
      ["click", { ctrlKey: true }],
      ["click", { metaKey: true }],
      ["auxclick", { button: 1 }],
      ["contextmenu", { button: 2 }],
    ] as const) {
      const event = new MouseEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init,
      });
      let handled = true;
      el.addEventListener(
        type,
        (e) => {
          handled = e.defaultPrevented;
          e.preventDefault();
        },
        { once: true },
      );
      anchor.dispatchEvent(event);
      expect(handled).toBe(false);
      expect(anchor.isConnected).toBe(true);
    }
    await userEvent.click(anchor);
    expect(nameOf(await shownPainter(el))).toBe("Company dinners");
    expect(location.href).toBe(anchor.href);
    expect(pushed()).toEqual([editor + "company/occurrence/2026-12-14"]);
    history.back();
    await expect.poll(() => painterOf(el)).toBeNull();
    expect(location.pathname).toBe(origin);
    history.forward();
    expect(nameOf(await shownPainter(el))).toBe("Company dinners");
  });

  it("closes a fresh special-day link to its filtered Month", async () => {
    const { el } = await mount(editor + "sd1?back=" + encodeURIComponent(filtered));
    await cancel(await shownPainter(el));
    await expect.poll(() => location.pathname).toBe(filtered);
  });

  it.each([
    ["gone", "This special day is no longer available."],
    ["denied", "You don't have permission to do that."],
  ])("explains a %s special day on Calendar", async (id, message) => {
    const { el } = await mount(editor + id + "?back=" + encodeURIComponent(filtered));
    await expect.poll(() => el.shadowRoot!.querySelector("wt-banner")?.message).toBe(message);
    expect(location.pathname).toBe(filtered);
    expect(painterOf(el)).toBeNull();
  });

  it("the Year's box's Edit special day on a special day's date opens the painter on it, and closing goes back to that year", async () => {
    const { el } = await mount("/opening-hours/view/year/year/2026", false, [], ["2026-12"]);
    const pushed = pushedPaths();
    await yearBox(el, "2026-12-14", "special-edit");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/special-day/sd1/occurrence/2026-12-14");
    expect(pushed()).toEqual([
      "/opening-hours/view/special-day/special-day/sd1/occurrence/2026-12-14",
    ]);
    const painter = await shownPainter(el);
    expect(nameOf(painter)).toBe("Christmas dinners");
    expect(el.shadowRoot!.querySelector("opening-hours-year")!.year).toBe(2026);
    await cancel(painter);
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/year/date/2026-12-14/year/2026");
    await expect.poll(() => painterOf(el)).toBeNull();
  });

  it("the Year's box's Make a special day on a public holiday opens a new day pre-filled from the holidays the box sent", async () => {
    const { el, months } = await mount(
      "/opening-hours/view/year/year/2026",
      false,
      [],
      ["2026-11"],
    );
    await yearBox(el, "2026-11-04", "special-add");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/date/2026-11-04");
    const painter = await shownPainter(el);
    expect(nameOf(painter)).toBe("Town feast");
    expect(months).toEqual(["2026-12", "2026-11"]);
  });

  it("the Month's special date opens the painter on its special day, and its public holiday a new day pre-filled", async () => {
    const { el } = await mount("/opening-hours/view/month/month/2026-12");
    await monthBox(el, "2026-12-14", "special-edit");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/special-day/company/occurrence/2026-12-14");
    await cancel(await shownPainter(el));
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/month/date/2026-12-14/month/2026-12");
    await expect.poll(() => painterOf(el)).toBeNull();
    await monthBox(el, "2026-12-08", "special-add");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/date/2026-12-08");
    expect(nameOf(await shownPainter(el))).toBe("Immaculate Conception");
  });

  it("an ordinary date's Make a special day opens a new day on that date", async () => {
    const { el, writes } = await mount("/opening-hours/view/month/month/2026-12");
    await monthBox(el, "2026-12-10", "special-add");
    await expect
      .poll(() => location.pathname)
      .toBe("/opening-hours/view/special-day/date/2026-12-10");
    const painter = await shownPainter(el);
    expect(chips(painter)).toEqual(["2026-12-10"]);
    expect(nameOf(painter)).toBe("");
    expect(writes).toEqual([]);
  });
});

class AddingGuardedApp extends GuardedApp {
  model = painterModel();
  override readonly api = new OpeningHoursApi((async (
    path: string,
    method: string,
    body: unknown,
  ) => {
    if (method === "POST" && path.endsWith("/departments/d1/menu-periods")) {
      this.recorded.writes.push([path, method, body]);
      const restaurant = this.model.departments[0]!;
      this.model = {
        ...this.model,
        departments: [
          {
            ...restaurant,
            periods: [
              ...restaurant.periods,
              { ...restaurant.periods[0]!, id: "p-new", name: "Brunch", colour: "blue" },
            ],
          },
          ...this.model.departments.slice(1),
        ],
      };
      return { id: "p-new" };
    }
    if (method === "GET" && path.endsWith("/opening-hours")) return this.model;
    return request(this.recorded)(path, method, body);
  }) as DashboardRequest);
}
customElements.define("special-day-adding-test-app", AddingGuardedApp);

describe("period updates while painting a special day", () => {
  const base = "/opening-hours/view/special-day/special-day/sd1";
  it("a viewer closes a Painted in special day to the Periods page", async () => {
    const { el } = await mount(`${base}?back=/periods`, true);
    const painter = await shownPainter(el);
    expect(painter.readOnly).toBe(true);
    await userEvent.click(frame(painter).shadowRoot!.querySelector<HTMLElement>(".close")!);
    await expect.poll(() => location.pathname).toBe("/periods");
  });

  it("a newly stored period reaches the special-day painter, which keeps its unsaved day", async () => {
    onTestFinished(await widePainter());
    history.replaceState(null, "", base);
    const app = document.createElement("special-day-adding-test-app") as AddingGuardedApp;
    applyTokens(app);
    hosts.push(app);
    document.body.append(app);
    await app.updateComplete;
    const el = app.shadowRoot!.querySelector("dashboard-opening-hours-screen")!;
    const painter = await shownPainter(el);
    painter.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Staff party" },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(painter);
    expect(painter.shadowRoot!.querySelector('[data-test="paint-p-new"]')).toBeNull();
    await app.api.createPeriod("d1", {
      name: "Brunch",
      menuId: "m1",
      colour: "blue",
      staffMenuIds: [],
    });
    app.api.rereadWatches();
    expect(painterOf(el)).toBe(painter);
    await expect
      .poll(() => painter.shadowRoot!.querySelector('[data-test="paint-p-new"]'))
      .not.toBeNull();
    expect(
      choiceButton(painter.shadowRoot!.querySelector('[data-test="paint-p-new"]')!).textContent,
    ).toContain("Brunch");
    expect(nameOf(painter)).toBe("Staff party");
    expect(app.leave.coordinator.isDirty()).toBe(true);
    expect(app.recorded.writes).toHaveLength(1);
  });
});
