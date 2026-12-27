import { expect, it } from "vitest";
import { BY_DAY_CLOSE, cancelledBy, isByDayClose } from "./by-day-close.js";

it("tells the day close from a person", () => {
  expect(isByDayClose(BY_DAY_CLOSE)).toBe(true);
  expect(isByDayClose("person-1")).toBe(false);
  expect(isByDayClose({ personId: "person-1" })).toBe(false);
});

it("names who took a dish off service, or nobody for the day close", () => {
  expect(cancelledBy("person-1")).toEqual({ actorId: "person-1", byClose: false });
  expect(cancelledBy(BY_DAY_CLOSE)).toEqual({ actorId: null, byClose: true });
});
