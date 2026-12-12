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

/** How long the till's own move may still arrive after a Forward, before it counts as dropped. */
export const OWN_MOVE_WAIT_MS = 500;

/** Keeps one history step above a page that takes them for each window open over it: a window that
 * opens adds its step, and one that closes, by Back or any other way, removes it. Back pressed
 * while a window, sheet or action menu is open over that page, drawn by the page or by the app,
 * asks the latest one to close and goes nowhere else; Forward asks none. */
export class OrderWindowSteps implements ReactiveController {
  #stop?: () => void;
  #timer?: ReturnType<typeof setTimeout>;
  #ownMove = false;
  /** The step removal under way: the history index it ends at, and the one last seen. */
  #removal?: { to: number; at: number };
  #retry?: ReturnType<typeof setTimeout>;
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
    clearTimeout(this.#retry);
    this.#removal = undefined;
    for (const settle of this.#waiting.splice(0)) settle(false);
  }

  /** Runs `action` now, or once the step removal under way has arrived, and never if the till
   * leaves the page first: until then history shows an entry the removal is about to leave, and a
   * move made meanwhile would be undone by it. */
  afterRemoval(action: () => void): void {
    if (this.#removal) this.#waiting.push((arrived) => arrived && action());
    else action();
  }

  /** While a step removal is under way: whether it arrives before the till leaves the page. */
  removal(): Promise<boolean> | undefined {
    if (this.#removal) return new Promise((settle) => this.#waiting.push(settle));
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
    if (!guard || guard.hasPendingNavigation || this.#removal || this.#ownMove) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (!this.steps.takesWindowSteps()) return;
    const open = orderWindows().length;
    const shown = this.steps.shown();
    for (let count = shown + 1; count <= open; count++) this.steps.push(count);
    if (open >= shown) return;
    const at = guard.position.index;
    // Only steps this history holds can be gone back over: a reloaded address has none below it.
    if (at < shown - open) return this.steps.replace(open);
    this.#removal = { to: at - (shown - open), at };
    history.go(-1);
  }

  /** On each arrival in history: whether it was the step removal, which needs nothing else. Steps
   * go one at a time: a longer move would overshoot when Back is pressed before it runs. After a
   * Forward the till's own move is usually still to come, but the browser may have dropped it. */
  arrived(): boolean {
    const removal = this.#removal;
    if (!removal) return false;
    clearTimeout(this.#retry);
    const { index } = navigationGuardFor(window)!.position;
    if (index > removal.to) {
      if (index < removal.at) history.go(-1);
      else this.#retry = setTimeout(() => history.go(-1), OWN_MOVE_WAIT_MS);
      removal.at = index;
      return true;
    }
    this.#removal = undefined;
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
        if (this.#removal || forwardOntoOwnWindowStep()) {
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
