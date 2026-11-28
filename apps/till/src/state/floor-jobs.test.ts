import { expect, it } from "vitest";
import type { ReadyAtStation, TableSignal } from "@waitron/shared";
import { seated, table } from "../../test/party-app-fixture.js";
import { dueStepSignal } from "../../test/service-steps.js";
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
    jobs.stations.map((rows) => rows.map(({ station, name }) => [station.stationName, name])),
  ).toEqual([
    [
      ["Bar", "9"],
      ["Bar", "7"],
      ["Bar", "4"],
    ],
    [["Kitchen", "4"]],
  ]);
});

it("groups shared jobs once, keeps local steps and includes a reserved table in the free count", () => {
  const signal = ready(["Bar", 3]);
  const readyRows: TableSignal[] = [signal, { kind: "held", count: 2 }];
  const first = seated({ signals: [...readyRows, dueStepSignal("Offer water", at(2))] });
  const second = seated({
    id: "t5",
    label: "5",
    signals: [...readyRows, dueStepSignal("Bring bread", at(1))],
  });
  const booked = table({
    id: "t6",
    label: "6",
    nextReservation: { time: "21:30" },
  });
  const calm = seated({ id: "t8", label: "8" }, { id: "v8", tableIds: ["t8"] });
  const jobs = floorJobs([first, second, booked, calm], now);

  expect(jobs.stations[0]?.map(({ name }) => name)).toEqual(["4+5"]);
  expect(jobs.other.map(({ kind, name }) => [kind, name])).toEqual([
    ["step", "4"],
    ["step", "5"],
    ["held", "4+5"],
    ["reserved", "6"],
  ]);
  expect(jobs.calm.map(({ id }) => id)).toEqual(["t8"]);
  expect(jobs.free.map(({ id }) => id)).toEqual(["t6"]);
});
