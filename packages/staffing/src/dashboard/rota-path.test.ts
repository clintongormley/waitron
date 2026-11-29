import { expect, it } from "vitest";
import { rewriteCalendarRotaPath } from "./rota-path.js";

it.each([
  [
    "/opening-hours/view/%72ota/week/2026-11-30/area/station%3Akitchen",
    "/rota/view/week/week/2026-11-30/area/station%3Akitchen",
  ],
  [
    "/opening-hours/view/staffing/month/2026-12/area/~/painter/special-day/special-day/day%2Fone",
    "/rota/view/month/month/2026-12/area/~/painter/special-day/special-day/day%2Fone",
  ],
  [
    "/opening-hours/view/staffing/area/%E0%A4%A/month/2026-12/unknown/two",
    "/rota/view/month/month/2026-12",
  ],
  ["/opening-hours/view/week/week/2026-11-30", undefined],
  ["/elsewhere/view/rota/week/2026-11-30", undefined],
])("moves %s to %s", (address, expected) => {
  expect(rewriteCalendarRotaPath(address)).toBe(expected);
});
