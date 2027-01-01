/// <reference types="vite/client" />
import "@waitron/venue-service/dashboard";
import { OpeningHoursApi } from "@waitron/venue-service/dashboard/opening-hours-client";
import { applyTokens, NavigationGuard } from "@waitron/ui";
import { page } from "vitest/browser";
import { render } from "lit";
import { expect, test, vi } from "vitest";
import { createRequest } from "@waitron/dashboard-kit";
import { BOOKINGS_DASHBOARD } from "../index.js";

const slot = { periodId: "lunch", startsAt: "12:00", endsAt: "16:00" };
const block = { profileId: "quiet", startsAt: "13:00", endsAt: "15:00" };
const date = "2027-01-08";
const saturday = "2027-01-09";
const replies = new Map<string, unknown>([
  [
    "venue-service/opening-hours",
    {
      dayCutover: "05:00",
      seasons: [
        { id: "winter", name: "Winter", startsOn: "01-01", colour: "blue" },
        { id: "spring", name: "Spring", startsOn: "03-01", colour: "green" },
      ],
      departments: [
        {
          active: true,
          id: "hall",
          name: "Hall",
          zones: [{ id: "front", name: "Front" }],
          periods: [{ id: "lunch", name: "Lunch", colour: "blue" }],
          seasonWeeks: [{ seasonId: "winter", week: [{ weekday: 1, slots: [slot] }] }],
        },
        { active: true, id: "bar", name: "Bar" },
        { active: false, id: "old", name: "Old" },
      ],
    },
  ],
  [
    "bookings/departments/hall/profiles",
    { profiles: [{ id: "quiet", name: "Quiet", colour: "green", arrivals: { kind: "any" } }] },
  ],
  [
    "bookings/departments/hall/paint/seasons/winter",
    {
      days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        blocks: weekday === 1 ? [block] : [],
      })),
    },
  ],
  [
    "bookings/departments/hall/paint/special-days/fair",
    {
      days: [
        { dateId: "fri", date, blocks: null, seasonBlocks: [block] },
        { dateId: "sat", date: saturday, blocks: null, seasonBlocks: [] },
      ],
    },
  ],
  [
    "venue-service/special-days/fair",
    {
      name: "Fair",
      dates: [
        { date, closedAllDay: false },
        { date: saturday, closedAllDay: true },
      ],
      paint: [
        {
          departmentId: "hall",
          date,
          ranges: [{ periodId: null, startsAt: "15:00", endsAt: "16:00" }],
        },
      ],
    },
  ],
  [
    "venue-service/opening-hours/season-days?dates=" + date + "%2C" + saturday,
    {
      days: [
        {
          date: saturday,
          dayCutover: "06:00",
          departments: [{ departmentId: "hall", ranges: [slot] }],
        },
        { date, dayCutover: "06:00", departments: [{ departmentId: "hall", ranges: [slot] }] },
      ],
    },
  ],
]);

