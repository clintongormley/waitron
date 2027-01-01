import { expect, it } from "vitest";
import type {
  AttendanceDayView,
  AttendanceLookups,
  AttendanceManagerQueue,
  FinishedAttendanceDay,
} from "../attendance-contract.js";
import { approvalTargets, reviewDay, reviewView } from "./review-day.js";

const day = (personId: string, date: string, more: Partial<FinishedAttendanceDay> = {}) =>
  ({ personId, date, digest: `${personId} ${date}`, times: [], ...more }) as FinishedAttendanceDay;
const shift = (shiftId: string) => ({ shiftId }) as never;

it("finds only that person's day with a difference to review, and never my own unless I may approve it", () => {
  const ana = day("ana", "2026-12-02", { reviewDifferenceMinutes: 0 });
  const boss = day("boss", "2026-12-02", { reviewDifferenceMinutes: 15 });
  const queue: AttendanceManagerQueue = {
    items: [],
    finishedDays: [
      day("ana", "2026-12-01"),
      day("ben", "2026-12-02", { reviewDifferenceMinutes: 30 }),
      ana,
      boss,
    ],
  };
  const lookups = (canSelfApprove: boolean): AttendanceLookups => ({
    viewer: { personId: "boss", canSelfApprove },
    people: [],
  });
  expect(reviewDay(queue, lookups(false), "ana", "2026-12-02")).toBe(ana);
  expect(reviewDay(queue, lookups(false), "ana", "2026-12-01")).toBeUndefined();
  expect(reviewDay(queue, lookups(false), "boss", "2026-12-02")).toBeUndefined();
  expect(reviewDay(queue, lookups(true), "boss", "2026-12-02")).toBe(boss);
  expect(reviewDay(queue, null, "ana", "2026-12-02")).toBeUndefined();
  expect(reviewDay(null, lookups(false), "ana", "2026-12-02")).toBeUndefined();
});

it("approves the exact record shown, and says so only when the day was opened", () => {
  const days = [day("ana", "2026-12-02", { workedMinutes: 480 })];
  const target = { personId: "ana", date: "2026-12-02", digest: "ana 2026-12-02" };
  expect(approvalTargets(days, false)).toEqual([target]);
  expect(approvalTargets(days, true)).toEqual([{ ...target, openedDay: true }]);
});

it("adds the rota a shift was compared with, its adjoining parts too, when the day has none", () => {
  const view = { date: "2026-12-02" } as AttendanceDayView;
  const compared = day("ana", "2026-12-02", {
    reviewShifts: [
      { rota: shift("lunch"), adjoining: [shift("dinner")] },
      { rota: null },
      { rota: shift("late") },
    ] as never,
  });
  expect(reviewView(view, compared).rotaShifts).toEqual(
    ["lunch", "dinner", "late"].map((shiftId) => ({ shiftId })),
  );
  const own = { ...view, rotaShifts: [shift("own")] };
  expect(reviewView(own, compared)).toBe(own);
  expect(reviewView(view, day("ana", "2026-12-02"))).toBe(view);
});
