// Rota connects addresses, permissions and navigation to Week, Month and the editors.
import type { StaffingYear } from "./client.js";
import type { Cost } from "@waitron/workforce";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  setLocale,
  LiveData,
  type DashboardRequest,
  type DashboardCalendarPainter,
} from "@waitron/dashboard-kit";
import { applyTokens, NavigationGuard } from "@waitron/ui";
import { render } from "lit";
import { cleanup, host, mount as mountHost } from "@waitron/ui/src/test-helpers.js";
import { staffingMonth } from "../testing/staffing-month-fixture.js";
import { barProfile, rotaWeek, workRules } from "../testing/rota-fixture.js";
import { seasonStaffing } from "../testing/season-staffing-fixture.js";
import { specialDayStaffing } from "../testing/special-day-staffing-fixture.js";
import { dashboardPermissions } from "../../test/dashboard-permissions.js";
import { STAFFING_DASHBOARD } from "./index.js";
import type { RotaScreen } from "./rota-screen.js";
import type { RotaView } from "./rota-view.js";

const managers = ["schedule.manage", "venue.view", "person.admin"];
const now = "2026-12-16T12:00:00Z";
const original = location.href;
afterEach(() => {
  cleanup();
  history.replaceState(null, "", original);
  vi.useRealTimers();
  setLocale("en");
});

async function mount(
  path: string,
  permissions = managers,
  weekRead = rotaWeek,
  locale = "en",
  calendarPainter?: readonly DashboardCalendarPainter[],
  yearData?: { hasContracts: boolean; required: number; contracted: number; partial?: boolean },
  initialTime = now,
  liveData?: LiveData,
  warnings?: Partial<import("./client.js").RotaWarnings>,
) {
  setLocale(locale);
  history.replaceState(null, "", path);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(initialTime));
  const request = vi.fn(async (pathname: string): Promise<unknown> => {
    const url = new URL(pathname, location.origin);
    if (url.pathname.endsWith("/absences/january/change"))
      return {
        ...holiday,
        preview: [
          {
            year: 2026,
            from: "2026-01-03",
            through: holiday.endsOn,
            days: 2,
            before: 20,
            after: 22,
          },
        ],
      };
    if (url.pathname.endsWith("/absences/sick/change")) return sick;
    if (url.pathname.endsWith("/opening-hours"))
      return {
        clockReadable: true,
        businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
        currentSeasonId: "autumn",
        seasons: [{ id: "autumn", name: "Autumn", startsOn: "09-01", colour: "brown" }],
      };
    if (url.pathname.endsWith("/staffing/year"))
      return {
        people: [] as StaffingYear["people"],
        hasContracts: yearData?.hasContracts ?? true,
        roles: [{ id: "cook", name: "Kitchen" }],
        seasons: [
          {
            painted: yearData?.required !== 0,
            id: "summer",
            name: "Summer",
            start: "2027-06-01",
            end: "2027-08-31",
            required: yearData?.required === 0 ? {} : { cook: 629 },
            contracted: yearData?.contracted === 0 ? {} : { cook: yearData?.contracted ?? 480 },
          },
          {
            id: "winter",
            painted: !yearData?.partial && yearData?.required !== 0,
            name: "Winter",
            start: "2027-09-01",
            end: "2027-12-31",
            required: yearData?.required === 0 || yearData?.partial ? {} : { cook: 89 },
            contracted: yearData?.contracted === 0 ? {} : { cook: 240 },
          },
        ],
      };
    if (url.pathname.endsWith("/staffing/month"))
      return staffingMonth(url.searchParams.get("month")!);
    if (url.pathname.endsWith("/staffing/rota")) return weekRead(url.searchParams.get("week")!);
    if (url.pathname.endsWith("/staffing/seasons/gone")) throw { code: "season.not_found" };
    if (url.pathname.endsWith("/staffing/special-days/gone"))
      throw { code: "special_day.not_found" };
    if (url.pathname.includes("/staffing/seasons/")) return seasonStaffing();
    if (url.pathname.includes("/staffing/special-days/")) return specialDayStaffing();
    if (url.pathname.endsWith("/staff-roles")) return { staffRoles: [] };
    if (url.pathname.endsWith("/roster/cost")) {
      const cost: Cost = {
        totalCents: 12345,
        lines: [{ kind: "holidays", cents: 12345 }],
        leftOut: [],
      };
      const area = url.searchParams.has("area");
      const total = (totalCents: number): Cost => ({
        totalCents,
        lines: [{ kind: "normal", minutes: 120, hourCents: null, cents: totalCents }],
        leftOut: (area ? ["ibra"] : ["ibra", "marc", "joan"]).map((personId) => ({
          personId,
          reason: "no_contract" as const,
        })),
      });
      return {
        week: total(area ? 20200 : 30300),
        days: { "2026-12-01": total(area ? 4500 : 6500) },
        people: { ana: cost },
      };
    }
    if (url.pathname.endsWith("/roster/breaches"))
      return { breaches: [], rules: workRules(undefined, {}), ...warnings };
    throw new Error(`Unexpected Rota read ${pathname}`);
  });
  const handle = STAFFING_DASHBOARD.moreScreens!.find(({ screen }) => screen.id === "rota")!.create(
    {
      liveData,
      request: request as DashboardRequest,
      calendarPainter,
      permissionContinuation: dashboardPermissions(permissions),
    },
  );
  const container = await mountHost("<div></div>");
  render(handle.render(), container);
  const screen = container.querySelector<RotaScreen>("dashboard-rota-screen")!;
  await screen.updateComplete;
  return { screen, request };
}

const week = (screen: RotaScreen) => screen.shadowRoot!.querySelector<RotaView>("staffing-rota");
const month = (screen: RotaScreen) => screen.shadowRoot!.querySelector("staffing-month");
const control = (screen: RotaScreen) => screen.renderRoot.querySelector("wt-segmented-control")!;
async function choose(screen: RotaScreen, view: "Week" | "Month" | "Year") {
  expect(control(screen)).not.toBeNull();
  await page.elementLocator(control(screen)).getByRole("radio", { name: view }).click();
}

it.each([
  ["gl-ES", "Semana", "Mes"],
  ["eu-ES", "Astea", "Hilabetea"],
])("shows week and month choices on the rota in %s", async (locale, weekLabel, monthLabel) => {
  const { screen } = await mount("/rota", managers, rotaWeek, locale);
  await expect
    .element(page.elementLocator(control(screen)).getByRole("radio", { name: weekLabel }))
    .toBeVisible();
  await expect
    .element(page.elementLocator(control(screen)).getByRole("radio", { name: monthLabel }))
    .toBeVisible();
});

it.each([
  ["an equal snapshot", [...managers]],
  ["a reordered snapshot", [...managers].reverse()],
  ["an unrelated permission change", [...managers, "menu.manage"]],
] as const)("retains the week grid and venue-date read across %s", async (_label, permissions) => {
  const { screen, request } = await mount("/rota");
  await expect.poll(() => week(screen)).toBeTruthy();
  const grid = week(screen);
  const reads = () => request.mock.calls.filter(([url]) => url.endsWith("/opening-hours")).length;
  expect(reads()).toBe(1);
  screen.permissions = permissions;
  await screen.updateComplete;
  expect(week(screen)).toBe(grid);
  expect(reads()).toBe(1);
});

it.each([1280, 390])(
  "centres dates between stable arrows at %i px in Week and Month",
  async (width) => {
    const originalViewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...originalViewport));
    await page.viewport(width, originalViewport[1]);
    const { screen } = await mount("/rota/view/week/week/2026-12-21");
    const positions = (root: ParentNode, view: "week" | "month") => {
      const bounds = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
      const previous = bounds("[data-step=previous]");
      const next = bounds("[data-step=next]");
      const title = bounds(`[data-test=${view}]`);
      expect((title.left + title.right) / 2).toBeCloseTo((previous.right + next.left) / 2, 0);
      expect(title.left).toBeGreaterThanOrEqual(previous.right);
      expect(title.right).toBeLessThanOrEqual(next.left);
      return [next.left, bounds("[data-step=today]").left, bounds("wt-combobox[name=area]").left];
    };

    const weekRoot = () => week(screen)!.renderRoot;
    await expect.poll(() => week(screen)?.renderRoot.querySelector("wt-combobox")).toBeTruthy();
    const weekPositions = positions(weekRoot(), "week");
    await userEvent.click(weekRoot().querySelector<HTMLElement>("[data-step=next]")!);
    await expect.poll(() => week(screen)?.week).toBe("2026-12-28");
    await expect.poll(() => weekRoot().querySelector("wt-combobox")).toBeTruthy();
    expect(positions(weekRoot(), "week")).toEqual(weekPositions);

    await choose(screen, "Month");
    const monthRoot = () => month(screen)!.renderRoot;
    await expect.poll(() => month(screen)?.renderRoot.querySelector("wt-combobox")).toBeTruthy();
    const monthPositions = positions(monthRoot(), "month");
    expect(monthPositions[0]).toBeCloseTo(weekPositions[0]!, 0);
    await userEvent.click(monthRoot().querySelector<HTMLElement>("[data-step=next]")!);
    await expect.poll(() => month(screen)?.month).toBe("2027-01");
    await expect.poll(() => monthRoot().querySelector("wt-combobox")).toBeTruthy();
    expect(positions(monthRoot(), "month")).toEqual(monthPositions);
    expect(month(screen)!.scrollWidth).toBeLessThanOrEqual(width);
  },
);

