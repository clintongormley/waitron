import { expect, it } from "vitest";
import type { ReadyAtStation, TableSignal } from "@waitron/shared";
import { seated, table } from "../../test/party-app-fixture.js";
import { noOrderWarning } from "../../test/table-warning.js";
import { floorJobs } from "./floor-jobs.js";

const now = Date.parse("2026-11-28T12:00:00Z");
const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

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
  expect(jobs.other.map(({ kind, name }) => [kind, name])).toEqual([
    ["table-warning", "4 and 5"],
    ["held", "4 and 5"],
    ["reserved", "6"],
  ]);
  expect(jobs.calm.map(({ id }) => id)).toEqual(["t8"]);
  expect(jobs.free.map(({ id }) => id)).toEqual(["t6"]);
});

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
