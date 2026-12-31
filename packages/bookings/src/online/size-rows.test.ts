import { expect, it } from "vitest";
import { sizeRows, resizeLimits } from "./size-rows.js";

it("folds only neighbouring sizes that agree in every zone without a numeric cap", () => {
  expect(
    sizeRows([
      [null, null, null, null, null, null, null, null],
      [2, 2, null, null, 0, null, 0, 0],
    ]),
  ).toEqual([
    [1, 1],
    [2, 2],
    [3, 4],
    [5, 5],
    [6, 6],
    [7, 8],
  ]);
});

it("keeps an expanded range intact while a limit inside it changes", () => {
  const limits = [[null, null, 1, null, null, null]];
  expect(sizeRows(limits, [[2, 4]])).toEqual([
    [1, 1],
    [2, 4],
    [5, 6],
  ]);
  expect(sizeRows(limits)).toEqual([
    [1, 2],
    [3, 3],
    [4, 6],
  ]);
});

it("keeps a closed zone closed for larger parties but never copies a numeric cap", () => {
  expect(resizeLimits([1, 0], 4)).toEqual([1, 0, 0, 0]);
  expect(resizeLimits([0, 1], 4)).toEqual([0, 1, null, null]);
  expect(resizeLimits([], 2)).toEqual([null, null]);
  expect(resizeLimits([null, 2, 0], 2)).toEqual([null, 2]);
});

it("drops sizes above the new largest party even while a group is open", () => {
  expect(sizeRows([[2, null, null]], [[2, 8]])).toEqual([
    [1, 1],
    [2, 3],
  ]);
});
