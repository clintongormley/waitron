import { expect, it } from "vitest";
import { unservedAfterServe } from "./bill-state.js";

const unserved = [
  { lineId: "rice", dishName: "Rice", quantity: "1.500", released: true },
  { lineId: "fish", dishName: "Fish", quantity: "1.000", released: true },
];

it("keeps the exact remainder of each dish when Serve used the revision the list describes", () => {
  expect(
    unservedAfterServe(
      unserved,
      [
        { lineId: "rice", quantity: "1" },
        { lineId: "fish", quantity: "1" },
      ],
      3,
      3,
    ),
  ).toEqual([{ ...unserved[0], quantity: "0.500" }]);
});

it("drops the list when Serve used a different revision", () => {
  expect(unservedAfterServe(unserved, [{ lineId: "rice", quantity: "1" }], 3, 4)).toEqual([]);
});
