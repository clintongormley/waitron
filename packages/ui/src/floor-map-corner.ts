import type { ReactiveController, ReactiveControllerHost } from "lit";
import {
  joinOverlapArea,
  type PlanPlacement,
  type PlanRect,
  rotatedRect,
} from "./floor-plan-geometry.js";

interface Size {
  width: number;
  height: number;
}

/** A fitted view: its scale, and the grid point drawn at the map's centre. */
export interface Fit {
  scale: number;
  x: number;
  y: number;
}

// Floating-point noise, in px, allowed for a table drawn exactly beside the corner.
const EPSILON = 1e-6;

/**
 * `fit` itself where no table reaches into `map`'s top right `corner`. Otherwise the room drawn
 * lower, or smaller so that it ends beside or below the corner, whichever keeps it larger, with
 * `crop` at least `inset` px from the map's bottom. A map with no room left clear of the corner
 * keeps `fit`.
 */
export function fitClearOfCorner(
  fit: Fit,
  corner: Size,
  map: Size,
  crop: PlanRect,
  inset: number,
  placements: readonly PlanPlacement[],
): Fit {
  if (!(fit.scale > 0)) return fit;
  const left = map.width / 2 - corner.width;
  const covered: PlanPlacement = {
    x: fit.x + left / fit.scale,
    y: fit.y - map.height / 2 / fit.scale,
    width: corner.width / fit.scale,
    height: corner.height / fit.scale,
    shape: "rect",
    rotation: 0,
  };
  if (!placements.some((placement) => joinOverlapArea(placement, covered) > 0)) return fit;

  const boxes = placements.map(rotatedRect);
  const reach = (box: PlanRect) => box.x + box.width - fit.x;
  const room = map.height - inset - corner.height;
  const bottom = crop.y + crop.height;
  const scale = Math.min(
    fit.scale,
    ...boxes.map((box) =>
      Math.max(reach(box) > 0 ? left / reach(box) : Infinity, room / (bottom - box.y)),
    ),
  );
  if (!(scale > 0)) return fit;
  const top = Math.min(
    ...boxes.filter((box) => reach(box) * scale > left + EPSILON).map((box) => box.y),
  );
  return { scale, x: fit.x, y: Math.min(fit.y, top + (map.height / 2 - corner.height) / scale) };
}

/** The element a page draws over a map's top right corner, its margins included. */
export class FloorMapCorner implements ReactiveController {
  #watched: HTMLElement | null = null;
  readonly #host: ReactiveControllerHost & { corner: HTMLElement | null };
  readonly #observer: ResizeObserver;

  constructor(
    host: ReactiveControllerHost & { corner: HTMLElement | null },
    resized: ResizeObserverCallback,
  ) {
    this.#host = host;
    this.#observer = new ResizeObserver(resized);
    host.addController(this);
  }

  hostUpdate(): void {
    const { corner } = this.#host;
    if (corner === this.#watched) return;
    this.hostDisconnected();
    this.#watched = corner;
    if (corner !== null) this.#observer.observe(corner);
  }

  hostDisconnected(): void {
    this.#observer.disconnect();
    this.#watched = null;
  }

  /** The space the element and its margins take, or null while it has no size. */
  size(): Size | null {
    const { corner } = this.#host;
    if (corner === null || corner.offsetWidth === 0) return null;
    const style = getComputedStyle(corner);
    return {
      width: corner.offsetWidth + parseFloat(style.marginLeft) + parseFloat(style.marginRight),
      height: corner.offsetHeight + parseFloat(style.marginTop) + parseFloat(style.marginBottom),
    };
  }

  /** {@link fitClearOfCorner} for the element's size now; `fit` while it has none. */
  clear(
    fit: Fit,
    map: Size,
    crop: PlanRect,
    inset: number,
    placements: readonly PlanPlacement[],
  ): Fit {
    const size = this.size();
    if (size === null) return fit;
    // Reserve the pencil overhang even before an order starts, so tables stay under a resting finger.
    const room =
      parseFloat(getComputedStyle(this.#host.corner!).getPropertyValue("--wt-space-1")) * 4.5;
    const corner = { width: size.width + room, height: size.height + room };
    return fitClearOfCorner(fit, corner, map, crop, inset, placements);
  }
}