it("switches views with the chosen date and area and can return to the venue's Today", async () => {
  const { screen } = await mount("/rota/view/week/week/2026-11-30/area/station%3Akitchen");
  await choose(screen, "Month");
  await expect.poll(() => month(screen)?.month).toBe("2026-11");
  expect(month(screen)?.params.area).toBe("station:kitchen");
  await choose(screen, "Week");
  await expect.poll(() => week(screen)?.week).toBe("2026-11-30");
  expect(week(screen)?.params.area).toBe("station:kitchen");

  await userEvent.click(week(screen)!.renderRoot.querySelector<HTMLElement>("[data-step=today]")!);
  await expect.poll(() => week(screen)?.week).toBe("2026-12-14");
});

it("uses a picked Month day even when the view switch replaces its popup", async () => {
  const { screen } = await mount("/rota/view/month/month/2027-01");
  const day = () =>
    month(screen)?.renderRoot.querySelector<HTMLElement>('td[data-date="2027-01-08"] button.day');
  await expect.poll(day).toBeTruthy();
  await userEvent.click(day()!);
  await choose(screen, "Week");
  await expect.poll(() => week(screen)?.week).toBe("2027-01-04");
});

it.each([
  {
    permissions: ["venue.view"],
    initial: "week",
    shown: "staffing-month",
    allowed: "/staffing/month?",
    refused: "/staffing/rota?",
  },
  {
    permissions: ["schedule.manage"],
    initial: "month",
    shown: "staffing-rota",
    allowed: "/staffing/rota?",
    refused: "/opening-hours",
  },
])(
  "reads only permitted data from a $initial address with $permissions",
  async ({ permissions, initial, shown, allowed, refused }) => {
    const { screen, request } = await mount(
      `/rota/view/${initial}/week/2026-11-30/month/2026-12`,
      permissions,
    );
    await expect.poll(() => screen.renderRoot.querySelector(shown)).toBeTruthy();
    await expect
      .poll(() => request.mock.calls.map(([url]) => url).some((url) => url.includes(allowed)))
      .toBe(true);
    expect(request.mock.calls.map(([url]) => url).some((url) => url.includes(refused))).toBe(false);
    if (permissions.includes("venue.view")) {
      expect(request.mock.calls.some(([url]) => url.includes("/roster/time-off?"))).toBe(false);
      expect(week(screen)).toBeFalsy();
    }
    if (permissions.includes("schedule.manage")) {
      expect(control(screen).options.map((option) => option.value)).toEqual(["week", "year"]);
    } else expect(control(screen)).toBeNull();
  },
);

it("defaults to the venue's current week, with an explicit invalid week using the named month", async () => {
  const { screen, request } = await mount("/rota");
  await expect.poll(() => week(screen)?.week).toBe("2026-12-14");
  expect(request.mock.calls.map(([url]) => url)).toContain(
    "/management-api/staffing/rota?week=2026-12-14",
  );
  history.replaceState(null, "", "/rota/view/week/week/bad/month/2027-01");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => week(screen)?.week).toBe("2026-12-28");
});

it.each(["season", "special-day"] as const)(
  "shows a linked %s painter beside Month, with the same month and area",
  async (kind) => {
    const id = kind === "season" ? "winter" : "sd-eve";
    const address = STAFFING_DASHBOARD.calendarPainter![0]!.path({
      kind,
      id,
      month: "2026-12",
      departmentId: "dep-bar",
    });
    expect(address).toBe(
      `/rota/view/month/month/2026-12/area/department%3Adep-bar/painter/${kind}/${kind}/${id}`,
    );
    const { screen, request } = await mount(address);
    const tag = `staffing-${kind}-painter` as const;
    const painter = screen.shadowRoot!.querySelector(tag)!;
    expect(month(screen)?.month).toBe("2026-12");
    expect(painter.area).toBe("department:dep-bar");
    expect(painter.month).toBe("2026-12");
    expect(painter.readOnly).toBe(false);
    await expect
      .poll(() => request.mock.calls.map(([url]) => url))
      .toContain(
        kind === "season"
          ? "/management-api/staffing/seasons/winter?month=2026-12"
          : "/management-api/staffing/special-days/sd-eve",
      );
    screen.permissions = ["venue.view"];
    await screen.updateComplete;
    expect(painter.readOnly).toBe(true);
    await page.getByRole("radio", { name: "Opening hours", exact: true }).click();
    expect(location.pathname).toBe(
      kind === "season"
        ? "/opening-hours/view/season/season/winter/department/dep-bar/month/2026-12"
        : "/opening-hours/view/special-day/special-day/sd-eve/department/dep-bar/month/2026-12",
    );
    expect(new URL(location.href).searchParams.get("back")).toBe(
      "/rota/view/month/month/2026-12/area/department%3Adep-bar",
    );
  },
);

it("keeps the original month and department when switching from Staffing to booking hours", async () => {
  await mount(
    "/rota/view/month/month/2026-12/area/department%3Adep-bar/painter/season/season/winter?back=/periods",
    managers,
    rotaWeek,
    "en",
    [
      ...STAFFING_DASHBOARD.calendarPainter!,
      {
        id: "online",
        order: 20,
        labelKey: "Online booking",
        readPermission: "venue.view",
        path: ({ kind, id, departmentId, month }) =>
          `/opening-hours/view/online/${kind}/${id}/department/${departmentId}/month/${month}`,
      },
    ],
  );
  await page.getByRole("radio", { name: "Online booking" }).click({ timeout: 2000 });
  expect(location.pathname).toBe(
    "/opening-hours/view/online/season/winter/department/dep-bar/month/2026-12",
  );
  expect(new URL(location.href).searchParams.get("back")).toBe("/periods");
});

it("returns to the original Calendar month when closing a linked staffing season", async () => {
  const back = "/opening-hours/view/month/month/2026-12";
  const address = STAFFING_DASHBOARD.calendarPainter![0]!.path({
    kind: "season",
    id: "winter",
    month: "2026-12",
  });
  const { screen } = await mount(address + "?back=" + encodeURIComponent(back));
  await expect
    .element(page.getByRole("radio", { name: "Opening hours", exact: true }))
    .toBeVisible();
  expect(screen.renderRoot.querySelector("staffing-season-painter")?.seasonId).toBe("winter");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname + location.search).toBe(back);
});

it("opens the current season's staffing from a week in a different season", async () => {
  const { screen } = await mount("/rota/view/week/week/2026-11-30/area/station%3Akitchen");
  await expect
    .poll(() => screen.renderRoot.querySelector<HTMLElement>("[data-test=staffing-needs]"))
    .toBeTruthy();
  const needs = screen.renderRoot.querySelector("[data-test=staffing-needs]")!;
  expect(needs.hasAttribute("data-own-click")).toBe(true);
  expect(needs.shadowRoot!.querySelector("a")?.pathname).toBe(
    "/rota/view/month/area/station%3Akitchen/month/2026-12/painter/season/season/autumn",
  );
  await userEvent.click(
    screen.renderRoot.querySelector<HTMLElement>("[data-test=staffing-needs]")!,
  );
  await expect
    .poll(() => screen.renderRoot.querySelector("staffing-season-painter")?.seasonId)
    .toBe("autumn");
});

it.each(["roles", "holders", "paint"] as const)(
  "shows the %s step first when that part is missing",
  async (step) => {
    const { screen } = await mount("/rota/view/week/week/2026-11-30", managers, (date) => {
      const read = rotaWeek(date);
      read.version = null;
      read.shifts = [];
      read.days.forEach((day) =>
        day.areas.forEach((area) => {
          area.match.slots = [];
        }),
      );
      if (step === "roles") read.staffRoles = [];
      if (step === "holders")
        read.people.forEach((person) => {
          person.staffRoleIds = [];
        });
      return read;
    });
    host.style.width = "390px";
    const card = () => week(screen)?.renderRoot.querySelector("[data-test=rota-setup-steps]");
    await expect.poll(card).not.toBeFalsy();
    expect(card()!.querySelector("h2 + p")).toBeNull();
    if (step !== "roles")
      expect(card()!.querySelector("[data-done] h3")?.textContent).toContain("Done");
    const current = card()!.querySelector('[aria-current="step"]')!;
    expect(current.querySelector("h3")?.textContent?.trim()).toBe(
      {
        roles: "Staff roles",
        holders: "Give people their staff roles",
        paint: "Staffing needs for each season",
      }[step],
    );
    expect(current.querySelector("wt-button")?.variant).toBe("primary");
    expect(week(screen)?.renderRoot.querySelector("rota-by-role")).toBeNull();
    expect(week(screen)?.renderRoot.querySelector("[data-test=publish-week]")).toBeNull();
    if (step === "paint") {
      const paint = current.querySelector("wt-button")!;
      expect(paint.hasAttribute("data-own-click")).toBe(true);
      expect(paint.shadowRoot!.querySelector("a")?.pathname).toBe(
        "/rota/view/month/month/2026-11/painter/season/season/winter",
      );
    }
    await userEvent.click(current.querySelector<HTMLElement>("wt-button")!);
    if (step !== "paint") {
      expect(location.pathname).toBe(step === "roles" ? "/staff-roles" : "/staff");
    } else {
      await expect
        .poll(() => screen.renderRoot.querySelector("staffing-season-painter")?.seasonId)
        .toBe("winter");
    }
  },
);

const shiftWeek = "/rota/view/week/week/2026-11-30/area/";
const editor = (screen: RotaScreen) =>
  week(screen)?.shadowRoot?.querySelector<import("./shift-edit-dialog.js").ShiftEditDialog>(
    "rota-shift-dialog",
  );

async function expectHeadingFocused(screen: RotaScreen) {
  const focused = () => {
    const modal = editor(screen)!.shadowRoot!.querySelector("wt-modal")!;
    return (
      editor(screen)!.shadowRoot!.activeElement === modal &&
      modal.shadowRoot!.activeElement?.localName === "h2"
    );
  };
  await expect.poll(focused).toBe(true);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(focused()).toBe(true);
}