test("Calendar opens the requested department week, then shades the special date with its early closing", async ({
  onTestFinished,
}) => {
  await page.viewport(1280, 900);
  const painter = BOOKINGS_DASHBOARD.calendarPainter?.[0];
  expect(
    painter?.path({ kind: "season", id: "winter", departmentId: "hall", month: "2027-01" }),
  ).toBe("/opening-hours/view/online/season/winter/department/hall/month/2027-01");
  const view = BOOKINGS_DASHBOARD.calendarViews!.find((v) => v.id === painter!.id)!;
  expect(view).toMatchObject({
    painterOnly: true,
    readPermission: "venue.view",
    requiresPermission: "venue.configure",
  });
  const reads: string[] = [];
  let refuse = false;
  let release!: () => void;
  const reading = new Promise<void>((resolve) => {
    release = resolve;
  });
  const request = createRequest({
    fetchImpl: async (url) => {
      reads.push(String(url));
      if ([date, saturday].some((day) => String(url).endsWith("special-days/fair?date=" + day)))
        return Response.json(replies.get("venue-service/special-days/fair"));
      if (String(url).endsWith("special-days/fair?date=2028-01-10"))
        return Response.json({
          ...(replies.get("venue-service/special-days/fair") as object),
          shownDates: { [date]: "2028-01-08", [saturday]: "2028-01-10" },
        });
      if (String(url).endsWith("month?month=2028-01"))
        return Response.json({
          days: [{ date: "2028-01-10", specialDay: { id: "fair", storedDate: saturday } }],
        });
      if (String(url).endsWith("dates=2028-01-08%2C2028-01-10"))
        return Response.json({
          days: ["2028-01-08", "2028-01-10"].map((date) => ({
            date,
            seasonId: "winter",
            dayCutover: "06:00",
            departments: [{ departmentId: "hall", ranges: [slot] }],
          })),
        });
      if (refuse) await reading;
      return refuse
        ? Response.json({}, { status: 500 })
        : Response.json(replies.get(String(url).replace("/management-api/", "")));
    },
  });
  const host = {
    params: { season: "winter", department: "hall" } as Record<string, string>,
    month: "2027-01",
    canWrite: false,
    open: vi.fn(),
    closePainter: vi.fn(),
    pickDepartment: vi.fn(),
    otherPainter: () => [
      { id: "hours", label: "Opening hours" },
      { id: "online", label: "Online booking" },
    ],
  };
  const handle = view.create({ request, calendarPainter: [painter!] }, host);
  const root = document.createElement("div");
  applyTokens(root);
  document.body.append(root);
  onTestFinished(() => root.remove());
  const editor = () => root.querySelector("booking-painter");
  render(handle.render(true), root);
  await Promise.resolve();
  const currentFrame = () => editor()?.shadowRoot?.querySelector("painter-frame");
  expect.soft(currentFrame()?.open).toBe(true);
  await expect.poll(() => editor()?.model?.heading).toBe("Winter");
  expect(editor()!.readOnly).toBe(true);
  host.canWrite = true;
  render(handle.render(true), root);
  await expect.poll(() => editor()?.readOnly).toBe(false);
  const help = editor()!.shadowRoot!.querySelector("wt-help-tooltip")?.textContent;
  expect.soft(help).toContain("Guests can book to arrive during these hours.");
  expect.soft(help).not.toContain("special date");
  expect.soft(help).toContain("repeat each week of the season except on special days");
  const keep = vi.fn(async () => "kept" as const);
  const guard = new NavigationGuard(window, { isDirty: () => true, request: keep });
  const write = vi.spyOn(guard, "write");
  try {
    editor()!.shadowRoot!.querySelector<HTMLElement>('[data-test="add-profile"]')?.click();
    expect(write).toHaveBeenCalledWith("/venue-operations/department/hall/view/online-booking/new");
    expect(await write.mock.results[0]!.value).toBe("kept");
    expect(keep).toHaveBeenCalledOnce();
    await page.viewport(390, 844);
    await expect.poll(() => !!editor()!.shadowRoot!.querySelector("painter-day-list")).toBe(true);
    write.mockClear();
    editor()!.shadowRoot!.querySelector<HTMLElement>('[data-test="add-profile"]')?.click();
    expect
      .soft(write)
      .toHaveBeenCalledWith("/venue-operations/department/hall/view/online-booking/new");
    await page.viewport(1280, 900);
    await expect.poll(() => !!editor()!.shadowRoot!.querySelector("paint-grid")).toBe(true);
  } finally {
    guard.dispose();
  }
  host.canWrite = false;
  render(handle.render(true), root);
  await expect.poll(() => editor()?.readOnly).toBe(true);
  expect(editor()!.model.columns.map((c) => c.key)).toEqual(["1", "2", "3", "4", "5", "6", "0"]);
  expect(editor()!.model.underlay.get("1")).toEqual([slot]);
  expect(
    editor()!
      .shadowRoot!.querySelector("paint-grid")!
      .shadowRoot!.querySelector(".block:not(.underlay)")!.textContent,
  ).toContain("Quiet");
  const rootOfEditor = editor()!.shadowRoot!;
  const frame = rootOfEditor.querySelector("painter-frame")!;
  expect.soft(frame.heading).toBe("Winter: standard week");
  expect.soft(frame.band).toBe("blue");
  expect
    .soft(rootOfEditor.querySelector('[slot="picker"]')?.getAttribute("name"))
    .toBe("calendarView");
  const grid = rootOfEditor.querySelector("paint-grid")!;
  expect
    .soft(getComputedStyle(grid.shadowRoot!.querySelector(".block")!).position)
    .toBe("absolute");
  expect.soft(getComputedStyle(grid).containerType).toBe("size");
  expect
    .soft(getComputedStyle(grid.shadowRoot!.querySelector(".underlay")!, "::before").opacity)
    .toBe("0.125");
  const department =
    rootOfEditor.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      '[name="department"]',
    );
  expect(department?.options.map((o) => o.value)).toEqual(["hall", "bar"]);
  expect(rootOfEditor.querySelector(".zone-choice")).toBeNull();
  department!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  expect(host.pickDepartment).toHaveBeenCalledWith("bar");
  host.pickDepartment.mockClear();
  rootOfEditor.querySelector<HTMLElement>('[data-test="next-season"]')?.click();
  expect(host.open).toHaveBeenLastCalledWith(
    "online",
    { season: "spring", department: "hall" },
    { replace: true },
  );
  const control = editor()!.shadowRoot!.querySelector<
    HTMLElementTagNameMap["wt-segmented-control"]
  >('wt-segmented-control[name="calendarView"]');
  expect(control?.value).toBe("online");
  control!.value = "hours";
  control!.dispatchEvent(new CustomEvent("wt-change"));
  expect(host.open).toHaveBeenCalledWith(
    "season",
    { season: "winter", department: "hall" },
    { replace: true },
  );
  await page.viewport(390, 844);
  await expect.poll(() => rootOfEditor.querySelector("painter-day-strip")?.days.length).toBe(7);
  expect(rootOfEditor.querySelector("painter-day-list")!.rows).toMatchObject([
    { name: "Quiet", open: undefined },
  ]);
  expect(rootOfEditor.querySelector(".day-heading wt-button")).toBeNull();
  expect
    .soft(rootOfEditor.querySelector("wt-combobox")?.options.map((o) => o.value))
    .toEqual(["hall", "bar"]);
  expect
    .soft(rootOfEditor.querySelector(".day-heading")!.textContent)
    .toContain("Open 12:00–16:00");
  host.params = { season: "winter", department: "hall", date: "2027-01-09" };
  render(handle.render(true), root);
  await expect
    .poll(() => editor()?.shadowRoot?.querySelector("painter-day-strip")?.selected, {
      timeout: 1000,
    })
    .toBe("6");
  const phoneNext = () => rootOfEditor.querySelector<HTMLElement>('[data-test="next-season"]')!;
  phoneNext().shadowRoot!.querySelector("button")!.focus();
  host.params = { season: "winter", department: "hall", date };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.initialDay).toBe("5");
  expect.soft(rootOfEditor.activeElement === phoneNext()).toBe(true);
  host.params = { season: "winter", department: "hall", date: saturday };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.initialDay).toBe("6");
  host.params.department = "bar";
  rootOfEditor.querySelector<HTMLElement>('[data-test="next-season"]')!.click();
  expect
    .soft(host.open)
    .toHaveBeenLastCalledWith(
      "online",
      { season: "spring", department: "bar", date: saturday },
      { replace: true },
    );
  host.params = { season: "winter", department: "hall", date: "2027-02-30" };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.initialDay, { timeout: 1000 }).toBeUndefined();
  expect(rootOfEditor.querySelector("painter-day-strip")?.selected).toBe("6");
  host.params = { season: "winter", department: "hall" };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.initialDay).toBeUndefined();
  await expect.poll(() => rootOfEditor.querySelector("painter-day-strip")?.selected).toBe("6");
  await page.viewport(1280, 900);
  host.canWrite = true;
  host.params = { "special-day": "fair" };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model?.heading).toBe("Fair");
  expect(editor()!.shadowRoot!.querySelector('[data-test="next-season"]')).toBeNull();
  editor()!
    .shadowRoot!.querySelector('[name="department"]')
    ?.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  expect(host.pickDepartment).toHaveBeenCalledWith("bar");
  host.pickDepartment.mockClear();
  expect(editor()!.model.columns).toMatchObject([{ key: "fri", cutover: "06:00" }, { key: "sat" }]);
  expect(editor()!.model.underlay.get("fri")).toEqual([{ ...slot, endsAt: "15:00" }]);
  expect(editor()!.shadowRoot!.querySelector("paint-grid")!.following.has("fri")).toBe(true);
  const special = editor()!.shadowRoot!;
  expect.soft(special.querySelector("painter-frame")!.band).toBe("special");
  expect.soft(special.querySelector("painter-frame")!.heading).toContain("Fair: special day, 8");
  expect
    .soft(special.querySelector('[slot="column-head-sat"]')?.textContent)
    .toContain("Follows the season");
  expect(editor()!.model.underlay.get("sat")).toEqual([]);
  await page.viewport(390, 844);
  await expect.poll(() => special.querySelector("painter-day-strip")?.days.length).toBe(2);
  expect.soft(special.querySelector(".day-choices h3")?.textContent).toBe("Fair");
  expect
    .soft(
      special.querySelector<HTMLElementTagNameMap["wt-combobox"]>(".day-help + wt-combobox")?.value,
    )
    .toBe("hall");
  special
    .querySelector("painter-day-strip")!
    .dispatchEvent(new CustomEvent("day-pick", { detail: "sat" }));
  await editor()!.updateComplete;
  expect.soft(special.querySelector(".day-heading")!.textContent).toContain("Closed");
  host.params = { "special-day": "fair", date };
  render(handle.render(true), root);
  await expect
    .poll(() => special.querySelector("painter-day-strip")?.selected, { timeout: 1000 })
    .toBe("fri");
  host.params = { "special-day": "fair", date: "2028-01-10" };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.initialDay, { timeout: 1000 }).toBe("sat");
  const yearly = editor()!.model;
  expect.soft(yearly.source[0]).toMatchObject({ date: "2028-01-08", seasonBlocks: [] });
  expect(yearly.underlay.get("sat")).toEqual([]);
  yearly.views!()!.find((v) => v.id === "hours")!.open!();
  expect
    .soft(host.open)
    .toHaveBeenLastCalledWith(
      "special-day",
      { "special-day": "fair", department: "hall", date: "2028-01-10" },
      { replace: true },
    );
  const occurrence = { dateId: "sat", date: "2028-01-10", seasonBlocks: [block] };
  expect.soft(yearly.source[1]).toMatchObject(occurrence);
  expect
    .soft((await yearly.hours.save(yearly.source, new Map([["sat", null]])))[1])
    .toMatchObject(occurrence);
  host.params = { "special-day": "fair", date: "bad" };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.initialDay, { timeout: 1000 }).toBeUndefined();
  host.params = { "special-day": "fair", date: saturday };
  render(handle.render(true), root);
  await expect
    .poll(() => special.querySelector("painter-day-strip")?.selected, { timeout: 1000 })
    .toBe("sat");
  expect.soft(reads).toContain("/management-api/venue-service/special-days/fair?date=" + saturday);
  await page.viewport(1280, 900);
  await expect.poll(() => !!special.querySelector("paint-grid")).toBe(true);
  special
    .querySelector("paint-grid")!
    .dispatchEvent(new CustomEvent("paint-change", { detail: { key: "fri", day: [] } }));
  await editor()!.updateComplete;
  expect(frame.dirty).toBe(true);
  refuse = true;
  host.params = { "special-day": "fair", department: "bar" };
  render(handle.render(true), root);
  await expect.poll(() => !!special.querySelector("paint-grid")).toBe(false);
  expect.soft(special.querySelector('[name="department"]')).toBeTruthy();
  expect.soft(special.querySelector('[name="calendarView"]')).toBeTruthy();
  const save = () =>
    frame.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]');
  expect.soft(save()?.disabled).toBe(true);
  release();
  const retry = () => editor()?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(() => !!retry()).toBe(true);
  expect.soft(save()?.disabled).toBe(true);
  const notice = editor()!.shadowRoot!.querySelector("[data-first-read-failed]")!;
  const switcher =
    special.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>('[name="calendarView"]');
  if (switcher) {
    switcher.value = "hours";
    switcher.dispatchEvent(new CustomEvent("wt-change"));
  }
  expect
    .soft(host.open)
    .toHaveBeenLastCalledWith(
      "special-day",
      { "special-day": "fair", department: "bar" },
      { replace: true },
    );
  const departmentBottom = special
    .querySelector('[name="department"]')!
    .getBoundingClientRect().bottom;
  expect.soft(notice.getBoundingClientRect().top - departmentBottom).toBeGreaterThanOrEqual(12);
  expect(notice.getBoundingClientRect().height).toBeLessThan(window.innerHeight / 2);
  expect(retry()!.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
  expect(currentFrame()).toBe(frame);
  expect
    .soft(
      special.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>('[name="department"]')
        ?.value,
    )
    .toBe("bar");
  await page.viewport(390, 844);
  await expect.poll(() => special.querySelector("wt-combobox")?.value).toBe("bar");
  await page.viewport(1280, 900);
  await expect
    .poll(() => !!special.querySelector('wt-segmented-control[name="department"]'))
    .toBe(true);
  special
    .querySelector('[name="department"]')
    ?.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "hall" } }));
  expect.soft(host.pickDepartment).toHaveBeenCalledWith("hall");
  refuse = false;
  host.params = { "special-day": "fair", department: "hall" };
  render(handle.render(true), root);
  await expect.poll(() => special.querySelector("paint-grid")?.following.has("fri")).toBe(false);
  expect(frame.dirty).toBe(true);
  refuse = true;
  host.params = { season: "winter", department: "hall" };
  render(handle.render(true), root);
  await editor()!.updateComplete;
  await expect.poll(() => !!retry()).toBe(true);
  refuse = false;
  retry()!.click();
  await expect.poll(() => editor()?.model?.heading).toBe("Winter");
  expect(currentFrame()).toBe(frame);
  const next = () => special.querySelector<HTMLElement>('[data-test="next-season"]')!;
  const positions = () =>
    [next(), special.querySelector('[name="department"]')!].map(
      (control) => control.getBoundingClientRect().top,
    );
  const before = positions();
  next().shadowRoot!.querySelector("button")!.focus();
  refuse = true;
  host.params = { season: "spring", department: "hall" };
  render(handle.render(true), root);
  await expect.poll(() => !!retry()).toBe(true);
  expect.soft(positions()).toEqual(before);
  expect.soft(special.activeElement === next()).toBe(true);
  expect.soft(frame.heading).toBe("Spring: standard week");
  expect.soft(frame.band).toBe("green");
  host.open.mockClear();
  special.querySelector<HTMLElement>('[data-test="next-season"]')!.click();
  expect(host.open).toHaveBeenCalledWith(
    "online",
    { season: "winter", department: "hall" },
    { replace: true },
  );
  refuse = false;
  host.params = { season: "winter", department: "removed" };
  render(handle.render(true), root);
  await expect
    .poll(() => editor()?.shadowRoot?.querySelector('[role="alert"]')?.textContent?.trim())
    .toBe("Online booking hours could not be loaded.");
  expect(editor()?.shadowRoot?.querySelector("paint-grid")).toBeNull();
});

