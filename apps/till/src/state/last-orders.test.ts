import { afterEach, describe, expect, it, vi } from "vitest";
import type { LastOrdersState } from "@waitron/shared";
import { LastOrders } from "./last-orders.js";

afterEach(() => vi.restoreAllMocks());

const at = (time: string) =>
  Date.parse(`2026-12-06T${time.length === 5 ? `${time}:00` : time}.000Z`);

const dish = (key: string, stopsAt: string | null, stationId: string | null) => ({
  menuId: "m-lunch",
  menuItemId: `mi-${key}`,
  stopsAt: stopsAt === null ? null : `2026-12-06T${stopsAt}:00.000Z`,
  stationId,
  ownStop: stopsAt !== null,
  noPreparation: false,
});
/** The design's worked table at 14:30: Kitchen stops mains at 14:45, Bar takes desserts until 16:00,
 * and the next period sells the toast. */
const answer: LastOrdersState = {
  stations: [
    { id: "st-kitchen", name: "Kitchen" },
    { id: "st-bar", name: "Bar" },
  ],
  menus: [{ menuId: "m-lunch", periodName: "Lunch", ended: false, until: null }],
  dishes: [
    dish("main", "14:45", "st-kitchen"),
    dish("dessert", "16:00", "st-bar"),
    dish("toast", null, null),
  ],
  now: "2026-12-06T14:30:00.000Z",
  timeZone: "Europe/Madrid",
};

/** Read when the tablet's steady clock reads 5 s; the box's moments are counted on from there. */
const read = () => LastOrders.read(answer, 5_000);

describe("LastOrders", () => {
  it.each([
    ["mi-main", "14:34", "normal"],
    ["mi-main", "14:35", "clock"],
    ["mi-main", "14:45", "stopped"],
    ["mi-dessert", "14:45", "normal"],
  ] as const)("draws %s at the box's %s as %s", (id, time, state) => {
    expect(read().dishState(id, at(time))).toBe(state);
  });

  it("counts on from the box's time by the tablet's steady clock, and tells when its own clock moved", () => {
    const state = LastOrders.read(answer);
    expect(state.drifted()).toBe(false);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 20 * 60_000);
    expect(state.boxNow()).toBeLessThan(at("14:31"));
    expect(state.dishState("mi-main")).toBe("normal");
    expect(state.drifted()).toBe(true);
    expect(read().boxNow(5_000 + 4 * 60_000)).toBe(at("14:34"));
  });

  it("never stops a dish with no stop, or one the answer does not name", () => {
    expect(read().dishState("mi-toast", at("23:59"))).toBe("normal");
    expect(read().dishState("mi-unknown", at("23:59"))).toBe("normal");
    expect(read().dishState(undefined, at("23:59"))).toBe("normal");
  });

  it("names the station a stopped dish asks", () => {
    expect(read().dish("mi-main")).toEqual({
      menuId: "m-lunch",
      stopsAt: at("14:45"),
      station: { id: "st-kitchen", name: "Kitchen" },
      ownStop: true,
      noPreparation: false,
    });
    expect(read().dish("mi-toast")?.station).toBeNull();
  });

  it("clocks a section only when every dish under it has a clock or has stopped", () => {
    expect(read().everyClocked(["mi-main", "mi-dessert"], at("14:40"))).toBe(false);
    expect(read().everyClocked(["mi-main"], at("14:50"))).toBe(true);
    expect(read().everyClocked([], at("14:50"))).toBe(false);
  });

  it.each([
    ["14:31", "14:35"],
    ["14:35", "14:36"],
    ["14:44:30", "14:45"],
    ["14:45", "15:50"],
    ["15:59:59", "16:00"],
    ["16:00", undefined],
  ])("at %s, next changes a mark or a countdown at %s", (now, next) => {
    expect(read().nextChange(at(now))).toBe(next === undefined ? undefined : at(next));
  });
});