it.each([
  ["everyone", "everyone"],
  ["department%3Arestaurant", "station%3Akitchen"],
  ["station%3Aretired", "station%3Aretired"],
])("opens a saved shift from %s and follows a move within the week", async (area, expected) => {
  const { screen } = await mount(shiftWeek + area + "/shift/filled");
  await expect.poll(() => editor(screen)?.open).toBe(true);
  expect(editor(screen)?.shiftId).toBe("filled");
  expect(location.pathname).toBe(shiftWeek + expected + "/shift/filled");
  editor(screen)!.dispatchEvent(new CustomEvent("shift-close"));
  await expect.poll(() => location.pathname).toBe(shiftWeek + expected);
  await expect.poll(() => editor(screen)?.open).toBe(false);
});

it.each([
  [shiftWeek + "everyone/shift/missing", managers, false, "This shift is no longer available."],
  [shiftWeek + "everyone/shift/filled", managers, true, "This week is already published."],
  ["/rota/view/week/shift/filled", managers, false, "This week is no longer available."],
  [shiftWeek + "everyone/shift/filled", ["venue.view"], false, null],
] as const)(
  "refuses an unavailable shift at %s (%j, published %s) without opening Add",
  async (url, rights, published, message) => {
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      replace.mockRestore();
    });
    const { screen, request } = await mount(url, [...rights], (date) => {
      const read = rotaWeek(date);
      if (published)
        read.version = { id: "pub", status: "published", changedSincePublished: false };
      return read;
    });
    const notice = () => screen.shadowRoot!.querySelector("wt-banner");
    await expect.poll(notice).toBeTruthy();
    if (message) {
      await expect
        .poll(() => week(screen)?.shadowRoot?.querySelector("[data-test=state]"))
        .toBeTruthy();
      const bar = week(screen)!.shadowRoot!.querySelector("[data-test=bar]")!;
      expect.soft(notice()!.message).toBe(message);
      expect(notice()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        bar.getBoundingClientRect().bottom,
      );
    }
    expect(editor(screen)?.open).toBeFalsy();
    expect(location.pathname).toBe(url.split("/shift/")[0]);
    expect(replace.mock.calls).toHaveLength(2);
    if (rights.length === 1)
      expect(request.mock.calls.some(([u]) => u.includes("/staffing/rota?"))).toBe(false);
    notice()!.dispatchEvent(new CustomEvent("wt-close"));
    await expect.poll(notice).toBeNull();
  },
);

it.each([
  ["changed", "shift.changed", null],
  ["gone", "shift.changed", "This shift is no longer available."],
  ["gone", "shift.not_found", "This shift is no longer available."],
  ["published", "shift.changed", "This week is already published."],
] as const)(
  "Reload after a refused save shows the shift as it is now: %s, %s",
  async (now, code, notice) => {
    let later = false;
    const { screen, request } = await mount(
      shiftWeek + "station%3Akitchen/shift/filled",
      managers,
      (date) => {
        const read = rotaWeek(date);
        if (!later) return read;
        if (now === "changed")
          Object.assign(read.shifts[0]!, {
            personId: "marc",
            area: { kind: "department", id: "restaurant" },
            revision: "filled-changed",
          });
        if (now === "gone") {
          read.shifts = read.shifts.filter((s) => s.shiftId !== "filled");
          read.days[1]!.areas[0]!.match.slots[0]!.status = { kind: "unfilled" };
        }
        if (now === "published") read.version!.status = "published";
        return read;
      },
    );
    await expect.poll(() => editor(screen)?.open).toBe(true);
    const root = () => editor(screen)!.shadowRoot!;
    const input = (name: string) =>
      root().querySelector<HTMLElement & { value: string }>(`[name=${name}]`)!;
    input("startsAt").dispatchEvent(new CustomEvent("wt-change", { detail: { value: "08:00" } }));
    await editor(screen)!.updateComplete;
    later = true;
    const answer = request.getMockImplementation()!;
    request.mockImplementation(async (path) => {
      if (path.includes("/rota/shifts/")) throw { code };
      return answer(path);
    });
    root().querySelector<HTMLElement>("[data-test=save]")!.click();
    await expect.poll(() => root().querySelector("[data-reload]")).toBeTruthy();
    root().querySelector<HTMLElement>("[data-reload]")!.focus();
    root().querySelector<HTMLElement>("[data-reload]")!.click();
    if (notice === null) {
      await expect.poll(() => root().querySelector("[data-reload]")).toBeNull();
      await expect
        .poll(() => location.pathname)
        .toBe(shiftWeek + "department%3Arestaurant/shift/filled");
      expect(editor(screen)!.open).toBe(true);
      expect([input("personId").value, input("startsAt").value]).toEqual(["marc", "09:00"]);
      await expectHeadingFocused(screen);
    } else {
      await expect.poll(() => screen.shadowRoot!.querySelector("wt-banner")?.message).toBe(notice);
      await expect.poll(() => location.pathname).toBe(shiftWeek + "station%3Akitchen");
      expect(editor(screen)!.open).toBe(false);
      expect(screen.blocksNavigation()).toBe(false);
      await expect.poll(() => screen.shadowRoot!.activeElement?.localName).toBe("h1");
    }
  },
);

it.each([
  ["changed again", null],
  ["gone", "This shift is no longer available."],
  ["published", "This week is already published."],
] as const)(
  "keeps a live update that arrives while Reload is still reading: %s",
  async (update, notice) => {
    const live = new LiveData();
    onTestFinished(() => live.clear());
    let updated = false;
    const { screen, request } = await mount(
      shiftWeek + "station%3Akitchen/shift/filled",
      managers,
      (date) => {
        const read = rotaWeek(date);
        if (!updated) return read;
        if (update === "changed again")
          Object.assign(read.shifts[0]!, { personId: "joan", revision: "filled-again" });
        if (update === "gone") {
          read.shifts = read.shifts.filter((s) => s.shiftId !== "filled");
          read.days[1]!.areas[0]!.match.slots[0]!.status = { kind: "unfilled" };
        }
        if (update === "published") read.version!.status = "published";
        return read;
      },
      "en",
      undefined,
      undefined,
      undefined,
      live,
    );
    await expect.poll(() => editor(screen)?.open).toBe(true);
    const root = () => editor(screen)!.shadowRoot!;
    const input = (name: string) =>
      root().querySelector<HTMLElement & { value: string }>(`[name=${name}]`)!;
    input("startsAt").dispatchEvent(new CustomEvent("wt-change", { detail: { value: "08:00" } }));
    await editor(screen)!.updateComplete;
    let answerReload!: (read: ReturnType<typeof rotaWeek>) => void;
    const answer = request.getMockImplementation()!;
    request.mockImplementation((async (
      path: string,
      _method: string,
      _body: unknown,
      options?: { passive: true },
    ) => {
      if (path.includes("/rota/shifts/")) throw { code: "shift.changed" };
      if (path.includes("/staffing/rota?") && !options?.passive)
        return new Promise((resolve) => (answerReload = resolve));
      return answer(path);
    }) as typeof answer);
    root().querySelector<HTMLElement>("[data-test=save]")!.click();
    await expect.poll(() => root().querySelector("[data-reload]")).toBeTruthy();
    root().querySelector<HTMLElement>("[data-reload]")!.click();
    await expect.poll(() => answerReload).toBeTruthy();

    const opened = editor(screen)!.week;
    updated = true;
    live.invalidate([{ type: "roster_versions" }]);
    await expect.poll(() => editor(screen)!.week !== opened).toBe(true);
    const newer = editor(screen)!.week;
    const older = rotaWeek();
    Object.assign(older.shifts[0]!, { personId: "marc", revision: "filled-changed" });
    answerReload(older);

    if (notice === null) {
      await expect.poll(() => root().querySelector("[data-reload]")).toBeNull();
      expect(editor(screen)!.open).toBe(true);
      expect([input("personId").value, input("startsAt").value]).toEqual(["joan", "09:00"]);
      await expectHeadingFocused(screen);
    } else {
      await expect.poll(() => screen.shadowRoot!.querySelector("wt-banner")?.message).toBe(notice);
      await expect.poll(() => location.pathname).toBe(shiftWeek + "station%3Akitchen");
      expect(editor(screen)!.open).toBe(false);
    }
    await week(screen)!.updateComplete;
    const grid = week(screen)!.shadowRoot!.querySelector<
      HTMLElement & { week: ReturnType<typeof rotaWeek> }
    >("rota-day, rota-by-role")!;
    expect(grid.week === newer).toBe(true);
    expect(screen.blocksNavigation()).toBe(false);
  },
);

it("leaves the focus where it is outside the Rota when a linked shift is gone", async () => {
  const field = document.createElement("input");
  document.body.append(field);
  onTestFinished(() => field.remove());
  field.focus();
  const { screen } = await mount(shiftWeek + "station%3Akitchen/shift/gone");
  await expect
    .poll(() => screen.shadowRoot!.querySelector("wt-banner")?.message)
    .toBe("This shift is no longer available.");
  await expect.poll(() => location.pathname).toBe(shiftWeek + "station%3Akitchen");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(document.activeElement).toBe(field);
});

