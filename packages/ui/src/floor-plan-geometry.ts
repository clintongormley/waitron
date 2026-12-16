import { groupStep, NEW_TABLE_SIZE } from "@waitron/shared";

export { NEW_TABLE_SIZE };
export const GRID_SQUARE_PX = 12;
export const NAME_MIN_PX = 28;
export const CUE_MIN_PX = 36;
/** The most pixels per grid square a plan is enlarged to when fitted. */
export const MAX_FIT_SCALE = 120 / NEW_TABLE_SIZE;
const SMALL_MAP_TABLE_MIN_PX = 44;

const GRID_MAX = 999;
const CROP_MARGIN = 2;
export const EXTENT_MARGIN = 8;
const FREE_SPOT_COLUMNS = 40;
// Floating-point noise allowed when comparing positions in grid squares.
const EPSILON = 1e-9;

export type PlanShape = "rect" | "round";

/** A table's place on a floor plan, in whole grid squares. */
export interface PlanPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  shape: PlanShape;
  rotation: number;
}

/** An axis-aligned box in grid squares; may be fractional and, for a crop, negative. */
export interface PlanRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function snapToSquare(px: number, squarePx: number = GRID_SQUARE_PX): number {
  return Math.round(px / squarePx);
}

export function clampToGrid(value: number): number {
  return Math.min(GRID_MAX, Math.max(0, Math.round(value)));
}

export function rotatedRect(p: PlanPlacement): PlanRect {
  const turn = ((p.rotation % 360) + 360) % 360;
  let width: number;
  let height: number;
  if (turn === 0 || turn === 180) {
    ({ width, height } = p);
  } else if (turn === 90 || turn === 270) {
    width = p.height;
    height = p.width;
  } else {
    // Right angles are handled above because Math.cos(Math.PI / 2) is not exactly 0.
    const radians = (turn * Math.PI) / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    width = p.width * cos + p.height * sin;
    height = p.width * sin + p.height * cos;
  }
  const centreX = p.x + p.width / 2;
  const centreY = p.y + p.height / 2;
  return { x: centreX - width / 2, y: centreY - height / 2, width, height };
}

/**
 * `p` moved right and down by the fewest whole squares that put x and y at 0 or more and its drawn
 * outline's left and top at or past the floor: 0, or, where the drawn outline at `from` already
 * poked out past the edge, how far it poked out there.
 */
export function stepInside(p: PlanPlacement, from: PlanPlacement = p): PlanPlacement {
  const start = rotatedRect(from);
  const drawn = rotatedRect(p);
  const step = (floor: number, edge: number) =>
    Math.max(0, Math.ceil(Math.min(0, floor) - edge - EPSILON));
  return {
    ...p,
    x: Math.max(0, p.x + step(start.x, drawn.x)),
    y: Math.max(0, p.y + step(start.y, drawn.y)),
  };
}

export type PlanSide = "top" | "right" | "bottom" | "left";
export type PlanCorner = "top-left" | "top-right" | "bottom-right" | "bottom-left";

export function cornerSides(corner: PlanCorner): {
  vertical: "top" | "bottom";
  horizontal: "left" | "right";
} {
  const [vertical, horizontal] = corner.split("-") as ["top" | "bottom", "left" | "right"];
  return { vertical, horizontal };
}

const SIZE_MIN = 1;
const SIZE_MAX = 99;

