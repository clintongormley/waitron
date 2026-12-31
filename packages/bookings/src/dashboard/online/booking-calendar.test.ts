import { page } from "vitest/browser";
import { render } from "lit";
import { expect, test, vi } from "vitest";
import { createRequest } from "@waitron/dashboard-kit";
import { BOOKINGS_DASHBOARD } from "../index.js";

const slot = { periodId: "lunch", startsAt: "12:00", endsAt: "16:00" };
const block = { profileId: "quiet", startsAt: "13:00", endsAt: "15:00" };
const date = "2027-01-08";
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
    { days: [{ dateId: "fri", date, blocks: null, seasonBlocks: [block] }] },
  ],
  [
    "venue-service/special-days/fair",
    {
      name: "Fair",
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
    "venue-service/opening-hours/season-days?dates=" + date,
    {
      days: [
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
  const request = createRequest({
    fetchImpl: async (url) =>
      Response.json(replies.get(String(url).replace("/management-api/", ""))),
  });
  const host = {
    params: { season: "winter", department: "hall" } as Record<string, string>,
    month: "2027-01",
    canWrite: false,
    open: vi.fn(),
    closePainter: vi.fn(),
    otherPainter: () => [
      { id: "hours", label: "Opening hours" },
      { id: "online", label: "Online booking" },
    ],
  };
  const handle = view.create({ request, calendarPainter: [painter!] }, host);
  const root = document.createElement("div");
  document.body.append(root);
  onTestFinished(() => root.remove());
  const editor = () => root.querySelector("booking-painter");
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.heading).toBe("Winter");
  expect(editor()!.readOnly).toBe(true);
  expect(editor()!.model.columns.map((c) => c.key)).toEqual(["1", "2", "3", "4", "5", "6", "0"]);
  expect(editor()!.model.underlay.get("1")).toEqual([slot]);
  expect(
    editor()!
      .shadowRoot!.querySelector("paint-grid")!
      .shadowRoot!.querySelector(".block:not(.underlay)")!.textContent,
  ).toContain("Quiet");
  const rootOfEditor = editor()!.shadowRoot!;
  const department =
    rootOfEditor.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      '[name="department"]',
    );
  expect(department?.options.map((o) => o.value)).toEqual(["hall", "bar"]);
  expect(rootOfEditor.querySelector(".zone-choice")).toBeNull();
  department!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  expect(host.open).toHaveBeenLastCalledWith(
    "online",
    { season: "winter", department: "bar" },
    { replace: true },
  );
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
  await page.viewport(1280, 900);
  host.params = { "special-day": "fair" };
  render(handle.render(true), root);
  await expect.poll(() => editor()?.model.heading).toBe("Fair");
  expect(editor()!.shadowRoot!.querySelector('[data-test="next-season"]')).toBeNull();
  editor()!
    .shadowRoot!.querySelector('[name="department"]')
    ?.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  expect(host.open).toHaveBeenLastCalledWith(
    "online",
    { "special-day": "fair", department: "bar" },
    { replace: true },
  );
  expect(editor()!.model.columns).toMatchObject([{ key: "fri", cutover: "06:00" }]);
  expect(editor()!.model.underlay.get("fri")).toEqual([{ ...slot, endsAt: "15:00" }]);
  expect(editor()!.shadowRoot!.querySelector("paint-grid")!.following.has("fri")).toBe(true);
  host.params = { season: "winter", department: "removed" };
  render(handle.render(true), root);
  await expect
    .poll(() => root.querySelector('[role="alert"]')?.textContent ?? editor()?.model.heading)
    .toBe("Request unsuccessful, please try again.");
  expect(editor()).toBeNull();
});