it("reopens the same card after saving a shift opened by address", async () => {
  const url = shiftWeek + "everyone/by/person";
  const { screen, request } = await mount(url + "/shift/filled");
  screen.style.width = "1280px";
  await expect.poll(() => editor(screen)?.open).toBe(true);
  const guard = new NavigationGuard(window, {
    isDirty: () => Boolean(screen.blocksNavigation()),
    request: async () => "busy",
  });
  onTestFinished(() => guard.dispose());
  const answer = request.getMockImplementation()!;
  request.mockImplementation(async (path) => {
    if (path.endsWith("/rota/shifts/filled")) return;
    return answer(path);
  });
  const root = editor(screen)!.shadowRoot!;
  root
    .querySelector("[name=startsAt]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "08:00" } }));
  await editor(screen)!.updateComplete;
  root.querySelector<HTMLElement>("[data-test=save]")!.click();
  expect(screen.blocksNavigation()).toBe(true);
  await expect.poll(() => editor(screen)?.open).toBe(false);
  await expect.poll(() => location.pathname).toBe(url);
  week(screen)!
    .shadowRoot!.querySelector("rota-by-person")!
    .shadowRoot!.querySelector<HTMLElement>("[data-shift=filled]")!
    .click();
  await expect.poll(() => editor(screen)?.open).toBe(true);
});

it("keeps the typed time until Reload when another manager publishes", async () => {
  const live = new LiveData();
  onTestFinished(() => live.clear());
  let published = false;
  const url = shiftWeek + "everyone";
  const { screen, request } = await mount(
    url + "/shift/filled",
    managers,
    (date) => {
      const read = rotaWeek(date);
      if (published) read.version!.status = "published";
      return read;
    },
    "en",
    undefined,
    undefined,
    undefined,
    live,
  );
  await expect.poll(() => editor(screen)?.open).toBe(true);
  const dialog = editor(screen)!;
  const root = dialog.shadowRoot!;
  const start = () => root.querySelector<HTMLElement & { value: string }>("[name=startsAt]")!;
  start().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "08:00" } }));
  await dialog.updateComplete;
  published = true;
  live.invalidate([{ type: "roster_versions" }]);
  await expect.poll(() => dialog.week.version?.status).toBe("published");
  expect(dialog.open).toBe(true);
  const answer = request.getMockImplementation()!;
  request.mockImplementation(async (path) => {
    if (path.includes("/rota/shifts/")) throw { code: "roster.not_draft" };
    return answer(path);
  });
  root.querySelector<HTMLElement>("[data-test=save]")!.click();
  await expect.poll(() => root.querySelector("[data-reload]")).toBeTruthy();
  expect(root.querySelector("wt-form-actions")!.error).toBe(
    "This week is already published. Your changes are kept until you reload.",
  );
  expect(root.activeElement).toBe(root.querySelector("[data-test=save]"));
  expect(start().value).toBe("08:00");
  root.querySelector<HTMLElement>("[data-reload]")!.click();
  await expect.poll(() => location.pathname).toBe(url);
  expect(dialog.open).toBe(false);
  expect(screen.shadowRoot!.querySelector("wt-banner")?.message).toBe(
    "This week is already published.",
  );
});

it("a refresh cannot reopen a closing shift while Back is pending", async () => {
  const { screen, request } = await mount(shiftWeek + "everyone/by/person");
  screen.style.width = "1280px";
  const card = () =>
    week(screen)
      ?.shadowRoot?.querySelector("rota-by-person")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-shift=filled]");
  await expect.poll(card).toBeTruthy();
  card()!.click();
  await expect.poll(() => editor(screen)?.open).toBe(true);
  const back = vi.spyOn(history, "back").mockImplementation(() => {});
  onTestFinished(() => {
    back.mockRestore();
  });
  editor(screen)!.dispatchEvent(new CustomEvent("shift-saved"));
  await expect
    .poll(() => request.mock.calls.filter(([url]) => url.includes("/roster/breaches?")).length)
    .toBe(2);
  await week(screen)!.updateComplete;
  expect(back).toHaveBeenCalledTimes(1);
  expect(editor(screen)?.open).toBe(false);
});

it.each([
  [1280, "everyone/by/person", "rota-by-person"],
  [1280, "station%3Akitchen", "rota-by-role"],
  [390, "everyone", "rota-day"],
] as const)(
  "keeps day headings above the missing shift notice at %i in %s",
  async (width, area, grid) => {
    const originalViewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...originalViewport));
    await page.viewport(width, 800);
    const { screen } = await mount(shiftWeek + area + "/shift/missing");
    const heading = () =>
      week(screen)?.shadowRoot?.querySelector(grid)?.shadowRoot?.querySelector("[data-day-head]");
    await expect.poll(heading).toBeTruthy();
    const banner = screen.shadowRoot!.querySelector("wt-banner")!;
    await expect.element(page.elementLocator(banner)).toBeVisible();
    expect(banner.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      heading()!.getBoundingClientRect().bottom,
    );
  },
);

it("replaces a missing shift notice when Change week fails", async () => {
  const { screen } = await mount(shiftWeek + "everyone/shift/missing", managers, (date) => {
    const read = rotaWeek(date);
    read.version = { id: "pub", status: "published", changedSincePublished: false };
    return read;
  });
  const linked = () => screen.shadowRoot!.querySelector("wt-banner");
  await expect.poll(linked).toBeTruthy();
  const view = week(screen)!;
  view.click();
  await screen.updateComplete;
  expect.soft(linked()).toBeTruthy();
  await userEvent.click(view.shadowRoot!.querySelector<HTMLElement>("[data-test=change-week]")!);
  await expect
    .poll(() => view.shadowRoot!.querySelector("wt-banner")?.message)
    .toContain("Could not change this week");
  expect(linked()).toBeNull();
  history.replaceState(null, "", shiftWeek + "everyone/shift/filled");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => linked()?.message).toBe("This week is already published.");
  expect(view.shadowRoot!.querySelector("wt-banner")).toBeNull();
});

it.each([
  ["season", "This season is no longer available."],
  ["special-day", "This special day is no longer available."],
])("replaces a deleted %s with Month and a reason", async (kind, message) => {
  const origin = "/rota/view/month/month/2026-12/area/station%3Akitchen";
  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => {
    replace.mockRestore();
  });
  const { screen } = await mount(origin + "/painter/" + kind + "/" + kind + "/gone");
  await expect.poll(() => screen.shadowRoot!.querySelector("wt-banner")?.message).toBe(message);
  expect(location.pathname + location.search).toBe(origin);
  expect(replace.mock.calls.at(-1)?.[2]).toBe(origin);
  expect(month(screen)).toBeTruthy();
  expect(screen.shadowRoot!.querySelector("staffing-" + kind + "-painter")).toBeNull();
  const headings = () => month(screen)?.shadowRoot?.querySelector("thead");
  await expect.poll(headings).toBeTruthy();
  const banner = screen.shadowRoot!.querySelector("wt-banner")!;
  await expect.element(page.elementLocator(banner)).toBeVisible();
  expect(banner.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    headings()!.getBoundingClientRect().bottom,
  );
});

it("starts by Role for Everyone, remembers explicit choices and keeps links separate", async () => {
  localStorage.clear();
  onTestFinished(() => localStorage.clear());
  let { screen } = await mount("/rota");
  const root = () => week(screen)?.shadowRoot;
  const by = () =>
    root()?.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "wt-segmented-control[name=by]",
    );
  const area = () =>
    root()?.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=area]");
  await expect.poll(() => area()?.value).toBe("everyone");
  expect(by()?.value).toBe("role");
  await page.elementLocator(by()!).getByRole("radio", { name: "Person" }).click();
  await expect.poll(() => location.pathname).toContain("/by/person");
  area()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "station:kitchen" } }));
  await expect.poll(() => location.pathname).toContain("/area/station%3Akitchen/by/person");
  await choose(screen, "Month");
  expect(location.pathname).toContain("/by/person");
  await choose(screen, "Week");
  await expect.poll(() => by()?.value).toBe("person");
  cleanup();
  ({ screen } = await mount("/rota/view/week/area/department%3Arestaurant/by/role"));
  await expect.poll(() => area()?.value).toBe("department:restaurant");
  expect(by()?.value).toBe("role");
  cleanup();
  ({ screen } = await mount("/rota"));
  await expect.poll(() => area()?.value).toBe("station:kitchen");
  expect(by()?.value).toBe("person");
  cleanup();
  ({ screen } = await mount("/rota", managers, (date) => {
    const read = rotaWeek(date);
    read.areas.shift();
    return read;
  }));
  await expect.poll(() => area()?.value).toBe("everyone");
  expect(by()?.value).toBe("person");
});

it.each(["area", "layout"])("Back restores the first view after choosing %s", async (control) => {
  localStorage.clear();
  onTestFinished(() => localStorage.clear());
  const { screen } = await mount("/rota");
  const area = () =>
    week(screen)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox");
  const by = () =>
    week(screen)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "[name=by]",
    );
  await expect.poll(() => area()?.value).toBe("everyone");
  if (control === "area")
    area()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "station:kitchen" } }));
  else await page.elementLocator(by()!).getByRole("radio", { name: "Person" }).click();
  await expect
    .poll(() => location.pathname)
    .toContain(control === "area" ? "station%3Akitchen" : "by/person");
  history.back();
  await expect.poll(() => location.pathname).toContain("/area/everyone/by/role");
  expect(area()?.value).toBe("everyone");
  expect(by()?.value).toBe("role");
});

it("keeps the selected area when opening a person's shift elsewhere", async () => {
  const { screen } = await mount(
    shiftWeek + "department%3Arestaurant/by/person/shift/filled",
    managers,
    (w) => {
      const read = rotaWeek(w);
      read.shifts.push({
        ...read.shifts[2]!,
        personId: "ana",
        shiftId: "bar",
        area: read.areas[1]!.area,
      });
      return read;
    },
  );
  await expect.poll(() => editor(screen)?.open).toBe(true);
  expect(location.pathname).toBe(shiftWeek + "department%3Arestaurant/by/person/shift/filled");
});

