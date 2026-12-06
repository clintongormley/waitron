import { describe, expect, it } from "vitest";
import type { LastOrdersState } from "@waitron/shared";
import { LastOrders } from "./last-orders.js";

const at = (time: string) => Date.parse(`2026-12-06T${time}:00.000Z`);

const dish = (key: string, stopsAt: string | null, stationId: string | null) => ({
  menuId: "m-lunch",
  menuItemId: `mi-${key}`,
  stopsAt: stopsAt === null ? null : `2026-12-06T${stopsAt}:00.000Z`,
  stationId,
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
};

/** The tablet's clock reads three minutes behind the box's when the answer arrives. */
const read = () => LastOrders.read(answer, at("14:27"));
/** The till's clock when the box's reads `time`. */
const tillAt = (time: string) => at(time) - 3 * 60_000;

describe("LastOrders", () => {
  it.each([
    ["mi-main", "14:34", "normal"],
    ["mi-main", "14:35", "clock"],
    ["mi-main", "14:45", "stopped"],
    ["mi-dessert", "14:45", "normal"],
  ] as const)(
    "draws %s at the box's %s as %s, counting from the box's clock",
    (id, time, state) => {
      expect(read().dishState(id, tillAt(time))).toBe(state);
    },
  );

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
  });

  it("clocks a section only when every dish under it has a clock or has stopped", () => {
    expect(read().everyClocked(["mi-main", "mi-dessert"], tillAt("14:40"))).toBe(false);
    expect(read().everyClocked(["mi-main"], tillAt("14:50"))).toBe(true);
    expect(read().everyClocked([], tillAt("14:50"))).toBe(false);
  });

  it("keeps time while a shown dish has a stop still ahead", () => {
    expect(read().stopAhead(["mi-main", "mi-toast"], tillAt("14:31"))).toBe(true);
    expect(read().stopAhead(["mi-main", "mi-toast"], tillAt("14:45"))).toBe(false);
    expect(read().stopAhead(["mi-toast", "mi-unknown"], tillAt("14:31"))).toBe(false);
  });
});