test("Calendar shows the season, inherited, cleared and replaced dates in the profile colours", async () => {
  const specialDay = { id: "fair", name: "Fair" };
  const show = BOOKINGS_DASHBOARD.calendarPainter?.find((p) => p.id === "online")?.show;
  expect(show).toBeTypeOf("function");
  const activity = vi.fn();
  const request = createRequest({
    onSuccess: activity,
    fetchImpl: async (url) => {
      const key = String(url).replace("/management-api/", "");
      if (key === "bookings/departments/hall/paint/special-days/fair")
        return Response.json({
          days: [
            { dateId: "fri", date, blocks: null, seasonBlocks: [block] },
            { dateId: "sat", date: "2027-01-09", blocks: [], seasonBlocks: [block] },
            {
              dateId: "sun",
              date: "2027-01-10",
              blocks: [{ ...block, startsAt: "14:00" }],
              seasonBlocks: [],
            },
          ],
        });
      return Response.json(replies.get(key));
    },
  });
  const shortened = {
    date,
    weekday: 5,
    seasonId: "winter",
    specialDay,
    dayCutover: "05:00",
    open: [{ startsAt: "13:15", endsAt: "14:30" }],
  };
  const result = await show!(
    request,
    "hall",
    [
      { date: "2027-01-04", weekday: 1, seasonId: "winter", specialDay: null },
      { date: "2027-01-05", weekday: 2, seasonId: "winter", specialDay: null },
      { date, weekday: 5, seasonId: "winter", specialDay },
      { date: "2027-01-09", weekday: 6, seasonId: "winter", specialDay },
      { date: "2027-01-10", weekday: 0, seasonId: "winter", specialDay },
    ].map((day) => ({ ...day, dayCutover: "05:00", open: [slot] })),
  );
  expect(activity).not.toHaveBeenCalled();
  expect(result.periods).toMatchObject([{ id: "quiet", name: "Quiet", colour: "green" }]);
  const quiet = { periodId: "quiet", startsAt: "13:00", endsAt: "15:00" };
  expect((await show!(request, "hall", [shortened])).ranges).toEqual([
    [{ ...quiet, ...shortened.open[0] }],
  ]);
  expect(result.ranges).toEqual([[quiet], [], [quiet], [], [{ ...quiet, startsAt: "14:00" }]]);
});

