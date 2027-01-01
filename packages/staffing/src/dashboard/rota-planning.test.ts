import type { RosterBreach } from "@waitron/workforce/roster-validation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import type { WorkRulesData } from "@waitron/workforce/work-rules";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { barProfile, rotaWeek, workRules } from "../testing/rota-fixture.js";
import { StaffingApi } from "./client.js";
import "./rota-view.js";

const frames: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  frames.splice(0).forEach((f) => f.remove());
  setLocale("en");
});
const rest = {
  kind: "rest_too_short" as const,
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
async function mount(
  { clock, ...rules } = workRules(),
  week = rotaWeek(),
  around: typeof week.shifts = [],
) {
  const live = new LiveData();
  let breaches: RosterBreach[] = rules.contracts.length ? [rest] : [];
  let published = false;
  let changed = false;
  const request = vi.fn(async (path: string, method: string) => {
    if (path.includes("/rota?"))
      return {
        ...week,
        version: {
          id: "draft",
          status: published && !changed ? "published" : "draft",
          changedSincePublished: false,
        },
      };
    if (path.includes("/roster/breaches?")) return { breaches, rules, clock, around };
    if (path.endsWith("/change-week")) {
      changed = true;
      return { versionId: "draft", openSwaps: [{ swapId: "swap", fromShiftId: "filled" }] };
    }
    if (path.endsWith("/publish")) {
      published = true;
      return { breaches };
    }
    if (path.endsWith("/rota/shifts") && method === "POST") {
      breaches = [];
      return { shiftId: "new" };
    }
    throw Error(`unexpected ${method} ${path}`);
  });
  const f = document.createElement("div");
  f.style.width = "1280px";
  frames.push(f);
  document.body.append(f);
  applyTokens(f);
  const el = document.createElement("staffing-rota") as LitElement & {
    api: StaffingApi;
    week: string;
    params: Record<string, string>;
    canWrite: boolean;
    open: () => void;
  };
  el.api = new StaffingApi(request as unknown as DashboardRequest, live);
  el.week = "2026-11-30";
  el.canWrite = true;
  el.open = () => undefined;
  f.append(el);
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector("rota-by-role")).toBeTruthy());
  return {
    el,
    request,
    live,
    setPublished: () => {
      published = true;
      live.invalidate([{ type: "roster_versions" }]);
    },
    setBreaches: (value: typeof breaches) => {
      breaches = value;
    },
  };
}
const click = (root: ShadowRoot, selector: string) => {
  const button = root.querySelector<HTMLElement>(selector);
  expect(button, selector).toBeTruthy();
  button!.click();
};
describe("planning warnings and publication", () => {
  it("opens assigned and unlinked shifts from the area view with their swap marker", async () => {
    const { el } = await mount();
    const area = el.shadowRoot!.querySelector<LitElement & { week: ReturnType<typeof rotaWeek> }>(
      "rota-by-role",
    )!;
    area.week = {
      ...area.week,
      openSwaps: [{ swapId: "swap", fromShiftId: "filled", toShiftId: null }],
    };
    await area.updateComplete;
    expect(area.shadowRoot!.querySelector("[data-slot=filled]")!.textContent).toContain(
      "Open swap request",
    );
    click(area.shadowRoot!, "[data-slot=filled]");
    await el.updateComplete;
    const editor = el.shadowRoot!.querySelector<LitElement & { shiftId: string; open: boolean }>(
      "rota-shift-dialog",
    )!;
    await editor.updateComplete;
    expect(editor.open).toBe(true);
    expect(editor.shiftId).toBe("filled");
    editor.dispatchEvent(new CustomEvent("shift-close", { bubbles: true, composed: true }));
    await el.updateComplete;
    click(area.shadowRoot!, "[data-shift=unlinked]");
    await el.updateComplete;
    await editor.updateComplete;
    expect(editor.shiftId).toBe("unlinked");
  });
  it("opens published weeks read-only, creates a draft and warns once about its pending swap", async () => {
    const { el, request, setPublished } = await mount();
    setPublished();
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Published"));
    expect(el.shadowRoot!.querySelector("[data-test=publish-week]")).toBeNull();
    click(el.shadowRoot!, "[data-test=change-week]");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=publish-week]")).toBeTruthy(),
    );
    expect(request).toHaveBeenCalledWith("/management-api/staffing/rota/change-week", "POST", {
      week: "2026-11-30",
    });
    expect(el.shadowRoot!.textContent).toContain("1 swap request is open for this week");
    expect(el.shadowRoot!.textContent).toContain(
      "Open swap requests pause while the rota is in draft.",
    );
  });
  it("checks Monday against the previous Sunday in the picker and clears the warning without a contract", async () => {
    const week = rotaWeek();
    const monday = week.days[0]!;
    monday.hasHours = true;
    const [place] = week.days[4]!.areas[0]!.match.slots.splice(0, 1);
    place!.slot.businessDay = monday.businessDay;
    monday.areas[0]!.match.slots.push(place!);
    const { el } = await mount(workRules(), week, [
      {
        ...week.shifts[0]!,
        shiftId: "late",
        personId: "marc",
        businessDay: "2026-11-29",
        startsAt: "2026-11-29T17:00:00Z",
        endsAt: "2026-11-29T23:00:00Z",
      },
    ]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeTruthy(),
    );
    click(el.shadowRoot!.querySelector("rota-by-role")!.shadowRoot!, "[data-slot=empty]");
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<LitElement & { rules: WorkRulesData | null }>(
      "slot-picker",
    )!;
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "9 h rest before Mon 09:00. Bar: at least 12 h.",
    );
    expect(picker.shadowRoot!.querySelector("[data-person=joan]")!.textContent).not.toContain(
      "9 h rest",
    );
    picker.rules = workRules(undefined, {});
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelector("[data-person=marc]")!.textContent).not.toContain(
      "9 h rest",
    );
  });
  it("uses the profile's extra hours when adding a shift from a person's row", async () => {
    const week = rotaWeek();
    Object.assign(
      week.people.find((p) => p.personId === "marc")!,
      {
        contractedMinutes: 480,
        plannedMinutes: 480,
      },
    );
    const { el } = await mount(workRules({ maxExtraWeekMinutes: 420 }, { marc: 480 }), week);
    el.params = { area: "everyone" };
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("rota-by-person")).toBeTruthy());
    const grid = el.shadowRoot!.querySelector<LitElement>("rota-by-person")!;
    await grid.updateComplete;
    click(grid.shadowRoot!, '[data-person=marc] td[data-day="2026-12-04"] [data-test=day-add]');
    await el.updateComplete;
    const menu = el.shadowRoot!.querySelector<LitElement>("rota-open-slots")!;
    await menu.updateComplete;
    expect(menu.shadowRoot!.querySelector("[data-slot=empty]")!.textContent).toContain(
      "1 h over. Contract: 8 h, and up to 7 h extra.",
    );
  });
  it("draws the warning on its shift, counts it and reads changes passively", async () => {
    const { el, request, live, setBreaches } = await mount();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=labour-count]")?.textContent).toContain(
        "1 warning",
      ),
    );
    const grid = el.shadowRoot!.querySelector("rota-by-role")!;
    expect(grid.shadowRoot!.querySelector("[data-slot=filled]")!.textContent).toContain("9 h rest");
    expect(request).toHaveBeenCalledWith(
      "/management-api/roster/breaches?period=2026-11-30",
      "GET",
      undefined,
      { passive: true },
    );
    setBreaches([]);
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=labour-count]")?.textContent).toContain(
        "No warnings",
      ),
    );
    expect(grid.shadowRoot!.querySelector("[data-slot=filled]")!.textContent).not.toContain(
      "9 h rest",
    );
  });
  it("shows warnings before publishing, goes back, then publishes anyway", async () => {
    const { el, request } = await mount();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeTruthy(),
    );
    click(el.shadowRoot!, "[data-test=publish-week]");
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector<LitElement>("rota-publish-dialog")!;
    expect(dialog).toBeTruthy();
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.textContent).toContain("Ana");
    expect(dialog.shadowRoot!.textContent).toContain("9 h rest");
    click(dialog.shadowRoot!, "[data-test=back]");
    await el.updateComplete;
    expect(request.mock.calls.some(([p]) => p.endsWith("/publish"))).toBe(false);
    click(el.shadowRoot!, "[data-test=publish-week]");
    await el.updateComplete;
    await dialog.updateComplete;
    click(dialog.shadowRoot!, "[data-test=publish]");
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Published"));
    expect(request).toHaveBeenCalledWith("/management-api/roster/draft/publish", "POST");
  });
  it("publishes immediately when only contracts are missing", async () => {
    const week = rotaWeek();
    week.shifts = [week.shifts[0]!];
    week.people[0]!.contractedMinutes = null;
    for (const day of week.days) {
      day.notInSlot = [];
      const match = day.areas[0]!.match;
      match.slots = match.slots.filter(({ slot }) => slot.key === "filled");
      match.over = [];
    }
    const { el, request } = await mount(workRules(undefined, {}), week);
    click(el.shadowRoot!, "[data-test=publish-week]");
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Published"));
    expect(request.mock.calls.filter(([p]) => p.endsWith("/publish"))).toHaveLength(1);
  });
  it("keeps filling and publishing available, with no number of warnings, while nobody has a contract", async () => {
    const { el, request } = await mount(workRules(undefined, {}));
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-test=publish-week]",
        )!.disabled,
      ).toBe(false),
    );
    expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeNull();
    click(el.shadowRoot!.querySelector("rota-by-role")!.shadowRoot!, "[data-slot=empty]");
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<LitElement>("slot-picker")!;
    await picker.updateComplete;
    click(picker.shadowRoot!, "[data-person=marc]");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("slot-picker")).toBeNull());
    click(el.shadowRoot!, "[data-test=publish-week]");
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector<LitElement>("rota-publish-dialog")!;
    await dialog.updateComplete;
    click(dialog.shadowRoot!, "[data-test=publish]");
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Published"));
    expect(request.mock.calls.filter(([p]) => p.endsWith("/publish"))).toHaveLength(1);
  });
});