it("Back twice restores Role when a manager changes week before choosing Person", async () => {
  localStorage.clear();
  onTestFinished(() => localStorage.clear());
  const { screen } = await mount("/rota");
  const root = () => week(screen)?.shadowRoot;
  const by = () =>
    root()?.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>("[name=by]");
  await expect.poll(() => by()?.value).toBe("role");
  root()!.querySelector<HTMLElement>("[data-step=next]")!.click();
  await expect.poll(() => week(screen)?.week).toBe("2026-12-21");
  await page.elementLocator(by()!).getByRole("radio", { name: "Person" }).click();
  await expect.poll(() => by()?.value).toBe("person");
  history.back();
  await expect.poll(() => by()?.value).toBe("role");
  history.back();
  await expect.poll(() => week(screen)?.week).toBe("2026-12-14");
  expect(by()?.value).toBe("role");
});

it("keeps a linked Person layout across week steps with nothing saved", async () => {
  localStorage.clear();
  const { screen } = await mount(
    "/rota/view/week/week/2026-11-30/area/station%3Akitchen/by/person",
  );
  await expect.poll(() => week(screen)?.layout).toBe("person");
  week(screen)!.renderRoot.querySelector<HTMLElement>("[data-step=next]")!.click();
  await expect.poll(() => week(screen)?.week).toBe("2026-12-07");
  expect(location.pathname).toContain("/by/person");
  expect(week(screen)?.layout).toBe("person");
});

it.each([1280, 390])("reads and reveals weekly pay only while permitted at %i", async (width) => {
  await page.viewport(width, 844);
  onTestFinished(() => page.viewport(1280, 800));
  const area = width === 390 ? "station%3Akitchen" : "everyone";
  const { screen, request } = await mount(`/rota/view/week/week/2026-11-30/area/${area}/by/person`);
  const reads = () =>
    request.mock.calls.flatMap(([url]) => (url.includes("/roster/cost?") ? [url] : []));
  const grid = () =>
    week(screen)?.shadowRoot?.querySelector(width === 390 ? "rota-day" : "rota-by-person")
      ?.shadowRoot;
  const menu = () =>
    grid()?.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-person="ana"] wt-row-actions',
    );
  await expect.poll(() => menu()?.firstElementChild?.textContent?.trim()).toBe("Hours this week…");
  expect(reads()).toEqual([]);
  screen.permissions = [...managers, "staff_pay.manage"];
  const url = "/management-api/roster/cost?period=2026-11-30";
  await expect.poll(reads).toEqual([width === 390 ? url + "&area=station%3Akitchen" : url]);
  await userEvent.click(menu()!.shadowRoot!.querySelector('[part="trigger"]')!);
  await userEvent.click(menu()!.firstElementChild!);
  const total = () =>
    grid()
      ?.querySelector("rota-cost")
      ?.shadowRoot?.querySelector("wt-sum-lines[total]")
      ?.getAttribute("total");
  await expect.poll(total).toBe("€123.45");
  screen.permissions = managers;
  await expect.poll(() => menu()?.firstElementChild?.textContent?.trim()).toBe("Hours this week…");
  expect(grid()?.querySelector("rota-cost")).toBeTruthy();
  expect(total()).toBeUndefined();
});

it.each([1280, 390])(
  "filters week and day costs, keeping the person's whole week at %i",
  async (width) => {
    await page.viewport(width, 844);
    onTestFinished(() => page.viewport(1280, 800));
    const { screen } = await mount("/rota/view/week/week/2026-11-30/area/everyone/by/person", [
      ...managers,
      "staff_pay.manage",
    ]);
    const root = () => week(screen)?.shadowRoot;
    const grid = () => root()?.querySelector("rota-by-person")?.shadowRoot;
    const weekly = () => root()?.querySelector("rota-figure")?.shadowRoot;
    const daily = () =>
      (width === 390 ? root()?.querySelector("rota-day")?.shadowRoot : grid())?.querySelector(
        "rota-figure[day]",
      )?.shadowRoot;
    await expect.poll(() => weekly()?.querySelector("button")?.textContent?.trim()).toBe("€303.00");
    expect
      .soft(weekly()?.querySelector("rota-popup")?.textContent?.replace(/\s+/g, " "))
      .toContain("Staff cost · Everyone");
    if (width === 390) {
      expect(weekly()?.querySelector("small")?.textContent).toBe("Without 3 people");
      expect(daily()).toBeFalsy();
      expect(weekly()!.querySelector("button")!.getBoundingClientRect().right).toBeCloseTo(
        weekly()!.host.getBoundingClientRect().right,
        0,
      );
      const label = document.createRange();
      label.selectNodeContents(
        Array.from(weekly()!.childNodes).find(
          (node) => node.textContent?.trim() === "Staff cost, whole week",
        )!,
      );
      expect(label.getBoundingClientRect().left).toBeCloseTo(
        weekly()!.host.getBoundingClientRect().left,
        0,
      );
      const note = weekly()!.querySelector("small")!;
      const gapAbove = note.getBoundingClientRect().top - label.getBoundingClientRect().bottom;
      const gapBelow =
        root()!.querySelector("rota-day")!.getBoundingClientRect().top -
        note.getBoundingClientRect().bottom;
      expect.soft(getComputedStyle(note).fontSize).toBe("12px");
      expect.soft(gapBelow).toBeGreaterThan(gapAbove);
      expect.soft(gapBelow).toBeGreaterThanOrEqual(12);
      await userEvent.click(root()!.querySelector('[data-day="2026-12-01"]')!);
    }
    await expect.poll(() => daily()?.querySelector("button")?.textContent?.trim()).toBe("€65.00");
    if (width === 1280) {
      expect
        .soft(daily()!.querySelector("button")!.getBoundingClientRect().left)
        .toBeCloseTo(daily()!.host.getBoundingClientRect().left, 0);
      for (const figure of [daily()!.querySelector("button")!, grid()!.querySelector(".cost")!]) {
        const style = getComputedStyle(figure);
        expect.soft(style.fontSize).toBe("12px");
        expect.soft(style.fontWeight).toBe("400");
        expect.soft(style.fontVariantNumeric).toContain("tabular-nums");
        expect(figure.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      }
    }
    root()!
      .querySelector("wt-combobox[name=area]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "station:kitchen" } }));
    for (const [get, amount] of [
      [weekly, "€202.00"],
      [daily, "€45.00"],
    ] as const) {
      await expect.poll(() => get()?.querySelector("button")?.textContent?.trim()).toBe(amount);
      const button = get()!.querySelector("button")!;
      expect(button.getAttribute("aria-label")).toContain(
        get === weekly ? "Staff cost, whole week" : "Staff cost, Tuesday 1 December",
      );
      await userEvent.click(button);
      const popup = get()!.querySelector("rota-popup")!;
      await expect.poll(() => popup.shown).toBe(true);
      if (get === daily) expect(popup.querySelector("strong")?.textContent).toBe("Tue 1 Dec");
      expect.soft(popup.textContent?.replace(/\s+/g, " ")).toContain("Staff cost · Kitchen");
      expect
        .soft(
          popup.querySelector("rota-cost")?.shadowRoot?.querySelector("wt-sum-lines")?.totalLabel,
        )
        .toBe("Total");
      expect(
        popup.querySelector("rota-cost")?.shadowRoot?.querySelector("wt-sum-lines")?.total,
      ).toBe(amount);
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => get()?.activeElement).toBe(button);
    }
    if (width === 390)
      expect(weekly()?.querySelector("small")?.textContent).toBe("Without Ibra: no contract");
    if (width === 1280)
      expect(grid()?.querySelector('[data-person="ana"] .cost')?.textContent?.trim()).toBe(
        "€123.45",
      );
    screen.permissions = managers;
    await expect.poll(weekly).toBeUndefined();
    expect(daily()).toBeUndefined();
  },
);

it("keeps the phone exclusion without leaving an empty figure beside Publish", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(1280, 800));
  const { screen, request } = await mount(
    "/rota/view/week/week/2026-11-30/area/everyone/by/person",
  );
  const read = request.getMockImplementation()!;
  request.mockImplementation(async (url) => {
    if (!url.includes("/roster/cost?")) return read(url);
    const excluded: Cost = {
      totalCents: 0,
      lines: [],
      leftOut: [{ personId: "ana", reason: "no_pay" }],
    };
    return { week: excluded, days: { "2026-12-01": excluded }, people: { ana: excluded } };
  });
  screen.permissions = [...managers, "staff_pay.manage"];
  const root = () => week(screen)?.shadowRoot;
  await expect
    .poll(() => root()?.querySelector("rota-figure")?.shadowRoot?.textContent)
    .toContain("Without Ana: no pay");
  await page.viewport(1280, 800);
  await expect.poll(() => root()?.querySelector("rota-by-person")).toBeTruthy();
  expect(root()?.querySelector("rota-figure")).toBeNull();
});

