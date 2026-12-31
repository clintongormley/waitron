import { render } from "lit";
import type { Paint } from "@waitron/venue-service/painter";
import { expect, test } from "vitest";
import { bookingGrid, bookingDays, bookingEdits, blockDetail } from "./booking-paint.js";

const quiet = { profileId: "quiet", startsAt: "13:00", endsAt: "16:00" };
const lunch = { periodId: "quiet", startsAt: "13:00", endsAt: "16:00" };
const dates = [
  { dateId: "first", date: "2027-01-08", blocks: null, seasonBlocks: [quiet] },
  { dateId: "next", date: "2027-01-09", blocks: [], seasonBlocks: [quiet] },
];

test("clearing inherited bookings and returning another empty date to the season save opposite edits", () => {
  const { days, following } = bookingDays(dates);
  expect(days.get("first")).toEqual([lunch]);
  expect(days.get("next")).toEqual([]);
  expect(following).toEqual(new Set(["first"]));
  expect(
    bookingEdits(
      dates,
      new Map([
        ["first", []],
        ["next", null],
      ]),
    ),
  ).toEqual([
    { dateId: "first", blocks: [] },
    { dateId: "next", blocks: null },
  ]);
});

test("a changed date keeps the untouched part of the season and leaves other dates alone", () => {
  const edits = new Map([
    [
      "first",
      [
        { ...lunch, endsAt: "14:00" },
        { ...lunch, periodId: "busy", startsAt: "14:00" },
      ],
    ],
  ]);
  expect(bookingDays(dates, edits).following.size).toBe(0);
  expect(bookingEdits(dates, edits)).toEqual([
    {
      dateId: "first",
      blocks: [
        { ...quiet, endsAt: "14:00" },
        { ...quiet, profileId: "busy", startsAt: "14:00" },
      ],
    },
  ]);
  expect(bookingDays(dates, new Map([["next", null]])).days.get("next")).toEqual([lunch]);
});

test("Sunday keeps weekday zero when painted and erased", () => {
  const week = [
    { weekday: 0, blocks: [quiet] },
    { weekday: 1, blocks: [] },
  ];
  expect(bookingDays(week).days.get("0")).toEqual([lunch]);
  expect(
    bookingEdits(
      week,
      new Map([
        ["0", []],
        ["1", [lunch]],
      ]),
    ),
  ).toEqual([
    { weekday: 0, blocks: [] },
    { weekday: 1, blocks: [quiet] },
  ]);
});

test("sittings include both ends, in service order through midnight, with only the name on short blocks", () => {
  const arrivals = {
    kind: "sittings" as const,
    times: ["00:15", "00:30", "19:00", "20:00", "22:00"],
  };
  expect(blockDetail({ ...lunch, startsAt: "20:00", endsAt: "00:15" }, "06:00", arrivals)).toBe(
    "20:00, 22:00, 00:15",
  );
  expect(blockDetail({ ...lunch, endsAt: "13:30" }, "06:00", arrivals)).toBe("");
  expect(
    blockDetail(lunch, "06:00", {
      kind: "any",
      everyMinutes: 15,
      keptMinutes: 90,
      guestsPerTime: null,
    }),
  ).toBe("13:00–16:00");
});

test("the grid shows the inherited profile over opening hours and deleting it leaves the date empty", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  try {
    let changes = new Map<string, readonly Paint[] | null>();
    const draw = async () => {
      render(
        bookingGrid({
          ...bookingDays(dates, changes),
          columns: [
            { key: "first", label: "Friday" },
            { key: "next", label: "Saturday" },
          ],
          target: "party",
          cutover: "06:00",
          chosen: null,
          readOnly: false,
          profiles: [
            {
              id: "quiet",
              name: "Quiet",
              colour: "green",
              arrivals: { kind: "sittings", times: ["12:00", "14:30"] },
            },
          ],
          periods: [{ id: "lunch", name: "Lunch", colour: "red" }],
          underlay: new Map([["first", [{ ...lunch, periodId: "lunch" }]]]),
          edit: (key, paint) => {
            changes = new Map(changes).set(key, paint);
          },
        }),
        host,
      );
      const grid = host.querySelector("paint-grid");
      expect(grid).toBeTruthy();
      await grid!.updateComplete;
      return grid!.shadowRoot!;
    };
    const root = await draw();
    expect(root.querySelector(".underlay")!.textContent).toContain("Lunch");
    const inherited = root.querySelector("button.block")!;
    expect(inherited.textContent).toContain("↳");
    expect(inherited.textContent).toContain("Quiet");
    expect(inherited.textContent).toContain("14:30");
    expect(inherited.textContent).not.toContain("12:00");
    expect(inherited.getAttribute("aria-label")).toContain("14:30");
    inherited.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true, composed: true }),
    );
    expect(bookingEdits(dates, changes)).toEqual([{ dateId: "first", blocks: [] }]);
    expect((await draw()).querySelector("button.block")).toBeNull();
    expect(root.querySelector('.day[data-column="first"]')!.getAttribute("aria-label")).toBe(
      "Friday, No bookings",
    );
  } finally {
    host.remove();
  }
});