describe("planning request failures", () => {
  it("keeps a publish refusal through a background recovery and retries without reopening", async () => {
    const { el, request, live } = await mount();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeTruthy(),
    );
    const original = request.getMockImplementation()!;
    let refuse = true;
    request.mockImplementation(async (path, method) => {
      if (path.endsWith("/publish") && refuse) throw { code: "connection.failed" };
      return original(path, method);
    });
    click(el.shadowRoot!, "[data-test=publish-week]");
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector<LitElement & { error: string; open: boolean }>(
      "rota-publish-dialog",
    )!;
    await dialog.updateComplete;
    click(dialog.shadowRoot!, "[data-test=publish]");
    await vi.waitFor(() => expect(dialog.error).toContain("Could not publish"));
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() =>
      expect(request.mock.calls.filter(([p]) => p.includes("/rota?")).length).toBeGreaterThan(1),
    );
    expect(dialog.error).toContain("Could not publish");
    expect(dialog.open).toBe(true);
    refuse = false;
    click(dialog.shadowRoot!, "[data-test=publish]");
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Published"));
  });
  it("treats a 409 from the warnings as a failed read, not as a week without rules", async () => {
    const { el, request, live } = await mount();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (path, method) => {
      if (path.includes("/roster/breaches?"))
        throw { code: "configuration.not_found", status: 409, params: {} };
      return original(path, method);
    });
    live.invalidate([{ type: "shifts" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.textContent).toContain("The warnings could not be loaded."),
    );
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=publish-week]")!
        .disabled,
    ).toBe(true);
  });
  it("keeps a change-week refusal for retry", async () => {
    const { el, request, setPublished } = await mount();
    setPublished();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=change-week]")).toBeTruthy(),
    );
    const original = request.getMockImplementation()!;
    let refuse = true;
    request.mockImplementation(async (path, method) => {
      if (path.endsWith("/change-week") && refuse) throw { code: "connection.failed" };
      return original(path, method);
    });
    click(el.shadowRoot!, "[data-test=change-week]");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-banner")?.message).toContain(
        "Could not change this week",
      ),
    );
    refuse = false;
    click(el.shadowRoot!, "[data-test=change-week]");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=publish-week]")).toBeTruthy(),
    );
  });
  it("distinguishes a failed warning read from a week with no contracts and recovers on a contract change", async () => {
    const { el, request, live } = await mount();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeTruthy(),
    );
    const original = request.getMockImplementation()!;
    let refuse = true;
    request.mockImplementation(async (path, method) => {
      if (path.includes("/roster/breaches?") && refuse) throw { code: "connection.failed" };
      return original(path, method);
    });
    live.invalidate([{ type: "employment_terms" }]);
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Can't reach the box."));
    expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeNull();
    expect(
      (
        el.shadowRoot!.querySelector(
          "[data-test=publish-week]",
        )! as HTMLElementTagNameMap["wt-button"]
      ).disabled,
    ).toBe(true);
    refuse = false;
    live.invalidate([{ type: "employment_terms" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.textContent).not.toContain("Can't reach the box."),
    );
    expect(el.shadowRoot!.querySelector("[data-test=labour-count]")!.textContent).toContain(
      "1 warning",
    );
  });
});