it("keeps shifts and reports a failed cost read without showing zero", async () => {
  const originalViewport = [window.innerWidth, window.innerHeight] as const;
  onTestFinished(() => page.viewport(...originalViewport));
  await page.viewport(1280, 800);
  const { screen, request } = await mount(
    "/rota/view/week/week/2026-11-30/area/everyone/by/person",
  );
  const root = () => week(screen)?.shadowRoot;
  const shift = () =>
    root()?.querySelector("rota-by-person")?.shadowRoot?.querySelector('[data-shift="filled"]');
  await expect.poll(shift).toBeTruthy();
  const read = request.getMockImplementation()!;
  request.mockImplementation(async (url) => {
    if (url.includes("/roster/cost?")) throw new Error("offline");
    return read(url);
  });
  screen.permissions = [...managers, "staff_pay.manage"];
  await expect.poll(() => root()?.textContent).toContain("Staff cost could not be loaded");
  expect(shift()).toBeTruthy();
  expect(root()?.textContent).not.toContain("€0.00");
  applyTokens(screen);
  await page.viewport(390, 844);
  await expect.poll(() => root()?.querySelector("rota-day")).toBeTruthy();
  const day = root()!.querySelector("rota-day")!;
  expect
    .soft(
      day.getBoundingClientRect().top - day.previousElementSibling!.getBoundingClientRect().bottom,
    )
    .toBeCloseTo(12, 0);
  await page.viewport(1280, 800);
  await expect.poll(shift).toBeTruthy();
  const grid = root()!.querySelector("rota-by-person")!.shadowRoot!;
  const menu = grid.querySelector('[data-person="ana"] wt-row-actions')!;
  await userEvent.click(menu.shadowRoot!.querySelector('[part="trigger"]')!);
  await userEvent.click(menu.firstElementChild!);
  const popup = grid.querySelector("rota-popup")!;
  await expect.poll(() => popup.shown).toBe(true);
  expect(popup.textContent).toContain("Staff cost could not be loaded.");
  const failure = popup.querySelector('[role="status"]')!;
  expect
    .soft(
      failure.getBoundingClientRect().top -
        popup.querySelector("rota-cost")!.getBoundingClientRect().bottom,
    )
    .toBeCloseTo(12, 0);
  expect(popup.querySelector(".cost-context")?.textContent?.trim().replace(/\s+/g, " ")).toBe(
    "30 Nov – 6 Dec 2026",
  );
  screen.permissions = managers;
  await expect.poll(() => popup.textContent).not.toContain("Staff cost");
  expect(popup.textContent?.replace(/\s+/g, " ")).toContain("30 Nov – 6 Dec 2026");
});

it.each([
  [0, "Ibra has no contract", "is"],
  [1, "Ana and Ibra have no contract", "are"],
  [3, "4 people have no contract", "are"],
] as const)(
  "explains the Role omission only with pay access for %s additional people",
  async (extra, subject, verb) => {
    const originalViewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...originalViewport));
    await page.viewport(1280, 800);
    const { screen } = await mount(
      "/rota/view/week/week/2026-11-30/area/everyone/by/role",
      [...managers, "staff_pay.manage"],
      (date) => {
        const read = rotaWeek(date);
        read.people.find((person) => person.personId === "ibra")!.plannedMinutes = 120;
        for (const person of read.people.slice(0, extra)) person.contractedMinutes = null;
        return read;
      },
    );
    const note = () =>
      week(screen)?.shadowRoot?.querySelector("[data-test=missing-contracts]")?.textContent?.trim();
    await expect.poll(note).toBe(`${subject}, and ${verb} not in the staff cost.`);
    screen.permissions = managers;
    await expect.poll(note).toBe(`${subject}.`);
  },
);

it("reads the pressed occurrence in Staffing and passes it to Opening hours", async () => {
  const address = STAFFING_DASHBOARD.calendarPainter![0]!.path({
    kind: "special-day",
    id: "sd-eve",
    month: "2027-12",
    date: "2027-12-24",
  });
  const { request, screen } = await mount(address);
  await page.getByRole("radio", { name: "Opening hours", exact: true }).click();
  expect
    .soft(request.mock.calls.map(([url]) => url))
    .toContain("/management-api/staffing/special-days/sd-eve?date=2027-12-24");
  expect(location.pathname).toContain("/occurrence/2027-12-24");
  screen.remove();
  await mount(address, managers, rotaWeek, "en", [
    {
      id: "online",
      order: 20,
      labelKey: "Online booking",
      readPermission: "venue.view",
      path: ({ date }) => "/opening-hours/view/online/date/" + date,
    },
  ]);
  await page.getByRole("radio", { name: "Online booking" }).click({ timeout: 2000 });
  expect(location.pathname).toContain("/date/2027-12-24");
});

const sick = {
  personId: "ana",
  displayName: "Ana",
  kind: "sick_leave",
  startsOn: "2026-11-29",
  endsOn: "2026-12-03",
} as const;
const holiday = { ...sick, kind: "holiday", startsOn: "2026-01-01", endsOn: "2026-01-04" } as const;
const leaveUrl = "/rota/view/week/week/2026-11-30/by/person/leave/sick";

it("reopens sick leave by address and saves the shorter booking from the phone", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(1280, 800));
  const { screen, request } = await mount(leaveUrl, managers, (date) => {
    const read = rotaWeek(date);
    read.absences.push({ ...sick, id: "sick" });
    return read;
  });
  const root = () => screen.shadowRoot!.querySelector("wt-change-leave")?.shadowRoot;
  await expect.poll(() => root()?.querySelector("wt-modal")?.heading).toBe("Change sick leave");
  const guard = new NavigationGuard(window, {
    isDirty: () => Boolean(screen.blocksNavigation()),
    request: async () => "busy",
  });
  onTestFinished(() => guard.dispose());
  expect.soft(request.mock.calls.some(([url]) => url.includes("/absences/"))).toBe(false);
  const input = root()!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
  input.value = "2026-11-30";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await expect.poll(() => root()?.querySelector("wt-sum-lines")?.lines[0]?.value).toBe("3 days");
  root()!.querySelector<HTMLElement>("[data-save]")!.click();
  expect.soft(screen.blocksNavigation()).toBe(true);
  await expect.poll(() => location.pathname).toBe(leaveUrl.split("/leave/")[0]);
  await expect
    .poll(() => screen.shadowRoot!.querySelector("wt-toast:popover-open")?.getAttribute("popover"))
    .toBe("manual");
  expect(request).toHaveBeenCalledWith("/management-api/absences/sick/change", "POST", {
    startsOn: sick.startsOn,
    endsOn: sick.endsOn,
    lastDay: "2026-11-30",
    changeId: expect.any(String),
  });
  await expect
    .poll(() =>
      week(screen)
        ?.shadowRoot?.querySelector("rota-day")
        ?.shadowRoot?.querySelector('a[href*="/leave/sick"]')
        ?.textContent.trim(),
    )
    .toBe("Change sick leave…");
  const grid = week(screen)!.shadowRoot!;
  const foot = grid.querySelector(".foot")!;
  const message = () => screen.shadowRoot!.querySelector("wt-toast:popover-open");
  expect
    .soft(foot.getBoundingClientRect().top - message()!.getBoundingClientRect().bottom)
    .toBeGreaterThanOrEqual(12);
  grid
    .querySelector("rota-day")!
    .shadowRoot!.querySelector<HTMLElement>('a[href*="/leave/sick"]')!
    .click();
  await expect.poll(() => root()?.querySelector("wt-input")).toBeTruthy();
  expect(message()).toBeNull();
});

it("never loads a leave address with venue access alone", async () => {
  const { screen, request } = await mount(leaveUrl, ["venue.view"]);
  await expect.poll(() => month(screen)).toBeTruthy();
  expect(request.mock.calls.some(([url]) => url.includes("/absences/"))).toBe(false);
  expect(screen.shadowRoot!.querySelector("wt-change-leave")).toBeNull();
});

it("opens from the person menu and shows January's balance in a December week", async () => {
  await page.viewport(1280, 800);
  const { screen } = await mount(
    "/rota/view/week/week/2025-12-29/area/everyone/by/person",
    managers,
    (date) => {
      const r = rotaWeek(date);
      r.absences.push({ ...holiday, id: "january" });
      return r;
    },
  );
  const link = () =>
    week(screen)
      ?.shadowRoot?.querySelector("rota-by-person")
      ?.shadowRoot?.querySelector<HTMLElement>('a[href*="/leave/january"]');
  await expect.poll(link).toBeTruthy();
  const menu = link()!.closest("wt-row-actions")!;
  const trigger = menu.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
  trigger.click();
  link()!.click();
  const root = () => screen.shadowRoot!.querySelector("wt-change-leave")?.shadowRoot;
  await expect.poll(() => root()?.querySelector("wt-input")).toBeTruthy();
  const input = root()!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
  input.value = "2026-01-02";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await expect.poll(() => root()?.querySelector("wt-sum-lines")).toBeTruthy();
  expect.soft(root()!.querySelector("wt-sum-lines")!.total).toBe("22 days");
  root()!.querySelector<HTMLElement>("[data-save]")!.click();
  await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
});

it("returns a stale leave link to its week and explains the failure", async () => {
  const { screen } = await mount(leaveUrl);
  await expect.poll(() => location.pathname).toBe(leaveUrl.split("/leave/")[0]);
  const banner = screen.shadowRoot!.querySelector("wt-banner")!;
  await expect.element(page.elementLocator(banner)).toBeVisible();
  expect(banner.message.trim()).not.toBe("");
  expect(screen.shadowRoot!.querySelector("wt-change-leave")).toBeNull();
});

it("groups thousands of hours with a space in Galician", async () => {
  const { screen } = await mount(
    "/rota/view/year/year/2027",
    managers,
    rotaWeek,
    "gl-ES",
    undefined,
    {
      hasContracts: true,
      required: 600,
      contracted: 1183 * 60,
    },
  );
  const root = () => screen.renderRoot.querySelector("staffing-year")?.shadowRoot;
  await expect.poll(() => root()?.querySelector("table")?.textContent).toContain("1\u00a0183 h");
});

it("compares seasons and steps by calendar year from Month", async () => {
  const { screen, request } = await mount("/rota/view/month/month/2027-01");
  expect(control(screen).options.map((option) => option.value)).toEqual(["week", "month", "year"]);
  await choose(screen, "Year");
  const year = () => screen.renderRoot.querySelector("staffing-year")!;
  await expect
    .poll(() => request.mock.calls.map(([url]) => url))
    .toContain("/management-api/staffing/year?year=2027");
  await expect.element(page.elementLocator(year()).getByText("2 h short").first()).toBeVisible();
  expect(year().shadowRoot!.textContent).toContain("1 h spare");
  await page.elementLocator(year()).getByRole("button", { name: "Next year" }).click();
  await expect.poll(() => location.pathname).toContain("/view/year/year/2028");
  await page.elementLocator(year()).getByRole("button", { name: "Today" }).click();
  await expect.poll(() => location.pathname).toContain("/view/year/year/2026");
  await choose(screen, "Week");
  await expect.poll(() => week(screen)?.week).toBe("2026-12-14");
});