test("Calendar shows no booking hours outside opening hours or outside every season", async () => {
  const request = createRequest({
    fetchImpl: async (url) =>
      Response.json(replies.get(String(url).replace("/management-api/", ""))),
  });
  const show = BOOKINGS_DASHBOARD.calendarPainter![0]!.show!;
  const monday = { date: "2027-01-04", weekday: 1, specialDay: null, dayCutover: "05:00" };
  const { ranges } = await show(request, "hall", [
    { ...monday, seasonId: "winter", open: [{ startsAt: "19:00", endsAt: "23:00" }, slot] },
    { ...monday, seasonId: null, open: [slot] },
  ]);
  expect(ranges).toEqual([[{ periodId: "quiet", startsAt: "13:00", endsAt: "15:00" }], []]);
});

test("Calendar fails instead of showing a day the box left out as empty", async () => {
  const request = createRequest({
    fetchImpl: async () => Response.json({ days: [], profiles: [] }),
  });
  const show = BOOKINGS_DASHBOARD.calendarPainter![0]!.show!;
  const day = { date, weekday: 5, seasonId: "winter", dayCutover: "05:00", open: [slot] };
  for (const specialDay of [null, { id: "fair", name: "Fair" }])
    await expect(show(request, "hall", [{ ...day, specialDay }])).rejects.toThrow();
});

