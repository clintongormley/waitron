import { describe, expect, it } from "vitest";
import {
  GRID_SQUARE_PX,
  CUE_MIN_PX,
  MAX_FIT_SCALE,
  NAME_MIN_PX,
  NEW_TABLE_SIZE,
  automaticNames,
  bounds,
  clampToGrid,
  cropToTables,
  firstFreeSpot,
  fitScale,
  fitSmallMap,
  gridExtent,
  joinOverlapArea,
  nearestClearStep,
  resizeCursor,
  outward,
  resizeFrom,
  resizeFromCorner,
  cornerSides,
  rotatedRect,
  sameRect,
  showsCue,
  showsName,
  snapToSquare,
  stepInside,
  unionRect,
  type PlanPlacement,
} from "./floor-plan-geometry.js";

function table(x: number, y: number, width: number, height: number, rotation = 0): PlanPlacement {
  return { x, y, width, height, shape: "rect", rotation };
}

/** The area two circles share when their edges cross: radii `r1` and `r2`, centres `d` apart. */
function lens(d: number, r1: number, r2: number) {
  return (
    r1 ** 2 * Math.acos((d ** 2 + r1 ** 2 - r2 ** 2) / (2 * d * r1)) +
    r2 ** 2 * Math.acos((d ** 2 + r2 ** 2 - r1 ** 2) / (2 * d * r2)) -
    0.5 * Math.sqrt((r1 + r2 - d) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2))
  );
}

/** The table mirrored across the plan's diagonal (x with y, width with height), to run a case
 * along the other axis; unturned tables only, as the rotation is kept. */
function swap(p: PlanPlacement): PlanPlacement {
  return { ...p, x: p.y, y: p.x, width: p.height, height: p.width };
}

