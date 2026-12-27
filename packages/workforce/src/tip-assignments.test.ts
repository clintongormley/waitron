import { departments } from "@waitron/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import * as api from "./index.js";
import { tipMembers } from "./schema/tip-sharing.js";
import { attendanceFixture } from "../test/attendance-fixture.js";

const f = attendanceFixture();
const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const morning = "2026-01-05T09:00:00.000Z";
const bar = { id: "bar", name: "Bar" };
const deli = { id: "deli", name: "Deli" };

beforeEach(async () => {
  await f.suite.db.insert(departments).values([
    { ...bar, tradingName: "Main" },
    { ...deli, tradingName: "Main" },
  ]);
});
const list = (departmentId: string, until?: string) =>
  f.suite.db
    .insert(tipMembers)
    .values({ departmentId, personId: f.personId, from: "2026-01-01", ...(until && { until }) });
const clockIn = (tipDepartment?: string | null, at = morning) =>
  f.run((tx) =>
    f.backend.clockIn(tx, {
      ...f.event(at),
      clock,
      ...(tipDepartment !== undefined && { tipDepartment }),
    }),
  );
const start = async () => (await f.entries()).filter((e) => e.entryKind === "in").at(-1)!;
const working = async (at: string, choice?: string | null) => {
  const { id: entryId, eventAt } = await start();
  return f.run((tx) =>
    api.workingTipOptions(tx, f.personId, { entryId, eventAt }, new Date(at), choice),
  );
};
const changes = async () =>
  (
    await f.suite.db
      .select()
      .from(api.tipAssignments)
      .where(eq(api.tipAssignments.entryId, (await start()).id))
  )[0]?.changes;
const options = (at: string) =>
  f.run((tx) => api.clockTipOptions(tx, f.personId, new Date(at), clock));

describe("clocking in on two departments' tip lists", () => {
  beforeEach(async () => {
    await list("bar");
    await list("deli");
  });

  it("needs a listed department before the clock-in is recorded", async () => {
    for (const choice of [undefined, "kitchen"])
      await expect(clockIn(choice)).rejects.toMatchObject({ code: "attendance.state_changed" });
    expect(await f.entries()).toEqual([]);
    await clockIn("deli");
    expect(await changes()).toEqual([
      { at: 0, departments: ["deli"], chosen: true, by: f.personId, recordedAt: morning },
    ]);
  });

  it.each([
    ["one department", "deli", "deli"],
    ["every department", null, null],
  ])("offers last time's choice of %s again", async (_, choice, last) => {
    expect(await options(morning)).toEqual({ assignments: [], tipDepartments: [bar, deli] });
    await clockIn(choice);
    await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-05T17:00:00Z")));
    expect(await options("2026-01-06T09:00:00Z")).toEqual({
      assignments: [],
      tipDepartments: [bar, deli],
      lastTipDepartment: last,
    });
  });

  it("does not offer last time's department once the person has left its list", async () => {
    await f.suite.db
      .insert(departments)
      .values({ id: "terrace", name: "Terrace", tradingName: "Main" });
    await list("terrace", "2026-01-06");
    await clockIn("terrace");
    await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-05T17:00:00Z")));
    const next = await options("2026-01-06T09:00:00Z");
    expect(next).toEqual({ assignments: [], tipDepartments: [bar, deli] });
  });

  it("moves a person at work to a listed department from the minute they choose it", async () => {
    await clockIn("bar");
    expect(await working("2026-01-05T10:00:00Z")).toEqual({
      tipDepartments: [bar, deli],
      currentTipDepartment: "bar",
    });
    expect(await working("2026-01-05T12:00:40Z", "deli")).toMatchObject({
      currentTipDepartment: "deli",
    });
    expect(await working("2026-01-05T11:59:00Z")).toMatchObject({ currentTipDepartment: "bar" });
    expect(await working("2026-01-05T12:30:00Z", "kitchen")).toBeUndefined();
    expect(await working("2026-01-05T13:00:00Z", null)).toMatchObject({
      currentTipDepartment: null,
    });
    expect((await changes())!.map(({ at, departments }) => [at, departments])).toEqual([
      [0, ["bar"]],
      [Date.parse("2026-01-05T12:00:00Z"), ["deli"]],
      [Date.parse("2026-01-05T13:00:00Z"), ["bar", "deli"]],
    ]);
  });
});

it("asks nothing of a person on one list, and refuses a choice sent for them", async () => {
  await list("bar");
  await expect(clockIn("bar")).rejects.toMatchObject({ code: "attendance.state_changed" });
  await clockIn();
  expect(await options(morning)).toEqual({ assignments: [] });
  expect(await working("2026-01-05T10:00:00Z")).toBeUndefined();
});

it("exports each shift's departments from the time the person worked in them", async () => {
  const read = () => f.run((tx) => api.readPersonalTipAssignments(tx, clock, f.personId));
  expect(await read()).toEqual([]);
  await clockIn(undefined, "2026-01-04T09:00:00.000Z");
  await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-04T17:00:00Z")));
  expect(await read()).toEqual([]);
  await list("bar");
  await list("deli");
  await f.suite.db.update(tipMembers).set({ from: "2026-01-05" });
  await clockIn("bar");
  await working("2026-01-05T12:00:40Z", "deli");
  expect(await read()).toEqual([
    { from: morning, departments: ["bar"] },
    { from: "2026-01-05T12:00:00.000Z", departments: ["deli"] },
  ]);
});