test("Calendar only lists sittings inside the painted block", async () => {
  const request = createRequest({
    fetchImpl: async (url) =>
      String(url).endsWith("/profiles")
        ? Response.json({
            profiles: [
              {
                id: "quiet",
                name: "Quiet",
                colour: "green",
                arrivals: { kind: "sittings", times: ["12:00", "13:30", "14:30"] },
              },
            ],
          })
        : Response.json(replies.get(String(url).replace("/management-api/", ""))),
  });
  const day = {
    date: "2027-01-04",
    weekday: 1,
    seasonId: "winter",
    specialDay: null,
    dayCutover: "05:00",
  };
  const result = await BOOKINGS_DASHBOARD.calendarPainter![0]!.show!(request, "hall", [
    { ...day, open: [slot] },
    { ...day, open: [{ ...slot, endsAt: "14:30" }] },
    { ...day, open: [{ ...slot, endsAt: "13:30" }] },
  ]);
  expect(result.ranges[0]).toMatchObject([{ detail: "13:30, 14:30" }]);
  expect(result.ranges[1]).toMatchObject([{ detail: "13:30", endsAt: "14:30" }]);
  expect(result.ranges[2]).toEqual([]);
});

test.for([
  { change: "14:00", arrivals: { kind: "any" }, expected: {} },
  {
    change: "15:00",
    arrivals: { kind: "sittings", times: ["13:30", "15:00"] },
    expected: { detail: "13:30, 15:00" },
  },
])(
  "Calendar keeps one booking block and its arrivals when lunch runs into bar service at $change",
  async ({ change, arrivals, expected }, { onTestFinished }) => {
    const ranges = [
      { ...slot, endsAt: change },
      { periodId: "bar", startsAt: change, endsAt: "20:00" },
    ];
    const days = Array.from({ length: 35 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 11, 28 + i)).toISOString().slice(0, 10),
      inMonth: i >= 4,
      dayCutover: "05:00",
      endMinute: 1440,
      seasonId: "winter",
      specialDay: null,
      holidays: [],
      closedAllDay: false,
      departments: [{ departmentId: "hall", ranges, zones: [] }],
    }));
    const request = createRequest({
      fetchImpl: async (url) => {
        const key = String(url).replace("/management-api/", "");
        if (key === "venue-service/opening-hours") {
          const hours = replies.get(key) as { departments: unknown[] };
          return Response.json({ ...hours, departments: hours.departments.slice(0, 1) });
        }
        if (key.includes("/opening-hours/month?"))
          return Response.json({ month: "2027-01", today: date, seasons: [], days });
        if (key.endsWith("/profiles"))
          return Response.json({
            profiles: [{ id: "quiet", name: "Quiet", colour: "green", arrivals }],
          });
        return Response.json(replies.get(key) ?? []);
      },
    });
    const original = location.href;
    const el = document.createElement("dashboard-opening-hours-screen");
    onTestFinished(() => {
      el.remove();
      history.replaceState(null, "", original);
    });
    history.replaceState(null, "", "/opening-hours/view/month/show/online/month/2027-01");
    el.api = new OpeningHoursApi(request);
    el.calendar = {
      views: [{ view: BOOKINGS_DASHBOARD.calendarViews![0]!, canWrite: true }],
      ctx: { request, calendarPainter: BOOKINGS_DASHBOARD.calendarPainter! },
    };
    document.body.append(el);
    const monday = () =>
      el.shadowRoot?.querySelector("opening-hours-month")?.painted?.model.days[7]?.departments[0]
        ?.ranges;
    await expect.poll(monday).toBeDefined();
    expect(monday()).toMatchObject([
      { periodId: "quiet", startsAt: "13:00", endsAt: "15:00", ...expected },
    ]);
  },
);