it("keeps a Year link on Month for venue readers", async () => {
  const { screen, request } = await mount("/rota/view/year/year/2027", ["venue.view"]);
  await expect.poll(() => month(screen)).toBeTruthy();
  expect(request.mock.calls.some(([url]) => url.includes("/staffing/year"))).toBe(false);
});

it("gives each season and the total their own table on a phone", async () => {
  const { screen } = await mount("/rota/view/year/year/2027", ["schedule.manage"]);
  screen.style.width = "390px";
  const tables = () =>
    screen.renderRoot.querySelector("staffing-year")?.shadowRoot?.querySelectorAll("table");
  await expect.poll(() => tables()?.length).toBe(3);
  const [summer, winter, total] = Array.from(tables()!);
  expect(summer!.tHead!.innerText).toContain("Required");
  expect(summer!.tBodies[0]!.rows[0]!.innerText).toContain("2 h short");
  expect(summer!.innerText).toContain("2 h short");
  expect(winter!.innerText).toContain("3 h spare");
  expect(total!.innerText).toContain("1 h spare");
  expect(screen.scrollWidth).toBeLessThanOrEqual(390);
  screen.style.width = "1280px";
  await expect.poll(() => tables()?.length).toBe(1);
});

it.each([
  { hasContracts: false, required: 600, contracted: 0, link: "/contracts", figure: "10 h" },
  {
    hasContracts: true,
    required: 0,
    contracted: 480,
    link: "/rota/view/month/month/2027-06/painter/season/season/summer",
    figure: "8 h",
  },
  { hasContracts: true, required: 600, contracted: 0, link: undefined, figure: "10 h short" },
])("shows the available hours and only the missing setup link for $figure", async (data) => {
  const { screen } = await mount(
    "/rota/view/year/year/2027",
    managers,
    rotaWeek,
    "en",
    undefined,
    data,
  );
  const root = () => screen.renderRoot.querySelector("staffing-year")?.shadowRoot;
  await expect.poll(() => root()?.querySelector("table")?.innerText).toContain(data.figure);
  expect(Array.from(root()!.querySelectorAll("a"), (a) => a.pathname)).toEqual(
    data.link ? [data.link] : [],
  );
  if (data.link?.startsWith("/rota")) expect(root()!.querySelector("a")!.search).toContain("back=");
  if (data.link) {
    expect(root()!.textContent).toContain("for these dates.");
    expect(root()!.querySelector("table")!.innerText).toContain("—");
    expect(root()!.textContent).not.toMatch(/short|spare/);
  }
});

it("opens this year from the week that began in December", async () => {
  const { screen } = await mount(
    "/rota/view/week/week/2026-12-28",
    managers,
    rotaWeek,
    "en",
    undefined,
    undefined,
    "2027-01-01T12:00:00Z",
  );
  await expect
    .poll(() => screen.renderRoot.querySelector("[data-test=staffing-needs]"))
    .toBeTruthy();
  await choose(screen, "Year");
  await expect.poll(() => location.pathname).toContain("/view/year/year/2027");
});

it("keeps the comparison beside a failed live refresh", async () => {
  const live = new LiveData();
  const { screen, request } = await mount(
    "/rota/view/year/year/2027",
    managers,
    rotaWeek,
    "en",
    undefined,
    undefined,
    now,
    live,
  );
  const root = () => screen.renderRoot.querySelector("staffing-year")?.shadowRoot;
  await expect.poll(() => root()?.textContent).toContain("2 h short");
  request.mockRejectedValueOnce({ code: "unknown" });
  live.invalidate([{ type: "staffing_blocks" }]);
  await live.settled(["staffing:year:2027"]);
  await expect.poll(() => root()?.textContent).toContain("could not be loaded");
  expect(root()?.textContent).toContain("2 h short");
  expect(root()?.textContent).toContain("The rota year could not be loaded.");
  screen.style.setProperty("--wt-opacity-disabled", "0.45");
  const kept = root()!.querySelector(".read-kept-content")!;
  expect(kept.textContent).toContain("2 h short");
  expect(getComputedStyle(kept).opacity).toBe("0.45");
  request.mockRejectedValueOnce({ code: "unknown" });
  const retry = () => root()?.querySelector<HTMLElement>("[data-first-read-retry]");
  const button = retry()!;
  button.shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  await live.settled(["staffing:year:2027"]);
  await expect.poll(() => root()?.activeElement).toBe(retry());
});

it("shows a wait and then an explanation for a year with no seasons left", async () => {
  const { screen, request } = await mount("/rota/view/year/year/2027");
  const year = () => screen.renderRoot.querySelector("staffing-year")!;
  await expect.poll(() => year()?.shadowRoot?.textContent).toContain("2 h short");
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  request.mockImplementationOnce(async () => {
    await wait;
    return { seasons: [], roles: [], hasContracts: false, people: [] };
  });
  await page.elementLocator(year()).getByRole("button", { name: "Previous year" }).click();
  try {
    await expect.poll(() => year().shadowRoot?.querySelector("wt-placeholder")).toBeTruthy();
  } finally {
    finish();
  }
  await expect
    .poll(() => year().shadowRoot?.querySelector("wt-card [role=status]")?.textContent)
    .toContain("No seasons remain in 2026.");
});

it("leaves Winter and the total open when only Summer has staffing", async () => {
  const { screen } = await mount("/rota/view/year/year/2027", managers, rotaWeek, "en", undefined, {
    required: 600,
    contracted: 480,
    hasContracts: true,
    partial: true,
  });
  const root = () => screen.renderRoot.querySelector("staffing-year")?.shadowRoot;
  await expect.poll(() => root()?.querySelector("a")?.pathname).toContain("/season/winter");
  expect(root()!.textContent).toContain("required in Winter.");
  expect(root()!.textContent).toContain("2 h short");
  expect(root()!.textContent).not.toContain("spare");
  expect(root()!.textContent!.match(/—/g)).toHaveLength(4);
});

it("lists Runner 6 before Runner 12 in the year", async () => {
  const { screen, request } = await mount("/rota/view/year/year/2027", ["schedule.manage"]);
  screen.style.width = "390px";
  const year = () => screen.renderRoot.querySelector("staffing-year")!;
  await expect.poll(() => year()?.shadowRoot?.textContent).toContain("2 h short");
  request.mockImplementationOnce(async () => ({
    seasons: [],
    roles: [],
    today: "2026-12-16",
    hasContracts: false,
    people: ["Runner 12", "Runner 6"].map((name) => ({
      personId: name,
      name,
      fullTimeMonths: [],
      ordinaryMinutes: 600,
      extraMinutes: 0,
      balance: null,
      contractMinutes: 60000,
      limitMinutes: null,
      holidays: { used: 0, total: 30, carried: 0 },
    })),
  }));
  await page.elementLocator(year()).getByRole("button", { name: "Previous year" }).click();
  const names = () =>
    Array.from(year().shadowRoot!.querySelectorAll("h3"), (heading) => heading.textContent);
  await expect.poll(names).toHaveLength(2);
  expect(names()).toEqual(["Runner 6", "Runner 12"]);
});

