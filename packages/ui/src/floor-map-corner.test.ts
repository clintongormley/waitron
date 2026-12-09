import { describe, expect, it } from "vitest";
import { type Fit, fitClearOfCorner } from "./floor-map-corner.js";
import { cropToTables, fitScale, type PlanPlacement, rotatedRect } from "./floor-plan-geometry.js";

const corner = { width: 80, height: 50 };

const table = (x: number, y: number, over: Partial<PlanPlacement> = {}): PlanPlacement => ({
  x,
  y,
  width: 8,
  height: 8,
  shape: "rect",
  rotation: 0,
  ...over,
});

function grid(columns: number, rows: number, over: Partial<PlanPlacement> = {}): PlanPlacement[] {
  return Array.from({ length: columns * rows }, (_, i) =>
    table((i % columns) * 10, Math.floor(i / columns) * 10, over),
  );
}

/** The centred fit `wt-floor-map` starts from, what the corner makes of it, and where it draws. */
function fitted(
  placements: PlanPlacement[],
  map: { width: number; height: number },
  { inset = 0, margin }: { inset?: number; margin?: number } = {},
) {
  const crop = cropToTables(placements, margin)!;
  const centred: Fit = {
    scale: Math.min(
      15,
      fitScale(crop, { width: map.width - 2 * inset, height: map.height - 2 * inset }),
    ),
    x: crop.x + crop.width / 2,
    y: crop.y + crop.height / 2,
  };
  const fit = fitClearOfCorner(centred, corner, map, crop, inset, placements);
  const down = (y: number, at: Fit = fit) => map.height / 2 + (y - at.y) * at.scale;
  const across = (x: number, at: Fit = fit) => map.width / 2 + (x - at.x) * at.scale;
  const inCorner = (at: Fit) =>
    placements
      .map(rotatedRect)
      .filter(
        (box) =>
          across(box.x + box.width, at) > map.width - corner.width + 1e-6 &&
          down(box.y, at) < corner.height - 1e-6,
      ).length;
  return { centred, fit, crop, down, across, inCorner };
}

describe("fitClearOfCorner", () => {
  it("keeps the centred fit itself when no table reaches the corner", () => {
    const { centred, fit, inCorner } = fitted(grid(2, 4), { width: 600, height: 600 });
    expect(inCorner(centred)).toBe(0);
    expect(fit).toBe(centred);
  });

  it("draws the room lower, at its own size, when there is room below", () => {
    const map = { width: 600, height: 630 };
    const { centred, fit, crop, down, inCorner } = fitted(grid(4, 4), map);
    expect(inCorner(centred)).toBe(1);
    expect(inCorner(fit)).toBe(0);
    expect(fit.scale).toBe(centred.scale);
    expect(fit.x).toBe(centred.x);
    expect(down(0)).toBeCloseTo(corner.height);
    expect(down(crop.y + crop.height)).toBeLessThanOrEqual(map.height);
  });

  it("draws it smaller by only what lowering cannot give, its crop still inside the map", () => {
    const map = { width: 600, height: 600 };
    const { centred, fit, crop, down, inCorner } = fitted(grid(4, 4), map);
    expect(inCorner(centred)).toBe(1);
    expect(inCorner(fit)).toBe(0);
    expect(fit.scale).toBeLessThan(centred.scale);
    expect(fit.scale).toBeCloseTo((600 - 50) / 40);
    expect(down(0)).toBeCloseTo(corner.height);
    expect(down(crop.y + crop.height)).toBeCloseTo(map.height);
  });

  it("leaves the inset below the crop that the centred fit leaves", () => {
    const map = { width: 600, height: 600 };
    const { fit, crop, down, inCorner } = fitted(grid(4, 4), map, { inset: 20, margin: 0 });
    expect(inCorner(fit)).toBe(0);
    expect(down(crop.y + crop.height)).toBeCloseTo(580);
  });

  it("shrinks a wide short room to end beside the corner where that keeps it larger", () => {
    const map = { width: 600, height: 100 };
    const { centred, fit, across, inCorner } = fitted(grid(6, 1), map, { margin: 0 });
    expect(inCorner(centred)).toBe(1);
    expect(inCorner(fit)).toBe(0);
    expect(fit.y).toBe(centred.y);
    expect(across(58)).toBeCloseTo(map.width - corner.width);
  });

  it("clears every table in the corner's column, not only the first", () => {
    const placements = [table(0, 0), table(0, 30), table(28, 1, { height: 2 }), table(30, 0)];
    const { centred, fit, inCorner } = fitted(placements, { width: 600, height: 600 });
    expect(inCorner(centred)).toBeGreaterThan(1);
    expect(inCorner(fit)).toBe(0);
  });

  it("keeps the centred fit for a round table whose box, but not its edge, is in the corner", () => {
    const round = grid(4, 4, { shape: "round" });
    const { centred, fit, inCorner } = fitted(round, { width: 650, height: 560 });
    expect(inCorner(centred)).toBe(1);
    expect(fit).toBe(centred);
  });

  it("clears a turned table where it is drawn, not where it would lie unturned", () => {
    const turned = [...grid(3, 4), table(30, 2, { height: 4, rotation: 90 })];
    const { centred, fit, down, inCorner } = fitted(turned, { width: 600, height: 600 });
    expect(down(2, centred)).toBeGreaterThan(corner.height);
    expect(inCorner(centred)).toBe(1);
    expect(inCorner(fit)).toBe(0);
  });

  it("keeps the centred fit when the map is too small to clear the corner at all", () => {
    const { centred, fit, inCorner } = fitted(grid(1, 1), { width: 60, height: 40 });
    expect(inCorner(centred)).toBe(1);
    expect(fit).toBe(centred);
  });

  it("keeps a hidden map's empty fit", () => {
    const hidden: Fit = { scale: 0, x: 4, y: 4 };
    const crop = { x: 0, y: 0, width: 8, height: 8 };
    expect(fitClearOfCorner(hidden, corner, { width: 0, height: 0 }, crop, 0, grid(1, 1))).toBe(
      hidden,
    );
  });
});