it("draws a daily warning on that person's cards on that date in the area, and the bar counts the weekly one", async () => {
  const { el, setBreaches, live } = await mount();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeTruthy(),
  );
  setBreaches([
    {
      kind: "exceeds_daily_max",
      personId: "ana",
      businessDay: "2026-12-01",
      plannedMinutes: 600,
      maxMinutes: 540,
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
  ]);
  live.invalidate([{ type: "shifts" }]);
  const grid = () => el.shadowRoot!.querySelector("rota-by-role")!.shadowRoot!;
  await vi.waitFor(() =>
    expect(grid().querySelector("[data-slot=filled]")!.textContent).toContain(
      "10 h planned on Tue. Bar: at most 9 h.",
    ),
  );
  expect(el.shadowRoot!.querySelector("[data-test=labour-count]")!.textContent).toContain(
    "2 warnings",
  );
  el.params = { area: "everyone" };
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("rota-by-person")
        ?.shadowRoot?.querySelector("[data-person=joan] th")?.textContent,
    ).toContain("1 h over"),
  );
});

it("reads the warnings once per live rota change", async () => {
  const { el, request, live } = await mount();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeTruthy(),
  );
  request.mockClear();
  live.invalidate([{ type: "shifts" }]);
  await vi.waitFor(() =>
    expect(
      request.mock.calls.filter(([path]) => path.includes("/roster/breaches?")).length,
    ).toBeGreaterThan(0),
  );
  await el.updateComplete;
  await Promise.resolve();
  expect(request.mock.calls.filter(([path]) => path.includes("/roster/breaches?"))).toHaveLength(1);
});