it("keeps each person's booked and carried holidays in past years on desktop and phone", async () => {
  const { screen, request } = await mount(
    "/rota/view/year/year/2027",
    ["schedule.manage"],
    undefined,
    "en",
    undefined,
    undefined,
    "2026-12-15T12:00:00Z",
  );
  screen.style.width = "1280px";
  const year = () => screen.renderRoot.querySelector("staffing-year")!;
  await expect.poll(() => year()?.shadowRoot?.textContent).toContain("2 h short");
  request.mockImplementationOnce(async () => ({
    seasons: [],
    roles: [],
    today: "2026-12-16",
    hasContracts: false,
    people: [
      {
        personId: "a",
        name: "Alex",
        fullTimeMonths: [],
        ordinaryMinutes: 36300,
        extraMinutes: 1560,
        balance: {
          totalMinutes: 2640,
          owed: [
            { minutes: 1560, by: "2027-06-30" },
            { minutes: 1080, by: "2027-05-31" },
          ],
        },
        contractMinutes: 108000,
        limitMinutes: 10800,
        holidays: { used: 18, total: 30, carried: 4 },
      },
      {
        personId: "b",
        name: "Sam",
        fullTimeMonths: [{ month: "2026-07", minutes: 10800, fullTimeMinutes: 10629 }],
        ordinaryMinutes: 12000,
        extraMinutes: 120,
        balance: null,
        contractMinutes: 54000,
        limitMinutes: null,
        holidays: { used: 10, total: 24, carried: 0 },
      },
      ...[
        { name: "Kim", totalMinutes: 0, extraMinutes: 0, by: null },
        { name: "Jo", totalMinutes: -1620, extraMinutes: 0, by: null },
        { name: "Lee", totalMinutes: 180, extraMinutes: 540, by: "2026-12-15" },
        { name: "Pat", totalMinutes: 120, extraMinutes: 660, by: "2027-01-13" },
        { name: "amy", totalMinutes: 0, extraMinutes: 601, by: null },
      ].map(({ name, totalMinutes, extraMinutes, by }) => ({
        personId: name,
        ...(name === "Kim" && { since: "2026-11-01" }),
        name,
        fullTimeMonths:
          name === "amy" ? [{ month: "2026-08", minutes: 10630, fullTimeMinutes: 10629 }] : [],
        ordinaryMinutes: name === "amy" ? 10029 : 600,
        extraMinutes,
        balance: { totalMinutes, owed: by ? [{ minutes: totalMinutes, by }] : [] },
        contractMinutes: 60000,
        limitMinutes: 600,
        holidays: {
          used: 0,
          total: 30,
          carried: 0,
          ...(name === "Kim" && { unknown: 2026, countFrom: "2026-11-01" }),
          ...(name === "Pat" && { used: 5, unknown: 2025, countFrom: "2025-11-01" }),
        },
      })),
    ],
  }));
  await page.elementLocator(year()).getByRole("button", { name: "Previous year" }).click();
  const root = year().shadowRoot!;
  const table = () => root.querySelector("wt-data-table")?.shadowRoot;
  await expect.poll(() => table()?.textContent ?? "").toContain("18 / 30 + 4 days");
  expect.soft(table()!.textContent).toContain("Person");
  expect.soft(table()!.textContent).toContain("Since 1");
  expect.soft(table()!.textContent).toContain("Days left of 2026 not known");
  expect.soft(table()!.textContent).toContain("Days left of 2025 not known");
  expect.soft(table()!.textContent).toContain("5 / 30 days");
  expect(table()!.textContent).toContain("10 / 24 days");
  const owed = Array.from(table()!.querySelectorAll("td")).find((cell) =>
    cell.textContent.includes("44 h"),
  )!;
  expect.soft(owed.innerText.replaceAll("\u00a0", " ")).toContain("44 h\n18 h by 31 May 2027");
  expect.soft(root.querySelector("h2[slot=toolbar-start]")?.textContent).toBe("Each person’s year");
  screen.style.setProperty("--wt-color-text-muted", "rgb(80, 85, 90)");
  expect.soft(getComputedStyle(owed.querySelector("small")!).color).toBe("rgb(80, 85, 90)");
  const sam = Array.from(table()!.querySelectorAll("td")).find((cell) =>
    cell.textContent.includes("Sam"),
  )!;
  expect(sam.innerText.replaceAll("\u00a0", " ")).toContain(
    "Sam\nPart time, but 180 h in July. Full time is 177 h.",
  );
  const values = ["605 / 1,800 h", "26 / 180 h", "44 h", "18 h by 31 May 2027", "200 / 900 h", "—"];
  for (const value of values)
    expect.soft(table()!.textContent!.replaceAll("\u00a0", " ")).toContain(value);
  expect(root.textContent).not.toContain("No seasons remain");
  screen.style.setProperty("--wt-color-danger", "rgb(165, 20, 35)");
  screen.style.setProperty("--wt-color-warning", "rgb(180, 95, 10)");
  const checkWarnings = (cells: Element[]) => {
    const color = (text: string) => {
      const match = cells.find((el) => el.textContent.trim().replaceAll("\u00a0", " ") === text);
      expect(match, text).toBeDefined();
      return getComputedStyle(match!).color;
    };
    expect(color("Part time, but 180 h in July. Full time is 177 h.")).toBe("rgb(165, 20, 35)");
    expect(color("3 h of time off were due by 15 Dec")).toBe("rgb(165, 20, 35)");
    expect.soft(color("2 h by 13 Jan 2027")).toBe("rgb(180, 95, 10)");
    expect(color("27 h to make up")).toBe("rgb(80, 85, 90)");
    expect(color("9 / 10 h")).toBe("rgb(180, 95, 10)");
    expect(color("11 / 10 h")).toBe("rgb(165, 20, 35)");
    expect(color("10 / 10 h")).toBe("rgb(165, 20, 35)");
    expect(color("Part time, but 177 h in August. Full time is 177 h.")).toBe("rgb(165, 20, 35)");
  };
  const high = Array.from(table()!.querySelectorAll("td span")).find((el) =>
    el.textContent.includes("11 / 10"),
  )!;
  expect.soft(Number(getComputedStyle(high).fontWeight)).toBeGreaterThan(400);
  expect.soft(getComputedStyle(high).whiteSpace).toBe("nowrap");
  checkWarnings(Array.from(table()!.querySelectorAll("td span, td small")));
  screen.style.width = "900px";
  expect(table()!.querySelector("table")!.clientWidth).toBeLessThanOrEqual(900);
  screen.style.width = "390px";
  const cards = () => root.querySelectorAll("wt-sum-lines");
  await expect.poll(() => cards().length).toBe(7);
  checkWarnings(
    Array.from(cards()).flatMap((card) =>
      Array.from(card.shadowRoot!.querySelectorAll("dd:not(:has(small)), small")),
    ),
  );
  expect(Array.from(root.querySelectorAll("h3"), (h) => h.textContent)).toEqual([
    "Alex",
    "amy",
    "Jo",
    "Kim",
    "Lee",
    "Pat",
    "Sam",
  ]);
  const first = cards()[0]!.shadowRoot!;
  const deadline = first.querySelector("small")!;
  expect.soft(getComputedStyle(deadline).textAlign).toBe("end");
  const samCard = cards()[6]!.shadowRoot!;
  expect
    .soft(samCard.querySelector("small")!.clientWidth)
    .toBe(samCard.querySelector("dl")!.clientWidth);
  const dash = Array.from(samCard.querySelectorAll("dd")).find(
    (cell) => cell.textContent.trim() === "—",
  )!;
  expect.soft(getComputedStyle(dash).color).toBe("rgb(80, 85, 90)");
  const over = cards()[5]!.shadowRoot!;
  expect.soft(getComputedStyle(over.querySelectorAll("dt")[1]!).color).toBe("rgb(165, 20, 35)");
  expect
    .soft(Number(getComputedStyle(over.querySelectorAll("dd")[1]!).fontWeight))
    .toBeGreaterThan(400);
  const kim = cards()[3]!.shadowRoot!;
  expect.soft(getComputedStyle(kim.querySelectorAll("dd")[3]!).color).toBe("rgb(80, 85, 90)");
  expect.soft(kim.querySelectorAll("dt small")).toHaveLength(2);
  expect.soft(cards()[5]!.shadowRoot!.textContent).toContain("5 / 30 days");
  expect(cards()[3]!.scrollWidth).toBeLessThanOrEqual(cards()[3]!.clientWidth);
  expect(cards()[3]!.shadowRoot!.querySelectorAll("dd")[2]!.textContent).toBe("0 h");
  expect(cards()[2]!.shadowRoot!.textContent).toContain("27 h to make up");
  expect(cards()[0]!.shadowRoot!.textContent).toContain("18 / 30 + 4 days");
  expect(cards()[6]!.shadowRoot!.textContent).toContain("10 / 24 days");
  const text = Array.from(cards(), (card) => card.shadowRoot!.textContent)
    .join(" ")
    .replaceAll("\u00a0", " ");
  for (const value of values) expect(text).toContain(value);
  expect(screen.scrollWidth).toBeLessThanOrEqual(390);
});

it.each([false, true])(
  "Sunday's rest warning opens Monday on a phone (published %s)",
  async (published) => {
    const size = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(...size));
    const monday = "2026-12-07";
    const next = rotaWeek(monday);
    const shift = next.shifts[0]!;
    Object.assign(shift, {
      shiftId: "next",
      businessDay: monday,
      startsAt: monday + "T08:00:00Z",
      endsAt: monday + "T16:00:00Z",
    });
    if (published) next.version = { id: "pub", status: "published", changedSincePublished: false };
    const start = shiftWeek + "station%3Akitchen/by/role";
    const { screen } = await mount(
      start,
      managers,
      (date) => (date === monday ? next : rotaWeek(date)),
      "en",
      undefined,
      undefined,
      now,
      undefined,
      {
        around: [shift],
        breaches: [
          {
            kind: "rest_too_short",
            personId: "ana",
            shiftId: "next",
            previousShiftId: "filled",
            businessDay: monday,
            startsAt: shift.startsAt,
            startsOffsetMinutes: 60,
            restMinutes: 540,
            requiredMinutes: 720,
            source: barProfile,
          },
        ],
      },
    );
    const root = () => week(screen)!.shadowRoot!;
    await expect.poll(() => root().querySelector(".labour")).toBeTruthy();
    root().querySelector<HTMLElement>(".labour")!.click();
    await week(screen)!.updateComplete;
    const link = root().querySelector<HTMLAnchorElement>(".person-warnings a");
    expect(link).toBeTruthy();
    expect(link!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(link!.pathname).toBe(start.replace("2026-11-30", monday) + "/shift/next");
    for (const key of ["ctrlKey", "metaKey"]) {
      const event = new MouseEvent("click", { [key]: true, cancelable: true });
      link!.addEventListener(
        "click",
        (e) => {
          expect(e.defaultPrevented).toBe(false);
          e.preventDefault();
        },
        { once: true },
      );
      link!.dispatchEvent(event);
      expect(root().querySelector("[data-test=warnings]")).toHaveProperty("open", true);
    }
    link!.focus();
    await userEvent.keyboard("{Enter}");
    if (published) {
      await expect
        .poll(() => screen.shadowRoot!.querySelector("wt-banner")?.message)
        .toBe("This week is already published.");
      expect(editor(screen)?.open).toBeFalsy();
      await expect.poll(() => location.pathname).toBe(start);
      expect(screen.shadowRoot!.querySelector("wt-banner")?.message).toBe(
        "This week is already published.",
      );
    } else {
      await expect.poll(() => editor(screen)?.shiftId).toBe("next");
      expect(week(screen)).toHaveProperty("day", monday);
      const dialog = editor(screen)!.shadowRoot!;
      expect.soft(dialog.querySelector("wt-modal")!.heading).toBe("Edit shift, Mon 7 Dec");
      await expect.poll(() => dialog.querySelector("small.danger")?.textContent).toContain("9 h");
      expect(root().querySelectorAll("rota-shift-dialog")).toHaveLength(1);
      history.back();
      await expect.poll(() => location.pathname).toBe(start);
    }
    expect(root().querySelector("[data-test=warnings]")).toHaveProperty("open", false);
  },
);
