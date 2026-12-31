import { expect, it } from "vitest";
import type { ReadyAtStation, TableSignal } from "@waitron/shared";
import { seated, table } from "../../test/party-app-fixture.js";
import { noOrderWarning } from "../../test/table-warning.js";
import { floorJobs } from "./floor-jobs.js";

const now = Date.parse("2026-11-28T12:00:00Z");
const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

const ready_ = (...stations: [string, number | null][]) => ready(...stations);

function ready(...stations: [string, number | null][]): TableSignal {
  return {
    kind: "ready",
    byStation: stations.map(([stationName, minutes]): ReadyAtStation => ({
      stationId: stationName.toLowerCase(),
      stationName,
      count: 1,
      oldestReadyAt: minutes === null ? null : at(minutes),
      readyWarningAfterMinutes: 3,
    })),
  };
}

it("sorts stations by name and a station’s tables by oldest ready time, unknown last", () => {
  const table4 = seated({ signals: [ready(["Kitchen", 2], ["Bar", null])] });
  const table7 = seated(
    { id: "t7", label: "7", signals: [ready(["Bar", 3])] },
    { id: "v7", tableIds: ["t7"] },
  );
  const table9 = seated(
    { id: "t9", label: "9", signals: [ready(["Bar", 8])] },
    { id: "v9", tableIds: ["t9"] },
  );
  const jobs = floorJobs([table4, table7, table9], now);
  expect(
    jobs.stations.map((rows) =>
      rows.map(({ station, name }) => `${station.stationName} ${name}`).join(", "),
    ),
  ).toEqual(["Bar 9, Bar 7, Bar 4", "Kitchen 4"]);
});

it("groups shared jobs once and includes a reserved table in the free count", () => {
  const readyRows: TableSignal[] = [ready(["Bar", 3]), { kind: "held", count: 2 }];
  const first = seated({ zoneId: "room", signals: [...readyRows, noOrderWarning(at(1))] });
  const second = seated({
    id: "t5",
    label: "5",
    zoneId: "garden",
    signals: [...readyRows, noOrderWarning(at(1))],
  });
  const booked = table({ id: "t6", label: "6", nextReservation: { time: "21:30" } });
  const calm = seated({ id: "t8", label: "8" }, { id: "v8", tableIds: ["t8"] });
  const jobs = floorJobs([first, second, booked, calm], now);

  expect(jobs.stations[0]?.map(({ name }) => name)).toEqual(["4 and 5"]);
  expect(jobs.other.map(({ kind, name, marks }) => [kind, name, marks])).toEqual([
    ["table-warning", "4 and 5", [{ icon: "floor-held", name: "Held" }]],
    ["reserved", "6", []],
  ]);
  expect(jobs.calm.map(({ id }) => id)).toEqual(["t8"]);
  expect(jobs.free.map(({ id }) => id)).toEqual(["t6"]);
});

it.each([
  ["on its own", null],
  ["joined to another that needs moving too", "join-1"],
])(
  "leaves a table that needs moving %s out of the free tables and keeps its row",
  (_how, joinId) => {
    const needsMoving = (id: string, label: string) =>
      table({
        id,
        label,
        today: {
          placement: { x: 16, y: 14, width: 8, height: 8, shape: "rect", rotation: 0 },
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId,
          joinSeats: joinId === null ? null : 8,
          zoneRevision: 7,
          needsMoving: true,
        },
      });
    const tables = [
      needsMoving("t4", "4"),
      needsMoving("t5", "5"),
      table({ id: "t6", label: "6" }),
    ];

    const jobs = floorJobs(tables, now);
    expect(jobs.free.map(({ id }) => id)).toEqual(["t6"]);
    expect(jobs.other.map(({ kind, table: { id } }) => [kind, id])).toEqual([
      ["moving", "t4"],
      ["moving", "t5"],
    ]);
  },
);

