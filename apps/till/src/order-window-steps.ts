import { navigationGuardFor, onWindowToggle } from "@waitron/ui";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { orderWindows } from "./order-window-back.js";

export interface WindowStepsHost {
  /** Whether a table's order is the page shown, with no payment step over it. */
  overOrder(): boolean;
  /** How many window steps the current entry's address holds. */
  shown(): number;
  /** Adds the step of the `count`th open window. */
  push(count: number): void;
  /** Rewrites the current entry to `count` window steps, and Back from it skips its copy. */
  replace(count: number): void;
  /** Goes `delta` entries back without a leave check. */
  remove(delta: number): void;
  /** Whether one of the till's own history moves has not yet arrived. */
  moving(): boolean;
}

const removals = new Set<OrderWindowSteps>();

/** Whether a step removal made by any till has not yet arrived in history. */
export function windowStepRemovalUnderWay(): boolean {
  return removals.size > 0;
}

/** Keeps one history step above a table's order for each window open over it: a window that
 * opens adds its step, and one that closes, by Back or any other way, removes it. */
export class OrderWindowSteps implements ReactiveController {
  #stop?: () => void;
  #timer?: ReturnType<typeof setTimeout>;
  readonly #waiting: (() => void)[] = [];

  constructor(
    host: ReactiveControllerHost,
    private readonly steps: WindowStepsHost,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.#stop = onWindowToggle(() => this.schedule());
  }

  hostDisconnected(): void {
    this.#stop?.();
    clearTimeout(this.#timer);
    removals.delete(this);
    this.#waiting.length = 0;
  }

  /** Whether a step removal has not yet arrived: a move made meanwhile would be undone by it. */
  get removing(): boolean {
    return removals.has(this);
  }

  /** Makes `move` once the step removal under way has arrived. */
  afterRemoval(move: () => void): void {
    this.#waiting.push(move);
  }

  /** Brings the steps in line with the open windows once the current moves are done. Closing one
   * window and opening the next happen in one task, so the count is read after it. */
  schedule(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#sync());
  }

  #sync(): void {
    const guard = navigationGuardFor(window);
    // The end of a pending move or own move schedules this again.
    if (!guard || guard.hasPendingNavigation || this.removing || this.steps.moving()) return;
    if (!this.steps.overOrder()) return;
    const open = orderWindows().length;
    const shown = this.steps.shown();
    for (let count = shown + 1; count <= open; count++) this.steps.push(count);
    if (open >= shown) return;
    // Only steps this history holds can be gone back over: a reloaded address has none below it.
    if (guard.position.index < shown - open) return this.steps.replace(open);
    removals.add(this);
    this.steps.remove(open - shown);
  }

  /** On each arrival in history: whether it was the step removal, which needs nothing else. */
  arrived(): boolean {
    if (!removals.delete(this)) return false;
    for (const move of this.#waiting.splice(0)) move();
    this.schedule();
    return true;
  }

  /** On Back or Forward reaching a table's order: steps whose windows are not open are rewritten,
   * never reopened. */
  traversed(): void {
    if (this.steps.overOrder()) {
      const open = orderWindows().length;
      if (open < this.steps.shown()) this.steps.replace(open);
    }
    this.schedule();
  }
}
