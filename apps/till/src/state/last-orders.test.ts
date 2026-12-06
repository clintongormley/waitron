import { describe, expect, it } from "vitest";
import type { LastOrdersState } from "@waitron/shared";
import { LastOrders } from "./last-orders.js";

const at = (time: string) => Date.parse(`2026-12-06T${time}:00.000Z`);

/** The design's worked table at 14:30: Kitchen stops mains at 14:45, Bar takes desserts until 16:00,
 * and the next period sells the toast. */
const answer: LastOrdersState = {
  stations: [
    { id: "st-kitchen", name: "Kitchen" },
    { id: "st-bar", name: "Bar" },
  ],
  menus: [{ menuId: "m-lunch", periodName: "Lunch", ended: false, until: null }],
  dishes: [
    {
      menuId: "m-lunch",
      menuItemId: "mi-main",
      stopsAt: "2026-12-06T14:45:00.000Z",
      stationId: "st-kitchen",
      noPreparation: false,
    },
    {
      menuId: "m-lunch",
      menuItemId: "mi-dessert",
      stopsAt: "2026-12-06T16:00:00.000Z",
      stationId: "st-bar",
      noPreparation: false,
    },
    {
      menuId: "m-lunch",
      menuItemId: "mi-toast",
      stopsAt: null,
      stationId: null,
      noPreparation: false,
    },
  ],
  now: "2026-12-06T14:30:00.000Z",
};

/** The tablet's clock reads three minutes behind the box's when the answer arrives. */
const read = () => LastOrders.read(answer, at("14:27"));
/** The till's clock when the box's reads `time`. */
const tillAt = (time: string) => at(time) - 3 * 60_000;

describe("LastOrders", () => {
  it("counts from the box's time, not the tablet's", () => {
    expect(read().boxNow(tillAt("14:34"))).toBe(at("14:34"));
  });

  it.each([
    ["14:34", "normal"],
    ["14:35", "clock"],
    ["14:44", "clock"],
    ["14:45", "stopped"],
    ["15:30", "stopped"],
  ] as const)("draws a main stopping at 14:45 as %s at %s", (time, state) => {
    expect(read().dishState("mi-main", tillAt(time))).toBe(state);
  });

  it.each(["14:35", "14:45", "15:00"])(
    "draws no clock on the dessert Bar takes until 16:00 at %s",
    (time) => {
      expect(read().dishState("mi-dessert", tillAt(time))).toBe("normal");
    },
  );

  it("draws the dessert's clock from 15:50 and stops it at 16:00", () => {
    expect(read().dishState("mi-dessert", tillAt("15:50"))).toBe("clock");
    expect(read().dishState("mi-dessert", tillAt("16:00"))).toBe("stopped");
  });

  it("never stops a dish with no stop, or one the answer does not name", () => {
    expect(read().dishState("mi-toast", tillAt("23:59"))).toBe("normal");
    expect(read().dishState("mi-unknown", tillAt("23:59"))).toBe("normal");
    expect(read().dishState(undefined, tillAt("23:59"))).toBe("normal");
  });

  it("names the station a stopped dish asks", () => {
    expect(read().dish("mi-main")).toEqual({
      menuId: "m-lunch",
      stopsAt: at("14:45"),
      station: { id: "st-kitchen", name: "Kitchen" },
      noPreparation: false,
    });
    expect(read().dish("mi-toast")?.station).toBeNull();
    expect(read().dish("mi-unknown")).toBeUndefined();
  });

  it("clocks a section only when every dish under it has a clock", () => {
    expect(read().everyClocked(["mi-main", "mi-dessert"], tillAt("14:40"))).toBe(false);
    expect(read().everyClocked(["mi-main"], tillAt("14:40"))).toBe(true);
    expect(read().everyClocked(["mi-main"], tillAt("14:50"))).toBe(true);
    expect(read().everyClocked(["mi-main", "mi-dessert"], tillAt("15:55"))).toBe(true);
    expect(read().everyClocked([], tillAt("15:55"))).toBe(false);
  });

  it("keeps time while a shown dish has a stop still ahead", () => {
    expect(read().stopAhead(["mi-main", "mi-toast"], tillAt("14:31"))).toBe(true);
    expect(read().stopAhead(["mi-main", "mi-toast"], tillAt("14:45"))).toBe(false);
    expect(read().stopAhead(["mi-toast", "mi-unknown"], tillAt("14:31"))).toBe(false);
    expect(read().stopAhead(["mi-main", "mi-dessert"], tillAt("14:45"))).toBe(true);
  });
});