describe("floor plan geometry", () => {
  it("names its constants", () => {
    expect(GRID_SQUARE_PX).toBe(12);
    expect(NEW_TABLE_SIZE).toBe(8);
    expect(NAME_MIN_PX).toBe(28);
    expect(CUE_MIN_PX).toBe(36);
  });

  it("snaps pixels to the nearest whole square", () => {
    expect(snapToSquare(17, 12)).toBe(1);
    expect(snapToSquare(18, 12)).toBe(2);
    expect(snapToSquare(-7, 12)).toBe(-1);
    expect(snapToSquare(25, 10)).toBe(3);
    expect(snapToSquare(18)).toBe(2);
  });

  it("clamps a coordinate to 0–999 in whole squares", () => {
    expect(clampToGrid(-3)).toBe(0);
    expect(clampToGrid(1000)).toBe(999);
    expect(clampToGrid(12.4)).toBe(12);
    expect(clampToGrid(0)).toBe(0);
    expect(clampToGrid(999)).toBe(999);
  });

  it("leaves an unturned table's box as it is", () => {
    expect(rotatedRect(table(10, 5, 8, 4))).toEqual({ x: 10, y: 5, width: 8, height: 4 });
  });

  it("turns a table about its centre, exactly at right angles", () => {
    expect(rotatedRect(table(10, 10, 8, 4, 90))).toEqual({ x: 12, y: 8, width: 4, height: 8 });
    expect(rotatedRect(table(10, 10, 8, 4, 270))).toEqual({ x: 12, y: 8, width: 4, height: 8 });
    expect(rotatedRect(table(10, 10, 8, 4, 180))).toEqual({ x: 10, y: 10, width: 8, height: 4 });
  });

  it("boxes a table turned 45° around its corners", () => {
    const box = rotatedRect(table(0, 0, 8, 4, 45));
    const side = (12 * Math.SQRT2) / 2;
    expect(box.width).toBeCloseTo(side, 4);
    expect(box.height).toBeCloseTo(side, 4);
    expect(box.x + box.width / 2).toBeCloseTo(4, 9);
    expect(box.y + box.height / 2).toBeCloseTo(2, 9);
  });

  it.each([
    [14, 16],
    [15, 8],
    [15.75, 2],
    [16, 0],
    [16.25, 0],
  ] as const)("measures the overlap with a turned table at x %s", (x, area) => {
    const target = table(10, 10, 8, 4, 90);
    expect(joinOverlapArea(table(x, 8, 4, 8), target)).toBe(area);
  });

  it("measures the visible overlap of round tables, including a narrow lens", () => {
    const round: PlanPlacement = { ...table(10, 10, 8, 8), shape: "round" };
    expect(joinOverlapArea(round, { ...round, x: 17, y: 17 })).toBe(0);
    expect(joinOverlapArea(round, { ...round, x: 18 })).toBe(0);
    expect(joinOverlapArea(round, { ...round, x: 16, y: 17, width: 2, height: 2 })).toBe(0);
    const sliver = joinOverlapArea(round, { ...round, x: 17, y: 13 });
    expect(sliver).toBeGreaterThan(0);
    expect(sliver).toBeLessThan(joinOverlapArea(round, { ...round, x: 17 }));
  });

  it("uses the angle of rectangular and oval tables", () => {
    const rectangle = table(10, 10, 8, 2, 45);
    expect(joinOverlapArea(rectangle, table(10, 13, 2, 2))).toBe(0);
    expect(joinOverlapArea(table(10, 13, 2, 2), rectangle)).toBe(0);
    expect(joinOverlapArea(rectangle, table(12, 9, 2, 2))).toBeGreaterThan(0);
    const oval: PlanPlacement = { ...table(10, 10, 12, 4, 90), shape: "round" };
    expect(joinOverlapArea(oval, table(18, 11, 2, 2))).toBe(0);
    expect(joinOverlapArea(oval, table(16, 16, 2, 2))).toBeGreaterThan(0);
    const diagonal = { ...oval, rotation: 45 };
    expect(joinOverlapArea(diagonal, table(19, 15, 2, 2))).toBeGreaterThan(0);
    expect(joinOverlapArea(diagonal, table(19, 7, 2, 2))).toBe(0);
  });

  it("joins nothing when one table stands clear above another in the same columns", () => {
    expect(joinOverlapArea(table(0, 0, 4, 4), table(0, 10, 4, 4))).toBe(0);
    expect(joinOverlapArea(table(0, 10, 4, 4), table(0, 0, 4, 4))).toBe(0);
  });

  it("overlaps a table dropped wholly on a larger round table by exactly its own area", () => {
    const round: PlanPlacement = { ...table(0, 0, 16, 16), shape: "round" };
    const small = table(6, 6, 4, 4);
    expect(joinOverlapArea(small, round)).toBeCloseTo(16, 6);
    expect(joinOverlapArea(round, small)).toBeCloseTo(16, 6);
  });

  it("measures a rectangular table against a round one by the round edge, whichever is moved", () => {
    const round: PlanPlacement = { ...table(10, 10, 8, 8), shape: "round" };
    const rectangle = table(16, 10, 4, 8);
    // The part of a circle of radius 4 beyond a chord 2 from its centre.
    const segment = 16 * Math.acos(2 / 4) - 2 * Math.sqrt(16 - 4);
    expect(joinOverlapArea(round, rectangle)).toBeCloseTo(segment, 1);
    expect(joinOverlapArea(rectangle, round)).toBeCloseTo(segment, 1);
  });

  it("measures the lens two round tables share when they overlap at a slant", () => {
    const round: PlanPlacement = { ...table(10, 10, 8, 8), shape: "round" };
    const expected = lens(Math.hypot(5, 5), 4, 4);
    expect(joinOverlapArea(round, { ...round, x: 15, y: 15 })).toBeCloseTo(expected, 1);
  });

  it("measures a turned table the same however its sides are named", () => {
    const target = table(14, 9, 3, 3);
    const oval: PlanPlacement = { ...table(8, 8, 12, 4, 45), shape: "round" };
    const sameOval: PlanPlacement = { ...table(12, 4, 4, 12, 315), shape: "round" };
    expect(joinOverlapArea(oval, target)).toBeGreaterThan(0);
    expect(joinOverlapArea(sameOval, target)).toBeCloseTo(joinOverlapArea(oval, target), 6);
    const long = table(10, 10, 8, 2, 45);
    const sameLong = table(13, 7, 2, 8, 315);
    for (const other of [table(11, 9, 2, 2), table(15, 11, 2, 2), table(10, 8, 2, 2)]) {
      expect(joinOverlapArea(sameLong, other)).toBeCloseTo(joinOverlapArea(long, other), 6);
    }
  });

  it.each([
    [table(3, 11, 10, 8, 30), table(4, 1, 8, 10, 60), 4.95],
    [table(3, 11, 10, 8, 150), table(3, 1, 8, 10, 120), 4.37],
  ])(
    "measures where two turned tables cross corner to corner, whichever is moved %#",
    (a, b, area) => {
      expect(joinOverlapArea(a, b)).toBeCloseTo(area, 1);
      expect(joinOverlapArea(b, a)).toBeCloseTo(area, 1);
    },
  );

  it("joins nothing with a small table just off a turned table's long side", () => {
    expect(joinOverlapArea(table(10, 10, 8, 2, 45), table(16, 8, 1, 2))).toBe(0);
  });

  it("measures the lens a small round table shares with a large one at either side", () => {
    const expected = lens(Math.hypot(7, 7), 8, 2);
    const large: PlanPlacement = { ...table(4, 4, 16, 16), shape: "round" };
    for (const small of [table(17, 17, 4, 4), table(3, 3, 4, 4)]) {
      const area = joinOverlapArea(large, { ...small, shape: "round" });
      expect(Math.abs(area - expected) / expected).toBeLessThan(0.05);
    }
  });

  it("settles just outside another table while keeping the whole group on the grid", () => {
    const group = [table(1, 0, 4, 4), table(5, 0, 4, 4)];
    const tables = [table(8, 0, 4, 4), table(10, 4, 4, 4)];
    expect(nearestClearStep(group, tables, { dx: 0, dy: 0 })).toEqual({ dx: -1, dy: 0 });
    expect(nearestClearStep(group, tables, { dx: -1, dy: 0 })).toEqual({ dx: -1, dy: 0 });
  });

  it("lets a round table land with its box over a table's corner where its edge stays clear", () => {
    const round: PlanPlacement = { ...table(0, 20, 8, 8), shape: "round" };
    const tables = [table(17, 17, 4, 4), table(10, 30, 4, 4)];
    expect(nearestClearStep([round], tables, { dx: 10, dy: -10 })).toEqual({ dx: 10, dy: -10 });
  });

  it.each([
    ["settles just before the table it would land on", table(3, 0, 4, 4), table(10, 0, 4, 4), 4, 3],
    ["settles just past the table it would land on", table(3, 0, 4, 4), table(10, 0, 4, 20), 9, 11],
    ["never settles off the plan's near edge", table(1, 0, 4, 4), table(2, 0, 4, 20), 0, 5],
    [
      "settles with its corner on the last coordinate, 999",
      table(995, 0, 4, 4),
      table(990, 0, 9, 20),
      0,
      4,
    ],
    ["never settles with its corner past 999", table(995, 0, 4, 4), table(990, 0, 10, 20), 0, -9],
  ] as const)("%s, along either axis", (_, moving, other, requested, settled) => {
    expect(nearestClearStep([moving], [other], { dx: requested, dy: 0 })).toEqual({
      dx: settled,
      dy: 0,
    });
    expect(nearestClearStep([swap(moving)], [swap(other)], { dx: 0, dy: requested })).toEqual({
      dx: 0,
      dy: settled,
    });
  });

  it("bounds nothing as null and several tables as their union", () => {
    expect(bounds([])).toBeNull();
    expect(bounds([table(0, 0, 8, 8), table(20, 10, 4, 4)])).toEqual({
      x: 0,
      y: 0,
      width: 24,
      height: 14,
    });
    expect(bounds([table(20, 10, 4, 4), table(5, 3, 2, 2)])).toEqual({
      x: 5,
      y: 3,
      width: 19,
      height: 11,
    });
  });

  it("crops to the tables with a two-square margin, below 0 when a table touches the edge", () => {
    expect(cropToTables([table(10, 5, 8, 4)])).toEqual({ x: 8, y: 3, width: 12, height: 8 });
    expect(cropToTables([table(0, 0, 8, 8)])).toEqual({ x: -2, y: -2, width: 12, height: 12 });
    expect(cropToTables([table(10, 5, 8, 4)], 1)).toEqual({ x: 9, y: 4, width: 10, height: 6 });
    expect(cropToTables([])).toBeNull();
  });

  it("unites two boxes as the smallest box holding both", () => {
    expect(
      unionRect({ x: 8, y: 3, width: 12, height: 8 }, { x: 12, y: -1, width: 4, height: 6 }),
    ).toEqual({
      x: 8,
      y: -1,
      width: 12,
      height: 12,
    });
    expect(
      unionRect({ x: 0, y: 0, width: 2, height: 2 }, { x: -3, y: 1, width: 10, height: 0.5 }),
    ).toEqual({
      x: -3,
      y: 0,
      width: 10,
      height: 2,
    });
  });

  it("crops a rotated table by its turned box", () => {
    expect(cropToTables([table(10, 10, 8, 4, 90)])).toEqual({ x: 10, y: 6, width: 8, height: 12 });
  });

  it("fits a crop to the space by its tighter side", () => {
    const crop = { x: 0, y: 0, width: 12, height: 8 };
    expect(fitScale(crop, { width: 600, height: 300 })).toBe(37.5);
    expect(fitScale(crop, { width: 600, height: 800 })).toBe(50);
  });

  describe("a small map fitted to a card's width", () => {
    it("is as tall as a wide plan needs at that width", () => {
      expect(fitSmallMap([table(0, 0, 8, 8), table(16, 0, 8, 8)], 280)).toEqual({
        height: 120,
        isMap: true,
      });
    });

    it("is no taller than it is wide, which shrinks a tall plan's tables", () => {
      expect(fitSmallMap([table(0, 0, 8, 8), table(0, 16, 8, 8)], 120)).toEqual({
        height: 120,
        isMap: false,
      });
    });

    it("is no taller than its tables need once they stop growing", () => {
      expect(fitSmallMap([table(0, 0, 8, 8)], 332)).toEqual({ height: 180, isMap: true });
      expect(fitSmallMap([table(0, 0, 8, 4)], 332)).toEqual({ height: 120, isMap: true });
    });

    it("is a map when its smallest table is drawn at exactly 44 px, and not just under", () => {
      expect(fitSmallMap([table(0, 0, 8, 8)], 66)?.isMap).toBe(true);
      expect(fitSmallMap([table(0, 0, 8, 8)], 65.99)?.isMap).toBe(false);
    });

    it("is a map when rounding noise puts an exact 44 px just below it", () => {
      expect(fitSmallMap([table(0, 0, 5, 3)], 79.2)?.isMap).toBe(true);
    });

    it("stops enlarging at 15 px a square, so 2-square stools are never a map", () => {
      expect(MAX_FIT_SCALE).toBe(15);
      expect(fitSmallMap([table(0, 0, 2, 2), table(4, 0, 2, 2)], 10_000)?.isMap).toBe(false);
      expect(fitSmallMap([table(0, 0, 3, 3), table(5, 0, 3, 3)], 10_000)?.isMap).toBe(true);
    });

    it("measures a table by the longer side, whichever way it lies", () => {
      expect(fitSmallMap([table(0, 0, 8, 2)], 72)?.isMap).toBe(true);
      expect(fitSmallMap([table(0, 0, 2, 8)], 72)?.isMap).toBe(true);
    });

    it("measures a turned table by the box it is drawn in, not its own sides", () => {
      // Drawn 7.07 squares across at 6 px a square: 42.4 px, where its own 8 squares would be 48.
      expect(fitSmallMap([table(0, 0, 8, 2, 45)], 66.4)?.isMap).toBe(false);
    });

    it("goes by the smallest table, wherever it comes in the list", () => {
      const [first, small, last] = [table(0, 0, 8, 8), table(10, 0, 3, 3), table(15, 0, 8, 8)];
      expect(fitSmallMap([first, last], 270)?.isMap).toBe(true);
      expect(fitSmallMap([first, small, last], 270)?.isMap).toBe(false);
    });

    it("is no taller than it may be, and a block once that draws a table under 44 px", () => {
      const wide = [table(0, 0, 8, 8), table(16, 0, 8, 8)];
      expect(fitSmallMap(wide, 280, 120.5)).toEqual({ height: 120, isMap: true });
      expect(fitSmallMap(wide, 280, 66)).toEqual({ height: 66, isMap: true });
      expect(fitSmallMap(wide, 280, 65.9)).toEqual({ height: 65.9, isMap: false });
    });

    it("has no answer with no tables", () => {
      expect(fitSmallMap([], 358)).toBeNull();
    });
  });

  it("keeps the grid the visible size with no tables, and 8 squares past the furthest table", () => {
    const visible = { columns: 50, rows: 30 };
    expect(gridExtent([], visible)).toEqual({ columns: 50, rows: 30 });
    expect(gridExtent([table(200, 3, 8, 4)], visible)).toEqual({ columns: 216, rows: 30 });
    expect(gridExtent([table(0, 40, 8, 4)], visible)).toEqual({ columns: 50, rows: 52 });
    expect(gridExtent([table(0, 40, 8, 4)], visible, 2)).toEqual({ columns: 50, rows: 46 });
  });

  it("rounds a turned table's far edge up to a whole square", () => {
    expect(gridExtent([table(0, 0, 8, 4, 45)], { columns: 10, rows: 10 })).toEqual({
      columns: 17,
      rows: 15,
    });
  });

  it("finds the top-left spot of an empty plan", () => {
    expect(firstFreeSpot([])).toEqual({ x: 0, y: 0 });
  });

  it("leaves a one-square gap beside a table", () => {
    expect(firstFreeSpot([table(0, 0, 8, 8)])).toEqual({ x: 9, y: 0 });
  });

  it("moves to the next free row when a row is full", () => {
    expect(firstFreeSpot([table(0, 0, 40, 8)])).toEqual({ x: 0, y: 9 });
  });

  it("scans as far as the widest table when it reaches past the columns", () => {
    expect(firstFreeSpot([table(0, 0, 40, 8), table(0, 9, 30, 8)], undefined, 20)).toEqual({
      x: 31,
      y: 9,
    });
  });

  it("places a smaller table in a narrower gap", () => {
    expect(firstFreeSpot([table(0, 0, 8, 8), table(13, 0, 8, 8)], { width: 3, height: 3 })).toEqual(
      { x: 9, y: 0 },
    );
    expect(firstFreeSpot([table(0, 0, 36, 8)], undefined, 44)).toEqual({ x: 0, y: 9 });
    expect(firstFreeSpot([table(0, 0, 36, 8)], undefined, 45)).toEqual({ x: 37, y: 0 });
  });

  it("still finds a spot for a table wider than the columns", () => {
    expect(firstFreeSpot([], { width: 10, height: 10 }, 5)).toEqual({ x: 0, y: 0 });
  });

  it("avoids a turned table's whole box", () => {
    expect(firstFreeSpot([table(0, 0, 8, 2, 90)])).toEqual({ x: 6, y: 0 });
    expect(firstFreeSpot([table(0, 0, 8, 2, 270)])).toEqual({ x: 6, y: 0 });
  });

  it("treats a spot exactly a gap away as free", () => {
    expect(firstFreeSpot([table(0, 0, 8, 8, 180)])).toEqual({ x: 9, y: 0 });
    expect(firstFreeSpot([table(0, 9, 8, 8)])).toEqual({ x: 0, y: 0 });
    expect(firstFreeSpot([table(0, 20, 8, 8)])).toEqual({ x: 0, y: 0 });
  });

  it("moves across to free columns when the band's rows run out of the coordinate range", () => {
    const column = [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 999].map((y) =>
      table(0, y, 99, 99),
    );
    expect(firstFreeSpot(column)).toEqual({ x: 100, y: 0 });
  });

  it("only offers a spot where the whole box stays inside the coordinate range", () => {
    expect(firstFreeSpot([table(0, 0, 991, 8)], { width: 8, height: 8 }, 1000)).toEqual({
      x: 0,
      y: 9,
    });
  });

  it("places a table on the last row that still holds it whole, and nowhere past it", () => {
    // 999 is the last square; an 8-square table needs y ≤ 991 and a square's gap below the table.
    expect(firstFreeSpot([table(0, 0, 999, 990)])).toEqual({ x: 0, y: 991 });
    expect(firstFreeSpot([table(0, 0, 999, 991)])).toBeNull();
  });

  it("answers null when nothing inside the range is free", () => {
    const full = Array.from({ length: 11 }, (_, i) =>
      Array.from({ length: 11 }, (_, j) => table(i * 99, j * 99, 99, 99)),
    ).flat();
    expect(firstFreeSpot(full)).toBeNull();
  });

  it("shows a name at 28 px and hides it below", () => {
    expect(showsName({ width: 2, height: 2 }, 14)).toBe(true);
    expect(showsName({ width: 2, height: 2 }, 13.9)).toBe(false);
    expect(showsName({ width: 2, height: 9 }, 12)).toBe(false);
    expect(showsName({ width: 9, height: 2 }, 12)).toBe(false);
    expect(showsName({ width: 3, height: 3 }, 12)).toBe(true);
  });

  it("shows a cue at 36 px and hides it below, by the shorter side", () => {
    expect(showsCue({ width: 2, height: 2 }, 18)).toBe(true);
    expect(showsCue({ width: 2, height: 2 }, 17.95)).toBe(false);
    expect(showsCue({ width: 3, height: 9 }, 12)).toBe(true);
    expect(showsCue({ width: 2, height: 9 }, 17.95)).toBe(false);
    expect(showsCue({ width: 9, height: 2 }, 17.95)).toBe(false);
  });

  it("numbers on from the highest name with the prefix", () => {
    expect(
      automaticNames(
        "Terrace",
        ["Terrace 1", "Terrace 5", "Terrace bar 3", "Terraces 9", "terrace 7"],
        3,
      ),
    ).toEqual(["Terrace 6", "Terrace 7", "Terrace 8"]);
  });

  it("numbers on from the highest name, whatever order the names come in", () => {
    expect(automaticNames("T", ["T 5", "T 2"], 1)).toEqual(["T 6"]);
  });

  it("starts at 1 when no name has the prefix, and trims the prefix", () => {
    expect(automaticNames(" Bar ", ["T1"], 2)).toEqual(["Bar 1", "Bar 2"]);
  });

  it("reads a leading zero as its number", () => {
    expect(automaticNames("Terrace", ["Terrace 05"], 1)).toEqual(["Terrace 6"]);
  });

  it("numbers bare digits when the prefix is empty", () => {
    expect(automaticNames("", ["4", "T1", "12a"], 2)).toEqual(["5", "6"]);
  });

  it("counts only a single space and digits after the prefix", () => {
    expect(
      automaticNames("Bar", ["Bar  4", "Bar 3a", "Bar 2", "xBar 9", "Bar 7 ", "Bar "], 1),
    ).toEqual(["Bar 3"]);
    expect(automaticNames("", [" 9", "9 ", "3"], 1)).toEqual(["4"]);
  });

  it("never repeats a name past the largest whole number JavaScript counts exactly", () => {
    const existing = ["T 9007199254740992"];
    const names = automaticNames("T", existing, 2);
    expect(names).toEqual(["T 9007199254740993", "T 9007199254740994"]);
    expect(new Set([...existing, ...names]).size).toBe(3);
  });

  describe("stepInside", () => {
    it.each([0, 15, 30, 45, 90, 180, 225])("leaves a table inside the plan alone at %i°", (r) => {
      const p = table(10, 10, 8, 8, r);
      expect(stepInside(p)).toEqual(p);
      expect(stepInside(p, table(0, 0, 8, 8))).toEqual(p);
    });

    it.each([
      [8, 8, 0, 0, 0],
      [8, 8, 15, 1, 1],
      [8, 8, 30, 2, 2],
      [8, 8, 45, 2, 2],
      [8, 4, 90, 0, 2],
      [99, 99, 45, 21, 21],
    ])("steps a %i × %i table turned %i° to the fewest squares in", (w, h, r, x, y) => {
      const q = stepInside(table(0, 0, w, h, r), table(0, 0, w, h));
      expect(q).toEqual(table(x, y, w, h, r));
      const drawn = rotatedRect(q);
      expect(drawn.x).toBeGreaterThanOrEqual(0);
      expect(drawn.y).toBeGreaterThanOrEqual(0);
      if (q.x > 0) expect(drawn.x).toBeLessThan(1);
      if (q.y > 0) expect(drawn.y).toBeLessThan(1);
    });

    it("keeps the gap of a turned table whose drawn outline is narrower than its unturned box", () => {
      expect(rotatedRect(stepInside(table(0, 0, 8, 4, 90), table(0, 0, 8, 4))).x).toBe(2);
    });

    it("lets a table that began poking out stay as far out as it began, no further", () => {
      const out = table(0, 0, 8, 8, 45);
      expect(stepInside(table(1, 0, 8, 8, 45), out)).toEqual(table(1, 0, 8, 8, 45));
      expect(stepInside(table(1, 0, 8, 8, 45), table(0, 0, 8, 8))).toEqual(table(2, 2, 8, 8, 45));
    });

    it("raises a negative x or y to 0 even where the drawn outline is already inside", () => {
      // Turned 90°, an 8 × 4 is drawn 2 squares right of x and a 4 × 8 2 squares below y.
      expect(stepInside(table(-1, 5, 8, 4, 90), table(0, 5, 8, 4, 90))).toEqual(
        table(0, 5, 8, 4, 90),
      );
      expect(stepInside(table(5, -1, 4, 8, 90), table(5, 0, 4, 8, 90))).toEqual(
        table(5, 0, 4, 8, 90),
      );
    });
  });

  describe("resizeFrom", () => {
    /** Where `side`'s midpoint is drawn, in squares, with the table turned round its centre. */
    function midpoint(p: PlanPlacement, side: "top" | "right" | "bottom" | "left") {
      const a = (p.rotation * Math.PI) / 180;
      const [u, v] = {
        top: [0, -p.height / 2],
        right: [p.width / 2, 0],
        bottom: [0, p.height / 2],
        left: [-p.width / 2, 0],
      }[side];
      return {
        x: p.x + p.width / 2 + u * Math.cos(a) - v * Math.sin(a),
        y: p.y + p.height / 2 + u * Math.sin(a) + v * Math.cos(a),
      };
    }

    it("moves the dragged side and keeps the opposite one", () => {
      const p = table(10, 10, 8, 4);
      expect(resizeFrom(p, "right", 2)).toEqual({ ...p, x: 10, width: 10 });
      expect(resizeFrom(p, "left", 2)).toEqual({ ...p, x: 8, width: 10 });
      expect(resizeFrom(p, "top", 1)).toEqual({ ...p, y: 9, height: 5 });
      expect(resizeFrom(p, "bottom", -1)).toEqual({ ...p, y: 10, height: 3 });
    });

    it.each([90, 30, 225])("keeps the opposite side's midpoint on screen at %i°", (rotation) => {
      const p = table(10, 10, 8, 4, rotation);
      for (const [side, opposite, grows] of [
        ["right", "left", "width"],
        ["left", "right", "width"],
        ["bottom", "top", "height"],
        ["top", "bottom", "height"],
      ] as const) {
        const q = resizeFrom(p, side, 2);
        expect(q[grows]).toBe(p[grows] + 2);
        expect(q.rotation).toBe(rotation);
        const before = midpoint(p, opposite);
        const after = midpoint(q, opposite);
        expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(0.5);
      }
    });

    it("holds the size to 1–99 squares", () => {
      expect(resizeFrom(table(10, 10, 8, 4), "right", -20).width).toBe(1);
      expect(resizeFrom(table(10, 10, 8, 4), "bottom", 200).height).toBe(99);
      expect(resizeFrom(table(10, 10, 98, 4), "left", 5)).toMatchObject({ x: 9, width: 99 });
    });

    it("grows a side at the grid's edge only as far as fits, keeping the opposite side", () => {
      // Unturned at (1, 1): the right side is at 9 and the bottom at 5 before and after.
      expect(resizeFrom(table(1, 1, 8, 4), "left", 5)).toEqual(table(0, 1, 9, 4));
      expect(resizeFrom(table(1, 1, 8, 4), "top", 5)).toEqual(table(1, 0, 8, 5));
      expect(resizeFrom(table(0, 0, 8, 4), "left", 2)).toEqual(table(0, 0, 8, 4));
      expect(resizeFrom(table(0, 0, 8, 4), "top", 2)).toEqual(table(0, 0, 8, 4));
      // Turned 90° at (10, 1), the table is drawn from y -1 and its left side faces up, so any
      // growth of that side takes it further past the edge than it began.
      expect(resizeFrom(table(10, 1, 8, 4, 90), "left", 4)).toEqual(table(10, 1, 8, 4, 90));
    });

    it("grows a turned table at the drawn edge, then steps it in", () => {
      // Without the step in, the rounded answer (2, 1) is drawn from y -0.031.
      expect(resizeFrom(table(2, 2, 6, 6, 30), "top", 1)).toEqual(table(2, 2, 6, 7, 30));
      // Turned 90°, an 8 × 4 at (0, 5) is drawn from x 2; its bottom side faces left.
      const p = table(0, 5, 8, 4, 90);
      expect(resizeFrom(p, "bottom", 1)).toEqual(table(0, 4, 8, 5, 90));
      // At +3 the exact placement would be drawn from x -1; +2 is drawn from x 0.
      expect(resizeFrom(p, "bottom", 3)).toEqual(table(0, 4, 8, 6, 90));
      expect(resizeFrom(p, "right", 3)).toEqual(table(0, 7, 11, 4, 90));
    });

    it("still refuses a growth towards the edge", () => {
      expect(resizeFrom(table(0, 10, 8, 4, 180), "right", 1)).toEqual(table(0, 10, 8, 4, 180));
    });

    it("takes every one-square growth from the edge that does not cross it", () => {
      const sides = ["top", "right", "bottom", "left"] as const;
      const opposite = { top: "bottom", right: "left", bottom: "top", left: "right" } as const;
      let grew = 0;
      for (const [w, h] of [
        [8, 4],
        [4, 8],
        [3, 5],
        [6, 6],
        [2, 7],
      ] as const) {
        for (let r = 0; r < 360; r += 15) {
          const p = stepInside(table(0, 0, w, h, r), table(0, 0, w, h));
          for (const side of sides) {
            const q = resizeFrom(p, side, 1);
            const drawn = rotatedRect(q);
            expect(drawn.x).toBeGreaterThanOrEqual(-1e-9);
            expect(drawn.y).toBeGreaterThanOrEqual(-1e-9);
            expect(q.x).toBeGreaterThanOrEqual(0);
            expect(q.y).toBeGreaterThanOrEqual(0);
            // The exact placement keeps the opposite side's midpoint where it is drawn.
            const across = side === "left" || side === "right" ? "width" : "height";
            const size = { ...p, [across]: p[across] + 1, x: 0, y: 0 };
            const kept = midpoint(p, opposite[side]);
            const from = midpoint(size, opposite[side]);
            const ideal = rotatedRect({ ...size, x: kept.x - from.x, y: kept.y - from.y });
            if (ideal.x >= -1e-9 && ideal.y >= -1e-9) {
              expect(q[across], `${w} × ${h} at ${r}°, ${side}`).toBe(p[across] + 1);
              grew++;
            } else {
              expect(q, `${w} × ${h} at ${r}°, ${side}`).toEqual(p);
            }
          }
        }
      }
      expect(grew).toBe(290);
    });

    it("is not reversible square for square at the edge", () => {
      const p = table(0, 5, 8, 4, 90);
      const once = resizeFrom(resizeFrom(resizeFrom(p, "bottom", 1), "bottom", 1), "bottom", 1);
      expect(once).toEqual(table(0, 2, 8, 7, 90));
      expect(rotatedRect(once).x).toBe(0.5);
      expect(resizeFrom(once, "bottom", 1)).toEqual(once);
      expect(resizeFrom(resizeFrom(p, "bottom", 3), "bottom", -3)).toEqual(table(2, 6, 8, 3, 90));
    });

    it("keeps x and y at 999 or less", () => {
      // Turned 90°, the top side faces right: one more square would put x at 1000.
      expect(resizeFrom(table(999, 10, 8, 4, 90), "top", 1)).toEqual(table(999, 10, 8, 4, 90));
      expect(resizeFrom(table(999, 10, 8, 4, 90), "right", -1)).toEqual(table(999, 9, 7, 4, 90));
      // Turned 90°, the right side faces down: one more square would put y at 1000.
      expect(resizeFrom(table(10, 999, 8, 4, 90), "right", 1)).toEqual(table(10, 999, 8, 4, 90));
      // Unturned, growing the top or left side leaves the other of x and y at 999.
      expect(resizeFrom(table(999, 10, 8, 4), "top", 1)).toEqual(table(999, 9, 8, 5));
      expect(resizeFrom(table(10, 999, 8, 4), "left", 1)).toEqual(table(9, 999, 9, 4));
    });

    it("shrinks a side at the grid's edge, moving the opposite side instead", () => {
      // Turned 90° at y 0, the right side faces down and the left side up; shrinking the right
      // side would put y at -1, so y stays 0 and the left side, drawn at the top, moves down.
      expect(resizeFrom(table(10, 0, 8, 4, 90), "right", -1)).toEqual(table(11, 0, 7, 4, 90));
      expect(resizeFrom(table(10, 0, 8, 4, 270), "left", -1)).toEqual(table(11, 0, 7, 4, 270));
    });

    it.each([0, 45, 90, 180, 270])(
      "undoes a resize with the opposite one away from the edge at %i°",
      (rotation) => {
        const p = table(10, 10, 8, 4, rotation);
        for (const side of ["top", "right", "bottom", "left"] as const) {
          for (const squares of [1, 2, 3]) {
            expect(resizeFrom(resizeFrom(p, side, squares), side, -squares)).toEqual(p);
            expect(resizeFrom(resizeFrom(p, side, -squares), side, squares)).toEqual(p);
          }
        }
      },
    );

    it("rounds a half-square shift at a right angle away from where the table was", () => {
      // At 90° the right side faces down: one more square of width moves the centre half a square
      // left (half the width) and half a square down (the side moving out).
      expect(resizeFrom(table(10, 10, 8, 4, 90), "right", 1)).toEqual(table(9, 11, 9, 4, 90));
      expect(resizeFrom(table(9, 11, 9, 4, 90), "right", -1)).toEqual(table(10, 10, 8, 4, 90));
    });
  });

  describe("outward", () => {
    const half = Math.SQRT1_2;

    it.each([
      ["top-left", -half, -half],
      ["top-right", half, -half],
      ["bottom-right", half, half],
      ["bottom-left", -half, half],
    ] as const)("points the unturned %s corner diagonally out", (corner, x, y) => {
      const out = outward(corner, 0);
      expect(out.x).toBeCloseTo(x, 9);
      expect(out.y).toBeCloseTo(y, 9);
    });

    it("turns a corner's direction with the table", () => {
      const out = outward("top-left", 90);
      expect(out.x).toBeCloseTo(half, 9);
      expect(out.y).toBeCloseTo(-half, 9);
    });
  });

  it("names the two sides that meet at each corner", () => {
    expect(cornerSides("top-left")).toEqual({ vertical: "top", horizontal: "left" });
    expect(cornerSides("top-right")).toEqual({ vertical: "top", horizontal: "right" });
    expect(cornerSides("bottom-right")).toEqual({ vertical: "bottom", horizontal: "right" });
    expect(cornerSides("bottom-left")).toEqual({ vertical: "bottom", horizontal: "left" });
  });

  describe("resizeFromCorner", () => {
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;
    const opposite = {
      "top-left": "bottom-right",
      "top-right": "bottom-left",
      "bottom-right": "top-left",
      "bottom-left": "top-right",
    } as const;

    /** Where `corner` is drawn, in squares, with the table turned round its centre. */
    function cornerAt(p: PlanPlacement, corner: (typeof corners)[number]) {
      const a = (p.rotation * Math.PI) / 180;
      const u = (corner.endsWith("left") ? -p.width : p.width) / 2;
      const v = (corner.startsWith("top") ? -p.height : p.height) / 2;
      return {
        x: p.x + p.width / 2 + u * Math.cos(a) - v * Math.sin(a),
        y: p.y + p.height / 2 + u * Math.sin(a) + v * Math.cos(a),
      };
    }

    it("moves the two sides that meet at the corner and keeps the opposite corner", () => {
      const p = table(20, 20, 8, 4);
      expect(resizeFromCorner(p, "bottom-right", 2, 1)).toEqual(table(20, 20, 10, 5));
      expect(resizeFromCorner(p, "top-left", 2, 1)).toEqual(table(18, 19, 10, 5));
      expect(resizeFromCorner(p, "top-right", 2, 1)).toEqual(table(20, 19, 10, 5));
      expect(resizeFromCorner(p, "bottom-left", 2, 1)).toEqual(table(18, 20, 10, 5));
      expect(resizeFromCorner(p, "top-left", 0, 0)).toBe(p);
    });

    it("keeps the opposite corner within half a square at every turn", () => {
      for (let r = 0; r < 360; r += 15) {
        const p = table(20, 20, 8, 4, r);
        for (const corner of corners) {
          for (let across = -3; across <= 3; across++) {
            for (let down = -3; down <= 3; down++) {
              const q = resizeFromCorner(p, corner, across, down);
              const where = `${r}°, ${corner}, ${across}, ${down}`;
              expect(q.width, where).toBe(8 + across);
              expect(q.height, where).toBe(4 + down);
              const before = cornerAt(p, opposite[corner]);
              const after = cornerAt(q, opposite[corner]);
              // An exact half square can come out a hair over 0.5 in floating point.
              expect(Math.abs(after.x - before.x), where).toBeLessThanOrEqual(0.5 + 1e-9);
              expect(Math.abs(after.y - before.y), where).toBeLessThanOrEqual(0.5 + 1e-9);
            }
          }
        }
      }
    });

    it("undoes a corner resize with its reverse away from the edge", () => {
      for (let r = 0; r < 360; r += 15) {
        const p = table(20, 20, 8, 4, r);
        for (const corner of corners) {
          for (const [across, down] of [
            [1, 1],
            [2, -1],
            [-3, 2],
            [3, 3],
          ] as const) {
            const there = resizeFromCorner(p, corner, across, down);
            expect(resizeFromCorner(there, corner, -across, -down), `${r}°, ${corner}`).toEqual(p);
          }
        }
      }
    });

    it("holds the size to 1–99 squares", () => {
      expect(resizeFromCorner(table(20, 20, 8, 4), "bottom-right", -20, -20)).toMatchObject({
        width: 1,
        height: 1,
      });
      expect(resizeFromCorner(table(20, 20, 98, 4), "bottom-right", 5, 200)).toMatchObject({
        width: 99,
        height: 99,
      });
    });

    it("grows each side the edge leaves room for, then steps the table in", () => {
      // Growing the left side would cross the edge; the top has room for both squares.
      expect(resizeFromCorner(table(0, 5, 8, 4), "top-left", 2, 2)).toEqual(table(0, 3, 8, 6));
      // Turned 90°, the bottom side faces left and is drawn at x 2; x cannot go below 0.
      const turned = table(0, 2, 8, 4, 90);
      expect(resizeFromCorner(turned, "bottom-right", 2, 2)).toEqual(table(0, 2, 10, 6, 90));
      // Turned 90°, the left side faces up and is drawn at y 0, so only the top side grows.
      expect(resizeFromCorner(turned, "top-left", 2, 2)).toEqual(table(1, 1, 8, 6, 90));
      expect(resizeFromCorner(table(0, 0, 8, 4), "top-left", -2, -1)).toEqual(table(2, 1, 6, 3));
    });

    it("grows one side at the edge while the side beside it shrinks", () => {
      expect(resizeFromCorner(table(0, 5, 8, 4), "top-left", -1, 2)).toEqual(table(1, 3, 7, 6));
      expect(resizeFromCorner(table(5, 0, 8, 4), "top-left", 2, -1)).toEqual(table(3, 1, 10, 3));
    });

    it("takes the growth that adds the most squares, not the most width", () => {
      // Turned 30° at (3, 3), 10 × 5 fits (3 squares more, 2 of them width), but 9 × 7 adds 4.
      const p = table(3, 3, 8, 4, 30);
      expect(resizeFromCorner(p, "bottom-left", 3, 3)).toEqual(table(2, 3, 9, 7, 30));
    });

    it("breaks a tie between growths of as many squares by taking more width", () => {
      // Turned 15° at (2, 2), growing both sides would cross the edge; 9 × 4 and 8 × 5 each fit.
      const p = table(2, 2, 8, 4, 15);
      expect(resizeFromCorner(p, "top-left", 0, 1)).toEqual(table(2, 1, 8, 5, 15));
      expect(resizeFromCorner(p, "top-left", 1, 1)).toEqual(table(1, 2, 9, 4, 15));
    });

    it("keeps x and y at 999 or less", () => {
      // Turned 90°, the top side faces right: one more square would put x at 1000.
      const p = table(999, 10, 8, 4, 90);
      expect(resizeFromCorner(p, "top-left", 0, 1)).toEqual(p);
      expect(resizeFromCorner(p, "bottom-right", 0, -1)).toEqual(table(999, 11, 8, 3, 90));
      // Shrinking the left side would put x at 1000, so x stays 999; the top still grows.
      const q = table(999, 10, 8, 4);
      expect(resizeFromCorner(q, "top-left", -1, 1)).toEqual(table(999, 9, 7, 5));
    });
  });

  describe("resizeCursor", () => {
    const sides = ["top", "right", "bottom", "left"] as const;
    const cursorsAt = (rotation: number) => sides.map((side) => resizeCursor(side, rotation));

    it("gives each side the arrow nearest the way its dot drags on screen", () => {
      expect(cursorsAt(0)).toEqual(["ns-resize", "ew-resize", "ns-resize", "ew-resize"]);
      expect(cursorsAt(90)).toEqual(["ew-resize", "ns-resize", "ew-resize", "ns-resize"]);
      expect(cursorsAt(180)).toEqual(["ns-resize", "ew-resize", "ns-resize", "ew-resize"]);
      expect(cursorsAt(270)).toEqual(["ew-resize", "ns-resize", "ew-resize", "ns-resize"]);
      // Turned 45° clockwise, the right side faces down-right and the top up-right.
      expect(cursorsAt(45)).toEqual(["nesw-resize", "nwse-resize", "nesw-resize", "nwse-resize"]);
      expect(cursorsAt(315)).toEqual(["nwse-resize", "nesw-resize", "nwse-resize", "nesw-resize"]);
      expect(cursorsAt(30)).toEqual(["nesw-resize", "nwse-resize", "nesw-resize", "nwse-resize"]);
      expect(cursorsAt(-90)).toEqual(cursorsAt(270));
      expect(cursorsAt(-45)).toEqual(cursorsAt(315));
    });

    it("switches arrow between the 15° turns either side of each halfway mark", () => {
      expect(cursorsAt(15)).toEqual(["ns-resize", "ew-resize", "ns-resize", "ew-resize"]);
      expect(cursorsAt(60)).toEqual(["nesw-resize", "nwse-resize", "nesw-resize", "nwse-resize"]);
      expect(cursorsAt(75)).toEqual(["ew-resize", "ns-resize", "ew-resize", "ns-resize"]);
      expect(cursorsAt(105)).toEqual(["ew-resize", "ns-resize", "ew-resize", "ns-resize"]);
      expect(cursorsAt(120)).toEqual(["nwse-resize", "nesw-resize", "nwse-resize", "nesw-resize"]);
      expect(cursorsAt(150)).toEqual(["nwse-resize", "nesw-resize", "nwse-resize", "nesw-resize"]);
      expect(cursorsAt(165)).toEqual(["ns-resize", "ew-resize", "ns-resize", "ew-resize"]);
    });

    // A table turns in 15° steps, so it never sits exactly halfway between two arrows.
    it("takes the arrows of the next 45° turn clockwise when a direction is exactly halfway", () => {
      expect(cursorsAt(22.5)).toEqual(cursorsAt(45));
      expect(cursorsAt(67.5)).toEqual(cursorsAt(90));
      expect(cursorsAt(112.5)).toEqual(cursorsAt(135));
      expect(cursorsAt(157.5)).toEqual(cursorsAt(180));
      expect(cursorsAt(-22.5)).toEqual(cursorsAt(157.5));
    });

    it("gives each corner the diagonal arrow it drags along, turning with the table", () => {
      const corners = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;
      const at = (rotation: number) => corners.map((corner) => resizeCursor(corner, rotation));
      expect(at(0)).toEqual(["nwse-resize", "nesw-resize", "nwse-resize", "nesw-resize"]);
      // Turned 45° clockwise, the top-left corner points straight up.
      expect(at(45)).toEqual(["ns-resize", "ew-resize", "ns-resize", "ew-resize"]);
      expect(at(90)).toEqual(["nesw-resize", "nwse-resize", "nesw-resize", "nwse-resize"]);
    });
  });

  describe("sameRect", () => {
    const rect = { x: 1, y: 2, width: 3, height: 4 };

    it("matches two rectangles with the same place and size", () => {
      expect(sameRect(rect, { ...rect })).toBe(true);
      expect(sameRect(null, null)).toBe(true);
    });

    it("never matches a rectangle with none", () => {
      expect(sameRect(rect, null)).toBe(false);
      expect(sameRect(null, rect)).toBe(false);
    });

    it("tells apart rectangles that differ in any one of place or size", () => {
      expect(sameRect(rect, { ...rect, x: 9 })).toBe(false);
      expect(sameRect(rect, { ...rect, y: 9 })).toBe(false);
      expect(sameRect(rect, { ...rect, width: 9 })).toBe(false);
      expect(sameRect(rect, { ...rect, height: 9 })).toBe(false);
    });
  });
});