test("yearly dates use the displayed weekday and keep a moving holiday's own hours", async () => {
  const request = createRequest({
    fetchImpl: async (url) => {
      const key = String(url).replace("/management-api/", "");
      if (key.endsWith("special-days/fair"))
        return Response.json({
          days: [
            { dateId: "fixed", date: "2026-01-04", blocks: null, seasonBlocks: [] },
            { dateId: "moving", date: "2026-04-03", blocks: [block], seasonBlocks: [] },
          ],
        });
      return Response.json(replies.get(key));
    },
  });
  const show = BOOKINGS_DASHBOARD.calendarPainter!.find((p) => p.id === "online")!.show!;
  const days = [
    { date: "2027-01-04", weekday: 1, storedDate: "2026-01-04" },
    { date: "2027-03-26", weekday: 5, storedDate: "2026-04-03" },
  ].map(({ date, weekday, storedDate }) => ({
    date,
    weekday,
    seasonId: "winter",
    specialDay: { id: "fair", storedDate },
    dayCutover: "05:00",
    open: [slot],
  }));
  const quiet = { periodId: "quiet", startsAt: "13:00", endsAt: "15:00" };
  expect((await show(request, "hall", days)).ranges).toEqual([[quiet], [quiet]]);
});

test("a yearly special day shades the early close and the full closure on their new dates", async ({
  onTestFinished,
}) => {
  const request = createRequest({
    fetchImpl: async (url) => {
      const key = String(url).replace("/management-api/", "");
      const dates = ["2028-01-08", "2028-01-09"];
      if (key === "bookings/departments/hall/paint/special-days/fair") {
        const original = replies.get(key) as { days: unknown[] };
        return Response.json({ ...original, days: [...original.days].reverse() });
      }
      if (key.endsWith("special-days/fair?date=2028-01-08"))
        return Response.json({
          ...(replies.get("venue-service/special-days/fair") as object),
          shownDates: { [date]: dates[0], [saturday]: dates[1] },
        });
      if (key.endsWith("month?month=2028-01"))
        return Response.json({
          days: dates.map((day, i) => ({
            date: day,
            specialDay: { id: "fair", storedDate: [date, saturday][i] },
          })),
        });
      if (
        key.endsWith("dates=2028-01-08%2C2028-01-09") ||
        key.endsWith("dates=2028-01-09%2C2028-01-08")
      )
        return Response.json({
          days: dates.map((day) => ({
            date: day,
            seasonId: "winter",
            dayCutover: "06:00",
            departments: [{ departmentId: "hall", ranges: [slot] }],
          })),
        });
      return Response.json(replies.get(key));
    },
  });
  const painter = BOOKINGS_DASHBOARD.calendarPainter!.find((p) => p.id === "online")!;
  const view = BOOKINGS_DASHBOARD.calendarViews!.find((v) => v.id === painter.id)!;
  const handle = view.create(
    { request, calendarPainter: [painter] },
    {
      params: { "special-day": "fair", department: "hall", date: "2028-01-08" },
      month: "2028-01",
      canWrite: true,
      open: vi.fn(),
      closePainter: vi.fn(),
      pickDepartment: vi.fn(),
      otherPainter: () => [],
    },
  );
  const root = document.createElement("div");
  applyTokens(root);
  document.body.append(root);
  onTestFinished(() => root.remove());
  render(handle.render(true), root);
  const model = () => root.querySelector("booking-painter")?.model;
  await expect.poll(() => model()?.initialDay).toBe("fri");
  expect.soft(model()!.columns.map((c) => c.key)).toEqual(["fri", "sat"]);
  expect.soft(model()!.underlay.get("fri")).toEqual([{ ...slot, endsAt: "15:00" }]);
  expect.soft(model()!.underlay.get("sat")).toEqual([]);
});
