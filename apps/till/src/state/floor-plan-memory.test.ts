import { afterEach, expect, it } from "vitest";
import { rememberedFloorPlan, rememberedFloorZone } from "./floor-plan-memory.js";

const identity = { origin: "https://box.example", deviceId: "floor-test" };
const key = (kind: "floor-plan" | "floor-zone") =>
  `waitron.${kind}.${JSON.stringify([identity.origin, identity.deviceId])}`;

afterEach(() => {
  localStorage.removeItem(key("floor-plan"));
  localStorage.removeItem(key("floor-zone"));
});

it("uses the remaining table shapes when parts of a saved floor plan are invalid", () => {
  localStorage.setItem(
    key("floor-plan"),
    JSON.stringify([
      ["terrace", 17, 2, 4, 4, 0],
      ["terrace", 4, 2, 8, 6],
      ["terrace", 17, 2, -4, 4],
      ["room", 9, 3, 5, 6],
    ]),
  );

  expect(rememberedFloorPlan(identity)).toEqual(
    new Map([
      ["terrace", [{ x: 4, y: 2, width: 8, height: 6 }]],
      ["room", [{ x: 9, y: 3, width: 5, height: 6 }]],
    ]),
  );
});

it("starts without a remembered room when its saved zone is unreadable", () => {
  localStorage.setItem(key("floor-zone"), '{"id":"terrace"');

  expect(rememberedFloorZone(identity)).toEqual([]);
});