it("keeps the same Friday limit preview when the rota redraws without new rules", async () => {
  const data = workRules(null, {});
  data.limits = [
    {
      personId: "marc",
      id: "day",
      kind: "cannot",
      weekdays: [5],
      startsAt: null,
      endsAt: null,
      fromDate: null,
      untilDate: null,
    },
  ];
  const { el } = await mount(data);
  click(el.shadowRoot!.querySelector("rota-by-role")!.shadowRoot!, "[data-slot=empty]");
  await el.updateComplete;
  const picker = el.shadowRoot!.querySelector<LitElement & { rules: WorkRulesData }>(
    "slot-picker",
  )!;
  await picker.updateComplete;
  const preview = () => picker.shadowRoot!.querySelector("[data-person=marc]")!.textContent;
  expect(preview()).toContain("Cannot work on Fridays.");
  const before = picker.rules;
  el.requestUpdate();
  await el.updateComplete;
  expect(picker.rules).toBe(before);
  expect(preview()).toContain("Cannot work on Fridays.");
});

it("counts identical limits once per person and day without contracts", async () => {
  const { el, setBreaches, live } = await mount(workRules(null, {}));
  const breach = (personId: string, shiftId: string, businessDay = "2026-12-01"): RosterBreach => ({
    kind: "limit",
    source: { kind: "limit" },
    personId,
    shiftId,
    businessDay,
    preference: false,
    limits: [
      {
        personId,
        id: personId,
        kind: "cannot",
        weekdays: [2, 3, 4],
        startsAt: null,
        endsAt: null,
        fromDate: null,
        untilDate: null,
      },
    ],
  });
  setBreaches([breach("ana", "filled"), breach("ana", "second"), breach("joan", "part")]);
  live.invalidate([{ type: "person_limits" }]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=labour-count]")?.textContent).toContain(
      "2 warnings",
    ),
  );
  setBreaches([
    breach("ana", "filled"),
    breach("ana", "second", "2026-12-02"),
    breach("ana", "third", "2026-12-03"),
  ]);
  live.invalidate([{ type: "person_limits" }]);
  const count = () => el.shadowRoot!.querySelector("[data-test=labour-count]")!;
  await vi.waitFor(() => expect(count().textContent).toContain("3 warnings"));
  count().closest("button")!.click();
  await el.updateComplete;
  const lines = el.shadowRoot!.querySelectorAll("[data-test=warnings] li");
  expect(Array.from(lines, (line) => line.textContent)).toMatchObject([
    expect.stringContaining("Tue 1 Dec"),
    expect.stringContaining("Wed 2 Dec"),
    expect.stringContaining("Thu 3 Dec"),
  ]);
});
