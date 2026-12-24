import { expect, it } from "vitest";
import { layoutPath } from "./zone-paths.js";

it("a floor plan link goes back to the page that opened it", () => {
  const back = (from: string) =>
    new URL(layoutPath("s1", "z1", from), location.origin).searchParams.get("back");
  expect(back("/ways-to-order/way/tables")).toBe("/ways-to-order/way/tables");
  expect(back("/floor-plans")).toBe("/floor-plans");
});
