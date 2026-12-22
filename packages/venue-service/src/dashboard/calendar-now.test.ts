import { afterEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { DEPARTMENTS, monthModel } from "../testing/opening-hours-month-fixture.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { OpeningHoursApi } from "./opening-hours-client.js";
import { CalendarNow } from "./calendar-now.js";

const month = monthModel();
const model: OpeningHoursModel = {
  businessDayClock: month.businessDayClock,
  clockRevision: month.clockRevision,
  currentBusinessDay: month.currentBusinessDay,
  pending: null,
  timeZone: month.businessDayClock.timeZone,
  dayCutover: month.businessDayClock.dayCutover,
  clockReadable: true,
  seasons: month.seasons,
  currentSeasonId: "winter",
  menus: [],
  departments: DEPARTMENTS,
};

class NowTestView extends LitElement {
  now = new CalendarNow(this);
  api!: OpeningHoursApi;
  model = model;
  visible = true;
  read = month;
  refuse = false;
  department = "";
  stationsOnly = false;

  override render() {
    this.now.follow(
      this.api,
      this.model,
      this.visible ? this.read.month : "",
      this.visible ? this.read : undefined,
    );
    return this.now.render(this.model, this.department, this.stationsOnly);
  }
}
customElements.define("calendar-now-test-view", NowTestView);

const hosts: NowTestView[] = [];
function mount(at: string, configure?: (view: NowTestView) => void) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(at));
  setLocale("en");
  const reads: { month: string | null; passive: boolean | undefined }[] = [];
  const view = document.createElement("calendar-now-test-view") as NowTestView;
  view.api = new OpeningHoursApi((async (path, _method, _body, options) => {
    const asked = new URL(path, location.href).searchParams.get("month");
    reads.push({ month: asked, passive: options?.passive });
    if (view.refuse) throw new Error("Offline");
    return { ...month, month: asked };
  }) as DashboardRequest);
  configure?.(view);
  document.body.append(view);
  hosts.push(view);
  return { view, reads };
}
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  vi.useRealTimers();
  setLocale("en");
});

const line = (view: NowTestView) => view.shadowRoot!.querySelector("[data-test=calendar-now]");
const services = (view: NowTestView) =>
  view.shadowRoot!.querySelector('[role="status"]')?.textContent?.replace(/\s+/g, " ").trim();

describe("Calendar Now", () => {
  it.each([
    ["2026-12-02T13:00:00Z", "Restaurant: Lunch until 16:00"],
    ["2026-12-02T10:30:00Z", "Restaurant: closed, opens 13:00"],
    ["2026-12-25T13:00:00Z", "Restaurant: closed today"],
  ])("follows the chosen department at %s, reusing the visible month", async (at, expected) => {
    const { view, reads } = mount(at, (view) => (view.department = "rest"));
    await view.updateComplete;
    expect(services(view)).toBe(expected);
    expect(reads).toEqual([]);
  });

  it.each([
    ["en", "Restaurant: Lunch until 16:00, then Dinner"],
    ["es", "Restaurant: Lunch hasta las 16:00, luego Dinner"],
  ] as const)("names an adjacent period in %s", async (locale, expected) => {
    const { view } = mount("2026-12-02T13:20:00Z", (mounted) => {
      mounted.department = "rest";
      mounted.read = {
        ...month,
        days: month.days.map((day) => ({
          ...day,
          departments: day.departments.map((department) => ({
            ...department,
            ranges: department.ranges.map((range) =>
              range.periodId === "dinner" ? { ...range, startsAt: "16:00" } : range,
            ),
          })),
        })),
      };
    });
    setLocale(locale);
    await view.updateComplete;
    expect(services(view)).toBe(expected);
  });

  it("uses a passive month read and advances it when a new business month begins", async () => {
    const { view, reads } = mount("2026-12-01T00:30:00Z", (view) => (view.visible = false));
    await expect.poll(() => services(view)).toContain("Bar: All day until 02:00");
    expect(view.now.mark?.date).toBe("2026-11-30");
    expect(reads).toEqual([{ month: "2026-11", passive: true }]);
    vi.setSystemTime(new Date("2026-12-01T05:00:00Z"));
    view.requestUpdate();
    await expect.poll(() => services(view)).toContain("Bar: closed, opens 10:00");
    expect(view.now.mark).toEqual({ date: "2026-12-01", minute: 0 });
    expect(reads).toEqual([
      { month: "2026-11", passive: true },
      { month: "2026-12", passive: true },
    ]);
  });

  it("keeps the overnight period through both occurrences of a repeated hour", async () => {
    const { view } = mount("2026-10-25T00:30:00Z", (mounted) => {
      const day = month.days.find((entry) => entry.date === "2026-12-02")!;
      mounted.department = "bar";
      mounted.read = {
        ...month,
        month: "2026-10",
        days: [
          {
            ...day,
            date: "2026-10-24",
            departments: [
              {
                departmentId: "bar",
                zones: [],
                ranges: [{ periodId: "allday", startsAt: "10:00", endsAt: "03:00" }],
              },
            ],
          },
        ],
      };
    });
    await view.updateComplete;
    expect(services(view)).toBe("Bar: All day until 03:00");
    vi.setSystemTime(new Date("2026-10-25T01:30:00Z"));
    view.requestUpdate();
    await view.updateComplete;
    expect(line(view)?.querySelector("strong")?.textContent).toBe("Now, Sun 02:30");
    expect(services(view)).toBe("Bar: All day until 03:00");
    expect(view.now.mark).toEqual({ date: "2026-10-24", minute: 1230 });
  });

  it("shows the clock alone for a station filter", async () => {
    const { view } = mount("2026-12-02T13:00:00Z", (view) => (view.stationsOnly = true));
    await view.updateComplete;
    expect(line(view)?.querySelector("strong")?.textContent).toBe("Now, Wed 14:00");
    expect(services(view)).toBe("");
  });

  it("retries the current hours without changing the displayed month", async () => {
    const { view, reads } = mount("2026-12-02T13:00:00Z", (view) => {
      view.visible = false;
      view.refuse = true;
    });
    const panel = () => line(view)?.querySelector("[data-first-read-failed]");
    await expect
      .poll(() => panel()?.querySelector('[role="alert"]')?.textContent)
      .toBe("Opening hours could not be loaded.");
    expect(reads).toEqual([{ month: "2026-12", passive: true }]);
    view.refuse = false;
    panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => services(view)).toContain("Restaurant: Lunch until 16:00");
    expect(panel()).toBeNull();
    expect(reads).toEqual(Array(2).fill({ month: "2026-12", passive: true }));
  });

  it("hides the line and mark when the venue clock cannot be read", async () => {
    const { view } = mount("2026-12-02T13:00:00Z", (view) => {
      view.model = { ...model, clockReadable: false };
    });
    await view.updateComplete;
    expect(line(view)).toBeNull();
    expect(view.now.mark).toBeUndefined();
  });
});
