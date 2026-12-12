import {
  navigationGuardFor,
  onWindowToggle,
  WtRowActions,
  type NavigationLeave,
} from "@waitron/ui";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import {
  forwardOntoOwnWindowStep,
  latestWindow,
  orderWindows,
  type OrderWindow,
} from "./order-windows.js";

export interface WindowStepsHost {
  /** Whether the page shown takes a step for each window open over it: a table's order, the floor
   * or the Counter, with no payment step over it. */
  takesWindowSteps(): boolean;
  /** How many window steps the current entry's address holds. */
  shown(): number;
  /** Adds the step of the `count`th open window. */
  push(count: number): void;
  /** Rewrites the current entry to `count` window steps, and Back from it skips its copy. */
  replace(count: number): void;
  /** Whether the till is writing an address itself, which no window stops. */
  writing(): boolean;
}

/** Keeps one history step above a page that takes them for each window open over it: a window that
 * opens adds its step, and one that closes, by Back or any other way, removes it. Back pressed
 * while a window, sheet or action menu is open over that page, drawn by the page or by the app,
 * asks the latest one to close and goes nowhere else; Forward asks none. */
export class OrderWindowSteps implements ReactiveController {
  #stop?: () => void;
  #timer?: ReturnType<typeof setTimeout>;
  #ownMove = false;
  /** The history index the step removal under way ends at. */
  #removingTo?: number;
  #asked?: OrderWindow;
  readonly #waiting: ((arrived: boolean) => void)[] = [];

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
    this.#timer = undefined;
    this.#removingTo = undefined;
    for (const settle of this.#waiting.splice(0)) settle(false);
  }

  /** Runs `action` now, or once the step removal under way has arrived, and never if the till
   * leaves the page first: until then history shows an entry the removal is about to leave, and a
   * move made meanwhile would be undone by it. */
  afterRemoval(action: () => void): void {
    if (this.#removingTo !== undefined) this.#waiting.push((arrived) => arrived && action());
    else action();
  }

  /** While a step removal is under way: whether it arrives before the till leaves the page. */
  removal(): Promise<boolean> | undefined {
    if (this.#removingTo !== undefined) return new Promise((settle) => this.#waiting.push(settle));
  }

  /** Runs a scheduled check now, so a table's address rewritten in the task a window closed in,
   * as Move guests does, replaces the order's own entry rather than the closed window's step. */
  settle(): void {
    if (this.#timer !== undefined) this.#sync();
  }

  /** The till's own move, which no window stops. */
  go(delta: number): void {
    // A move made while another is being decided is undone without a leave check to clear this.
    this.#ownMove = !navigationGuardFor(window)?.hasPendingNavigation;
    history.go(delta);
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
    if (!guard || guard.hasPendingNavigation || this.#removingTo !== undefined || this.#ownMove)
      return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (!this.steps.takesWindowSteps()) return;
    const open = orderWindows().length;
    const shown = this.steps.shown();
    for (let count = shown + 1; count <= open; count++) this.steps.push(count);
    if (open >= shown) return;
    // Only steps this history holds can be gone back over: a reloaded address has none below it.
    if (guard.position.index < shown - open) return this.steps.replace(open);
    this.#removingTo = guard.position.index - (shown - open);
    history.go(-1);
  }

  /** On each arrival in history: whether it was the step removal, which needs nothing else. Steps
   * go one at a time: a longer move would overshoot when Back is pressed before it runs. */
  arrived(): boolean {
    if (this.#removingTo === undefined) return false;
    if (navigationGuardFor(window)!.position.index > this.#removingTo) {
      history.go(-1);
      return true;
    }
    this.#removingTo = undefined;
    for (const settle of this.#waiting.splice(0)) settle(true);
    this.schedule();
    return true;
  }

  /** On Back or Forward: steps whose windows are not open are rewritten, never reopened; with none
   * open on a floor or Counter page about to be restored, even before it takes steps. */
  traversed(tabPage = false): void {
    const open = orderWindows().length;
    if (((tabPage && open === 0) || this.steps.takesWindowSteps()) && open < this.steps.shown())
      this.steps.replace(open);
    this.schedule();
  }

  /** The leave check for history moves: the step removal skips it whole. */
  before(leave: NavigationLeave): NavigationLeave {
    return {
      isDirty: () => {
        if (this.#removingTo !== undefined || forwardOntoOwnWindowStep()) {
          this.#asked = undefined;
          return false;
        }
        this.#asked = this.steps.writing() ? undefined : this.#latest();
        return this.#asked !== undefined || leave.isDirty();
      },
      request: async (...move) => {
        try {
          const asked = this.#asked;
          if (!asked) return await leave.request(...move);
          if (asked instanceof WtRowActions) asked.hide({ restoreFocus: true });
          // Not awaited: the window may ask about unsaved changes, and Back then closes that question.
          else void asked.requestClose("navigation");
          return "kept";
        } finally {
          this.schedule();
        }
      },
    };
  }

  #latest(): OrderWindow | undefined {
    const own = this.#ownMove;
    this.#ownMove = false;
    return own || !this.steps.takesWindowSteps() || navigationGuardFor(window)?.forward
      ? undefined
      : latestWindow();
  }
}