const OUTWARDS: Record<PlanSide | PlanCorner, { x: number; y: number }> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  "top-left": { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
  "top-right": { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  "bottom-right": { x: Math.SQRT1_2, y: Math.SQRT1_2 },
  "bottom-left": { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
};

/** The unit direction `handle` faces on screen, with the table turned `rotation` degrees. */
export function outward(handle: PlanSide | PlanCorner, rotation: number): { x: number; y: number } {
  const { x, y } = OUTWARDS[handle];
  const radians = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

const RESIZE_CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const;
export type ResizeCursor = (typeof RESIZE_CURSORS)[number];

/** The resize arrow nearest the way `handle` drags on screen; exactly halfway takes the next one
 *  clockwise. */
export function resizeCursor(handle: PlanSide | PlanCorner, rotation: number): ResizeCursor {
  const { x, y } = outward(handle, rotation);
  // Rounded so that a turn exactly halfway between two arrows is not split by floating-point noise.
  const degrees = Math.round(((Math.atan2(y, x) * 180) / Math.PI) * 1e6) / 1e6;
  return RESIZE_CURSORS[((Math.round(degrees / 45) % 4) + 4) % 4]!;
}

/** Whole squares, a half going away from zero so that a shift and its reverse cancel. */
function roundShift(squares: number): number {
  // At 90° a shift of exactly -0.5 is computed as -0.49999999999999994.
  const clean = Math.round(squares * 1e9) / 1e9;
  return Math.sign(clean) * Math.round(Math.abs(clean));
}

function sizeChange(size: number, squares: number): number {
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, size + squares)) - size;
}

/**
 * `p` with its `acrossSide` (left or right) moved `acrossBy` squares outwards and its `downSide`
 * (top or bottom) `downBy` squares, as `resizeFrom` and `resizeFromCorner` promise.
 */
function resizeSides(
  p: PlanPlacement,
  acrossSide: "left" | "right",
  acrossBy: number,
  downSide: "top" | "bottom",
  downBy: number,
): PlanPlacement {
  const outAcross = outward(acrossSide, p.rotation);
  const outDown = outward(downSide, p.rotation);
  const start = rotatedRect(p);
  const placed = (w: number, h: number, round: (squares: number) => number) => ({
    ...p,
    width: p.width + w,
    height: p.height + h,
    x: p.x + round((outAcross.x * w) / 2 + (outDown.x * h) / 2 - w / 2),
    y: p.y + round((outAcross.y * w) / 2 + (outDown.y * h) / 2 - h / 2),
  });
  const held = (q: PlanPlacement) =>
    stepInside({ ...q, x: Math.min(GRID_MAX, q.x), y: Math.min(GRID_MAX, q.y) }, p);
  const widthBy = sizeChange(p.width, acrossBy);
  const heightBy = sizeChange(p.height, downBy);
  const shrinkW = Math.min(0, widthBy);
  const shrinkH = Math.min(0, heightBy);
  const crosses = (w: number, h: number) => {
    const ideal = rotatedRect(placed(w + shrinkW, h + shrinkH, (squares) => squares));
    return ideal.x < Math.min(0, start.x) - EPSILON || ideal.y < Math.min(0, start.y) - EPSILON;
  };
  // A growing side never moves the drawn left or top inwards, so a growth that crosses on its own
  // still crosses with any growth of the other side added.
  let growW = widthBy - shrinkW;
  while (growW > 0 && crosses(growW, 0)) growW--;
  let growH = heightBy - shrinkH;
  while (growH > 0 && crosses(0, growH)) growH--;
  // Most squares added first; of as many, more width first. A shrink is never cut.
  for (let total = growW + growH; total > 0; total--) {
    for (let w = Math.min(growW, total); w >= Math.max(0, total - growH); w--) {
      const h = total - w;
      // A growth whose own shift takes x or y past 999 is refused; a shrink's is held to 999 below.
      const grown = placed(w, h, roundShift);
      if (!crosses(w, h) && grown.x <= GRID_MAX && grown.y <= GRID_MAX)
        return held(placed(w + shrinkW, h + shrinkH, roundShift));
    }
  }
  return shrinkW === 0 && shrinkH === 0 ? p : held(placed(shrinkW, shrinkH, roundShift));
}

/**
 * `p` with its own `side` moved `squares` outwards (inwards when negative), keeping the opposite
 * side's midpoint's x and y each within half a square of where it is drawn; where that would put
 * the table past the plan's top or left edge, or x or y below 0, the table steps right or down by
 * the fewest whole squares that keep it inside, or no further past the edge than `p` already is
 * (`stepInside`). The size stays 1–99 and x and y at 999 or less. A growth whose exact placement
 * would be drawn past the plan's edge, or further past it than `p` already is, stops at the
 * largest that would not; a shrink is always taken.
 */
export function resizeFrom(p: PlanPlacement, side: PlanSide, squares: number): PlanPlacement {
  return side === "left" || side === "right"
    ? resizeSides(p, side, squares, "bottom", 0)
    : resizeSides(p, "right", 0, side, squares);
}

/**
 * `p` with the two sides that meet at `corner` moved outwards (inwards when negative): the left or
 * right side `acrossBy` squares and the top or bottom side `downBy`, keeping the opposite corner's
 * x and y each within half a square of where it is drawn, with `resizeFrom`'s edge, size and 999
 * rules. Where the edge leaves no room for the whole growth, the table takes the growth with the
 * most squares that fits, a tie keeping more width. A side that shrinks always shrinks, and x and y
 * past 999 from its shift are held to 999 without refusing the other side's growth.
 */
export function resizeFromCorner(
  p: PlanPlacement,
  corner: PlanCorner,
  acrossBy: number,
  downBy: number,
): PlanPlacement {
  const { vertical, horizontal } = cornerSides(corner);
  return resizeSides(p, horizontal, acrossBy, vertical, downBy);
}

export function bounds(placements: readonly PlanPlacement[]): PlanRect | null {
  if (placements.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const placement of placements) {
    const box = rotatedRect(placement);
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function cropToTables(
  placements: readonly PlanPlacement[],
  margin: number = CROP_MARGIN,
): PlanRect | null {
  const box = bounds(placements);
  if (box === null) return null;
  return {
    x: box.x - margin,
    y: box.y - margin,
    width: box.width + 2 * margin,
    height: box.height + 2 * margin,
  };
}

export function unionRect(a: PlanRect, b: PlanRect): PlanRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** Pixels per grid square that fit the whole crop into the viewport. */
export function fitScale(crop: PlanRect, viewport: { width: number; height: number }): number {
  return Math.min(viewport.width / crop.width, viewport.height / crop.height);
}

/**
 * A plan fitted to a card `width` px wide, as a `wt-floor-map` with neither `compact` nor `corner`
 * fits it: the map's height, never more than its width, than the plan needs at its largest or than
 * `maxHeight`, and whether every table is drawn large enough to show the area as a map.
 */
export function fitSmallMap(
  placements: readonly PlanPlacement[],
  width: number,
  maxHeight = Infinity,
): { height: number; isMap: boolean } | null {
  const crop = cropToTables(placements);
  if (crop === null) return null;
  const height = Math.min(
    width,
    (width * crop.height) / crop.width,
    MAX_FIT_SCALE * crop.height,
    maxHeight,
  );
  const scale = Math.min(MAX_FIT_SCALE, fitScale(crop, { width, height }));
  const smallest = Math.min(
    ...placements.map((placement) => {
      const drawn = rotatedRect(placement);
      return Math.max(drawn.width, drawn.height) * scale;
    }),
  );
  return { height, isMap: smallest >= SMALL_MAP_TABLE_MIN_PX - EPSILON };
}

export function gridExtent(
  placements: readonly PlanPlacement[],
  visible: { columns: number; rows: number },
  margin: number = EXTENT_MARGIN,
): { columns: number; rows: number } {
  const box = bounds(placements);
  if (box === null) return { columns: visible.columns, rows: visible.rows };
  return {
    columns: Math.max(visible.columns, Math.ceil(box.x + box.width) + margin),
    rows: Math.max(visible.rows, Math.ceil(box.y + box.height) + margin),
  };
}

function overlaps(a: PlanRect, b: PlanRect): boolean {
  return (
    a.x < b.x + b.width - EPSILON &&
    b.x < a.x + a.width - EPSILON &&
    a.y < b.y + b.height - EPSILON &&
    b.y < a.y + a.height - EPSILON
  );
}

function boxOverlapArea(moving: PlanRect, target: PlanRect): number {
  const width =
    Math.min(moving.x + moving.width, target.x + target.width) - Math.max(moving.x, target.x);
  const height =
    Math.min(moving.y + moving.height, target.y + target.height) - Math.max(moving.y, target.y);
  return width > EPSILON && height > EPSILON ? width * height : 0;
}

type VerticalSlice = (x: number) => [top: number, bottom: number];

function shapeSlices(
  p: PlanPlacement,
  box: PlanRect,
): { left: number; right: number; at: VerticalSlice } {
  const cx = p.x + p.width / 2;
  const cy = p.y + p.height / 2;
  const rx = p.width / 2;
  const ry = p.height / 2;
  const radians = (p.rotation * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  const limits = { left: box.x, right: box.x + box.width };
  if (p.shape === "round") {
    // Solving the rotated ellipse equation for y gives each slice midpoint and half-height.
    const radius = Math.hypot(rx * cos, ry * sin);
    const slope = ((rx ** 2 - ry ** 2) * sin * cos) / radius;
    return {
      left: cx - radius,
      right: cx + radius,
      at(x) {
        const offset = (x - cx) / radius;
        const middle = cy + slope * offset;
        const half = ((rx * ry) / radius) * Math.sqrt(Math.max(0, 1 - offset ** 2));
        return [middle - half, middle + half];
      },
    };
  }
  if (p.rotation % 90 === 0) return { ...limits, at: () => [box.y, box.y + box.height] };
  return {
    ...limits,
    at(x) {
      const dx = x - cx;
      const across = cy - (dx * cos) / sin;
      const along = cy + (dx * sin) / cos;
      const acrossHalf = rx / Math.abs(sin);
      const alongHalf = ry / Math.abs(cos);
      return [
        Math.max(across - acrossHalf, along - alongHalf),
        Math.min(across + acrossHalf, along + alongHalf),
      ];
    },
  };
}

export function joinOverlapArea(moving: PlanPlacement, target: PlanPlacement): number {
  const movingBox = rotatedRect(moving);
  const targetBox = rotatedRect(target);
  const boxArea = boxOverlapArea(movingBox, targetBox);
  if (boxArea === 0) return 0;
  if (
    moving.shape === "rect" &&
    moving.rotation % 90 === 0 &&
    target.shape === "rect" &&
    target.rotation % 90 === 0
  )
    return boxArea;

  const a = shapeSlices(moving, movingBox);
  const b = shapeSlices(target, targetBox);
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  if (right - left <= EPSILON) return 0;
  const height = (x: number) => {
    const [aTop, aBottom] = a.at(x);
    const [bTop, bBottom] = b.at(x);
    return Math.min(aBottom, bBottom) - Math.max(aTop, bTop);
  };

  // The shared slice height is concave. Find its peak first so even a thin overlap has positive area.
  let lo = left;
  let hi = right;
  while (hi - lo > EPSILON) {
    const third = (hi - lo) / 3;
    if (height(lo + third) < height(hi - third)) lo += third;
    else hi -= third;
  }
  const peak = (lo + hi) / 2;
  if (height(peak) <= EPSILON) return 0;

  const edge = (outside: number) => {
    let inside = peak;
    while (Math.abs(inside - outside) > EPSILON) {
      const middle = (inside + outside) / 2;
      if (height(middle) > 0) inside = middle;
      else outside = middle;
    }
    return inside;
  };
  const start = height(left) >= 0 ? left : edge(left);
  const end = height(right) >= 0 ? right : edge(right);
  const slices = 32;
  const width = (end - start) / slices;
  let area = 0;
  for (let i = 0; i < slices; i++) area += height(start + (i + 0.5) * width) * width;
  return area;
}

/** If a drop overlaps after the floor changes, try whole-square offsets beyond table bounds.
 * Edge contact counts as clear. */
export function nearestClearStep(
  members: readonly PlanPlacement[],
  others: readonly PlanPlacement[],
  requested: { dx: number; dy: number },
): { dx: number; dy: number } | null {
  const landsClear = members.every((p) =>
    others.every(
      (other) =>
        joinOverlapArea({ ...p, x: p.x + requested.dx, y: p.y + requested.dy }, other) === 0,
    ),
  );
  if (landsClear) return requested;
  const moving = members.map(rotatedRect);
  const fixed = others.map(rotatedRect);
  const clear = (dx: number, dy: number) =>
    moving.every((box) =>
      fixed.every((other) => !overlaps({ ...box, x: box.x + dx, y: box.y + dy }, other)),
    );
  const low = groupStep(members, { x: -GRID_MAX, y: -GRID_MAX });
  const high = groupStep(members, { x: GRID_MAX, y: GRID_MAX });
  const xs = new Set([requested.dx]);
  const ys = new Set([requested.dy]);
  for (const box of moving) {
    for (const other of fixed) {
      xs.add(Math.floor(other.x - box.x - box.width + EPSILON));
      xs.add(Math.ceil(other.x + other.width - box.x - EPSILON));
      ys.add(Math.floor(other.y - box.y - box.height + EPSILON));
      ys.add(Math.ceil(other.y + other.height - box.y - EPSILON));
    }
  }
  let nearest: { dx: number; dy: number } | null = null;
  let best = Infinity;
  for (const dx of xs) {
    if (dx < low.dx || dx > high.dx) continue;
    for (const dy of ys) {
      if (dy < low.dy || dy > high.dy) continue;
      const distance = (dx - requested.dx) ** 2 + (dy - requested.dy) ** 2;
      if (distance >= best || !clear(dx, dy)) continue;
      best = distance;
      nearest = { dx, dy };
    }
  }
  return nearest;
}

/**
 * The first spot, row by row, where a `size` box keeps a square's gap from every table and lies
 * wholly inside the coordinate range. Rows are searched `columns` wide (or as wide as the tables
 * reach) before the rest of the range; a plan with no such spot answers null.
 */
export function firstFreeSpot(
  placed: readonly PlanPlacement[],
  size: { width: number; height: number } = { width: NEW_TABLE_SIZE, height: NEW_TABLE_SIZE },
  columns: number = FREE_SPOT_COLUMNS,
): { x: number; y: number } | null {
  const boxes = placed.map(rotatedRect);
  const box = bounds(placed);
  const lastX = GRID_MAX - size.width;
  const lastY = GRID_MAX - size.height;
  const band = Math.max(0, Math.max(columns, Math.ceil(box ? box.x + box.width : 0)) - size.width);
  return scanFree(boxes, size, Math.min(band, lastX), lastY) ?? scanFree(boxes, size, lastX, lastY);
}

function scanFree(
  boxes: readonly PlanRect[],
  size: { width: number; height: number },
  lastX: number,
  lastY: number,
): { x: number; y: number } | null {
  for (let y = 0; y <= lastY; y++) {
    for (let x = 0; x <= lastX;) {
      const grown = { x: x - 1, y: y - 1, width: size.width + 2, height: size.height + 2 };
      const hit = boxes.find((b) => overlaps(grown, b));
      if (hit === undefined) return { x, y };
      // Every x short of a square's gap past the hit box's right edge still overlaps it.
      x = Math.max(x + 1, Math.ceil(hit.x + hit.width + 1 - EPSILON));
    }
  }
  return null;
}

export function showsName(p: Pick<PlanPlacement, "width" | "height">, squarePx: number): boolean {
  return Math.min(p.width, p.height) * squarePx >= NAME_MIN_PX;
}

export function showsCue(p: Pick<PlanPlacement, "width" | "height">, squarePx: number): boolean {
  return Math.min(p.width, p.height) * squarePx >= CUE_MIN_PX;
}

/**
 * `count` labels numbered on from the highest existing "<prefix> <digits>". Labels compare by exact
 * characters, as the server compares table names.
 */
export function automaticNames(
  prefix: string,
  existing: Iterable<string>,
  count: number,
): string[] {
  const trimmed = prefix.trim();
  const lead = trimmed === "" ? "" : `${trimmed} `;
  // BigInt, because past Number.MAX_SAFE_INTEGER adding one can give back the same number.
  let highest = 0n;
  for (const label of existing) {
    if (!label.startsWith(lead)) continue;
    const rest = label.slice(lead.length);
    if (/^\d+$/.test(rest) && BigInt(rest) > highest) highest = BigInt(rest);
  }
  return Array.from({ length: count }, (_, i) => `${lead}${highest + BigInt(i + 1)}`);
}

export const sameRect = (a: PlanRect | null, b: PlanRect | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height);