it("names a delivery destination in List by the table's name for today", () => {
  const destination = table({
    label: "4",
    state: "delivery-pending",
    pendingDeliveries: 1,
    today: {
      placement: { x: 16, y: 14, width: 8, height: 8, shape: "rect", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 7,
      name: "Window",
      joinName: null,
      needsMoving: false,
    },
  });

  expect(floorJobs([destination], now).other).toMatchObject([{ kind: "delivery", name: "Window" }]);
});

it("names a physical join with the map's plus in collection and other jobs", () => {
  const today = {
    placement: null,
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: "join-1",
    joinSeats: 8,
    zoneRevision: 7,
  };
  const signals = [ready(["Bar", 33]), noOrderWarning(at(33))];
  const party = { tableIds: ["t4", "t12"] };
  const jobs = floorJobs(
    [
      seated({ today, label: "Terrace 12", shortName: "T12", id: "t12", signals }, party),
      seated({ today, label: "Courtyard 4", shortName: "C4", signals }, party),
    ],
    now,
  );
  expect.soft(jobs.stations[0]?.map(({ name }) => name)).toEqual(["C4 + T12"]);
  expect(jobs.other.map(({ kind, name }) => [kind, name])).toEqual([["table-warning", "C4 + T12"]]);
});

const draft = {
  billId: "b1",
  billNumber: 1,
  ownerId: "p1",
  ownerName: "Marta",
  lineCount: 2,
  savedAt: at(3),
};

it("gives a table one entry: its most urgent job, its course, and its other jobs as marks", () => {
  const late = seated(
    {
      timingBand: "overdue",
      waitingSince: at(12),
      waitingStationName: "Kitchen",
      waitingCourseName: "Mains",
      signals: [{ kind: "held", count: 1 }, noOrderWarning(at(4))],
    },
    { unsentDrafts: [draft] },
  );

  expect(floorJobs([late], now).other).toEqual([
    expect.objectContaining({
      kind: "overdue",
      name: "4",
      course: "Mains",
      text: "Late",
      time: "12 min",
      marks: [
        { icon: "floor-timer", name: "Take the order" },
        { icon: "floor-unsent", name: "Not sent" },
        { icon: "floor-held", name: "Held" },
      ],
    }),
  ]);
});

it("keeps clearing on the occupied member when another table leads the joined order", () => {
  const party = { tableIds: ["t4", "t5"] };
  const late = seated({ timingBand: "overdue", waitingSince: at(10) }, party);
  const five = seated(
    { id: "t5", label: "5", signals: [{ kind: "needs_clearing", since: at(2) }] },
    party,
  );
  expect(floorJobs([five], now).other).toMatchObject([{ kind: "clearing", time: "2 min ago" }]);
  expect(floorJobs([late, five], now).other).toMatchObject([
    {
      kind: "overdue",
      table: { id: "t4" },
      marks: [],
      guestJobs: [{ kind: "clearing", text: "Clear the table", table: { id: "t5" } }],
    },
  ]);
});

it("gives a joined party one entry, led by the job of the member that has waited longest", () => {
  const party = { tableIds: ["t4", "t5"] };
  const newer = seated(
    { timingBand: "forgotten", waitingSince: at(16), waitingCourseName: "Drinks" },
    party,
  );
  const older = seated(
    {
      id: "t5",
      label: "5",
      timingBand: "forgotten",
      waitingSince: at(23),
      waitingCourseName: "Mains",
      condition: "needs_clearing",
    },
    party,
  );

  const [entry, ...rest] = floorJobs([newer, older], now).other;
  expect(rest).toEqual([]);
  expect(entry).toMatchObject({
    kind: "forgotten",
    name: "4 and 5",
    course: "Mains",
    time: "23 min",
    since: Date.parse(at(23)),
    marks: [],
    guestJobs: [{ kind: "clearing", text: "Clear the table", table: { id: "t5" } }],
  });
  expect(entry?.table.id).toBe("t5");
});

it("names a party's entry by its tables, as the map does, never by the party's own name", () => {
  const party = { tableIds: ["t4", "t5"], name: "Grandma Josephine's 90th birthday" };
  const first = seated({ timingBand: "overdue", waitingSince: at(12) }, party);
  const second = seated({ id: "t5", label: "5", signals: [noOrderWarning(at(2))] }, party);
  const alone = seated(
    { id: "t7", label: "7", timingBand: "overdue", waitingSince: at(5) },
    {
      id: "v7",
      tableIds: ["t7"],
      name: "Ana",
    },
  );

  expect(floorJobs([first, second, alone], now).other.map(({ name }) => name)).toEqual([
    "4 and 5",
    "7",
  ]);
});

it("leaves the course out of a late entry whose dish has none", () => {
  const late = seated({ timingBand: "overdue", waitingSince: at(12) });

  expect(floorJobs([late], now).other[0]).not.toHaveProperty("course");
});

it("shows a table's next job in Other jobs while its dishes wait under To collect", () => {
  const ready = seated({ signals: [ready_(["Kitchen", 2]), { kind: "held", count: 1 }] });

  const jobs = floorJobs([ready], now);
  expect(jobs.stations).toHaveLength(1);
  expect(jobs.other.map(({ kind, marks }) => [kind, marks])).toEqual([["held", []]]);
});

it("keeps a due booking on a busy table as its own row and folds a later booking in silently", () => {
  const due = seated({
    timingBand: "overdue",
    waitingSince: at(12),
    nextReservation: { time: "22:00", due: true },
  });
  const later = seated(
    { id: "t7", label: "7", signals: [noOrderWarning(at(2))], nextReservation: { time: "23:00" } },
    { id: "v7", tableIds: ["t7"] },
  );

  expect(
    floorJobs([due, later], now).other.map(({ kind, name, marks }) => [kind, name, marks]),
  ).toEqual([
    ["overdue", "4", []],
    ["table-warning", "7", []],
    ["reserved", "4", []],
  ]);
});

it("puts the evening booking before the joined table's after-midnight booking", () => {
  const party = { tableIds: ["t4", "t5"] };
  const night = seated({ nextReservation: { time: "00:05", nextDay: true, due: true } }, party);
  const evening = seated(
    { id: "t5", label: "5", nextReservation: { time: "23:55", due: true } },
    party,
  );
  expect(floorJobs([night, evening], now).other[0]?.time).toBe("23:55");
});

it("names, times and moves a party's booking row by the table whose booking is soonest", () => {
  const party = { tableIds: ["t4", "t5"] };
  const later = seated({ nextReservation: { time: "22:00", due: true } }, party);
  const sooner = seated(
    { id: "t5", label: "5", nextReservation: { time: "21:59", due: true } },
    party,
  );

  const rows = floorJobs([later, sooner], now).other;
  expect(rows.map(({ table, name, time }) => [table.id, name, time])).toEqual([
    ["t5", "4 and 5", "21:59"],
    ["t4", "4", "22:00"],
  ]);
  for (const row of rows) expect(row.time).toBe(row.table.nextReservation?.time);
});

it("puts a due booking's own row below every other job, a free table's booking included", () => {
  const due = seated({
    timingBand: "overdue",
    waitingSince: at(12),
    nextReservation: { time: "22:00", due: true },
  });
  const booked = table({ id: "t6", label: "6", nextReservation: { time: "21:30" } });

  expect(
    floorJobs([due, booked], now).other.map(({ kind, table: { id }, time }) => [kind, id, time]),
  ).toEqual([
    ["overdue", "t4", "12 min"],
    ["reserved", "t6", "21:30"],
    ["reserved", "t4", "22:00"],
  ]);
});
